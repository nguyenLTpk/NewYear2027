import { DROPS_TARGET, WISH_LANTERN_MAX_CHARS, tierLabel } from '../core/config';
import type { CameraMode, GameMode, GiftPayload, ReceivedGift, Theme, WishLantern } from '../core/state';
import { ISLETS } from '../core/worldLayout';
import { CATEGORY_LABEL, FORTUNES, RELATIONS, type Fortune } from '../data/fortunes';
import { ACCESSORIES, type AccessoryId } from '../data/accessories';
import { RELATION_INFO, ZODIAC_ANIMALS, ZODIAC_BY_ID, ZODIAC_NAMES, ZODIAC_ORDER, isCompanion, type BuffChip, type CompanionId } from '../data/zodiacs';
import { drawEmblem } from '../scene/zodiacArt';
import { CHU, animateCalligraphy, drawCalligraphy, getChu, type ChuWord } from './calligraphy';
import { CompassRadar, EncounterUI } from './encounter';
import { LIMITS } from './shareCard';

export interface ShareFormData {
  from: string;
  to: string;
  wish: string;
  title: string;
  theme: Theme;
  /** Lộc score attached as a challenge (0 = none). */
  score: number;
  /** Attached calligraphy word id ('' = none). */
  chu: string;
}

export interface HudCallbacks {
  onStart(): void;
  onMusicToggle(): void;
  onSfxToggle(): void;
  onAccessoryBuy(id: AccessoryId): void;
  onAccessoryToggle(id: AccessoryId): void;
  onShareOpen(wishId?: string): void;
  onShareClose(): void;
  onContinue(): void;
  onCopyLink(data: ShareFormData): void;
  onExport(data: ShareFormData): void;
  onNativeShare(data: ShareFormData): void;
  onShareChange(data: ShareFormData): string;
  /** Debounced: re-render the PNG card preview for the current form. */
  onSharePreview(data: ShareFormData): void;
  onReload(): void;
  onCameraToggle(): void;
  onThemeToggle(): void;
  onReleaseLantern(text: string, author: string): void;
  onOverlay(open: boolean): void;
  onEnvelopeOpen(): void;
  onChuBrush(): void;
  onChuDownload(id: string): void;
  onModeChange(mode: GameMode): void;
  onMeet(): void;
  onRadarToggle(): void;
  onZodiacGo(id: CompanionId): void;
  onZodiacReplay(id: CompanionId): void;
  onCard12(): void;
  onChimeBeat(i: number, perfect: boolean, freq: number): void;
  onDuelTap(level: number, onBeat: boolean): void;
  onDuelBeat(i: number): void;
  onEncourage(): void;
}

const ICON = {
  soundOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V6l10-2v11.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="6.5" cy="17.5" r="2.6" fill="currentColor"/><circle cx="16.5" cy="15.5" r="2.6" fill="currentColor"/></svg>',
  musicOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V6l10-2v11.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" opacity=".45"/><circle cx="6.5" cy="17.5" r="2.6" fill="currentColor" opacity=".45"/><circle cx="16.5" cy="15.5" r="2.6" fill="currentColor" opacity=".45"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  gift: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="9" width="17" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M2.5 9h19M12 9v11" stroke="currentColor" stroke-width="1.7"/><path d="M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  drop: '<svg viewBox="0 0 20 26" aria-hidden="true"><path d="M10 1C6 7 2 11.5 2 16a8 8 0 0 0 16 0c0-4.5-4-9-8-15z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  orbit: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="9" ry="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M18 9.2l2.4-.3-.9 2.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  lantern: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7h8l1.5 4-1.5 7H8L6.5 11z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 4h4M12 18v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  vault: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="8" width="17" height="11.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 12h17M10 12v2.5h4V12" stroke="currentColor" stroke-width="1.6"/><path d="M6 8c0-2.5 2.7-4 6-4s6 1.5 6 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  brush: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5-8.5 8.5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M6 13c-2.5.5-3 3-3 6.5 3.5 0 6-.5 6.5-3" fill="currentColor"/></svg>',
  flower: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="12" cy="6.6" r="3.4"/><circle cx="17.1" cy="10.3" r="3.4"/><circle cx="15.2" cy="16.4" r="3.4"/><circle cx="8.8" cy="16.4" r="3.4"/><circle cx="6.9" cy="10.3" r="3.4"/></g><circle cx="12" cy="12" r="2.4" fill="#5a2a10"/></svg>',
};

const PRESETS = ['Cả nhà bình an, sum vầy', 'Tiền vào như nước sông Đà', 'Thi đâu đỗ đó, làm đâu thắng đó'];

