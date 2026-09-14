"""Migrations belong at startup, not in the request path.

On 2026-08-20 the API returned 500s for 5 of 46 requests in a twelve-minute
window — three of them on /auth/ensure_user, the endpoint that creates a user's
account row. The cause was ensure_schema() being called at the top of some
thirty database helpers, so every request issued sixteen ALTER TABLE statements
before doing its actual work. On Postgres each of those takes an
AccessExclusiveLock even when the column already exists, so concurrent requests
queued for a lock none of them needed, acquired them in different orders, and
deadlocked.

The tests below guard the invariant rather than the symptom: the deadlock
itself cannot be reproduced on SQLite, which has neither AccessExclusiveLock
semantics nor the concurrency to provoke it — which is precisely why the
original suite missed this.
"""
import nigeria.db as db

FIXTURE = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}


def test_requests_do_not_run_migrations(api, net, monkeypatch):
    """The regression guard. If ensure_schema() ever loses its cache and starts
    doing DDL per call again, this fails — on any backend, without needing the
    concurrency that turns it into an outage."""
    client, m, sign_in = api
    ran = []
    monkeypatch.setattr(db, "_run_migrations", lambda: ran.append(1))

    for _ in range(5):
        client.post("/predict", json=FIXTURE, headers=net())
    sign_in("schema-test@example.com")
    client.post("/auth/ensure_user", json={},
                headers={"Authorization": "Bearer t", **net()})
    client.get("/picks?mode=upcoming")

    assert ran == [], f"migrations ran {len(ran)}x while serving requests"


def test_ensure_schema_runs_once_per_database(api, monkeypatch):
    client, m, _ = api
    ran = []
    monkeypatch.setattr(db, "_run_migrations", lambda: ran.append(1))

    for _ in range(20):
        db.ensure_schema()
    assert ran == [], "already prepared by the fixture; further calls are no-ops"

    # A different database is a different job, so it must not be skipped —
    # otherwise every test after the first would run against an empty file.
    db._schema_ready.discard(str(db.DB_PATH))
    db.ensure_schema()
    db.ensure_schema()
    assert len(ran) == 1


def test_force_re_runs_migrations(api, monkeypatch):
    """Migration scripts need a way to insist."""
    client, m, _ = api
    ran = []
    monkeypatch.setattr(db, "_run_migrations", lambda: ran.append(1))

    db.ensure_schema()
    db.ensure_schema(force=True)
    assert len(ran) == 1


def test_migrations_are_safe_to_run_twice(api):
    """Idempotence is the property the cache is allowed to assume."""
    client, m, sign_in = api
    sign_in("idempotent@example.com")
    client.post("/auth/ensure_user", json={},
                headers={"Authorization": "Bearer t", "X-Forwarded-For": "197.210.9.9"})

    db.ensure_schema(force=True)
    db.ensure_schema(force=True)

    with db.get_conn() as c:
        n = c.execute("SELECT count(*) FROM users WHERE email=?",
                      ("idempotent@example.com",)).fetchone()[0]
    assert n == 1


# ---------------------------------------------------------------------------
# The schema script must survive prose
# ---------------------------------------------------------------------------
def test_semicolon_in_a_comment_does_not_split_a_statement():
    """A `--` comment containing a semicolon used to be cut in half and the
    back end handed to Postgres as SQL, killing the container at startup:

        psycopg.errors.SyntaxError: syntax error at or near "the"

    Invisible locally, because SQLite's native executescript understands
    comments and this split is only reached on Postgres.
    """
    from nigeria.db import _split_sql_statements

    script = """
    -- One rule is on the record; another is the hit rate.
    CREATE TABLE t (id INTEGER);
    -- trailing note; with a semicolon
    CREATE INDEX i ON t (id);
    """
    stmts = _split_sql_statements(script)
    assert len(stmts) == 2, stmts
    assert stmts[0].startswith("CREATE TABLE")
    assert stmts[1].startswith("CREATE INDEX")


def test_a_double_dash_inside_a_string_literal_is_not_a_comment():
    from nigeria.db import _split_sql_statements

    stmts = _split_sql_statements("INSERT INTO t VALUES ('a -- b');")
    assert stmts == ["INSERT INTO t VALUES ('a -- b')"]


def test_the_real_schema_parses_into_statements():
    """Guards the actual shipped script, not a toy one."""
    from nigeria.db import SCHEMA_POSTGRES, _split_sql_statements

    stmts = _split_sql_statements(SCHEMA_POSTGRES)
    assert stmts, "schema produced no statements"
    for s in stmts:
        head = s.split(None, 1)[0].upper()
        assert head in {"CREATE", "ALTER", "INSERT", "UPDATE", "DROP"}, \
            f"schema split produced a non-statement fragment: {s[:80]!r}"
