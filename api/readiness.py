"""When a new deploy may start taking visitors.

Railway keeps the previous deploy serving until the new one's healthcheck
passes, so the healthcheck decides who does the waiting. It used to be "/",
which answers as soon as the process is up: visitors were moved at once onto a
server that spent the next ~10 minutes downloading results and rebuilding
features, and some requests took over a minute (24 Dec 2026). /ready answers
503 until that work is done, and the old server carries on meanwhile.

Railway also keeps calling the healthcheck once a deploy is live, and restarts
a container that keeps failing it. So holding back is only right while some
other server really is answering. After a crash nobody is, and a slow server
beats none: the gate looks at the public address and opens unless a different
deploy answers there. Once open it stays open. Every doubt opens it.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
import urllib.request

#: Open by then whatever happens, so a stuck download cannot block a deploy.
#: railway.json's healthcheckTimeout must stay well above this, or Railway
#: fails the deploy first.
MAX_WAIT_SECONDS = 10 * 60
#: Looks in a row that must find nobody before believing it: the previous
#: server can miss one while it is busy.
_NOBODY_LOOKS = 3


class Gate:
    def __init__(self, url: str | None, tag: str | None,
                 poll: float = 5.0, max_wait: float = MAX_WAIT_SECONDS) -> None:
        self.url, self.tag = url, tag
        self._poll, self._max_wait = poll, max_wait
        self._open = threading.Event()
        self._started = time.monotonic()

    @classmethod
    def from_env(cls, env) -> "Gate":
        domain, deployment = env.get("RAILWAY_PUBLIC_DOMAIN"), env.get("RAILWAY_DEPLOYMENT_ID")
        return cls(
            url=f"https://{domain}/" if domain else None,
            # Public on "/", so a digest rather than Railway's own id.
            tag=hashlib.sha256(deployment.encode()).hexdigest()[:12] if deployment else None)

    @property
    def ready(self) -> bool:
        return self._open.is_set()

    def open(self, why: str) -> None:
        if not self._open.is_set():
            self._open.set()
            print(f"[ready] taking visitors after {time.monotonic() - self._started:.0f}s: {why}")

    def start(self) -> None:
        if not (self.url and self.tag):
            self.open("not on Railway")
            return
        threading.Thread(target=self._watch, daemon=True, name="ready-gate").start()

    def _look(self) -> str:
        """Who answers at the public address: "other", "self" or "nobody"."""
        try:
            with urllib.request.urlopen(self.url, timeout=10) as r:
                body = json.loads(r.read(4096))
        except Exception:  # noqa: BLE001 - refused, timed out, 5xx or not our API
            return "nobody"
        return "self" if body.get("deployment") == self.tag else "other"

    def _watch(self) -> None:
        end, missed = time.monotonic() + self._max_wait, 0
        while not self.ready:
            if time.monotonic() >= end:
                self.open("still loading, but waited long enough")
                return
            who = self._look()
            if who == "self":
                self.open("visitors already reach this server")
                return
            missed = missed + 1 if who == "nobody" else 0
            if missed >= _NOBODY_LOOKS:
                self.open("no other server is answering")
                return
            self._open.wait(self._poll)
