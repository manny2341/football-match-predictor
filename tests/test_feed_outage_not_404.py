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
    monkeypatch.setattr(m, "_INTL_FIXTURES_FAILED_AT", None)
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


# A failed sweep took 127 s on 18 Dec 2026 and was repeated by every call.

def _counting_failure():
    calls = []

    def fetch(*a, **k):
        calls.append(1)
        raise RuntimeError("feed down")
    return fetch, calls


def test_a_failed_fetch_is_not_retried_on_every_call(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    fetch, calls = _counting_failure()
    monkeypatch.setattr(intl, "fetch_international_fixtures", fetch)
    for _ in range(5):
        assert m._international_fixtures_by_code() is None
    assert client.get("/fixtures?league=ASIAN_CUP").status_code == 503
    assert len(calls) == 1, "one sweep, then answered from the failure"


def test_the_fetch_is_retried_once_the_wait_is_over(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    fetch, calls = _counting_failure()
    monkeypatch.setattr(intl, "fetch_international_fixtures", fetch)
    assert m._international_fixtures_by_code() is None
    m._INTL_FIXTURES_FAILED_AT -= m._INTL_RETRY_AFTER_SEC + 1
    monkeypatch.setattr(intl, "fetch_international_fixtures", lambda **k: [])
    assert m._international_fixtures_by_code() == {}
    assert m._INTL_FIXTURES_FAILED_AT is None, "a success clears the failure"


def test_a_failure_keeps_serving_the_last_good_schedule(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    good = {"ASIAN_CUP": [{"code": "ASIAN_CUP"}]}
    monkeypatch.setattr(m, "_INTL_FIXTURES_CACHE", (0.0, good))  # expired
    fetch, calls = _counting_failure()
    monkeypatch.setattr(intl, "fetch_international_fixtures", fetch)
    assert m._international_fixtures_by_code() == good
    assert m._international_fixtures_by_code() == good
    assert len(calls) == 1


def test_a_second_caller_does_not_start_a_second_sweep(cold, monkeypatch):
    client, m = cold
    import club.international as intl
    fetch, calls = _counting_failure()
    monkeypatch.setattr(intl, "fetch_international_fixtures", fetch)
    assert m._INTL_FETCH_LOCK.acquire(blocking=False)
    try:
        assert m._international_fixtures_by_code() is None
    finally:
        m._INTL_FETCH_LOCK.release()
    assert calls == [], "answered from what was known, no second sweep"
