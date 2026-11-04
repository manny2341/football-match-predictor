"""Give every stadium photo in globals.css a blurred placeholder layer.

The photos are CSS backgrounds of 94-183 KB, so on a slow connection a page
showed a flat surface until the whole file arrived. Each `background-image`
that points at /public/bankerai-*.webp gets a second, tiny layer underneath: a
24 px wide copy, Gaussian-blurred and inlined as a JPEG data URI (about
600 bytes). The browser paints it immediately and the real photo covers it as
soon as it decodes, the same idea as BlurHash or Next's blurDataURL.

Re-run after replacing a photo:
    python3 scripts/photo-placeholders.py
It rewrites existing placeholder layers, so running it twice is harmless.
"""
import base64
import io
import re
from pathlib import Path

from PIL import Image, ImageFilter

WEB = Path(__file__).resolve().parent.parent
CSS = WEB / "app" / "globals.css"
PUBLIC = WEB / "public"

# url("/file.webp") optionally followed by a placeholder layer we added before.
PATTERN = re.compile(
    r'background-image: url\("/(bankerai-[a-z0-9-]+\.webp)"\)'
    r'(?:, url\("data:image/jpeg;base64,[A-Za-z0-9+/=]+"\))?;'
)


def placeholder(name: str) -> str:
    with Image.open(PUBLIC / name) as img:
        img = img.convert("RGB")
        w, h = img.size
        small = img.resize((24, max(1, round(24 * h / w))), Image.LANCZOS)
        small = small.filter(ImageFilter.GaussianBlur(1.2))
        buf = io.BytesIO()
        small.save(buf, "JPEG", quality=60, optimize=True)
    return base64.b64encode(buf.getvalue()).decode()


def main() -> None:
    css = CSS.read_text()
    cache: dict[str, str] = {}

    def swap(m: re.Match) -> str:
        name = m.group(1)
        if name not in cache:
            cache[name] = placeholder(name)
        return f'background-image: url("/{name}"), url("data:image/jpeg;base64,{cache[name]}");'

    out, n = PATTERN.subn(swap, css)
    CSS.write_text(out)
    sizes = {k: len(v) for k, v in cache.items()}
    print(f"{n} backgrounds, {len(cache)} photos, placeholder bytes: {sizes}")


if __name__ == "__main__":
    main()
