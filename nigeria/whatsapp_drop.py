"""The daily WhatsApp Community drop.

WhatsApp's Business API cannot post into a Community or a Channel, and the
gateways that can do it log in as a phone through WhatsApp Web, which breaks
WhatsApp's terms and puts the number at risk. The support number customers
already write to is not worth that. So this builds the post and emails it to
the owner with a wa.me link: one tap opens WhatsApp with the message written,
and the owner chooses the Community and presses send.

What goes in it:

  today     the free slate (the same picks anyone sees on the site without an
            account), kept to matches played today in Lagos and to one pick
            per match. Two picks on one fixture are close to the same bet, and
            the free slate does carry pairs ("Benfica or Draw" and "Benfica
            DNB" on 2 Nov). Nothing past the free three is used, so no paid
            pick is given away; on a quiet day that means fewer than three.
  results   how the previous drop's picks settled, losses included, read from
            picks_history. The Community sees every graded pick it was given,
            not a selection of the good ones.

No hit rate or ROI is quoted. The Track Record link is where those live.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib.parse import quote

from nigeria.db import (
    IS_POSTGRES,
    claim_notification_delivery,
    ensure_schema,
    finish_notification_delivery,
    get_conn,
    log_event,
)
from club.display_names import display_name, display_selection
from nigeria.email import SITE_URL, send_whatsapp_drop

DROP_EVENT = "whatsapp_drop_built"
DROP_DELIVERY_IDENTITY = "owner:whatsapp-drop"
LAGOS = timezone(timedelta(hours=1))


def _day(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()[:10]
    return str(value)[:10]


def _short_day(day: str) -> str:
    d = datetime.fromisoformat(day)
    return f"{d:%a} {d.day} {d:%b}"


def one_per_match(rows: list[dict], day: str) -> list[dict]:
    """Today's rows, first pick per fixture, in slate order."""
    seen: set[tuple] = set()
    out = []
    for r in rows:
        if _day(r.get("date")) != day:
            continue
        key = (r.get("league"), r.get("home"), r.get("away"))
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
    return out


def _pick_key(r: dict) -> dict:
    return {
        "match_date": _day(r.get("date")), "league": r.get("league") or "",
        "home": r.get("home") or "", "away": r.get("away") or "",
        "pick_label": r.get("pick_label") or "",
        "selection": r.get("selection") or r.get("pick_label") or "",
    }


def _event_rows(limit: int = 20) -> list[dict]:
    with get_conn() as c:
        rows = c.execute(
            "SELECT event_data FROM analytics_events WHERE event_type = ? "
            "ORDER BY id DESC LIMIT ?",
            (DROP_EVENT, limit),
        ).fetchall()
    out = []
    for r in rows:
        try:
            out.append(json.loads((r._d if IS_POSTGRES else dict(r))["event_data"] or "{}"))
        except (TypeError, ValueError):
            continue
    return out


def _previous_drop(day: str) -> dict | None:
    for e in _event_rows():
        if e.get("day") and e["day"] < day:
            return e
    return None


def _already_built(day: str) -> bool:
    return any(e.get("day") == day for e in _event_rows())


def settle(picks: list[dict]) -> list[dict]:
    """Each posted pick with its outcome: won, lost, void or pending."""
    out = []
    with get_conn() as c:
        for p in picks:
            row = c.execute(
                "SELECT correct, voided, actual_h, actual_a FROM picks_history "
                "WHERE match_date = ? AND league = ? AND home = ? AND away = ? "
                "AND pick_label = ?",
                (p["match_date"], p["league"], p["home"], p["away"], p["pick_label"]),
            ).fetchone()
            r = (row._d if IS_POSTGRES else dict(row)) if row else {}
            if r.get("voided"):
                outcome = "void"
            elif r.get("correct") == 1:
                outcome = "won"
            elif r.get("correct") == 0:
                outcome = "lost"
            else:
                outcome = "pending"
            score = None
            if r.get("actual_h") is not None and r.get("actual_a") is not None:
                score = f"{r['actual_h']}-{r['actual_a']}"
            out.append({**p, "outcome": outcome, "score": score})
    return out


def latest_settled_drop(now: datetime | None = None) -> dict | None:
    """The most recent drop before today, with how each of its picks settled.

    Public by construction: these are the free-slate picks the Community was
    given, and their results are on the Track Record. Every pick of that drop
    is returned, losses included, so a post built from it cannot show only
    the winners. Used for the daily social results post.
    """
    ensure_schema()
    now = now or datetime.now(timezone.utc)
    day = now.astimezone(LAGOS).date().isoformat()
    prev = _previous_drop(day)
    if not prev:
        return None
    return {"day": prev.get("day"), "results": settle(prev.get("picks") or [])}


