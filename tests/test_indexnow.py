"""IndexNow: send only what changed, record only what was accepted, and
never mistake an unreadable sitemap for a site with no pages."""
from pathlib import Path

import pytest

from nigeria import indexnow as ix

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://bankerai.ng"


def sitemap(*paths):
    return "<urlset>" + "".join(f"<url><loc>{SITE}{p}</loc></url>" for p in paths) + "</urlset>"


class Post:
    def __init__(self, status=200):
        self.status, self.calls = status, []

    def __call__(self, url, json, timeout):
        self.calls.append(json)
        return type("R", (), {"status_code": self.status})()


def test_key_file_is_served_from_the_site():
    assert (ROOT / "web" / "public" / f"{ix.KEY}.txt").read_text() == ix.KEY
    assert ix.KEY_LOCATION == f"{SITE}/{ix.KEY}.txt"


def test_first_run_sends_everything_then_only_changes(api):
    post = Post()
    first = ix.run(fetch=lambda u: sitemap("/", "/predictions/a-vs-b", "/predictions/c-vs-d"), post=post)
    sent = set(post.calls[0]["urlList"])
    assert {f"{SITE}/predictions/a-vs-b", f"{SITE}/predictions/c-vs-d", f"{SITE}/banker-of-the-day"} <= sent
    assert post.calls[0]["key"] == ix.KEY and post.calls[0]["host"] == "bankerai.ng"
    assert first["new"] == 3

    # Next day: a-vs-b was played (left the sitemap), e-vs-f is new.
    post2 = Post()
    second = ix.run(fetch=lambda u: sitemap("/", "/predictions/c-vs-d", "/predictions/e-vs-f"), post=post2)
    sent2 = set(post2.calls[0]["urlList"])
    assert f"{SITE}/predictions/e-vs-f" in sent2          # new
    assert f"{SITE}/predictions/a-vs-b" in sent2          # now a result page
    assert f"{SITE}/predictions/c-vs-d" not in sent2      # unchanged
    assert (second["new"], second["dropped"]) == (1, 1)

    # A dropped URL is sent once, not every day after.
    post3 = Post()
    ix.run(fetch=lambda u: sitemap("/", "/predictions/c-vs-d", "/predictions/e-vs-f"), post=post3)
    assert f"{SITE}/predictions/a-vs-b" not in set(post3.calls[0]["urlList"])


def test_rejected_batch_is_retried_next_run(api):
    ix.run(fetch=lambda u: sitemap("/predictions/a-vs-b"), post=Post(status=429))
    retry = Post()
    ix.run(fetch=lambda u: sitemap("/predictions/a-vs-b"), post=retry)
    assert f"{SITE}/predictions/a-vs-b" in retry.calls[0]["urlList"]


def test_unreadable_sitemap_sends_nothing(api):
    ix.run(fetch=lambda u: sitemap("/predictions/a-vs-b"), post=Post())
    post = Post()
    with pytest.raises(RuntimeError):
        ix.run(fetch=lambda u: "<html>error</html>", post=post)
    assert post.calls == []


def test_admin_endpoint_is_token_gated(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", "ix-token")
    assert client.post("/admin/indexnow_ping", headers={"X-Admin-Token": "nope"}).status_code == 401
    monkeypatch.setattr(ix, "run", lambda: {"sitemap_urls": 1, "new": 1, "dropped": 0, "submitted": 9, "statuses": [200]})
    r = client.post("/admin/indexnow_ping", headers={"X-Admin-Token": "ix-token"})
    assert r.status_code == 200 and r.json()["submitted"] == 9
