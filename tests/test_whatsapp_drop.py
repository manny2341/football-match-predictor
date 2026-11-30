"""The daily WhatsApp Community drop (nigeria/whatsapp_drop.py).

WhatsApp's API cannot post into a Community, so the post is emailed to the
owner with a one-tap share link. It must only carry picks that are already
public, never two picks on one match, and the previous drop's results with
the losses left in.
"""
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock
from urllib.parse import unquote

import pandas as pd
import pytest

import nigeria.db as db

NOW = datetime(2026, 11, 2, 8, 5, tzinfo=timezone.utc)
TOMORROW = datetime(2026, 11, 3, 8, 5, tzinfo=timezone.utc)


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.ensure_schema()
    return db


def _row(home, away, label, selection, prob, odds, day="2026-11-02", league="P1",
         book=None):
    return {
        "league": league, "league_name": "Primeira Liga", "date": pd.Timestamp(day),
        "home": home, "away": away, "pick_label": label, "selection": selection,
        "pick_prob": prob, "fair_odds": odds, "book_odds": book,
    }


SLATE = [
    _row("Benfica", "Alverca", "1X", "Benfica or Draw", 0.935, 1.07),
    _row("Benfica", "Alverca", "DNB_H", "Benfica DNB (stake back on draw)", 0.928, 1.08),
    _row("Sonderjyske", "FC Copenhagen", "O1.5", "Over 1.5 goals", 0.865, 1.16, league="DNK"),
]


class Outbox:
    def __init__(self, ok=True):
        self.sent = []
        self.ok = ok

    def __call__(self, **kwargs):
        self.sent.append(kwargs)
        return self.ok


def _run(slate, now=NOW, outbox=None, **kw):
    from nigeria.whatsapp_drop import run_whatsapp_drop
    outbox = outbox if outbox is not None else Outbox()
    return run_whatsapp_drop(slate, paid_range=(10, 40), now=now, sender=outbox, **kw), outbox


def _record(r, correct=None, voided=None, score=(None, None)):
    db.record_pick(
        match_date=r["date"].isoformat()[:10], league=r["league"], home=r["home"],
        away=r["away"], pick_label=r["pick_label"], pick_team=r["home"],
        pick_prob=r["pick_prob"], confidence=r["pick_prob"], fair_odds=r["fair_odds"],
        market="x", selection=r["selection"],
    )
    with db.get_conn() as c:
        c.execute(
            "UPDATE picks_history SET correct = ?, voided = ?, actual_h = ?, actual_a = ? "
            "WHERE home = ? AND pick_label = ?",
            (correct, voided, score[0], score[1], r["home"], r["pick_label"]),
        )


def test_one_pick_per_match_and_the_email_link_carries_the_post(store):
    result, outbox = _run(SLATE)
    assert result["sent"] and result["picks"] == 2
    text = result["text"]
    assert "Benfica or Draw" in text and "Over 1.5 goals" in text
    assert "DNB" not in text
    assert "Mon 2 Nov" in text
    assert "fair odds 1.07" in text and "Check your bookmaker's price" in text
    assert unquote(result["link"].split("text=", 1)[1]) == text
    assert outbox.sent[0]["picks"] == 2 and outbox.sent[0]["link"] == result["link"]


def test_only_todays_matches_go_in(store):
    slate = SLATE[:1] + [_row("Porto", "Braga", "1", "Porto to win", 0.8, 1.25, day="2026-11-03")]
    result, _ = _run(slate)
    assert result["picks"] == 1 and "Porto" not in result["text"]


def test_bookmaker_price_is_shown_when_known(store):
    slate = [_row("Benfica", "Alverca", "1X", "Benfica or Draw", 0.935, 1.07, book=1.12)]
    result, _ = _run(slate)
    assert "bookmaker odds 1.12" in result["text"]
    assert "Check your bookmaker's price" not in result["text"]


def test_no_performance_figures_are_quoted(store):
    text = _run(SLATE)[0]["text"].lower()
    for claim in ("hit rate", "win rate", "roi", "accuracy", "guaranteed", "sure"):
        assert claim not in text
    assert "/track-record" in text and "18+" in text


