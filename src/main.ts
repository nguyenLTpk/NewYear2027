import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AudioEngine } from './core/audio';
import {
  CLIMAX_BUTTON_DELAY,
  CLIMAX_CENTER_Y,
  CLIMAX_CENTER_Z,
  DROPS_TARGET,
  GOAT_RADIUS,
  GOAT_Z,
  HOTSPOT_CUE_SECONDS,
  ISLAND_SUBMERGED_Y,
  ISLAND_TOP,
  LAKE_Y,
  LANTERN_Y_MAX,
  LANTERN_Y_MIN,
  PALETTE,
  PENTATONIC,
  REVEAL_DURATION,
  TAP_MS,
  WISH_LANTERN_MAX_CHARS,
  tierIndex,
} from './core/config';
import { formatCompact, tetClock, tetLine } from './core/countdown';
import { clamp, damp, easeInOutCubic, easeOutBack, lerp, smoothstep } from './core/math';
import { store, type Atmosphere, type GameMode, type HotspotId, type Quality, type Theme, type WishLantern } from './core/state';
import { DAIS } from './core/worldLayout';
import { ACCESSORIES, isAccessory } from './data/accessories';
import { ZODIACS, combinedBuffs } from './data/zodiacs';
import { Archipelago, NO_REFLECT_LAYER } from './scene/archipelago';
import { ParadeController } from './scene/paradeController';
import { ZodiacParade } from './scene/zodiacs';
import { makeEnvironment } from './core/textures';
import { FORTUNES, getFortune, pickFortune, type Fortune } from './data/fortunes';
import { AtmosphereSystem } from './scene/atmosphere';
import { buildWorld, type World } from './scene/buildWorld';
import { Goat, HornTrail, SlashPool } from './scene/buildGoat';
import { Hotspots } from './scene/hotspots';
import { KoiSchool } from './scene/koi';
import { LanternField, type Lantern, type LanternZone } from './scene/lanterns';
import { CLIMAX_BURST_DELAYS, Particles, defaultClimaxLines } from './scene/particles';
import { SkyLanterns } from './scene/skyLanterns';
import { downloadCalligraphy, getChu } from './ui/calligraphy';
import { Hud } from './ui/hud';
import { ParadeFinaleTimeline } from './app/finaleTimeline';
import { ShareFlow } from './app/shareFlow';
import { LIMITS, canShareNative, readGiftFromUrl, sanitizeText } from './ui/shareCard';

/* ────────────────────────────── helpers ────────────────────────────── */

async function waitForFonts(timeoutMs: number): Promise<void> {
  if (!('fonts' in document)) return;
  const loads = Promise.all([
    document.fonts.load('800 64px "Playfair Display"', 'ĐINH MÙI 2027'),
    document.fonts.load('700 32px "Playfair Display"', 'Lộc Phúc'),
    document.fonts.load('500 16px "Be Vietnam Pro"', 'Chúc Mừng Năm Mới'),
  ]).then(() => document.fonts.ready);
  await Promise.race([loads.catch(() => undefined), new Promise((r) => window.setTimeout(r, timeoutMs))]);
}

interface Framing {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpV3 = new THREE.Vector3();
const CAM_DIR = new THREE.Vector3(0, 0.16, 1).normalize();
const ORBIT_TARGET = new THREE.Vector3(0, ISLAND_TOP + 1.4, 0);
/** Ngắm 360° in Rước Xuân frames the whole archipelago. */
const ORBIT_TARGET_PARADE = new THREE.Vector3(0, ISLAND_TOP + 0.4, 0);
const CLASSIC_HINT = 'Giữ để lấy đà · Thả để húc đèn';

const DISCOVERY_TOAST: Record<HotspotId, string> = {
  tree: 'Cây rung rinh — bao lì xì rơi xuống! Chạm vào bao để nhận lộc.',
  gate: 'Cổng Tam Quan mở — bướm vàng bay ra!',
  goat: 'Dê Ngọc nhảy cẫng lên chào bạn!',
};

const MOOD_TOAST: Record<Atmosphere, string> = {
  night: 'Đêm cuối năm',
  newyear: 'Giao Thừa đang đến — pháo hoa nơi chân trời',
  dawn: 'Bình minh Mùng Một',
};

/** Lucky lì xì amounts (số đẹp); the rare 888 is the jackpot. */
const LIXI_AMOUNTS = [68, 86, 88, 99, 168, 268] as const;
const TREE_COOLDOWN = 5;
/** Finale timeline (seconds into CLIMAX_FINALE). */
const CLIMAX_PULLBACK_START = 1.3;
const CLIMAX_PULLBACK_TIME = 2.6;
const CLIMAX_LOCK_IN = 4.9; // particles finish forming the caption
const BLOOM_BASE = 0.24;

/* ────────────────────────────── app ────────────────────────────── */

export class App {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private envTex: THREE.Texture;
  private world: World;
  private goat: Goat;
  private lanterns: LanternField;
  private particles: Particles;
  private atmosphere: AtmosphereSystem;
  private koi: KoiSchool;
  private skyLanterns: SkyLanterns;
  private hotspots: Hotspots;
  private trail = new HornTrail();
  private slashes = new SlashPool();
  private hud: Hud;
  private audio = new AudioEngine();
  private arch: Archipelago;
  private zodiacs: ZodiacParade;
  private parade: ParadeController;
  /** True once Rước Xuân gameplay has been entered (after the reveal). */
  private paradeEntered = false;
  private revealed = false;
  private climaxKind: 'classic' | 'parade' = 'classic';
  private paradePointer = -1;
  private stickOn = false;
  /** Reveal lanterns floating away after the hand-off to Rước Xuân (kept updating until gone). */
  private lanternsLeaving = false;
  /** Gieo Lộc card flow (hero shot, live preview, export, native share) and the Đại Hội timeline. */
  private share!: ShareFlow;
  private finale!: ParadeFinaleTimeline;
  /** Sky-formation extents from computeFraming (hero shot of the finale). */
  private climaxFit = { halfW: 8, halfH: 7 };
  private groundFn = (x: number, z: number) => this.parade.ground(x, z);

  private raf = 0;
  private running = false;
  private last = 0;
  private time = 0;
  private hitstop = 0;
  private shake = 0;
  private fovPunch = 0;
  private launches = 0;
  private climaxPending = -1;
  private climaxButtons = false;
  private waterTopFade = 0;
  private evolution = 0;
  private lastTier = 0;
  private playClock = 0;
  private treeCooldown = 0;
  private gateCooldown = 0;
  private tipTimer = 0;
  private overlayOpen = false;
  private effectiveQuality: 'smooth' | 'high' = 'high';
  /** After the first finale the world wakes to the morning of Mùng 1. */
  private springMorning = false;
  private moodReady = false;
  private climaxLocked = false;
  private giftShown = false;
  private goalBeaten = false;
  private cdTimer = 0;
  private cdLast = Infinity;
  private cdBigUntil = 0;
  private giaoThuaUntil = 0;
  private burstQueue: number[] = [];
  private revealFlags = { splash: false, chord: false, lanterns: 0 };

