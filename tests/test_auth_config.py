"""Auth misconfiguration must be loud, not silent.

SUPABASE_URL and SUPABASE_ANON_KEY had hardcoded fallbacks. Removing them
was correct, but they were never added to the deployment — and
caller_identity() answers a missing config the same way it answers a bad
token: by returning None. So every signed-in user silently became
anonymous. /me returned 401, the account page rendered "Your sign-in has
expired", and the picks page could not confirm a paying member's plan.
Nothing errored, nothing logged, and the only symptom looked like an
expired session.
"""
import re
from pathlib import Path

MAIN = Path(__file__).resolve().parent.parent / "api" / "main.py"


def _source() -> str:
    return MAIN.read_text(encoding="utf-8")


def test_supabase_credentials_have_no_hardcoded_fallback():
    """A real key in source is how the first version leaked one."""
    src = _source()
    m = re.search(r'SUPABASE_ANON_KEY\s*=\s*os\.environ\.get\(([^)]*)\)', src)
    assert m, "SUPABASE_ANON_KEY is not read from the environment"
    assert "sb_publishable" not in m.group(1), (
        "a Supabase key is hardcoded as a fallback in api/main.py"
    )


def test_startup_reports_whether_tokens_can_be_verified():
    """Silence is what made this take a customer report to find."""
    src = _source()
    start = src.index("def _startup()")
    body = src[start: start + 2000]
    assert "SUPABASE_URL and SUPABASE_ANON_KEY" in body, (
        "startup does not check whether auth is configured"
    )
    assert "[auth]" in body, "startup logs no auth status"


def test_missing_config_is_flagged_as_an_error_not_a_note():
    """It logs out every customer; it must not read as informational."""
    src = _source()
    start = src.index("def _startup()")
    body = src[start: start + 2000]
    warn = body[body.index("missing = "):]
    assert "!!" in warn, (
        "the missing-config message is not marked as a failure, so it reads "
        "as routine startup noise"
    )
    assert "anonymous" in warn, (
        "the message does not state the consequence, which is that every "
        "signed-in user is treated as anonymous"
    )
