"""www.bankerai.ng must redirect to bankerai.ng.

On 23 Nov 2026 www served the whole site with a 200. A password reset
requested on www asked Supabase for https://www.bankerai.ng/auth/callback,
which is not on the auth redirect allow list (only https://bankerai.ng/**
was), so Supabase fell back to the bare homepage and the reset never
completed. Two hosts also split sign-ins (a session lives per origin) and
gave Google two copies of every page.
"""
import json
from pathlib import Path

VERCEL = json.loads((Path(__file__).resolve().parents[1] / "vercel.json").read_text(encoding="utf-8"))


def test_www_redirects_permanently_to_the_apex_keeping_the_path():
    rules = [r for r in VERCEL.get("redirects", [])
             if {"type": "host", "value": "www.bankerai.ng"} in r.get("has", [])]
    assert len(rules) == 1
    rule = rules[0]
    assert rule["source"] == "/(.*)"
    assert rule["destination"] == "https://bankerai.ng/$1"
    assert rule["permanent"] is True
