"""Automated acceptance checks. Usage: python scripts/qa.py <url of `npm run dev`> [group ...]
Groups: layout, input, soak, perf, edge, gift, compose, share, word, people, dare, replay, reply, brush, pet, discover, spring, season, fallback, load. Default: all of them."""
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


def unlink(url):
    code = url.split("m=")[1]
    return json.loads(base64.urlsafe_b64decode(code + "=" * (-len(code) % 4)))


def copied(g):
    """Copies the draft's link, returns its data and goes back to editing."""
    g.click(".edit [data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    d = unlink(g.input_value(".url"))
    g.click("[data-a=edit]")
    return d


BUTTONS = "[...document.querySelectorAll('.result button')].filter(b=>b.checkVisibility()).length"


@group
def reply(b):
    g = page(b, query=link("Minh", "Lan", "Chuyện riêng cũ", "Bí mật nhé", "vui-p"))
    finish(g)
    main = ".acts [data-a=compose]"
    check("a named gift can be answered, still three buttons", g.inner_text(main) == "Chúc lại Minh" and g.evaluate(BUTTONS) == 3, g.inner_text(main))
    g.click(main)
    g.wait_for_timeout(500)
    v = g.evaluate("['to','from','leave','wish'].map(n=>document.querySelector(`[name=${n}]`).value)")
    thanks = v[3]
    check("the reply swaps the names and repeats nothing received", v[:2] == ["Minh", "Lan"] and v[2] != "Chuyện riêng cũ" and "Bí mật" not in thanks and len(thanks) > 20, v)
    check("no word yet: the received one is not sent back alone", len(copied(g)) == 5)
    g.click("[data-a=close]")
    g.wait_for_function("__mui.game.phase==='ready'")
    finish(g)
    ask(g)
    finish(g, "good")
    check("a word round keeps the reply button", g.inner_text(main) == "Chúc lại Minh" and g.evaluate(BUTTONS) == 3, g.inner_text(main))
    mine = g.evaluate("__mui.written.word.id") + "-g"
    g.click(main)
    g.wait_for_timeout(500)
    g.evaluate("__mui.view.setBest(5)")
    g.evaluate("document.querySelector('[data-circle=\"4\"]').click()")
    check("a reply never offers a challenge", not g.is_visible(".bet"))
    g.evaluate("document.querySelector('[data-circle=\"0\"]').click()")
    d = copied(g)
    check("the reply carries the new word and the received one", len(d) == 8 and d[1:3] == ["Lan", "Minh"] and d[5:] == [mine, 0, "vui-p"], d)
    answer = d
    g.fill("[name=to]", "Hoa")
    d = copied(g)
    check("another name: the received word stays behind", len(d) == 6 and d[2] == "Hoa" and d[5] == mine, d)
    g.fill("[name=to]", "Minh")
    check("the same name again: the pair is back", copied(g)[5:] == [mine, 0, "vui-p"])
    g.fill("[name=wish]", "Câu này tự viết!")
    g.fill("[name=to]", "Hoa")
    check("a typed wish survives a change of name", g.input_value("[name=wish]") == "Câu này tự viết!")
    g.click(".edit [data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    g.click("[data-a=next]")
    g.fill("[name=to]", "Minh")
    d = copied(g)
    check("'Chúc người tiếp theo' leaves the reply behind", len(d) == 5 and d[1] == "Lan" and d[4] not in (thanks, "Câu này tự viết!"), d)
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()
    # the thank-you written for the sender does not travel to somebody else
    g = page(b, query=link("Minh", "Lan", "Nỗi buồn cũ", "Vui nhé"))
    finish(g)
    g.click(main)
    g.wait_for_timeout(500)
    g.fill("[name=to]", "Hoa")
    check("another name: the thank-you is replaced", g.input_value("[name=wish]") not in ("", thanks), g.input_value("[name=wish]"))
    g.fill("[name=to]", "Minh")
    check("the same name again: the thank-you is back", g.input_value("[name=wish]") == thanks)
    # preview: the reply is on the calendar now, the next answer still goes to Minh
    g.click(".edit [data-a=copy]")
    g.wait_for_selector(".sent:not([hidden])")
    g.click("[data-a=try]")
    g.wait_for_function("__mui.game.phase==='ready'")
    finish(g)
    check("previewing the reply shows the recipient's view", g.inner_text(".result .to") == "Minh ơi," and g.inner_text(main) == "Nhờ Mùi chúc một người", g.inner_text(main))
    ask(g)
    finish(g, "good")
    check("after a preview the reply still answers the received gift", g.inner_text(main) == "Chúc lại Minh", g.inner_text(main))
    g.context.close()
    for who, q in (("no link", ""), ("no sender name", link("", "Lan", "Nỗi buồn cũ", "Vui nhé"))):
        g = page(b, query=q)
        finish(g)
        check(f"{who}: the usual button", g.inner_text(main) == "Nhờ Mùi chúc một người", g.inner_text(main))
        g.context.close()
    for w, h in SIZES + TURNED:
        g = page(b, w, h, link(*answer[1:]))
        finish(g)
        r = g.evaluate("""(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();const a=q('.gift'),t=q('.twin'),w=q('.words'),c=q('.acts');
          return {a:a.width,t:t.width,gap:t.left-a.right,right:Math.max(t.right,w.right),bottom:Math.max(w.bottom,t.bottom),acts:c.top}})()""")
        check(f"{w}x{h} both words are visible side by side", r["a"] >= 48 and r["t"] >= 48 and r["gap"] > 0 and r["right"] <= w and r["bottom"] <= r["acts"], {k: round(x) for k, x in r.items()})
        if w == 390:
            check("the second label names the received word", "Vui" in g.get_attribute(".twin", "aria-label") and g.evaluate(BUTTONS) == 3)
            g.click("[data-a=photo]")
            g.wait_for_selector(".viewer img[src]")
            g.wait_for_timeout(300)
            size = g.evaluate("(()=>{const i=document.querySelector('.viewer img');return [i.naturalWidth,i.naturalHeight,i.alt]})()")
            check("the viewer shows both words in one picture", size[:2] == [1080, 1350] and " và " in size[2], size)
        check(f"{w}x{h} clean console", not g.logs, g.logs[:3] or "")
        g.context.close()
    g = page(b, query=link("Minh", "Lan", "Nỗi buồn cũ", "Vui nhé", "", 0, "vui-p"))
    finish(g)
    check("a received word without a new one is ignored", not g.is_visible(".twin") and not g.is_visible(".gift") and not g.logs, g.logs[:2] or "")
    for extra in (["an-p", 0, "zzz-p"], ["an-p", 0, 7], ["an-p", 0, "vui-p<b>"]):
        x = g.evaluate("q=>import('/src/share/gift.ts').then(m=>{const r=m.readGift(q);return [r.word.word.id,r.pair]})", link("Minh", "Lan", "Nỗi buồn cũ", "Vui nhé", *extra))
        check(f"forged pair {extra} is ignored", x == ["an", None], x)
    g.context.close()


@group
def brush(b):
    spy = "navigator.vibrate=()=>{window.buzz=(window.buzz||0)+1;return true};"
    g = page(b, init=spy)
    times = g.evaluate("import('/src/share/brush.ts').then(B=>Object.fromEntries(['perfect','good','weak','over'].map(o=>[o,B.writingTime(o)])))")
    check("four rhythms, all within 1.8 s", max(times.values()) <= 1.8 and len(set(times.values())) == 4, {k: round(x, 2) for k, x in times.items()})
    r = g.evaluate("""async()=>{const B=await import('/src/share/brush.ts'),D=await import('/src/data/words.ts');const out={};
      const mk=(id,style)=>{const c=document.createElement('canvas');c.width=360;c.height=375;c.getContext('2d',{willReadFrequently:true});return new B.Sheet(c,{word:D.wordById(id),style})};
      const px=(s,x=0,y=0,w=360,h=375)=>s.canvas.getContext('2d').getImageData(x,y,w,h).data;
      const diff=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>60)n++;return n};
      const seal=[284,295,36,36];
      await Promise.all([['perfect','nhan'],['good','tho'],['weak','khoe'],['over','ben']].map(async([o,id])=>{
        const still=mk(id,o);still.draw(1);const s=mk(id,o);const bare=px(s,...seal);let n=0,early=null;const t=performance.now();
        await new Promise(res=>{B.writeSlowly(s,()=>{n++;res()});setTimeout(()=>early=diff(px(s,...seal),bare),B.inkTime(o)*500)});
        const ms=performance.now()-t;await new Promise(r=>setTimeout(r,120));
        out[o]={ms,n,early,landed:diff(px(s,...seal),bare),same:diff(px(s),px(still))}}));
      const s=mk('an','over');s.ink(1);s.splash();const steps=[];for(let i=0;i<=4;i++){s.hooves(i);const d=px(s,130,280,150,90);let k=0;for(let j=0;j<d.length;j+=4)if(d[j]<90)k++;steps.push(k)}
      out.steps=steps;return out}""")
    steps = r.pop("steps")
    check("written slowly or at once: the same letters, marks and seal", all(x["same"] < 20 for x in r.values()), {k: x["same"] for k, x in r.items()})
    check("the seal lands last, once, on time", all(x["n"] == 1 and x["early"] < 300 < x["landed"] and x["ms"] < 1900 for x in r.values()), {k: [round(x["ms"]), x["early"], x["landed"]] for k, x in r.items()})
    check("hoofprints appear one after the other", all(x < y for x, y in zip(steps, steps[1:])), steps)
    finish(g)
    ask(g)
    finish(g, "over")
    g.wait_for_selector(".got[data-ink=done]", timeout=3000)
    # an explicit function: Playwright calls whatever function an expression evaluates to, which would stamp once here
    g.evaluate("()=>{window.stamps=0;window.buzz=0;const s=__mui.audio.stamp.bind(__mui.audio);__mui.audio.stamp=()=>{stamps++;s()}}")
    # started and tapped in one task, so a slow machine cannot finish the word first
    skipped = g.evaluate("""()=>{__mui.view.showWord(__mui.written,0,false);const was=document.querySelector('.got').dataset.ink;const m=__mui.game.boxes().mui;
      const o={pointerId:1,bubbles:true,pointerType:'touch',clientX:(m.x0+m.x1)/2,clientY:(m.y0+m.y1)/2};const c=document.querySelector('#scene');
      c.dispatchEvent(new PointerEvent('pointerdown',o));c.dispatchEvent(new PointerEvent('pointerup',o));return [was,document.querySelector('.got').dataset.ink,stamps,buzz,__mui.game.react===null]}""")
    check("a tap finishes the word at once, with one stamp, and is not also a tap on Mùi", skipped == ["writing", "done", 1, 1, True], skipped)
    g.wait_for_timeout(1900)
    check("the seal does not land twice", g.evaluate("[stamps,buzz]") == [1, 1] and not g.logs, g.logs[:2] or "")
    g.context.close()
    g = page(b, init=spy, reduced_motion="reduce")
    finish(g)
    ask(g)
    finish(g, "over")
    still = g.evaluate("(()=>{window.stamps=0;window.buzz=0;__mui.audio.stamp=()=>stamps++;__mui.view.showWord(__mui.written,0,__mui.game.reduced);return [__mui.game.reduced,document.querySelector('.got').dataset.ink,stamps,buzz]})()")
    check("reduced motion: the finished word is simply there", still == [True, "done", 0, 0], still)
    g.context.close()


@group
def pet(b):
    tap = "(()=>{const m=__mui.game.boxes().mui;return [(m.x0+m.x1)/2,(m.y0+m.y1)/2]})()"
    for mode in ("no-preference", "reduce"):
        g = page(b, reduced_motion=mode)
        before = g.evaluate(f"(()=>{{const p={tap};return [__mui.game.poke(...p),__mui.game.react]}})()")
        check(f"{mode}: no reaction before the hit", before == [False, None], before)
        finish(g)
        g.mouse.click(4, 440)
        check(f"{mode}: tapping beside Mùi does nothing", g.evaluate("__mui.game.react===null"))
        # Wrapped so it returns nothing: Playwright calls a script whose value is a function, here the last spy.
        g.evaluate("()=>{window.heard=[];for(const k of ['bell','bleat','sneeze']){const f=__mui.audio[k].bind(__mui.audio);__mui.audio[k]=(...a)=>{heard.push(k);f(...a)}}}")
        check(f"{mode}: no sound before the first tap", g.evaluate("heard") == [], g.evaluate("heard"))
        kinds = []
        turn = petals = 0
        for _ in range(4):
            g.mouse.click(*g.evaluate(tap))
            kinds.append(g.evaluate("__mui.game.react&&__mui.game.react.kind"))
            m = g.evaluate("""()=>new Promise(res=>{let y=0,p=0;const G=__mui.game,t=performance.now();const f=()=>{y=Math.max(y,Math.abs(G.mui.root.rotation.y-0.24));p=Math.max(p,G.sneeze.mesh.visible?1:0);
              if(G.react&&performance.now()-t<4000)requestAnimationFrame(f);else res([y,p,G.react===null,G.phase,G.mui.face])};f()})""")
            turn, petals = max(turn, m[0]), max(petals, m[1])
            check(f"{mode}: '{kinds[-1]}' ends with Mùi at rest", m[2:] == [True, "done", "happy"], m[2:])
        check(f"{mode}: three reactions in turn", kinds == ["bell", "wiggle", "sneeze", "bell"], kinds)
        check(f"{mode}: each one has its sound", {"bell", "bleat", "sneeze"} <= set(g.evaluate("heard")), g.evaluate("heard"))
        if mode == "reduce":
            check("reduced motion: no turning, no petals", turn < 0.05 and petals == 0, [round(turn, 3), petals])
        else:
            check("Mùi wiggles and sneezes petals", turn > 0.1 and petals == 1, [round(turn, 3), petals])
        g.mouse.click(*g.evaluate(tap))
        g.evaluate("document.querySelector('[data-a=again]').click()")
        g.wait_for_function("__mui.game.phase==='ready'", timeout=3000)
        check(f"{mode}: a new round interrupts a reaction", g.evaluate("__mui.game.react===null") and not g.logs, g.logs[:2] or "")
        g.context.close()
    g = page(b)
    g.click(".sound")
    finish(g)
    for _ in range(3):
        g.mouse.click(*g.evaluate(tap))
        g.wait_for_function("__mui.game.react===null", timeout=4000)
    check("muted: tapping Mùi stays silent", g.evaluate("__mui.audio.ctx===null && __mui.game.pokes===3"))
    g.context.close()


def probe(g, ms=0):
    """State of the spring scene after `ms` of its own time. Its clock stands still between two calls."""
    return g.evaluate("ms=>{__mui.spring.step(ms);return __mui.spring.probe()}", ms)


def bloom(g):
    """Catches falling blossoms with real taps until the branch is full."""
    for _ in range(60):
        p = probe(g, 350)
        if p["open"] == 5:
            return p
        if p["spots"]["blossoms"] and p["caught"] < 5:
            g.mouse.click(*p["spots"]["blossoms"][0])
    return probe(g)


# rings the bell, listens, then answers on every beat (or not at all)
RHYTHM = """(good)=>{const S=__mui.spring,r=S.rhythm;S.down(S.bell.x,S.bell.y);S.up(0,0);const heard=r.beats.length;let n=0;
  while(r.phase==='listen'&&n++<900)S.update(1/60);
  while(r.phase==='turn'&&n++<1800){if(good&&r.t>=r.beats[r.next])S.down(5,5);else S.update(1/60)}
  S.step(0);return {turn:r.phase,level:r.level,beats:heard,window:r.window,face:__mui.game.mui.face,act:__mui.game.playing&&__mui.game.playing.kind,tip:S.probe().tip}}"""

# 2D context of a copy of the spring canvas: reading the live one several times makes Chrome warn in the console
COPY = "const copy=el=>{const t=document.createElement('canvas');t.width=el.width;t.height=el.height;const c=t.getContext('2d',{willReadFrequently:true});c.drawImage(el,0,0);return c};"

# opaque pixels of the scene inside the wish, the buttons and the middle of Mùi
SPILL = "()=>{" + COPY + """const S=__mui.spring,p=S.probe().boxes,d=S.dpr,c=copy(S.el);const n=(x0,y0,x1,y1)=>{x0=Math.max(0,x0);y0=Math.max(0,y0);
  const a=c.getImageData(x0*d,y0*d,Math.max(1,(x1-x0)*d),Math.max(1,(y1-y0)*d)).data;let k=0;for(let i=3;i<a.length;i+=4)if(a[i])k++;return k};
  const g=p.goat,w=(g.x1-g.x0)/4,h=(g.y1-g.y0)/4;return [n(p.words.x0,p.words.y0,p.words.x1,p.words.y1),n(p.acts.x0,p.acts.y0,p.acts.x1,p.acts.y1),n(g.x0+w,g.y0+h,g.x1-w,g.y1-h),n(0,0,innerWidth,innerHeight)]}"""


ASK_PET = "Chạm vào Mùi nhé!"
MUI = "(()=>{const m=__mui.game.boxes().mui;return [(m.x0+m.x1)/2,(m.y0+m.y1)/2]})()"
TIP = "(()=>{const e=document.querySelector('.tip'),r=e.getBoundingClientRect();return e.hidden?null:[r.left,r.top,r.right,r.bottom]})()"
# opaque pixels in a small square around a point of the spring canvas
INK = "([x,y])=>{" + COPY + "const d=__mui.spring.dpr,a=copy(__mui.spring.el).getImageData((x-6)*d,(y-6)*d,12*d,12*d).data;let n=0;for(let i=3;i<a.length;i+=4)if(a[i]>200)n++;return n/(a.length/4)}"
# real time from the wish being complete (its half second entrance included) to the bubble
WAITED = """()=>new Promise(res=>{const G=__mui.game,q=s=>document.querySelector(s);let wish=0,early=false;const t0=performance.now();G.force('good');
  const f=()=>{const t=performance.now(),tip=!q('.tip').hidden;if(!wish&&!q('.result').hidden)wish=t;if(tip&&!wish)early=true;
  if((tip&&wish)||t-t0>15000)res([tip?Math.round(t-wish-500):99999,early]);else requestAnimationFrame(f)};f()})"""


@group
def discover(b):
    long = ("Chúc năm mới bình an, đi đâu cũng gặp người tốt và nhớ gọi cho nhau nhiều nhé! " * 2)[:120]
    for w, h in SIZES + TURNED:
        g = page(b, w, h, link("Minh", "Lan", "Nỗi buồn cũ", long))
        finish(g)
        seen, bad = [], []
        for ms in [1000, 12000] + [7000] * 6:
            p = probe(g, ms)
            t, o, a = g.evaluate(TIP), p["boxes"], p["hand"]
            seen.append(p["guide"])
            apart = t and all(t[2] <= k["x0"] + 1 or t[0] >= k["x1"] - 1 or t[3] <= k["y0"] + 1 or t[1] >= k["y1"] - 1 for k in (o["goat"], o["words"], o["acts"]))
            if not apart or t[0] < 0 or t[1] < 0 or t[2] > w or t[3] > h:
                bad.append([p["guide"], "bubble", t])
            # between two blossoms there is nothing to point at
            if a and not (0 <= a["x"] <= w and 0 <= a["y"] <= h and 0 <= a["body"][0] <= w and 0 <= a["body"][1] <= h):
                bad.append([p["guide"], "hand", a])
            spill = g.evaluate(SPILL)
            if spill[:3] != [0, 0, 0]:
                bad.append([p["guide"], "spill", spill])
        check(f"{w}x{h} every hint keeps clear of the wish, the buttons, Mùi and the edges", not bad, bad[:3] or "")
        check(f"{w}x{h} the tour shows each unknown thing once, then rests", seen[0] == "pet" and len(set(seen[1:7])) == 6 and set(seen[1:7]) == {"catch", "bell", "lantern", "sky", "wind", "bird"} and seen[7] == "pet" and p["calm"], seen)
        check(f"{w}x{h} three buttons, clean console", g.evaluate(BUTTONS) == 3 and not g.logs, g.logs[:3] or "")
        g.context.close()

    g = page(b)
    ms, early = g.evaluate(WAITED)
    check("the bubble is there within about a second of the whole wish, never before", ms <= 1200 and not early, ms)
    p = probe(g, 700)
    o, a = p["boxes"]["goat"], p["hand"]
    check("it asks for Mùi, with a hand beside it", p["tip"] == ASK_PET and a and 0 <= a["x"] - o["x1"] < 12 and o["y0"] < a["y"] < o["y1"], [p["tip"], a])
    check("the hand is really drawn", g.evaluate(INK, a["body"]) > 0.6, g.evaluate(INK, a["body"]))
    t = g.evaluate(TIP)
    check("a short wish leaves room for the bubble above Mùi's head", t[3] < o["y0"] and t[0] < (o["x0"] + o["x1"]) / 2 < t[2], [round(v) for v in t])
    g.wait_for_timeout(100)
    g.mouse.click(*a["body"])
    check("tapping the hand itself pets Mùi", g.evaluate("__mui.game.react?.kind") == "bell" and "pet" in probe(g)["found"])
    p = probe(g, 2600)
    check("then a blossom, counted from 0", p["guide"] == "catch" and "0/5" in p["tip"] and p["hand"], p["tip"])
    n = 0
    for _ in range(40):
        p = probe(g, 350)
        if p["hand"] and p["caught"] < 5:
            g.mouse.click(p["hand"]["x"], p["hand"]["y"])
            p = probe(g, 17)
            n += 1
            if p["caught"] != n or f"{n}/5" not in p["tip"]:
                break
        if n == 5:
            break
    check("each tap where the finger points counts one more, up to 5/5", n == 5 and p["caught"] == 5 and "5/5" in p["tip"], [n, p["tip"]])
    p = probe(g, 4500)
    check("then the bell, although the next bud is waiting", p["guide"] == "bell" and p["next"] and "chuông" in p["tip"], [p["guide"], p["tip"]])
    r = g.evaluate(RHYTHM, True)
    p = probe(g, 50)
    check("no hand during the rhythm or its answer", r["turn"] == "win" and p["guide"] is None and p["hand"] is None, p["guide"])
    p = probe(g, 9500)
    check("only then the next bud", p["guide"] == "next", p["guide"])
    g.mouse.click(*p["spots"]["lantern"])
    seen = [probe(g, ms)["guide"] for ms in (15500, 7000, 7000, 7000)]
    check("the tour skips what is known", set(seen[:3]) == {"sky", "wind", "bird"} and seen[3] == "next", seen)
    g.evaluate("__mui.spring.step(0,true)")
    ask(g)
    check("no hint in a word round", not g.is_visible(".tip") and g.evaluate("__mui.spring.guide===null") and not g.logs, g.logs[:2] or "")
    g.context.close()

    # free play: starting with the blossoms is fine, and the hint follows
    g = page(b)
    finish(g)
    for _ in range(20):
        p = probe(g, 300)
        if p["spots"]["blossoms"]:
            g.mouse.click(*p["spots"]["blossoms"][0])
            break
    p = probe(g, 100)
    check("nobody has to pet Mùi first", p["caught"] == 1 and p["guide"] == "catch" and "1/5" in p["tip"], p["tip"])
    g.context.close()

    # keyboard, muted
    g = page(b)
    g.click(".sound")
    g.evaluate("document.activeElement.blur()")
    finish(g)
    probe(g, 500)
    g.keyboard.press("Space")
    check("Space pets Mùi while the hand points at it", g.evaluate("__mui.game.react?.kind") == "bell")
    p = probe(g, 3500)
    check("and the next hint names the key", p["guide"] == "catch" and "Space" in p["tip"], p["tip"])
    g.keyboard.press("Space")
    check("Space catches the blossom shown", probe(g, 50)["caught"] == 1)
    g.wait_for_function("__mui.game.react===null", timeout=4000)
    g.keyboard.press("m")
    check("M pets Mùi again, all of it silent when muted", g.evaluate("__mui.game.react?.kind==='wiggle'&&__mui.audio.ctx===null") and not g.logs, g.logs[:2] or "")
    g.context.close()

    g = page(b, reduced_motion="reduce")
    finish(g)
    p = probe(g, 1000)
    x = p["hand"]
    still = g.evaluate("([x,y])=>{" + COPY + "const S=__mui.spring,d=S.dpr,s=()=>[...copy(S.el).getImageData((x-8)*d,(y-8)*d,16*d,16*d).data].join();S.step(0);const a=s();S.step(400);return a===s()}", x["body"])
    check("reduced motion: the hand is there and stands still", p["guide"] == "pet" and p["tip"] == ASK_PET and still and g.evaluate(INK, x["body"]) > 0.6)
    g.mouse.click(*g.evaluate(MUI))
    p = probe(g, 2500)
    check("reduced motion: the text does not speak of falling", p["guide"] == "catch" and "rơi" not in p["tip"] and "0/5" in p["tip"] and not g.logs, p["tip"])
    g.context.close()


@group
def spring(b):
    # layout: a 120 letter wish on every size, with everything in the air at once
    for w, h in SIZES + TURNED:
        g = page(b, w, h, link("Minh", "Lan", "Nỗi buồn cũ", ("Chúc năm mới bình an, đi đâu cũng gặp người tốt và nhớ gọi cho nhau nhiều nhé! " * 2)[:120]))
        check(f"{w}x{h} nothing of the scene before the wish", not g.evaluate("__mui.spring.on") and not g.is_visible(".tip"))
        finish(g)
        p = probe(g, 1500)
        s = p["spots"]
        pts = [s["bell"], s["lantern"], s["bird"], s["next"], *s["blossoms"]]
        clear = lambda q, k: not (k["x0"] < q[0] < k["x1"] and k["y0"] < q[1] < k["y1"])
        check(f"{w}x{h} targets are on screen, clear of the wish and the buttons", p["ready"] and len(s["blossoms"]) > 0 and all(0 <= q[0] <= w and 0 <= q[1] <= h and clear(q, p["boxes"]["words"]) and clear(q, p["boxes"]["acts"]) for q in pts), [[round(v) for v in q] for q in pts])
        t = g.evaluate("(()=>{const r=document.querySelector('.tip').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})()")
        o = p["boxes"]
        apart = lambda k: t[2] <= k["x0"] + 1 or t[0] >= k["x1"] - 1 or t[3] <= k["y0"] + 1 or t[1] >= k["y1"] - 1
        check(f"{w}x{h} one readable hint, touching nothing", g.is_visible(".tip") and all(apart(o[k]) for k in ("goat", "words", "acts")) and t[0] >= 0 and t[2] <= w, [p["tip"], [round(v) for v in t]])
        g.evaluate("()=>{const S=__mui.spring;S.wind(1);S.firework(S.right.x0+20,S.right.y0+30);S.release();S.step(900)}")
        spill = g.evaluate(SPILL)
        check(f"{w}x{h} petals, swallow and fireworks never cover the wish, the buttons or Mùi", spill[:3] == [0, 0, 0] and spill[3] > 500, spill)
        check(f"{w}x{h} still three buttons, clean console", g.evaluate(BUTTONS) == 3 and not g.logs, g.logs[:3] or "")
        g.context.close()

    g = page(b)
    finish(g)
    p = probe(g, 6500)
    check("left alone, Mùi invites twice by itself", p["invites"] == 2 and p["guide"] == "pet" and p["tip"] == ASK_PET and g.evaluate("__mui.game.playing?.kind") == "invite", [p["invites"], p["tip"]])
    g.wait_for_function("__mui.game.mui.bell.scale.x>1.15&&Math.abs(__mui.game.mui.head.rotation.z)>0.05", timeout=2000)
    check("the invitation is visible: head tilt and a swelling bell", True)
    first = p["tip"]
    check("the next invitation shows something else", probe(g, 10500)["tip"] != first)
    # branches
    p = bloom(g)
    check("five taps open five buds, mai first", p["open"] == 5 and p["round"] == 0 and p["colors"] == 1 and p["color"] == "#ffbe1a", [p["open"], p["color"]])
    check("full bloom is celebrated by Mùi, with petals", g.evaluate("[__mui.game.playing?.kind,__mui.game.confetti.t>=0&&__mui.game.confetti.t<3]") == ["cheer", True])
    p = probe(g, 8000)
    check("the next branch waits for the player", p["next"] and p["round"] == 0 and p["open"] == 5 and not p["spots"]["blossoms"], p["tip"])
    g.mouse.click(*p["spots"]["next"])
    p = probe(g, 100)
    check("the new bud starts another branch", p["round"] == 1 and p["open"] == 0 and not p["next"])
    p = bloom(g)
    check("the second branch is đào", p["open"] == 5 and p["color"] == "#ff7f9f" and p["colors"] == 1, p["color"])
    g.mouse.click(*probe(g, 2600)["spots"]["next"])
    p = bloom(g)
    check("the third has five colours", p["round"] == 2 and p["colors"] == 5, p["colors"])
    third = p["color"]
    g.mouse.click(*probe(g, 2600)["spots"]["next"])
    p = bloom(g)
    check("later branches are different again", p["round"] == 3 and p["colors"] == 5 and p["color"] != third, [third, p["color"]])
    # lantern, sky, wind, hidden swallow
    s = probe(g, 2600)["spots"]
    g.mouse.click(*s["lantern"])
    check("the lantern lights up", probe(g, 500)["lit"])
    g.mouse.click(*s["lantern"])
    check("and goes out again", not probe(g, 500)["lit"])
    g.mouse.click(*s["sky"])
    p = probe(g, 100)
    check("a tap on the sky is a firework, not wind", p["sparks"] == 1 and p["gusts"] == 0, [p["sparks"], p["gusts"]])
    probe(g, 2500)
    g.mouse.move(*s["sky"])
    g.mouse.down()
    g.mouse.move(s["sky"][0] - 120, s["sky"][1] + 6, steps=5)
    g.mouse.up()
    p = probe(g, 100)
    check("a swipe is wind, not a firework", p["gusts"] > 0 and p["sparks"] == 0, [p["sparks"], p["gusts"]])
    g.mouse.click(*s["bird"])
    a = probe(g, 100)["bird"]
    check("the swallow hidden under the branch flies out and settles", s["bird"] != probe(g, 3500)["spots"]["bird"] and [a, probe(g)["bird"]] == ["fly", "perch"], a)
    g.mouse.click(*g.evaluate("(()=>{const m=__mui.game.boxes().mui;return [(m.x0+m.x1)/2,(m.y0+m.y1)/2]})()"))
    check("Mùi itself can still be tapped", g.evaluate("__mui.game.react?.kind") == "bell")
    # what was done stays done after a word round and a preview
    g.evaluate("__mui.spring.step(0,true)")
    ask(g)
    check("gone at once in a word round", not g.evaluate("__mui.spring.on") and not g.is_visible(".tip") and not g.is_visible("#spring"))
    finish(g, "good")
    check("and does not return on a written word", not g.evaluate("__mui.spring.on"))
    g.click(".acts [data-a=compose]")
    g.wait_for_timeout(400)
    check("nor behind the composer", not g.evaluate("__mui.spring.on"))
    g.click("[data-a=close]")
    g.wait_for_function("__mui.game.phase==='ready'")
    finish(g)
    p = probe(g, 1000)
    check("the next wish finds the branch as it was left", p["ready"] and p["round"] == 3 and p["bird"] == "perch", [p["round"], p["bird"]])
    check("clean console", not g.logs, g.logs[:3] or "")
    g.context.close()

    # the bell, muted from the start
    g = page(b)
    g.click(".sound")
    finish(g)
    probe(g, 1200)
    runs = [g.evaluate(RHYTHM, True) for _ in range(4)]
    check("four right answers climb four levels and Mùi dances", [r["level"] for r in runs] == [1, 2, 3, 4] and all(r["turn"] == "win" and r["act"] == "dance" for r in runs), [r["level"] for r in runs])
    check("the patterns get longer and tighter", all(x["beats"] < y["beats"] for x, y in zip(runs, runs[1:])) and runs[-1]["window"] < runs[0]["window"], [[r["beats"], r["window"]] for r in runs])
    r = g.evaluate(RHYTHM, False)
    check("no answer: a funny miss, the level is kept", r["turn"] == "miss" and r["level"] == 4 and r["face"] == "dizzy" and "trễ" in r["tip"], r)
    r = g.evaluate(RHYTHM, True)
    check("try again at once", r["turn"] == "win" and r["level"] == 5, r)
    early = g.evaluate("""()=>{const S=__mui.spring,r=S.rhythm;S.down(S.bell.x,S.bell.y);let n=0;while(r.phase==='listen'&&n++<900){if(n===20)S.down(5,5);S.update(1/60)}
      const kept=r.phase;S.down(5,5);const free=r.phase;while(r.t<r.beats[0])S.update(1/60);S.down(5,5);S.down(5,5);return [kept,free,r.phase,r.early]}""")
    check("taps while listening are forgiven, a hasty one is not", early == ["turn", "turn", "miss", True], early)
    look = g.evaluate("()=>{" + COPY + """const S=__mui.spring,b=S.bell,d=S.dpr;S.down(b.x,b.y);for(let i=0;i<40;i++)S.update(1/60);const shot=()=>{S.step(0);return copy(S.el).getImageData((b.x-34)*d,S.right.y0*d,Math.min(68,innerWidth-b.x+34)*d,(b.y+20-S.right.y0)*d).data};
      const a=shot();for(let i=0;i<15;i++)S.update(1/60);const c=shot();let n=0;for(let i=3;i<a.length;i+=4)if(Math.abs(a[i-1]-c[i-1])+Math.abs(a[i]-c[i])>60)n++;return n}""")
    check("muted: the beat can be seen moving, nothing is played", look > 60 and g.evaluate("__mui.audio.ctx===null"), look)
    g.evaluate("__mui.spring.step(0,true)")
    ask(g)
    check("leaving in the middle of a pattern ends it", g.evaluate("__mui.spring.rhythm.phase") == "off" and not g.evaluate("__mui.audio.ducked") and not g.logs, g.logs[:2] or "")
    g.context.close()

    g = page(b, reduced_motion="reduce")
    finish(g)
    x = probe(g, 2500)["spots"]["blossoms"]
    y = probe(g, 1500)["spots"]["blossoms"]
    check("reduced motion: blossoms wait in the air instead of falling", len(x) > 1 and all(abs(p[0] - q[0]) < 1 and abs(p[1] - q[1]) < 1 for p, q in zip(x, y)), [len(x), len(y)])
    p = bloom(g)
    check("reduced motion: the branch blooms without a shower of petals", p["open"] == 5 and g.evaluate("__mui.game.confetti.t<0||__mui.game.confetti.t>1"))
    r = g.evaluate(RHYTHM, True)
    g.wait_for_timeout(500)
    check("reduced motion: the bell game works, Mùi stays in place", r["turn"] == "win" and g.evaluate("Math.abs(__mui.game.mui.root.rotation.y-0.24)<0.05&&__mui.game.mui.root.position.y===0"), r)
    s = probe(g)["spots"]
    g.mouse.click(*s["bird"])
    check("reduced motion: the swallow is simply there", probe(g, 50)["bird"] == "perch" and not g.logs, g.logs[:2] or "")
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
