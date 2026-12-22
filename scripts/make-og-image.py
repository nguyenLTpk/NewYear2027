"""
Regenerates public/og-image.png (1200x630 social preview) from the live 3D hero shot.

Usage (with `npm run dev` running):
    python scripts/make-og-image.py [http://localhost:5173/]

Needs Python Playwright (`pip install playwright && playwright install chromium`). It opens the app,
starts the reveal, waits for play, then calls the dev-only hook `window.__thienha.ogImage()`, which
renders the hero shot (Dê Ngọc + Cổng Tam Quan) and lays the title over it. The PNG is the only static
image in the repo; it is referenced by the og:image / twitter:image meta tags and never loaded by WebGL.
"""

import base64
import pathlib
import sys

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173/"
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "og-image.png"


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-angle=default", "--ignore-gpu-blocklist", "--enable-gpu"])
        page = browser.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
        page.goto(URL + ("&" if "?" in URL else "?") + "q=cao")
        page.wait_for_function("() => !!window.__thienha", timeout=60_000)
        page.wait_for_selector("[data-start]", state="visible", timeout=60_000)
        page.click("[data-start]")
        page.wait_for_function("() => window.__thienha.storeRef.state === 'PLAYING'", timeout=30_000)
        page.wait_for_timeout(2500)  # let the camera settle and the lanterns drift off
        data_url = page.evaluate("() => window.__thienha.ogImage()")
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_bytes(base64.b64decode(data_url.split(",", 1)[1]))
        print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
        browser.close()


if __name__ == "__main__":
    main()
