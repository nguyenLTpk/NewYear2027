"""Automated acceptance checks. Usage: python scripts/qa.py <url of `npm run dev`> [group ...]
Groups: layout, input, soak, perf, edge, gift, compose, share, word, people, dare, replay, season, fallback, load. Default: all of them."""
import base64, io, json, os, re, sys, time, traceback
from PIL import Image
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173/"
WANT = sys.argv[2:]
SIZES = [(390, 844), (360, 640), (1440, 900)]
TURNED = [(844, 390)]  # phone held sideways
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
    """Plays one round in fixed 1/60 s steps and returns the simulated ms between release and 'done'.
    Frames are only drawn now and then: drawing hundreds in one task overruns a GPU on battery and kills the page."""
    return g.evaluate(
        """async ([o, ms]) => { const G = __mui.game; const rest = () => new Promise(r => setTimeout(r, 0));
        const tick = () => { G.update(1 / 60); if (G.photo) G.render(); };
        G.pause(); if (G.phase === 'done') { G.again(); for (let i = 0; i < 42; i++) tick(); }
        G.force(o); let t = 0; if (o === 'over') { while (G.phase === 'charge') tick(); }
        while (G.phase !== 'done' && t < ms) { tick(); t += 16.67; if (Math.round(t / 16.67) % 30 === 0) { G.step(0); await rest(); } }
        G.step(0); await rest(); return G.phase === 'done' ? t : -1; }""",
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
        # Mùi looks around while waiting: the muzzle may never reach the text (8.3 % margin on the page, 7.5 % of the box)
        over = g.evaluate("(()=>{let m=-1;for(let i=0;i<45;i++){__mui.game.step(200);const b=__mui.game.boxes();m=Math.max(m,(b.mui.x1-b.page.x0)/(b.page.x1-b.page.x0))}return m})()")
        check(f"{w}x{h} Mùi never covers the text while waiting", over <= 0.075, f"{over:.1%}")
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


def link(*d):
    return "?m=" + base64.urlsafe_b64encode(json.dumps([2, *d], ensure_ascii=False).encode()).decode().rstrip("=")


def finish(g, o="good"):
    play(g, o)
    g.evaluate("__mui.game.running || __mui.game.start()")
    g.wait_for_selector(".result .acts", timeout=4000)
    g.wait_for_timeout(1000)


@group
def edge(b):
    """Defects found by the tester in part 1: they must not come back."""
    g = page(b)
    fire = "([t,id])=>document.querySelector('#scene').dispatchEvent(new PointerEvent(t,{pointerId:id,bubbles:true,pointerType:'touch',clientX:180,clientY:500}))"
    g.evaluate(fire, ["pointerdown", 1])
    g.wait_for_timeout(250)
    g.evaluate(fire, ["pointerdown", 2])
    g.evaluate(fire, ["pointerup", 2])
    g.wait_for_timeout(80)
    check("a second finger does not release the hit", phase(g) == "charge", phase(g))
    g.evaluate("window.dispatchEvent(new Event('blur'))")
    g.wait_for_timeout(500)
    check("losing focus while holding walks Mùi back", phase(g) == "ready", phase(g))
    g.evaluate("__mui.game.force('weak')")
    g.wait_for_timeout(750)
    broken = g.evaluate("__mui.game.cal.broken")
    t = time.time()
    g.mouse.click(180, 400)
    g.wait_for_selector(".result .wish", timeout=4000)
    check("tapping skips to the wish even before the calendar breaks", not broken and time.time() - t < 1.3, f"{time.time()-t:.2f}s")
    g.context.close()
    # defects found by the tester in part 2
    g = page(b)
    for o in ("weak", "good", "perfect", "over"):
        g.evaluate(f"__mui.game.force('{o}')")
        g.wait_for_function("__mui.game.phase==='run'")
        g.mouse.click(180, 400)
        g.wait_for_selector(".result .wish", timeout=1500)
        early = phase(g)
        g.evaluate("document.querySelector('[data-a=compose]').click()")
        g.wait_for_timeout(120)
        g.evaluate("document.querySelector('[data-a=close]').click()")
        g.wait_for_function("__mui.game.phase==='ready'", timeout=2000)
        ok = g.evaluate("!__mui.game.cal.broken && getComputedStyle(document.querySelector('.hint')).visibility==='visible'")
        g.wait_for_timeout(300)
        check(f"'{o}': skip in the run-up, compose at once ({early}), close: playable again", ok and phase(g) == "ready")
    g.context.close()
    g = page(b, query=link("Minh", "Lan", "W" * 24, "W" * 120))
    size = g.evaluate("(()=>{const c=__mui.game.cal.canvas.getContext('2d');return parseFloat(c.font.match(/(\\d+(\\.\\d+)?)px/)[1])})()")
    check("a 24 letter word is still set large on the calendar", size >= 110, f"{size:.0f} of 1024 px")
    finish(g)
    edge_px = g.evaluate("(async()=>{const i=await createImageBitmap(await __mui.card);const c=new OffscreenCanvas(i.width,i.height).getContext('2d');c.drawImage(i,0,0);const d=c.getImageData(1030,1060,50,220).data;let n=0;for(let k=0;k<d.length;k+=4)if(d[k]<120)n++;return n})()")
    check("the photo card keeps a 120 letter word inside its margin", edge_px == 0, edge_px)
    g.context.close()
    g = page(b)
    g.evaluate("__mui.game.force('weak')")
    g.wait_for_timeout(3000)
    g.set_viewport_size({"width": 1440, "height": 900})
    g.wait_for_function("__mui.game.phase==='done'", timeout=5000)
    g.wait_for_timeout(1200)
    im = Image.open(io.BytesIO(g.screenshot())).convert("RGB")
    px = [im.getpixel(p) for p in ((8, 8), (1431, 60), (8, 300), (1431, 400))]
    check("dawn covers the whole screen after a resize", all(p[0] > 200 for p in px), px)
    g.context.close()


@group
def gift(b):
    wish = "Chúc năm mới bình an, sức khỏe dồi dào, đi đâu cũng gặp người tốt, làm gì cũng thấy vui và nhớ gọi cho nhau nhiều nhé! \U0001F33C"
    wish = wish[:120]
    names = ("Nguyễn Hoàng Bảo Trân", "Bà Nội <b>&\"'", "Tin nhắn chưa trả lời \U0001F605", wish)
    for w, h in SIZES + TURNED:
        g = page(b, w, h, link(*names))
        lead = g.inner_text(".lead")
        check(f"{w}x{h} first line names both people", names[0] in lead and names[1] in lead, lead)
        for o in ("weak", "good", "perfect", "over") if w == 390 else ("good",):
            finish(g, o)
            if o == "weak" or w != 390:
                check(f"{w}x{h} '{o}' shows the full {len(wish)} character wish as text", g.inner_text(".result .wish") == wish)
                r = g.evaluate("""(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();const w=q('.words'),a=q('.acts');G=__mui.game.boxes().mui;
                  const el=document.querySelector('.wish');return {top:w.top,bottom:w.bottom,acts:a.top,right:w.right,goat:G.y0,ab:a.bottom,clip:el.scrollWidth>el.clientWidth+1}})()""")
                check(f"{w}x{h} wish is on screen, clear of Mùi and the buttons", r["top"] >= 0 and not r["clip"] and (w > h or r["bottom"] <= r["goat"]) and r["bottom"] <= r["acts"] and r["ab"] <= h, {k: v if isinstance(v, bool) else round(v) for k, v in r.items()})
            if w == 390 and o != "over":
                g.evaluate("__mui.game.again()")
                g.evaluate("document.querySelector('.result').hidden=true")
                g.wait_for_function("__mui.game.phase==='ready'")
        check(f"{w}x{h} clean console", not g.logs, g.logs[:3] or "")
        g.context.close()
    evil = "<img src=x onerror=window.pwn=1>"
    g = page(b, query=link(evil[:24], "<script>pwn=1</script>", "<svg onload=pwn=1>", evil))
    finish(g)
    check("markup in a link stays plain text", g.evaluate("window.pwn===undefined && !document.querySelector('.lead img,.lead svg,.result img,.result script,.words svg')") and g.inner_text(".result .wish") == evil)
    g.context.close()
    old = base64.urlsafe_b64encode(json.dumps({"v": 1, "f": "Minh", "t": "Lan", "w": "Năm mới vạn sự như ý", "h": "Lộc", "m": "mai"}, ensure_ascii=False).encode()).decode().rstrip("=")
    g = page(b, query="?gift=" + old)
    finish(g)
    check("an old ?gift= link still delivers its wish", g.inner_text(".result .wish") == "Năm mới vạn sự như ý" and "Minh" in g.inner_text(".result .from"))
    g.context.close()
    for bad in ("?m=garbage", "?m=%%%", "?m=" + "A" * 5000, "?gift=garbage", link("a", "b", "", ""), "?m=bnVsbA"):
        g = page(b, query=bad)
        check(f"broken link {bad[:18]} falls back quietly", "Mùi giúp bạn" in g.inner_text(".lead") and not [l for l in g.logs if "pageerror" in l], g.logs[:2] or "")
        g.context.close()


@group
def compose(b):
    for w, h in SIZES + TURNED:
        g = page(b, w, h)
        finish(g)
        g.click("[data-a=compose]")
        g.wait_for_timeout(1300)
        r = g.evaluate("""(()=>{const s=document.querySelector('.sheet').getBoundingClientRect(),b=document.querySelector('.sheet [type=submit]').getBoundingClientRect(),p=__mui.game.boxes().page;
          return {top:s.top,left:s.left,bottom:s.bottom,send:b.bottom,pageBottom:p.y1,pageTop:p.y0,pageRight:p.x1,sx:document.documentElement.scrollWidth}})()""")
        clear = r["pageBottom"] <= r["top"] + 2 if w < h else r["pageRight"] <= r["left"]
        check(f"{w}x{h} composer fits and the calendar stays visible above it", (r["send"] <= h or h < 500) and r["bottom"] <= h + 1 and clear and r["pageTop"] >= 0 and r["sx"] <= w, {k: round(v) for k, v in r.items()})
        g.context.close()
    g = page(b)
    finish(g)
    g.click("[data-a=compose]")
    g.wait_for_timeout(900)
    ms = g.evaluate("""async()=>{const i=document.querySelector('[name=leave]');let worst=0;for(const t of ['B','Bà','Bài thuyết trình dở']){const a=performance.now();i.value=t;i.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));worst=Math.max(worst,performance.now()-a)}return worst}""")
    check("the calendar follows typing within 150 ms", ms <= 150 and g.evaluate("__mui.game.cal.text") == "Bài thuyết trình dở", f"{ms:.0f} ms")
    g.fill("[name=leave]", "Ừ" * 40)
    g.fill("[name=wish]", "ế" * 200)
    n = g.evaluate("[...document.querySelectorAll('[name=leave],[name=wish]')].map(e=>[...e.value].length)")
    check("limits are 24 and 120 characters", n == [24, 120], n)
    g.fill("[name=leave]", "   ")
    g.click(".sheet [type=submit]")
    check("an empty field is explained, nothing is sent", g.is_visible(".err") and g.is_visible(".edit"))
    g.set_viewport_size({"width": 390, "height": 460})
    g.wait_for_timeout(500)
    g.focus("[name=wish]")
    r = g.evaluate("(()=>{const a=document.querySelector('[name=wish]').getBoundingClientRect(),s=document.querySelector('.sheet').getBoundingClientRect();return [s.top,s.bottom,a.top,a.bottom]})()")
    check("keyboard open (390x460): the sheet and the focused field stay on screen", r[0] >= 0 and r[1] <= 461 and r[2] >= r[0] and r[3] <= 461, [round(v) for v in r])
    t = g.evaluate("fetch('/src/data/topics.ts').then(()=>import('/src/data/topics.ts')).then(m=>m.TOPICS.map(t=>[[...t.leave].length,[...t.wish].length,t.leave+' '+t.wish]))")
    bad = [x[2] for x in t if x[0] > 24 or x[1] > 120 or re.search(r"\b(tiền|lương|nợ|giàu|cưới|chồng|vợ|ế|thất nghiệp|sếp|cân nặng|béo|mập|giảm cân)\b", x[2], re.I)]
    check("at least 30 presets, in limits, no sensitive topics", len(t) >= 30 and not bad, bad or len(t))
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()


@group
def share(b):
    # native share: success, then cancel
    g = page(b, init="navigator.share=d=>{window.sent=d;return window.no?Promise.reject(new DOMException('x','AbortError')):Promise.resolve()};navigator.canShare=()=>true")
    finish(g)
    g.click("[data-a=compose]")
    g.wait_for_timeout(700)
    g.fill("[name=to]", "Bà Nội")
    g.fill("[name=from]", "Trân")
    g.evaluate("window.no=1")
    g.click(".sheet [type=submit]")
    g.wait_for_timeout(200)
    check("cancelling the share keeps everything typed", g.is_visible(".edit") and g.input_value("[name=to]") == "Bà Nội" and g.input_value("[name=from]") == "Trân")
    g.evaluate("window.no=0")
    g.click(".sheet [type=submit]")
    g.wait_for_selector(".sent:not([hidden])")
    d = g.evaluate("window.sent")
    check("native share gets a text and the link", "Trân" in d["text"] and "?m=" in d["url"], d["text"])
    r = page(b, query="?" + d["url"].split("?")[1])
    check("the recipient sees the names from the shared link", "Trân" in r.inner_text(".lead") and "Bà Nội" in r.inner_text(".lead"), r.inner_text(".lead"))
    r.context.close()
    g.click("[data-a=try]")
    g.wait_for_timeout(500)
    check("'Húc thử' previews the recipient's view", "Trân" in g.inner_text(".lead") and phase(g) == "ready", g.inner_text(".lead"))
    finish(g, "perfect")
    g.evaluate("window.sent=null")
    g.click("[data-a=photo]")
    g.wait_for_function("window.sent", timeout=4000)
    s = g.evaluate("(async()=>{const f=sent.files[0];const i=await createImageBitmap(f);return [i.width,i.height,f.type,f.size]})()")
    check("the photo is a PNG of at least 1080 px", max(s[:2]) >= 1080 and s[2] == "image/png", s)
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()
    # no native share: clipboard, then a browser that refuses the clipboard too
    for refuse in (False, True):
        g = page(b, init="delete Navigator.prototype.share;" + ("Object.defineProperty(navigator,'clipboard',{value:undefined});document.execCommand=()=>false;" if refuse else ""), permissions=["clipboard-read", "clipboard-write"])
        finish(g)
        g.click("[data-a=compose]")
        g.wait_for_timeout(600)
        g.click(".sheet [type=submit]")
        g.wait_for_selector(".sent:not([hidden])")
        url = g.input_value(".url")
        if refuse:
            check("clipboard refused: the link is shown for manual copy", "?m=" in url and "Chạm giữ" in g.inner_text(".done"))
        else:
            check("no native share: the link is copied", url in g.evaluate("navigator.clipboard.readText()"))
        g.context.close()


def ask(g):
    """From a result to a word round that is ready to play."""
    g.evaluate("document.querySelector('[data-a=again]').click()")
    g.evaluate("__mui.game.running || __mui.game.start()")
    g.wait_for_function("__mui.game.phase==='ready'", timeout=3000)


PIXELS = "(()=>{const c=document.querySelector('.paper');const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const o=[];for(let i=0;i<d.length;i+=64)o.push(d[i]<90?1:0);return o})()"


@group
def word(b):
    g = page(b)
    check("nothing about words before the first hit", not g.is_visible(".ask") and g.inner_text(".hint").count("chữ") == 0)
    finish(g)
    check("after the wish the next step is named", g.inner_text("[data-a=again]") == "Húc xin chữ", g.inner_text("[data-a=again]"))
    t = time.time()
    ask(g)
    check("the red paper is ready within 1 s", time.time() - t < 1.2, f"{time.time()-t:.2f}s")
    words = g.evaluate("[...document.querySelectorAll('[data-word]')].map(b=>b.textContent)")
    check("three different words to choose from", len(set(words)) == 3 and g.is_visible(".ask") and not g.is_visible(".lead"), words)
    g.click("[data-word='1']")
    check("choosing a word writes it on the paper", g.evaluate("__mui.game.cal.text") == words[1] and phase(g) == "ready")
    shapes = {}
    names = {"perfect": "bay bổng", "good": "vững vàng", "weak": "run run", "over": "móng dê"}
    for o, n in names.items():
        # the same word every time, so only the hit differs
        g.evaluate("localStorage.setItem('mui.words','')")
        finish(g, o)
        g.wait_for_timeout(900)
        w = g.evaluate("[__mui.written.word.word,__mui.written.style]")
        check(f"'{o}' writes '{w[0]}' and says why", w[1] == o and n in g.inner_text(".say") and w[0] in g.get_attribute(".paper", "aria-label"), g.inner_text(".say").replace("\n", " "))
        shapes[o] = g.evaluate("""async(o)=>{const B=await import('/src/share/brush.ts');const D=await import('/src/data/words.ts');const c=document.createElement('canvas');c.width=360;c.height=375;
          new B.Sheet(c,{word:D.wordById('an'),style:o}).draw(1);const d=c.getContext('2d').getImageData(0,0,360,375).data;const r=[];for(let i=0;i<d.length;i+=16)r.push(d[i]<90?1:0);return r}""", o)
        if o == "good":
            ink = g.evaluate(PIXELS)
            check("the ink is really on the paper", sum(ink) > len(ink) * 0.03, f"{sum(ink)/len(ink):.1%} ink")
        ask(g)
    keys = list(shapes)
    diff = {f"{a}/{c}": sum(x != y for x, y in zip(shapes[a], shapes[c])) / max(1, sum(shapes[a])) for i, a in enumerate(keys) for c in keys[i + 1:]}
    check("the four hands differ clearly for the same word", min(diff.values()) > 0.35, {k: f"{v:.0%}" for k, v in diff.items()})
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()
    g = page(b)
    finish(g)
    got = []
    counts = []
    for i in range(12):
        g.evaluate("document.querySelector('[data-a=again]').click()")
        g.evaluate("__mui.game.step(700)")
        offer = g.evaluate("[...document.querySelectorAll('[data-word]')].map(b=>b.textContent)")
        g.evaluate("document.querySelectorAll('[data-word]')[document.querySelectorAll('[data-word]').length-1].click()")
        counts.append(len(offer))
        play(g, "good")
        got.append(g.evaluate("__mui.written.word.id"))
    check("no word repeats until all twelve were asked for", len(set(got)) == 12 and counts == [3] * 10 + [2, 1], [got, counts])
    g.evaluate("document.querySelector('[data-a=again]').click()")
    check("a thirteenth round still offers three words", g.evaluate("document.querySelectorAll('[data-word]').length") == 3)
    g.context.close()
    for w, h in SIZES + TURNED:
        g = page(b, w, h)
        finish(g)
        ask(g)
        g.wait_for_timeout(300)
        a = g.evaluate("(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();const c=[...document.querySelectorAll('[data-word]')].map(b=>b.getBoundingClientRect()),p=__mui.game.boxes().page;return {right:Math.max(...c.map(r=>r.right)),bottom:Math.max(...c.map(r=>r.bottom)),low:Math.min(...c.map(r=>r.height)),px:p.x0,py:p.y0}})()")
        check(f"{w}x{h} word buttons are tappable and clear of the paper", a["low"] >= 44 and a["right"] <= w and (a["bottom"] <= a["py"] or a["right"] <= a["px"]), {k: round(v) for k, v in a.items()})
        finish(g, "perfect")
        g.wait_for_timeout(700)
        m = g.evaluate("(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();const p=q('.paper'),s=q('.say'),a=q('.acts'),G=__mui.game.boxes().mui;return {top:p.top,left:p.left,right:Math.max(p.right,s.right),bottom:Math.max(p.bottom,s.bottom),acts:a.top,goat:G.y0,gx:G.x0,w:p.width}})()")
        check(f"{w}x{h} the written word is on screen, clear of Mùi and the buttons", m["top"] >= 0 and m["left"] >= 0 and m["right"] <= w and m["bottom"] <= m["acts"] and (m["bottom"] <= m["goat"] or m["right"] <= m["gx"]) and m["w"] >= 180, {k: round(v) for k, v in m.items()})
        g.context.close()
    # keep it, give it
    g = page(b, init="navigator.share=d=>{window.sent=d;return Promise.resolve()};navigator.canShare=()=>true")
    finish(g)
    ask(g)
    finish(g, "over")
    g.wait_for_timeout(900)
    g.click("[data-a=photo]")
    g.wait_for_function("window.sent", timeout=4000)
    s = g.evaluate("(async()=>{const f=sent.files[0];const i=await createImageBitmap(f);return [i.width,i.height,f.type,f.name]})()")
    check("a word is saved as a 1080x1350 PNG", s[:3] == [1080, 1350, "image/png"] and s[3].startswith("chu-"), s)
    wd = g.evaluate("__mui.written.word.word")
    g.click(".acts [data-a=compose]")
    g.wait_for_timeout(900)
    check("'Tặng chữ này' attaches the word", g.is_visible(".with") and wd in g.inner_text(".with"), g.inner_text(".with"))
    g.evaluate("window.sent=null")
    g.click(".sheet [type=submit]")
    g.wait_for_selector(".sent:not([hidden])")
    k = page(b, query="?" + g.evaluate("sent.url").split("?")[1])
    finish(k)
    check("the recipient gets the same word with the wish", k.is_visible(".gift") and wd in k.get_attribute(".gift", "aria-label"), k.get_attribute(".gift", "aria-label"))
    check("still only three buttons on the result", k.evaluate("[...document.querySelectorAll('.result button')].filter(b=>b.checkVisibility()).length") == 3 and wd in k.inner_text("[data-a=photo]"), k.inner_text(".acts").replace("\n", " | "))
    k.click("[data-a=photo]")
    k.wait_for_selector(".viewer img[src]")
    k.wait_for_timeout(200)
    check("the third button opens the word full size", k.evaluate("document.querySelector('.viewer img').naturalWidth") == 1080)
    k.click("[data-a=unphoto]")
    check("the viewer closes", not k.is_visible(".viewer") and not k.logs, k.logs[:2] or "")
    k.context.close()
    g.click("[data-a=edit]")
    g.click("[data-a=unword]")
    g.evaluate("window.sent=null")
    g.click(".sheet [type=submit]")
    g.wait_for_function("window.sent")
    code = g.evaluate("sent.url").split("m=")[1]
    data = json.loads(base64.urlsafe_b64decode(code + "=" * (-len(code) % 4)))
    check("a removed word is not sent", len(data) == 5, data)
    g.context.close()
    for extra in (["zzz-p", 3000], [5, "x"], ["an-q"], ["", 1], ["an-p-fake"], ["an-p "], ["AN-p"]):
        g = page(b, query=link("Minh", "Lan", "Nỗi buồn cũ", "Vui nhé", *extra))
        finish(g)
        check(f"forged extras {extra} are ignored", not g.is_visible(".gift") and not g.is_visible(".dare") and g.inner_text(".result .wish") == "Vui nhé" and not g.logs)
        g.context.close()


@group
def people(b):
    g = page(b)
    finish(g)
    g.click(".acts [data-a=compose]")
    g.wait_for_timeout(700)
    names = g.evaluate("[...document.querySelectorAll('[data-circle]')].map(b=>b.textContent)")
    check("six kinds of people to write to", names == ["Mọi người", "Ông bà", "Bố mẹ", "Người thương", "Bạn bè", "Thầy cô, đồng nghiệp"], names)
    total = 0
    pairs = set()
    for i, n in enumerate(names):
        g.evaluate(f"document.querySelector('[data-circle=\"{i}\"]').click()")
        hints = g.evaluate("[...document.querySelectorAll('[data-topic]')].map(b=>b.textContent)")
        total += len(hints)
        pairs |= set(hints)
        check(f"'{n}' has its own suggestions, first one filled in", len(hints) >= 5 and g.input_value("[name=leave]") == hints[0] and len(g.input_value("[name=wish]")) > 20, hints)
    check("about 30 different suggestions", total >= 30 and len(pairs) == total, total)
    g.fill("[name=leave]", "Bài thuyết trình dở")
    g.fill("[name=wish]", "Lần sau sẽ khác nhé!")
    g.evaluate("document.querySelector('[data-circle=\"4\"]').click()")
    check("changing the person never overwrites what was typed", g.input_value("[name=leave]") == "Bài thuyết trình dở" and g.input_value("[name=wish]") == "Lần sau sẽ khác nhé!")
    g.fill("[name=to]", "Hùng")
    g.fill("[name=from]", "Trân")
    g.click("[data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    first = g.input_value(".url")
    g.click("[data-a=next]")
    v = g.evaluate("['to','from','leave','wish'].map(n=>document.querySelector(`[name=${n}]`).value)")
    check("'Chúc người tiếp theo' keeps the sender and starts clean", g.is_visible(".edit") and v[0] == "" and v[1] == "Trân" and v[2] in pairs and v[3] != "Lần sau sẽ khác nhé!", v)
    g.wait_for_timeout(150)
    check("the calendar follows", g.evaluate("__mui.game.cal.text") == v[2])
    g.click("[data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    check("a second, different link", g.input_value(".url") != first and not g.logs, g.logs[:2] or "")
    g.context.close()


@group
def dare(b):
    g = page(b)
    finish(g)
    g.click(".acts [data-a=compose]")
    g.wait_for_timeout(600)
    check("no challenge before there is a streak to beat", not g.is_visible(".bet"))
    g.evaluate("document.querySelector('[data-a=close]').click()")
    g.wait_for_function("__mui.game.phase==='ready'")
    finish(g, "perfect")
    for _ in range(2):
        ask(g)
        finish(g, "perfect")
    g.click(".acts [data-a=compose]")
    g.wait_for_timeout(600)
    shown = {}
    for i in range(6):
        g.evaluate(f"document.querySelector('[data-circle=\"{i}\"]').click()")
        shown[i] = g.evaluate("!document.querySelector('.bet').hidden")
    check("offered for friends, loved ones and everyone; never for elders, parents, teachers", shown == {0: True, 1: False, 2: False, 3: True, 4: True, 5: False}, shown)
    g.evaluate("document.querySelector('[data-circle=\"4\"]').click()")
    check("off by default", not g.is_checked("[name=dare]"))
    dec = lambda u: json.loads(base64.urlsafe_b64decode(u.split("m=")[1] + "=" * (-len(u.split("m=")[1]) % 4)))
    g.click("[data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    check("not in the link unless it was ticked", len(dec(g.input_value(".url"))) <= 6, dec(g.input_value(".url")))
    g.click("[data-a=edit]")
    g.check("[name=dare]")
    g.evaluate("document.querySelector('[data-circle=\"1\"]').click()")
    g.click("[data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    check("ticked, then switched to grandparents: still not sent", len(dec(g.input_value(".url"))) <= 6)
    g.click("[data-a=edit]")
    g.evaluate("document.querySelector('[data-circle=\"4\"]').click()")
    g.fill("[name=from]", "Minh")
    g.click("[data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    d = dec(g.input_value(".url"))
    check("ticked: the streak travels in the link", len(d) == 7 and d[6] == 3, d)
    g.context.close()
    g = page(b, query=link("Minh", "Lan", "Nỗi buồn cũ", "Vui nhé", "", 2))
    check("the recipient sees no challenge before the wish", not g.is_visible(".dare") and "đố" not in g.inner_text("#ui"))
    finish(g, "perfect")
    check("the challenge appears with the wish", "Minh đố bạn: 2" in g.inner_text(".dare"), g.inner_text(".dare"))
    ask(g)
    finish(g, "perfect")
    early = g.is_visible(".toast")
    ask(g)
    finish(g, "perfect")
    check("beating it is celebrated once, and only when beaten", not early and g.is_visible(".toast") and "vượt" in g.inner_text(".toast"), g.inner_text(".toast"))
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()


@group
def replay(b):
    g = page(b)
    finish(g, "perfect")
    t = g.evaluate("""async()=>{const a=performance.now();document.querySelector('[data-a=again]').click();while(__mui.game.phase!=='ready')await new Promise(requestAnimationFrame);return performance.now()-a}""")
    check("another round starts within 1 s", t <= 1000, f"{t:.0f} ms")
    widths = [g.evaluate("__mui.game.zone.to-__mui.game.zone.from")]
    for i in range(2, 13):
        finish(g, "perfect") if i < 4 else play(g, "perfect")
        if i == 2:
            check("two perfect hits in a row are celebrated", g.inner_text(".streak").startswith("2 "), g.inner_text(".streak"))
        g.evaluate("document.querySelector('[data-a=again]').click()")
        g.evaluate("__mui.game.step(700)")
        widths.append(g.evaluate("__mui.game.zone.to-__mui.game.zone.from"))
    check("the sweet spot narrows and stops at 6 %", all(x >= y - 1e-9 for x, y in zip(widths, widths[1:])) and abs(widths[-1] - 0.06) < 1e-6 and widths[0] < 0.19, [round(x, 3) for x in widths])
    check("streak counts every perfect hit", g.evaluate("__mui.streak") == 12, g.evaluate("__mui.streak"))
    play(g, "good")
    check("a non-perfect hit resets the streak", g.evaluate("__mui.streak") == 0)
    g.context.close()


@group
def season(b):
    for iso, head, lead in (("2026-12-31T23:59:30", "NĂM 2026", "2027"), ("2027-01-01T00:00:00", "BÍNH NGỌ", "Trước thềm"), ("2027-02-05T23:59:30", "BÍNH NGỌ", "Trước thềm"), ("2027-02-06T00:00:00", "BÍNH NGỌ", "Đầu năm")):
        for tz in ("Asia/Ho_Chi_Minh", "America/Los_Angeles"):
            g = page(b, query="?now=" + iso + "%2B07:00", timezone_id=tz)
            got = g.evaluate("__mui.game.cal.header"), g.inner_text(".lead")
            check(f"{iso} VN time, device in {tz}", got[0] == head and lead in got[1], got)
            g.context.close()


    g = page(b)
    ids = g.evaluate("import('/src/core/season.ts').then(m=>[['2027-01-01'],['2027-02-06']].map(([d])=>[-1,0].map(k=>m.seasonAt(Date.parse(d+'T00:00:00+07:00')+k).id)))")
    check("wording switches on the exact millisecond", ids == [["cuoi-nam", "giap-tet"], ["giap-tet", "tet"]], ids)
    g.context.close()
    # the page stays open across midnight
    for iso, head, lead in (("2026-12-31T23:59:56", "BÍNH NGỌ", "Trước thềm"), ("2027-02-05T23:59:56", "BÍNH NGỌ", "Đầu năm")):
        g = page(b, query="?now=" + iso + "%2B07:00")
        before = g.inner_text(".lead")
        g.wait_for_timeout(5500)
        got = g.evaluate("__mui.game.cal.header"), g.inner_text(".lead")
        check(f"open since {iso}: words change at midnight", got[0] == head and lead in got[1] and before != got[1], [before, got[1]])
        g.context.close()


@group
def fallback(b):
    c = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    g = c.new_page()
    errs = []
    g.on("pageerror", lambda e: errs.append(str(e)))
    g.add_init_script("HTMLCanvasElement.prototype.getContext=new Proxy(HTMLCanvasElement.prototype.getContext,{apply:(f,t,a)=>/webgl/.test(a[0])?null:Reflect.apply(f,t,a)});delete Navigator.prototype.share")
    g.goto(URL + link("Minh", "Lan", "Nỗi buồn cũ", "Năm mới vui thật nhiều"))
    g.wait_for_selector(".flat")
    check("no WebGL: the page still shows what to leave behind", "Nỗi buồn cũ" in g.text_content(".flat"))
    g.tap(".flat")
    g.wait_for_selector(".result .wish")
    check("no WebGL: one tap opens the wish", g.inner_text(".result .wish") == "Năm mới vui thật nhiều" and not errs, errs)
    g.click("[data-a=compose]")
    g.click("[data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    check("no WebGL: a wish can be sent", "?m=" in g.input_value(".url"))
    g.click("[data-a=close]")
    g.tap(".flat")
    g.wait_for_selector(".result .wish")
    seen = {}
    for want, hold in (("weak", 350), ("good", 800), ("perfect", None), ("over", 1800)):
        g.click("[data-a=again]")
        g.wait_for_timeout(700)
        n = g.evaluate("[...document.querySelectorAll('[data-word]')].filter(b=>b.checkVisibility({visibilityProperty:true})).length")
        hint = g.inner_text(".hint")
        g.click("[data-word='1']")
        w = g.inner_text("[data-word='1']")
        ok = n == 3 and "Mùi" not in hint and w in g.text_content(".flat")
        x = g.evaluate("(()=>{const r=document.querySelector('.flat').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
        g.mouse.move(*x)
        g.mouse.down()
        if hold is None:
            g.wait_for_function("document.querySelector('.flat').classList.contains('now')", timeout=3000)
        else:
            g.wait_for_timeout(hold)
        g.mouse.up()
        g.wait_for_selector(".got .paper", timeout=3000)
        g.wait_for_timeout(1300)
        seen[want] = g.inner_text(".say b")
        check(f"no WebGL: choose, hold, release gives the '{want}' hand", ok and {"weak": "run run", "good": "vững vàng", "perfect": "bay bổng", "over": "móng dê"}[want] in seen[want] and w in g.get_attribute(".paper", "aria-label"), seen[want])
    check("no WebGL: no errors in the word rounds", not errs, errs)
    c.close()
    jitter = {}
    for mode in ("no-preference", "reduce"):
        g = page(b, reduced_motion=mode)
        # camera jerk (second difference) in the half second after the hit, stepped so frame rate does not matter
        jitter[mode] = g.evaluate("""()=>{const G=__mui.game;G.step(300);G.force('perfect');while(!G.cal.broken)G.step(10);const x=[];for(let i=0;i<30;i++){G.step(10);x.push(G.camera.position.x)}
          let m=0;for(let i=2;i<x.length;i++)m=Math.max(m,Math.abs(x[i]-2*x[i-1]+x[i-2]));return m}""")
        g.context.close()
    check("reduced motion removes the camera shake", jitter["reduce"] < 0.02 < jitter["no-preference"], {k: round(v, 4) for k, v in jitter.items()})
    g = page(b, reduced_motion="reduce")
    turn = g.evaluate("(()=>{const G=__mui.game;G.step(200);G.force('over');let m=0;for(let i=0;i<400&&G.phase!=='done';i++){G.step(16);m=Math.max(m,Math.abs(G.mui.spin.rotation.x),G.cal.broken?0:Math.abs(G.cal.pose.rotation.x))}return [m,G.phase]})()")
    check("reduced motion: no tumbling, the round still finishes", turn[0] <= 1.6 and turn[1] == "done", turn)
    g.context.close()
    g = page(b)
    check("no audio before a gesture", g.evaluate("__mui.audio.ctx===null"))
    g.click(".sound")
    g.mouse.click(180, 500)
    g.wait_for_timeout(200)
    check("muted: nothing is created", g.evaluate("__mui.audio.ctx===null"))
    g.reload()
    g.wait_for_selector("#scene.on")
    check("mute is remembered", g.get_attribute(".sound", "aria-label") == "Bật âm thanh")
    g.click(".sound")
    check("sound starts after switching it on", g.evaluate("__mui.audio.ctx!==null"))
    g.context.close()


@group
def load(b):
    """Production bundle on a slow phone. Needs `npm run preview` and QA_BUILD=<its url>."""
    url = os.environ.get("QA_BUILD")
    if not url:
        return print("SKIP set QA_BUILD to the `npm run preview` url")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    g = c.new_page()
    logs = []
    ext = []
    g.on("console", lambda m: logs.append(m.text[:200]) if m.type in ("error", "warning") else None)
    g.on("request", lambda r: ext.append(r.url) if not r.url.startswith((url, "data:", "blob:")) else None)
    s = c.new_cdp_session(g)
    s.send("Network.enable")
    s.send("Network.emulateNetworkConditions", {"offline": False, "latency": 60, "downloadThroughput": 10e6 / 8, "uploadThroughput": 3e6 / 8})
    s.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    t = time.time()
    g.goto(url, wait_until="commit")
    g.wait_for_selector("#scene.on", timeout=20000)
    check("build: playable within 5 s at 10 Mbps and 4x slower CPU", time.time() - t <= 5, f"{time.time()-t:.1f}s")
    s.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    g.mouse.move(200, 500)
    g.mouse.down()
    g.wait_for_timeout(700)
    g.mouse.up()
    g.wait_for_selector(".result .wish", timeout=6000)
    check("build: a real hit opens the wish, clean console", not logs, logs[:3] or "")
    check("build: only Google Fonts is loaded from outside", all("fonts.g" in u for u in ext), sorted({u.split("/")[2] for u in ext}))
    check("build: no test hooks", g.evaluate("window.__mui===undefined"))
    size = g.evaluate("(async()=>{const i=await createImageBitmap(await (await fetch(document.querySelector('meta[property=\"og:image\"]').content)).blob());return [i.width,i.height]})()")
    check("build: share image is 1200x630", size == [1200, 630], size)
    c.close()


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
