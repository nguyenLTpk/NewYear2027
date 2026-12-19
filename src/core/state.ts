import type { Fortune } from '../data/fortunes';

export type AppState = 'INTRO_REFLECTION' | 'REVEAL_RISE' | 'PLAYING' | 'CLIMAX_FINALE' | 'SHARE_MODAL';
export type Theme = 'mai' | 'dao';
export type Atmosphere = 'night' | 'dawn' | 'newyear';
export type CameraMode = 'play' | 'orbit';
export type Quality = 'auto' | 'smooth' | 'high';
export type HotspotId = 'tree' | 'gate' | 'goat';

export interface WishLantern {
  id: string;
  text: string;
  author: string;
  /** Deterministic seed for its resting place in the sky. */
  seed: number;
  t: number;
}

export interface GiftPayload {
  from: string;
  to: string;
  wish: string;
  title: string;
  theme: Theme;
  /** Sender's Lộc score: the recipient is challenged to beat it (0 = no challenge). */
  score: number;
  /** Calligraphy word id from "Xin Chữ" ('' = none). */
  chu: string;
}

export interface StoreEvents {
  state: { from: AppState; to: AppState };
  drops: number;
  score: number;
  theme: Theme;
  muted: boolean;
  unlock: Fortune;
  combo: number;
  atmosphere: Atmosphere;
  cameraMode: CameraMode;
  quality: Quality;
  discovered: HotspotId;
  wishLanterns: WishLantern[];
}

const TRANSITIONS: Record<AppState, readonly AppState[]> = {
  INTRO_REFLECTION: ['REVEAL_RISE'],
  REVEAL_RISE: ['PLAYING'],
  PLAYING: ['CLIMAX_FINALE', 'SHARE_MODAL'],
  CLIMAX_FINALE: ['SHARE_MODAL', 'PLAYING'],
  SHARE_MODAL: ['PLAYING', 'CLIMAX_FINALE'],
};

const STORAGE_KEY = 'thienha-mui-2027';

interface Persisted {
  theme?: Theme;
  muted?: boolean;
  unlocked?: string[];
  quality?: Quality;
  discovered?: HotspotId[];
  wishLanterns?: WishLantern[];
}

const HOTSPOTS: readonly HotspotId[] = ['tree', 'gate', 'goat'];

type Handler<K extends keyof StoreEvents> = (payload: StoreEvents[K]) => void;

class Store {
  state: AppState = 'INTRO_REFLECTION';
  /** State to return to when the share modal closes. */
  returnState: AppState = 'PLAYING';
  stateTime = 0;
  drops = 0;
  score = 0;
  combo = 0;
  theme: Theme = 'mai';
  muted = false;
  unlocked: string[] = [];
  gift: GiftPayload | null = null;
  atmosphere: Atmosphere = 'night';
  cameraMode: CameraMode = 'play';
  quality: Quality = 'auto';
  discovered: HotspotId[] = [];
  wishLanterns: WishLantern[] = [];

  private handlers = new Map<keyof StoreEvents, Set<Handler<never>>>();

  constructor() {
    const saved = this.load();
    if (saved.theme === 'mai' || saved.theme === 'dao') this.theme = saved.theme;
    if (typeof saved.muted === 'boolean') this.muted = saved.muted;
    if (Array.isArray(saved.unlocked)) this.unlocked = saved.unlocked.filter((x) => typeof x === 'string').slice(0, 64);
    if (saved.quality === 'smooth' || saved.quality === 'high' || saved.quality === 'auto') this.quality = saved.quality;
    if (Array.isArray(saved.discovered)) this.discovered = saved.discovered.filter((h) => HOTSPOTS.includes(h));
    if (Array.isArray(saved.wishLanterns)) {
      this.wishLanterns = saved.wishLanterns
        .filter((w) => w && typeof w.text === 'string' && typeof w.id === 'string' && typeof w.seed === 'number')
        .map((w) => ({ id: w.id.slice(0, 40), text: w.text.slice(0, 48), author: typeof w.author === 'string' ? w.author.slice(0, 24) : '', seed: w.seed, t: Number(w.t) || 0 }))
        .slice(-12);
    }
  }

  setCombo(n: number): void {
    if (this.combo === n) return;
    this.combo = n;
    this.emit('combo', n);
  }

  /** Mood follows the story (progress, finale, real Tết clock); it is not persisted. */
  setAtmosphere(a: Atmosphere): void {
    if (this.atmosphere === a) return;
    this.atmosphere = a;
    this.emit('atmosphere', a);
  }

  setCameraMode(m: CameraMode): void {
    if (this.cameraMode === m) return;
    this.cameraMode = m;
    this.emit('cameraMode', m);
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.save();
    this.emit('quality', q);
  }

  /** Returns true the first time a hotspot is discovered. */
  discover(id: HotspotId): boolean {
    if (this.discovered.includes(id)) return false;
    this.discovered.push(id);
    this.save();
    this.emit('discovered', id);
    return true;
  }

  addWishLantern(w: WishLantern): void {
    this.wishLanterns.push(w);
    if (this.wishLanterns.length > 12) this.wishLanterns.splice(0, this.wishLanterns.length - 12);
    this.save();
    this.emit('wishLanterns', this.wishLanterns);
  }

  canTransition(to: AppState): boolean {
    return TRANSITIONS[this.state].includes(to);
  }

  transition(to: AppState): boolean {
    if (!this.canTransition(to)) return false;
    const from = this.state;
    if (to === 'SHARE_MODAL') this.returnState = from === 'CLIMAX_FINALE' ? 'CLIMAX_FINALE' : 'PLAYING';
    this.state = to;
    this.stateTime = 0;
    this.emit('state', { from, to });
    return true;
  }

  setDrops(n: number): void {
    this.drops = n;
    this.emit('drops', n);
  }

  addScore(n: number): void {
    this.score += n;
    this.emit('score', this.score);
  }

  setTheme(theme: Theme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.save();
    this.emit('theme', theme);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.save();
    this.emit('muted', muted);
  }

  unlock(f: Fortune): void {
    if (!this.unlocked.includes(f.id)) {
      this.unlocked.push(f.id);
      this.save();
    }
    this.emit('unlock', f);
  }

  on<K extends keyof StoreEvents>(type: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn as Handler<never>);
    return () => set.delete(fn as Handler<never>);
  }

  clearHandlers(): void {
    this.handlers.clear();
  }

  private emit<K extends keyof StoreEvents>(type: K, payload: StoreEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) (fn as Handler<K>)(payload);
  }

  private load(): Persisted {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Persisted) : {};
    } catch {
      return {};
    }
  }

  private save(): void {
    try {
      const data: Persisted = {
        theme: this.theme,
        muted: this.muted,
        unlocked: this.unlocked,
        quality: this.quality,
        discovered: this.discovered,
        wishLanterns: this.wishLanterns,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* storage unavailable (private mode) – ignore */
    }
  }
}

export const store = new Store();
