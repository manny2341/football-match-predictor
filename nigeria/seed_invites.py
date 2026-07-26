"""
Create a batch of invite codes so early testers can preview Gold-tier features.

Usage:
    python -m nigeria.seed_invites            # generates a starter batch
    python -m nigeria.seed_invites --n 20     # 20 codes
    python -m nigeria.seed_invites --label "Twitter DM batch" --n 10

Each code is one-use by default. Share with individual testers.
"""
from __future__ import annotations

import argparse
import secrets

from nigeria.db import create_invite, all_invites, ensure_schema

DEFAULT_BATCH = 10


def _new_code() -> str:
    alphabet = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
    return "TEST-" + "".join(secrets.choice(alphabet) for _ in range(6))


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--n", type=int, default=DEFAULT_BATCH)
    p.add_argument("--label", default="Prototype tester")
    p.add_argument("--max-uses", type=int, default=1)
    p.add_argument("--tier", default="gold",
                   choices=["free", "silver", "gold", "diamond"])
    args = p.parse_args()

    ensure_schema()
    codes = []
    for _ in range(args.n):
        code = _new_code()
        create_invite(code=code, label=args.label,
                      max_uses=args.max_uses, granted_tier=args.tier)
        codes.append(code)

    print(f"✓ Created {len(codes)} invite codes ({args.tier} tier · "
          f"{args.max_uses} use/code · label: {args.label!r})\n")
    for c in codes:
        print(f"  {c}")

    total = len(all_invites())
    print(f"\nTotal invites in DB: {total}")


if __name__ == "__main__":
    main()
