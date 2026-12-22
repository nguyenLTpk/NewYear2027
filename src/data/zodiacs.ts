import type { Dir } from '../core/worldLayout';

export type ZodiacId = 'ty' | 'suu' | 'dan' | 'mao' | 'thin' | 'ti' | 'ngo' | 'mui' | 'than' | 'dau' | 'tuat' | 'hoi';
export type CompanionId = Exclude<ZodiacId, 'mui'>;
export type RelationTag = 'luchop' | 'tamhop' | 'doixung' | 'banxuan';
export type EncounterType = 'HANDOVER' | 'CHIME_RHYTHM' | 'HORN_DUEL' | 'CHASE_CATCH';

export interface RelationInfo {
  label: string;
  rim: string;
  rim2: string;
}

/** Relationship to Mùi, colour-coded warmly (never punishing). */
export const RELATION_INFO: Record<RelationTag, RelationInfo> = {
  luchop: { label: 'Lục Hợp · Truyền Lửa', rim: '#FF6B3D', rim2: '#F6C85F' },
  tamhop: { label: 'Tam Hợp', rim: '#5CE1B8', rim2: '#F6C85F' },
  doixung: { label: 'Đối Xung Vui', rim: '#FFA94D', rim2: '#FFD08A' },
  banxuan: { label: 'Bạn Xuân', rim: '#9DE8FF', rim2: '#F6C85F' },
};

export interface ZodiacBuff {
  /** Trot speed multiplier. */
  speed?: number;
  /** Lộc multiplier in Rước Xuân. */
  scoreMult?: number;
  /** Denser blossom trail behind the hooves. */
  trail?: boolean;
  /** Short chip label in the top bar. */
  chip?: string;
  /** Ultra-short badge for the 375 px top bar (full label stays in the tooltip). */
  short?: string;
  /** Ngọ: flame-trail dash — a small extra speed boost and fire sparks behind the hooves. */
  dash?: number;
  /** Sửu: Lộc multiplier for headbutting bridge lanterns. */
  buttMult?: number;
  /** Dần: multiplier for the rare 888 lì xì jackpot chance. */
  jackpot?: number;
  /** Thìn: pickup radius multiplier for bridge lanterns and lucky coins. */
  magnet?: number;
  /** Tỵ: combo window multiplier. */
  comboWindow?: number;
  /** Thân: bridge-lantern respawn time multiplier (< 1 = faster). */
  respawn?: number;
  /** Dậu: bollard light radius multiplier. */
  bollard?: number;
  /** Tuất: the compass also sniffs out bridge lanterns. */
  sniff?: boolean;
  /** Tý: flat Lộc bonus per bridge lantern. */
  lanternBonus?: number;
}

export interface BuffChip {
  label: string;
  short: string;
}

export interface ZodiacDef {
  id: CompanionId;
  /** Zodiac order 0..11 (Tý = 0); also the emblem atlas cell. */
  order: number;
  vietName: string;
  animal: string;
  relationTag: RelationTag;
  islet: Dir;
  /** Home spot, islet-local. */
  spot: { x: number; z: number };
  encounterType: EncounterType;
  buffDesc: string;
  buff: ZodiacBuff;
  accentColor: string;
  wishTitle: string;
  wishText: string;
  reward: number;
}

