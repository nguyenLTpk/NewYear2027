import './style.css';
import { AudioEngine } from './core/audio';
import { fontsReady } from './core/font';
import { seasonAt } from './core/season';
import { TOPICS, topicsFor } from './data/topics';
import { WORDS, offerWords, type Word, type WrittenWord } from './data/words';
import { FlatPlay, type Play } from './flat';
import { Game, type GameHooks } from './game';
import { download, drawCard, drawWord, toPng } from './share/card';
import { readGift, shareNative, type Gift } from './share/gift';
import { View } from './ui/view';

const SOUND_KEY = 'mui.sound';
const SEEN_KEY = 'mui.words';
const BEST_KEY = 'mui.best';
const VISIT_KEY = 'mui.visits';
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const audio = new AudioEngine();

/** Small numbers and lists that survive a visit; every read has a default, private mode included. */
function recall(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
function remember(key: string, v: string | number): void {
  try {
    localStorage.setItem(key, String(v));
  } catch {
    /* private mode */
  }
}

/* ── what is on the calendar right now ── */

const received = readGift(window.location.search);
let personal = received !== null;
// someone who comes back without a link finds another page on the calendar
const visits = Number(recall(VISIT_KEY)) || 0;
remember(VISIT_KEY, visits + 1);
const own = topicsFor('all');
const today = own[visits % own.length] ?? TOPICS[0];
let current: Gift = received ?? { from: '', to: '', leave: today.leave, wish: today.wish };

/** `old`: break the calendar, get the wish. `word`: break the red paper, get a word written by the hit. */
let round: 'old' | 'word' = 'old';
let offers: Word[] = [];
let picked = 0;
let written: WrittenWord | null = null;
let seen = recall(SEEN_KEY).split(',').filter((id) => WORDS.some((w) => w.id === id));

let streak = 0;
let best = Math.min(99, Math.max(0, Math.floor(Number(recall(BEST_KEY)) || 0)));
/** The sender's challenge, until it is beaten. */
let target = received?.dare ?? 0;
let nudges = 0;
let photo: HTMLCanvasElement | null = null;
let card: Promise<Blob | null> | null = null;

/** Dev / QA: `?now=2027-01-10T12:00:00%2B07:00` previews another date. */
const preview = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('now') : null;
const shift = preview ? Date.parse(preview) - Date.now() : 0;
const clock = (): number => Date.now() + shift;

let soundOn = true;
try {
  soundOn = localStorage.getItem(SOUND_KEY) !== '0';
} catch {
  /* private mode */
}

const later = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

const hooks: GameHooks = {
  onPhase: (p) => view.setPhase(p),
  onZone: (inside) => view.zone(inside),
  onBreak(o) {
    streak = o === 'perfect' ? streak + 1 : 0;
    if (streak > best) {
      best = streak;
      remember(BEST_KEY, best);
      view.setBest(best);
    }
    if (round === 'word') {
      const word = offers[picked];
      written = { word, style: o };
      seen = [...seen.filter((id) => id !== word.id), word.id];
      remember(SEEN_KEY, seen.join(','));
    }
    view.pop(o);
  },
  onDawn() {
    audio.setMood('newyear');
    if (view.composing) return;
    if (target && streak > target) {
      view.toast(`Bạn đã vượt chuỗi ${target} cú hoàn hảo của ${received?.from || 'bạn mình'}!`);
      target = 0;
    }
    if (round === 'word' && written) {
      const w = written;
      view.showWord(w, streak, play.reduced);
      if (!play.reduced) audio.brush(1.2);
      card = later(1500).then(() => toPng(drawWord(w)));
      view.setPhotoReady(true);
      return;
    }
    view.showWish(current, seasonAt(clock()).greet, streak, personal);
    if (photo) {
      const shot = photo;
      const g = current;
      card = later(900).then(() => toPng(drawCard(shot, g)));
      view.setPhotoReady(true);
    }
    if (current.word) view.setPhotoReady(true);
  },
  onPhoto(c) {
    photo = c;
  },
};

const view = new View(document.getElementById('ui') as HTMLElement, {
  onAgain() {
    round = 'word';
    offers = offerWords(seen);
    picked = 0;
    nextRound();
  },
  onPick(i) {
    if (play.phase !== 'ready' && play.phase !== 'drop') return;
    picked = i;
    paint();
  },
  onCompose() {
    const w = round === 'word' ? written : null;
    round = 'old';
    nextRound();
    view.openCompose(w);
  },
  onDraft: (g) => play.setText(g.leave, seasonAt(clock()).header, 'old'),
  onCloseCompose(g) {
    if (g) {
      current = g;
      personal = true;
    }
    paint();
    view.setPhase(play.phase);
  },
  onPhoto: () => void (round === 'old' && current.word ? openWord() : savePhoto()),
  onSaveViewed() {
    if (viewed) void saveFile(viewed);
  },
  onSound() {
    soundOn = !soundOn;
    try {
      localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0');
    } catch {
      /* private mode */
    }
    applySound();
    if (soundOn) wake();
  },
  onSheet: (k) => (play.sheet = k),
});

function createPlay(): Play {
  try {
    return new Game(canvas, audio, hooks);
  } catch {
    canvas.remove();
    view.flat = true;
    return new FlatPlay(hooks);
  }
}
/** Words first: the sender's line is readable while the 3D scene is still being built. */
setLead();
view.setPhase('ready');
applySound();
view.setBest(best);
view.setPhotoReady(false);
await new Promise<void>((r) => requestAnimationFrame(() => window.setTimeout(r, 0)));

const play = createPlay();
play.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function nextRound(): void {
  view.hideWish();
  view.setPhotoReady(false);
  photo = null;
  card = null;
  written = null;
  audio.setMood('night');
  play.setStreak(streak);
  play.again();
  paint();
  view.setPhase(play.phase);
}

/** Calendar text + first line for whatever is current. */
function paint(): void {
  if (round === 'word') {
    play.setText(offers[picked].word, 'XIN CHỮ', 'word');
    view.setAsk(offers, picked);
    return;
  }
  play.setText(current.leave, seasonAt(clock()).header, 'old');
  view.setAsk(null);
  setLead();
}

/** A page left open over midnight on 31 December or Giao Thừa changes its words by itself. */
let shown = seasonAt(clock()).id;
function followCalendar(): void {
  const now = seasonAt(clock()).id;
  if (now === shown) return;
  if (view.composing) view.redraft();
  else if (play.phase !== 'ready') return; // the next round repaints, or the next tick does
  else paint();
  shown = now;
}

function setLead(): void {
  if (personal) view.setLead(['', current.from || 'Một người thương bạn', ' nhờ Mùi giúp ', current.to || 'bạn', ' bỏ lại một điều của năm cũ.']);
  else view.setLead([seasonAt(clock()).lead]);
}

function applySound(): void {
  audio.setMusic(soundOn);
  audio.setSfx(soundOn);
  view.setSound(soundOn);
}

/** Browsers only allow sound after a gesture, so nothing is created before the first one. */
function wake(): void {
  if (!soundOn) return;
  audio.unlock();
  audio.startPad();
}

/* ── keepsake photo ── */

const IN_APP = /FBAN|FBAV|Instagram|Zalo|Messenger|Line\//i.test(navigator.userAgent);

async function savePhoto(): Promise<void> {
  const blob = await card;
  if (!blob) return view.toast('Chưa lấy được ảnh. Húc thêm cú nữa nhé!');
  await saveFile({ blob, name: written ? `chu-${written.word.id}-dinh-mui-2027.png` : 'mui-huc-bay-2027.png' });
}

interface Picture {
  blob: Blob;
  name: string;
}
let viewed: Picture | null = null;

async function saveFile(p: Picture): Promise<void> {
  const r = await shareNative({ files: [new File([p.blob], p.name, { type: 'image/png' })] });
  if (r !== 'unsupported') return;
  // in-app browsers block downloads: show the picture so it can be saved with a long press
  if (IN_APP) return view.showPhoto(URL.createObjectURL(p.blob), false);
  download(p.blob, p.name);
  view.toast('Đã lưu ảnh.');
}

/** The word that came with a wish, full size. */
async function openWord(): Promise<void> {
  const w = current.word;
  const blob = w && (await toPng(drawWord(w)));
  if (!w || !blob) return;
  viewed = { blob, name: `chu-${w.word.id}-dinh-mui-2027.png` };
  view.showPhoto(URL.createObjectURL(blob), !IN_APP);
}

/* ── input: one finger, the mouse or the space bar ── */

let finger = -1;
let downAt = 0;

function down(): void {
  wake();
  if (view.composing) return void (document.activeElement as HTMLElement | null)?.blur();
  if (play.phase === 'run' || play.phase === 'after') return play.skip();
  downAt = performance.now();
  play.press();
}

function up(): void {
  if (play.phase !== 'charge') return;
  // most first touches are quick taps: explain once instead of wasting the hit
  if (performance.now() - downAt < 170 && nudges < 1) {
    nudges++;
    play.cancel();
    view.setPhase('ready', true);
    return;
  }
  play.release();
}

function drop(): void {
  finger = -1;
  play.cancel();
}

view.setPhase(play.phase);
const surface = canvas.isConnected ? canvas : (document.querySelector('.flat') as HTMLElement);
surface.addEventListener('pointerdown', (e) => {
  if (finger !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  finger = e.pointerId;
  try {
    surface.setPointerCapture(e.pointerId);
  } catch {
    /* synthetic events */
  }
  down();
});
surface.addEventListener('pointerup', (e) => {
  if (e.pointerId !== finger) return;
  finger = -1;
  up();
});
surface.addEventListener('pointercancel', (e) => {
  if (e.pointerId === finger) drop();
});
surface.addEventListener('contextmenu', (e) => e.preventDefault());

const isKey = (e: KeyboardEvent) => (e.code === 'Space' || e.code === 'Enter') && (e.target === document.body || e.target === canvas);
window.addEventListener('keydown', (e) => {
  if (!isKey(e)) return;
  e.preventDefault();
  if (!e.repeat && finger === -1) {
    finger = -2;
    down();
  }
});
window.addEventListener('keyup', (e) => {
  if (finger !== -2 || (e.code !== 'Space' && e.code !== 'Enter')) return;
  finger = -1;
  up();
});
window.addEventListener('blur', drop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    drop();
    audio.suspend();
  } else {
    followCalendar();
    if (soundOn) audio.resume();
  }
});
window.addEventListener('resize', () => play.resize());

/* ── go ── */

paint();
if (play instanceof Game) {
  await Promise.all([fontsReady(1200), play.warmUp()]);
  play.cal.repaint();
  play.start();
  canvas.classList.add('on');
  // a slow font host: repaint the page once the real letters arrive
  void document.fonts?.ready.then(() => play.cal.repaint());
}

window.setInterval(followCalendar, 1000);

if (import.meta.env.DEV) {
  Object.assign(window, { __mui: { game: play, audio, view, get photo() { return photo; }, get card() { return card; }, get streak() { return streak; }, get written() { return written; }, get best() { return best; } } });
}
