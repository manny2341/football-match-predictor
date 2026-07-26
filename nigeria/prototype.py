"""
🇳🇬 BankerAI PROTOTYPE — the tester-facing app.

A single Streamlit app that presents the whole product experience:
  · Landing hero (logged out)
  · Signup / login (email-only, no password — this is a prototype)
  · Match predictor  (Free tier)
  · Top picks        (Free tier)
  · Leaderboard      (Free tier)
  · Season odds      (Free tier)
  · Gold-only demo   (simulated paywall + upgrade CTA)
  · Founder view     (?admin=1, sees feedback + analytics)

Everything is instrumented — page views, clicks, feedback ratings, upgrade
intents — so you know what testers care about before you ship for real.

Run:  streamlit run nigeria/prototype.py --server.port 8888

Share the URL with your first 20 testers. Their feedback + activity lands
in bankerai.db. Read it via ?admin=1.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote as urlquote

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pandas as pd
import streamlit as st

from club.leagues import LEAGUES, DEFAULT_LEAGUE
from club.predict import load_artifacts, predict_match, to_odds
from club.top_picks import rank_top_picks

from nigeria.config import (
    BRAND_NAME, BRAND_EMOJI, TAGLINE, LAUNCH_DATE, TIERS, DISCLAIMER,
    WHATSAPP_CHANNEL_URL, TELEGRAM_CHANNEL_URL,
)
from nigeria.db import (
    ensure_schema, create_user, user_by_referral_code,
    redeem_invite, log_event, save_feedback, all_feedback,
    event_counts, count_users, all_picks, hit_rate,
)
from nigeria.signups import save_signup

# ============================================================================
# STYLES
# ============================================================================
st.set_page_config(
    page_title=f"{BRAND_NAME} · Prototype",
    page_icon=BRAND_EMOJI,
    layout="wide",
    initial_sidebar_state="expanded",
)

NG_GREEN = "#008751"
NG_GREEN_LIGHT = "#00b871"
DARK_BG = "#0d1117"
CARD_BG = "#161b22"
ACCENT_GOLD = "#f0c34a"

st.markdown(f"""
<style>
  .stApp {{ background: {DARK_BG}; }}
  #MainMenu, footer, header {{ visibility: hidden; }}
  .prototype-banner {{
    background: linear-gradient(90deg, {ACCENT_GOLD}22 0%, transparent 100%);
    border-left: 4px solid {ACCENT_GOLD}; padding: 10px 16px;
    border-radius: 4px; margin-bottom: 16px; color: #f5e6a5; font-size: 13px;
  }}
  .card {{
    background: {CARD_BG}; border: 1px solid #30363d;
    border-radius: 12px; padding: 20px; height: 100%;
  }}
  .locked {{
    background: {CARD_BG}; border: 2px dashed {ACCENT_GOLD};
    border-radius: 12px; padding: 32px; text-align: center;
  }}
  .locked-icon {{ font-size: 48px; margin-bottom: 12px; }}
  .stat-num   {{ font-size: 40px; font-weight: 800; color: {ACCENT_GOLD}; }}
  .stat-label {{ color: #8b949e; font-size: 13px; }}
  .tier-pill {{
    display: inline-block; padding: 3px 10px; border-radius: 999px;
    font-size: 11px; font-weight: 700; letter-spacing: 0.5px;
    text-transform: uppercase;
  }}
  .tier-free   {{ background: #21262d; color: #8b949e; }}
  .tier-silver {{ background: #c0c0c0; color: #0d1117; }}
  .tier-gold   {{ background: {ACCENT_GOLD}; color: #0d1117; }}
  .tier-diamond{{ background: linear-gradient(135deg, #b9f2ff 0%, #c9e2ff 100%); color: #0d1117; }}
  .feedback-row {{
    display: flex; gap: 8px; align-items: center; padding: 12px;
    background: {CARD_BG}; border-radius: 8px; margin-top: 24px;
  }}
</style>
""", unsafe_allow_html=True)


# ============================================================================
# SESSION / ONBOARDING
# ============================================================================
ensure_schema()

if "user_email" not in st.session_state:
    st.session_state.user_email = None
if "user_name" not in st.session_state:
    st.session_state.user_name = None
if "user_tier" not in st.session_state:
    st.session_state.user_tier = "free"
if "logged_pageview" not in st.session_state:
    st.session_state.logged_pageview = set()


def log(event: str, **data) -> None:
    """Fire an analytics event tied to the current user."""
    log_event(
        email=st.session_state.user_email or "anonymous",
        event_type=event,
        event_data=json.dumps(data) if data else "",
    )


def log_page(page: str) -> None:
    key = (st.session_state.user_email or "anon", page)
    if key not in st.session_state.logged_pageview:
        log("page_view", page=page)
        st.session_state.logged_pageview.add(key)


# ============================================================================
# ADMIN VIEW (?admin=1)
# ============================================================================
def render_admin():
    st.title("🧑‍💼 Founder view")
    st.caption("Testers can't see this page. Data pulled from the prototype DB.")

    tab1, tab2, tab3 = st.tabs(["📊 Analytics", "💬 Feedback", "👥 Users"])

    with tab1:
        st.subheader("Event counts (last 14 days)")
        counts = event_counts(days=14)
        if not counts:
            st.info("No events yet — waiting on your first tester.")
        else:
            df_counts = pd.DataFrame(
                [{"Event": k, "Count": v} for k, v in counts.items()]
            )
            st.dataframe(df_counts, hide_index=True, use_container_width=True)
            st.bar_chart(df_counts.set_index("Event"))

    with tab2:
        st.subheader("All feedback")
        fb = all_feedback()
        if not fb:
            st.info("No feedback yet.")
        else:
            df_fb = pd.DataFrame(fb)[
                ["created_at", "user_email", "page", "rating", "comment"]
            ]
            st.dataframe(df_fb, hide_index=True, use_container_width=True)

    with tab3:
        from nigeria.db import get_conn
        with get_conn() as c:
            df_users = pd.read_sql_query(
                "SELECT id, name, email, state, favourite_team, tier_interest, "
                "referral_code, referred_by, created_at FROM users "
                "ORDER BY id DESC LIMIT 200",
                c,
            )
        c1, c2, c3 = st.columns(3)
        c1.metric("Total signups", count_users())
        c2.metric("Referred signups",
                  int(df_users["referred_by"].notna().sum()) if not df_users.empty else 0)
        c3.metric("Unique testers (14d)", len(set(
            r["user_email"] for r in all_feedback() if r["user_email"]
        )) or "0")
        st.subheader("Recent users")
        st.dataframe(df_users, hide_index=True, use_container_width=True)


if st.query_params.get("admin") == "1":
    render_admin()
    st.stop()


# ============================================================================
# SIGNED-OUT LANDING
# ============================================================================
def render_landing():
    log_page("landing")

    delta = LAUNCH_DATE - datetime.now(timezone.utc)
    days = max(0, delta.days)

    st.markdown(
        f"""
        <div class='prototype-banner'>
        🧪 <b>Prototype</b> — sharing this with a few testers before public launch.
        Nothing here is a real bet, no money is collected. Your feedback shapes v1.
        </div>
        """,
        unsafe_allow_html=True,
    )

    c1, c2 = st.columns([1.5, 1])
    with c1:
        st.markdown(f"# {BRAND_EMOJI} {BRAND_NAME}")
        st.markdown(f"### {TAGLINE}")
        st.markdown(
            f"""
            <p style='color:#8b949e;font-size:16px'>
              Sign in with just your email to try the prototype.
              You'll see the same match predictor, top picks and leaderboard your
              friends will get on <b>Aug 15</b> — plus a peek at what Gold-tier looks like.
            </p>
            <p style='color:#8b949e;font-size:13px'>
              👉 Countdown to EPL kickoff: <b style='color:{NG_GREEN_LIGHT}'>{days} days</b>
            </p>
            """,
            unsafe_allow_html=True,
        )
    with c2:
        st.markdown(f"<div class='card'>", unsafe_allow_html=True)
        with st.form("signin"):
            st.markdown("### 🚪 Try the prototype")
            email = st.text_input("Email*", placeholder="you@example.com")
            name = st.text_input("Your name*", placeholder="e.g. Chidi")
            invite = st.text_input("Invite code (optional)",
                placeholder="Enter code for Gold-tier trial",
                help="Testers with an invite code experience the Gold tier.")
            agree = st.checkbox("I'm 18+ and understand this is a prototype "
                                "for feedback, not real betting advice.")
            submit = st.form_submit_button("Enter prototype  →",
                                           use_container_width=True)
            if submit:
                if not (email.strip() and name.strip()):
                    st.error("Email and name required.")
                elif not agree:
                    st.error("Please confirm the 18+ checkbox.")
                else:
                    tier = "free"
                    if invite.strip():
                        redeemed = redeem_invite(invite.strip())
                        if redeemed:
                            tier = redeemed["granted_tier"]
                            st.success(f"Invite code accepted — "
                                       f"you're browsing as **{tier.title()}** tier.")
                        else:
                            st.warning("Invite code invalid — continuing as Free tier.")
                    # Persist / dedupe
                    save_signup(
                        name=name.strip(), email=email.strip().lower(),
                        whatsapp="", country="NG", state="",
                        favourite_team="", tier_interest=tier,
                        referral_source="prototype",
                    )
                    st.session_state.user_email = email.strip().lower()
                    st.session_state.user_name = name.strip()
                    st.session_state.user_tier = tier
                    log("signup_prototype", tier=tier)
                    st.rerun()
        st.markdown("</div>", unsafe_allow_html=True)

    st.markdown("---")
    st.markdown("### What testers will see inside")
    p1, p2, p3, p4 = st.columns(4)
    p1.markdown(f"<div class='card'><b>🎯 Match Predictor</b><br>"
                f"<span style='color:#8b949e'>Pick any two teams from 12 leagues → "
                f"1X2, BTTS, O/U, correct score.</span></div>",
                unsafe_allow_html=True)
    p2.markdown(f"<div class='card'><b>🔥 Top Picks</b><br>"
                f"<span style='color:#8b949e'>Highest-confidence matches across all "
                f"leagues, ranked with 4 plain-English reasons each.</span></div>",
                unsafe_allow_html=True)
    p3.markdown(f"<div class='card'><b>🏆 Leaderboard</b><br>"
                f"<span style='color:#8b949e'>Live hit rate per league and per "
                f"confidence tier. Full transparency.</span></div>",
                unsafe_allow_html=True)
    p4.markdown(f"<div class='card'><b>💎 Gold-tier preview</b><br>"
                f"<span style='color:#8b949e'>Booking codes, accumulator suggestions, "
                f"odds-movement alerts. Use invite code to preview.</span></div>",
                unsafe_allow_html=True)


# ============================================================================
# SIGNED-IN APP
# ============================================================================
def render_sidebar():
    with st.sidebar:
        st.markdown(f"### {BRAND_EMOJI} {BRAND_NAME}")
        st.markdown(f"👋 **{st.session_state.user_name}**")

        tier_class = {"free":"tier-free", "silver":"tier-silver",
                      "gold":"tier-gold", "diamond":"tier-diamond"
                      }.get(st.session_state.user_tier, "tier-free")
        st.markdown(f"<span class='tier-pill {tier_class}'>"
                    f"{st.session_state.user_tier.title()} tier</span>",
                    unsafe_allow_html=True)
        st.markdown("---")

        page = st.radio(
            "Navigate",
            ["🎯 Match Predictor", "🔥 Top Picks", "🏆 Leaderboard",
             "💎 Gold preview", "⚙️ Account"],
            label_visibility="collapsed",
        )
        st.markdown("---")

        st.markdown("**Join the community**")
        st.markdown(f"[💬 WhatsApp channel]({WHATSAPP_CHANNEL_URL})")
        st.markdown(f"[📢 Telegram channel]({TELEGRAM_CHANNEL_URL})")
        st.markdown("---")
        if st.button("🚪 Sign out", use_container_width=True):
            log("signout")
            st.session_state.user_email = None
            st.session_state.user_name = None
            st.session_state.user_tier = "free"
            st.rerun()
        return page


def feedback_widget(page: str) -> None:
    st.markdown("---")
    st.markdown("<div class='feedback-row'>", unsafe_allow_html=True)
    st.markdown("**Was this useful?**")
    c1, c2, c3, c4 = st.columns([1, 1, 1, 6])
    if c1.button("👍", key=f"fb_up_{page}"):
        save_feedback(email=st.session_state.user_email, page=page, rating=1)
        log("feedback_thumb", page=page, rating=1)
        st.toast("Thanks!")
    if c2.button("👎", key=f"fb_dn_{page}"):
        save_feedback(email=st.session_state.user_email, page=page, rating=-1)
        log("feedback_thumb", page=page, rating=-1)
        st.toast("Noted — we'll fix this.")
    st.markdown("</div>", unsafe_allow_html=True)

    with st.expander("💬 Leave a detailed comment"):
        with st.form(f"comment_{page}"):
            txt = st.text_area("What worked, what didn't, what's missing?",
                               key=f"txt_{page}")
            submit = st.form_submit_button("Send feedback")
            if submit and txt.strip():
                save_feedback(email=st.session_state.user_email, page=page,
                              rating=None, comment=txt.strip())
                log("feedback_comment", page=page)
                st.success("Thanks — the founder just got your note.")


def prototype_banner():
    st.markdown(
        "<div class='prototype-banner'>🧪 <b>Prototype mode</b> — "
        "everything you see uses real data. No real bets. Your feedback drives v1.</div>",
        unsafe_allow_html=True,
    )


def _upgrade_cta():
    st.markdown(
        f"""
        <div class='locked'>
          <div class='locked-icon'>🔒</div>
          <h3 style='color:#f5e6a5'>Gold-tier preview</h3>
          <p style='color:#8b949e;max-width:480px;margin:0 auto'>
            Accumulator suggestions, booking codes, odds-movement alerts and the
            VIP Telegram channel — normally ₦3,500/month.
          </p>
          <div style='margin-top:20px;display:flex;gap:12px;justify-content:center'>
        </div>
        """,
        unsafe_allow_html=True,
    )
    c1, c2 = st.columns(2)
    if c1.button("💳 Simulate upgrade to Gold", use_container_width=True):
        st.session_state.user_tier = "gold"
        log("upgrade_intent_simulated", to="gold")
        st.success("You now have Gold access — refresh to explore.")
        st.balloons()
        st.rerun()
    if c2.button("💡 Not now — send me updates when it launches",
                 use_container_width=True):
        log("upgrade_intent_later")
        st.info("Roger that. We'll email you at kickoff.")


# ---- Page: Match Predictor -----------------------------------------------
def page_match():
    log_page("match")
    prototype_banner()
    st.title("🎯 Match Predictor")
    st.caption("Pick any two teams from any of the 8 supported leagues.")

    try:
        artifacts = load_artifacts(DEFAULT_LEAGUE)
        default_teams = artifacts["teams"]
    except FileNotFoundError:
        st.error("Model not trained. Run `python -m club.train` first.")
        return

    c1, c2, c3 = st.columns([1, 2, 2])
    with c1:
        league_choice = st.selectbox(
            "League",
            [f"{v['flag']} {v['name']}" for v in LEAGUES.values()],
            key="proto_lg",
        )
    league_code = list(LEAGUES.keys())[
        [f"{v['flag']} {v['name']}" for v in LEAGUES.values()].index(league_choice)
    ]

    try:
        teams = load_artifacts(league_code)["teams"]
    except FileNotFoundError:
        st.warning(f"No model trained for {league_code} yet.")
        return

    with c2:
        home = st.selectbox("Home", teams, key="proto_h")
    with c3:
        away = st.selectbox("Away", teams,
                            index=1 if len(teams) > 1 else 0,
                            key="proto_a")

    if home == away:
        st.warning("Pick two different teams.")
    else:
        r = predict_match(home, away, league=league_code)
        log("predict_match", league=league_code, home=home, away=away)

        m1, m2, m3 = st.columns(3)
        m1.metric(f"{home} win", f"{r['p_home']:.0%}",
                  f"@ {to_odds(r['p_home'])}")
        m2.metric("Draw", f"{r['p_draw']:.0%}",
                  f"@ {to_odds(r['p_draw'])}")
        m3.metric(f"{away} win", f"{r['p_away']:.0%}",
                  f"@ {to_odds(r['p_away'])}")

        s = r["most_likely_score"]
        st.info(f"Most likely score: **{home} {s[0]} – {s[1]} {away}**")

        st.markdown("#### Popular markets")
        p1, p2, p3, p4 = st.columns(4)
        p1.metric("BTTS Yes", f"{r['btts_yes']:.0%}")
        p2.metric("Over 2.5", f"{r['over_2_5']:.0%}")
        p3.metric("Under 2.5", f"{r['under_2_5']:.0%}")
        p4.metric("Draw @ 90'", f"{r['draw_at_90']:.0%}")

    feedback_widget("match")


# ---- Page: Top Picks -----------------------------------------------------
def page_picks():
    log_page("picks")
    prototype_banner()
    st.title("🔥 Top Picks — this weekend across 12 leagues")
    st.caption("Ranked by confidence. Each pick shows 4 plain-English reasons.")

    mode = st.radio("Data source", ["backtest (real 2025/26 last matchday)",
                                     "upcoming (synthetic while off-season)"],
                    horizontal=True, index=0)
    mode_key = "backtest" if mode.startswith("backtest") else "upcoming"
    n = st.slider("How many picks", 3, 15, 5)
    log("view_picks", mode=mode_key, n=n)

    picks = rank_top_picks(n=n, mode=mode_key)

    if not picks:
        st.warning("No picks generated.")
    else:
        if mode_key == "backtest":
            correct = sum(1 for p in picks if p["correct"])
            st.metric("Backtest accuracy this run", f"{correct}/{len(picks)}",
                      f"{correct/len(picks):.0%}")

        for i, p in enumerate(picks, 1):
            mark = ""
            if p.get("correct") is True: mark = "  ✅"
            elif p.get("correct") is False: mark = "  ❌"

            with st.container(border=True):
                h1, h2 = st.columns([3, 2])
                h1.markdown(f"### #{i} · {p['flag']} {p['league_name']}{mark}")
                h1.markdown(f"**{p['home']}** vs **{p['away']}**")
                h2.metric("Pick", p["pick_team"],
                          f"@ {p['fair_odds']} · {p['pick_prob']:.0%}")
                if p.get("actual_score"):
                    st.caption(f"Actual: {p['home']} {p['actual_score'][0]}-"
                               f"{p['actual_score'][1]} {p['away']}")
                st.markdown("**Why the model backs this:**")
                for r in p["reasons"]:
                    st.markdown(f"- {r}")

    feedback_widget("picks")


# ---- Page: Leaderboard ---------------------------------------------------
def page_leaderboard():
    log_page("leaderboard")
    prototype_banner()
    st.title("🏆 Leaderboard — hit rate per league")

    picks = [p for p in all_picks() if p.get("correct") is not None]
    if not picks:
        st.info("No scored picks yet — run `python -m nigeria.seed_leaderboard`.")
        return

    df = pd.DataFrame(picks)
    total = len(df); correct = int(df["correct"].sum())
    c1, c2, c3 = st.columns(3)
    c1.metric("Total picks", total)
    c2.metric("Correct", correct)
    c3.metric("Hit rate", f"{correct/total:.0%}")

    per = (df.groupby("league")
             .agg(correct=("correct", "sum"), n=("correct", "count"),
                  conf=("pick_prob", "mean"))
             .reset_index())
    per["rate"] = per["correct"] / per["n"]
    per["League"] = per["league"].map(
        lambda c: f"{LEAGUES[c]['flag']} {LEAGUES[c]['name']}"
        if c in LEAGUES else c
    )
    per = per.sort_values("rate", ascending=False)
    per["Hit %"] = (per["rate"] * 100).round(1)
    st.dataframe(per[["League", "Hit %", "correct", "n"]].rename(
        columns={"correct": "Correct", "n": "Picks"}),
        hide_index=True, use_container_width=True)
    st.bar_chart(per.set_index("League")["rate"])

    feedback_widget("leaderboard")


# ---- Page: Gold preview -----------------------------------------------------
def page_gold():
    log_page("gold_preview")
    prototype_banner()
    st.title("💎 Gold-tier preview")
    st.caption("What paid subscribers see. Gated for Free tier — enter an invite code "
               "at signup to unlock.")

    if st.session_state.user_tier == "free":
        _upgrade_cta()
        feedback_widget("gold_locked")
        return

    st.success(f"You're browsing as **{st.session_state.user_tier.title()}** — "
               f"here's what your friends will get.")

    st.markdown("### 🎫 Booking codes for this weekend's accumulator")
    st.markdown("""
    <div class='card'>
      <div style='font-family:monospace;font-size:24px;color:{gold}'>
        Bet9ja code: <b>7F3A9K</b>
      </div>
      <div style='color:#8b949e;margin-top:8px'>
        <b>3-leg accumulator @ 4.87</b> — expected value +12.3% vs Bet365 book
      </div>
      <ol style='color:#c9d1d9;margin-top:12px'>
        <li>Man City vs Aston Villa — Man City to win (@1.36)</li>
        <li>Real Madrid vs Getafe — Over 1.5 goals (@1.28)</li>
        <li>Bayern Munich vs Union Berlin — BTTS Yes (@2.10)</li>
      </ol>
    </div>
    """.format(gold=ACCENT_GOLD), unsafe_allow_html=True)

    st.markdown("### 🔔 Odds-movement alerts")
    st.markdown("""
    <div class='card'>
      <div style='display:flex;justify-content:space-between'>
        <div><b>Arsenal vs Chelsea</b> · Arsenal to win<br>
          <span style='color:#8b949e;font-size:13px'>Book was 1.85 → now 1.72
          in the last 6h. Model still fair @ 1.78 — <b>slight fade</b></span>
        </div>
        <div style='color:#f0c34a;font-weight:600'>⚡ MOVING</div>
      </div>
    </div>
    """, unsafe_allow_html=True)

    st.markdown("### 📱 Your VIP channels")
    c1, c2 = st.columns(2)
    c1.markdown(f"<div class='card'>💬 <b>WhatsApp VIP</b><br>"
                f"<span style='color:#8b949e'>Codes + reasoning delivered 08:00 daily</span></div>",
                unsafe_allow_html=True)
    c2.markdown(f"<div class='card'>📢 <b>Telegram VIP</b><br>"
                f"<span style='color:#8b949e'>Live odds alerts, community discussion</span></div>",
                unsafe_allow_html=True)

    feedback_widget("gold_preview")


# ---- Page: Account -------------------------------------------------------
def page_account():
    log_page("account")
    prototype_banner()
    st.title("⚙️ Account")

    st.info(f"Signed in as **{st.session_state.user_name}** "
            f"({st.session_state.user_email})")
    c1, c2 = st.columns(2)
    c1.metric("Current tier", st.session_state.user_tier.title())

    from nigeria.db import user_by_referral_code, get_conn
    with get_conn() as c:
        row = c.execute(
            "SELECT referral_code FROM users WHERE email = ?",
            (st.session_state.user_email,),
        ).fetchone()
    if row:
        code = row["referral_code"]
        share_url = f"https://bankerai.ng/?ref={code}"
        c2.metric("Your invite code", code)
        wa = f"https://wa.me/?text={urlquote(f'Try {BRAND_NAME} before public launch: {share_url}')}"
        st.markdown(f"[💬 Share on WhatsApp]({wa})")

    st.markdown("---")
    st.markdown("### Your pricing when we launch")
    for tier_name, info in TIERS.items():
        price = "Free" if info["ngn"] == 0 else f"₦{info['ngn']:,}/mo"
        st.markdown(f"- **{tier_name}** — {price} · {info['picks_per_day']} picks/day")

    feedback_widget("account")


# ============================================================================
# MAIN ROUTER
# ============================================================================
if not st.session_state.user_email:
    render_landing()
else:
    page = render_sidebar()
    if "Match" in page:       page_match()
    elif "Top Picks" in page: page_picks()
    elif "Leaderboard" in page: page_leaderboard()
    elif "Gold" in page:       page_gold()
    else:                       page_account()

# ---- Footer --------------------------------------------------------------
st.markdown("---")
st.markdown(
    f"<div style='text-align:center;color:#8b949e;font-size:12px;padding:16px'>"
    f"{BRAND_EMOJI} {BRAND_NAME} · Prototype v0.1 · {DISCLAIMER}</div>",
    unsafe_allow_html=True,
)
