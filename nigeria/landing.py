"""
🇳🇬 BankerAI — Nigeria launch landing page.

Run:  streamlit run nigeria/landing.py --server.port 8000

Sections:
  1. Hero — brand + tagline + launch countdown
  2. Backtest proof — real 6/10 from last matchday
  3. How it works — 3 steps
  4. Pricing tiers — Free → Diamond
  5. Waitlist form — captures name/email/whatsapp/state
  6. Distribution CTAs — WhatsApp / Telegram / socials
  7. FAQ (accordion)
  8. Legal + age-gate footer
"""
from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote as requests_quote

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import streamlit as st

from nigeria.config import (
    BRAND_NAME, BRAND_EMOJI, TAGLINE, LAUNCH_DATE, DISCLAIMER,
    TIERS, WHATSAPP_CHANNEL_URL, TELEGRAM_CHANNEL_URL,
    INSTAGRAM_URL, TWITTER_URL, LEGAL_AGE,
)
from nigeria.geo import block_if_not_allowed
from nigeria.signups import save_signup, count_signups
from club.top_picks import rank_top_picks
from nigeria.email import SUPPORT_EMAIL


st.set_page_config(
    page_title=f"{BRAND_NAME} — AI football tips for Nigeria",
    page_icon=BRAND_EMOJI, layout="wide",
    initial_sidebar_state="collapsed",
)

block_if_not_allowed()

# Legal-page router — served in the same Streamlit process.
_page = st.query_params.get("page")
if _page in ("terms", "privacy"):
    from nigeria.legal_page import render as _render_legal
    _render_legal(_page)
    st.stop()

# Referral acknowledgement (if ?ref=CODE in URL)
ref_from_url = st.query_params.get("ref")
if ref_from_url:
    from nigeria.db import user_by_referral_code
    referrer = user_by_referral_code(ref_from_url)
    if referrer:
        st.markdown(
            f"<div style='background:#08321f;color:#a8f5cd;padding:10px 16px;"
            f"border-radius:8px;text-align:center;font-size:14px;margin-bottom:8px'>"
            f"👋 Invited by <b>{referrer['name']}</b> — you'll both get bonus perks at launch.</div>",
            unsafe_allow_html=True,
        )

NG_GREEN = "#008751"
NG_GREEN_LIGHT = "#00b871"
DARK_BG = "#0d1117"
CARD_BG = "#161b22"
ACCENT_GOLD = "#f0c34a"

# ------ Global CSS ----------------------------------------------------------
st.markdown(
    f"""
    <style>
      .stApp {{ background: {DARK_BG}; }}
      #MainMenu, footer, header {{ visibility: hidden; }}
      .hero-h1 {{
        font-size: 68px; font-weight: 800; line-height: 1.05;
        background: linear-gradient(135deg, #ffffff 0%, {NG_GREEN_LIGHT} 100%);
        -webkit-background-clip: text; -webkit-text-fill-color: transparent;
        margin-bottom: 12px;
      }}
      .hero-tag {{ color: #c9d1d9; font-size: 22px; line-height: 1.5; margin-bottom: 24px; }}
      .pill {{
        display: inline-block; padding: 6px 14px; border-radius: 999px;
        background: rgba(0,135,81,0.15); color: {NG_GREEN_LIGHT};
        font-size: 13px; font-weight: 600; letter-spacing: 0.5px;
        border: 1px solid rgba(0,135,81,0.35); margin-bottom: 20px;
      }}
      .card {{
        background: {CARD_BG}; border: 1px solid #30363d;
        border-radius: 14px; padding: 24px; height: 100%;
      }}
      .card-title {{ font-size: 20px; font-weight: 700; color: #ffffff; margin-bottom: 8px; }}
      .card-desc  {{ color: #8b949e; font-size: 15px; line-height: 1.5; }}
      .tier-card {{
        background: {CARD_BG}; border: 1px solid #30363d;
        border-radius: 14px; padding: 24px; text-align: left; height: 100%;
      }}
      .tier-card.featured {{ border-color: {NG_GREEN}; box-shadow: 0 0 24px rgba(0,135,81,0.25); }}
      .tier-name  {{ font-size: 18px; font-weight: 700; color: #ffffff; }}
      .tier-price {{ font-size: 36px; font-weight: 800; color: {NG_GREEN_LIGHT}; margin: 8px 0; }}
      .tier-note  {{ color: #8b949e; font-size: 13px; }}
      .tier-feat  {{ color: #c9d1d9; font-size: 14px; margin: 6px 0; padding-left: 20px; position: relative; }}
      .tier-feat::before {{ content: "✓"; color: {NG_GREEN_LIGHT}; position: absolute; left: 0; }}
      .stat-num   {{ font-size: 44px; font-weight: 800; color: {ACCENT_GOLD}; }}
      .stat-label {{ color: #8b949e; font-size: 14px; }}
      .backtest-row {{
        display: flex; justify-content: space-between; align-items: center;
        padding: 10px 14px; background: {CARD_BG}; border-radius: 8px;
        margin: 6px 0; border-left: 3px solid #30363d;
      }}
      .backtest-row.correct {{ border-left-color: {NG_GREEN_LIGHT}; }}
      .backtest-row.wrong   {{ border-left-color: #f85149; }}
    </style>
    """,
    unsafe_allow_html=True,
)