  private pointer = { ndc: new THREE.Vector2(0, 0.3), down: false, id: -1, keyboard: false, mouse: true };
  private press = { t: 0, x: 0, y: 0, id: -1, moved: false };
  private touches = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private orbit = { theta: 0, phi: 1.2, radius: 18, tTheta: 0, tPhi: 1.2, tRadius: 18, dragging: false, lastX: 0, lastY: 0 };
  private tilt = { x: 0, y: 0, active: false };
  private parallax = new THREE.Vector2();
  private aim = new THREE.Vector3(0, ISLAND_TOP + 8, GOAT_Z);
  private look = new THREE.Vector3(0, ISLAND_TOP + 3, GOAT_Z + 4);
  private raycaster = new THREE.Raycaster();
  private gamePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -GOAT_Z);
  private lookPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(GOAT_Z + 4));
  private lakePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LAKE_Y);
  private trajBuf = new Float32Array(28 * 3);
  private tip: { data: WishLantern; position: THREE.Vector3 } | null = null;
  private cueTree = new THREE.Vector3();
  private cueGate = new THREE.Vector3();

  private zone: LanternZone = { halfW: 5, yMin: LANTERN_Y_MIN, yMax: LANTERN_Y_MAX };
  private framing: Record<'intro' | 'play' | 'climax', Framing> = {
    intro: { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 45 },
    play: { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 45 },
    climax: { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 45 },
  };
  private camPos = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  private camFov = 45;
  private cleanups: Array<() => void> = [];
  /** Adaptive quality: drops to `Mượt`, then lowers pixel ratio, when the GPU cannot hold ~48 FPS. */
  private perf = { frames: 0, elapsed: 0, scale: 1, settled: false, fps: 0 };

  constructor(private canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    const pr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor('#091326');
    // Blocking shader-error checks force synchronous compiles; keep them for development only.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;

    this.envTex = makeEnvironment(this.renderer);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.8;
    this.camera.aspect = window.innerWidth / window.innerHeight;

    // quality is automatic; `?q=cao` / `?q=muot` pins it (QA, slow devices)
    const qParam = new URLSearchParams(window.location.search).get('q');
    if (qParam === 'cao' || qParam === 'muot') store.setQuality(qParam === 'cao' ? 'high' : 'smooth');
    else if (store.quality !== 'auto') store.setQuality('auto');
    this.effectiveQuality = store.quality === 'smooth' ? 'smooth' : 'high';
    this.perf.scale = this.effectiveQuality === 'smooth' ? 0.8 : 1;
    this.perf.settled = store.quality !== 'auto';
    this.setupComposer(this.pixelRatio());

    // gift link (safe parse) + theme
    store.gift = readGiftFromUrl();
    if (store.gift) store.setTheme(store.gift.theme);

    this.world = buildWorld(this.scene, Math.floor(window.innerWidth * pr * 0.5), Math.floor(window.innerHeight * pr * 0.5));
    this.world.setRiseOffset(ISLAND_SUBMERGED_Y);
    this.world.setReflectionScale(this.effectiveQuality === 'high' ? 0.5 : 0.33);
    this.goat = new Goat();
    this.scene.add(this.goat.root, this.goat.shadow);
    this.lanterns = new LanternField();
    this.scene.add(this.lanterns.group);
    this.particles = new Particles(this.scene, this.world.island, this.world.waterfallCurve);

    this.atmosphere = new AtmosphereSystem(this.world, store.atmosphere);
    this.scene.add(this.atmosphere.group);
    this.atmosphere.onFirework = (pos, hue) => {
      this.particles.skyBurst(pos, hue);
      this.audio.distantFirework();
    };
    this.koi = new KoiSchool(this.world.waterfallCurve, () => this.world.islandTopY() - ISLAND_TOP);
    this.scene.add(this.koi.group);
    this.koi.onSplash = (pos, big) => {
      this.particles.splash(pos, big ? 40 : 22);
      if (big) this.world.spawnRipple(pos.x, pos.z, 0.6);
    };
    this.skyLanterns = new SkyLanterns(this.particles.pointScale);
    this.scene.add(this.skyLanterns.group);
    this.skyLanterns.setLayout(store.mode);
    store.wishLanterns.forEach((w) => this.skyLanterns.addUser(w, null));
    this.hotspots = new Hotspots({ tree: this.world.treeGroup, gate: this.world.gateGroup, goat: this.goat.root });
    this.scene.add(this.hotspots.group, this.trail.mesh, this.slashes.group);

    // Quần Đảo Rước Xuân: small props live on a layer the lake reflection skips (draw-call budget)
    this.camera.layers.enable(NO_REFLECT_LAYER);
    this.world.hideLayerFromReflection(NO_REFLECT_LAYER);
    this.arch = new Archipelago();
    this.zodiacs = new ZodiacParade();
    // Rượt Lộc: the fleeing companion scatters lucky coins Dê Ngọc can scoop up
    this.zodiacs.onFootprint = (pos) => {
      this.particles.sparkle(pos, 3);
      this.parade.dropCoin(pos);
    };
    this.scene.add(this.arch.group, this.zodiacs.group);
    this.lanterns.group.visible = store.mode === 'classic';

    this.hud = new Hud(uiRoot, {
      onStart: () => this.startReveal(),
      onMusicToggle: () => store.setMusic(!store.music),
      onSfxToggle: () => store.setSfx(!store.sfx),
      onAccessoryBuy: (id) => {
        const def = ACCESSORIES.find((a) => a.id === id);
        if (!def) return;
        if (store.buyAccessory(id, def.cost)) {
          this.audio.coin();
          this.audio.gong(0.05, 0.06);
          this.hud.toast(`Đã mở khóa ${def.name} — Dê Ngọc diện ngay!`);
        } else this.hud.toast(`Cần thêm ${(def.cost - store.wallet).toLocaleString('vi-VN')} Lộc nữa — húc lồng đèn trên cầu mây nhé!`);
      },
      onAccessoryToggle: (id) => store.toggleAccessory(id),
      onShareOpen: (wishId) => this.openShare(wishId),
      onShareClose: () => this.closeShare(),
      onContinue: () => this.continuePlay(),
      onCopyLink: (d) => void this.share.copyLink(d),
      onExport: (d) => void this.share.exportCard(d),
      onNativeShare: (d) => void this.share.nativeShare(d),
      onShareChange: (d) => this.share.url(d),
      onSharePreview: (d) => void this.share.preview(d),
      onReload: () => window.location.reload(),
      onCameraToggle: () => this.toggleCamera(),
      onThemeToggle: () => {
        store.setTheme(store.theme === 'mai' ? 'dao' : 'mai');
        this.hud.toast(store.theme === 'mai' ? 'Hoa Mai · Tết phương Nam' : 'Hoa Đào · Tết phương Bắc');
      },
      onReleaseLantern: (text, author) => this.releaseWishLantern(text, author),
      onOverlay: (open) => {
        this.overlayOpen = open;
        if (open) this.cancelPress();
      },
      onEnvelopeOpen: () => {
        this.audio.coin();
        this.audio.gong(0.05, 0.08);
        this.hud.flash('gold');
      },
      onChuBrush: () => this.audio.brush(1.4),
      onModeChange: (m) => this.setMode(m),
      onMeet: () => this.parade.meet(),
      onRadarToggle: () => {
        store.setRadarMini(!store.radarMini);
        this.hud.setRadarMini(store.radarMini);
      },
      onZodiacGo: (id) => {
        if (!this.ensureParade()) return;
        this.parade.goToZodiac(id);
      },
      onZodiacReplay: (id) => {
        if (!this.ensureParade()) return;
        this.parade.replay(id);
      },
      onCard12: () => void this.share.exportCard12(),
      onChimeBeat: (i, perfect, freq) => {
        this.audio.chimeNote(freq, perfect);
        this.parade.chimeHit(i, perfect);
      },
      onDuelTap: (level, onBeat) => this.parade.duelHit(level, onBeat),
      onDuelBeat: (i) => this.audio.drum(0, i % 4 === 0 ? 0.2 : 0.12, i % 4 === 0 ? 84 : 110),
      onEncourage: () => this.audio.laugh(),
      onChuDownload: (id) => {
        const chu = getChu(id);
        if (chu) void downloadCalligraphy(chu).then(() => this.hud.toast('Đã tải chữ — treo lên cho nhà thêm lộc!'));
      },
    });

    this.parade = new ParadeController({
      camera: this.camera,
      goat: this.goat,
      zodiacs: this.zodiacs,
      arch: this.arch,
      world: this.world,
      particles: this.particles,
      audio: this.audio,
      hud: this.hud,
      toScreen: (v) => this.toScreen(v),
      startFinale: () => this.startParadeFinale(),
      impact: (pos, power) => {
        // horn clash / headbutt: short hitstop, camera shake, golden slash arcs and sparks
        this.hitstop = Math.max(this.hitstop, 0.03 + 0.035 * power);
        this.shake = Math.max(this.shake, 0.04 + 0.1 * power);
        this.slashes.spawn(pos, this.camera, PALETTE.gold);
        this.particles.sparkle(pos, Math.round(8 + 22 * power));
        if (power >= 0.5) this.audio.duelTap(power);
      },
    });
    this.scene.add(this.parade.fxGroup);
    this.share = new ShareFlow({
      renderer: this.renderer,
      camera: this.camera,
      goat: this.goat,
      hotspots: this.hotspots,
      particles: this.particles,
      world: this.world,
      hud: this.hud,
      composer: () => this.composer,
      sizeBloom: (w, h, pr) => this.sizeBloom(w, h, pr),
      renderFrame: () => this.renderFrame(),
      onResize: () => this.onResize(),
      ground: (x, z) => this.parade.ground(x, z),
      paradeEntered: () => this.paradeEntered,
      climaxTarget: () => this.framing.climax.target,
      climaxFit: () => this.climaxFit,
    });
    this.finale = new ParadeFinaleTimeline({
      goat: this.goat,
      zodiacs: this.zodiacs,
      particles: this.particles,
      world: this.world,
      audio: this.audio,
      shake: (v) => (this.shake = Math.max(this.shake, v)),
    });
    this.wireStore();
    this.applyTheme(store.theme);
    this.hud.setMode(store.mode);
    this.hud.setRecruited(store.recruited, store.badge12);
    this.hud.setRadarMini(store.radarMini);
    this.hud.setLanternLog(store.wishLanterns, store.giftsReceived);
    this.audio.setMusic(store.music);
    this.audio.setSfx(store.sfx);
    this.audio.setMood(store.atmosphere);
    this.hud.setAudioToggles(store.music, store.sfx);
    this.goat.setAccessories(store.equipped.filter(isAccessory));
    this.hud.setWardrobe(store.wallet, store.owned, store.equipped);
    this.hud.setDrops(0);
    this.hud.setMood(store.atmosphere);
    this.hud.setCameraMode('play');
    this.hud.setUnlocked(this.unlockedFortunes());

    this.goat.onLand = (pos, impact) => this.onGoatLand(pos, impact);
    this.bindInput();
    this.onResize();
    this.camPos.copy(this.framing.intro.pos);
    this.camTarget.copy(this.framing.intro.target);
    this.camFov = this.framing.intro.fov;
  }

  /**
   * Compile every material (including currently hidden lanterns, rings and the climax morph)
   * without blocking the main thread, so the first frame and later reveals never hitch.
   */
  async warmUp(): Promise<void> {
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    // Program variants depend on the active target (tone mapping is off inside render targets),
    // so compile against the composer's target when post-processing is active.
    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer ? this.composer.renderTarget1 : null);
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
    } catch (err) {
      console.warn('Shader warm-up skipped', err);
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      hidden.forEach((o) => (o.visible = false));
    }
  }

  /** Called once the scene is ready: swap the static splash for the interactive intro. */
  revealIntro(): void {
    this.hud.showIntro(store.gift, tetLine(tetClock()));
    const splash = document.getElementById('splash');
    if (splash) {
      splash.classList.add('done');
      window.setTimeout(() => splash.remove(), 900);
    }
  }

  /* ── renderer / composer ── */


  private setupComposer(pr: number): void {
    const r = this.renderer;
    try {
      const w = window.innerWidth;
      const h = window.innerHeight;
      // 8-bit sRGB target: hardware sRGB encode keeps dark gradients band-free at half the bandwidth of HalfFloat.
      const rt = new THREE.WebGLRenderTarget(Math.floor(w * pr), Math.floor(h * pr), {
        type: THREE.UnsignedByteType,
        colorSpace: THREE.SRGBColorSpace,
      });
      const composer = new EffectComposer(r, rt);
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.24, 0.35, 0.88);
      composer.addPass(this.bloom);
      composer.addPass(new OutputPass());
      // No MSAA: a multisampled 8-bit sRGB target measured 28 FPS vs 50 FPS without it on Iris Xe
      // (the multisample sRGB resolve dominates), and FXAA cost 3–5 ms for a marginal gain.
      this.composer = composer;
      this.sizeBloom(w, h, pr);
    } catch (err) {
      console.warn('Post-processing unavailable, rendering directly.', err);
      this.composer = null;
      this.bloom = null;
    }
  }

  /** Bloom is blurry by nature: run its mip chain at half the drawing-buffer size. */
  private sizeBloom(w: number, h: number, pr: number): void {
    if (!this.bloom) return;
    this.bloom.resolution.set(w, h);
    this.bloom.setSize(Math.max(2, Math.round(w * pr * 0.5)), Math.max(2, Math.round(h * pr * 0.5)));
  }

  /** `Cao`: native resolution, half-res reflection. `Mượt`: 80 % resolution, 1/3-res reflection. */
  private setEffectiveQuality(q: 'smooth' | 'high', auto: boolean): void {
    this.effectiveQuality = q;
    this.perf.scale = q === 'smooth' ? Math.min(this.perf.scale, 0.8) : 1;
    this.world.setReflectionScale(q === 'high' ? 0.5 : 0.33);
    this.perf.settled = !auto;
    this.perf.frames = 0;
    this.perf.elapsed = 0;
    this.onResize();
  }

  private renderFrame(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /* ── store wiring ── */

  private unlockedFortunes(): Fortune[] {
    return store.unlocked.map((id) => getFortune(id)).filter((f): f is Fortune => !!f);
  }

  private wireStore(): void {
    this.cleanups.push(
      store.on('drops', (n) => this.hud.setDrops(n)),
      store.on('score', (n) => {
        this.hud.setScore(n);
        this.checkGoal(n);
      }),
      store.on('combo', (n) => this.hud.setCombo(n)),
      store.on('theme', (t) => this.applyTheme(t)),
      store.on('music', (on) => {
        this.audio.setMusic(on);
        this.hud.setAudioToggles(store.music, store.sfx);
      }),
      store.on('sfx', (on) => {
        this.audio.setSfx(on);
        this.hud.setAudioToggles(store.music, store.sfx);
      }),
      store.on('wallet', (w) => this.hud.setWardrobe(w, store.owned, store.equipped)),
      store.on('wardrobe', (eq) => {
        this.goat.setAccessories(eq.filter(isAccessory));
        this.hud.setWardrobe(store.wallet, store.owned, eq);
      }),
      store.on('unlock', () => this.hud.setUnlocked(this.unlockedFortunes())),
      store.on('wishLanterns', (list) => this.hud.setLanternLog(list, store.giftsReceived)),
      store.on('atmosphere', (a) => {
        this.atmosphere.setMood(a);
        this.audio.setMood(a);
        this.hud.setMood(a);
        if (this.moodReady && store.state === 'PLAYING') this.hud.toast(MOOD_TOAST[a]);
      }),
      store.on('cameraMode', (m) => this.hud.setCameraMode(m)),
      store.on('mode', (m) => this.applyMode(m)),
      store.on('quality', (q: Quality) => this.setEffectiveQuality(q === 'smooth' ? 'smooth' : 'high', q === 'auto')),
    );
  }

  private applyTheme(t: Theme): void {
    this.world.setTheme(t);
    this.particles.setTheme(t);
    this.hud.setTheme(t);
  }

  /* ── input ── */

  private listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void;
  private listen(target: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void;
  private listen(target: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions): void {
    const h = fn as unknown as EventListener;
    target.addEventListener(type, h, opts);
    this.cleanups.push(() => target.removeEventListener(type, h, opts));
  }

  private bindInput(): void {
    const c = this.canvas;
    this.listen(c, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.listen(window, 'pointermove', (e) => this.onPointerMove(e));
    this.listen(window, 'pointerup', (e) => this.onPointerUp(e));
    this.listen(window, 'pointercancel', (e) => this.onPointerCancel(e));
    this.listen(c, 'wheel', (e) => this.onWheel(e as WheelEvent), { passive: false });
    this.listen(c, 'contextmenu', (e) => e.preventDefault());
    this.listen(window, 'keydown', (e) => this.onKey(e, true));
    this.listen(window, 'keyup', (e) => this.onKey(e, false));
    this.listen(window, 'resize', () => this.onResize());
    this.listen(window, 'orientationchange', () => window.setTimeout(() => this.onResize(), 150));
    if (window.visualViewport) this.listen(window.visualViewport, 'resize', () => this.onResize());
    this.listen(window, 'deviceorientation', (e) => {
      if (e.gamma === null || e.beta === null) return;
      this.tilt.active = true;
      this.tilt.x = clamp(e.gamma / 30, -1, 1);
      this.tilt.y = clamp((e.beta - 45) / 30, -1, 1);
    });
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.audio.suspend();
      else {
        this.audio.resume();
        this.last = performance.now();
      }
    });
    this.listen(c, 'webglcontextlost', (e) => {
      e.preventDefault();
      this.stop();
      this.hud.setContextLost(true);
    });
    this.listen(c, 'webglcontextrestored', () => {
      this.envTex.dispose();
      this.envTex = makeEnvironment(this.renderer);
      this.scene.environment = this.envTex;
      this.hud.setContextLost(false);
      this.onResize();
      this.start();
    });
  }

  private updatePointer(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.pointer.keyboard = false;
    this.pointer.mouse = e.pointerType === 'mouse';
  }

  private interactive(): boolean {
    return store.state === 'PLAYING' || store.state === 'CLIMAX_FINALE';
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.updatePointer(e);
    this.audio.unlock();
    if (store.state === 'INTRO_REFLECTION') {
      this.startReveal();
      return;
    }
    if (this.overlayOpen) {
      this.hud.toggleLanternPopover(false);
      return;
    }
    if (!this.interactive()) return;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size === 2) {
      // second finger: pinch zoom (orbit) and never a tap
      const [a, b] = [...this.touches.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.press.id = -1;
      this.cancelPress();
      return;
    }
    this.press = { t: performance.now(), x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* capture unsupported */
    }
    if (store.cameraMode === 'orbit') {
      this.orbit.dragging = true;
      this.orbit.lastX = e.clientX;
      this.orbit.lastY = e.clientY;
      return;
    }
    if (store.state !== 'PLAYING' || this.pointer.id !== -1) return;
    if (this.paradeEntered) {
      // Rước Xuân: a press becomes a tap-to-move, or a thumbstick once it drags
      this.paradePointer = e.pointerId;
      this.stickOn = false;
      return;
    }
    this.pointer.id = e.pointerId;
    this.pointer.down = true;
    this.beginCharge();
  }

  private onPointerMove(e: PointerEvent): void {
    this.updatePointer(e);
    const t = this.touches.get(e.pointerId);
    if (t) {
      t.x = e.clientX;
      t.y = e.clientY;
    }
    if (e.pointerId === this.press.id && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 9) this.press.moved = true;
    if (e.pointerId === this.paradePointer && store.cameraMode === 'play') {
      const dx = e.clientX - this.press.x;
      const dy = e.clientY - this.press.y;
      if (!this.stickOn && Math.hypot(dx, dy) > 12) {
        this.stickOn = true;
        this.hud.showStick(this.press.x, this.press.y);
      }
      if (this.stickOn) {
        const len = Math.hypot(dx, dy);
        const k = len > 56 ? 56 / len : 1;
        this.parade.stickUpdate((dx * k) / 56, (dy * k) / 56);
        this.hud.moveStick(dx * k * 0.64, dy * k * 0.64);
      }
      return;
    }
    if (store.cameraMode !== 'orbit') return;
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0) this.orbit.tRadius = clamp(this.orbit.tRadius * (this.pinchDist / d), 8, this.orbitMax());
      this.pinchDist = d;
    } else if (this.orbit.dragging && e.pointerId === this.press.id) {
      const dx = e.clientX - this.orbit.lastX;
      const dy = e.clientY - this.orbit.lastY;
      this.orbit.lastX = e.clientX;
      this.orbit.lastY = e.clientY;
      this.orbit.tTheta -= dx * 0.008;
      this.orbit.tPhi = clamp(this.orbit.tPhi - dy * 0.006, 0.3, 1.58);
    }
  }

  private onPointerUp(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinchDist = 0;
    const isPress = e.pointerId === this.press.id;
    const tap = isPress && !this.press.moved && performance.now() - this.press.t < TAP_MS;
    const paradeTap = isPress && !this.press.moved && performance.now() - this.press.t < 450;
    if (isPress) this.press.id = -1;
    this.orbit.dragging = false;

    if (e.pointerId === this.paradePointer) {
      this.paradePointer = -1;
      this.updatePointer(e);
      if (this.stickOn) {
        this.stickOn = false;
        this.parade.stickEnd();
        this.hud.hideStick();
      } else if (paradeTap && !this.handleTap()) this.parade.tap(this.pointer.ndc);
      return;
    }

    if (e.pointerId === this.pointer.id) {
      this.updatePointer(e);
      this.pointer.down = false;
      this.pointer.id = -1;
      // short tap: hotspots win over the jump
      if (tap && this.handleTap()) {
        this.goat.cancelCharge();
        this.audio.stopHum();
        return;
      }
      this.releaseCharge();
      return;
    }
    if (tap) this.handleTap();
  }

  private onPointerCancel(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    this.orbit.dragging = false;
    if (e.pointerId === this.press.id) this.press.id = -1;
    if (e.pointerId === this.paradePointer) {
      this.paradePointer = -1;
      this.stickOn = false;
      this.parade.stickEnd();
      this.hud.hideStick();
    }
    if (e.pointerId !== this.pointer.id) return;
    this.cancelPress();
  }

  private cancelPress(): void {
    this.pointer.down = false;
    this.pointer.id = -1;
    this.goat.cancelCharge();
    this.audio.stopHum();
  }

  private onWheel(e: WheelEvent): void {
    if (store.cameraMode !== 'orbit') return;
    e.preventDefault();
    this.orbit.tRadius = clamp(this.orbit.tRadius * (1 + clamp(e.deltaY, -120, 120) * 0.0012), 8, this.orbitMax());
  }

  private orbitMax(): number {
    return store.mode === 'parade' ? 46 : 34;
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (this.hud.shareOpen || this.overlayOpen) return;
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return;
    if (this.paradeEntered && store.state === 'PLAYING') {
      if (store.cameraMode === 'play' && !(e.repeat && (e.code === 'Space' || e.code === 'Enter')) && this.parade.handleKey(e.code, down)) e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (e.repeat) return;
      this.audio.unlock();
      if (store.state === 'INTRO_REFLECTION' && down) {
        this.startReveal();
        return;
      }
      if (store.state !== 'PLAYING' || store.cameraMode === 'orbit') return;
      if (down && !this.pointer.down) {
        this.pointer.down = true;
        this.pointer.keyboard = true;
        this.beginCharge();
      } else if (!down && this.pointer.keyboard) {
        this.pointer.down = false;
        this.releaseCharge();
      }
    }
  }

  private beginCharge(): void {
    if (this.goat.airborne || this.goat.charging || store.cameraMode === 'orbit') return;
    this.goat.startCharge();
    this.audio.startHum();
  }

  private releaseCharge(): void {
    this.audio.stopHum();
    if (!this.goat.charging) return;
    const charge = this.goat.charge;
    if (this.pointer.keyboard) this.aim.set(this.goat.pos.x, this.goat.pos.y + 8, GOAT_Z);
    const res = this.goat.release(this.aim);
    if (res === 'launch') {
      this.audio.whoosh(charge);
      store.setCombo(0);
      this.launches++;
      if (this.launches === 1) {
        this.hud.setHint(true, 'Chạm cây mai, cổng Tam Quan hoặc Dê Ngọc để khám phá', false);
        window.setTimeout(() => {
          if (this.launches <= 2) this.hud.setHint(false);
        }, 4500);
      } else if (this.launches >= 3) this.hud.setHint(false);
    } else if (res === 'hop') {
      // quick tap on empty space: droplet ripple on the lake where the player tapped
      this.raycaster.setFromCamera(this.pointer.ndc, this.camera);
      if (this.raycaster.ray.intersectPlane(this.lakePlane, tmpV)) {
        this.world.spawnRipple(tmpV.x, tmpV.z, 0.8);
        this.world.spawnRing(tmpV.setY(LAKE_Y + 0.02), 1.8, '#b7f0ff');
      }
      this.audio.droplet(0, 0.18);
    }
  }

  /* ── hotspots, lì xì, wish lanterns ── */

  /** Returns true if the tap hit something interactive (wish lantern, lì xì, tree, gate, goat). */
  private handleTap(): boolean {
    if (!this.interactive()) return false;
    this.raycaster.setFromCamera(this.pointer.ndc, this.camera);
    const wl = this.skyLanterns.pick(this.raycaster.ray);
    if (wl) {
      this.tip = wl;
      this.tipTimer = 3.5;
      return true;
    }
    const hit = this.hotspots.pick(this.pointer.ndc, this.camera);
    if (!hit) return false;
    if (hit.kind === 'lixi') {
      this.collectLiXi(hit.index);
      return true;
    }
    if (hit.kind === 'tree') this.onTreeTap();
    else if (hit.kind === 'gate') this.onGateTap();
    else {
      if (store.state === 'PLAYING' && store.cameraMode === 'play') this.goat.tapHop();
      this.audio.bleat();
    }
    if (store.discover(hit.kind)) this.hud.toast(DISCOVERY_TOAST[hit.kind]);
    return true;
  }

  private canopyWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.world.treeGroup.localToWorld(out.set(0.05, 2.3, 0));
  }

  private gateWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.world.gateGroup.localToWorld(out.set(0, 0.9, 0.3));
  }

  private onTreeTap(): void {
    if (this.treeCooldown > 0) return;
    this.treeCooldown = TREE_COOLDOWN;
    this.world.shakeTree(2.6);
    const c = this.canopyWorld(tmpV3);
    this.particles.petalShower(c, 50);
    this.audio.rustle();
    this.hotspots.dropLiXi(c, this.world.islandTopY());
  }

  private onGateTap(): void {
    if (this.gateCooldown > 0) return;
    this.gateCooldown = 1.4;
    this.world.flareGate();
    this.hotspots.releaseButterflies(this.gateWorld(tmpV3), 14);
    this.audio.gateChime();
  }

  /**
   * Lì xì is a small lucky bonus (số đẹp), not a wish: wishes come only from lanterns,
   * so tapping the tree can never out-earn the core headbutt loop.
   */
  private collectLiXi(index: number): void {
    const pos = this.hotspots.collect(index);
    if (!pos) return;
    // Dần "Hổ Vận" doubles the 888 jackpot chance in Rước Xuân
    const jackpot = Math.random() < 0.06 * (store.mode === 'parade' ? combinedBuffs(store.recruited).jackpot : 1);
    const amount = jackpot ? 888 : LIXI_AMOUNTS[Math.floor(Math.random() * LIXI_AMOUNTS.length)];
    this.particles.sparkle(pos, jackpot ? 60 : 26);
    this.audio.coin();
    if (jackpot) this.audio.bell(2093, 0.15, 0.07);
    store.addScore(amount);
    const s = this.toScreen(pos);
    if (s) this.hud.showCallout(`Lì xì +${amount}`, s.x, s.y - 20, jackpot ? 'hot' : 'lixi');
  }

  private releaseWishLantern(text: string, author: string): void {
    const clean = sanitizeText(text, WISH_LANTERN_MAX_CHARS);
    if (!clean || store.state === 'INTRO_REFLECTION') return;
    const w: WishLantern = {
      id: `w${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`,
      text: clean,
      author: sanitizeText(author, LIMITS.name),
      seed: Math.floor(Math.random() * 1e9),
      t: Date.now(),
    };
    store.addWishLantern(w);
    this.skyLanterns.addUser(w, this.gateWorld(tmpV3));
    this.audio.releaseLantern();
    this.hud.toast('Đèn ước đã bay lên — rê chuột hoặc chạm vào đèn để đọc lại.');
  }

  private toggleCamera(): void {
    if (!this.interactive() && store.state !== 'SHARE_MODAL') return;
    if (store.cameraMode === 'orbit') {
      store.setCameraMode('play');
      return;
    }
    this.cancelPress();
    // start the orbit from wherever the camera is now, so the switch is seamless
    tmpV.copy(this.camPos).sub(store.mode === 'parade' ? ORBIT_TARGET_PARADE : ORBIT_TARGET);
    const r = tmpV.length();
    this.orbit.radius = this.orbit.tRadius = clamp(store.mode === 'parade' ? Math.max(r, 24) : r, 8, this.orbitMax());
    this.orbit.theta = this.orbit.tTheta = Math.atan2(tmpV.x, tmpV.z);
    this.orbit.phi = this.orbit.tPhi = clamp(Math.acos(clamp(tmpV.y / r, -1, 1)), 0.3, 1.58);
    store.setCameraMode('orbit');
  }

  private toScreen(v: THREE.Vector3): { x: number; y: number } | null {
    tmpV2.copy(v).project(this.camera);
    if (tmpV2.z > 1) return null;
    return { x: ((tmpV2.x + 1) / 2) * window.innerWidth, y: ((1 - tmpV2.y) / 2) * window.innerHeight };
  }

  /* ── state flow ── */

  private startReveal(): void {
    if (!store.transition('REVEAL_RISE')) return;
    this.audio.unlock();
    this.hud.hideIntro();
    this.lanterns.layout(this.zone);
    this.lanterns.setIgnite(0);
    // the eight lộc lanterns light up in both modes; in Rước Xuân they float away once play begins
    this.lanterns.group.visible = true;
    this.revealed = true;
    if (store.mode === 'parade') this.arch.setVisible(true);
    this.revealFlags = { splash: false, chord: false, lanterns: 0 };
  }

  private updateReveal(): void {
    const t = store.stateTime;
    // 1) glowing droplet falls into the lake
    if (t < 0.55) {
      const k = t / 0.55;
      this.world.setDrop(true, lerp(LAKE_Y + 14, LAKE_Y, k * k));
    } else if (!this.revealFlags.splash) {
      this.revealFlags.splash = true;
      this.world.setDrop(false);
      this.world.spawnRipple(0, 0.6, 1.6);
      this.world.spawnRing(tmpV.set(0, LAKE_Y + 0.03, 0.6), 5, '#f6c85f');
      this.particles.burst(tmpV.set(0, LAKE_Y + 0.2, 0.6), 'celestial');
      this.audio.droplet(0, 0.32);
      this.shake = 0.08;
    }
    // 2) island, gate, tree and goat rise (easeOutBack)
    const rise = clamp((t - 0.6) / 1.7, 0, 1);
    this.world.setRiseOffset(ISLAND_SUBMERGED_Y * (1 - easeOutBack(rise, 1.2)));
    if (t > 0.95 && !this.revealFlags.chord) {
      this.revealFlags.chord = true;
      this.audio.revealChord();
    }
    // 3) waterfall, gate lanterns and flying lanterns ignite in sequence
    const wf = clamp((t - 1.3) / 1.3, 0, 1);
    this.world.setWaterfallReveal(wf);
    this.particles.fallReveal = wf;
    this.world.setGateGlow(clamp((t - 1.6) / 0.8, 0, 1));
    const ig = clamp((t - 1.5) / 1.2, 0, 1);
    this.lanterns.setIgnite(ig);
    const lit = Math.floor(ig * 7);
    while (this.revealFlags.lanterns < lit) {
      this.revealFlags.lanterns++;
      this.audio.pluck(PENTATONIC[this.revealFlags.lanterns % PENTATONIC.length] * 2, 0, 0.06, 0.9);
    }
    if (t >= REVEAL_DURATION) {
      this.world.setRiseOffset(0);
      this.world.setWaterfallReveal(1);
      this.particles.fallReveal = 1;
      this.world.setGateGlow(1);
      this.lanterns.setIgnite(1);
      store.transition('PLAYING');
      this.hud.setHudVisible(true);
      this.hud.setHint(true);
      this.audio.startPad();
      this.moodReady = true;
      this.hud.setPlayChrome(true);
      this.applyMode(store.mode);
      this.deliverGift();
    }
  }

  /** Recipient flow: the sender's wish rises from the lake as a golden lantern, then the lì xì opens. */
  private deliverGift(): void {
    const g = store.gift;
    if (!g || this.giftShown) return;
    this.giftShown = true;
    store.addReceivedGift(g);
    this.hud.setLanternLog(store.wishLanterns, store.giftsReceived);
    this.skyLanterns.addUser({ id: 'gift', text: g.wish, author: g.from, seed: 2027, t: 0 }, tmpV.set(0.6, LAKE_Y + 0.2, 2.2), true);
    this.world.spawnRipple(0.6, 2.2, 1.0);
    this.world.spawnRing(tmpV.set(0.6, LAKE_Y + 0.03, 2.2), 3, '#f6c85f');
    this.audio.releaseLantern();
    this.hud.setGoal(g.score > 0 ? g.score : null, g.from);
    window.setTimeout(() => this.hud.showEnvelope(g), 1100);
  }

  private checkGoal(score: number): void {
    const g = store.gift;
    if (!g || g.score <= 0 || this.goalBeaten || score <= g.score) return;
    this.goalBeaten = true;
    this.hud.markGoalBeaten();
    this.audio.tierUp(5);
    this.hud.toast(`Bạn đã vượt ${g.score.toLocaleString('vi-VN')} Lộc của ${g.from || 'người gửi'}! Gửi lại thử thách nào`, 4200);
  }

  private onLanternHit(l: Lantern): void {
    const celestial = l.kind === 'celestial';
    this.lanterns.pop(l);
    this.hitstop = 0.06;
    this.fovPunch = 4;
    this.shake = Math.max(this.shake, celestial ? 0.2 : 0.13);
    this.particles.burst(l.pos, l.kind);
    this.slashes.spawn(l.pos, this.camera, celestial ? PALETTE.celestial : PALETTE.gold);
    this.world.spawnRipple(l.pos.x, l.pos.z, celestial ? 0.9 : 0.55);
    this.audio.lanternChime(store.combo, celestial);
    const combo = store.combo + 1;
    store.setCombo(combo);
    if (combo >= 2) {
      const s = this.toScreen(l.pos);
      if (s) this.hud.showComboCallout(combo, s.x, s.y - 30);
      if (this.koi.leap()) this.audio.koiLeap();
    }
    this.goat.bump();
    store.addScore(celestial ? 150 : 100);
    const fortune = pickFortune(celestial ? 'celestial' : 'normal', store.unlocked);
    store.unlock(fortune);
    this.hud.showWish(fortune);
    if (celestial && store.drops < DROPS_TARGET) {
      store.setDrops(store.drops + 1);
      if (store.drops >= DROPS_TARGET) this.climaxPending = 0.8;
    }
  }

  private onGoatLand(pos: THREE.Vector3, impact: number): void {
    this.world.spawnRing(tmpV2.set(pos.x, pos.y + 0.03, pos.z), 1.1 + Math.min(impact, 16) * 0.06);
    this.world.spawnRipple(pos.x, pos.z, clamp(impact / 14, 0.25, 0.9));
    this.particles.landingPuff(pos, impact);
    this.audio.land(impact);
    if (impact > 9) this.shake = Math.max(this.shake, 0.06);
    store.setCombo(0);
    if (store.state === 'CLIMAX_FINALE' && this.climaxKind === 'parade') this.finale.onLand(pos);
  }

  /**
   * Finale: the goat leaps, the camera follows it up then pulls back to reveal fireworks that
   * morph into the caption (the recipient's name on gift links), every sky lantern lifts at once,
   * the chrome fades out and the original finale tune plays.
   */
  private startClimax(lines?: string[], line?: string, kind: 'classic' | 'parade' = 'classic'): void {
    if (!store.transition('CLIMAX_FINALE')) return;
    this.climaxKind = kind;
    this.hud.setClimaxVariant(kind);
    this.cancelPress();
    const g = store.gift;
    const portrait = this.camera.aspect < 0.9;
    const caption = lines ?? (g?.to ? [g.to.toLocaleUpperCase('vi'), 'XUÂN 2027'] : defaultClimaxLines(portrait));
    if (caption.length > 1) this.particles.setClimaxText(caption, portrait ? 6.2 : 6.0, portrait ? 3.0 : 2.5);
    else this.particles.setClimaxText(caption, 6.6, 1.6);
    this.hud.setClimaxLine(
      line ?? (g?.to ? `${g.from || 'Người thương'} chúc ${g.to} một năm Đinh Mùi rực rỡ!` : 'Tám giọt Thiên Hà đã về — Xuân Đinh Mùi rạng rỡ!'),
    );
    this.lanterns.setSuspended(true);
    this.particles.startClimax();
    this.audio.climax(CLIMAX_BURST_DELAYS, 0.5);
    this.audio.duck(true);
    this.hud.hideWish();
    this.hud.setHint(false);
    this.hud.setCinematic(true);
    this.hud.flash('white');
    if (kind === 'classic') this.goat.superLeap();
    this.goat.uniforms.uRimBase.value = 0.95;
    this.skyLanterns.setSurge(1);
    this.atmosphere.setFocus(1);
    this.hitstop = 0.12;
    this.shake = 0.18;
    this.climaxButtons = false;
    this.climaxLocked = false;
  }

  /**
   * Đại Hội Đinh Mùi 2027: Dê Ngọc glides onto the dais before Cổng Tam Quan, the eleven companions
   * fly into a bowing golden horseshoe arc, the reverse waterfall erupts into fireworks and the
   * particle morph forms the twin horns around "ĐINH MÙI 2027".
   */
  private startParadeFinale(): void {
    if (store.state !== 'PLAYING' || !this.paradeEntered || !this.parade.allRecruited) return;
    this.parade.beginFinale();
    this.zodiacs.formArc(DAIS.x, DAIS.z, this.world.islandTopY() + 0.1);
    this.arch.setDais(true);
    this.startClimax(defaultClimaxLines(this.camera.aspect < 0.9), 'Đoàn Rước 12/12 — Đại Hội Đinh Mùi 2027!', 'parade');
    // startClimax() changed the state, which TypeScript's narrowing above cannot see
    if ((store.state as string) !== 'CLIMAX_FINALE') return;
    this.audio.paradeCascade();
    this.finale.begin(this.time);
    if (store.awardBadge12()) {
      this.hud.setRecruited(store.recruited, true);
      window.setTimeout(() => this.hud.toast('Huy hiệu mới: Đoàn Rước 12/12', 3600), 6800);
    }
  }

  private endClimaxFx(): void {
    this.audio.duck(false);
    this.hud.setCinematic(false);
    this.skyLanterns.setSurge(0);
    this.atmosphere.setFocus(0);
    this.goat.uniforms.uRimBase.value = 0.42;
  }

  private continuePlay(): void {
    this.hud.setClimaxActions(false);
    this.climaxButtons = false;
    store.setDrops(0);
    this.particles.endClimax();
    this.lanterns.setSuspended(false);
    this.endClimaxFx();
    this.finale.reset();
    if (this.climaxKind === 'parade') {
      this.zodiacs.releaseArc();
      this.arch.setDais(false);
    }
    store.transition('PLAYING');
    if (this.climaxKind === 'parade') this.parade.endFinale();
    if (!this.springMorning) {
      this.springMorning = true;
      this.hud.toast('Bình minh Mùng Một — hái lộc tiếp nào!', 3200);
    }
  }

  /** Real-time Giao Thừa: the moment arrives while the page is open. */
  private celebrateGiaoThua(): void {
    this.giaoThuaUntil = this.time + 24;
    this.audio.gong(0, 0.2);
    this.hud.flash('white');
    this.shake = 0.25;
    this.hud.showCountdownBig('Chúc Mừng Năm Mới!', true);
    this.cdBigUntil = this.time + 3.2;
    if (store.state === 'PLAYING') {
      store.setDrops(DROPS_TARGET);
      this.climaxPending = -1;
      this.startClimax(['CHÚC MỪNG', 'NĂM MỚI'], 'Giao Thừa Đinh Mùi — Chúc Mừng Năm Mới!');
    } else {
      // intro, share modal or an ongoing finale: a sky full of fireworks instead
      for (let i = 0; i < 14; i++) this.burstQueue.push(this.time + i * 0.35 + Math.random() * 0.2);
    }
  }

  /** Mood is part of the story: night → Giao Thừa (≥ 4 drops, finale) → dawn of Mùng 1 after the first finale. */
  private updateMood(climaxView: boolean): void {
    let mood: Atmosphere = this.springMorning ? 'dawn' : 'night';
    if ((!this.springMorning && this.progress() >= 4) || climaxView || this.time < this.giaoThuaUntil) mood = 'newyear';
    if (store.state === 'INTRO_REFLECTION' || store.state === 'REVEAL_RISE') mood = 'night';
    store.setAtmosphere(mood);
  }

  private updateCountdown(dt: number): void {
    // fireworks queued by celebrateGiaoThua outside of play
    while (this.burstQueue.length && this.burstQueue[0] <= this.time) {
      this.burstQueue.shift();
      this.particles.skyBurst(tmpV.set((Math.random() * 2 - 1) * 9, ISLAND_TOP + 6 + Math.random() * 6, -4 - Math.random() * 6), Math.floor(Math.random() * 4));
      this.audio.fireworkThump();
    }
    if (this.cdBigUntil > 0 && this.time > this.cdBigUntil) {
      this.cdBigUntil = 0;
      this.hud.showCountdownBig(null);
    }
    this.cdTimer -= dt;
    const clock = tetClock();
    const rem = clock.remaining;
    // last ten seconds: big digits + drum ticks (checked every frame for tight timing)
    if (rem > 0 && rem <= 10_000) {
      const n = Math.ceil(rem / 1000);
      if (n !== this.cdLast) {
        this.cdLast = n;
        this.hud.showCountdownBig(String(n), n <= 3);
        this.audio.tick(n <= 3);
      }
    } else if (this.cdLast !== Infinity && rem <= 0 && this.cdLast > 0) {
      this.cdLast = 0;
      this.celebrateGiaoThua();
    }
    if (this.cdTimer > 0) return;
    this.cdTimer = 0.25;
    if (store.state === 'INTRO_REFLECTION') this.hud.setIntroCountdown(tetLine(clock));
    this.hud.setCountdownChip(clock.phase === 'before' ? formatCompact(rem) : null);
  }

  /** World progress on the 0..8 evolution scale: drops in Húc Đèn, recruited companions in Rước Xuân. */
  private progress(): number {
    if (store.mode === 'classic') return store.drops;
    if (store.state === 'CLIMAX_FINALE' && this.climaxKind === 'parade') return 8;
    return Math.min(7.9, (store.recruited.length * 8) / ZODIACS.length);
  }

  private setMode(m: GameMode): void {
    if (m === store.mode) return;
    if (store.state !== 'PLAYING') {
      this.hud.toast('Đổi chế độ sau khi màn hiện tại kết thúc nhé');
      return;
    }
    if (store.cameraMode === 'orbit') store.setCameraMode('play');
    store.setMode(m);
    this.hud.toast(m === 'parade' ? 'Rước Xuân — dẫn Dê Ngọc đi gặp 11 con giáp' : 'Húc Đèn — giữ lấy đà, thả để húc lồng đèn');
  }

  /** Switches to Rước Xuân if needed; false while a finale / modal blocks it. */
  private ensureParade(): boolean {
    if (store.mode !== 'parade') this.setMode('parade');
    return store.mode === 'parade' && this.paradeEntered;
  }

  /** Applies a mode to the world: archipelago + companions for Rước Xuân, the lantern field for Húc Đèn. */
  private applyMode(m: GameMode): void {
    this.hud.setMode(m);
    this.skyLanterns.setLayout(m);
    if (m === 'parade') {
      this.climaxPending = -1;
      this.cancelPress();
      if (this.lanterns.group.visible && this.lanterns.anyVisible && store.state === 'PLAYING') {
        // the freshly lit lộc lanterns float up into the night instead of vanishing
        this.lanterns.release();
        this.lanternsLeaving = true;
        this.audio.releaseLantern();
      } else {
        this.lanterns.group.visible = false;
      }
      this.arch.setVisible(this.revealed);
      if (store.state === 'PLAYING' && !this.paradeEntered) {
        this.parade.enter();
        this.paradeEntered = true;
        this.zodiacs.setVisible(true);
      }
    } else {
      if (this.paradeEntered) {
        this.parade.exit();
        this.paradeEntered = false;
      }
      this.zodiacs.setVisible(false);
      this.arch.setVisible(false);
      this.arch.setBeacon(false);
      this.lanternsLeaving = false;
      this.lanterns.setSuspended(false);
      this.lanterns.group.visible = true;
      this.goat.airborne = false;
      this.goat.vel.set(0, 0, 0);
      this.goat.pos.set(0, this.world.islandTopY() + 0.1, GOAT_Z);
      this.hud.setBuffChips([]);
      if (store.state === 'PLAYING') this.hud.setHint(true, CLASSIC_HINT, true);
    }
    this.hud.setDrops(store.drops);
  }

  private openShare(wishId?: string): void {
    if (!store.transition('SHARE_MODAL')) return;
    this.cancelPress();
    this.hud.setCinematic(false);
    this.share.prepare();
    const unlocked = this.unlockedFortunes();
    this.hud.setUnlocked(unlocked);
    this.hud.openShare({
      from: store.gift?.to ?? '',
      to: store.gift?.from ?? '',
      wish: '',
      title: '',
      theme: store.theme,
      score: store.score,
      chu: '',
      canNative: canShareNative(),
      wishId: wishId ?? unlocked[unlocked.length - 1]?.id ?? FORTUNES[0].id,
    });
  }

  private closeShare(): void {
    this.hud.closeShare();
    this.share.release();
    store.transition(store.returnState);
  }

  /* ── framing ── */

  private computeFraming(): void {
    const aspect = this.camera.aspect;
    const portrait = clamp((1.0 - aspect) / 0.55, 0, 1);

    // gameplay: island + reachable lantern arc; on portrait the island sits higher so the
    // bottom dock and wish bar never cover its tip
    const play = this.framing.play;
    play.fov = lerp(42, 54, portrait);
    const tanP = Math.tan(THREE.MathUtils.degToRad(play.fov / 2));
    const halfH = 6.9;
    const halfW = lerp(6.8, 4.15, portrait);
    const dPlay = Math.max(halfH / tanP, halfW / (tanP * aspect));
    play.target.set(0, ISLAND_TOP + lerp(3.0, 1.1, portrait), 0);
    play.pos.copy(play.target).addScaledVector(CAM_DIR, dPlay);

    // lantern zone follows the visible width at the gameplay plane (and stays below the top bar on portrait)
    const planeDist = dPlay * CAM_DIR.z - GOAT_Z;
    const visibleHalfW = planeDist * tanP * aspect;
    this.zone.halfW = clamp(visibleHalfW - 0.9, 2.5, 5.8);
    this.zone.yMax = lerp(LANTERN_Y_MAX, ISLAND_TOP + 7.0, portrait);
    this.goat.halfWidth = this.zone.halfW + 0.4;

    // intro: low over the mirror lake, looking toward the horizon
    const intro = this.framing.intro;
    intro.fov = lerp(45, 58, portrait);
    intro.pos.set(0, LAKE_Y + 1.3, dPlay * 0.85);
    intro.target.set(0, LAKE_Y + 3.6, -18);

    // climax: sky formation (scaled down on portrait) + island
    const formScale = clamp(aspect / 0.85, 0.5, 1);
    this.particles.setFormScale(formScale);
    this.koi.setFormScale(formScale);
    const climax = this.framing.climax;
    climax.fov = lerp(46, 56, portrait);
    const tanC = Math.tan(THREE.MathUtils.degToRad(climax.fov / 2));
    // extra headroom on portrait keeps the caption clear of the top bar once the chrome returns
    const top = CLIMAX_CENTER_Y + 2.9 * formScale + 0.6 + portrait * 1.6;
    const bottom = ISLAND_TOP - 2.6;
    const cHalfH = (top - bottom) / 2 + 0.5;
    const cHalfW = 7.3 * formScale + 0.7;
    this.climaxFit.halfW = cHalfW;
    this.climaxFit.halfH = cHalfH;
    const dClimax = Math.max(cHalfH / tanC, cHalfW / (tanC * aspect));
    climax.target.set(0, (top + bottom) / 2, CLIMAX_CENTER_Z * 0.5);
    climax.pos.copy(climax.target).addScaledVector(CAM_DIR, dClimax);
  }

  private onResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
    this.sizeBloom(w, h, pr);
    this.world.resize(w, h, pr);
    this.computeFraming();
    this.particles.setPointScale(h * pr, this.camera.fov);
  }

  private pixelRatio(): number {
    return Math.max(0.75, Math.min(window.devicePixelRatio || 1, 1.75) * this.perf.scale);
  }

  private trackPerformance(rawDt: number): void {
    const p = this.perf;
    if (document.hidden || rawDt > 0.25) return;
    p.frames++;
    p.elapsed += rawDt;
    if (p.elapsed < 2.5) return;
    p.fps = p.frames / p.elapsed;
    p.frames = 0;
    p.elapsed = 0;
    if (p.settled) return;
    if (p.fps < 48 && this.effectiveQuality === 'high') {
      this.setEffectiveQuality('smooth', true); // first rung: Mượt
    } else if (p.fps < 48 && this.pixelRatio() > 0.76) {
      p.scale = Math.max(0.5, p.scale * (p.fps < 32 ? 0.72 : 0.85));
      this.onResize();
    } else if (p.fps >= 55) {
      p.settled = true;
    }
  }

  private updateCamera(dt: number): void {
    const st = store.state;
    let f: Framing;
    const desiredPos = tmpV;
    const desiredTarget = tmpV2;
    let fov: number;
    const orbiting = store.cameraMode === 'orbit' && (st === 'PLAYING' || st === 'CLIMAX_FINALE' || st === 'SHARE_MODAL');
    if (st === 'INTRO_REFLECTION') {
      f = this.framing.intro;
      desiredPos.copy(f.pos);
      desiredTarget.copy(f.target);
      fov = f.fov;
    } else if (st === 'REVEAL_RISE') {
      const k = easeInOutCubic(clamp((store.stateTime - 0.35) / (REVEAL_DURATION - 0.35), 0, 1));
      const a = this.framing.intro;
      const b = this.framing.play;
      desiredPos.lerpVectors(a.pos, b.pos, k);
      desiredTarget.lerpVectors(a.target, b.target, k);
      fov = lerp(a.fov, b.fov, k);
    } else if (orbiting) {
      const o = this.orbit;
      o.theta = damp(o.theta, o.tTheta, 6, dt);
      o.phi = damp(o.phi, o.tPhi, 6, dt);
      o.radius = damp(o.radius, o.tRadius, 6, dt);
      if (!o.dragging && this.touches.size === 0) o.tTheta += dt * 0.06; // slow showcase drift
      desiredTarget.copy(store.mode === 'parade' ? ORBIT_TARGET_PARADE : ORBIT_TARGET);
      if (st !== 'PLAYING') desiredTarget.y += 2.5;
      desiredPos.setFromSphericalCoords(o.radius, o.phi, o.theta).add(desiredTarget);
      fov = 46;
    } else if (this.paradeEntered && (st === 'PLAYING' || (st === 'SHARE_MODAL' && store.returnState === 'PLAYING'))) {
      const pose = this.parade.cameraPose(dt, this.camera.aspect);
      desiredPos.copy(pose.pos);
      desiredTarget.copy(pose.target);
      fov = pose.fov;
    } else if (st === 'CLIMAX_FINALE') {
      // follow the goat's leap up close, then pull back to the full sky formation
      const c = this.framing.climax;
      const k = easeInOutCubic(clamp((store.stateTime - CLIMAX_PULLBACK_START) / CLIMAX_PULLBACK_TIME, 0, 1));
      tmpV3.set(this.goat.pos.x * 0.6, this.goat.pos.y + 1.5, this.goat.pos.z);
      desiredTarget.lerpVectors(tmpV3, c.target, k);
      desiredPos.copy(tmpV3).addScaledVector(CAM_DIR, 9).lerp(c.pos, k);
      fov = lerp(40, c.fov, k);
    } else {
      const climaxView = st === 'SHARE_MODAL' && store.returnState === 'CLIMAX_FINALE';
      f = climaxView ? this.framing.climax : this.framing.play;
      desiredPos.copy(f.pos);
      desiredTarget.copy(f.target);
      fov = f.fov;
    }
    const following = this.paradeEntered && st !== 'CLIMAX_FINALE';
    if (!orbiting && !following) {
      // subtle pointer / tilt parallax
      const px = this.tilt.active ? this.tilt.x : this.pointer.ndc.x;
      const py = this.tilt.active ? -this.tilt.y : this.pointer.ndc.y;
      this.parallax.x = damp(this.parallax.x, px, 2.5, dt);
      this.parallax.y = damp(this.parallax.y, py, 2.5, dt);
      desiredPos.x += this.parallax.x * 0.9;
      desiredPos.y += this.parallax.y * 0.45;
    }

    const snap = st === 'REVEAL_RISE' || st === 'INTRO_REFLECTION';
    const lambda = snap ? 8 : orbiting ? 7 : st === 'CLIMAX_FINALE' ? 3.6 : following ? 3.4 : 2.2;
    this.camPos.x = damp(this.camPos.x, desiredPos.x, lambda, dt);
    this.camPos.y = damp(this.camPos.y, desiredPos.y, lambda, dt);
    this.camPos.z = damp(this.camPos.z, desiredPos.z, lambda, dt);
    this.camTarget.x = damp(this.camTarget.x, desiredTarget.x, lambda, dt);
    this.camTarget.y = damp(this.camTarget.y, desiredTarget.y, lambda, dt);
    this.camTarget.z = damp(this.camTarget.z, desiredTarget.z, lambda, dt);
    this.camFov = damp(this.camFov, fov, lambda, dt);
    this.fovPunch *= Math.exp(-dt * 7);
    const fovNow = this.camFov + this.fovPunch;

    this.camera.position.copy(this.camPos);
    if (this.shake > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 12);
    }
    this.camera.lookAt(this.camTarget);
    if (Math.abs(this.camera.fov - fovNow) > 1e-4) {
      this.camera.fov = fovNow;
      this.camera.updateProjectionMatrix();
      this.particles.setPointScale(this.renderer.domElement.height, fovNow);
    }
  }

  /* ── loop ── */

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const rawDt = (now - this.last) / 1000;
      this.last = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      this.trackPerformance(rawDt);
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private frame(dt: number): void {
    let simDt = dt;
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      simDt = 0;
    }
    this.time += simDt;
    store.stateTime += dt;
    const st = store.state;
    if (st === 'PLAYING') this.playClock += dt;
    this.treeCooldown -= dt;
    this.gateCooldown -= dt;
    const orbiting = store.cameraMode === 'orbit';

    // aim + look targets from the pointer
    this.raycaster.setFromCamera(this.pointer.ndc, this.camera);
    if (!this.pointer.keyboard) {
      this.raycaster.ray.intersectPlane(this.gamePlane, this.aim);
      this.raycaster.ray.intersectPlane(this.lookPlane, this.look);
    }

    if (st === 'REVEAL_RISE') this.updateReveal();

    const classic = store.mode === 'classic';
    if (st === 'PLAYING') {
      if (classic && this.pointer.down && !this.goat.airborne && !this.goat.charging && !orbiting) this.beginCharge();
      this.goat.steerX = classic && this.goat.airborne && this.pointer.down && !this.pointer.keyboard ? this.aim.x : null;
      if (this.goat.airborne && classic) {
        const hit = this.lanterns.checkHit(this.goat.centerWorld(tmpV), GOAT_RADIUS);
        if (hit) this.onLanternHit(hit);
      } else if (!this.goat.airborne) {
        const env = this.hotspots.nearGoat(this.goat.pos);
        if (env >= 0) this.collectLiXi(env);
      }
      if (this.climaxPending > 0) {
        this.climaxPending -= dt;
        if (this.climaxPending <= 0) this.startClimax();
      }
    } else {
      this.goat.steerX = null;
    }

    if (st === 'CLIMAX_FINALE' && !this.climaxLocked && store.stateTime >= CLIMAX_LOCK_IN) {
      this.climaxLocked = true;
      this.hud.flash('gold');
      this.shake = Math.max(this.shake, 0.1);
    }
    if (st === 'CLIMAX_FINALE' && !this.climaxButtons && store.stateTime >= CLIMAX_BUTTON_DELAY) {
      this.climaxButtons = true;
      this.hud.setCinematic(false);
      this.hud.setClimaxActions(true);
    }

    // world evolution (0..8 drops), smoothed so every drop visibly transforms the diorama
    const climaxView = st === 'CLIMAX_FINALE' || (st === 'SHARE_MODAL' && store.returnState === 'CLIMAX_FINALE');
    this.updateMood(climaxView);
    this.updateCountdown(dt);
    if (this.bloom) {
      // bloom swells with the fireworks, settles while the caption holds
      const t = store.stateTime;
      const target = st === 'CLIMAX_FINALE' ? (t < 2.6 ? 0.52 : t < 6 ? 0.4 : 0.3) : BLOOM_BASE;
      this.bloom.strength = damp(this.bloom.strength, target, 3, dt);
    }
    this.evolution = damp(this.evolution, this.progress(), 1.4, dt);
    const evo = this.evolution;
    this.world.setEvolution(evo);
    this.world.setGatePulse(climaxView ? 0.6 : smoothstep(6.4, 7.0, evo));
    this.world.setAstrolabeGlow(climaxView ? 1 : smoothstep(6.5, 8, evo) * 0.4);
    this.skyLanterns.setLevel(smoothstep(4.4, 5.9, evo));
    this.particles.fireflyLevel = (0.12 + 0.88 * smoothstep(0.4, 1.3, evo)) * this.atmosphere.fireflies;
    const tier = tierIndex(Math.floor(this.progress()));
    if (tier > this.lastTier && st === 'PLAYING') {
      this.audio.tierUp(tier);
      if (classic && store.drops === 7) this.audio.resonance();
    }
    this.lastTier = tier;

    // finale: fade the upper waterfall so the sky formation reads cleanly
    this.waterTopFade = damp(this.waterTopFade, climaxView ? 1 : 0, 1.5, dt);
    this.world.setWaterfallTopFade(this.waterTopFade);
    this.particles.fallTopFade = this.waterTopFade;

    // simulation
    this.atmosphere.update(dt, this.time, this.camera);
    this.renderer.toneMappingExposure = this.atmosphere.exposure;
    this.world.update(simDt, this.time);
    if (!this.goat.roam) this.goat.groundY = this.world.islandTopY() + 0.1;
    this.particles.islandY = this.world.islandTopY();
    if (this.paradeEntered) this.parade.update(simDt, this.time, st === 'PLAYING' && !orbiting && !this.overlayOpen);
    this.finale.update(this.time, st === 'CLIMAX_FINALE' && this.climaxKind === 'parade');
    const lookTarget = st === 'CLIMAX_FINALE' ? tmpV2.set(0, CLIMAX_CENTER_Y, CLIMAX_CENTER_Z + 6) : st === 'PLAYING' && !orbiting && classic ? this.look : null;
    this.goat.update(simDt, this.time, lookTarget);
    if (classic || this.lanternsLeaving || st === 'REVEAL_RISE') this.lanterns.update(simDt, this.time, this.zone);
    if (this.lanternsLeaving && !classic && !this.lanterns.anyVisible) {
      this.lanternsLeaving = false;
      this.lanterns.group.visible = false;
    }
    this.arch.update(dt, this.time, this.world.islandTopY() - ISLAND_TOP, this.paradeEntered ? this.goat.pos : null);
    this.zodiacs.update(simDt, this.time, this.camera, this.goat.pos, this.groundFn, st === 'CLIMAX_FINALE' && this.climaxKind === 'parade' ? store.stateTime : 0);
    this.koi.update(simDt, this.time, climaxView);
    this.skyLanterns.update(dt, this.time);
    this.slashes.update(dt);
    this.trail.update(simDt, this.goat.hornsWorld(tmpV3), this.goat.airborne && st === 'PLAYING', store.combo, this.camera);
    this.hotspots.update(simDt, this.time, this.camera, {
      active: st === 'PLAYING' && this.playClock < HOTSPOT_CUE_SECONDS && !orbiting,
      discovered: store.discovered,
      goat: tmpV.copy(this.goat.pos).add(tmpV2.set(0, 2.3, 0)),
      tree: this.canopyWorld(this.cueTree),
      gate: this.gateWorld(this.cueGate),
    });

    // charge feedback: spiral droplets + dotted trajectory preview
    if (this.goat.charging && st === 'PLAYING' && classic) {
      const aim = this.pointer.keyboard ? tmpV.set(this.goat.pos.x, this.goat.pos.y + 8, GOAT_Z) : this.aim;
      const n = this.goat.previewTrajectory(aim, Math.max(this.goat.charge, 0.15), this.trajBuf, 28);
      this.particles.setTrajectory(this.trajBuf, n, this.goat.charge, this.time);
      this.particles.setCharge(this.goat.hornsWorld(tmpV2), this.goat.charge, this.time);
    } else {
      this.particles.setTrajectory(null, 0, 0, this.time);
      this.particles.setCharge(null, 0, this.time);
    }
    this.particles.update(simDt, this.time);

    this.updateCamera(dt);
    this.updateTooltip(dt);
    this.renderFrame();
  }

  /** Hover (mouse) or tap (touch) a released wish lantern to read it. */
  private updateTooltip(dt: number): void {
    this.tipTimer -= dt;
    if (this.pointer.mouse && !this.pointer.down && !this.orbit.dragging && this.interactive()) {
      this.raycaster.setFromCamera(this.pointer.ndc, this.camera);
      const hit = this.skyLanterns.pick(this.raycaster.ray);
      if (hit) {
        this.tip = hit;
        this.tipTimer = 0.25;
      }
    }
    const s = this.tip && this.tipTimer > 0 ? this.toScreen(this.tip.position) : null;
    if (this.tip && s) this.hud.setTooltip({ text: this.tip.data.text, author: this.tip.data.author, x: s.x, y: s.y });
    else {
      this.tip = null;
      this.hud.setTooltip(null);
    }
  }

  dispose(): void {
    this.stop();
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    this.hud.dispose();
    this.audio.dispose();
    this.particles.dispose();
    this.lanterns.dispose();
    this.goat.dispose();
    this.koi.dispose();
    this.skyLanterns.dispose();
    this.hotspots.dispose();
    this.trail.dispose();
    this.slashes.dispose();
    this.atmosphere.dispose();
    this.zodiacs.dispose();
    this.arch.dispose();
    this.parade.dispose();
    this.world.dispose();
    this.envTex.dispose();
    this.bloom?.dispose();
    this.composer?.dispose();
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    this.renderer.dispose();
    store.clearHandlers();
  }
}

/* ────────────────────────────── bootstrap ────────────────────────────── */

function showFatal(root: HTMLElement, msg: string): void {
  const box = document.createElement('div');
  box.className = 'context-lost';
  const p = document.createElement('p');
  p.textContent = msg;
  box.appendChild(p);
  root.replaceChildren(box);
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
  const ui = document.getElementById('ui-root');
  if (!canvas || !ui) return;
  await waitForFonts(1800);
  let app: App;
  try {
    app = new App(canvas, ui);
  } catch (err) {
    console.error(err);
    document.getElementById('splash')?.remove();
    showFatal(ui, 'Thiết bị của bạn chưa hỗ trợ WebGL. Hãy thử trình duyệt khác để đón Xuân Đinh Mùi nhé!');
    return;
  }
  await app.warmUp();
  app.start();
  app.revealIntro();
  // Dev-only test hooks (window.__thienha): a separate chunk that production builds never include.
  if (import.meta.env.DEV) void import('./dev/devHooks').then((m) => m.installDevHooks(app));
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) app.dispose();
  });
  if (import.meta.hot) import.meta.hot.dispose(() => app.dispose());
}

void boot();
