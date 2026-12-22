import * as THREE from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ISLAND_TOP, GOAT_Z } from '../core/config';
import { store, type GiftPayload } from '../core/state';
import type { Goat } from '../scene/buildGoat';
import type { World } from '../scene/buildWorld';
import type { Hotspots } from '../scene/hotspots';
import type { Particles } from '../scene/particles';
import { getChu } from '../ui/calligraphy';
import type { Hud, ShareFormData } from '../ui/hud';
import {
  CARD_SHOT,
  LIMITS,
  buildShareUrl,
  canvasToPng,
  cardFileName,
  copyText,
  downloadBlob,
  downloadCard,
  renderCard,
  sanitizeText,
  shareNative,
} from '../ui/shareCard';

/** What the share flow needs from the App (renderer state it must borrow and restore). */
export interface ShareHost {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  goat: Goat;
  hotspots: Hotspots;
  particles: Particles;
  world: World;
  hud: Hud;
  composer(): EffectComposer | null;
  sizeBloom(w: number, h: number, pr: number): void;
  renderFrame(): void;
  /** Restores renderer, composer, bloom, reflection and camera to the window size. */
  onResize(): void;
  ground(x: number, z: number): number;
  paradeEntered(): boolean;
  /** Finale framing (sky formation target and half extents), from main's computeFraming. */
  climaxTarget(): THREE.Vector3;
  climaxFit(): { halfW: number; halfH: number };
}

/** Hero shot (share card, og:image): Dê Ngọc in front of Cổng Tam Quan, seen slightly from above. */
const HERO_DIR = new THREE.Vector3(0, 0.3, 1).normalize();
const HERO_TARGET = new THREE.Vector3(0, ISLAND_TOP + 1.35, 0.2);
const CAM_DIR = new THREE.Vector3(0, 0.16, 1).normalize();
const save = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), goat: new THREE.Vector3(), shadow: new THREE.Vector3() };
const target = new THREE.Vector3();

/**
 * Gieo Lộc share flow: hero shot, live PNG card preview (cached as a File so the native share sheet
 * runs without an await), PNG export, link copy and the Thiệp 12 Con Giáp. main keeps the FSM side
 * (open / close the modal); this module owns everything about producing and sending the card.
 */
export class ShareFlow {
  private shot: HTMLCanvasElement | null = null;
  private cache: { url: string; file: File } | null = null;
  private token = 0;

  constructor(private h: ShareHost) {}

  /** Modal opened: one beautiful hero frame for the card, whatever the camera was doing. */
  prepare(): void {
    this.shot = this.heroShot(CARD_SHOT.w, CARD_SHOT.h);
    this.cache = null;
  }

  release(): void {
    this.token++;
    this.shot = null;
    this.cache = null;
  }

  toPayload(d: ShareFormData): GiftPayload {
    return {
      from: sanitizeText(d.from, LIMITS.name),
      to: sanitizeText(d.to, LIMITS.name),
      wish: sanitizeText(d.wish, LIMITS.wish),
      title: sanitizeText(d.title, LIMITS.title),
      theme: d.theme,
      score: Math.max(0, Math.floor(d.score)),
      chu: getChu(d.chu) ? d.chu : '',
    };
  }

  url(d: ShareFormData): string {
    return buildShareUrl(this.toPayload(d));
  }

  /** Renders the card for the live preview and caches it as a PNG File for Web Share. */
  async preview(d: ShareFormData): Promise<void> {
    const token = ++this.token;
    const payload = this.toPayload(d);
    const url = buildShareUrl(payload);
    try {
      const shot = this.shot ?? this.heroShot(CARD_SHOT.w, CARD_SHOT.h);
      const card = await renderCard({ payload, url, shot });
      if (token !== this.token || !this.h.hud.shareOpen) return;
      this.h.hud.setSharePreview(card);
      const blob = await canvasToPng(card);
      if (token !== this.token) return;
      this.cache = { url, file: new File([blob], cardFileName(), { type: 'image/png' }) };
    } catch (err) {
      console.error(err);
      if (token === this.token) this.h.hud.setSharePreview(null);
    }
  }

  /** Native share sheet (Zalo, Messenger…) — called straight from the click so user activation holds. */
  async nativeShare(d: ShareFormData): Promise<void> {
    const payload = this.toPayload(d);
    const url = buildShareUrl(payload);
    const text = `${payload.from ? `${payload.from} gửi` : 'Gửi'} ${payload.to || 'bạn'} một bao lì xì Xuân Đinh Mùi 2027 — mở ra xem nhé!`;
    // the preview pipeline keeps a ready PNG; use it only if it matches (no await before share keeps user activation)
    const file = this.cache && this.cache.url === url ? this.cache.file : undefined;
    const res = await shareNative({ title: 'Thiệp Tết Đinh Mùi 2027', text, url, file });
    if (res === 'shared') this.h.hud.toast('Đã gửi lì xì Xuân!');
    else if (res === 'unsupported') await this.copyLink(d);
  }