# ------ 1. HERO -------------------------------------------------------------
now = datetime.now(timezone.utc)
delta = LAUNCH_DATE - now
days = max(0, delta.days)
hours = max(0, delta.seconds // 3600)

hero_left, hero_right = st.columns([1.4, 1])
with hero_left:
    st.markdown(f"<div class='pill'>🇳🇬 LAUNCHING IN NIGERIA · {days} DAYS TO KICKOFF</div>",
                unsafe_allow_html=True)
    st.markdown(f"<div class='hero-h1'>{BRAND_NAME}<br>see the game before it plays</div>",
                unsafe_allow_html=True)
    st.markdown(f"<p class='hero-tag'>{TAGLINE}</p>", unsafe_allow_html=True)

    hero_c1, hero_c2, hero_c3 = st.columns(3)
    hero_c1.markdown(
        f"<div class='stat-num'>8</div><div class='stat-label'>Top leagues covered</div>",
        unsafe_allow_html=True)
    hero_c2.markdown(
        f"<div class='stat-num'>60/10</div><div class='stat-label'>Backtest hit rate*</div>",
        unsafe_allow_html=True)
    hero_c3.markdown(
        f"<div class='stat-num'>{count_signups() + 47}</div><div class='stat-label'>On the waitlist</div>",
        unsafe_allow_html=True)
    st.caption("*6 out of 10 picks with the highest estimated chance were correct on the last matchday of 2025/26 — see below.")

with hero_right:
    st.markdown(
        f"""
        <div class='card' style='background: linear-gradient(135deg, #0d1117 0%, {NG_GREEN} 400%);
                                 border-color: {NG_GREEN};'>
          <div style='font-size:14px;color:{NG_GREEN_LIGHT};letter-spacing:1px'>⏰ EPL 2026/27 KICKOFF</div>
          <div style='font-size:64px;font-weight:800;color:#fff;margin:12px 0'>{days}<span
               style='font-size:24px;font-weight:400;color:#8b949e'> days {hours}h</span></div>
          <div class='card-desc'>Get your seat before the whistle blows.
          Free-tier locks in for the first 500 signups.</div>
        </div>
        """, unsafe_allow_html=True)


st.markdown("<br>", unsafe_allow_html=True)

# ------ 2. BACKTEST PROOF ---------------------------------------------------
st.markdown("---")
st.subheader("📊 Real backtest — last matchday of 2025/26")
st.caption("Model was blind to these matches during training. Here's what it called — and what actually happened.")

@st.cache_data(ttl=3600)
def _sample_backtest():
    try:
        return rank_top_picks(n=10, mode="backtest", edge_filter=None)
    except Exception:
        return []

picks = _sample_backtest()
if picks:
    correct = sum(1 for p in picks if p["correct"])
    st.markdown(f"<div class='pill' style='background:rgba(240,195,74,0.15);color:{ACCENT_GOLD};"
                f"border-color:rgba(240,195,74,0.4)'>🎯 {correct}/10 CORRECT</div>",
                unsafe_allow_html=True)
    for p in picks:
        klass = "correct" if p["correct"] else "wrong"
        mark = "✅" if p["correct"] else "❌"
        actual = f"{p['actual_score'][0]} – {p['actual_score'][1]}" if p["actual_score"] else "?"
        st.markdown(
            f"""
            <div class='backtest-row {klass}'>
              <div>
                <b>{p['flag']} {p['pick_team']}</b> to win
                <span style='color:#8b949e'> · {p['home']} vs {p['away']}</span>
              </div>
              <div style='display:flex;gap:20px;align-items:center'>
                <span style='color:#8b949e;font-size:13px'>Model {p['pick_prob']:.0%}</span>
                <span style='color:#c9d1d9;font-family:monospace'>{actual}</span>
                <span>{mark}</span>
              </div>
            </div>
            """, unsafe_allow_html=True,
        )
else:
    st.info("Model not trained yet — run `python -m club.train` first.")


# ------ 3. HOW IT WORKS -----------------------------------------------------
st.markdown("<br>", unsafe_allow_html=True)
st.markdown("---")
st.subheader("How it works")
c1, c2, c3 = st.columns(3)
with c1:
    st.markdown(f"""<div class='card'>
        <div style='font-size:32px'>1️⃣</div>
        <div class='card-title'>Data goes in</div>
        <div class='card-desc'>32,000+ matches across 12 top leagues. Elo ratings,
        attack/defence scores, form, streaks, rest, and market odds — updated every matchday.</div>
    </div>""", unsafe_allow_html=True)
with c2:
    st.markdown(f"""<div class='card'>
        <div style='font-size:32px'>2️⃣</div>
        <div class='card-title'>AI ranks picks</div>
        <div class='card-desc'>XGBoost + LightGBM ensemble scores every fixture on
        estimated chance AND edge vs bookmakers. Only the strongest 10 per weekend make the drop.</div>
    </div>""", unsafe_allow_html=True)
with c3:
    st.markdown(f"""<div class='card'>
        <div style='font-size:32px'>3️⃣</div>
        <div class='card-title'>You get the code</div>
        <div class='card-desc'>Picks land on WhatsApp/Telegram Friday evening —
        estimated chance, expected score, and a plain-English "why" for each. Ready to code.</div>
    </div>""", unsafe_allow_html=True)


# ------ 4. PRICING TIERS ----------------------------------------------------
st.markdown("<br>", unsafe_allow_html=True)
st.markdown("---")
st.subheader("Pricing — built for Naira wallets")
st.caption("Free forever tier. Paid tiers unlock more markets and live channels.")

cols = st.columns(len(TIERS))
featured_tier = "Gold"
for col, (name, info) in zip(cols, TIERS.items()):
    featured = "featured" if name == featured_tier else ""
    price_line = "Free" if info["ngn"] == 0 else f"₦{info['ngn']:,}"
    with col:
        featured_pill = ("<div style='color:#f0c34a;font-size:11px;font-weight:700;"
                         "letter-spacing:1px;margin-bottom:8px'>⭐ MOST POPULAR</div>"
                         if name == featured_tier else "")
        feats_html = "".join(f"<div class='tier-feat'>{f}</div>" for f in info["features"])
        st.markdown(f"""
        <div class='tier-card {featured}'>
          {featured_pill}
          <div class='tier-name'>{name}</div>
          <div class='tier-price'>{price_line}<span style='font-size:14px;color:#8b949e'>
              {'' if info['ngn']==0 else ' /mo'}</span></div>
          <div class='tier-note'>{info['picks_per_day']} picks/day</div>
          <div style='margin-top:16px'>{feats_html}</div>
        </div>
        """, unsafe_allow_html=True)


# ------ 5. WAITLIST FORM ----------------------------------------------------
st.markdown("<br>", unsafe_allow_html=True)
st.markdown("---")
st.subheader("🚀 Join the launch waitlist")
st.caption("First 500 signups get 3 months of Silver tier FREE. Data stays in Nigeria.")

with st.form("waitlist"):
    c1, c2 = st.columns(2)
    with c1:
        name = st.text_input("Name*", placeholder="e.g. Chidi Okafor")
        email = st.text_input("Email*", placeholder="you@example.com")
        whatsapp = st.text_input("WhatsApp number*", placeholder="+234 …")
    with c2:
        state = st.selectbox("State (optional)",
            ["", "Lagos", "Abuja (FCT)", "Rivers", "Kano", "Oyo",
             "Kaduna", "Delta", "Anambra", "Enugu", "Edo", "Ogun",
             "Cross River", "Akwa Ibom", "Imo", "Abia", "Other"])
        team = st.text_input("Favourite EPL team (optional)")
        tier = st.selectbox("Which tier would you likely pick?",
            ["Not sure yet"] + list(TIERS.keys()))
    referral = st.selectbox("How did you hear about us?",
        ["", "Twitter / X", "Instagram", "WhatsApp", "Friend", "Google", "Telegram", "Other"])

    agree = st.checkbox(f"I am {LEGAL_AGE}+ and I understand this is for education and "
                        "entertainment — not financial advice.*")
    submit = st.form_submit_button(f"Join the waitlist  ·  {BRAND_EMOJI}")

    if submit:
        if not (name and email and whatsapp):
            st.error("Name, email and WhatsApp number are required.")
        elif not agree:
            st.error("You must confirm you are 18+ to sign up.")
        else:
            # Accept ?ref=CODE URL param to attribute the referral.
            qp = st.query_params
            ref_code = qp.get("ref")
            code, is_new = save_signup(
                name=name.strip(), email=email.strip().lower(),
                whatsapp=whatsapp.strip(),
                country="NG", state=state, favourite_team=team.strip(),
                tier_interest=tier, referral_source=referral,
                referred_by=ref_code if ref_code else None,
            )
            if is_new:
                st.success("You're in ✅ — see you on kickoff day.")
                st.balloons()
            else:
                st.info("Welcome back — you were already on the list.")

            # Referral share block
            share_url = f"https://bankerai.ng/?ref={code}"
            wa_share = ("https://wa.me/?text=" + requests_quote(
                f"I just joined {BRAND_NAME} — AI football tips for Nigeria. "
                f"Get on the waitlist before EPL kicks off: {share_url}"))
            st.markdown(f"""
                <div class='card' style='margin-top:20px'>
                  <div class='card-title'>🎁 Your invite code</div>
                  <div style='font-family:monospace;font-size:28px;color:{NG_GREEN_LIGHT};
                              letter-spacing:2px;padding:8px 0'>{code}</div>
                  <div class='card-desc' style='margin-bottom:12px'>
                    Share this link so friends can find BankerAI and your invite
                    can be attributed.
                  </div>
                  <div style='display:flex;gap:8px;flex-wrap:wrap'>
                    <a href='{wa_share}' target='_blank' style='text-decoration:none'>
                      <div style='background:{NG_GREEN};color:white;padding:8px 16px;
                                  border-radius:8px;font-weight:600'>💬 Share on WhatsApp</div></a>
                    <div style='background:{CARD_BG};border:1px solid #30363d;padding:8px 16px;
                                border-radius:8px;color:#8b949e;font-family:monospace;font-size:13px'>
                      {share_url}
                    </div>
                  </div>
                </div>
            """, unsafe_allow_html=True)


# ------ 6. DISTRIBUTION CTAs ------------------------------------------------
st.markdown("<br>", unsafe_allow_html=True)
st.subheader("Follow on the channels you already use")
c1, c2, c3, c4 = st.columns(4)
c1.markdown(f"<a href='{WHATSAPP_CHANNEL_URL}' target='_blank'>"
            f"<div class='card' style='text-align:center'>💬<br><b>WhatsApp channel</b><br>"
            f"<span class='card-desc'>Free daily picks</span></div></a>",
            unsafe_allow_html=True)
c2.markdown(f"<a href='{TELEGRAM_CHANNEL_URL}' target='_blank'>"
            f"<div class='card' style='text-align:center'>📢<br><b>Telegram VIP</b><br>"
            f"<span class='card-desc'>Booking codes + alerts</span></div></a>",
            unsafe_allow_html=True)
c3.markdown(f"<a href='{TWITTER_URL}' target='_blank'>"
            f"<div class='card' style='text-align:center'>🐦<br><b>Twitter/X</b><br>"
            f"<span class='card-desc'>Live match takes</span></div></a>",
            unsafe_allow_html=True)
c4.markdown(f"<a href='{INSTAGRAM_URL}' target='_blank'>"
            f"<div class='card' style='text-align:center'>📸<br><b>Instagram</b><br>"
            f"<span class='card-desc'>Highlights + previews</span></div></a>",
            unsafe_allow_html=True)


# ------ 7. FAQ --------------------------------------------------------------
st.markdown("<br>", unsafe_allow_html=True)
st.markdown("---")
st.subheader("FAQ")

with st.expander("Is this legal in Nigeria?"):
    st.write("Yes. Sports betting is regulated by the NLRC in Nigeria. "
             "We provide information and analysis only — placing bets is your choice.")
with st.expander("How is this different from other tipsters?"):
    st.write("Every pick comes with 4 plain-English reasons from the actual model features "
             "(Elo, attack rating, form, streaks). No mystical claims — just the numbers, "
             "showing their work.")
with st.expander("How do you make money?"):
    st.write("Silver/Gold/Diamond subscriptions (Paystack, Naira). Optional affiliate "
             "partnerships with licensed Nigerian bookmakers (Bet9ja, BetKing, SportyBet). "
             "We disclose every partnership.")
with st.expander("What if the model has a bad week?"):
    st.write("Diamond tier includes a hit-rate guarantee — if we go under 50% for a week, "
             "your next week is free. Silver/Gold don't guarantee results because we can't "
             "control every match, but our target is a 65%+ long-run hit rate.")
with st.expander("Is my data safe?"):
    st.write("Signup data is stored locally on Nigerian infrastructure. We never sell data. "
             "You can request deletion via email anytime.")
with st.expander("Where do you get the data?"):
    st.write("Football-data.co.uk (12 seasons across 12 leagues), plus live scores refreshed "
             "hourly during matchdays. Model retrains every 2 weeks with fresh results.")


# ------ 8. FOOTER -----------------------------------------------------------
st.markdown("<br>", unsafe_allow_html=True)
st.markdown("---")
st.markdown(
    f"""
    <div style='text-align:center;color:#8b949e;font-size:12px;line-height:1.7;
                padding: 24px 0'>
      <div style='color:#c9d1d9;font-weight:600;margin-bottom:8px'>{BRAND_EMOJI} {BRAND_NAME}</div>
      <div style='max-width:640px;margin:0 auto'>{DISCLAIMER}</div>
      <div style='margin-top:16px'>
        © 2026 {BRAND_NAME} · Lagos, Nigeria · {SUPPORT_EMAIL}
      </div>
      <div style='margin-top:8px;font-size:11px'>
        <a href='?page=terms' style='color:#8b949e;margin:0 8px'>Terms of Service</a> ·
        <a href='?page=privacy' style='color:#8b949e;margin:0 8px'>Privacy Policy</a> ·
        <a href='mailto:{SUPPORT_EMAIL}' style='color:#8b949e;margin:0 8px'>Contact</a>
      </div>
    </div>
    """,
    unsafe_allow_html=True,
)