const TEMPLATE = /* html */ `
  <div class="hud" data-hud>
    <header class="topbar" data-topbar hidden>
      <div class="chip score" aria-live="polite">
        <span class="chip-label">Lộc</span><span class="chip-value" data-score>0</span>
        <span class="combo-badge" data-combo hidden>×2</span>
        <span class="goal" data-goal hidden></span>
      </div>
      <div class="buff-chips" data-buffs aria-label="Phúc lợi đoàn rước"></div>
      <div class="chip drops" aria-label="Giọt Thiên Hà">
        <span class="pips" data-pips></span>
        <span class="chip-value small" data-drops>0/${DROPS_TARGET}</span>
        <span class="tier" data-tier>Nụ Xuân</span>
      </div>
      <div class="chip parade" data-parade hidden aria-label="Đoàn Rước">
        <span class="pd-label">Đoàn Rước</span><b class="pd-count" data-parade-count>1/12</b>
        <span class="pd-dots" data-parade-dots></span>
      </div>
      <div class="controls">
        <span class="cd-chip" data-cd-chip hidden title="Đếm ngược đến Giao Thừa Đinh Mùi"><span class="cd-k">Giao Thừa</span><b data-cd-chip-v></b></span>
        <button type="button" class="icon-btn" data-music aria-label="Nhạc nền" title="Nhạc nền"></button>
        <button type="button" class="icon-btn" data-sfx aria-label="Hiệu ứng âm thanh" title="Hiệu ứng âm thanh"></button>
        <button type="button" class="icon-btn gold" data-share-open aria-label="Gieo lộc gửi bạn">${ICON.gift}</button>
      </div>
    </header>

    <button type="button" class="radar-wrap" data-radar-wrap hidden aria-pressed="false" title="La Bàn 12 Cung — chạm để thu gọn / mở rộng"><canvas class="radar" data-radar width="168" height="168" aria-label="La Bàn 12 Cung"></canvas><span class="radar-label">La Bàn 12 Cung</span></button>

    <div class="mode-seg" data-mode-seg hidden role="radiogroup" aria-label="Chế độ chơi">
      <button type="button" data-mode="parade" role="radio">Rước Xuân</button>
      <button type="button" data-mode="classic" role="radio">Húc Đèn</button>
    </div>

    <button type="button" class="cta small meet" data-meet hidden><span data-meet-label>Gặp</span></button>
    <div class="stick" data-stick hidden><i data-stick-knob></i></div>

    <nav class="dock" data-dock hidden aria-label="Công cụ">
      <button type="button" class="dock-btn" data-camera><span class="di" data-camera-icon>${ICON.orbit}</span><span data-camera-label>Ngắm 360°</span></button>
      <button type="button" class="dock-btn" data-lantern-open><span class="di">${ICON.lantern}</span><span>Thả Đèn</span></button>
      <button type="button" class="dock-btn" data-vault-open><span class="di">${ICON.vault}</span><span>Tủ Lộc <b data-vault-count>0/${FORTUNES.length}</b></span></button>
      <button type="button" class="dock-btn compact theme-btn" data-theme-toggle title="Đổi hoa Tết"><span class="di">${ICON.flower}</span><span data-theme-label>Mai</span></button>
    </nav>

    <div class="hint" data-hint hidden><span class="hint-ring" aria-hidden="true"><i></i></span><span data-hint-text>Giữ để lấy đà · Thả để húc đèn</span></div>

    <div class="wish-wrap"><article class="wish" data-wish hidden aria-live="polite">
      <div class="wish-head"><span class="badge" data-wish-badge></span><span class="wish-cat" data-wish-cat></span></div>
      <h3 class="wish-title" data-wish-title></h3>
      <p class="wish-text" data-wish-text></p>
    </article></div>

    <div class="combo-layer" data-combo-layer></div>
    <div class="lantern-tip" data-tip hidden><p class="tip-text" data-tip-text></p><p class="tip-author" data-tip-author></p></div>
    <div class="toast" data-toast role="status" hidden></div>
    <div class="screen-flash" data-flash></div>
    <div class="countdown-big" data-cd-big hidden aria-live="assertive"><span data-cd-big-n></span></div>

    <div class="popover" data-lantern-pop hidden role="dialog" aria-label="Thả đèn ước">
      <h3>Thả Đèn Ước</h3>
      <form data-lantern-form autocomplete="off">
        <input name="wish" maxlength="${WISH_LANTERN_MAX_CHARS}" placeholder="Điều ước của bạn…" required />
        <input name="author" maxlength="${LIMITS.name}" placeholder="Tên (không bắt buộc)" />
        <div class="chips" data-chips></div>
        <div class="pop-actions">
          <button type="button" class="ghost small" data-lantern-cancel>Hủy</button>
          <button type="submit" class="cta small"><span>Thả đèn</span></button>
        </div>
      </form>
    </div>

    <section class="intro" data-intro hidden>
      <div class="gift-banner" data-gift hidden>
        <div class="gift-kicker">${ICON.gift}<span data-gift-from></span></div>
        <p class="gift-title">Một bao lì xì Xuân đang chờ bạn mở</p>
        <p class="gift-to" data-gift-to></p>
      </div>
      <p class="intro-kicker">Thiên Hà Mùi · Quần Đảo Rước Xuân</p>
      <h1 class="intro-title">Đinh Mùi <span>2027</span></h1>
      <p class="intro-sub">Năm Thiên Hà Thủy — nước trời chảy ngược, lộc về muôn nhà.</p>
      <p class="intro-cd" data-intro-cd></p>
      <button type="button" class="cta" data-start><span data-start-label>Chạm để Khai Xuân</span></button>
    </section>

    <section class="climax-actions" data-climax hidden>
      <p class="climax-line" data-climax-line>Tám giọt Thiên Hà đã về — Xuân Đinh Mùi rạng rỡ!</p>
      <div class="climax-buttons">
        <button type="button" class="cta small" data-climax-share><span>Gieo Lộc Gửi Bạn</span></button>
        <button type="button" class="ghost" data-climax-card hidden>Tải thiệp 12 Con Giáp</button>
        <button type="button" class="ghost" data-continue>Chơi tiếp</button>
      </div>
    </section>

    <div class="envelope-layer" data-envelope hidden>
      <div class="envelope" data-env role="button" tabindex="0" aria-label="Mở bao lì xì">
        <div class="env-back"></div>
        <div class="env-letter">
          <p class="env-from" data-env-from></p>
          <canvas class="env-chu" data-env-chu width="210" height="280" hidden></canvas>
          <h3 class="env-title" data-env-title></h3>
          <blockquote class="env-wish" data-env-wish></blockquote>
          <p class="env-to" data-env-to></p>
          <p class="env-challenge" data-env-challenge hidden></p>
          <button type="button" class="cta small" data-env-close><span>Nhận lộc &amp; chơi</span></button>
        </div>
        <div class="env-front"><span class="env-seal">Lộc</span><span class="env-name" data-env-name></span></div>
        <div class="env-flap"></div>
      </div>
      <p class="env-hint" data-env-hint>Chạm để mở lì xì</p>
    </div>

    <div class="modal-backdrop" data-vault hidden>
      <div class="modal vault" role="dialog" aria-modal="true" aria-labelledby="vault-title">
        <button type="button" class="icon-btn modal-close" data-vault-close aria-label="Đóng">${ICON.close}</button>
        <h2 id="vault-title">Tủ Lộc <span class="vault-count" data-vault-count2>0/${FORTUNES.length}</span></h2>
        <div class="vault-tabs" role="tablist">
          <button type="button" role="tab" class="vtab on" data-vtab="wish">Lời chúc <b data-vault-count3>0/${FORTUNES.length}</b></button>
          <button type="button" role="tab" class="vtab" data-vtab="zodiac">12 Con Giáp <b data-zodiac-count>1/12</b></button>
          <button type="button" role="tab" class="vtab" data-vtab="lantern">Đèn Ước <b data-lantern-count>0</b></button>
          <button type="button" role="tab" class="vtab" data-vtab="wardrobe">Phụ Kiện</button>
        </div>
        <div data-vpane="wardrobe" hidden>
          <p class="modal-sub">Lộc hái được tích vào <b class="wallet">Ví Lộc <span data-wallet>0</span></b> — đổi lấy phụ kiện cho Dê Ngọc.</p>
          <div class="wardrobe" data-wardrobe></div>
        </div>
        <div data-vpane="lantern" hidden>
          <p class="modal-sub">Những ngọn đèn bạn đã thả và đèn quà vàng bạn đã nhận — chạm vào đèn trên trời để đọc lại.</p>
          <ul class="lantern-log" data-lantern-log></ul>
          <div class="lantern-empty" data-lantern-empty hidden>
            <p>Chưa có ngọn đèn nào bay lên.</p>
            <button type="button" class="cta small" data-lantern-log-release><span>Thả đèn ước đầu tiên</span></button>
          </div>
        </div>
        <div data-vpane="zodiac" hidden>
          <p class="modal-sub">Rước đủ 12 con giáp về Cổng Tam Quan. <span class="badge12" data-badge12 hidden>Huy hiệu: Đoàn Rước 12/12</span></p>
          <div class="zodiac-grid" data-zodiac-grid></div>
        </div>
        <div data-vpane="wish">
        <p class="modal-sub">Húc lồng đèn để sưu tầm đủ ${FORTUNES.length} lời chúc — đèn Thiên Hà (xanh) giữ những lời chúc hiếm.</p>
        <div class="vault-detail" data-vault-detail hidden>
          <div class="wish-head"><span class="badge" data-vd-badge></span><span class="wish-cat" data-vd-cat></span></div>
          <h3 class="wish-title" data-vd-title></h3>
          <p class="wish-text" data-vd-text></p>
          <div class="vd-actions">
            <button type="button" class="pin" data-vd-share>${ICON.gift}<span>Gửi lời chúc này</span></button>
          </div>
        </div>
        <div class="vault-grid" data-vault-grid></div>
        </div>
      </div>
    </div>

    <div class="modal-backdrop" data-chu hidden>
      <div class="modal chu" role="dialog" aria-modal="true" aria-labelledby="chu-title">
        <button type="button" class="icon-btn modal-close" data-chu-close aria-label="Đóng">${ICON.close}</button>
        <h2 id="chu-title">Xin Chữ Đầu Năm</h2>
        <p class="modal-sub">Chọn một chữ — ông đồ Dê Ngọc viết tặng bạn trên giấy điều.</p>
        <div class="chu-body">
          <canvas class="chu-canvas" data-chu-canvas width="360" height="480"></canvas>
          <div class="chu-side">
            <div class="chu-grid" data-chu-grid role="radiogroup" aria-label="Chọn chữ"></div>
            <p class="chu-meaning" data-chu-meaning></p>
            <div class="modal-actions">
              <button type="button" class="cta small" data-chu-attach><span>Gửi kèm thiệp</span></button>
              <button type="button" class="ghost" data-chu-download>Tải chữ PNG</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="modal-backdrop" data-modal hidden>
      <div class="modal share" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <button type="button" class="icon-btn modal-close" data-share-close aria-label="Đóng">${ICON.close}</button>
        <h2 id="share-title">Gieo Lộc Gửi Bạn</h2>
        <p class="modal-sub">Người nhận sẽ mở một bao lì xì 3D — tên họ hiện trên bầu trời pháo hoa.</p>
        <div class="share-layout">
        <figure class="share-preview" data-preview-wrap>
          <canvas data-card-preview width="432" height="540" aria-label="Xem trước thiệp PNG"></canvas>
          <figcaption data-preview-cap>Đang vẽ thiệp…</figcaption>
        </figure>
        <form data-form autocomplete="off">
          <fieldset class="rel">
            <legend>Gửi cho</legend>
            <div class="rel-chips" data-rel role="radiogroup"></div>
          </fieldset>
          <div class="row two">
            <label>Người gửi<input name="from" maxlength="${LIMITS.name}" placeholder="Tên bạn" /></label>
            <label>Người nhận<input name="to" maxlength="${LIMITS.name}" placeholder="Gửi đến ai?" /></label>
          </div>
          <label>Lời chúc<select name="wish" data-wish-select></select></label>
          <label>Hoặc tự viết lời chúc <span class="counter" data-counter>0/${LIMITS.wish}</span>
            <textarea name="custom" rows="3" maxlength="${LIMITS.wish}" placeholder="Viết lời chúc của riêng bạn…"></textarea>
          </label>
          <label class="check" data-challenge-row><input type="checkbox" name="challenge" checked /> <span>Kèm thử thách: người nhận phải vượt <b data-challenge-score>0</b> Lộc của bạn</span></label>
          <div class="chu-attached" data-chu-attached hidden><span>Kèm chữ thư pháp <b data-chu-attached-word></b></span><button type="button" class="pin" data-chu-detach>Bỏ</button></div>
          <button type="button" class="pin chu-add" data-chu-open>${ICON.brush}<span>Xin chữ thư pháp kèm thiệp</span></button>
          <fieldset class="row theme-pick">
            <legend>Hoa Tết</legend>
            <label class="radio"><input type="radio" name="theme" value="mai" /> <span>Mai · Miền Nam</span></label>
            <label class="radio"><input type="radio" name="theme" value="dao" /> <span>Đào · Miền Bắc</span></label>
          </fieldset>
          <label>Liên kết<input class="link" data-link readonly /></label>
          <div class="modal-actions">
            <button type="button" class="cta small" data-native hidden><span>Gửi qua Zalo / Messenger…</span></button>
            <button type="button" class="cta small" data-copy><span>Sao chép liên kết</span></button>
            <button type="button" class="ghost" data-export>Tải thiệp PNG</button>
          </div>
        </form>
        </div>
      </div>
    </div>

    <div class="context-lost" data-context hidden>
      <p>Đồ họa đang được khôi phục…</p>
      <button type="button" class="ghost" data-reload>Tải lại trang</button>
    </div>
  </div>
`;