export const ZODIACS: readonly ZodiacDef[] = [
  {
    id: 'ngo', order: 6, vietName: 'NGỌ', animal: 'Ngựa', relationTag: 'luchop', islet: 'S', spot: { x: 0, z: -0.85 },
    encounterType: 'HANDOVER', buffDesc: 'Lục Hợp: vệt lửa xuân dưới móng, chạy nhanh hơn 10%.', buff: { dash: 1.1, chip: 'Lửa Ngọ', short: 'Lửa' },
    accentColor: '#FF6B3D', wishTitle: 'Mã Đáo Thành Công', wishText: 'Ngựa xuân trao lửa, Dê Ngọc rước lộc: việc gì khởi đầu năm nay cũng về đích rực rỡ.', reward: 300,
  },
  {
    id: 'mao', order: 3, vietName: 'MÃO', animal: 'Mèo', relationTag: 'tamhop', islet: 'E', spot: { x: -0.2, z: -1.0 },
    encounterType: 'CHIME_RHYTHM', buffDesc: 'Tam Hợp: bước chân nhanh hơn 20% và vệt hoa dày hơn.', buff: { speed: 1.2, trail: true, chip: 'Tăng tốc Mão', short: 'Tốc+' },
    accentColor: '#FF9EBB', wishTitle: 'Nhẹ Nhàng Như Mèo Xuân', wishText: 'Đi đâu cũng êm, làm gì cũng khéo: năm mới mọi chuyện nhẹ tênh như bước chân mèo.', reward: 200,
  },
  {
    id: 'hoi', order: 11, vietName: 'HỢI', animal: 'Heo', relationTag: 'tamhop', islet: 'E', spot: { x: -0.2, z: 1.0 },
    encounterType: 'CHIME_RHYTHM', buffDesc: 'Tam Hợp: nhân đôi mọi Lộc hái được.', buff: { scoreMult: 2, chip: '×2 Hợi', short: '×2' },
    accentColor: '#F6C85F', wishTitle: 'Heo Đất Đầy Ắp', wishText: 'Ống heo năm nay đầy tới miệng, tiêu đến đâu lộc lại về đến đó.', reward: 200,
  },
  {
    id: 'ty', order: 0, vietName: 'TÝ', animal: 'Chuột', relationTag: 'banxuan', islet: 'E', spot: { x: 0.75, z: 0 },
    encounterType: 'CHASE_CATCH', buffDesc: 'Bạn Xuân: mỗi lồng đèn trên cầu thêm +20 Lộc.', buff: { lanternBonus: 20, chip: 'Tý Lanh', short: 'Tý' },
    accentColor: '#C9D6E8', wishTitle: 'Nhanh Trí Gặp May', wishText: 'Đầu óc lanh lợi, nắm cơ hội nhanh như chớp, may mắn cứ thế tìm đến.', reward: 200,
  },
  {
    id: 'suu', order: 1, vietName: 'SỬU', animal: 'Trâu', relationTag: 'doixung', islet: 'N', spot: { x: -0.7, z: -0.1 },
    encounterType: 'HORN_DUEL', buffDesc: 'Đối Xung Vui: húc lồng đèn trên cầu được Lộc ×1.5.', buff: { buttMult: 1.5, chip: 'Húc ×1.5', short: 'Húc' },
    accentColor: '#FFA94D', wishTitle: 'Bền Bỉ Như Trâu Vàng', wishText: 'Làm đâu chắc đó, bền bỉ như trâu cày: một năm chăm chỉ là một năm bội thu.', reward: 250,
  },
  {
    id: 'dan', order: 2, vietName: 'DẦN', animal: 'Hổ', relationTag: 'banxuan', islet: 'N', spot: { x: 0.7, z: -0.1 },
    encounterType: 'HORN_DUEL', buffDesc: 'Bạn Xuân: cơ hội mở được lì xì 888 tăng gấp đôi.', buff: { jackpot: 2, chip: 'Hổ Vận', short: 'Hổ' },
    accentColor: '#FFB347', wishTitle: 'Dũng Khí Hổ Xuân', wishText: 'Tự tin bước tới, việc khó hóa dễ, ai gặp cũng nể một phần.', reward: 250,
  },
  {
    id: 'thin', order: 4, vietName: 'THÌN', animal: 'Rồng', relationTag: 'banxuan', islet: 'N', spot: { x: 0, z: 1.05 },
    encounterType: 'CHASE_CATCH', buffDesc: 'Bạn Xuân: hút lồng đèn và xu lộc từ xa hơn 70%.', buff: { magnet: 1.7, chip: 'Hút Lộc', short: 'Hút' },
    accentColor: '#7FE8FF', wishTitle: 'Rồng Mây Gặp Hội', wishText: 'Như rồng gặp mây, năm nay thời cơ tới tấp, công danh cứ thế bay cao.', reward: 200,
  },
  {
    id: 'ti', order: 5, vietName: 'TỴ', animal: 'Rắn', relationTag: 'banxuan', islet: 'W', spot: { x: 0.6, z: -0.95 },
    encounterType: 'CHIME_RHYTHM', buffDesc: 'Bạn Xuân: giữ combo lâu hơn 50%.', buff: { comboWindow: 1.5, chip: 'Combo+', short: 'Combo' },
    accentColor: '#6EE7A8', wishTitle: 'Khôn Khéo Vẹn Toàn', wishText: 'Mềm mại mà vững vàng, khôn khéo mà chân thành: lời nói nào cũng được lắng nghe.', reward: 200,
  },
  {
    id: 'than', order: 8, vietName: 'THÂN', animal: 'Khỉ', relationTag: 'banxuan', islet: 'W', spot: { x: 0.85, z: 0.75 },
    encounterType: 'CHASE_CATCH', buffDesc: 'Bạn Xuân: lồng đèn trên cầu mọc lại nhanh gấp đôi.', buff: { respawn: 0.5, chip: 'Đào Tiên', short: 'Đào' },
    accentColor: '#FFC48A', wishTitle: 'Vui Như Khỉ Hái Đào', wishText: 'Ngày nào cũng có chuyện vui, đi đâu cũng có quà, tiếng cười chẳng lúc nào ngớt.', reward: 200,
  },
  {
    id: 'dau', order: 9, vietName: 'DẬU', animal: 'Gà', relationTag: 'banxuan', islet: 'W', spot: { x: -0.65, z: 1.35 },
    encounterType: 'CHIME_RHYTHM', buffDesc: 'Bạn Xuân: đèn trụ cầu mây sáng rực từ xa.', buff: { bollard: 1.8, chip: 'Sáng Cầu', short: 'Sáng' },
    accentColor: '#FF7A59', wishTitle: 'Gáy Vang Đón Sáng', wishText: 'Sáng nào cũng tỉnh táo, việc nào cũng đúng giờ, tin vui vang xa như tiếng gà gáy sớm.', reward: 200,
  },
  {
    id: 'tuat', order: 10, vietName: 'TUẤT', animal: 'Chó', relationTag: 'banxuan', islet: 'W', spot: { x: 0.95, z: -0.05 },
    encounterType: 'CHASE_CATCH', buffDesc: 'Bạn Xuân: La Bàn đánh hơi ra lồng đèn lộc trên cầu.', buff: { sniff: true, chip: 'Đánh Hơi', short: 'Hơi' },
    accentColor: '#E8C48A', wishTitle: 'Bạn Bè Trung Hậu', wishText: 'Bên mình luôn có người bạn tốt, giữ lời, giữ tình, giữ cả lộc cho nhà.', reward: 200,
  },
];

