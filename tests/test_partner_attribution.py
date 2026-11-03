"""Partner acquisition is first-touch and paid conversion is provider-verified."""


def _conversion_rows(db):
    with db.get_conn() as c:
        return c.execute(
            "SELECT provider_reference,user_email,partner_code,campaign_code,tier,provider "
            "FROM partner_conversions ORDER BY provider_reference"
        ).fetchall()


def test_new_account_accepts_only_a_server_known_partner(api, net):
    import nigeria.db as db

    client, _m, sign_in = api
    sign_in("partner@example.com")
    response = client.post(
        "/auth/ensure_user",
        json={"partner_code": "kickoff-abuja"},
        headers={"Authorization": "Bearer test", **net()},
    )

    assert response.status_code == 200
    assert response.json()["created"] is True
    attribution = db.partner_attribution_for_email("partner@example.com")
    assert attribution["partner_code"] == "kickoff-abuja"
    assert attribution["campaign_code"] == "partner-pilot-2026-10"

    sign_in("unknown@example.com")
    client.post(
        "/auth/ensure_user",
        json={"partner_code": "invented-by-client"},
        headers={"Authorization": "Bearer test", **net()},
    )
    assert db.partner_attribution_for_email("unknown@example.com") is None


def test_returning_account_cannot_be_reassigned(api, net):
    import nigeria.db as db

    client, _m, sign_in = api
    sign_in("first-touch@example.com")
    headers = {"Authorization": "Bearer test", **net()}
    client.post(
        "/auth/ensure_user",
        json={"partner_code": "playport-ibadan"},
        headers=headers,
    )
    second = client.post(
        "/auth/ensure_user",
        json={"partner_code": "brila-media"},
        headers=headers,
    )

    assert second.json()["created"] is False
    attribution = db.partner_attribution_for_email("first-touch@example.com")
    assert attribution["partner_code"] == "playport-ibadan"


def test_verified_paystack_fulfillment_records_one_conversion(api):
    import nigeria.db as db

    db.create_user(name="Partner", email="payer@example.com", whatsapp="")
    assert db.record_partner_attribution(
        email="payer@example.com", partner_code="brila-media",
    )
    kwargs = {
        "reference": "paystack-ref-1",
        "email": "payer@example.com",
        "tier": "gold",
        "amount_minor": 350000,
        "currency": "NGN",
        "paid_at": "2026-10-28T10:00:00Z",
        "customer_code": "CUS_test",
        "subscription_code": None,
        "intent_reference": None,
        "locked_price_naira": 3500,
        "founding": False,
    }

    assert db.fulfill_paystack_payment(**kwargs)["applied"] is True
    assert db.fulfill_paystack_payment(**kwargs)["applied"] is False
    rows = _conversion_rows(db)
    assert len(rows) == 1
    assert tuple(rows[0]) == (
        "paystack-ref-1", "payer@example.com", "brila-media",
        "partner-pilot-2026-10", "gold", "paystack",
    )


def test_verified_crypto_fulfillment_records_one_conversion(api):
    import nigeria.db as db

    db.create_user(name="Partner", email="crypto-partner@example.com", whatsapp="")
    db.record_partner_attribution(
        email="crypto-partner@example.com", partner_code="miasport",
    )
    db.create_crypto_payment(
        payment_id="crypto-partner-1",
        email="crypto-partner@example.com",
        tier="silver",
        coin="trc20/usdt",
        deposit_address="TPartnerAddress",
        expected_amount=5.0,
        nonce="nonce-partner",
    )

    first = db.fulfill_crypto_payment(
        payment_id="crypto-partner-1",
        value_received=5.0,
        txid="chain-partner-1",
        confirmations=1,
    )
    second = db.fulfill_crypto_payment(
        payment_id="crypto-partner-1",
        value_received=5.0,
        txid="chain-partner-1",
        confirmations=2,
    )

    assert first["applied"] is True
    assert second["applied"] is False
    rows = _conversion_rows(db)
    assert len(rows) == 1
    assert tuple(rows[0]) == (
        "crypto:chain-partner-1", "crypto-partner@example.com", "miasport",
        "partner-pilot-2026-10", "silver", "cryptapi",
    )


def test_campaign_report_is_aggregate_and_deletion_removes_email(api):
    import nigeria.db as db

    email = "private-partner@example.com"
    db.create_user(name="Private", email=email, whatsapp="")
    db.record_partner_attribution(email=email, partner_code="fusion-benin")
    db.fulfill_paystack_payment(
        reference="private-ref",
        email=email,
        tier="silver",
        amount_minor=150000,
        currency="NGN",
        paid_at="2026-10-28T12:00:00Z",
        customer_code="CUS_private",
        subscription_code=None,
        intent_reference=None,
        locked_price_naira=1500,
        founding=False,
    )

    summary = db.partner_campaign_summary()
    assert summary == [{
        "campaign_code": "partner-pilot-2026-10",
        "partner_code": "fusion-benin",
        "registrations": 1,
        "verified_paid_customers": 1,
        "verified_payments": 1,
        "partner_name": "Fusion Bar & Grill Benin",
    }]
    assert email not in repr(summary)

    result = db.delete_user_account(email)
    assert result["partner_attribution"] == "anonymised"
    with db.get_conn() as c:
        stored = repr(c.execute(
            "SELECT user_email FROM partner_attributions UNION ALL "
            "SELECT user_email FROM partner_conversions"
        ).fetchall())
    assert email not in stored
    assert db.partner_campaign_summary()[0]["verified_paid_customers"] == 1
