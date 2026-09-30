"""Saved Coach conversations are bounded and account-owned."""


def _headers(sign_in, email="coach@example.com"):
    sign_in(email)
    return {"Authorization": "Bearer test"}


def _conversation():
    return {
        "title": "Arsenal v Chelsea",
        "context": {"league": "E0", "home": "Arsenal", "away": "Chelsea"},
        "messages": [
            {"id": "u1", "role": "user", "parts": [{"type": "text", "text": "Challenge this pick"}]},
            {"id": "a1", "role": "assistant", "parts": [{"type": "text", "text": "The main risk is..."}]},
        ],
    }


def test_history_requires_verified_identity(api):
    client, _module, sign_in = api
    sign_in(None)
    listing = client.get("/coach/conversations")
    assert listing.status_code == 401
    assert listing.json()["detail"]["message"] == "Sign in to sync your Coach history."
    assert client.put("/coach/conversations/c1", json=_conversation()).status_code == 401


def test_conversation_round_trip_and_update(api):
    client, _module, sign_in = api
    headers = _headers(sign_in)
    saved = client.put("/coach/conversations/c1", json=_conversation(), headers=headers)
    assert saved.status_code == 200
    assert len(saved.json()["conversation"]["messages"]) == 2

    listing = client.get("/coach/conversations", headers=headers).json()["conversations"]
    assert listing[0]["id"] == "c1"
    assert "messages" not in listing[0]

    body = _conversation()
    body["title"] = "Updated title"
    client.put("/coach/conversations/c1", json=body, headers=headers)
    loaded = client.get("/coach/conversations/c1", headers=headers).json()["conversation"]
    assert loaded["title"] == "Updated title"


def test_conversation_cannot_cross_accounts(api):
    client, _module, sign_in = api
    owner = _headers(sign_in)
    client.put("/coach/conversations/c1", json=_conversation(), headers=owner)

    other = _headers(sign_in, "other@example.com")
    assert client.get("/coach/conversations/c1", headers=other).status_code == 404
    assert client.delete("/coach/conversations/c1", headers=other).status_code == 404

    owner = _headers(sign_in)
    assert client.get("/coach/conversations/c1", headers=owner).status_code == 200


def test_conversation_ids_are_scoped_to_the_account(api):
    client, _module, sign_in = api
    first = _headers(sign_in, "first@example.com")
    assert client.put("/coach/conversations/same-id", json=_conversation(), headers=first).status_code == 200
    second = _headers(sign_in, "second@example.com")
    assert client.put("/coach/conversations/same-id", json=_conversation(), headers=second).status_code == 200
    assert client.get("/coach/conversations/same-id", headers=second).status_code == 200


def test_invalid_roles_and_oversized_ids_are_rejected(api):
    client, _module, sign_in = api
    headers = _headers(sign_in)
    body = _conversation()
    body["messages"] = [{"id": "s1", "role": "system", "parts": []}]
    assert client.put("/coach/conversations/c1", json=body, headers=headers).status_code == 400
    body["messages"] = [{"id": "u1", "role": "user", "parts": "not-a-list"}]
    assert client.put("/coach/conversations/c1", json=body, headers=headers).status_code == 400
    body["messages"] = [{"role": "user", "parts": []}]
    assert client.put("/coach/conversations/c1", json=body, headers=headers).status_code == 400
    assert client.put("/coach/conversations/bad/id", json=_conversation(), headers=headers).status_code in {404, 405}
