import type { Outcome, Phase } from '../game';
import { TOPICS } from '../data/topics';
import { LIMITS, copyText, countChars, giftUrl, limitChars, shareNative, shareText, type Gift } from '../share/gift';
import { ICON } from './icons';

export interface ViewHooks {
  onAgain(): void;
  onCompose(): void;
  onDraft(g: Gift): void;
  /** Composer closed; `play` = try the draft exactly as the recipient will see it. */
  onCloseCompose(play: Gift | null): void;
  onPhoto(): void;
  onSound(): void;
  /** Fraction of the screen covered by the composer. */
  onSheet(k: number): void;
}

const POP: Record<Outcome, string> = { weak: 'Ơ… boong!', good: 'Bay rồi!', perfect: 'Tan tành!', over: 'Trượt chân!' };
const NAME_KEY = 'mui.from';

const HTML = `
<p class="lead off"></p>
<button class="sound" type="button"></button>
<p class="pop" hidden></p>
<p class="hint off"></p>
<section class="result" hidden aria-live="polite">
  <div class="words"><p class="to"></p><p class="wish"></p><p class="from"></p></div>
  <div class="acts">
    <p class="streak" hidden></p>
    <button class="btn main" data-a="compose" type="button">Nhờ Mùi chúc một người</button>
    <div class="pair"><button class="btn" data-a="again" type="button">Húc nữa</button><button class="btn" data-a="photo" type="button">Lưu ảnh cú húc</button></div>
  </div>
</section>
<form class="sheet" hidden novalidate>
  <header><h2>Nhờ Mùi chúc ai?</h2><button class="x" data-a="close" type="button" aria-label="Đóng">${ICON.close}</button></header>
  <div class="edit">
    <div class="two">
      <label>Gửi đến<input name="to" autocomplete="off" placeholder="Tên người nhận" enterkeyhint="next" /></label>
      <label>Từ<input name="from" autocomplete="name" placeholder="Tên bạn" enterkeyhint="next" /></label>
    </div>
    <div class="field"><label for="f-leave">Điều cần húc bay</label><output></output>
      <input id="f-leave" name="leave" autocomplete="off" enterkeyhint="next" />
      <div class="chips" role="group" aria-label="Gợi ý"></div></div>
    <div class="field"><label for="f-wish">Lời chúc hiện ra sau cú húc</label><output></output>
      <textarea id="f-wish" name="wish" rows="3"></textarea></div>
    <p class="err" role="alert" hidden></p>
    <div class="send"><button class="btn main" type="submit">Gửi lời chúc</button><button class="btn" data-a="copy" type="button">Sao chép link</button></div>
  </div>
  <div class="sent" hidden>
    <p class="done"></p>
    <input class="url" readonly aria-label="Link lời chúc" />
    <div class="send"><button class="btn main" data-a="copy" type="button">Sao chép link</button><button class="btn" data-a="try" type="button">Húc thử</button></div>
    <button class="link" data-a="edit" type="button">Sửa lời chúc này</button>
  </div>
</form>
<div class="viewer" hidden><img alt="Ảnh khoảnh khắc Mùi húc bay cuốn lịch" /><p>Chạm giữ vào ảnh để lưu</p><button class="btn main" data-a="unphoto" type="button">Đóng</button></div>
<p class="toast" role="status" hidden></p>`;

export class View {
  private root: HTMLElement;
  private form: HTMLFormElement;
  private toastT = 0;
  private wishTouched = false;
  private topic = 0;

  constructor(root: HTMLElement, private hooks: ViewHooks) {
    this.root = root;
    root.innerHTML = HTML;
    this.form = this.q<HTMLFormElement>('.sheet');
    const chips = this.q('.chips');
    TOPICS.forEach((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t.leave;
      b.dataset.topic = String(i);
      chips.append(b);
    });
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

  setPhase(p: Phase, nudge = false): void {
    const sheet = !this.form.hidden;
    this.q('.lead').classList.toggle('off', p !== 'ready' || sheet);
    const h = this.q('.hint');
    h.classList.toggle('off', (p !== 'ready' && p !== 'charge') || sheet);
    h.classList.remove('now');
    if (p === 'ready') {
      const s = document.createElement('small');
      s.textContent = 'Thả tay khi chân Mùi chạm vạch vàng';
      h.replaceChildren(nudge ? 'Giữ lâu hơn một chút nhé' : 'Nhấn giữ để Mùi lùi lấy đà', s);
    } else if (p === 'charge') h.textContent = 'Lùi… lùi…';
  }

  zone(inside: boolean): void {
    const h = this.q('.hint');
    h.classList.toggle('now', inside);
    h.textContent = inside ? 'Thả!' : 'Coi chừng mép mâm!';
  }

  pop(o: Outcome): void {
    const p = this.q('.pop');
    p.hidden = true;
    void p.offsetWidth;
    p.textContent = POP[o];
    p.hidden = false;
  }

  showWish(g: Gift, greet: string, streak: number, personal: boolean): void {
    this.q('.pop').hidden = true;
    this.q('.result .to').textContent = g.to ? `${g.to} ơi,` : 'Bạn ơi,';
    const w = this.q('.result .wish');
    w.textContent = g.wish;
    w.dataset.len = countChars(g.wish) > 92 ? 'l' : countChars(g.wish) > 58 ? 'm' : 's';
    this.q('.result .from').textContent = `${greet}\n${g.from || (personal ? 'Một người thương bạn' : 'Mùi')}`;
    const s = this.q('.streak');
    s.hidden = streak < 2;
    s.textContent = `${streak} cú hoàn hảo liên tiếp`;
    this.q('.result').hidden = false;
    this.root.classList.add('day');
  }

  hideWish(): void {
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
  showPhoto(url: string): void {
    const d = this.q('.viewer');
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

  openCompose(): void {
    if (!this.f('leave').value) {
      try {
        this.f('from').value = localStorage.getItem(NAME_KEY) ?? '';
      } catch {
        /* private mode */
      }
      this.pickTopic(0);
    }
    this.form.hidden = false;
    this.root.classList.add('write');
    this.panel('edit');
    this.setPhase('drop');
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
    return { from: v('from'), to: v('to'), leave: v('leave'), wish: v('wish') };
  }

  private pickTopic(i: number): void {
    this.topic = i;
    this.f('leave').value = TOPICS[i].leave;
    if (!this.wishTouched) this.f('wish').value = TOPICS[i].wish;
    this.refresh();
  }

  private refresh(): void {
    for (const n of ['leave', 'wish'] as const) {
      const out = this.f(n).closest('.field')?.querySelector('output');
      if (out) out.textContent = `${countChars(this.f(n).value)}/${LIMITS[n]}`;
    }
    const leave = this.f('leave').value;
    this.form.querySelectorAll<HTMLElement>('[data-topic]').forEach((b) => b.setAttribute('aria-pressed', String(TOPICS[Number(b.dataset.topic)].leave === leave)));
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
    if (n === 'wish') this.wishTouched = el.value.trim() !== '' && el.value !== TOPICS[this.topic].wish;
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
    if (b.dataset.topic) {
      this.pickTopic(Number(b.dataset.topic));
      this.hooks.onDraft(this.draft());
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
