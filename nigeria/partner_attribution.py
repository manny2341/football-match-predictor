"""Server-owned acquisition partner definitions.

Campaign links may carry a short ``partner`` code, but the browser is never
trusted to define the partner or campaign.  Only codes in this registry can
be attached to an account, and the campaign is derived here on the server.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class PartnerCampaign:
    partner_code: str
    campaign_code: str
    partner_name: str


_CAMPAIGNS = {
    item.partner_code: item
    for item in (
        PartnerCampaign("kickoff-abuja", "partner-pilot-2026-10", "KICKOFF Sports Bar Abuja"),
        PartnerCampaign("playport-ibadan", "partner-pilot-2026-10", "PLAYPORT Ibadan"),
        PartnerCampaign("brila-media", "partner-pilot-2026-10", "Brila Media"),
        PartnerCampaign("miasport", "partner-pilot-2026-10", "Made In Africa Sport"),
        PartnerCampaign("fusion-benin", "partner-pilot-2026-10", "Fusion Bar & Grill Benin"),
        PartnerCampaign("tapout-port-harcourt", "partner-pilot-2026-10", "Tapout Bar & Grill Port Harcourt"),
    )
}


def resolve_partner_campaign(raw_code: str | None) -> PartnerCampaign | None:
    """Return a server-owned campaign definition for an exact known code."""
    code = (raw_code or "").strip().lower()
    return _CAMPAIGNS.get(code)


def partner_campaign_codes() -> tuple[str, ...]:
    """Expose the fixed registry for tests and internal link generation."""
    return tuple(_CAMPAIGNS)
