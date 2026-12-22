import type { Outcome, Phase } from '../game';
import { CIRCLES, TOPICS, topicsFor, type Circle } from '../data/topics';
import { STYLES, type Word, type WrittenWord } from '../data/words';
import { Sheet, writeSlowly } from '../share/brush';
import { LIMITS, copyText, countChars, giftUrl, limitChars, shareNative, shareText, type Gift } from '../share/gift';
import { ICON } from './icons';

export interface ViewHooks {
  onAgain(): void;
  onCompose(): void;
  onDraft(g: Gift): void;
  /** Composer closed; `play` = try the draft exactly as the recipient will see it. */
  onCloseCompose(play: Gift | null): void;
  /** One of the three offered words was tapped. */
  onPick(i: number): void;
  onPhoto(): void;
  onSaveViewed(): void;
  onSound(): void;
  /** Fraction of the screen covered by the composer. */
  onSheet(k: number): void;
}

const POP: Record<Outcome, string> = { weak: 'Ơ… boong!', good: 'Bay rồi!', perfect: 'Tan tành!', over: 'Trượt chân!' };
const NAME_KEY = 'mui.from';

const HTML = `
<p class="lead off"></p>
<div class="ask off"><p>Bạn xin chữ gì?</p><div role="group" aria-label="Chọn chữ"></div></div>
<button class="sound" type="button"></button>
<p class="pop" hidden></p>
<p class="hint off"></p>
<section class="result" hidden aria-live="polite">
  <div class="words"><p class="to"></p><p class="wish"></p>
    <div class="sig"><canvas class="gift" width="216" height="225" role="img" hidden></canvas><p class="from"></p></div></div>
  <div class="got" hidden><canvas class="paper" width="720" height="750" role="img"></canvas><p class="say"><b></b><span></span></p></div>
  <div class="acts">
    <p class="streak" hidden></p><p class="dare" hidden></p>
    <button class="btn main" data-a="compose" type="button">Nhờ Mùi chúc một người</button>
    <div class="pair"><button class="btn" data-a="again" type="button">Húc xin chữ</button><button class="btn" data-a="photo" type="button">Lưu ảnh cú húc</button></div>
  </div>
</section>
<form class="sheet" hidden novalidate>
  <header><h2>Nhờ Mùi chúc ai?</h2><button class="x" data-a="close" type="button" aria-label="Đóng">${ICON.close}</button></header>
  <div class="edit">
    <div class="chips who" role="group" aria-label="Người nhận"></div>
    <div class="with" hidden><canvas width="96" height="100"></canvas><span></span><button data-a="unword" type="button" aria-label="Bỏ chữ kèm theo">${ICON.close}</button></div>
    <div class="two">
      <label>Gửi đến<input name="to" autocomplete="off" placeholder="Tên người nhận" enterkeyhint="next" /></label>
      <label>Từ<input name="from" autocomplete="name" placeholder="Tên bạn" enterkeyhint="next" /></label>
    </div>
    <div class="field"><label for="f-leave">Điều cần húc bay</label><output></output>
      <input id="f-leave" name="leave" autocomplete="off" enterkeyhint="next" />
      <div class="chips hints" role="group" aria-label="Gợi ý"></div></div>
    <div class="field"><label for="f-wish">Lời chúc hiện ra sau cú húc</label><output></output>
      <textarea id="f-wish" name="wish" rows="2"></textarea></div>
    <label class="bet" hidden><input name="dare" type="checkbox" /><span></span></label>
    <p class="err" role="alert" hidden></p>
    <div class="send"><button class="btn main" type="submit">Gửi lời chúc</button><button class="btn" data-a="copy" type="button">Sao chép link</button></div>
  </div>
  <div class="sent" hidden>
    <p class="done"></p>
    <input class="url" readonly aria-label="Link lời chúc" />
    <button class="btn main" data-a="next" type="button">Chúc người tiếp theo</button>
    <div class="send"><button class="btn" data-a="copy" type="button">Sao chép link</button><button class="btn" data-a="try" type="button">Húc thử</button></div>
    <button class="link" data-a="edit" type="button">Sửa lời chúc này</button>
  </div>
</form>
<div class="viewer" hidden><img alt="Ảnh khoảnh khắc Mùi húc bay cuốn lịch" /><p>Chạm giữ vào ảnh để lưu</p><div class="send"><button class="btn main" data-a="save-viewed" type="button">Lưu ảnh</button><button class="btn" data-a="unphoto" type="button">Đóng</button></div></div>
<p class="toast" role="status" hidden></p>`;

