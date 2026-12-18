"""A live fixture feed that is down must read as "unavailable", never as
"no fixtures".

/leagues used to answer has_fixtures=false for every international and
European competition while its feed was down, and /fixtures answered an
empty list. The website then left those competitions out of its fixture
index and answered 404 on every one of their match pages, which Google
recorded (/predictions/uzbekistan-vs-jordan, re-crawled 15 Dec 2026, failed
the whole 404 validation).
"""
from datetime import datetime, timedelta, timezone

import pytest


def _fail(*a, **k):
    raise RuntimeError("feed down")


@pytest.fixture
def cold(api, monkeypatch):
    client, m, sign_in = api
    monkeypatch.setattr(m, "_INTL_FIXTURES_CACHE", None)
    return client, m


def _intl_rows(client):
    return {l["code"]: l for l in client.get("/leagues").json()
            if l.get("country") == "International"}


def test_international_feed_down_reads_unknown_not_empty(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    monkeypatch.setattr(intl, "fetch_international_fixtures", _fail)
    rows = _intl_rows(client)
    assert rows, "the international competitions are still listed"
    assert all(r["has_fixtures"] is None for r in rows.values())
    r = client.get("/fixtures?league=ASIAN_CUP")
    assert r.status_code == 503, "unavailable, so the match pages are not 404'd"


def test_a_failed_refresh_keeps_the_last_good_answer(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    kickoff = datetime.now(timezone.utc) + timedelta(days=20)
    good = [{"code": "ASIAN_CUP", "name": "AFC Asian Cup", "flag": "", "date": kickoff,
             "home": "Uzbekistan", "away": "Jordan", "neutral_site": True}]
    monkeypatch.setattr(intl, "fetch_international_fixtures", lambda **k: good)
    assert m._international_fixtures_by_code(force=True)["ASIAN_CUP"]
    monkeypatch.setattr(intl, "fetch_international_fixtures", _fail)
    assert m._international_fixtures_by_code(force=True)["ASIAN_CUP"], "kept, not dropped"
    d = client.get("/fixtures?league=ASIAN_CUP").json()
    assert [f["home"] for f in d["fixtures"]] == ["Uzbekistan"]


def test_a_working_feed_with_nothing_scheduled_still_says_no_fixtures(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    monkeypatch.setattr(intl, "fetch_international_fixtures", lambda **k: [])
    rows = _intl_rows(client)
    assert all(r["has_fixtures"] is False for r in rows.values())
    d = client.get("/fixtures?league=ASIAN_CUP")
    assert d.status_code == 200 and d.json()["count"] == 0


def test_european_feed_down_reads_unknown_not_empty(cold, monkeypatch):
    client, m = cold
    import club.cross_league as cl
    import club.international as intl
    monkeypatch.setattr(intl, "fetch_international_fixtures", lambda **k: [])
    monkeypatch.setattr(cl, "fetch_uefa_qualifier_fixtures", _fail)
    rows = [l for l in client.get("/leagues").json() if l.get("country") == "Europe"]
    assert rows and all(r["has_fixtures"] is None for r in rows)
