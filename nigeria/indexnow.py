"""IndexNow: tell Bing (and the other IndexNow engines) what changed today.

Bing feeds ChatGPT's web search, and a new site waits days for a crawl:
on 16 Nov 2026 Google had indexed 232 of ~1,200 known pages. New fixture
pages appear every day and played matches turn into result pages, so
waiting for a crawler costs the days a match page is worth anything.

Once a day, after the 03:00 refresh, this reads the LIVE sitemap and sends:
- URLs not seen before (new fixture, team or hub pages)
- URLs that just left the sitemap (a match was played: its page is now a
  result page, or it is gone and the engine should recrawl and drop it)
- the pages that change every day (DAILY_PATHS)
indexnow_urls remembers what was sent. The key is public by design:
IndexNow checks it against web/public/<key>.txt on the site itself.
"""
from __future__ import annotations

import re
from typing import Callable

import requests

from nigeria.db import IS_POSTGRES, ensure_schema, get_conn, now_iso

SITE = "https://bankerai.ng"
HOST = "bankerai.ng"
KEY = "05a905eea634561bca3152070c94b7e4"
KEY_LOCATION = f"{SITE}/{KEY}.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"
MAX_URLS = 10_000   # IndexNow's per-request limit

DAILY_PATHS = (
    "/", "/banker-of-the-day", "/picks", "/track-record",
    "/predictions", "/predictions/today", "/predictions/tomorrow", "/predictions/weekend",
)


def sitemap_urls(fetch: Callable[[str], str] | None = None) -> set[str]:
    """Every <loc> in the live sitemap. Raises if it cannot be read: an empty
    set here would mark every page as dropped and resubmit the whole site."""
    get = fetch or (lambda url: requests.get(url, timeout=30).text)
    body = get(f"{SITE}/sitemap.xml")
    urls = set(re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", body))
    if not urls:
        raise RuntimeError("sitemap has no URLs")
    return {u for u in urls if u.startswith(SITE)}


def plan(current: set[str]) -> tuple[set[str], set[str]]:
    """(new, dropped) against what was sent before."""
    ensure_schema()
    with get_conn() as c:
        rows = c.execute("SELECT url, in_sitemap FROM indexnow_urls").fetchall()
    known: dict[str, int] = {}
    for r in rows:
        d = r._d if IS_POSTGRES else dict(r)
        known[d["url"]] = int(d["in_sitemap"])
    new = current - set(known)
    dropped = {u for u, listed in known.items() if listed and u not in current}
    return new, dropped


def _record(current: set[str], sent: set[str], dropped: set[str]) -> None:
    ts = now_iso()
    with get_conn() as c:
        for url in sent:
            c.execute(
                "INSERT INTO indexnow_urls (url, in_sitemap, last_submitted) VALUES (?, ?, ?) "
                "ON CONFLICT (url) DO UPDATE SET in_sitemap = excluded.in_sitemap, "
                "last_submitted = excluded.last_submitted",
                (url, 1 if url in current else 0, ts),
            )
        for url in dropped - sent:
            c.execute("UPDATE indexnow_urls SET in_sitemap = 0 WHERE url = ?", (url,))


def submit(urls: list[str], post: Callable[..., requests.Response] | None = None) -> int:
    """POST one batch. Returns the HTTP status (200/202 = accepted)."""
    send = post or requests.post
    resp = send(ENDPOINT, json={"host": HOST, "key": KEY, "keyLocation": KEY_LOCATION,
                               "urlList": urls}, timeout=30)
    return int(resp.status_code)


def run(*, fetch=None, post=None) -> dict:
    current = sitemap_urls(fetch)
    new, dropped = plan(current)
    daily = {SITE + p for p in DAILY_PATHS}
    batch = sorted(new | dropped | daily)
    statuses = []
    sent: set[str] = set()
    for i in range(0, len(batch), MAX_URLS):
        chunk = batch[i:i + MAX_URLS]
        status = submit(chunk, post)
        statuses.append(status)
        if status in (200, 202):
            sent.update(chunk)
    _record(current, sent, dropped)
    return {"sitemap_urls": len(current), "new": len(new), "dropped": len(dropped),
            "submitted": len(sent), "statuses": statuses}
