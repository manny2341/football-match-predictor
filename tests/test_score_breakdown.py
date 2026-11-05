"""Diamond correct-score breakdown: built from the same grid as top_scores,
internally consistent, and only ever sent to a verified Diamond caller."""
import pytest

from club.predict import build_markets, build_score_breakdown


@pytest.mark.parametrize("lam_h,lam_a,rho", [(1.5, 1.1, -0.1), (0.6, 2.4, -0.05), (2.8, 0.4, 0.0)])
def test_breakdown_is_the_top_scores_grid(lam_h, lam_a, rho):
    sb = build_score_breakdown(lam_h, lam_a, rho)
    shown = sum(map(sum, sb["grid"]))
    assert shown + sb["other"] == pytest.approx(1.0, abs=1e-9)
    assert sum(e["p"] for e in sb["exact_goals"]) == pytest.approx(1.0, abs=1e-9)
    # Its first five scores are exactly the five everyone already sees.
    top5 = build_markets(lam_h, lam_a, rho=rho)["top_scores"]
    assert [(s["h"], s["a"]) for s in sb["top"][:5]] == [(s["h"], s["a"]) for s in top5]
    assert [s["p"] for s in sb["top"][:5]] == pytest.approx([s["p"] for s in top5])
    # Each listed score agrees with its grid cell, and fair odds are 1/p.
    for s in sb["top"]:
        if s["h"] <= 5 and s["a"] <= 5:
            assert sb["grid"][s["h"]][s["a"]] == pytest.approx(s["p"])
        assert s["fair_odds"] == pytest.approx(1 / s["p"], rel=0.01)
    assert [e["goals"] for e in sb["exact_goals"]] == ["0", "1", "2", "3", "4", "5", "6+"]


def _member(client, sign_in, email, tier, ip):
    from nigeria.db import update_user_tier
    sign_in(email)
    h = {"Authorization": "Bearer t", "X-Forwarded-For": ip}
    client.post("/auth/ensure_user", json={}, headers=h)
    if tier != "free":
        update_user_tier(email=email, tier=tier)
    return h


def _predict(client, h=None):
    return client.post("/predict", json={"league": "E0", "home": "Arsenal", "away": "Chelsea"},
                       headers=h or {}).json()


def test_only_diamond_receives_the_breakdown(api, monkeypatch):
    client, m, sign_in = api
    monkeypatch.setattr(m, "ANON_PREDICT_DAILY_LIMIT", 999)

    d = _predict(client, _member(client, sign_in, "diamond@example.com", "diamond", "197.210.9.1"))
    sb = d["score_breakdown"]
    assert len(sb["grid"]) == 6 and len(sb["top"]) == 10
    assert [(s["h"], s["a"]) for s in sb["top"][:5]] == [(s["h"], s["a"]) for s in d["top_scores"]]
    assert "score_breakdown_locked" not in d

    for tier, ip in (("gold", "197.210.9.2"), ("silver", "197.210.9.3"), ("free", "197.210.9.4")):
        d = _predict(client, _member(client, sign_in, f"{tier}@example.com", tier, ip))
        assert "score_breakdown" not in d, tier
        assert d["score_breakdown_locked"] is True, tier

    sign_in(None)
    d = _predict(client, {"X-Forwarded-For": "197.210.9.5"})
    assert "score_breakdown" not in d
