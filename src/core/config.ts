/** World-space layout and tuning constants shared by every module. */

export const ISLAND_TOP = 2.0; // y of the moss cap surface when the island has fully risen
export const ISLAND_RADIUS = 3.3;
export const LAKE_Y = -2.2;
export const ISLAND_SUBMERGED_Y = -9.5; // island offset (relative to rest) before the reveal

export const GOAT_Z = 0.9; // gameplay plane (goat + lanterns live around this z)
export const GOAT_SCALE = 1.55;
export const GOAT_RADIUS = 0.72;
export const GOAT_LAND_HALF_X = 2.2;

export const GRAVITY = 18;
export const LAUNCH_SPEED_MIN = 7.5;
export const LAUNCH_SPEED_MAX = 17.8;
export const CHARGE_TIME = 1.1;

export const LANTERN_RADIUS = 0.42;
export const LANTERN_Y_MIN = ISLAND_TOP + 2.4;
export const LANTERN_Y_MAX = ISLAND_TOP + 8.3;

export const DROPS_TARGET = 8;
export const REVEAL_DURATION = 2.8;
export const CLIMAX_BUTTON_DELAY = 6.4;

export const CLIMAX_CENTER_Y = ISLAND_TOP + 8.2;
export const CLIMAX_CENTER_Z = -1.5;

export const PALETTE = {
  skyTop: '#091326',
  skyHorizon: '#0F3A4A',
  vermilion: '#C8282B',
  obsidian: '#161215',
  gold: '#F6C85F',
  ivory: '#EDE8DC',
  cobalt: '#1F4E8C',
  celestial: '#B7F0FF',
  maiA: '#F6C85F',
  maiB: '#FFD84D',
  daoA: '#FF9EBB',
  daoB: '#F26D96',
} as const;

/** Vietnamese pentatonic scale C5 D5 F5 G5 A5 C6 (Hz). */
export const PENTATONIC = [523.25, 587.33, 698.46, 783.99, 880.0, 1046.5] as const;

/* ── living-world upgrade ── */

/** Short press threshold: below this a tap tries hotspots first, above it always charges a jump. */
export const TAP_MS = 180;
export const MAX_WISH_LANTERNS = 12;
export const WISH_LANTERN_MAX_CHARS = 48;
export const HOTSPOT_CUE_SECONDS = 12;

/** World-evolution tier label for a given drop count (0..8). */
export function tierLabel(drops: number): string {
  if (drops >= 8) return 'Khai Xuân';
  if (drops >= 7) return 'Cộng Hưởng';
  if (drops >= 5) return 'Hội Hoa Đăng';
  if (drops >= 3) return 'Vòng Thiên Văn';
  if (drops >= 1) return 'Hoa Nở · Đom Đóm';
  return 'Nụ Xuân';
}

/** Tier index changes at 1, 3, 5, 7, 8 drops. */
export function tierIndex(drops: number): number {
  return drops >= 8 ? 5 : drops >= 7 ? 4 : drops >= 5 ? 3 : drops >= 3 ? 2 : drops >= 1 ? 1 : 0;
}
