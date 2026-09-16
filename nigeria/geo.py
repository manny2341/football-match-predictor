"""
IP-based geo-restriction for the Africa launch.

Two layers of defence recommended:
  1. This module (works everywhere — Streamlit Cloud, Railway, local).
  2. Cloudflare firewall rule in front of the domain (blocks bots too).

Use both once you buy a domain. This alone is enough for early launch.
"""
from __future__ import annotations

import streamlit as st
import requests

from nigeria.config import ALLOWED_COUNTRIES, BRAND_NAME, DEV_MODE, PRIMARY_COUNTRY
from nigeria.email import SUPPORT_EMAIL


@st.cache_data(ttl=3600)
def _lookup_country(ip: str) -> str:
    """ipapi.co free tier: 30k req/mo. Cache by IP for 1h to stay well under."""
    if not ip:
        return "??"
    try:
        r = requests.get(f"https://ipapi.co/{ip}/country/", timeout=3)
        if r.status_code == 200 and len(r.text.strip()) == 2:
            return r.text.strip().upper()
    except Exception:
        pass
    return "??"


def get_country() -> str:
    """Detect visitor country from Streamlit request headers."""
    try:
        headers = st.context.headers
    except Exception:
        return "??"
    ip_header = headers.get("X-Forwarded-For") or headers.get("X-Real-Ip") or ""
    ip = ip_header.split(",")[0].strip()
    return _lookup_country(ip)


def block_if_not_allowed() -> None:
    """
    Call at the top of a Streamlit page. If the visitor is outside our launch
    region we render a friendly "coming soon" page and st.stop() the script.

    In DEV_MODE this is a no-op so you can develop locally.
    """
    if DEV_MODE:
        return

    country = get_country()
    if country in ALLOWED_COUNTRIES:
        return
    if country == "??":
        # Geo lookup failed — let them through rather than block on false positive
        return

    st.markdown(
        f"""
        <div style='max-width:640px;margin:80px auto;text-align:center;
                    font-family:-apple-system, sans-serif'>
          <div style='font-size:64px'>🌍</div>
          <h1 style='color:#e8f5e8'>Not quite yet</h1>
          <p style='color:#8ea896;font-size:18px;line-height:1.6'>
            <strong>{BRAND_NAME}</strong> is launching in Nigeria first, then
            expanding across West &amp; East Africa.<br><br>
            Right now we've detected you're outside our launch region.<br>
            Drop your email and we'll ping you when we open up.
          </p>
          <a href='mailto:{SUPPORT_EMAIL}?subject=Waitlist%20{country}'
             style='display:inline-block;margin-top:16px;padding:12px 32px;
                    background:#008751;color:white;border-radius:8px;
                    text-decoration:none;font-weight:600'>
            Join international waitlist
          </a>
        </div>
        """,
        unsafe_allow_html=True,
    )
    st.stop()
