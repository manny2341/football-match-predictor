"""
Telegram auto-poster — pushes top picks to a channel.

Zero external dependencies: uses the Telegram Bot API over plain HTTP.

Setup (one-time):
  1. Chat with @BotFather → /newbot → get TOKEN
  2. Create a channel → add bot as admin
  3. Get channel ID (any format):
       @yourchannelhandle              — public channel
       -1001234567890                  — private channel numeric id
  4. Export env vars:
       export TELEGRAM_BOT_TOKEN="1234:AAAA..."
       export TELEGRAM_CHANNEL_ID="@bankerai_vip"

Cron entry (daily 08:00 WAT during season):
  0 7 * * * cd /path && python3 -m nigeria.telegram_bot --n 5 --mode upcoming \
              >> ~/telegram_bot.log 2>&1

CLI:
  python -m nigeria.telegram_bot                        # dry-run to stdout
  python -m nigeria.telegram_bot --send                 # actually post
  python -m nigeria.telegram_bot --n 3 --mode backtest  # 3 backtest picks
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import requests

from club.top_picks import rank_top_picks
from nigeria.config import BRAND_NAME, BRAND_EMOJI

TG_API = "https://api.telegram.org/bot{token}/sendMessage"
DEFAULT_TOKEN_ENV = "TELEGRAM_BOT_TOKEN"
DEFAULT_CHANNEL_ENV = "TELEGRAM_CHANNEL_ID"


def format_pick(rank: int, pick: dict) -> str:
    """Format one pick as Telegram Markdown-V2 (kept simple: use *bold* + `mono`)."""
    fair = pick["fair_odds"]
    conf = f"{pick['pick_prob']:.0%}"
    edge_line = ""
    if pick.get("book_odds") is not None:
        edge = pick["edge"]
        edge_line = (f"   • Bet365 price: {pick['book_odds']} "
                     f"({'+' if edge >= 0 else ''}{edge:.1%} edge)\n")

    lines = [
        f"*#{rank}. {pick['flag']} {pick['league_name']}*",
        f"⚽ {pick['home']} vs {pick['away']}",
        f"🎯 *Pick:* {pick['pick_team']} @ {fair}  ({conf} estimated chance)",
        edge_line.rstrip("\n") if edge_line else None,
        f"   • Expected: {pick['home']} {pick['expected_score'][0]}–"
        f"{pick['expected_score'][1]} {pick['away']}",
        "",
        "_Why:_",
    ]
    lines.extend(f"  • {r}" for r in pick["reasons"][:3])

    if pick.get("actual_score") is not None:
        mark = "✅ CORRECT" if pick["correct"] else "❌ MISSED"
        lines.append("")
        lines.append(f"   → Actual: {pick['home']} {pick['actual_score'][0]}–"
                     f"{pick['actual_score'][1]} {pick['away']}  {mark}")

    return "\n".join(x for x in lines if x is not None)


def compose_message(picks: list[dict], mode: str) -> str:
    today = datetime.now(timezone.utc).strftime("%a %d %b %Y")
    header_lines = [
        f"{BRAND_EMOJI} *{BRAND_NAME} — AI picks · {today}*",
        "",
    ]
    if mode == "backtest":
        correct = sum(1 for p in picks if p["correct"] is True)
        header_lines.append(f"📊 Backtest: *{correct}/{len(picks)} correct* — see below.")
    else:
        header_lines.append("🔥 Picks with the highest estimated chance across 12 leagues.")
    header_lines.append("")

    body = "\n\n".join(format_pick(i, p) for i, p in enumerate(picks, 1))

    footer = (
        "\n\n"
        "🎁 New user? Sign up at bankerai.ng — first 500 get 3 months Silver free.\n"
        "⚠️ For entertainment only. 18+. Gamble responsibly."
    )
    return "\n".join(header_lines) + body + footer


def send_to_telegram(text: str, token: str, chat_id: str) -> dict:
    r = requests.post(
        TG_API.format(token=token),
        json={
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "Markdown",
            "disable_web_page_preview": True,
        },
        timeout=15,
    )
    return r.json()


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--n", type=int, default=5)
    p.add_argument("--mode", choices=["backtest", "upcoming"], default="upcoming")
    p.add_argument("--edge", type=float, default=None,
                   help="Only show picks with edge over Bet365 ≥ this")
    p.add_argument("--send", action="store_true",
                   help="Actually post to Telegram. Otherwise print to stdout.")
    p.add_argument("--token", default=None,
                   help=f"Bot token (or set env {DEFAULT_TOKEN_ENV})")
    p.add_argument("--channel", default=None,
                   help=f"Channel id / @handle (or set env {DEFAULT_CHANNEL_ENV})")
    args = p.parse_args()

    picks = rank_top_picks(n=args.n, mode=args.mode, edge_filter=args.edge)
    if not picks:
        print("No picks generated — check that the model is trained.")
        sys.exit(1)

    message = compose_message(picks, args.mode)

    if not args.send:
        print("=" * 60)
        print("DRY RUN — this is what would be posted to Telegram:")
        print("=" * 60)
        print(message)
        print("=" * 60)
        print("\nTo actually post, re-run with --send (and set env vars).")
        return

    token = args.token or os.environ.get(DEFAULT_TOKEN_ENV)
    channel = args.channel or os.environ.get(DEFAULT_CHANNEL_ENV)
    if not token or not channel:
        sys.exit(f"! Missing {DEFAULT_TOKEN_ENV} or {DEFAULT_CHANNEL_ENV} env var.")

    resp = send_to_telegram(message, token, channel)
    if resp.get("ok"):
        print(f"✅ Posted to {channel} — message id {resp['result']['message_id']}")
    else:
        print(f"❌ Telegram error: {resp}")
        sys.exit(1)


if __name__ == "__main__":
    main()