export const ZODIAC_BY_ID: Record<CompanionId, ZodiacDef> = Object.fromEntries(ZODIACS.map((z) => [z.id, z])) as Record<CompanionId, ZodiacDef>;

/** All twelve in zodiac order, for the "12 Con Giáp" collection tab (Mùi is the host, always unlocked). */
export const ZODIAC_ORDER: readonly ZodiacId[] = ['ty', 'suu', 'dan', 'mao', 'thin', 'ti', 'ngo', 'mui', 'than', 'dau', 'tuat', 'hoi'];
export const ZODIAC_NAMES: Record<ZodiacId, string> = {
  ty: 'TÝ', suu: 'SỬU', dan: 'DẦN', mao: 'MÃO', thin: 'THÌN', ti: 'TỴ', ngo: 'NGỌ', mui: 'MÙI', than: 'THÂN', dau: 'DẬU', tuat: 'TUẤT', hoi: 'HỢI',
};
export const ZODIAC_ANIMALS: Record<ZodiacId, string> = {
  ty: 'Chuột', suu: 'Trâu', dan: 'Hổ', mao: 'Mèo', thin: 'Rồng', ti: 'Rắn', ngo: 'Ngựa', mui: 'Dê', than: 'Khỉ', dau: 'Gà', tuat: 'Chó', hoi: 'Heo',
};

export function isCompanion(id: string): id is CompanionId {
  return id in ZODIAC_BY_ID;
}

export interface CombinedBuffs {
  speed: number;
  scoreMult: number;
  trail: boolean;
  flame: boolean;
  buttMult: number;
  jackpot: number;
  magnet: number;
  comboWindow: number;
  respawn: number;
  bollard: number;
  sniff: boolean;
  lanternBonus: number;
  chips: BuffChip[];
}

/** Combined buffs of every recruited companion (neutral values when nobody has joined). */
export function combinedBuffs(recruited: readonly CompanionId[]): CombinedBuffs {
  const out: CombinedBuffs = { speed: 1, scoreMult: 1, trail: false, flame: false, buttMult: 1, jackpot: 1, magnet: 1, comboWindow: 1, respawn: 1, bollard: 1, sniff: false, lanternBonus: 0, chips: [] };
  for (const id of recruited) {
    const b = ZODIAC_BY_ID[id]?.buff;
    if (!b) continue;
    if (b.speed) out.speed *= b.speed;
    if (b.dash) {
      out.speed *= b.dash;
      out.flame = true;
    }
    if (b.scoreMult) out.scoreMult *= b.scoreMult;
    if (b.trail) out.trail = true;
    if (b.buttMult) out.buttMult *= b.buttMult;
    if (b.jackpot) out.jackpot *= b.jackpot;
    if (b.magnet) out.magnet *= b.magnet;
    if (b.comboWindow) out.comboWindow *= b.comboWindow;
    if (b.respawn) out.respawn *= b.respawn;
    if (b.bollard) out.bollard *= b.bollard;
    if (b.sniff) out.sniff = true;
    if (b.lanternBonus) out.lanternBonus += b.lanternBonus;
    if (b.chip) out.chips.push({ label: b.chip, short: b.short ?? b.chip });
  }
  return out;
}
