"""Regenerates public/og-image.jpg (1200x630 link preview) from the live scene.
Usage, with `npm run dev` running: python scripts/make-og-image.py [http://localhost:5173/]"""
import pathlib, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173/"
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "og-image.jpg"
CSS = """#ui{display:none} .og{position:fixed;right:56px;top:0;bottom:0;width:440px;display:grid;align-content:center;gap:20px;color:#fff3d6;
font:900 62px/1.12 'Be Vietnam Pro';letter-spacing:-.03em;text-shadow:0 0 24px #231d57,0 0 8px #231d57} .og span{color:#ffd566} .og p{font:700 28px/1.4 'Be Vietnam Pro';letter-spacing:0;margin:0}"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", headless=True, args=["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"])
    g = b.new_page(viewport={"width": 1200, "height": 630})
    g.goto(URL + "?now=2027-01-10T12:00:00%2B07:00")  # "BÍNH NGỌ" on the calendar: right before and after 1 January
    g.wait_for_selector("#scene.on")
    g.add_style_tag(content=CSS)
    g.evaluate("""() => { const d = document.createElement('div'); d.className = 'og';
      d.innerHTML = '<div>Có người nhờ <span>Mùi</span> húc bay điều này giúp bạn</div><p>Mở ra, giữ, rồi thả!</p>'; document.body.append(d);
      const G = __mui.game; G.sheet = 0.01; G.step(900); G.press(); G.charge = 0.42; G.step(120); }""")
    g.wait_for_timeout(300)
    OUT.parent.mkdir(exist_ok=True)
    g.screenshot(path=str(OUT), type="jpeg", quality=88)
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
    b.close()
