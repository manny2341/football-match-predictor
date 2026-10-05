"""What the funnel records, and what it must never record.

Two separate promises are under test:

  * The funnel report is only as honest as its rows. A wall event written three
    times in one second turns one visitor into three, and every rate computed
    from it is then wrong in the flattering direction. That happened.
  * No raw IP address is ever stored. The anonymous quota needs to tell
    networks apart, which it does with a salted hash — the moment an address
    itself lands in a row, a quota mechanism has quietly become a log of who
    visited.
"""
import json
import threading
from concurrent.futures import ThreadPoolExecutor
import subprocess
import sys
import textwrap
from pathlib import Path

from nigeria.config import ANONYMOUS_PREDICTS_PER_DAY, TIERS

FIXTURE = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}
REPO = Path(__file__).resolve().parent.parent


def _events(db, event_type):
    with db.get_conn() as c:
        return c.execute(
            "SELECT user_email, event_data FROM analytics_events WHERE event_type=?",
            (event_type,),
        ).fetchall()


def test_the_wall_is_recorded_once_per_network_per_day(api, net):
    """Not once per rejected request.

    A visitor who taps predict again, or leaves the tab open behind a retry,
    must not read as several people hitting the wall.
    """
    import nigeria.db as db

    client, m, _ = api
    headers = net()
    teams = client.get("/teams", params={"league": "E0"}).json()
    fixtures = [
        {"league": "E0", "home": teams[0], "away": teams[i + 1]}
        for i in range(ANONYMOUS_PREDICTS_PER_DAY + 1)
    ]
    for fixture in fixtures:
        client.post("/predict", json=fixture, headers=headers)
    # Retrying the rejected unique fixture must not create another wall event.
    for _ in range(5):
        client.post("/predict", json=fixtures[-1], headers=headers)

    assert len(_events(db, "predict_limit_hit")) == 1


def test_no_raw_ip_address_is_ever_stored(api, net):
    import re

    import nigeria.db as db

    client, m, sign_in = api
    headers = net()
    address = headers["X-Forwarded-For"]

    for _ in range(ANONYMOUS_PREDICTS_PER_DAY + 1):
        client.post("/predict", json=FIXTURE, headers=headers)
    sign_in("new-account@example.com")
    client.post("/auth/ensure_user", json={},
                headers={"Authorization": "Bearer t", **headers})

    with db.get_conn() as c:
        rows = c.execute(
            "SELECT user_email, coalesce(event_data,'') FROM analytics_events"
        ).fetchall()

    octets = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
    for email, data in rows:
        assert address not in email and address not in data
        assert not octets.search(email), f"raw address in user_email: {email}"
        assert not octets.search(data), f"raw address in event_data: {data}"


def test_anonymous_rows_are_marked_as_networks_not_people(api, net):
    """The funnel counts these separately and says so in its output. If the
    prefix ever changed, anonymous networks would silently be counted as
    accounts and the conversion rate would be nonsense."""
    import nigeria.db as db

    client, m, _ = api
    client.post("/predict", json=FIXTURE, headers=net())

    rows = _events(db, "predict_call")
    assert rows and all(email.startswith("ip:") for email, _ in rows)


def test_account_creation_records_the_network_it_came_from(api, net):
    """This is the join that answers "did the prompt work". Without it the
    funnel can only report the two ends and nothing in between."""
    import nigeria.db as db

    client, m, sign_in = api
    headers = net()
    sign_in("linked@example.com")

    r = client.post("/auth/ensure_user", json={},
                    headers={"Authorization": "Bearer t", **headers})
    assert r.json()["created"] is True

    rows = _events(db, "account_created_on_login")
    assert len(rows) == 1
    payload = json.loads(rows[0][1])
    assert payload["from_network"].startswith("ip:")


def test_signing_in_again_is_not_a_new_account(api, net):
    """Every returning sign-in would otherwise inflate signups, and the
    conversion rate with it."""
    import nigeria.db as db

    client, m, sign_in = api
    headers = {"Authorization": "Bearer t", **net()}
    sign_in("returning@example.com")

    first = client.post("/auth/ensure_user", json={}, headers=headers).json()
    second = client.post("/auth/ensure_user", json={}, headers=headers).json()

    assert first["created"] is True
    assert second["created"] is False
    assert len(_events(db, "account_created_on_login")) == 1


def test_simultaneous_first_sign_in_creates_one_account(api, monkeypatch):
    """The database, not request timing, decides which signup creates the row."""
    import nigeria.db as db

    barrier = threading.Barrier(2)
    codes = iter(("BKRA01", "BKRA02"))
    code_lock = threading.Lock()

    def racing_code():
        with code_lock:
            code = next(codes)
        barrier.wait(timeout=5)
        return code

    monkeypatch.setattr(db, "new_referral_code", racing_code)
    args = dict(name="", email="race@example.com", whatsapp="")
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: db.create_user(**args), range(2)))

    assert sorted(created for _, created in results) == [False, True]
    assert len({code for code, _ in results}) == 1
    with db.get_conn() as c:
        assert c.execute(
            "SELECT count(*) FROM users WHERE email = ?", ("race@example.com",)
        ).fetchone()[0] == 1


def _boots_with_anonymous_allowance(value: int) -> bool:
    """Import the API in a fresh process with the anonymous allowance patched.

    A subprocess because the guard is an assert at import time, and the module
    is already imported in this one.
    """
    script = textwrap.dedent(f"""
        import nigeria.config as cfg
        cfg.ANONYMOUS_PREDICTS_PER_DAY = {value}
        import api.main
    """)
    r = subprocess.run([sys.executable, "-c", script], cwd=REPO,
                       capture_output=True, text=True)
    return r.returncode == 0


def test_the_api_refuses_to_start_if_signing_up_buys_nothing():
    """The ladder is the product. If the anonymous allowance ever meets or
    exceeds the free one, the signup prompt is asking people to register for
    something they already have — and the API should not serve that at all."""
    free = TIERS["Free"]["predicts_per_day"]

    assert not _boots_with_anonymous_allowance(free), "equal allowances must not boot"
    assert not _boots_with_anonymous_allowance(free + 3), "an inverted ladder must not boot"
    assert _boots_with_anonymous_allowance(free - 1), "a valid ladder must boot"
