"""Automated acceptance checks. Usage: python scripts/qa.py <url of `npm run dev`> [group ...]
Groups: layout, input, soak, perf, gift, compose, share, replay, season, fallback. Default: all of them."""
import json, sys, time, traceback
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173/"
WANT = sys.argv[2:]
SIZES = [(390, 844), (360, 640), (1440, 900)]
FAILS = []
GROUPS = {}


def group(f):
    GROUPS[f.__name__] = f
    return f


def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{info}]" if info != "" else ""), flush=True)
    if not ok:
        FAILS.append(name)


def page(b, w=390, h=844, query="", init=None, **kw):
    mobile = w < 800
    c = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2 if mobile else 1, has_touch=mobile, is_mobile=mobile, **kw)
    g = c.new_page()
    g.logs = []
    g.on("console", lambda m: g.logs.append(f"{m.type}: {m.text[:200]}") if m.type in ("error", "warning") else None)
    g.on("pageerror", lambda e: g.logs.append("pageerror: " + str(e)[:300]))
    if init:
        g.add_init_script(init)
    g.t0 = time.time()
    g.goto(URL + query)
    g.wait_for_selector("#scene.on", timeout=20000)
    return g


def phase(g):
    return g.evaluate("__mui.game.phase")


def play(g, outcome, ms=6000):
    """Plays one round in fixed steps and returns the simulated ms between release and 'done'."""
    return g.evaluate(
        """([o, ms]) => { const G = __mui.game; G.pause(); if (G.phase === 'done') { G.again(); G.step(700); }
        G.force(o); let t = 0; if (o === 'over') { while (G.phase === 'charge') { G.step(16); } }
        while (G.phase !== 'done' && t < ms) { G.step(16); t += 16.67; } return G.phase === 'done' ? t : -1; }""",
        [outcome, ms],
    )


@group
def layout(b):
    for w, h in SIZES:
        g = page(b, w, h)
        g.evaluate("__mui.game.step(400)")
        x = g.evaluate("__mui.game.boxes()")
        m, p = x["mui"], x["page"]
        share = (m["x1"] - m["x0"]) / w
        if w < 800:
            check(f"{w}x{h} Mùi is 32-48 % of the width", 0.32 <= share <= 0.48, f"{share:.1%}")
        inside = lambda q: q["x0"] >= -1 and q["x1"] <= w + 1 and q["y0"] >= 0 and q["y1"] <= h
        check(f"{w}x{h} Mùi and the calendar are fully on screen", inside(m) and inside(p), json.dumps({k: [round(v) for v in q.values()] for k, q in x.items()}))
        lead = g.evaluate("(()=>{const r=document.querySelector('.lead').getBoundingClientRect();return r.bottom})()")
        check(f"{w}x{h} heading does not touch the calendar", w > 800 or lead <= p["y0"], f"{lead:.0f} <= {p['y0']:.0f}")
        check(f"{w}x{h} no horizontal scroll, clean console", g.evaluate("document.documentElement.scrollWidth<=innerWidth") and not g.logs, g.logs[:3] or "")
        g.context.close()


@group
def input(b):
    want = [(330, "weak"), (800, "good"), (1145, "perfect"), (1900, "over")]
    for kind in ("mouse", "touch"):
        g = page(b)
        for hold, out in want:
            if out == "perfect":
                # releasing from Python has ~20 ms of jitter: release from the page once the hooves are on the line
                g.evaluate("(()=>{const G=__mui.game,c=document.querySelector('#scene');const o={pointerId:1,bubbles:true,clientX:200,clientY:500,pointerType:'%s'};c.dispatchEvent(new PointerEvent('pointerdown',o));const f=()=>G.charge>=(G.zone.from+G.zone.to)/2?c.dispatchEvent(new PointerEvent('pointerup',o)):requestAnimationFrame(f);f()})()" % kind)
                g.wait_for_timeout(1300)
            elif kind == "mouse":
                g.mouse.move(200, 500)
                g.mouse.down()
                g.wait_for_timeout(90)
                check(f"{kind}: hold reacts within 100 ms", g.evaluate("__mui.game.charge") > 0)
                g.wait_for_timeout(hold - 90)
                g.mouse.up()
            else:
                s = g.context.new_cdp_session(g)
                s.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 200, "y": 500}]})
                g.wait_for_timeout(hold)
                s.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            t = time.time()
            g.wait_for_function("__mui.game.phase==='done'", timeout=9000)
            got = g.evaluate("__mui.game.outcome")
            check(f"{kind}: holding {hold} ms gives '{out}' and breaks the calendar", got == out and g.evaluate("__mui.game.cal.broken"), f"{got}, done {time.time()-t:.1f}s after release")
            g.evaluate("__mui.game.again()")
            g.wait_for_function("__mui.game.phase==='ready'", timeout=3000)
        check(f"{kind}: clean console", not g.logs, g.logs[:3] or "")
        g.context.close()


@group
def soak(b):
    g = page(b)
    n = 0
    slow = {}
    for i in range(24):
        o = ["weak", "good", "perfect", "over"][i % 4]
        t = play(g, o)
        n += t > 0
        slow[o] = max(slow.get(o, 0), t)
        if i < 4:
            check(f"'{o}' breaks into at least 12 pieces", g.evaluate("__mui.game.cal.shardCount") >= 12, g.evaluate("__mui.game.cal.shardCount"))
    check("24 rounds in a row all finish", n == 24, n)
    check("release to finished dawn takes at most 4 s", max(slow.values()) <= 4000, {k: round(v) for k, v in slow.items()})
    mem = g.evaluate("(()=>{const i=__mui.game.renderer.info;return [i.memory.geometries,i.memory.textures,i.programs.length]})()")
    for i in range(8):
        play(g, "perfect")
    mem2 = g.evaluate("(()=>{const i=__mui.game.renderer.info;return [i.memory.geometries,i.memory.textures,i.programs.length]})()")
    check("no GPU leak over 8 more rounds", mem2[0] <= mem[0] + 1 and mem2[1] <= mem[1] + 1, f"{mem} -> {mem2}")
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()


@group
def perf(b):
    g = page(b)
    print(f"INFO ready {time.time()-g.t0:.1f}s after navigation (dev server, unbundled)")
    cdp = g.context.new_cdp_session(g)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    r = g.evaluate(
        """() => new Promise(res => { const G = __mui.game; const d = []; let l = performance.now(), t0 = l; let calls = 0;
        G.force('perfect'); const f = n => { d.push(n - l); l = n; calls = Math.max(calls, G.renderer.info.render.calls);
        if (n - t0 < 4000) requestAnimationFrame(f); else { d.sort((a, b) => a - b); res({ avg: d.length / 4, p95: d[Math.floor(d.length * .95)], worst: d[d.length - 1], calls, ratio: G.renderer.getPixelRatio() }); } };
        requestAnimationFrame(f); })"""
    )
    check("4x CPU throttle: hit sequence averages at least 30 FPS", r["avg"] >= 30, {k: round(v, 1) for k, v in r.items()})
    g.context.close()


def main():
    names = WANT or list(GROUPS)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chromium", headless=True, args=["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"])
        for n in names:
            print(f"== {n}", flush=True)
            try:
                GROUPS[n](b)
            except Exception:
                traceback.print_exc()
                check(f"{n} ran to the end", False)
        b.close()
    print(f"\n{len(FAILS)} failed" if FAILS else "\nALL PASSED")
    sys.exit(1 if FAILS else 0)


main()
