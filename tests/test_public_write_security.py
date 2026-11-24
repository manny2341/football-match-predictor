"""Public write endpoints must bound input and preserve analytics identity."""


def test_legacy_signup_is_retired_and_writes_nothing(api, monkeypatch):
    """POST /signup took no token yet stored a name and WhatsApp number for
    any email, sent it a welcome email and spent invite codes. It is retired:
    410, and no signup, email or invite code is touched (24 Nov 2026)."""
    client, module, _sign_in = api
    touched = []
    import nigeria.signups as signups
    monkeypatch.setattr(signups, "save_signup", lambda **_k: touched.append("save"))
    monkeypatch.setattr(module, "send_welcome_once", lambda **_k: touched.append("email"))
    monkeypatch.setattr(module, "record_partner_attribution", lambda **_k: touched.append("partner"))
    response = client.post(
        "/signup",
        json={
            "name": "Steady Manny",
            "email": "person@example.com",
            "whatsapp": "+2348012345678",
            "invite_code": "ANY-CODE",
        },
    )
    assert response.status_code == 410
    assert response.json()["error"] == "gone"
    assert touched == []
    assert module.get_user_by_email("person@example.com") is None


def test_feedback_validates_contact_rating_and_payload_size(api):
    client, _module, _sign_in = api
    response = client.post(
        "/feedback",
        json={
            "email": "not-an-email",
            "page": "/picks",
            "rating": 11,
            "comment": "x" * 8_001,
        },
    )
    assert response.status_code == 422


def test_event_rejects_operational_event_names(api):
    client, _module, _sign_in = api
    response = client.post(
        "/event",
        json={"event_type": "payment_confirmed", "event_data": "{}"},
    )
    assert response.status_code == 422


def test_event_rejects_unverified_email_claim(api):
    client, _module, _sign_in = api
    response = client.post(
        "/event",
        json={
            "email": "victim@example.com",
            "event_type": "page_view",
            "event_data": "{}",
        },
    )
    assert response.status_code == 401


def test_event_records_verified_identity_under_client_namespace(api, monkeypatch):
    client, module, sign_in = api
    captured = {}
    sign_in("member@example.com")
    monkeypatch.setattr(module, "log_event", lambda **values: captured.update(values))

    response = client.post(
        "/event",
        headers={"Authorization": "Bearer test-token"},
        json={
            "email": "member@example.com",
            "event_type": "cta_click",
            "event_data": '{"target":"pricing"}',
        },
    )
    assert response.status_code == 200
    assert captured == {
        "email": "member@example.com",
        "event_type": "client_cta_click",
        "event_data": '{"target":"pricing"}',
    }


def test_account_bootstrap_rejects_an_unverified_request(api):
    client, _module, _sign_in = api
    response = client.post("/auth/ensure_user", json={})
    assert response.status_code == 401


def test_account_bootstrap_ignores_a_client_email_claim(api):
    client, _module, sign_in = api
    sign_in("owner@example.com")
    response = client.post(
        "/auth/ensure_user",
        headers={"Authorization": "Bearer test-token"},
        json={"email": "victim@example.com"},
    )
    assert response.status_code == 200
    assert _module.get_user_by_email("owner@example.com")["email"] == "owner@example.com"
    assert _module.get_user_by_email("victim@example.com") is None


def test_account_bootstrap_creates_only_the_verified_account(api, monkeypatch):
    client, module, sign_in = api
    email = "new-member@example.com"
    sign_in(email)
    monkeypatch.setattr(module, "email_welcome", lambda **_kwargs: True)

    response = client.post(
        "/auth/ensure_user",
        headers={"Authorization": "Bearer test-token"},
        json={},
    )
    assert response.status_code == 200
    assert response.json()["created"] is True
    assert module.get_user_by_email(email)["email"] == email
