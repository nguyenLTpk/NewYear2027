import './style.css';
import { AudioEngine } from './core/audio';
import { fontsReady } from './core/font';
import { seasonAt } from './core/season';
import { TOPICS } from './data/topics';
import { FlatPlay, type Play } from './flat';
import { Game, type GameHooks } from './game';
import { download, drawCard, toPng } from './share/card';
import { readGift, shareNative, type Gift } from './share/gift';
import { View } from './ui/view';

const SOUND_KEY = 'mui.sound';
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const audio = new AudioEngine();

/* ── what is on the calendar right now ── */

const received = readGift(window.location.search);
let personal = received !== null;
let topic = 0;
const fromMui = (i: number): Gift => ({ from: '', to: '', leave: TOPICS[i].leave, wish: TOPICS[i].wish });
let current: Gift = received ?? fromMui(0);
let streak = 0;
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

const hooks: GameHooks = {
  onPhase: (p) => view.setPhase(p),
  onZone: (inside) => view.zone(inside),
  onBreak(o) {
    streak = o === 'perfect' ? streak + 1 : 0;
    view.pop(o);
  },
  onDawn() {
    audio.setMood('newyear');
    if (view.composing) return;
    view.showWish(current, seasonAt(clock()).greet, streak, personal);
    if (photo) {
      const shot = photo;
      const g = current;
      card = new Promise<void>((r) => window.setTimeout(r, 900)).then(() => toPng(drawCard(shot, g)));
      view.setPhotoReady(true);
    }
  },
  onPhoto(c) {
    photo = c;
  },
};

const view = new View(document.getElementById('ui') as HTMLElement, {
  onAgain() {
    topic = (topic + 1) % TOPICS.length;
    if (TOPICS[topic].leave === current.leave) topic = (topic + 1) % TOPICS.length;
    current = fromMui(topic);
    personal = false;
    nextRound();
  },
  onCompose() {
    nextRound();
    view.openCompose();
  },
  onDraft: (g) => play.setText(g.leave, seasonAt(clock()).header),
  onCloseCompose(g) {
    if (g) {
      current = g;
      personal = true;
    }
    paint();
    view.setPhase(play.phase);
  },
  onPhoto: () => void savePhoto(),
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
    return new FlatPlay(hooks);
  }
}
/** Words first: the sender's line is readable while the 3D scene is still being built. */
setLead();
view.setPhase('ready');
applySound();
view.setPhotoReady(false);
await new Promise<void>((r) => requestAnimationFrame(() => window.setTimeout(r, 0)));

const play = createPlay();
play.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function nextRound(): void {
  view.hideWish();
  view.setPhotoReady(false);
  photo = null;
  card = null;
  audio.setMood('night');
  play.setStreak(streak);
  play.again();
  paint();
}

/** Calendar text + first line for whatever is current. */
function paint(): void {
  play.setText(current.leave, seasonAt(clock()).header);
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
  const file = new File([blob], 'mui-huc-bay-2027.png', { type: 'image/png' });
  const r = await shareNative({ files: [file] });
  if (r !== 'unsupported') return;
  // in-app browsers block downloads: show the picture so it can be saved with a long press
  if (IN_APP) return view.showPhoto(URL.createObjectURL(blob));
  download(blob, file.name);
  view.toast('Đã lưu ảnh cú húc.');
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
  Object.assign(window, { __mui: { game: play, audio, view, get photo() { return photo; }, get card() { return card; }, get streak() { return streak; } } });
}