def test_a_cron_retry_does_not_send_twice(store):
    _, outbox = _run(SLATE)
    again, outbox = _run(SLATE, outbox=outbox)
    assert again == {"sent": False, "day": "2026-11-02", "reason": "already_built"}
    assert len(outbox.sent) == 1
    forced, outbox = _run(SLATE, outbox=outbox, force=True)
    assert forced["sent"] and len(outbox.sent) == 2


def test_overlapping_cron_runs_build_one_drop(store):
    start = Barrier(2)
    sent = []
    sent_lock = Lock()

    def sender(**kwargs):
        with sent_lock:
            sent.append(kwargs["day_label"])
        return True

    def run():
        start.wait()
        return _run(SLATE, outbox=sender)[0]

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: run(), range(2)))

    assert sent == ["Mon 2 Nov"]
    assert sum(result["sent"] for result in results) == 1


def test_a_failed_email_is_not_recorded_so_tomorrow_still_has_results(store):
    failed, _ = _run(SLATE, outbox=Outbox(ok=False))
    assert failed["sent"] is False
    retry, _ = _run(SLATE)
    assert retry["sent"]


def test_next_drop_reports_every_result_losses_included(store):
    benfica, sonder = SLATE[0], SLATE[2]
    _run(SLATE)
    _record(benfica, correct=1, score=(3, 0))
    _record(sonder, correct=0, score=(0, 1))
    result, _ = _run([], now=TOMORROW)
    text = result["text"]
    assert result["sent"] and result["picks"] == 0 and result["results"] == 2
    assert "Results: picks from Mon 2 Nov" in text
    assert "✅ Benfica or Draw: won (Benfica 3-0 Alverca)" in text
    assert "❌ Over 1.5 goals: lost (Sonderjyske 0-1 FC Copenhagen)" in text
    assert "Today's AI picks" not in text


def test_drop_text_uses_display_names_but_the_stored_keys_do_not(store):
    """The Community read football-data's feed names: "Buyuksehyr" for
    Istanbul Basaksehir, "Ath Madrid" for Atletico Madrid. The text shows the
    display names; the stored pick keys stay the feed names settle() matches."""
    eyup = _row("Eyupspor", "Buyuksehyr", "X2", "Buyuksehyr or Draw", 0.71, 1.41, league="T1")
    result, _ = _run([eyup])
    text = result["text"]
    assert "*Eyupspor vs Istanbul Basaksehir*" in text
    assert "Pick: Istanbul Basaksehir or Draw" in text
    assert "Buyuksehyr" not in text
    _record(eyup, correct=1, score=(1, 5))
    result, _ = _run([], now=TOMORROW)
    assert "✅ Istanbul Basaksehir or Draw: won (Eyupspor 1-5 Istanbul Basaksehir)" in result["text"]
    assert "Buyuksehyr" not in result["text"]


def test_void_and_unsettled_picks_are_labelled(store):
    _run(SLATE)
    _record(SLATE[0], voided=1)
    result, _ = _run([], now=TOMORROW)
    assert "↩️ Benfica or Draw: void, stake back" in result["text"]
    assert "⏳ Over 1.5 goals: result not in yet" in result["text"]


def test_results_are_posted_once(store):
    _run(SLATE)
    _run([], now=TOMORROW)
    third, outbox = _run([], now=datetime(2026, 11, 4, 8, 5, tzinfo=timezone.utc))
    assert third["reason"] == "no_picks_today" and not outbox.sent


def test_nothing_to_post_sends_nothing(store):
    result, outbox = _run([])
    assert result["reason"] == "no_picks_today" and not outbox.sent


