"""A literal % in SQL must survive the Postgres wrapper.

The suite runs on SQLite, which accepts LIKE 'deleted:%' as written. psycopg
does not when parameters are passed, so the daily data-retention job failed in
production every day while every test passed. These use psycopg's own query
parser, which needs no database.
"""
from __future__ import annotations

import pytest

from nigeria import data_retention, db

PostgresQuery = pytest.importorskip("psycopg._queries").PostgresQuery
Transformer = pytest.importorskip("psycopg.adapt").Transformer


class _Cursor:
    def __init__(self):
        self.sent: list[str] = []

    def execute(self, sql, args=None):
        query = PostgresQuery(Transformer())
        query.convert(sql, args)
        self.sent.append(query.query.decode())

    def fetchall(self):
        return []


class _Conn:
    def __init__(self):
        self.cur = _Cursor()

    def cursor(self):
        return self.cur


def test_literal_percent_with_parameters():
    raw = _Conn()
    db._PgConn(raw).execute("SELECT 1 FROM users WHERE email NOT LIKE 'deleted:%' AND id = ?", (1,))
    assert raw.cur.sent == ["SELECT 1 FROM users WHERE email NOT LIKE 'deleted:%' AND id = $1"]


def test_literal_percent_without_parameters():
    raw = _Conn()
    db._PgConn(raw).execute("SELECT 1 FROM users WHERE email LIKE 'deleted:%'")
    assert raw.cur.sent == ["SELECT 1 FROM users WHERE email LIKE 'deleted:%'"]


@pytest.mark.parametrize("due", [data_retention.due_for_warning, data_retention.due_for_deletion])
def test_retention_account_queries_parse_on_postgres(monkeypatch, due):
    from contextlib import contextmanager

    raw = _Conn()

    @contextmanager
    def conn():
        yield db._PgConn(raw)

    monkeypatch.setattr(data_retention, "ensure_schema", lambda: None)
    monkeypatch.setattr(data_retention, "get_conn", conn)
    monkeypatch.setattr(data_retention, "IS_POSTGRES", True)
    assert due() == []
    assert "NOT LIKE 'deleted:%'" in raw.cur.sent[0]


def test_callers_own_postgres_placeholders_survive():
    # Doubling these took /announcements down on 24 Dec 2026.
    raw = _Conn()
    db._PgConn(raw).execute(
        "SELECT 1 FROM t WHERE a = %s AND b = ? AND c LIKE 'x%' LIMIT %s", (1, 2, 3))
    assert raw.cur.sent == ["SELECT 1 FROM t WHERE a = $1 AND b = $2 AND c LIKE 'x%' LIMIT $3"]


@pytest.mark.parametrize("module", ["nigeria/db.py", "nigeria/refresh.py", "api/main.py"])
def test_every_percent_s_query_in_the_source_still_parses(module):
    """Every f-string using the {ph} idiom, rendered as Postgres sees it."""
    import ast
    from pathlib import Path

    tree = ast.parse((Path(__file__).parents[1] / module).read_text())
    checked = 0
    for node in ast.walk(tree):
        if not isinstance(node, ast.JoinedStr):
            continue
        names = [v.value.id for v in node.values
                 if isinstance(v, ast.FormattedValue) and isinstance(v.value, ast.Name)]
        count = sum(n in ("ph", "placeholder") for n in names)
        if not count:
            continue
        sql = "".join(
            v.value if isinstance(v, ast.Constant)
            else "%s" if isinstance(v.value, ast.Name) and v.value.id in ("ph", "placeholder")
            else "1=1" for v in node.values)
        raw = _Conn()
        db._PgConn(raw).execute(sql, tuple(range(count + sql.count("?"))))
        assert f"${count}" in raw.cur.sent[0]
        checked += 1
    assert checked