export class View {
  private root: HTMLElement;
  private form: HTMLFormElement;
  private toastT = 0;
  private wishTouched = false;
  private topic = TOPICS[0];
  private circle: Circle = 'all';
  private attached: WrittenWord | null = null;
  private best = 0;
  private asking = false;
  /** No 3D scene: instructions talk about the page, not about Mùi's hooves. */
  flat = false;
  private stopBrush: (() => void) | null = null;

  constructor(root: HTMLElement, private hooks: ViewHooks) {
    this.root = root;
    root.innerHTML = HTML;
    this.form = this.q<HTMLFormElement>('.sheet');
    this.chips('.who', CIRCLES.map((c) => c.label), 'circle');
    root.addEventListener('click', (e) => this.click(e));
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.send();
    });
    this.form.addEventListener('input', (e) => this.input(e.target as HTMLInputElement));
    this.form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing) this.closeCompose(null);
    });
    // while an IME is composing, trimming would eat half-typed diacritics
    this.form.addEventListener('compositionend', (e) => this.input(e.target as HTMLInputElement));
    const vv = window.visualViewport;
    const fit = () => this.fitSheet();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
  }

  /** Fills a row with buttons carrying `data-<key>` = index. */
  private chips(sel: string, labels: readonly string[], key: string): void {
    this.q(sel).replaceChildren(
      ...labels.map((l, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = l;
        b.dataset[key] = String(i);
        return b;
      }),
    );
  }

  private q<T extends HTMLElement = HTMLElement>(s: string): T {
    return this.root.querySelector(s) as T;
  }

  private f(name: keyof Gift): HTMLInputElement {
    return this.form.elements.namedItem(name) as HTMLInputElement;
  }

  /* ── play ── */

  /** `parts` alternate plain / emphasised text; everything goes in as text nodes. */
  setLead(parts: string[]): void {
    this.q('.lead').replaceChildren(
      ...parts.map((p, i) => {
        if (i % 2 === 0) return document.createTextNode(p);
        const b = document.createElement('b');
        b.textContent = p;
        return b;
      }),
    );
  }

  /** Word rounds: three words to choose from instead of the first line. `null` = back to a calendar round. */
  setAsk(words: readonly Word[] | null, picked = 0): void {
    this.asking = words !== null;
    this.root.classList.toggle('jade', this.asking);
    if (!words) return;
    this.q('.ask p').textContent = words.length > 1 ? 'Bạn xin chữ gì?' : 'Còn đúng một chữ, xin luôn nhé!';
    if (this.q('.ask div').textContent !== words.map((w) => w.word).join('')) this.chips('.ask div', words.map((w) => w.word), 'word');
    this.root.querySelectorAll<HTMLElement>('[data-word]').forEach((b, i) => b.setAttribute('aria-pressed', String(i === picked)));
  }

  setPhase(p: Phase, nudge = false): void {
    const sheet = !this.form.hidden;
    this.q('.lead').classList.toggle('off', p !== 'ready' || sheet || this.asking);
    this.q('.ask').classList.toggle('off', p !== 'ready' || sheet || !this.asking);
    const h = this.q('.hint');
    h.classList.toggle('off', (p !== 'ready' && p !== 'charge') || sheet);
    h.classList.remove('now');
    if (p === 'ready') {
      const s = document.createElement('small');
      if (this.flat) s.textContent = this.asking ? 'Thả lúc viền sáng để có nét đẹp nhất' : 'Lời chúc nằm ngay phía sau';
      else s.textContent = this.asking ? 'Cú húc thế nào, nét chữ thế ấy' : 'Thả tay khi chân Mùi chạm vạch vàng';
      const main = this.flat ? (this.asking ? 'Nhấn giữ tờ giấy đỏ' : 'Chạm để bóc tờ lịch') : 'Nhấn giữ để Mùi lùi lấy đà';
      h.replaceChildren(nudge ? 'Giữ lâu hơn một chút nhé' : main, s);
    } else if (p === 'charge') h.textContent = this.flat ? 'Giữ… giữ…' : 'Lùi… lùi…';
  }

  zone(inside: boolean): void {
    const h = this.q('.hint');
    h.classList.toggle('now', inside);
    h.textContent = inside ? 'Thả!' : this.flat ? 'Quá tay rồi!' : 'Coi chừng mép mâm!';
  }

  pop(o: Outcome): void {
    const p = this.q('.pop');
    p.hidden = true;
    void p.offsetWidth;
    p.textContent = this.flat ? 'Roẹt!' : POP[o];
    p.hidden = false;
  }

  private labels(main: string, again: string, photo: string): void {
    this.q('.acts [data-a=compose]').textContent = main;
    this.q('[data-a=again]').textContent = again;
    this.q('[data-a=photo]').textContent = photo;
  }

  private showResult(streak: number, word: boolean): void {
    this.q('.pop').hidden = true;
    this.q('.words').hidden = word;
    this.q('.got').hidden = !word;
    const s = this.q('.streak');
    s.hidden = streak < 2;
    s.textContent = `${streak} cú hoàn hảo liên tiếp`;
    this.q('.result').hidden = false;
    this.root.classList.add('day');
  }

  /** The paper unrolls and the word is written while the player watches. */
  showWord(w: WrittenWord, streak: number, still: boolean): void {
    const c = this.q<HTMLCanvasElement>('.paper');
    const st = STYLES[w.style];
    c.setAttribute('aria-label', `Chữ ${w.word.word}, ${st.name}`);
    const sheet = new Sheet(c, w);
    this.stopBrush?.();
    this.stopBrush = null;
    if (still) sheet.draw(1);
    else this.stopBrush = writeSlowly(sheet, 1.25);
    this.q('.say b').textContent = `${this.flat ? st.flat : st.why} nên được ${st.name}.`;
    this.q('.say span').textContent = w.word.meaning;
    this.q('.dare').hidden = true;
    this.labels('Tặng chữ này', 'Xin chữ khác', 'Lưu chữ');
    this.showResult(streak, true);
  }

  showWish(g: Gift, greet: string, streak: number, personal: boolean): void {
    this.q('.result .to').textContent = g.to ? `${g.to} ơi,` : 'Bạn ơi,';
    const w = this.q('.result .wish');
    w.textContent = g.wish;
    w.dataset.len = countChars(g.wish) > 92 ? 'l' : countChars(g.wish) > 58 ? 'm' : 's';
    this.q('.result .from').textContent = `${greet}\n${g.from || (personal ? 'Một người thương bạn' : 'Mùi')}`;
    this.q('.gift').hidden = !g.word;
    if (g.word) {
      new Sheet(this.q<HTMLCanvasElement>('.gift'), g.word).draw(1);
      this.q('.gift').setAttribute('aria-label', `Chữ ${g.word.word.word}, ${STYLES[g.word.style].name}`);
    }
    const d = this.q('.dare');
    d.hidden = !g.dare;
    if (g.dare) d.textContent = `${g.from || 'Bạn mình'} đố bạn: ${g.dare} cú hoàn hảo liên tiếp!`;
    this.labels('Nhờ Mùi chúc một người', 'Húc xin chữ', g.word ? `Xem chữ ${g.word.word.word}` : 'Lưu ảnh cú húc');
    this.showResult(streak, false);
  }

  /** Longest run of perfect hits, offered as a challenge in the composer. */
  setBest(n: number): void {
    this.best = n;
  }

  hideWish(): void {
    this.stopBrush?.();
    this.stopBrush = null;
    this.q('.result').hidden = true;
    this.root.classList.remove('day');
  }

  setSound(on: boolean): void {
    const b = this.q('.sound');
    b.innerHTML = on ? ICON.soundOn : ICON.soundOff;
    b.setAttribute('aria-label', on ? 'Tắt âm thanh' : 'Bật âm thanh');
    b.setAttribute('aria-pressed', String(on));
  }

  setPhotoReady(on: boolean): void {
    this.q<HTMLButtonElement>('[data-a=photo]').disabled = !on;
  }

  toast(msg: string): void {
    const t = this.q('.toast');
    t.textContent = msg;
    t.hidden = false;
    window.clearTimeout(this.toastT);
    this.toastT = window.setTimeout(() => (t.hidden = true), 2800);
  }

  /** Full-screen picture for browsers that cannot download: long press saves it. */
  showPhoto(url: string, canSave: boolean): void {
    const d = this.q('.viewer');
    this.q('[data-a=save-viewed]').hidden = !canSave;
    this.q<HTMLImageElement>('.viewer img').src = url;
    d.hidden = false;
  }

  private hidePhoto(): void {
    const img = this.q<HTMLImageElement>('.viewer img');
    URL.revokeObjectURL(img.src);
    img.removeAttribute('src');
    this.q('.viewer').hidden = true;
  }

  /* ── composer ── */

  get composing(): boolean {
    return !this.form.hidden;
  }

  /** `word`: attach what Mùi has just written. */
  openCompose(word: WrittenWord | null): void {
    if (word) this.attached = word;
    if (!this.f('leave').value) {
      try {
        this.f('from').value = localStorage.getItem(NAME_KEY) ?? '';
      } catch {
        /* private mode */
      }
      this.pickCircle('all');
    }
    this.form.hidden = false;
    this.root.classList.add('write');
    this.panel('edit');
    this.setPhase('drop');
    this.refresh();
    this.fitSheet();
    this.hooks.onDraft(this.draft());
  }

  /** Sends the current draft to the calendar again (its header follows the date). */
  redraft(): void {
    this.hooks.onDraft(this.draft());
  }

  private closeCompose(play: Gift | null): void {
    (document.activeElement as HTMLElement | null)?.blur();
    this.form.hidden = true;
    this.root.classList.remove('write');
    this.hooks.onSheet(0);
    this.hooks.onCloseCompose(play);
  }

  private panel(p: 'edit' | 'sent'): void {
    this.q('.edit').hidden = p !== 'edit';
    this.q('.sent').hidden = p !== 'sent';
    this.fitSheet();
  }

  /** Keeps the sheet above the on-screen keyboard and tells the camera how much room is left. */
  private fitSheet(): void {
    if (this.form.hidden) return;
    const vv = window.visualViewport;
    const h = vv?.height ?? window.innerHeight;
    const below = Math.max(0, window.innerHeight - h - (vv?.offsetTop ?? 0));
    this.form.style.setProperty('--kb', `${below}px`);
    this.form.style.setProperty('--vh', `${h}px`);
    const wide = window.innerWidth >= 900 || (window.innerWidth > window.innerHeight * 1.2 && window.innerHeight <= 500);
    this.hooks.onSheet(wide ? 0.01 : Math.min(0.8, (this.form.offsetHeight + below) / window.innerHeight));
  }

  private draft(): Gift {
    const v = (n: keyof Gift) => this.f(n).value.replace(/\s+/g, ' ').trim();
    const dare = !this.q('.bet').hidden && this.form.querySelector<HTMLInputElement>('[name=dare]')?.checked;
    return { from: v('from'), to: v('to'), leave: v('leave'), wish: v('wish'), word: this.attached, ...(dare ? { dare: Math.min(this.best, 99) } : {}) };
  }

  private pickTopic(t: (typeof TOPICS)[number]): void {
    this.topic = t;
    this.f('leave').value = t.leave;
    if (!this.wishTouched) this.f('wish').value = t.wish;
    this.refresh();
  }

  /** Changes the suggestions; words the sender typed themselves are never replaced. */
  private pickCircle(c: Circle): void {
    this.circle = c;
    const list = topicsFor(c);
    this.chips('.hints', list.map((t) => t.leave), 'topic');
    this.q('.hints').scrollLeft = 0;
    const own = this.f('leave').value.trim();
    if (!own || TOPICS.some((t) => t.leave === own)) this.pickTopic(list[0]);
    else this.refresh();
  }

  /** Same sender, new person: a clean name and the next suggestion. */
  private nextPerson(): void {
    this.f('to').value = '';
    this.wishTouched = false;
    this.attached = null;
    const bet = this.form.querySelector<HTMLInputElement>('[name=dare]');
    if (bet) bet.checked = false;
    const list = topicsFor(this.circle);
    this.pickTopic(list[(list.indexOf(this.topic) + 1) % list.length]);
    this.panel('edit');
    this.form.scrollTop = 0;
    this.redraft();
  }

  private refresh(): void {
    for (const n of ['leave', 'wish'] as const) {
      const out = this.f(n).closest('.field')?.querySelector('output');
      if (out) out.textContent = `${countChars(this.f(n).value)}/${LIMITS[n]}`;
    }
    const leave = this.f('leave').value;
    this.form.querySelectorAll<HTMLElement>('[data-topic]').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === leave)));
    this.form.querySelectorAll<HTMLElement>('[data-circle]').forEach((b) => b.setAttribute('aria-pressed', String(CIRCLES[Number(b.dataset.circle)].id === this.circle)));
    const w = this.attached;
    this.q('.with').hidden = !w;
    if (w) {
      new Sheet(this.q<HTMLCanvasElement>('.with canvas'), w).draw(1);
      this.q('.with span').textContent = `Kèm chữ ${w.word.word}, ${STYLES[w.style].name}`;
    }
    // the challenge is opt-in and never offered for elders, parents or teachers
    this.q('.bet').hidden = this.best < 2 || !CIRCLES.find((c) => c.id === this.circle)?.play;
    this.q('.bet span').textContent = `Đố người ấy vượt ${this.best} cú hoàn hảo liên tiếp của tôi`;
    this.q('.err').hidden = true;
  }

  private input(el: HTMLInputElement): void {
    const n = el.name as keyof Gift;
    if (!(n in { from: 1, to: 1, leave: 1, wish: 1 })) return;
    const max = n === 'leave' ? LIMITS.leave : n === 'wish' ? LIMITS.wish : LIMITS.name;
    if (countChars(el.value) > max) {
      const at = el.selectionStart ?? el.value.length;
      el.value = limitChars(el.value, max);
      el.setSelectionRange(Math.min(at, el.value.length), Math.min(at, el.value.length));
    }
    if (n === 'wish') this.wishTouched = el.value.trim() !== '' && el.value !== this.topic.wish;
    if (n === 'from') {
      try {
        localStorage.setItem(NAME_KEY, el.value);
      } catch {
        /* private mode */
      }
    }
    this.refresh();
    this.hooks.onDraft(this.draft());
  }

  private valid(): Gift | null {
    const g = this.draft();
    const miss = !g.leave ? 'leave' : !g.wish ? 'wish' : null;
    if (!miss) return g;
    const e = this.q('.err');
    e.textContent = miss === 'leave' ? 'Viết điều bạn muốn Mùi húc bay giúp nhé.' : 'Viết một lời chúc để hiện ra sau cú húc nhé.';
    e.hidden = false;
    this.f(miss).focus();
    return null;
  }

  private async send(): Promise<void> {
    const g = this.valid();
    if (!g) return;
    const url = giftUrl(g);
    const r = await shareNative({ title: 'Mùi Húc Bay', text: shareText(g), url });
    if (r === 'cancelled') return this.toast('Chưa gửi. Lời chúc vẫn còn đây nhé.');
    if (r === 'shared') return this.sent(g, 'Đã gửi. Giờ chỉ chờ người ấy húc thôi!');
    await this.copy();
  }

  private async copy(): Promise<void> {
    const g = this.valid();
    if (!g) return;
    const ok = await copyText(`${shareText(g)}\n${giftUrl(g)}`);
    this.sent(g, ok ? 'Đã sao chép. Dán vào Zalo hay Messenger để gửi nhé!' : 'Máy chưa cho sao chép. Chạm giữ link bên dưới để chép nhé.');
  }

  private sent(g: Gift, msg: string): void {
    this.q('.done').textContent = msg;
    const u = this.q<HTMLInputElement>('.url');
    u.value = giftUrl(g);
    this.panel('sent');
    if (msg.startsWith('Máy')) {
      u.focus();
      u.select();
    }
  }

  private click(e: Event): void {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.word) return this.hooks.onPick(Number(b.dataset.word));
    if (b.dataset.topic || b.dataset.circle) {
      if (b.dataset.circle) this.pickCircle(CIRCLES[Number(b.dataset.circle)].id);
      else this.pickTopic(topicsFor(this.circle)[Number(b.dataset.topic)]);
      this.fitSheet();
      this.redraft();
      return;
    }
    if (b.classList.contains('sound')) return this.hooks.onSound();
    switch (b.dataset.a) {
      case 'again':
        return this.hooks.onAgain();
      case 'compose':
        return this.hooks.onCompose();
      case 'photo':
        return this.hooks.onPhoto();
      case 'save-viewed':
        return this.hooks.onSaveViewed();
      case 'next':
        return this.nextPerson();
      case 'unword':
        this.attached = null;
        this.refresh();
        return this.fitSheet();
      case 'unphoto':
        return this.hidePhoto();
      case 'close':
        return this.closeCompose(null);
      case 'copy':
        return void this.copy();
      case 'edit':
        return this.panel('edit');
      case 'try': {
        const g = this.valid();
        if (g) this.closeCompose(g);
      }
    }
  }
}
