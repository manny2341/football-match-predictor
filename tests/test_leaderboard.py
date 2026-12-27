"""Public leaderboard trust boundaries."""


def test_leaderboard_uses_only_settled_published_rows(api, monkeypatch):
    client, module, _ = api
    rows = [
        {"league": "E0", "pick_prob": 0.72, "correct": True},
        {"league": "E0", "pick_prob": 0.72, "correct": False},
        {"league": "E0", "pick_prob": 0.72, "correct": True},
    ]
    monkeypatch.setattr(module, "all_picks", lambda graded_only=False: rows)

    # A leaderboard request must never wake the backtest/model pipeline. The
    # public denominator has to be reproducible from picks_history alone.
    import club.multi_market_picks as multi_market
    monkeypatch.setattr(
        multi_market,
        "rank_multi_market",
        lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError("backtest called")),
    )

    response = client.get("/leaderboard")

    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "live"
    assert body["total"] == 3
    assert body["correct"] == 2
    assert body["per_league"][0]["rated"] is False
    assert body["per_league"][0]["min_sample"] == 5
    assert body["per_bucket"][0]["rated"] is False
    assert body["per_bucket"][0]["min_sample"] == 10


def test_leaderboard_empty_state_is_not_backfilled(api, monkeypatch):
    client, module, _ = api
    monkeypatch.setattr(module, "all_picks", lambda graded_only=False: [])

    response = client.get("/leaderboard")

    assert response.status_code == 200
    assert response.json() == {
        "total": 0,
        "correct": 0,
        "rate": 0,
        "per_league": [],
        "per_bucket": [],
        "source": "empty",
    }


def _settled(db, league, results):
    with db.get_conn() as c:
        for i, (prob, correct) in enumerate(results):
            c.execute(
                "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
                "pick_prob, confidence, fair_odds, correct, created_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,'2026-10-01T00:00:00')",
                (f"2026-10-{i + 1:02d}", league, f"H{i}", f"A{i}", "Home", "H", prob, prob, 1.5, correct))


def test_one_leagues_record_matches_its_leaderboard_row(api):
    import nigeria.db as db
    client, _, _ = api
    _settled(db, "SP1", [(0.8, 1), (0.7, 1), (0.6, 0), (0.7, 1), (0.7, 1), (0.9, None)])
    _settled(db, "E0", [(0.7, 0)])

    record = client.get("/leaderboard/sp1").json()
    row = next(r for r in client.get("/leaderboard").json()["per_league"] if r["league"] == "SP1")
    assert (record["correct"], record["n"], record["rated"]) == (4, 5, True)
    assert record == {**row, "avg_conf": record["avg_conf"]}
    assert abs(record["avg_conf"] - row["avg_conf"]) < 1e-9


def test_a_record_with_nothing_settled_or_an_unknown_league(api):
    client, _, _ = api
    empty = client.get("/leaderboard/SP1").json()
    assert (empty["n"], empty["rated"], empty["name"]) == (0, False, "La Liga")
    assert client.get("/leaderboard/NOPE").status_code == 404


def test_cups_and_national_teams_are_named_not_coded(api, monkeypatch):
    client, module, _ = api
    rows = [{"league": lg, "pick_prob": 0.7, "correct": 1} for lg in ("UCL", "NATIONS", "AFCONQ")]
    monkeypatch.setattr(module, "all_picks", lambda graded_only=False: rows)
    names = {r["league"]: r["name"] for r in client.get("/leaderboard").json()["per_league"]}
    assert names == {"UCL": "UEFA Champions League", "NATIONS": "UEFA Nations League",
                     "AFCONQ": "AFCON Qualifying"}


def test_the_whole_ledger_is_read_once_a_minute_not_once_a_visitor(api, monkeypatch):
    client, module, _ = api
    reads = []

    def rows(graded_only=False):
        reads.append(1)
        return [{"league": "E0", "pick_prob": 0.7, "correct": 1}] * len(reads)

    monkeypatch.setattr(module, "all_picks", rows)
    assert client.get("/leaderboard").json()["total"] == 1
    assert client.get("/leaderboard").json()["total"] == 1
    assert len(reads) == 1
    stamp, body = module._LEADERBOARD_CACHE
    monkeypatch.setattr(module, "_LEADERBOARD_CACHE", (stamp - 61, body))
    assert client.get("/leaderboard").json()["total"] == 2