  async copyLink(d: ShareFormData): Promise<void> {
    const ok = await copyText(this.url(d));
    this.h.hud.toast(ok ? 'Đã sao chép liên kết chúc Tết!' : 'Chưa sao chép được — hãy chọn liên kết và sao chép thủ công.');
  }

  async exportCard(d: ShareFormData): Promise<void> {
    const payload = this.toPayload(d);
    const url = buildShareUrl(payload);
    try {
      if (this.cache && this.cache.url === url) downloadBlob(this.cache.file, cardFileName());
      else await downloadCard({ payload, url, shot: this.shot ?? this.heroShot(CARD_SHOT.w, CARD_SHOT.h) });
      this.h.hud.toast('Đã tải thiệp PNG — gửi ngay cho người thương!');
    } catch (err) {
      console.error(err);
      this.h.hud.toast('Không tạo được thiệp, vui lòng thử lại.');
    }
  }

  async exportCard12(): Promise<void> {
    const payload: GiftPayload = {
      from: '',
      to: '',
      wish: 'Đoàn Rước 12 Con Giáp đã về — chúc Xuân Đinh Mùi vạn sự hanh thông!',
      title: 'Đại Hội Đinh Mùi 2027',
      theme: store.theme,
      score: store.score,
      chu: '',
    };
    try {
      await downloadCard({ payload, url: buildShareUrl(payload), stamp12: true, shot: this.heroShot(CARD_SHOT.w, CARD_SHOT.h) });
      this.h.hud.toast('Đã tải Thiệp 12 Con Giáp!');
    } catch (err) {
      console.error(err);
      this.h.hud.toast('Không tạo được thiệp, vui lòng thử lại.');
    }
  }

  /**
   * Hero shot at exactly w×h: the camera briefly moves to a composed pose (Dê Ngọc + Cổng Tam Quan, or
   * the full sky formation during a finale) and the renderer is resized to the output, so a portrait
   * phone still yields a sharp, well-framed landscape card. Discovery cues are hidden, Dê Ngọc poses on
   * the plaza if the parade is far away; everything is restored and the live frame re-rendered at once.
   */
  heroShot(w: number, hgt: number, opts: { shiftX?: number; hfov?: number; distScale?: number } = {}): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = hgt;
    const ctx = out.getContext('2d');
    if (!ctx) return out;
    const h = this.h;
    const cam = h.camera;
    const st = store.state;
    const climax = st === 'CLIMAX_FINALE' || (st === 'SHARE_MODAL' && store.returnState === 'CLIMAX_FINALE');
    const aOut = w / hgt;
    const tanH = Math.tan(THREE.MathUtils.degToRad(opts.hfov ?? (climax ? 58 : 52)) / 2);
    const tanCropV = tanH / aOut;
    let dist: number;
    let dir: THREE.Vector3;
    if (climax) {
      const fit = h.climaxFit();
      target.copy(h.climaxTarget());
      dist = Math.max(fit.halfW / tanH, fit.halfH / tanCropV);
      dir = CAM_DIR;
    } else {
      target.copy(HERO_TARGET);
      dist = Math.max(4.0 / tanH, 2.45 / tanCropV);
      dir = HERO_DIR;
    }
    save.pos.copy(cam.position);
    save.quat.copy(cam.quaternion);
    const fov0 = cam.fov;
    // shiftX slides the whole view sideways (og:image keeps the left side free for the title)
    target.x += opts.shiftX ?? 0;
    cam.position.copy(target).addScaledVector(dir, dist * (opts.distScale ?? 1));
    cam.lookAt(target);
    cam.aspect = aOut;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanCropV));
    cam.updateProjectionMatrix();
    h.renderer.setPixelRatio(1);
    h.renderer.setSize(w, hgt, false);
    const composer = h.composer();
    if (composer) {
      composer.setPixelRatio(1);
      composer.setSize(w, hgt);
    }
    h.sizeBloom(w, hgt, 1);
    h.world.resize(w, hgt, 1);
    h.particles.setPointScale(hgt, cam.fov);

    const g = h.goat;
    const yaw0 = g.root.rotation.y;
    const moveGoat = !climax && h.paradeEntered() && Math.hypot(g.pos.x, g.pos.z - GOAT_Z) > 1.2;
    save.goat.copy(g.root.position);
    save.shadow.copy(g.shadow.position);
    if (!climax) g.root.rotation.y = 0;
    const cuesVisible = h.hotspots.group.visible;
    h.hotspots.group.visible = false;
    if (moveGoat) {
      const gy = h.ground(0, GOAT_Z);
      g.root.position.set(0, gy, GOAT_Z);
      g.shadow.position.set(0, gy + 0.035, GOAT_Z);
    }

    h.renderFrame();
    ctx.drawImage(h.renderer.domElement, 0, 0, w, hgt);

    h.hotspots.group.visible = cuesVisible;
    g.root.rotation.y = yaw0;
    g.root.position.copy(save.goat);
    g.shadow.position.copy(save.shadow);
    cam.position.copy(save.pos);
    cam.quaternion.copy(save.quat);
    cam.fov = fov0;
    h.onResize();
    h.renderFrame();
    return out;
  }
}
