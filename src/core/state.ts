import type { Fortune } from '../data/fortunes';
import { isCompanion, type CompanionId } from '../data/zodiacs';

export type AppState = 'INTRO_REFLECTION' | 'REVEAL_RISE' | 'PLAYING' | 'CLIMAX_FINALE' | 'SHARE_MODAL';
export type Theme = 'mai' | 'dao';
export type Atmosphere = 'night' | 'dawn' | 'newyear';
export type CameraMode = 'play' | 'orbit';
export type Quality = 'auto' | 'smooth' | 'high';
export type HotspotId = 'tree' | 'gate' | 'goat';
/** `parade` = Rước Xuân (default adventure), `classic` = Húc Đèn (lantern headbutt). */
export type GameMode = 'parade' | 'classic';

export interface WishLantern {
  id: string;
  text: string;
  author: string;
  /** Deterministic seed for its resting place in the sky. */
  seed: number;
  t: number;
}

/** A golden gift lantern received through a share link (kept for the Tủ Lộc "Đèn Ước" tab). */
export interface ReceivedGift {
  from: string;
  to: string;
  wish: string;
  title: string;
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
  mode: GameMode;
  recruited: CompanionId[];
  wallet: number;
  wardrobe: string[];
  music: boolean;
  sfx: boolean;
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
  mode?: GameMode;
  recruited?: string[];
  badge12?: boolean;
  /** Added after the Rước Xuân update — both default when missing (older saves). */
  radarMini?: boolean;
  giftsReceived?: ReceivedGift[];
  /** Phase C — all optional, defaulted for older saves. Ví Lộc (banked across sessions), Tủ Phụ Kiện. */
  wallet?: number;
  owned?: string[];
  equipped?: string[];
  music?: boolean;
  sfx?: boolean;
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
  mode: GameMode = 'parade';
  recruited: CompanionId[] = [];
  /** "Đoàn Rước 12/12" badge, earned at the first grand finale. */
  badge12 = false;
  /** La Bàn 12 Cung collapsed to its compact size. */
  radarMini = false;
  giftsReceived: ReceivedGift[] = [];
  /** Ví Lộc: every Lộc earned is also banked here (persisted) and can be spent in the Tủ Phụ Kiện. */
  wallet = 0;
  owned: string[] = [];
  equipped: string[] = [];
  /** Separate toggles for background music and sound effects (legacy `muted` = both off). */
  music = true;
  sfx = true;

  private handlers = new Map<keyof StoreEvents, Set<Handler<never>>>();

