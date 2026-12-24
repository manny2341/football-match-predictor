"""A new deploy must not take visitors until it has loaded its data.

Railway sends traffic to a new container as soon as the healthcheck passes.
The healthcheck was "/", which answers the moment the process starts, so every
deploy moved all visitors onto a server that spent the next ~10 minutes
downloading results and rebuilding features. On 24 Dec 2026 /teams/results
took 65 s and /picks/pool timed out in that window.

The other half matters as much: Railway keeps calling the same healthcheck
after the switch and restarts a container that fails it. A server that says
"not ready" when nobody else is serving would be an outage, or a restart loop.
"""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.readiness import Gate


@pytest.fixture
def serving():
    """Start a real server standing in for whatever the public address reaches."""
    running = []

    def start(body, status=200):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(status)
                self.end_headers()
                self.wfile.write(json.dumps(body).encode())

            def log_message(self, *_):
                pass

        srv = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        running.append(srv)
        return srv, f"http://127.0.0.1:{srv.server_port}/"

    yield start
    for srv in running:
        srv.shutdown()
        srv.server_close()


def gate(url, tag="new", **kw):
    return Gate(url=url, tag=tag, **{"poll": 0.02, "max_wait": 30, **kw})


def opens_within(g, seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if g.ready:
            return True
        time.sleep(0.01)
    return g.ready


def test_waits_while_the_previous_deploy_is_answering(serving):
    _, url = serving({"ok": True, "deployment": "old"})
    g = gate(url)
    g.start()
    assert not opens_within(g, 0.4)
    g.open("warm-up finished")
    assert g.ready


def test_waits_for_a_previous_deploy_that_predates_the_tag(serving):
    _, url = serving({"ok": True})
    g = gate(url)
    g.start()
    assert not opens_within(g, 0.4)


def test_opens_at_once_when_the_public_address_reaches_this_server(serving):
    # A crash restart: Railway already routes to this deployment.
    _, url = serving({"ok": True, "deployment": "new"})
    g = gate(url)
    g.start()
    assert opens_within(g, 2)


def test_opens_when_nobody_is_answering(serving):
    srv, url = serving({})
    srv.shutdown()
    srv.server_close()
    g = gate(url)
    g.start()
    assert opens_within(g, 3)


def test_opens_when_the_previous_deploy_is_only_returning_errors(serving):
    _, url = serving({"message": "Application failed to respond"}, status=502)
    g = gate(url)
    g.start()
    assert opens_within(g, 3)


def test_opens_when_the_previous_deploy_dies_part_way_through(serving):
    srv, url = serving({"ok": True, "deployment": "old"})
    g = gate(url)
    g.start()
    assert not opens_within(g, 0.2)
    srv.shutdown()
    srv.server_close()
    assert opens_within(g, 3)


def test_one_failed_look_is_not_proof_that_nobody_is_answering(serving):
    answers = iter([None, {"deployment": "old"}])
    g = gate("http://unused/", max_wait=30)
    g._look = lambda: ("nobody" if next(answers, "old") is None else "other")
    g.start()
    assert not opens_within(g, 0.4)


def test_opens_after_the_longest_wait_even_if_loading_never_finishes(serving):
    _, url = serving({"ok": True, "deployment": "old"})
    g = gate(url, max_wait=0.3)
    g.start()
    assert not g.ready
    assert opens_within(g, 3)


def test_is_open_from_the_start_outside_railway():
    g = Gate.from_env({})
    g.start()
    assert g.ready


def test_railway_settings_give_the_public_address_and_a_tag():
    g = Gate.from_env({"RAILWAY_PUBLIC_DOMAIN": "api.example.test",
                       "RAILWAY_DEPLOYMENT_ID": "abc-123"})
    assert g.url == "https://api.example.test/"
    assert g.tag and "abc-123" not in g.tag


# ---- wired into the API ----------------------------------------------------
@pytest.fixture
def gated(monkeypatch):
    import api.main as main
    g = Gate(url="http://unused/", tag="me")
    monkeypatch.setattr(main, "_GATE", g)
    return main, g, TestClient(main.app)      # no context manager: no startup


def test_ready_is_503_until_open_then_stays_200(gated):
    _, g, client = gated
    assert client.get("/ready").status_code == 503
    g.open("test")
    assert client.get("/ready").status_code == 200


def test_ready_never_runs_out_of_requests(gated):
    # A 429 to Railway's check would read as a failing server.
    _, g, client = gated
    g.open("test")
    assert {client.get("/ready").status_code for _ in range(250)} == {200}


def test_root_still_answers_while_loading_and_names_the_deploy(gated):
    _, _, client = gated
    r = client.get("/")
    assert r.status_code == 200 and r.json()["ok"] is True
    assert r.json()["deployment"] == "me"


def _warm(main, monkeypatch, refresh):
    monkeypatch.setattr("club.fetch_fixtures.fetch_all_fixtures", lambda: None)
    monkeypatch.setattr("nigeria.refresh.refresh_match_data", refresh)
    monkeypatch.setattr(main, "refresh_leagues_cache", lambda: None)
    monkeypatch.setattr(main, "rank_diverse_pool", lambda **_: [])
    main.warm_pick_caches("startup", refresh_fixtures=True)


def test_opens_only_after_data_and_chances_are_loaded(gated, monkeypatch):
    main, g, _ = gated
    refreshed, priced = threading.Event(), threading.Event()
    monkeypatch.setattr(main, "_CHANCES_WORKING", False)

    def queue(codes=None):
        main._CHANCES_WORKING = True
    monkeypatch.setattr(main, "queue_chances", queue)
    _warm(main, monkeypatch, lambda: refreshed.wait(5) or {})
    assert not opens_within(g, 0.3)
    refreshed.set()
    assert not opens_within(g, 0.3)          # chances still being priced
    main._CHANCES_WORKING = False
    assert opens_within(g, 3)


def test_a_failed_data_load_still_opens(gated, monkeypatch):
    main, g, _ = gated
    monkeypatch.setattr(main, "queue_chances", lambda codes=None: None)

    def boom():
        raise RuntimeError("feed down")
    _warm(main, monkeypatch, boom)
    assert opens_within(g, 3)


def test_railway_checks_ready_and_allows_longer_than_the_longest_wait():
    from api.readiness import MAX_WAIT_SECONDS
    deploy = json.loads((Path(__file__).parents[1] / "railway.json").read_text())["deploy"]
    assert deploy["healthcheckPath"] == "/ready"
    assert deploy["healthcheckTimeout"] >= MAX_WAIT_SECONDS + 120
