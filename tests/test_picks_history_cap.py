"""/picks/history must return the whole settled record when asked.

It capped at 500 rows, so the Track Record's "All time" read "329 of 500,
65.8%" over a 5,195-pick record that was 71.1% (7 Nov 2026).
"""
import nigeria.db as db


def _graded(n: int) -> None:
    with db.get_conn() as c:
        for i in range(n):
            c.execute(
                "INSERT INTO picks_history (match_date, league, home, away, pick_label, "
                "pick_team, pick_prob, confidence, fair_odds, correct, created_at, voided) "
                "VALUES (?, 'E0', ?, ?, 'H', ?, 0.7, 0.7, 1.43, ?, '2026-08-01T00:00:00', 0)",
                (f"2026-09-{1 + i % 28:02d}T15:00:00", f"Home {i}", f"Away {i}", f"Home {i}", i % 3 != 0),
            )


def test_full_record_is_returned_past_the_old_500_cap(api):
    client, m, _sign_in = api
    m._HISTORY_CACHE.clear()
    _graded(650)
    d = client.get("/picks/history?n=50000").json()
    assert d["returned"] == 650
    assert d["all_time"]["graded"] == 650
    assert d["hits"] == d["all_time"]["hits"]          # sample == whole record


def test_requests_are_capped_at_the_ceiling(api, monkeypatch):
    client, m, _sign_in = api
    m._HISTORY_CACHE.clear()
    monkeypatch.setattr(m, "PICKS_HISTORY_MAX", 100)
    _graded(150)
    assert client.get("/picks/history?n=50000").json()["returned"] == 100
