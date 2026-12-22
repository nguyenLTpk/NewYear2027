import './style.css';
import { AudioEngine } from './core/audio';
import { fontsReady } from './core/font';
import { TOPICS } from './data/topics';
import { Game, type Outcome } from './game';

const POP: Record<Outcome, string> = { weak: 'Ơ… boong!', good: 'Bay rồi!', perfect: 'Tan tành!', over: 'Trượt chân!' };

const ui = document.getElementById('ui') as HTMLElement;
ui.innerHTML = `<p class="lead"></p><p class="hint"></p><p class="pop" hidden></p>`;
const el = (s: string) => ui.querySelector(s) as HTMLElement;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const audio = new AudioEngine();
const game = new Game(canvas, audio, {
  onPhase(p) {
    el('.lead').classList.toggle('off', p !== 'ready');
    el('.hint').classList.toggle('off', p !== 'ready' && p !== 'charge');
    if (p === 'ready') el('.hint').innerHTML = 'Giữ để Mùi lùi lấy đà<small>Thả khi chân chạm vạch vàng</small>';
    if (p === 'charge') el('.hint').textContent = 'Lùi… lùi…';
  },
  onZone(inside) {
    el('.hint').classList.toggle('now', inside);
    el('.hint').textContent = inside ? 'THẢ!' : 'Coi chừng mép mâm!';
  },
  onBreak(o) {
    const p = el('.pop');
    p.hidden = true;
    void p.offsetWidth;
    p.textContent = POP[o];
    p.hidden = false;
  },
  onDawn() {},
  onPhoto(c) {
    if (import.meta.env.DEV) (window as unknown as { __photo: unknown }).__photo = c;
  },
});
el('.lead').textContent = 'Mùi sẽ giúp bạn bỏ lại một điều của năm cũ.';
game.cal.setText(TOPICS[0].leave, 'BÍNH NGỌ 2026');
game.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  if (game.phase === 'done') return void game.again();
  if (game.phase === 'after') return void game.skip();
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    /* synthetic pointers */
  }
  game.press();
});
canvas.addEventListener('pointerup', () => game.release());
canvas.addEventListener('pointercancel', () => game.cancel());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('resize', () => game.resize());

await Promise.all([fontsReady(1200), game.warmUp()]);
game.cal.repaint();
game.start();
canvas.classList.add('on');
el('.hint').innerHTML = 'Giữ để Mùi lùi lấy đà<small>Thả khi chân chạm vạch vàng</small>';
void document.fonts?.ready.then(() => game.cal.repaint());
if (import.meta.env.DEV) (window as unknown as { __mui: unknown }).__mui = { game, audio };
