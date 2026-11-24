from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_slip_scan_is_authenticated_bounded_and_not_published():
    route = (ROOT / "web/app/api/slip-scan/route.ts").read_text()
    assert "serverAccessToken" in route
    assert 'checkAndIncrementQuota(email, "audit_call"' in route
    assert "MAX_IMAGE_BYTES" in route
    assert "SUPPORTED_TYPES" in route
    # The first bytes decide, not the declared type (24 Nov 2026).
    assert "sniffImageType(bytes)" in route
    assert "image_retained: false" in route
    assert "picks_history" in route


def test_scan_ui_requires_confirmation_before_calculation():
    page = (ROOT / "web/app/slip-scan/SlipScanClient.tsx").read_text()
    confirm = page.index("Confirm extracted slip")
    result = page.index("Price-implied chance")
    assert confirm < result
    assert "not BankerAI&apos;s model estimate" in page
    # The model check runs only on legs the member has confirmed.
    assert confirm < page.index("Check with BankerAI&apos;s model") if "Check with BankerAI&apos;s model" in page \
        else confirm < page.index("Check with BankerAI's model")
    assert "Not BankerAI picks and not part" in (ROOT / "api/main.py").read_text()
