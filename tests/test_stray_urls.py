"""URLs Google has invented from text on our pages must not 404."""
import json
import subprocess
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"


def _redirects():
    out = subprocess.run(
        ["node", "-e", "require('./next.config.js').redirects().then(r => console.log(JSON.stringify(r)))"],
        cwd=WEB, capture_output=True, text=True, check=True,
    )
    return json.loads(out.stdout)


def test_month_from_the_price_cards_goes_to_pricing():
    # Search Console, 8 Dec 2026: /month (referrer /pricing) failed the 404
    # validation. It comes from the "/month" suffix on the price cards.
    r = {x["source"]: x for x in _redirects()}
    assert r["/month"]["destination"] == "/pricing" and r["/month"]["permanent"] is True
