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

import base64
import os
import secrets
from typing import TypedDict
from urllib.parse import urlencode

import requests
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
CRYPTAPI_BASE = "https://api.cryptapi.io"

# CryptAPI signs the full callback URL with this published RSA key and places
# the base64 signature in X-CA-Signature. Keep the provider signature and our
# per-payment nonce: the signature proves the settlement facts came from
# CryptAPI, while the nonce binds them to the checkout BankerAI created.
CRYPTAPI_CALLBACK_PUBLIC_KEY = """-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC3FT0Ym8b3myVxhQW7ESuuu6lo
dGAsUJs4fq+Ey//jm27jQ7HHHDmP1YJO7XE7Jf/0DTEJgcw4EZhJFVwsk6d3+4fy
Bsn0tKeyGMiaE6cVkX0cy6Y85o8zgc/CwZKc0uw6d5siAo++xl2zl+RGMXCELQVE
ox7pp208zTvown577wIDAQAB
-----END PUBLIC KEY-----"""

#: Which USDT chain we collect on.
#:
#: This was hardcoded to trc20/usdt with a comment claiming Tron had "the
#: lowest fees" and "~$0.30 network fees". Both are wrong, and it made USDT
#: unusable: CryptAPI's own /info/ endpoint reports a MINIMUM TRANSACTION of
#: 10.00 USDT on TRC-20 and an estimated network fee of 12.90. Silver at $2
#: and Gold at $5 are therefore below the floor — CryptAPI will not process
#: or forward them, so the deposit address it hands out can never settle.
#: Measured on production: eight payment attempts by six different users, all
#: Silver, every one stuck pending for ever. (No funds were lost; the chain
#: showed zero incoming transactions, so nobody's money is stranded.)
#:
#: Comparison from the same endpoint:
#:     trc20/usdt     min 10.00   est network fee 12.90
#:     erc20/usdt     min  2.00   est network fee  0.00  (but real gas is high)
#:     bep20/usdt     min  1.00   est network fee  0.00
#:     polygon/usdt   min  0.50   est network fee  0.12
#:
#: Configurable so switching chains is a Railway variable plus a wallet
#: address, not a code change.
CRYPTAPI_COIN = os.environ.get("CRYPTAPI_COIN", "trc20/usdt").strip()

#: Chains offered at checkout, in display order.
#:
#: More than one because BEP-20 and Polygon are both EVM chains and therefore
#: share a single 0x wallet — offering both costs one extra option on the
#: payment screen and no extra key management. Which one a customer picks is
#: about which network their USDT already sits on, and getting that wrong is
#: how people lose funds, so it is their choice rather than ours.
#:
#: Defaults to CRYPTAPI_COIN alone so an existing single-chain deployment is
#: unchanged until CRYPTAPI_COINS is set.
ENABLED_COINS: list[str] = [
    c.strip() for c in os.environ.get("CRYPTAPI_COINS", CRYPTAPI_COIN).split(",")
    if c.strip()
]

#: What a customer must select in their wallet. Getting this wrong is the
#: single most common way to lose a crypto payment, so it is shown rather
#: than left implied by a chain slug most people have never seen.
COIN_LABEL: dict[str, str] = {
    "trc20/usdt":   "USDT on Tron (TRC-20)",
    "bep20/usdt":   "USDT on BNB Smart Chain (BEP-20)",
    "polygon/usdt": "USDT on Polygon",
    "erc20/usdt":   "USDT on Ethereum (ERC-20)",
}


def coin_label(coin: str) -> str:
    return COIN_LABEL.get(coin, coin)


def transaction_explorer_url(coin: str, txid: str | None) -> str | None:
    """Chain-correct public transaction URL, or None for an unknown chain."""
    if not txid:
        return None
    base = {
        "trc20/usdt": "https://tronscan.org/#/transaction/",
        "bep20/usdt": "https://bscscan.com/tx/",
        "polygon/usdt": "https://polygonscan.com/tx/",
        "erc20/usdt": "https://etherscan.io/tx/",
    }.get((coin or "").strip().lower())
    return f"{base}{txid}" if base else None


def resolve_coin(requested: str | None) -> str:
    """The chain to collect on, or raise if it is not one we offer."""
    if not requested:
        return ENABLED_COINS[0] if ENABLED_COINS else CRYPTAPI_COIN
    c = requested.strip().lower()
    if c not in ENABLED_COINS:
        raise ValueError(
            f"{requested} is not an accepted network. "
            f"Choose one of: {', '.join(ENABLED_COINS)}."
        )
    return c

