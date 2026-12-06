"""Every page that sets its own openGraph must carry the preview picture.

A page's openGraph replaces the layout's whole, so a page without images was
shared to WhatsApp and X with no picture (6 Dec 2026). web/lib/ogImage.ts.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"


def test_every_open_graph_block_has_an_image():
    missing = []
    for f in list((WEB / "app").rglob("*.tsx")) + list((WEB / "components").rglob("*.tsx")):
        rel = str(f.relative_to(WEB))
        if rel == "app/layout.tsx":
            # The root layout's picture comes from app/opengraph-image.tsx.
            continue
        lines = f.read_text(encoding="utf-8").split("\n")
        for i, line in enumerate(lines):
            if "openGraph:" not in line:
                continue
            # The block from this line to its closing brace, wherever it ends.
            block = "\n".join(lines[i:i + 12])
            if "images" not in block.split("},", 1)[0] + "},":
                missing.append(f"{rel}:{i + 1}")
    assert missing == [], missing
