"""Halloween dresses the homepage for one week and comes off by itself.

The theme is switched by date (Lagos time), not by a deploy: Vercel does not
auto-deploy this project, so a theme that needed a deploy to remove would
stay up until someone remembered. These tests pin the window and the wiring.
"""
import json
import subprocess
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def _is_halloween(iso: str) -> bool:
    src = (WEB / "lib" / "season.ts").read_text(encoding="utf-8")
    # Strip the TypeScript annotations so node can run the function as-is.
    js = (
        src.replace("export ", "")
        .replace("(now: Date): { month: number; day: number }", "(now)")
        .replace("(now: Date = new Date()): boolean", "(now = new Date())")
    )
    out = subprocess.run(
        ["node", "-e", js + f"\nconsole.log(JSON.stringify(isHalloween(new Date({json.dumps(iso)}))))"],
        capture_output=True, text=True, check=True,
    )
    return json.loads(out.stdout)


def test_window_is_lagos_24_to_31_october():
    assert not _is_halloween("2026-10-23T22:59:00Z")   # 23:59 Lagos, 23 Oct
    assert _is_halloween("2026-10-23T23:00:00Z")       # 00:00 Lagos, 24 Oct
    assert _is_halloween("2026-10-31T22:59:00Z")       # 23:59 Lagos, 31 Oct
    assert not _is_halloween("2026-10-31T23:00:00Z")   # midnight Lagos, 1 Nov
    assert not _is_halloween("2026-12-25T12:00:00Z")


def test_homepage_reads_the_date_on_every_revalidation():
    page = (WEB / "app" / "page.tsx").read_text(encoding="utf-8")
    assert "export const revalidate = 60" in page
    assert "halloween={isHalloween()}" in page


def test_decoration_is_hidden_and_still_for_reduced_motion():
    home = (WEB / "app" / "HomeClient.tsx").read_text(encoding="utf-8")
    assert 'halloween-dressing pointer-events-none absolute inset-0 -z-10" aria-hidden="true"' in home
    css = (WEB / "app" / "globals.css").read_text(encoding="utf-8")
    block = css[css.index("Halloween week (lib/season.ts)"):]
    assert ".halloween-bat { animation: none; }" in block
