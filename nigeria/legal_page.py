"""
Legal page renderer — invoked when someone visits landing.py with ?page=terms
or ?page=privacy. Reuses the same Streamlit process (no separate deploy needed).

Called from landing.py — kept as a helper module so landing.py stays readable.
"""
from __future__ import annotations

from pathlib import Path

import streamlit as st

from nigeria.config import BRAND_NAME, BRAND_EMOJI

LEGAL_DIR = Path(__file__).resolve().parent / "legal"

PAGES = {
    "terms": ("Terms of Service", "terms_of_service.md"),
    "privacy": ("Privacy Policy", "privacy_policy.md"),
}


def render(page: str) -> None:
    title, filename = PAGES[page]
    st.markdown(f"# {BRAND_EMOJI} {BRAND_NAME}")
    st.markdown(f"<a href='?' style='color:#8b949e;font-size:14px'>← Back home</a>",
                unsafe_allow_html=True)
    st.markdown("---")

    path = LEGAL_DIR / filename
    if not path.exists():
        st.error(f"Legal document not found at {path}")
        return
    st.markdown(path.read_text(encoding="utf-8"))
    st.markdown("---")
    st.markdown(f"<a href='?' style='color:#8b949e;font-size:14px'>← Back home</a>",
                unsafe_allow_html=True)
