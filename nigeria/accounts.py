"""Authenticated account bootstrap domain service.

Routes verify identity. This module owns the one idempotent transition from a
verified Supabase email to a BankerAI user row and first-touch attribution.
"""
from __future__ import annotations

from dataclasses import dataclass

from nigeria.db import (
    attach_late_referral,
    create_user,
    get_user_by_email,
    record_partner_attribution,
)


@dataclass(frozen=True)
class AccountBootstrap:
    email: str
    referral_code: str
    tier: str
    created: bool
    late_referral_attached: bool = False


def ensure_account_from_verified_identity(
    *,
    email: str,
    name: str = "",
    referred_by: str | None = None,
    partner_code: str | None = None,
) -> AccountBootstrap:
    """Create or repair one verified caller's product account.

    The caller must already have verified ``email`` against Supabase. Client
    input can supply attribution hints, never the account identity or tier.
    """
    owner = email.strip().lower()
    if not owner:
        raise ValueError("verified email is required")

    existing = get_user_by_email(owner)
    if existing:
        attached = False
        if referred_by and not existing.get("referred_by"):
            attached = attach_late_referral(email=owner, referral_code=referred_by)
        return AccountBootstrap(
            email=owner,
            referral_code=str(existing.get("referral_code") or ""),
            tier=str(existing.get("tier") or "free"),
            created=False,
            late_referral_attached=attached,
        )

    code, created = create_user(
        name=name,
        email=owner,
        whatsapp="",
        country="NG",
        referred_by=referred_by or None,
    )
    if created:
        record_partner_attribution(email=owner, partner_code=partner_code)
    user = get_user_by_email(owner) or {}
    return AccountBootstrap(
        email=owner,
        referral_code=code,
        tier=str(user.get("tier") or "free"),
        created=created,
    )