  constructor() {
    const saved = this.load();
    if (saved.theme === 'mai' || saved.theme === 'dao') this.theme = saved.theme;
    if (typeof saved.muted === 'boolean') this.muted = saved.muted;
    if (Array.isArray(saved.unlocked)) this.unlocked = saved.unlocked.filter((x) => typeof x === 'string').slice(0, 64);
    if (saved.quality === 'smooth' || saved.quality === 'high' || saved.quality === 'auto') this.quality = saved.quality;
    if (Array.isArray(saved.discovered)) this.discovered = saved.discovered.filter((h) => HOTSPOTS.includes(h));
    if (saved.mode === 'parade' || saved.mode === 'classic') this.mode = saved.mode;
    if (Array.isArray(saved.recruited)) this.recruited = [...new Set(saved.recruited.filter(isCompanion))];
    if (saved.badge12 === true) this.badge12 = true;
    if (saved.radarMini === true) this.radarMini = true;
    if (typeof saved.wallet === 'number' && Number.isFinite(saved.wallet)) this.wallet = Math.max(0, Math.min(99_999_999, Math.floor(saved.wallet)));
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length < 24))].slice(0, 16) : []);
    this.owned = ids(saved.owned);
    this.equipped = ids(saved.equipped).filter((id) => this.owned.includes(id));
    this.music = typeof saved.music === 'boolean' ? saved.music : !this.muted;
    this.sfx = typeof saved.sfx === 'boolean' ? saved.sfx : !this.muted;
    if (Array.isArray(saved.giftsReceived)) {
      const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
      this.giftsReceived = saved.giftsReceived
        .filter((g) => g && typeof g === 'object' && typeof g.wish === 'string' && g.wish.length > 0)
        .map((g) => ({ from: str(g.from, 24), to: str(g.to, 24), wish: str(g.wish, 140), title: str(g.title, 60), t: Number(g.t) || 0 }))
        .slice(-12);
    }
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

  setMode(m: GameMode): void {
    if (this.mode === m) return;
    this.mode = m;
    this.save();
    this.emit('mode', m);
  }

  /** Returns true the first time a companion joins the parade. */
  recruit(id: CompanionId): boolean {
    if (this.recruited.includes(id)) return false;
    this.recruited.push(id);
    this.save();
    this.emit('recruited', this.recruited);
    return true;
  }

  resetRecruited(): void {
    this.recruited = [];
    this.save();
    this.emit('recruited', this.recruited);
  }

  awardBadge12(): boolean {
    if (this.badge12) return false;
    this.badge12 = true;
    this.save();
    return true;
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

  setRadarMini(mini: boolean): void {
    this.radarMini = mini;
    this.save();
  }

  /** Remembers a received gift (deduplicated by sender + wish, newest last, max 12). */
  addReceivedGift(g: GiftPayload): void {
    const idx = this.giftsReceived.findIndex((x) => x.from === g.from && x.wish === g.wish);
    if (idx >= 0) this.giftsReceived.splice(idx, 1);
    this.giftsReceived.push({ from: g.from, to: g.to, wish: g.wish, title: g.title, t: Date.now() });
    if (this.giftsReceived.length > 12) this.giftsReceived.splice(0, this.giftsReceived.length - 12);
    this.save();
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
    if (n > 0) {
      this.wallet = Math.min(99_999_999, this.wallet + n);
      this.walletDirty = true;
      this.emit('wallet', this.wallet);
      // batch the localStorage write (scores can arrive several times a second)
      if (!this.walletTimer) this.walletTimer = window.setTimeout(() => this.flushWallet(), 800);
    }
  }

  private walletDirty = false;
  private walletTimer = 0;

  private flushWallet(): void {
    this.walletTimer = 0;
    if (this.walletDirty) {
      this.walletDirty = false;
      this.save();
    }
  }

  /** Spends Lộc from the wallet to unlock an accessory; false if not affordable / already owned. */
  buyAccessory(id: string, cost: number): boolean {
    if (this.owned.includes(id) || this.wallet < cost) return false;
    this.wallet -= cost;
    this.owned.push(id);
    this.equipped.push(id);
    this.save();
    this.emit('wallet', this.wallet);
    this.emit('wardrobe', this.equipped);
    return true;
  }

  toggleAccessory(id: string): void {
    if (!this.owned.includes(id)) return;
    this.equipped = this.equipped.includes(id) ? this.equipped.filter((x) => x !== id) : [...this.equipped, id];
    this.save();
    this.emit('wardrobe', this.equipped);
  }

  setMusic(on: boolean): void {
    this.music = on;
    this.muted = !this.music && !this.sfx;
    this.save();
    this.emit('music', on);
  }

  setSfx(on: boolean): void {
    this.sfx = on;
    this.muted = !this.music && !this.sfx;
    this.save();
    this.emit('sfx', on);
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
        mode: this.mode,
        recruited: this.recruited,
        badge12: this.badge12,
        radarMini: this.radarMini,
        giftsReceived: this.giftsReceived,
        wallet: this.wallet,
        owned: this.owned,
        equipped: this.equipped,
        music: this.music,
        sfx: this.sfx,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* storage unavailable (private mode) – ignore */
    }
  }
}

export const store = new Store();