export class Hud {
  private root: HTMLElement;
  private el: HTMLElement;
  private toastTimer = 0;
  private wishTimer = 0;
  private unlocked: Fortune[] = [];
  private vaultSelected: string | null = null;
  private listeners: Array<() => void> = [];
  private relation = 'all';
  private shareScore = 0;
  private attachedChu = '';
  private chuSelected: ChuWord = CHU[0];
  private cancelBrush: (() => void) | null = null;
  private envelopeOpened = false;
  private goalBeaten = false;
  private met = new Set<CompanionId>();
  private badge12 = false;
  private vaultTab: 'wish' | 'zodiac' | 'lantern' | 'wardrobe' = 'wish';
  private wardrobe: { wallet: number; owned: readonly string[]; equipped: readonly string[] } = { wallet: 0, owned: [], equipped: [] };
  private previewTimer = 0;
  private lanternLog: { own: readonly WishLantern[]; gifts: readonly ReceivedGift[] } = { own: [], gifts: [] };
  readonly encounter: EncounterUI;
  readonly radar: CompassRadar;

  constructor(root: HTMLElement, private cb: HudCallbacks) {
    this.root = root;
    root.innerHTML = TEMPLATE;
    this.el = this.q('[data-hud]');
    const pips = this.q('[data-pips]');
    for (let i = 0; i < DROPS_TARGET; i++) {
      const s = document.createElement('span');
      s.className = 'pip';
      s.innerHTML = ICON.drop;
      pips.appendChild(s);
    }
    const chips = this.q('[data-chips]');
    for (const p of PRESETS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-btn';
      b.textContent = p;
      this.listen(b, 'click', () => {
        (this.q<HTMLFormElement>('[data-lantern-form]').elements.namedItem('wish') as HTMLInputElement).value = p;
      });
      chips.appendChild(b);
    }
    this.buildRelations();
    this.buildChuGrid();
    const dots = this.q('[data-parade-dots]');
    for (let i = 0; i < 12; i++) dots.appendChild(document.createElement('i'));
    this.encounter = new EncounterUI(this.el, {
      onChimeBeat: (i, p, f) => cb.onChimeBeat(i, p, f),
      onDuelTap: (l, b) => cb.onDuelTap(l, b),
      onDuelBeat: (i) => cb.onDuelBeat(i),
      onEncourage: () => cb.onEncourage(),
    });
    this.radar = new CompassRadar(this.q<HTMLCanvasElement>('[data-radar]'));
    this.qa<HTMLButtonElement>('[data-mode]').forEach((b) => this.listen(b, 'click', () => cb.onModeChange(b.dataset.mode === 'classic' ? 'classic' : 'parade')));
    this.on('[data-meet]', 'click', () => cb.onMeet());
    this.on('[data-radar-wrap]', 'click', () => cb.onRadarToggle());
    this.on('[data-climax-card]', 'click', () => cb.onCard12());
    this.qa<HTMLButtonElement>('[data-vtab]').forEach((b) =>
      this.listen(b, 'click', () => {
        const t = b.dataset.vtab;
        this.setVaultTab(t === 'zodiac' || t === 'lantern' || t === 'wardrobe' ? t : 'wish');
      }),
    );
    this.on('[data-lantern-log-release]', 'click', () => {
      this.closeVault();
      this.toggleLanternPopover(true);
    });

    this.on('[data-start]', 'click', () => cb.onStart());
    this.on('[data-music]', 'click', () => cb.onMusicToggle());
    this.on('[data-sfx]', 'click', () => cb.onSfxToggle());
    this.on('[data-share-open]', 'click', () => cb.onShareOpen());
    this.on('[data-climax-share]', 'click', () => cb.onShareOpen());
    this.on('[data-continue]', 'click', () => cb.onContinue());
    this.on('[data-share-close]', 'click', () => cb.onShareClose());
    this.on('[data-reload]', 'click', () => cb.onReload());
    this.on('[data-camera]', 'click', () => cb.onCameraToggle());
    this.on('[data-theme-toggle]', 'click', () => cb.onThemeToggle());
    this.on('[data-lantern-open]', 'click', () => this.toggleLanternPopover());
    this.on('[data-lantern-cancel]', 'click', () => this.toggleLanternPopover(false));
    this.on('[data-lantern-form]', 'submit', (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const wish = (form.elements.namedItem('wish') as HTMLInputElement).value.trim();
      const author = (form.elements.namedItem('author') as HTMLInputElement).value.trim();
      if (!wish) return;
      cb.onReleaseLantern(wish, author);
      (form.elements.namedItem('wish') as HTMLInputElement).value = '';
      this.toggleLanternPopover(false);
    });
    this.on('[data-vault-open]', 'click', () => this.openVault());
    this.on('[data-vault-close]', 'click', () => this.closeVault());
    this.on('[data-vault]', 'pointerdown', (e) => {
      if (e.target === e.currentTarget) this.closeVault();
    });
    this.on('[data-vd-share]', 'click', () => {
      const id = this.vaultSelected;
      this.closeVault();
      if (id) cb.onShareOpen(id);
    });
    this.on('[data-chu-open]', 'click', () => this.openChu());
    this.on('[data-chu-close]', 'click', () => this.closeChu());
    this.on('[data-chu]', 'pointerdown', (e) => {
      if (e.target === e.currentTarget) this.closeChu();
    });
    this.on('[data-chu-download]', 'click', () => cb.onChuDownload(this.chuSelected.id));
    this.on('[data-chu-attach]', 'click', () => {
      this.attachedChu = this.chuSelected.id;
      this.closeChu();
      // Xin Chữ now lives inside the card flow: go back to the share modal (or open it)
      if (this.shareOpen) this.refreshForm();
      else cb.onShareOpen();
    });
    this.on('[data-chu-detach]', 'click', () => {
      this.attachedChu = '';
      this.refreshForm();
    });
    this.on('[data-modal]', 'pointerdown', (e) => {
      if (e.target === e.currentTarget) cb.onShareClose();
    });
    this.on('[data-copy]', 'click', () => cb.onCopyLink(this.readForm()));
    this.on('[data-export]', 'click', () => cb.onExport(this.readForm()));
    this.on('[data-native]', 'click', () => cb.onNativeShare(this.readForm()));
    this.on('[data-env]', 'click', () => this.openEnvelope());
    this.on('[data-env]', 'keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k === 'Enter' || k === ' ') this.openEnvelope();
    });
    this.on('[data-env-close]', 'click', (e) => {
      e.stopPropagation();
      this.closeEnvelope();
    });
    const form = this.q<HTMLFormElement>('[data-form]');
    this.listen(form, 'input', () => this.refreshForm());
    this.listen(form, 'change', () => this.refreshForm());
    this.listen(form, 'submit', (e) => e.preventDefault());
    this.listen(window, 'keydown', (e) => {
      if ((e as KeyboardEvent).key !== 'Escape') return;
      if (!this.q('[data-modal]').hidden) cb.onShareClose();
      else if (!this.q('[data-vault]').hidden) this.closeVault();
      else if (!this.q('[data-chu]').hidden) this.closeChu();
      else if (!this.q('[data-envelope]').hidden && this.envelopeOpened) this.closeEnvelope();
      else if (!this.q('[data-lantern-pop]').hidden) this.toggleLanternPopover(false);
    });
    // keep HUD interactions from reaching the canvas
    this.listen(this.el, 'pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('button, input, textarea, select, label, .modal, .popover, .dock, .envelope-layer, .mode-seg, .radar-wrap')) e.stopPropagation();
    });
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    const n = this.root.querySelector<T>(sel);
    if (!n) throw new Error(`HUD element missing: ${sel}`);
    return n;
  }

  private qa<T extends HTMLElement = HTMLElement>(sel: string): T[] {
    return Array.from(this.root.querySelectorAll<T>(sel));
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void): void {
    target.addEventListener(type, fn);
    this.listeners.push(() => target.removeEventListener(type, fn));
  }

  private on(sel: string, type: string, fn: (e: Event) => void): void {
    this.listen(this.q(sel), type, fn);
  }

  /* ── intro ── */

  showIntro(gift: GiftPayload | null, countdownLine: string): void {
    const banner = this.q('[data-gift]');
    if (gift) {
      this.q('[data-gift-from]').textContent = gift.from ? `${gift.from} gửi bạn` : 'Có người gửi bạn';
      this.q('[data-gift-to]').textContent = gift.to ? `Gửi ${gift.to}` : '';
      banner.hidden = false;
      this.q('[data-start-label]').textContent = 'Mở Lì Xì Xuân';
    } else {
      banner.hidden = true;
    }
    this.setIntroCountdown(countdownLine);
    this.q('[data-intro]').classList.remove('leaving');
    this.q('[data-intro]').hidden = false;
  }

  setIntroCountdown(line: string): void {
    const el = this.q('[data-intro-cd]');
    if (el.textContent !== line) el.textContent = line;
  }

  hideIntro(): void {
    const intro = this.q('[data-intro]');
    intro.classList.add('leaving');
    window.setTimeout(() => (intro.hidden = true), 700);
  }

  /* ── playing HUD ── */

  setHudVisible(v: boolean): void {
    this.q('[data-topbar]').hidden = !v;
    this.q('[data-dock]').hidden = !v;
  }

  /** Cinematic finale: chrome fades so nothing covers the sky formation. */
  setCinematic(v: boolean): void {
    this.el.classList.toggle('cinematic', v);
  }

  setHint(v: boolean, text?: string, charge = true): void {
    const h = this.q('[data-hint]');
    if (text) this.q('[data-hint-text]').textContent = text;
    h.classList.toggle('no-charge', !charge);
    h.hidden = !v;
  }

  setScore(n: number): void {
    const el = this.q('[data-score]');
    el.textContent = n.toLocaleString('vi-VN');
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  /** Friend challenge target from a gift link; null hides it. */
  setGoal(score: number | null, from: string): void {
    const g = this.q('[data-goal]');
    this.goalBeaten = false;
    g.classList.remove('beaten');
    if (!score) {
      g.hidden = true;
      return;
    }
    g.hidden = false;
    g.textContent = `/ ${score.toLocaleString('vi-VN')}`;
    g.title = `Mục tiêu: vượt ${score.toLocaleString('vi-VN')} Lộc của ${from || 'người gửi'}`;
  }

  markGoalBeaten(): void {
    if (this.goalBeaten) return;
    this.goalBeaten = true;
    this.q('[data-goal]').classList.add('beaten');
  }

  setCombo(n: number): void {
    const b = this.q('[data-combo]');
    b.hidden = n < 2;
    if (n >= 2) {
      b.textContent = `×${n}`;
      b.classList.toggle('hot', n >= 3);
      b.classList.remove('bump');
      void b.offsetWidth;
      b.classList.add('bump');
    }
  }

  /** Floating callout at a screen position (px): combos, lì xì amounts. */
  showCallout(text: string, x: number, y: number, kind: 'combo' | 'hot' | 'lixi' = 'combo'): void {
    const layer = this.q('[data-combo-layer]');
    const el = document.createElement('div');
    el.className = `combo-callout ${kind === 'combo' ? '' : kind}`;
    el.textContent = text;
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    layer.appendChild(el);
    window.setTimeout(() => el.remove(), 1100);
  }

  showComboCallout(n: number, x: number, y: number): void {
    this.showCallout(`COMBO ×${n}`, x, y, n >= 3 ? 'hot' : 'combo');
  }

  setDrops(n: number): void {
    this.q('[data-drops]').textContent = `${n}/${DROPS_TARGET}`;
    this.qa('.pip').forEach((p, i) => p.classList.toggle('on', i < n));
    const tier = this.q('[data-tier]');
    const label = tierLabel(n);
    if (tier.textContent !== label) {
      tier.textContent = label;
      tier.classList.remove('flash');
      void tier.offsetWidth;
      tier.classList.add('flash');
    }
  }

  setTheme(theme: Theme): void {
    this.q('[data-theme-label]').textContent = theme === 'mai' ? 'Mai' : 'Đào';
    this.q('[data-theme-toggle]').title = theme === 'mai' ? 'Hoa Mai · Miền Nam (chạm để đổi sang Đào)' : 'Hoa Đào · Miền Bắc (chạm để đổi sang Mai)';
    document.documentElement.dataset.theme = theme;
  }

  setMood(mood: string): void {
    document.documentElement.dataset.mood = mood;
  }

  setCameraMode(m: CameraMode): void {
    this.q('[data-camera-icon]').innerHTML = m === 'orbit' ? ICON.play : ICON.orbit;
    this.q('[data-camera-label]').textContent = m === 'orbit' ? 'Chơi' : 'Ngắm 360°';
    this.q('[data-camera]').classList.toggle('on', m === 'orbit');
    if (m === 'orbit') this.setHint(false);
  }

  /** Separate Nhạc nền / SFX switches in the top bar. */
  setAudioToggles(music: boolean, sfx: boolean): void {
    const m = this.q('[data-music]');
    m.innerHTML = music ? ICON.music : ICON.musicOff;
    m.setAttribute('aria-pressed', String(!music));
    m.title = music ? 'Nhạc nền: bật' : 'Nhạc nền: tắt';
    const f = this.q('[data-sfx]');
    f.innerHTML = sfx ? ICON.soundOn : ICON.soundOff;
    f.setAttribute('aria-pressed', String(!sfx));
    f.title = sfx ? 'Hiệu ứng âm thanh: bật' : 'Hiệu ứng âm thanh: tắt';
  }

  /** Tủ Phụ Kiện state (wallet + unlocked / equipped accessories). */
  setWardrobe(wallet: number, owned: readonly string[], equipped: readonly string[]): void {
    this.wardrobe = { wallet, owned: [...owned], equipped: [...equipped] };
    if (!this.q('[data-vault]').hidden && this.vaultTab === 'wardrobe') this.renderWardrobe();
  }

  private renderWardrobe(): void {
    const w = this.wardrobe;
    this.q('[data-wallet]').textContent = w.wallet.toLocaleString('vi-VN');
    const box = this.q('[data-wardrobe]');
    box.replaceChildren(
      ...ACCESSORIES.map((a) => {
        const owned = w.owned.includes(a.id);
        const on = w.equipped.includes(a.id);
        const card = document.createElement('article');
        card.className = `acc${owned ? ' owned' : ''}${on ? ' on' : ''}`;
        const sw = document.createElement('span');
        sw.className = 'acc-swatch';
        sw.style.background = `radial-gradient(circle at 35% 30%, #fff8, ${a.swatch} 55%, #0006)`;
        const body = document.createElement('div');
        body.className = 'acc-body';
        const h = document.createElement('h4');
        h.textContent = a.name;
        const d = document.createElement('p');
        d.textContent = a.desc;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = owned ? 'pin' : 'cta small';
        if (owned) btn.textContent = on ? 'Đang đeo · Tháo' : 'Đeo';
        else {
          btn.textContent = `Mở khóa · ${a.cost.toLocaleString('vi-VN')} Lộc`;
          btn.disabled = w.wallet < a.cost;
        }
        btn.addEventListener('click', () => (owned ? this.cb.onAccessoryToggle(a.id) : this.cb.onAccessoryBuy(a.id)));
        body.append(h, d, btn);
        card.append(sw, body);
        return card;
      }),
    );
  }

  setUnlocked(list: Fortune[]): void {
    this.unlocked = list;
    const n = `${list.length}/${FORTUNES.length}`;
    this.q('[data-vault-count]').textContent = n;
    this.q('[data-vault-count2]').textContent = n;
    this.q('[data-vault-count3]').textContent = n;
  }

  /** Top-bar countdown chip (desktop); null hides it. */
  setCountdownChip(text: string | null): void {
    const chip = this.q('[data-cd-chip]');
    chip.hidden = text === null;
    if (text !== null) {
      const v = this.q('[data-cd-chip-v]');
      if (v.textContent !== text) v.textContent = text;
    }
  }

  /** Big centred countdown digits for the last seconds (null hides). */
  showCountdownBig(value: string | null, final = false): void {
    const el = this.q('[data-cd-big]');
    if (value === null) {
      el.hidden = true;
      return;
    }
    const n = this.q('[data-cd-big-n]');
    if (n.textContent === value && !el.hidden) return;
    n.textContent = value;
    el.hidden = false;
    el.classList.toggle('final', final);
    n.classList.remove('beat');
    void n.offsetWidth;
    n.classList.add('beat');
  }

  /** Full-screen light flash (finale lock-in, Giao Thừa). */
  flash(kind: 'gold' | 'white' = 'gold'): void {
    const f = this.q('[data-flash]');
    f.className = `screen-flash ${kind}`;
    void f.offsetWidth;
    f.classList.add('go');
  }

  setClimaxLine(text: string): void {
    this.q('[data-climax-line]').textContent = text;
  }

  showWish(f: Fortune): void {
    const w = this.q('[data-wish]');
    this.setHint(false);
    this.q('[data-wish-badge]').textContent = f.rarity === 'celestial' ? 'Giọt Thiên Hà' : 'Lộc Xuân';
    this.q('[data-wish-badge]').classList.toggle('celestial', f.rarity === 'celestial');
    this.q('[data-wish-badge]').style.background = '';
    this.q('[data-wish-badge]').style.color = '';
    this.q('[data-wish-cat]').textContent = CATEGORY_LABEL[f.category];
    this.q('[data-wish-title]').textContent = f.title;
    this.q('[data-wish-text]').textContent = f.text;
    w.classList.toggle('celestial', f.rarity === 'celestial');
    w.hidden = false;
    w.classList.remove('show');
    void w.offsetWidth;
    w.classList.add('show');
    window.clearTimeout(this.wishTimer);
    this.wishTimer = window.setTimeout(() => this.hideWish(), 4800);
  }

  /** Wish card for non-fortune blessings (zodiac companions): custom badge + category line. */
  showCustomWish(badge: string, cat: string, title: string, text: string, accent: string): void {
    const w = this.q('[data-wish]');
    this.setHint(false);
    const b = this.q('[data-wish-badge]');
    b.textContent = badge;
    b.classList.remove('celestial');
    b.style.background = accent;
    b.style.color = '#1a1208';
    this.q('[data-wish-cat]').textContent = cat;
    this.q('[data-wish-title]').textContent = title;
    this.q('[data-wish-text]').textContent = text;
    w.classList.add('celestial');
    w.hidden = false;
    w.classList.remove('show');
    void w.offsetWidth;
    w.classList.add('show');
    window.clearTimeout(this.wishTimer);
    this.wishTimer = window.setTimeout(() => this.hideWish(), 5200);
  }

  hideWish(): void {
    const w = this.q('[data-wish]');
    w.classList.remove('show');
    window.setTimeout(() => {
      if (!w.classList.contains('show')) w.hidden = true;
    }, 350);
  }

  /** Wish-lantern tooltip at a screen position (px); pass null to hide. */
  setTooltip(tip: { text: string; author: string; x: number; y: number } | null): void {
    const el = this.q('[data-tip]');
    if (!tip) {
      el.hidden = true;
      return;
    }
    this.q('[data-tip-text]').textContent = `“${tip.text}”`;
    this.q('[data-tip-author]').textContent = tip.author ? `— ${tip.author}` : '';
    el.hidden = false;
    // keep the bubble fully on screen (it is centred on x and drawn above y)
    const half = Math.min(140, window.innerWidth / 2 - 8);
    el.style.left = `${Math.round(Math.min(Math.max(tip.x, half + 8), window.innerWidth - half - 8))}px`;
    el.style.top = `${Math.round(Math.max(tip.y, 120))}px`;
  }

  toast(msg: string, ms = 2400): void {
    const t = this.q('[data-toast]');
    t.textContent = msg;
    t.hidden = false;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      t.classList.remove('show');
      window.setTimeout(() => (t.hidden = true), 300);
    }, ms);
  }

  setClimaxActions(v: boolean): void {
    this.el.classList.toggle('climax-open', v);
    const c = this.q('[data-climax]');
    c.hidden = !v;
    c.classList.toggle('show', v);
  }

  setContextLost(v: boolean): void {
    this.q('[data-context]').hidden = !v;
  }

  /* ── Rước Xuân ── */

  /** Switches the chrome between Rước Xuân (parade chip, radar) and Húc Đèn (drops chip). */
  setMode(mode: GameMode): void {
    this.qa<HTMLButtonElement>('[data-mode]').forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    this.q('[data-parade]').hidden = mode !== 'parade';
    this.q('.chip.drops').hidden = mode === 'parade';
    this.q('[data-radar-wrap]').hidden = mode !== 'parade' || this.q('[data-topbar]').hidden;
    this.el.dataset.mode = mode;
    if (mode === 'classic') this.setMeetPrompt(null);
  }

  /** Shows the chrome that only exists while playing (mode switch, radar). */
  setPlayChrome(v: boolean): void {
    this.q('[data-mode-seg]').hidden = !v;
    this.q('[data-radar-wrap]').hidden = !v || this.el.dataset.mode !== 'parade';
  }

  setRecruited(ids: readonly CompanionId[], badge12: boolean): void {
    this.met = new Set(ids);
    this.badge12 = badge12;
    const n = ids.length + 1;
    this.q('[data-parade-count]').textContent = `${n}/12`;
    this.q('[data-zodiac-count]').textContent = `${n}/12`;
    this.qa('[data-parade-dots] i').forEach((d, i) => d.classList.toggle('on', i < n));
    if (!this.q('[data-vault]').hidden && this.vaultTab === 'zodiac') this.renderZodiacs();
  }

  /**
   * Buff badges: on desktop the three most recent + "+N"; on ≤ 720 px a single "N phúc" badge
   * (every label is in the tooltip and in the Tủ Lộc 12 Con Giáp cards).
   */
  setBuffChips(chips: readonly BuffChip[]): void {
    const box = this.q('[data-buffs]');
    const key = chips.map((c) => c.label).join('|');
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.title = chips.map((c) => c.label).join(' · ');
    const shown = chips.slice(-3);
    const extra: HTMLElement[] = [];
    if (chips.length > 3) {
      const more = document.createElement('span');
      more.className = 'buff more';
      more.textContent = `+${chips.length - 3}`;
      extra.push(more);
    }
    if (chips.length) {
      const sum = document.createElement('span');
      sum.className = 'buff sum';
      sum.textContent = `${chips.length} phúc`;
      extra.push(sum);
    }
    box.replaceChildren(
      ...shown.map((c) => {
        const s = document.createElement('span');
        s.className = 'buff';
        s.title = c.label;
        const full = document.createElement('span');
        full.className = 'bf-full';
        full.textContent = c.label;
        const short = document.createElement('span');
        short.className = 'bf-short';
        short.textContent = c.short;
        short.setAttribute('aria-hidden', 'true');
        s.append(full, short);
        return s;
      }),
      ...extra,
    );
  }

  /** La Bàn 12 Cung: compact (mini) or full; the choice is remembered. */
  setRadarMini(mini: boolean): void {
    const w = this.q('[data-radar-wrap]');
    w.classList.toggle('mini', mini);
    w.setAttribute('aria-pressed', String(mini));
  }

  /** "Gặp [Tên]" / "Khai Hội" prompt above the dock (null hides it). */
  setMeetPrompt(label: string | null, festive = false): void {
    const b = this.q('[data-meet]');
    b.hidden = label === null;
    this.el.classList.toggle('meet-on', label !== null);
    if (label !== null) {
      const l = this.q('[data-meet-label]');
      if (l.textContent !== label) l.textContent = label;
      b.classList.toggle('festive', festive);
    }
  }

  showStick(x: number, y: number): void {
    const s = this.q('[data-stick]');
    s.style.left = `${Math.round(x)}px`;
    s.style.top = `${Math.round(y)}px`;
    s.hidden = false;
    this.moveStick(0, 0);
  }

  moveStick(dx: number, dy: number): void {
    (this.q('[data-stick-knob]') as HTMLElement).style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
  }

  hideStick(): void {
    this.q('[data-stick]').hidden = true;
  }

  setClimaxVariant(kind: 'classic' | 'parade'): void {
    this.q('[data-climax-card]').hidden = kind !== 'parade';
    this.q('[data-continue]').textContent = kind === 'parade' ? 'Tiếp tục du xuân' : 'Chơi tiếp';
  }

  private setVaultTab(tab: 'wish' | 'zodiac' | 'lantern' | 'wardrobe'): void {
    this.vaultTab = tab;
    this.qa<HTMLButtonElement>('[data-vtab]').forEach((b) => {
      const on = b.dataset.vtab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    this.q('[data-vpane="wish"]').hidden = tab !== 'wish';
    this.q('[data-vpane="zodiac"]').hidden = tab !== 'zodiac';
    this.q('[data-vpane="lantern"]').hidden = tab !== 'lantern';
    this.q('[data-vpane="wardrobe"]').hidden = tab !== 'wardrobe';
    if (tab === 'wardrobe') this.renderWardrobe();
    if (tab === 'zodiac') this.renderZodiacs();
    if (tab === 'lantern') this.renderLanternLog();
  }

  /** Tủ Lộc "Đèn Ước": the player's released lanterns and the golden gift lanterns received. */
  setLanternLog(own: readonly WishLantern[], gifts: readonly ReceivedGift[]): void {
    this.lanternLog = { own: [...own], gifts: [...gifts] };
    this.q('[data-lantern-count]').textContent = String(own.length + gifts.length);
    if (!this.q('[data-vault]').hidden && this.vaultTab === 'lantern') this.renderLanternLog();
  }

  private renderLanternLog(): void {
    const list = this.q('[data-lantern-log]');
    const fmt = (t: number) => (t > 0 ? new Date(t).toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' }) : '');
    const items: Array<{ t: number; el: HTMLLIElement }> = [];
    for (const g of this.lanternLog.gifts) {
      const li = document.createElement('li');
      li.className = 'll-item gift';
      const head = document.createElement('p');
      head.className = 'll-head';
      head.textContent = `Đèn quà từ ${g.from || 'một người thương'}${g.to ? ` · gửi ${g.to}` : ''}`;
      const text = document.createElement('p');
      text.className = 'll-text';
      text.textContent = `“${g.wish}”`;
      li.append(head);
      if (g.title) {
        const title = document.createElement('p');
        title.className = 'll-title';
        title.textContent = g.title;
        li.append(title);
      }
      const meta = document.createElement('p');
      meta.className = 'll-meta';
      meta.textContent = fmt(g.t);
      li.append(text, meta);
      items.push({ t: g.t, el: li });
    }
    for (const w of this.lanternLog.own) {
      const li = document.createElement('li');
      li.className = 'll-item';
      const text = document.createElement('p');
      text.className = 'll-text';
      text.textContent = `“${w.text}”`;
      const meta = document.createElement('p');
      meta.className = 'll-meta';
      meta.textContent = [w.author ? `— ${w.author}` : '', fmt(w.t)].filter(Boolean).join(' · ');
      li.append(text, meta);
      items.push({ t: w.t, el: li });
    }
    items.sort((a, b) => b.t - a.t);
    list.replaceChildren(...items.map((i) => i.el));
    this.q('[data-lantern-empty]').hidden = items.length > 0;
  }

  /* ── share preview ── */

  private schedulePreview(): void {
    window.clearTimeout(this.previewTimer);
    this.q('[data-preview-wrap]').classList.add('busy');
    this.previewTimer = window.setTimeout(() => {
      if (this.shareOpen) this.cb.onSharePreview(this.readForm());
    }, 260);
  }

  /** Paints a freshly rendered card into the preview (scaled to the preview canvas). */
  setSharePreview(card: HTMLCanvasElement | null): void {
    const wrap = this.q('[data-preview-wrap]');
    wrap.classList.remove('busy');
    const cv = this.q<HTMLCanvasElement>('[data-card-preview]');
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    if (!card) {
      this.q('[data-preview-cap]').textContent = 'Chưa vẽ được thiệp xem trước';
      return;
    }
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(432 * scale);
    const h = Math.round(540 * scale);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(card, 0, 0, w, h);
    this.q('[data-preview-cap]').textContent = 'Thiệp PNG sẽ gửi kèm';
  }

  private renderZodiacs(): void {
    this.q('[data-badge12]').hidden = !this.badge12;
    const grid = this.q('[data-zodiac-grid]');
    grid.replaceChildren();
    for (const id of ZODIAC_ORDER) {
      const companion = isCompanion(id);
      const def = companion ? ZODIAC_BY_ID[id] : null;
      const met = !companion || this.met.has(id);
      const card = document.createElement('article');
      card.className = `zcard${met ? ' on' : ''}${id === 'mui' ? ' host' : ''}`;
      const cv = document.createElement('canvas');
      cv.width = cv.height = 120;
      const ctx = cv.getContext('2d');
      const rim = def ? RELATION_INFO[def.relationTag].rim : '#F6C85F';
      if (ctx) drawEmblem(ctx, id, 0, 0, 120, { rim, locked: !met });
      const body = document.createElement('div');
      body.className = 'zc-body';
      const name = document.createElement('h4');
      name.textContent = met ? `${ZODIAC_NAMES[id]} · ${ZODIAC_ANIMALS[id]}` : `${ZODIAC_NAMES[id]} · ？`;
      const tag = document.createElement('p');
      tag.className = 'zc-tag';
      tag.style.color = rim;
      tag.textContent = def ? RELATION_INFO[def.relationTag].label : 'Chủ nhân năm Đinh Mùi';
      body.append(name, tag);
      if (def && met) {
        const t = document.createElement('p');
        t.className = 'zc-wish';
        t.innerHTML = '';
        const b = document.createElement('b');
        b.textContent = def.wishTitle;
        t.append(b, document.createTextNode(` — ${def.wishText}`));
        const buff = document.createElement('p');
        buff.className = 'zc-buff';
        buff.textContent = def.buffDesc;
        body.append(t, buff);
      } else if (def) {
        const where = document.createElement('p');
        where.className = 'zc-wish';
        where.textContent = `Đang chờ ở ${ISLETS.find((i) => i.dir === def.islet)?.name ?? ''}.`;
        body.append(where);
      } else {
        const host = document.createElement('p');
        host.className = 'zc-wish';
        host.textContent = 'Dê Ngọc gốm Bát Tràng — người dẫn đầu đoàn rước Xuân Đinh Mùi 2027.';
        body.append(host);
      }
      if (def) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin';
        btn.textContent = met ? 'Chơi lại' : 'Đến gặp';
        btn.addEventListener('click', () => {
          this.closeVault();
          if (met) this.cb.onZodiacReplay(def.id);
          else this.cb.onZodiacGo(def.id);
        });
        body.append(btn);
      }
      card.append(cv, body);
      grid.appendChild(card);
    }
  }

  /* ── Thả Đèn popover ── */

  toggleLanternPopover(force?: boolean): void {
    const pop = this.q('[data-lantern-pop]');
    const isOpen = pop.hidden !== true;
    const open = force ?? !isOpen;
    if (open === isOpen) return;
    pop.hidden = !open;
    this.q('[data-lantern-open]').classList.toggle('on', open);
    this.cb.onOverlay(this.overlayOpen);
    if (open) window.setTimeout(() => (this.q<HTMLFormElement>('[data-lantern-form]').elements.namedItem('wish') as HTMLInputElement).focus({ preventScroll: true }), 40);
  }

  /* ── gift envelope (recipient) ── */

  showEnvelope(gift: GiftPayload): void {
    this.envelopeOpened = false;
    this.q('[data-env-name]').textContent = gift.to ? `Gửi ${gift.to}` : '';
    this.q('[data-env-from]').textContent = gift.from ? `${gift.from} chúc bạn` : 'Lời chúc Xuân';
    this.q('[data-env-title]').textContent = gift.title;
    this.q('[data-env-title]').hidden = !gift.title;
    this.q('[data-env-wish]').textContent = `“${gift.wish}”`;
    this.q('[data-env-to]').textContent = gift.to ? `— gửi ${gift.to}, Xuân Đinh Mùi 2027` : 'Xuân Đinh Mùi 2027';
    const ch = this.q('[data-env-challenge]');
    ch.hidden = gift.score <= 0;
    ch.textContent = gift.score > 0 ? `Thử thách: ${gift.from || 'người gửi'} đã hái ${gift.score.toLocaleString('vi-VN')} Lộc. Bạn vượt qua được không?` : '';
    const chuCanvas = this.q<HTMLCanvasElement>('[data-env-chu]');
    const chu = getChu(gift.chu);
    chuCanvas.hidden = !chu;
    if (chu) drawCalligraphy(chuCanvas, chu, { progress: 0 });
    this.q('[data-env]').classList.remove('open');
    this.q('[data-env-hint]').hidden = false;
    this.q('[data-envelope]').hidden = false;
    this.cb.onOverlay(true);
    this.pendingChu = chu ?? null;
  }

  private pendingChu: ChuWord | null = null;

  private openEnvelope(): void {
    if (this.envelopeOpened) return;
    this.envelopeOpened = true;
    this.q('[data-env]').classList.add('open');
    this.q('[data-env-hint]').hidden = true;
    this.cb.onEnvelopeOpen();
    const chu = this.pendingChu;
    if (chu) {
      window.setTimeout(() => {
        this.cb.onChuBrush();
        animateCalligraphy(this.q<HTMLCanvasElement>('[data-env-chu]'), chu, 1.5);
      }, 900);
    }
  }

  private closeEnvelope(): void {
    const layer = this.q('[data-envelope]');
    layer.classList.add('leaving');
    window.setTimeout(() => {
      layer.hidden = true;
      layer.classList.remove('leaving');
      this.cb.onOverlay(this.overlayOpen);
    }, 450);
  }

  /* ── Tủ Lộc vault ── */

  openVault(): void {
    this.toggleLanternPopover(false);
    this.vaultSelected = null;
    this.q('[data-vault-detail]').hidden = true;
    this.renderVault();
    this.setVaultTab(this.vaultTab);
    this.q('[data-vault]').hidden = false;
    this.cb.onOverlay(true);
  }

  closeVault(): void {
    this.q('[data-vault]').hidden = true;
    this.cb.onOverlay(this.overlayOpen);
  }

  get overlayOpen(): boolean {
    return (
      !this.q('[data-vault]').hidden ||
      !this.q('[data-lantern-pop]').hidden ||
      !this.q('[data-chu]').hidden ||
      !this.q('[data-envelope]').hidden
    );
  }

  private renderVault(): void {
    const grid = this.q('[data-vault-grid]');
    grid.replaceChildren();
    const unlockedIds = new Set(this.unlocked.map((f) => f.id));
    for (const f of FORTUNES) {
      const has = unlockedIds.has(f.id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `vault-tile cat-${f.category}${has ? ' on' : ''}${f.rarity === 'celestial' ? ' celestial' : ''}${this.vaultSelected === f.id ? ' sel' : ''}`;
      const cat = document.createElement('span');
      cat.className = 'vt-cat';
      cat.textContent = CATEGORY_LABEL[f.category];
      const title = document.createElement('span');
      title.className = 'vt-title';
      title.textContent = has ? f.title : '？？？';
      b.append(cat, title);
      if (has) b.addEventListener('click', () => this.selectVault(f));
      else b.disabled = true;
      grid.appendChild(b);
    }
  }

  private selectVault(f: Fortune): void {
    this.vaultSelected = f.id;
    this.q('[data-vd-badge]').textContent = f.rarity === 'celestial' ? 'Giọt Thiên Hà' : 'Lộc Xuân';
    this.q('[data-vd-badge]').classList.toggle('celestial', f.rarity === 'celestial');
    this.q('[data-vd-cat]').textContent = CATEGORY_LABEL[f.category];
    this.q('[data-vd-title]').textContent = f.title;
    this.q('[data-vd-text]').textContent = f.text;
    this.q('[data-vault-detail]').hidden = false;
    this.renderVault();
  }

  /* ── Xin Chữ ── */

  private buildChuGrid(): void {
    const grid = this.q('[data-chu-grid]');
    for (const c of CHU) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chu-pick';
      b.dataset.chu = c.id;
      b.setAttribute('role', 'radio');
      b.textContent = c.word;
      this.listen(b, 'click', () => this.selectChu(c));
      grid.appendChild(b);
    }
  }

  private selectChu(c: ChuWord): void {
    this.chuSelected = c;
    this.qa<HTMLButtonElement>('.chu-pick').forEach((b) => {
      const on = b.dataset.chu === c.id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    this.q('[data-chu-meaning]').textContent = c.meaning;
    this.cancelBrush?.();
    this.cb.onChuBrush();
    this.cancelBrush = animateCalligraphy(this.q<HTMLCanvasElement>('[data-chu-canvas]'), c, 1.5);
  }

  openChu(): void {
    this.toggleLanternPopover(false);
    this.q('[data-chu]').hidden = false;
    this.cb.onOverlay(true);
    this.selectChu(this.chuSelected);
  }

  closeChu(): void {
    this.cancelBrush?.();
    this.cancelBrush = null;
    this.q('[data-chu]').hidden = true;
    this.cb.onOverlay(this.overlayOpen);
  }

  /* ── share modal ── */

  private buildRelations(): void {
    const box = this.q('[data-rel]');
    for (const r of RELATIONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rel-chip';
      b.dataset.rel = r.id;
      b.setAttribute('role', 'radio');
      b.textContent = r.label;
      this.listen(b, 'click', () => {
        this.relation = r.id;
        this.renderRelations();
        this.renderWishOptions();
        this.refreshForm();
      });
      box.appendChild(b);
    }
  }

  private renderRelations(): void {
    this.qa<HTMLButtonElement>('.rel-chip').forEach((b) => {
      const on = b.dataset.rel === this.relation;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
  }

  private renderWishOptions(preferId?: string | null): void {
    const select = this.q<HTMLSelectElement>('[data-wish-select]');
    const prev = preferId ?? select.value;
    const rel = RELATIONS.find((r) => r.id === this.relation) ?? RELATIONS[0];
    const fits = (f: Fortune) => rel.categories.includes(f.category);
    select.replaceChildren();
    const unlockedIds = new Set(this.unlocked.map((f) => f.id));
    const addGroup = (label: string, list: readonly Fortune[]) => {
      if (list.length === 0) return;
      const g = document.createElement('optgroup');
      g.label = label;
      for (const f of list) {
        const o = document.createElement('option');
        o.value = f.id;
        o.textContent = `${f.rarity === 'celestial' ? '✦ ' : ''}${f.title}`;
        g.appendChild(o);
      }
      select.appendChild(g);
    };
    addGroup('Lời chúc bạn đã hái', this.unlocked.filter(fits));
    addGroup('Gợi ý', FORTUNES.filter((f) => fits(f) && !unlockedIds.has(f.id)));
    if (prev && Array.from(select.options).some((o) => o.value === prev)) select.value = prev;
  }

  openShare(defaults: ShareFormData & { wishId: string | null; canNative: boolean }): void {
    this.toggleLanternPopover(false);
    const form = this.q<HTMLFormElement>('[data-form]');
    this.relation = 'all';
    this.renderRelations();
    this.renderWishOptions(defaults.wishId);
    (form.elements.namedItem('from') as HTMLInputElement).value = defaults.from;
    (form.elements.namedItem('to') as HTMLInputElement).value = defaults.to;
    (form.elements.namedItem('custom') as HTMLTextAreaElement).value = '';
    form.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((r) => (r.checked = r.value === defaults.theme));
    this.shareScore = defaults.score;
    this.q('[data-challenge-row]').hidden = defaults.score <= 0;
    this.q('[data-challenge-score]').textContent = defaults.score.toLocaleString('vi-VN');
    (form.elements.namedItem('challenge') as HTMLInputElement).checked = defaults.score > 0;
    if (defaults.chu) this.attachedChu = defaults.chu;
    this.q('[data-native]').hidden = !defaults.canNative;
    this.q('[data-modal]').hidden = false;
    this.refreshForm();
    window.setTimeout(() => (form.elements.namedItem('from') as HTMLInputElement).focus({ preventScroll: true }), 60);
  }

  closeShare(): void {
    window.clearTimeout(this.previewTimer);
    this.q('[data-modal]').hidden = true;
  }

  get shareOpen(): boolean {
    return !this.q('[data-modal]').hidden;
  }

  readForm(): ShareFormData {
    const form = this.q<HTMLFormElement>('[data-form]');
    const get = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null)?.value ?? '';
    const custom = get('custom').trim();
    const fortune = FORTUNES.find((f) => f.id === get('wish'));
    const themeEl = form.querySelector<HTMLInputElement>('input[name="theme"]:checked');
    const challenge = (form.elements.namedItem('challenge') as HTMLInputElement).checked;
    return {
      from: get('from'),
      to: get('to'),
      wish: custom || fortune?.text || FORTUNES[0].text,
      title: custom ? '' : fortune?.title ?? '',
      theme: themeEl?.value === 'dao' ? 'dao' : 'mai',
      score: challenge ? this.shareScore : 0,
      chu: this.attachedChu,
    };
  }

  private refreshForm(): void {
    const form = this.q<HTMLFormElement>('[data-form]');
    const custom = (form.elements.namedItem('custom') as HTMLTextAreaElement).value;
    this.q('[data-counter]').textContent = `${Array.from(custom).length}/${LIMITS.wish}`;
    this.q<HTMLSelectElement>('[data-wish-select]').disabled = custom.trim().length > 0;
    const chu = getChu(this.attachedChu);
    this.q('[data-chu-attached]').hidden = !chu;
    if (chu) this.q('[data-chu-attached-word]').textContent = `“${chu.word}”`;
    this.q<HTMLInputElement>('[data-link]').value = this.cb.onShareChange(this.readForm());
    this.schedulePreview();
  }

  dispose(): void {
    window.clearTimeout(this.toastTimer);
    window.clearTimeout(this.wishTimer);
    window.clearTimeout(this.previewTimer);
    this.cancelBrush?.();
    this.encounter.dispose();
    this.listeners.forEach((off) => off());
    this.listeners = [];
    this.root.replaceChildren();
  }
}
