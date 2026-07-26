"""Waitlist signup capture — SQLite-backed (with CSV backup for redundancy)."""
from __future__ import annotations

import csv
from datetime import datetime, timezone
from pathlib import Path

from nigeria.db import create_user, count_users

ROOT = Path(__file__).resolve().parent
SIGNUPS_CSV = ROOT / "signups.csv"

FIELDS = [
    "timestamp_utc", "name", "email", "whatsapp",
    "country", "state", "favourite_team",
    "tier_interest", "referral_source", "referral_code", "referred_by",
]


def _csv_backup(row: dict) -> None:
    """Append to a plaintext CSV in parallel. Belt + braces."""
    write_header = not SIGNUPS_CSV.exists()
    with SIGNUPS_CSV.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        if write_header:
            w.writeheader()
        w.writerow({k: row.get(k, "") for k in FIELDS})


def save_signup(*, name: str, email: str, whatsapp: str,
                country: str = "NG", state: str = "",
                favourite_team: str = "", tier_interest: str = "",
                referral_source: str = "",
                referred_by: str | None = None) -> tuple[str, bool]:
    """
    Persist a signup. Returns (referral_code, is_new_signup).
    """
    code, is_new = create_user(
        name=name, email=email, whatsapp=whatsapp,
        country=country, state=state, favourite_team=favourite_team,
        tier_interest=tier_interest, signup_source=referral_source,
        referred_by=referred_by,
    )
    if is_new:
        _csv_backup({
            "timestamp_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "name": name.strip(), "email": email.strip().lower(),
            "whatsapp": whatsapp.strip(),
            "country": country, "state": state,
            "favourite_team": favourite_team.strip(),
            "tier_interest": tier_interest,
            "referral_source": referral_source,
            "referral_code": code,
            "referred_by": referred_by or "",
        })
    return code, is_new


def count_signups() -> int:
    return count_users()