#: Channel tag on every link in the drop. The site stores ?ref= on the first
#: visit and records it on the account at signup (users.referred_by), so the
#: weekly scorecard (docs/weekly-signups.sql, S3) can count the signups the
#: Community brings. Until 9 Nov 2026 these links were bare, and the first
#: scorecard showed 100% of eight weeks' signups as untagged. A tag that is
#: not a member's code earns no referral reward (nigeria/referral_rewards.py).
COMMUNITY_REF = "WACOMMUNITY"


def _tagged(path: str) -> str:
    return f"{SITE_URL}{path}?ref={COMMUNITY_REF}"


_MARK = {"won": "✅", "lost": "❌", "void": "↩️", "pending": "⏳"}
_WORD = {"won": "won", "lost": "lost", "void": "void, stake back", "pending": "result not in yet"}


def _shown(r: dict) -> tuple[str, str, str]:
    """Home, away and pick as the Community reads them: display names, so
    "Buyuksehyr or Draw" reads "Istanbul Basaksehir or Draw". Display only:
    the stored keys (_pick_key) and settle() keep the feed names."""
    home, away = r.get("home") or "", r.get("away") or ""
    pick = display_selection(r.get("selection") or "", home, away) or r.get("pick_label") or ""
    return display_name(home), display_name(away), pick


def compose(picks: list[dict], day: str, results: list[dict], results_day: str | None,
            paid_range: tuple[int, int]) -> str:
    lines: list[str] = []
    if picks:
        lines.append(f"⚽ *BankerAI · Today's AI picks* ({_short_day(day)})")
        for r in picks:
            prob = round(float(r.get("pick_prob") or 0) * 100)
            book = r.get("book_odds")
            price = (f"bookmaker odds {float(book):.2f}" if book
                     else f"fair odds {float(r.get('fair_odds') or 0):.2f}")
            home, away, pick = _shown(r)
            lines += [
                "",
                f"*{home} vs {away}* · {r.get('league_name') or r.get('league')}",
                f"Pick: {pick}",
                f"AI estimate {prob}% · {price}",
            ]
        if any(not r.get("book_odds") for r in picks):
            lines += ["", "Fair odds are the AI's price. Check your bookmaker's price before you stake."]
    if results:
        if lines:
            lines.append("")
        lines.append(f"*Results: picks from {_short_day(results_day)}*" if results_day
                     else "*Results: the last picks*")
        for r in results:
            home, away, pick = _shown(r)
            score = f" ({home} {r['score']} {away})" if r.get("score") else ""
            lines.append(f"{_MARK[r['outcome']]} {pick}: {_WORD[r['outcome']]}{score}")
    lo, hi = paid_range
    lines += [
        "",
        f"Subscribers get {lo}–{hi} picks a day across every market: {_tagged('/pricing')}",
        f"Every pick is published before kickoff and graded on the Track Record: {_tagged('/track-record')}",
        "",
        "18+ · Only stake what you can afford to lose.",
    ]
    return "\n".join(lines)


def share_link(text: str) -> str:
    return "https://wa.me/?text=" + quote(text, safe="")


def run_whatsapp_drop(
    slate: list[dict],
    *,
    paid_range: tuple[int, int],
    now: datetime | None = None,
    force: bool = False,
    sender: Callable[..., bool] = send_whatsapp_drop,
) -> dict:
    """Build today's post from the free slate and email it to the owner.

    Built once per Lagos day; a cron retry does not send a second email
    unless `force` is set. Returns what was built, which is public data."""
    ensure_schema()
    now = now or datetime.now(timezone.utc)
    day = now.astimezone(LAGOS).date().isoformat()
    if not force and _already_built(day):
        return {"sent": False, "day": day, "reason": "already_built"}

    picks = one_per_match(slate, day)
    prev = _previous_drop(day)
    results = settle(prev.get("picks") or []) if prev else []
    if not picks and not results:
        return {"sent": False, "day": day, "reason": "no_picks_today"}

    attempt_id = None
    if not force:
        attempt_id = claim_notification_delivery(
            email=DROP_DELIVERY_IDENTITY,
            kind=DROP_EVENT,
            dedupe_key=day,
            now=now,
        )
        if not attempt_id:
            return {"sent": False, "day": day, "reason": "already_built"}

    text = compose(picks, day, results, prev.get("day") if prev else None, paid_range)
    link = share_link(text)
    error = ""
    try:
        sent = bool(sender(day_label=_short_day(day), text=text, link=link,
                           picks=len(picks), results=len(results)))
    except Exception as exc:
        sent = False
        error = type(exc).__name__
    if not force:
        finish_notification_delivery(
            email=DROP_DELIVERY_IDENTITY,
            kind=DROP_EVENT,
            dedupe_key=day,
            attempt_id=attempt_id,
            sent=sent,
            error=error or "provider_rejected",
            now=now,
        )
    if sent:
        log_event(email="", event_type=DROP_EVENT, event_data=json.dumps({
            "day": day, "picks": [_pick_key(r) for r in picks],
        }))
    return {"sent": bool(sent), "day": day, "picks": len(picks),
            "results": len(results), "text": text, "link": link}
