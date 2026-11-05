"""Pricing cards must not advertise a Coach or audit allowance the server refuses.

The cards (web/lib/tiers.ts and nigeria/config.py TIERS) once left Silver's
5 audits/day and Diamond's 100 off entirely, while LLM_QUOTAS granted them.
Under-selling is a lost upgrade; over-selling is a broken promise. Either way
the copy and api/main.py LLM_QUOTAS must say the same number.
"""
import re
from pathlib import Path

from api.main import LLM_QUOTAS
from nigeria.config import TIERS

ROOT = Path(__file__).resolve().parents[1]
CHECKS = {
    "coach_call": re.compile(r"AI Coach — (\d+) questions/day"),
    "audit_call": re.compile(r"Match audit — (\d+)/day"),
}
PAID = ("silver", "gold", "diamond")


def _web_features() -> dict[str, str]:
    src = (ROOT / "web/lib/tiers.ts").read_text()
    out = {}
    for key in PAID:
        block = re.search(rf'key: "{key}",(.*?)\n  \}}', src, re.S)
        assert block, f"tier {key} not found in tiers.ts"
        out[key] = block.group(1)
    return out


def test_python_cards_match_quotas():
    for key in PAID:
        text = "\n".join(TIERS[key.title()]["features"])
        for event, pattern in CHECKS.items():
            m = pattern.search(text)
            assert m, f"{key.title()} card omits its {event} allowance"
            assert int(m.group(1)) == LLM_QUOTAS[event][key], (
                f"{key.title()} card says {m.group(1)} for {event}, server allows {LLM_QUOTAS[event][key]}"
            )


def test_web_cards_match_quotas():
    for key, text in _web_features().items():
        for event, pattern in CHECKS.items():
            m = pattern.search(text)
            assert m, f"web {key} card omits its {event} allowance"
            assert int(m.group(1)) == LLM_QUOTAS[event][key], (
                f"web {key} card says {m.group(1)} for {event}, server allows {LLM_QUOTAS[event][key]}"
            )


def test_voice_is_only_claimed_where_transcription_is_allowed():
    for key in PAID:
        assert LLM_QUOTAS["transcribe_call"][key] > 0
    assert LLM_QUOTAS["transcribe_call"]["free"] == 0
    assert not any("spoken" in f for f in TIERS["Free"]["features"])
