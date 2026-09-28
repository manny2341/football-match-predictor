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

