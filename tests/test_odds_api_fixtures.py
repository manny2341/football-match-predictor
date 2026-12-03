"""The Odds API events list as the last schedule source (club/fetch_fixtures.py)."""
import pandas as pd

import club.fetch_fixtures as ff


class _Resp:
    def __init__(self, payload, status=200):
        self._p, self.status_code = payload, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("http %s" % self.status_code)

    def json(self):
        return self._p


def _point_data_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)


def test_events_become_fixtures_with_our_team_names(monkeypatch, tmp_path):
    _point_data_dir(monkeypatch, tmp_path)
    future = (pd.Timestamp.utcnow() + pd.Timedelta(days=3)).isoformat()
    events = [
        {"commence_time": future, "home_team": "Legia Warsaw", "away_team": "Lech Poznan"},
        {"commence_time": future, "home_team": "Nowhere United", "away_team": "Widzew Lodz"},
    ]
    seen = {}

    def get(url, params, timeout):
        seen.update(url=url, params=params)
        return _Resp(events)

    path = ff.fetch_odds_api_fixtures("POL", api_key="k", get=get)
    assert "soccer_poland_ekstraklasa" in seen["url"]
    df = pd.read_csv(path)
    first = df.iloc[0]
    assert (first["HomeTeam"], first["AwayTeam"], bool(first["Predictable"])) == ("Legia", "Lech Poznan", True)
    # An unknown club is listed under the provider's name and never priced.
    second = df.iloc[1]
    assert second["HomeTeam"] == "Nowhere United" and not bool(second["Predictable"])


def test_no_key_or_unsupported_league_does_nothing(monkeypatch, tmp_path):
    _point_data_dir(monkeypatch, tmp_path)
    monkeypatch.delenv("ODDS_API_KEY", raising=False)
    assert ff.fetch_odds_api_fixtures("POL", get=lambda *a, **k: 1 / 0) is None
    assert ff.fetch_odds_api_fixtures("ROU", api_key="k", get=lambda *a, **k: 1 / 0) is None


def test_a_failed_request_is_not_an_empty_schedule(monkeypatch, tmp_path, capsys):
    _point_data_dir(monkeypatch, tmp_path)
    assert ff.fetch_odds_api_fixtures("SWZ", api_key="secret-key",
                                      get=lambda *a, **k: _Resp([], status=401)) is None
    assert not (tmp_path / "SWZ" / "fixtures.csv").exists()
    assert "secret-key" not in capsys.readouterr().out


def test_provider_spellings_with_polish_letters_resolve():
    # Ł has no accent-free form, so these need the explicit map (3 Dec 2026).
    known = {"Widzew Lodz", "Slask Wroclaw", "Wisla Plock", "Cracovia", "Young Boys", "Grasshoppers"}
    pol = {**ff.ESPN_TEAM_ALIASES.get("POL", {}), **ff.ODDS_API_TEAM_ALIASES["POL"]}
    swz = {**ff.ESPN_TEAM_ALIASES.get("SWZ", {}), **ff.ODDS_API_TEAM_ALIASES["SWZ"]}
    assert ff.resolve_team_name("Widzew Łódź", known, pol) == "Widzew Lodz"
    assert ff.resolve_team_name("Śląsk Wrocław", known, pol) == "Slask Wroclaw"
    assert ff.resolve_team_name("BSC Young Boys", known, swz) == "Young Boys"
    assert ff.resolve_team_name("Grasshopper Zürich", known, swz) == "Grasshoppers"