# Tier pricing in USDT. Whatever you set here must clear the chain's minimum
# transaction — minimum_transaction_coin() below enforces that at checkout
# rather than letting a customer discover it by waiting.
#: International pricing, set independently of the Naira prices.
#:
#: These are NOT a conversion of the NGN tiers and are not meant to be. The
#: Naira prices are founding-rate local pricing; these are what an
#: international subscriber pays, at a level that survives network fees and
#: clears every offered chain's minimum transaction.
#:
#: Raised from 2/5/15 on 2026-09-24. At $2, Silver sat close enough to the
#: floor that only Tron's 10 USDT minimum was blocking it; the new floor is
#: the product's worth abroad rather than the chain's limit.
TIER_PRICES_USDT: dict[str, float] = {
    "silver":   5.0,
    "gold":    10.0,
    "diamond": 15.0,
}

TIER_LABEL: dict[str, str] = {
    "silver":  "Silver",
    "gold":    "Gold",
    "diamond": "Diamond",
}


def _address_env_names() -> tuple[str, ...]:
    """Env vars that may hold the receiving wallet, most specific first.

    CRYPTAPI_WALLET_ADDRESS is chain-agnostic and the one to use going
    forward. The TRC-20-specific name is still read so switching chains does
    not require both variables to change at once — but note a wallet address
    is chain-specific, so changing CRYPTAPI_COIN without changing the address
    would forward funds to an address on the wrong network.
    """
    return ("CRYPTAPI_WALLET_ADDRESS", "CRYPTAPI_USDT_TRC20_ADDRESS")


def is_configured() -> bool:
    return any(os.environ.get(n, "").strip() for n in _address_env_names())


#: Address shape per chain family. A wallet address is chain-specific, and
#: CryptAPI forwards collected funds to whatever address we hand it — it does
#: not check that the address belongs to the chain we are collecting on.
#:
#: So switching CRYPTAPI_COIN without switching the address does not fail
#: loudly: it forwards real customer payments to an address on the wrong
#: network, where they are unrecoverable. The existing TRC-20 wallet is a
#: 34-character Tron address beginning with T; every EVM chain (BEP-20,
#: ERC-20, Polygon) needs a 42-character 0x address instead. The two are not
#: interchangeable and one cannot be converted into the other.
#:
#: This is checked before any address is issued rather than trusted to
#: whoever edits the Railway variables.
_ADDRESS_SHAPE: dict[str, tuple[str, str]] = {
    # chain prefix: (human description, regex)
    "trc20":   ("a Tron address (34 chars, starts with T)", r"^T[1-9A-HJ-NP-Za-km-z]{33}$"),
    "bep20":   ("an EVM address (42 chars, starts with 0x)", r"^0x[0-9a-fA-F]{40}$"),
    "erc20":   ("an EVM address (42 chars, starts with 0x)", r"^0x[0-9a-fA-F]{40}$"),
    "polygon": ("an EVM address (42 chars, starts with 0x)", r"^0x[0-9a-fA-F]{40}$"),
}


def address_chain_mismatch(address: str | None = None,
                           coin: str | None = None) -> str | None:
    """Why this wallet cannot receive on this chain, or None if it can.

    Returns None for a chain we have no shape for: unknown is not the same as
    wrong, and refusing every unrecognised chain would block a future one for
    no reason.
    """
    import re

    c = (coin or CRYPTAPI_COIN).strip().lower()
    family = c.split("/", 1)[0]
    shape = _ADDRESS_SHAPE.get(family)
    if not shape:
        return None
    addr = (address if address is not None else _raw_receiving_address()).strip()
    description, pattern = shape
    if re.match(pattern, addr):
        return None
    return (f"The configured wallet does not look like {description}, which is what "
            f"{c} pays out to. Sending to an address on the wrong network "
            f"loses the funds. Set CRYPTAPI_WALLET_ADDRESS to a {family} "
            f"address, or set CRYPTAPI_COIN back to the chain this wallet "
            f"belongs to.")


def _raw_receiving_address() -> str:
    for name in _address_env_names():
        addr = os.environ.get(name, "").strip()
        if addr:
            return addr
    raise RuntimeError("No CryptAPI receiving wallet configured "
                       "(set CRYPTAPI_WALLET_ADDRESS)")


def _receiving_address(coin: str | None = None) -> str:
    addr = _raw_receiving_address()
    mismatch = address_chain_mismatch(addr, coin)
    if mismatch:
        # Refuse rather than collect into a wallet that cannot be swept.
        raise RuntimeError(mismatch)
    return addr


_MIN_CACHE: dict[str, tuple[float, float]] = {}
_MIN_TTL_SEC = 6 * 60 * 60


