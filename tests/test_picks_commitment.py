"""Public slate commitments expose only the reproducible free-tier proof."""
import datetime
import hashlib


def _future(days: int) -> str:
    return (datetime.date.today() + datetime.timedelta(days=days)).isoformat()


def _seed_public_slate() -> None:
    from nigeria.db import record_pick

    for index in range(5):
        probability = 0.55 + index / 100
        record_pick(
            match_date=_future(index + 1),
            league="E0",
            home=f"Home {index}",
            away=f"Away {index}",
            pick_label="H",
            pick_team=f"Home {index}",
            pick_prob=probability,
            confidence=probability,
            fair_odds=round(1 / probability, 2),
            market="1X2",
            selection="H",
            reasons='["private model explanation"]',
        )


def test_commitment_is_reproducible_and_limited_to_the_public_slate(api):
    client, _, _ = api
    _seed_public_slate()

    response = client.get("/picks/commitment")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    payload = response.json()

    assert payload["schema_version"] == "bankerai-public-slate-v1"
    assert payload["scope"] == "anonymous_upcoming"
    assert payload["hash_algorithm"] == "SHA-256"
    assert payload["pick_count"] == 3
    assert len(payload["picks"]) == len(payload["canonical_rows"]) == 3
    assert set(payload["picks"][0]) == {
        "date", "league", "home", "away", "pick_team", "pick_prob", "fair_odds",
    }

    reconstructed = [
        "|".join((
            pick["date"], pick["league"], pick["home"], pick["away"],
            pick["pick_team"], f"{pick['pick_prob']:.4f}", f"{pick['fair_odds']:.2f}",
        ))
        for pick in payload["picks"]
    ]
    assert reconstructed == payload["canonical_rows"]
    expected = hashlib.sha256("\n".join(reconstructed).encode()).hexdigest()
    assert payload["commitment"] == expected


def test_commitment_is_identity_independent_and_stable(api):
    client, _, sign_in = api
    _seed_public_slate()
    anonymous = client.get("/picks/commitment").json()

    sign_in("diamond@example.com")
    identified = client.get(
        "/picks/commitment", headers={"Authorization": "Bearer paid-user-token"},
    ).json()

    assert identified["pick_count"] == 3
    assert identified["picks"] == anonymous["picks"]
    assert identified["canonical_rows"] == anonymous["canonical_rows"]
    assert identified["commitment"] == anonymous["commitment"]


def test_paused_international_rows_are_filtered_before_public_cap(api, monkeypatch):
    """An old future ledger row remains auditable but cannot displace one of
    the three anonymous recommendations after its model is paused."""
    from club import international
    from nigeria.db import record_pick

    monkeypatch.setattr(international, "international_model_status", lambda: {
        "ready_for_automated_picks": False,
    })
    for index in range(3):
        probability = 0.90 - index / 100
        record_pick(
            match_date=_future(1), league="NATIONS",
            home=f"Nation {index}", away=f"Opponent {index}",
            pick_label="H", pick_team=f"Nation {index}",
            pick_prob=probability, confidence=probability,
            fair_odds=round(1 / probability, 2), market="1X2", selection="H",
        )
    _seed_public_slate()

    payload = api[0].get("/picks/commitment").json()

    assert payload["pick_count"] == 3
    assert {pick["league"] for pick in payload["picks"]} == {"E0"}


def test_free_slate_spends_its_three_picks_on_three_matches(api):
    """On 2 Nov the free three were Benfica "1X", Benfica "Draw No Bet" and one
    other match: two picks on one fixture are close to the same bet."""
    from nigeria.db import record_pick

    client, _, _ = api
    day = _future(1)
    rows = [
        ("Benfica", "Alverca", "1X", 0.935),
        ("Benfica", "Alverca", "DNB_H", 0.928),
        ("Derby", "Norwich", "X2", 0.81),
        ("Porto", "Braga", "H", 0.70),
    ]
    for home, away, label, prob in rows:
        record_pick(
            match_date=day, league="P1", home=home, away=away, pick_label=label,
            pick_team=home, pick_prob=prob, confidence=prob,
            fair_odds=round(1 / prob, 2), market="x", selection=label,
        )

    free = client.get("/picks?mode=upcoming&n=3").json()["picks"]
    assert [(p["home"], p["pick_label"]) for p in free] == [
        ("Benfica", "1X"), ("Derby", "X2"), ("Porto", "H"),
    ]
    committed = client.get("/picks/commitment").json()["picks"]
    assert [(p["home"], p["pick_prob"]) for p in committed] == [
        (p["home"], p["pick_prob"]) for p in free
    ]
