"""The Track Record's "overall" win rate must be computed over the whole record.

/picks/history returns at most 500 rows. The page asked for 5,000 and computed
its "Overall record, all published predictions, not filtered" win rate from
whatever came back, so in production on 30 October 2026 it showed 74.4% "of
500" beside "Settled 4,809", and dated the live record from 24 October, the
oldest of those 500 rows. The endpoint now carries `all_time`, computed in SQL
over every graded row, and the page uses that for the headline.
"""
from pathlib import Path

import nigeria.db as db

WEB = Path(__file__).resolve().parent.parent / "web"


def _settle(n: int, *, correct: int, start_day: int):
    for i in range(n):
        day = start_day + i // 50
        db.record_pick(
            match_date=f"2026-{8 + day // 28:02d}-{1 + day % 28:02d}",
            league="E0", home=f"H{correct}{i}", away=f"A{correct}{i}",
            pick_label="Home", pick_team=f"H{correct}{i}", pick_prob=0.6,
            confidence=0.6, fair_odds=1.67, market="1X2", selection="Home",
        )
    with db.get_conn() as c:
        c.execute("UPDATE picks_history SET correct = ? WHERE correct IS NULL", (correct,))


def test_all_time_covers_rows_beyond_the_500_returned(api, monkeypatch):
    client, m, _ = api
    # The production ceiling is now 50,000 (tests/test_picks_history_cap.py),
    # but all_time must still be the whole record whenever rows are capped.
    monkeypatch.setattr(m, "PICKS_HISTORY_MAX", 500)
    m._HISTORY_CACHE.clear()
    _settle(400, correct=0, start_day=0)     # older: all lost
    _settle(300, correct=1, start_day=10)    # newer: all won

    body = client.get("/picks/history?n=5000").json()

    assert body["returned"] == 500, "the row cap this test exists for has changed"
    assert body["all_time"]["graded"] == 700
    assert body["all_time"]["hits"] == 300
    assert body["all_time"]["first_graded"] == "2026-08-01"
    # The capped rows alone would have said 300 of 500 = 60%; the record is 300 of 700.
    assert body["hit_rate"] != body["all_time"]["hits"] / body["all_time"]["graded"]


def test_all_time_on_an_empty_record(api):
    client, _, _ = api
    body = client.get("/picks/history").json()
    assert body["all_time"] == {"graded": 0, "hits": 0, "first_graded": None}


def test_track_record_headline_reads_all_time():
    src = (WEB / "app" / "track-record" / "TrackRecordClient.tsx").read_text(encoding="utf-8")
    assert "overall: live.all_time" in src, "live read no longer carries all_time"
    headline = src[src.index('id="aggregate-heading"'):src.index("Past performance does not predict")]
    assert "overall.hits / overall.graded" in headline, (
        "the Overall record win rate is computed from the capped rows again"
    )


def test_settled_box_counts_what_the_win_rate_divides_by():
    """On 30 October 2026 the page read "Settled 4,809" beside "of 4,516".

    The gap was voided and unscorable picks: finished, but neither won nor
    lost. Settled now shows the win rate's own denominator and names the
    excluded picks in its hint.
    """
    src = (WEB / "app" / "track-record" / "TrackRecordClient.tsx").read_text(encoding="utf-8")
    assert "const settledCount = overall ? overall.graded" in src
    headline = src[src.index('id="aggregate-heading"'):src.index("Past performance does not predict")]
    assert 'label="Settled" value={settledCount}' in headline
    assert "void or unscorable, not counted" in headline
    # 23 Nov 2026: the banner said 118 were left out and the card said 354,
    # beside an "awaiting" figure that still included the 118. Both now quote
    # one number, and "awaiting" excludes the picks that can never be scored.
    assert "notCountedCount = excludedCount + unresolvableCount" in src
    assert "${notCountedCount.toLocaleString()} void or unscorable" in headline
    assert "{notCountedCount.toLocaleString()} {notCountedCount === 1" in src
    assert "awaitingCount > 0 ? `${awaitingCount.toLocaleString()} awaiting result`" in headline