def minimum_transaction_coin(coin: str | None = None) -> float | None:
    """CryptAPI's minimum payable amount for this chain, in USDT.

    Returns None if it cannot be determined. Callers treat None as "cannot
    verify" and let the payment through rather than blocking every checkout
    on a third-party outage — the failure this guards against is a permanent
    mispricing, not a transient one, and it is caught the moment the endpoint
    answers again.
    """
    import time as _time
    c = (coin or CRYPTAPI_COIN).strip()
    now = _time.time()
    hit = _MIN_CACHE.get(c)
    if hit and now - hit[0] < _MIN_TTL_SEC:
        return hit[1]
    try:
        r = requests.get(f"{CRYPTAPI_BASE}/{c}/info/", timeout=10)
        r.raise_for_status()
        val = float((r.json() or {}).get("minimum_transaction_coin") or 0)
    except Exception:
        return None
    if val <= 0:
        return None
    _MIN_CACHE[c] = (now, val)
    return val


def unpayable_reason(amount_usdt: float, coin: str | None = None) -> str | None:
    """Why this amount cannot be paid on this chain, or None if it can."""
    minimum = minimum_transaction_coin(coin)
    if minimum is None:
        return None
    if amount_usdt < minimum:
        c = (coin or CRYPTAPI_COIN).strip()
        return (f"{c} has a minimum payment of {minimum:g} USDT and this tier "
                f"costs {amount_usdt:g} USDT, so the payment could never "
                f"settle.")
    return None


def _callback_base() -> str:
    return os.environ.get(
        "CRYPTAPI_CALLBACK_BASE",
        "https://bankerai-production.up.railway.app",
    ).rstrip("/")


def callback_signature_payload(path: str, raw_query: bytes) -> bytes:
    """Exact public GET URL CryptAPI signs, preserving query ordering."""
    query = raw_query.decode("ascii")
    suffix = f"?{query}" if query else ""
    return f"{_callback_base()}{path}{suffix}".encode("utf-8")


def verify_callback_signature(
    *,
    path: str,
    raw_query: bytes,
    signature_b64: str,
    public_key_pem: str = CRYPTAPI_CALLBACK_PUBLIC_KEY,
) -> bool:
    """Verify CryptAPI's X-CA-Signature over the complete callback URL."""
    if not signature_b64:
        return False
    try:
        signature = base64.b64decode(signature_b64, validate=True)
        public_key = serialization.load_pem_public_key(public_key_pem.encode("ascii"))
        public_key.verify(
            signature,
            callback_signature_payload(path, raw_query),
            padding.PKCS1v15(),
            hashes.SHA256(),
        )
        return True
    except (InvalidSignature, ValueError, TypeError):
        return False


# ---------------------------------------------------------------------------
# API calls
# ---------------------------------------------------------------------------
class CreateAddressResult(TypedDict):
    address_in: str   # unique deposit address user sends USDT to
    address_out: str  # our final wallet (funds forwarded here)
    callback_url: str
    minimum_transaction: int   # in smallest coin unit (satoshis-equivalent)


def create_payment_address(payment_id: str, nonce: str,
                           coin: str | None = None) -> CreateAddressResult:
    """Ask CryptAPI to generate a fresh unique deposit address bound to our
    receiving wallet + a callback URL that includes this payment's id + nonce.

    The nonce is a per-payment secret we store in the DB and verify on the
    callback so a spoofed webhook can't credit a payment we didn't initiate.
    """
    coin = (coin or CRYPTAPI_COIN).strip()
    receiving = _receiving_address(coin)
    callback_url = f"{_callback_base()}/subscribe/crypto/callback?payment_id={payment_id}&nonce={nonce}"

    params = {
        "callback": callback_url,
        "address":  receiving,
        # Convert amount from crypto to fiat display in CryptAPI dashboard,
        # not required for functionality — helps our own reconciliation.
        "pending":  1,   # fire callback on 0-confirmation (pending) too
        "confirmations": 1,   # then again on 1-confirmation (settled)
    }
    url = f"{CRYPTAPI_BASE}/{coin}/create/?{urlencode(params)}"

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
                size: int = 512, coin: str | None = None) -> str:
    """Public URL to a QR code image users can scan from a mobile wallet.
    Encodes the deposit address and optionally the exact amount so the wallet
    pre-fills the send form. Uses CryptAPI's own QR helper for consistency."""
    params: dict[str, str | int] = {"address": address, "size": size}
    if amount_usdt:
        params["value"] = f"{amount_usdt:.4f}"
    return f"{CRYPTAPI_BASE}/{(coin or CRYPTAPI_COIN).strip()}/qrcode/?{urlencode(params)}"


def new_nonce() -> str:
    """Cryptographically-random per-payment nonce for callback verification."""
    return secrets.token_urlsafe(24)