def test_admin_endpoint_is_token_gated_and_never_reaches_past_the_free_slate(api, monkeypatch):
    client, m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", "drop-test-token")
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    assert client.post("/admin/whatsapp_drop",
                       headers={"X-Admin-Token": "wrong"}).status_code == 401

    # The free three are three distinct matches; the fourth match is a paid
    # pick: subscribers see it, the free slate does not.
    # The endpoint uses the real clock, so the slate is dated today in Lagos.
    from nigeria.whatsapp_drop import LAGOS
    today = datetime.now(LAGOS).date().isoformat()
    slate = [{**r, "date": pd.Timestamp(today)} for r in SLATE] + [
        _row("Derby", "Norwich", "X2", "Draw or Norwich", 0.81, 1.23, day=today),
        _row("Porto", "Braga", "1", "Porto to win", 0.80, 1.25, day=today),
    ]
    monkeypatch.setattr(m, "_upcoming_slate_rows", lambda minimum_n=40: slate)
    response = client.post("/admin/whatsapp_drop", headers={"X-Admin-Token": "drop-test-token"})
    assert response.status_code == 200
    body = response.json()
    assert body["picks"] == 3 and "Derby" in body["text"] and "Porto" not in body["text"]
    assert "Subscribers get 10–40 picks a day" in body["text"]
    # No mail provider in tests, so nothing was sent and nothing is recorded.
    assert body["sent"] is False


def test_every_site_link_in_the_drop_carries_the_community_tag():
    """The first weekly scorecard (9 Nov 2026) showed every signup untagged:
    the Community's links were bare, so its signups could not be counted."""
    import re
    from nigeria.whatsapp_drop import COMMUNITY_REF, compose

    text = compose([], "2026-11-09", [], None, paid_range=(10, 40))
    links = re.findall(r"https?://\S+", text)
    assert links, "the drop links to the site"
    for link in links:
        assert link.endswith(f"?ref={COMMUNITY_REF}"), link


def test_latest_settled_drop_returns_every_pick_losses_included(store):
    """The daily social results post is built from this. It must carry the
    whole previous drop, not the winners."""
    from nigeria.whatsapp_drop import latest_settled_drop

    _run(SLATE)
    _record(SLATE[0], correct=1, score=(2, 0))
    _record(SLATE[2], correct=0, score=(0, 1))
    drop = latest_settled_drop(TOMORROW)
    assert drop["day"] == "2026-11-02"
    outcomes = sorted(r["outcome"] for r in drop["results"])
    assert outcomes == ["lost", "won"]


def test_social_results_endpoint(api, monkeypatch):
    client, m, _ = api
    import nigeria.whatsapp_drop as wd
    monkeypatch.setattr(wd, "latest_settled_drop", lambda now=None: {"day": "2026-11-08", "results": [
        {"league": "E0", "home": "Man City", "away": "Fulham", "selection": "Home", "outcome": "lost", "score": "0-1",
         "pick_label": "H", "match_date": "2026-11-08"}]})
    body = client.get("/social/free-results").json()
    assert body["day"] == "2026-11-08"
    assert body["results"] == [{"league": "E0", "home": "Manchester City", "away": "Fulham",
                                "selection": "Home", "outcome": "lost", "score": "0-1"}]


def test_social_results_selection_uses_display_names(api, monkeypatch):
    """The 30 Nov results card read "Pick · Buyuksehyr or Draw" under a fixture
    titled Basaksehir: the selection kept football-data's feed name while
    home/away were already display names. Both must name the club the same."""
    client, m, _ = api
    import nigeria.whatsapp_drop as wd
    monkeypatch.setattr(wd, "latest_settled_drop", lambda now=None: {"day": "2026-11-29", "results": [
        {"league": "T1", "home": "Eyupspor", "away": "Buyuksehyr", "selection": "Buyuksehyr or Draw",
         "outcome": "won", "score": "1-5", "pick_label": "X2", "match_date": "2026-11-29"},
        {"league": "SP1", "home": "Elche", "away": "Ath Madrid", "selection": "Ath Madrid or Draw",
         "outcome": "won", "score": "0-2", "pick_label": "X2", "match_date": "2026-11-29"}]})
    rows = client.get("/social/free-results").json()["results"]
    assert [(r["away"], r["selection"]) for r in rows] == [
        ("Istanbul Basaksehir", "Istanbul Basaksehir or Draw"),
        ("Atletico Madrid", "Atletico Madrid or Draw")]
