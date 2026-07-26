"""
CryptAPI integration for USDT (TRC-20) subscription payments.

Nigerians use USDT-TRC20 heavily to hedge NGN volatility. CryptAPI acts as a
payment forwarder: we generate a unique deposit address per transaction, the
user sends USDT to that address, and CryptAPI:
  1. Forwards funds to our final wallet (minus a 1% platform fee)
  2. Calls our webhook when confirmations complete

No signup / no KYC / no api key needed on their end — we just need our
receiving wallet address in an env var. See https://docs.cryptapi.io/

Env vars:
  CRYPTAPI_USDT_TRC20_ADDRESS   — our Tron USDT wallet (funds land here)
  CRYPTAPI_CALLBACK_BASE        — public URL of our API (for webhook URL build)
                                  falls back to Railway's default if unset
"""
from __future__ import annotations

import os
import secrets
from typing import TypedDict
from urllib.parse import urlencode

import requests


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
CRYPTAPI_BASE = "https://api.cryptapi.io"
CRYPTAPI_COIN = "trc20/usdt"   # USDT on Tron — lowest fees, most common in NG

# Tier pricing in USDT. Higher than direct NGN conversion so ~$0.30 network
# fees stay proportional. Adjust here and redeploy — no downstream changes.
TIER_PRICES_USDT: dict[str, float] = {
    "silver":  2.0,
    "gold":    5.0,
    "diamond": 15.0,
}

TIER_LABEL: dict[str, str] = {
    "silver":  "Silver",
    "gold":    "Gold",
    "diamond": "Diamond",
}


def is_configured() -> bool:
    return bool(os.environ.get("CRYPTAPI_USDT_TRC20_ADDRESS", "").strip())


def _receiving_address() -> str:
    addr = os.environ.get("CRYPTAPI_USDT_TRC20_ADDRESS", "").strip()
    if not addr:
        raise RuntimeError("CRYPTAPI_USDT_TRC20_ADDRESS not configured")
    return addr


def _callback_base() -> str:
    return os.environ.get(
        "CRYPTAPI_CALLBACK_BASE",
        "https://bankerai-production.up.railway.app",
    ).rstrip("/")


# ---------------------------------------------------------------------------
# API calls
# ---------------------------------------------------------------------------
class CreateAddressResult(TypedDict):
    address_in: str   # unique deposit address user sends USDT to
    address_out: str  # our final wallet (funds forwarded here)
    callback_url: str
    minimum_transaction: int   # in smallest coin unit (satoshis-equivalent)


def create_payment_address(payment_id: str, nonce: str) -> CreateAddressResult:
    """Ask CryptAPI to generate a fresh unique deposit address bound to our
    receiving wallet + a callback URL that includes this payment's id + nonce.

    The nonce is a per-payment secret we store in the DB and verify on the
    callback so a spoofed webhook can't credit a payment we didn't initiate.
    """
    receiving = _receiving_address()
    callback_url = f"{_callback_base()}/subscribe/crypto/callback?payment_id={payment_id}&nonce={nonce}"

    params = {
        "callback": callback_url,
        "address":  receiving,
        # Convert amount from crypto to fiat display in CryptAPI dashboard,
        # not required for functionality — helps our own reconciliation.
        "pending":  1,   # fire callback on 0-confirmation (pending) too
        "confirmations": 1,   # then again on 1-confirmation (settled)
    }
    url = f"{CRYPTAPI_BASE}/{CRYPTAPI_COIN}/create/?{urlencode(params)}"

    r = requests.get(url, timeout=15)
    r.raise_for_status()
    data = r.json()
    if data.get("status") != "success":
        raise RuntimeError(f"CryptAPI create failed: {data}")
    return {
        "address_in":  data["address_in"],
        "address_out": data["address_out"],
        "callback_url": callback_url,
        "minimum_transaction": int(data.get("minimum_transaction", 0)),
    }


def qr_code_url(address: str, amount_usdt: float | None = None,
                size: int = 512) -> str:
    """Public URL to a QR code image users can scan from a mobile wallet.
    Encodes the deposit address and optionally the exact amount so the wallet
    pre-fills the send form. Uses CryptAPI's own QR helper for consistency."""
    params: dict[str, str | int] = {"address": address, "size": size}
    if amount_usdt:
        params["value"] = f"{amount_usdt:.4f}"
    return f"{CRYPTAPI_BASE}/{CRYPTAPI_COIN}/qrcode/?{urlencode(params)}"


def new_nonce() -> str:
    """Cryptographically-random per-payment nonce for callback verification."""
    return secrets.token_urlsafe(24)
