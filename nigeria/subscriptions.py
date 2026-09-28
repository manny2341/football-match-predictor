"""Paystack subscription lifecycle rules shared by payment endpoints.

The provider permits more than one subscription per customer.  BankerAI does
not: a replacement may briefly coexist while its first payment settles, but
the previous subscription must then be disabled and remain recoverable until
that succeeds.
"""
from __future__ import annotations

from nigeria.paystack import (
    disable_subscription, fetch_customer, fetch_subscription, list_subscriptions,
)


NO_FUTURE_CHARGE = {
    "non-renewing", "cancelled", "canceled", "complete", "completed", "disabled",
}


def subscription_code(subscription: dict) -> str:
    return str(subscription.get("subscription_code") or subscription.get("code") or "").strip()


def subscription_status(subscription: dict) -> str:
    return str(subscription.get("status") or "").strip().lower()


def will_charge_again(subscription: dict) -> bool:
    """Unknown status fails closed and is treated as potentially chargeable."""
    return subscription_status(subscription) not in NO_FUTURE_CHARGE


def customer_subscriptions(primary_code: str, *, expected_email: str) -> list[dict]:
    """Return all subscriptions owned by the primary subscription's customer.

    Fetching the stored primary code gives us Paystack's numeric customer ID,
    which is the documented filter for the list endpoint.  Results belonging
    to another email are discarded defensively even though the provider did
    the customer filtering.
    """
    primary = fetch_subscription(primary_code)
    customer = primary.get("customer") or {}
    customer_id = customer.get("id") or customer.get("customer_code")
    listed = list_subscriptions(customer_id) if customer_id else []
    wanted = expected_email.strip().lower()
    by_code: dict[str, dict] = {}
    for item in [primary, *listed]:
        code = subscription_code(item)
        if not code:
            continue
        item_customer = item.get("customer") or {}
        item_email = str(item_customer.get("email") or "").strip().lower()
        if item_email and item_email != wanted:
            continue
        by_code[code] = item
    return list(by_code.values())


def customer_subscriptions_by_customer(customer_code: str, *, expected_email: str) -> list[dict]:
    """Recover subscriptions when an older payment flow lost the local code."""
    customer = fetch_customer(customer_code)
    customer_id = customer.get("id")
    if not customer_id:
        raise RuntimeError("Paystack customer is missing its numeric ID")
    wanted = expected_email.strip().lower()
    found: list[dict] = []
    for item in list_subscriptions(customer_id):
        item_customer = item.get("customer") or {}
        item_email = str(item_customer.get("email") or "").strip().lower()
        if not item_email or item_email == wanted:
            found.append(item)
    return found


def cancel_subscription(subscription_or_code: dict | str) -> bool:
    """Disable one subscription, returning whether an API mutation was needed."""
    subscription = (
        fetch_subscription(subscription_or_code)
        if isinstance(subscription_or_code, str)
        else subscription_or_code
    )
    if not will_charge_again(subscription):
        return False
    code = subscription_code(subscription)
    token = str(subscription.get("email_token") or "").strip()
    if not code or not token:
        raise RuntimeError("Paystack subscription is missing its cancellation credentials")
    disable_subscription(code, token)
    return True


def cancel_all_customer_subscriptions(primary_code: str, *, expected_email: str) -> list[str]:
    """Disable every potentially chargeable subscription for one customer."""
    cancelled: list[str] = []
    for subscription in customer_subscriptions(primary_code, expected_email=expected_email):
        code = subscription_code(subscription)
        if cancel_subscription(subscription):
            cancelled.append(code)
    return cancelled


def cancel_all_subscriptions_for_customer(customer_code: str, *, expected_email: str) -> list[str]:
    """Disable renewals using a customer code when no local sub code survives."""
    cancelled: list[str] = []
    for subscription in customer_subscriptions_by_customer(
        customer_code, expected_email=expected_email,
    ):
        code = subscription_code(subscription)
        if cancel_subscription(subscription):
            cancelled.append(code)
    return cancelled


def complete_subscription_replacement(*, intent_reference: str,
                                      new_subscription_code: str) -> bool:
    """Bind the new subscription, then retire the predecessor if one exists.

    A provider failure is persisted as ``pending`` before it is re-raised, so
    the hourly maintenance job can retry.  The previous code is never erased
    merely because the new subscription was created.
    """
    from nigeria.db import (
        bind_payment_intent_subscription, mark_subscription_replacement,
        release_payment_checkout_reservation,
    )

    intent = bind_payment_intent_subscription(
        reference=intent_reference,
        subscription_code=new_subscription_code,
    )
    if not intent:
        raise RuntimeError("subscription checkout intent was not found")
    release_payment_checkout_reservation(intent_reference)
    old_code = str(intent.get("replaces_subscription_code") or "").strip()
    if not old_code:
        mark_subscription_replacement(reference=intent_reference, status="none")
        return False
    if old_code == new_subscription_code:
        mark_subscription_replacement(reference=intent_reference, status="complete")
        return False
    try:
        cancel_subscription(old_code)
    except Exception as exc:
        mark_subscription_replacement(
            reference=intent_reference,
            status="pending",
            error=type(exc).__name__,
        )
        raise
    mark_subscription_replacement(reference=intent_reference, status="complete")
    return True
