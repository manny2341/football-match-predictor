"""CryptAPI settlement facts are accepted only with the provider signature."""

import base64

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from nigeria.cryptapi import callback_signature_payload, verify_callback_signature
from nigeria.accounts import ensure_account_from_verified_identity


def test_signature_covers_the_exact_public_url(monkeypatch):
    monkeypatch.setenv("CRYPTAPI_CALLBACK_BASE", "https://payments.bankerai.ng")
    path = "/subscribe/crypto/callback"
    query = b"payment_id=p1&nonce=n1&value_coin=5&confirmations=1&txid_in=t1"
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_pem = private_key.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("ascii")
    signature = private_key.sign(
        callback_signature_payload(path, query),
        padding.PKCS1v15(),
        hashes.SHA256(),
    )
    encoded = base64.b64encode(signature).decode("ascii")

    assert verify_callback_signature(
        path=path,
        raw_query=query,
        signature_b64=encoded,
        public_key_pem=public_pem,
    )
    assert not verify_callback_signature(
        path=path,
        raw_query=query.replace(b"value_coin=5", b"value_coin=50"),
        signature_b64=encoded,
        public_key_pem=public_pem,
    )


def test_callback_rejects_missing_or_invalid_provider_signature(api):
    client, module, _ = api
    ensure_account_from_verified_identity(email="crypto@example.com")
    module.create_crypto_payment(
        payment_id="signed-payment",
        email="crypto@example.com",
        tier="silver",
        coin="bep20/usdt",
        deposit_address="0x1111111111111111111111111111111111111111",
        expected_amount=5.0,
        nonce="nonce-1",
    )
    url = (
        "/subscribe/crypto/callback?payment_id=signed-payment&nonce=nonce-1"
        "&value_coin=5&confirmations=1&txid_in=fabricated"
    )

    assert client.get(url).status_code == 401
    assert client.get(url, headers={"X-CA-Signature": "not-base64"}).status_code == 401
    assert module.get_crypto_payment("signed-payment")["status"] == "pending"
