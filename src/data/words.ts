import type { Outcome } from '../game';

/** Words people ask for at Tết. Nothing about money, marriage, careers or looks. */
export interface Word {
  id: string;
  word: string;
  meaning: string;
}

export const WORDS: readonly Word[] = [
  { id: 'an', word: 'An', meaning: 'Lòng yên, nhà ấm, đi đâu cũng bình an.' },
  { id: 'vui', word: 'Vui', meaning: 'Mỗi ngày có ít nhất một chuyện để cười.' },
  { id: 'phuc', word: 'Phúc', meaning: 'Sống hiền gặp lành, phúc về đầy cửa.' },
  { id: 'khoe', word: 'Khỏe', meaning: 'Ăn ngon, ngủ sâu, đi xa không mỏi.' },
  { id: 'thuong', word: 'Thương', meaning: 'Thương được người, và được người thương.' },
  { id: 'dung', word: 'Dũng', meaning: 'Run cũng được, miễn là vẫn bước tới.' },
  { id: 'tho', word: 'Thọ', meaning: 'Sống lâu, sống khỏe, sống vui cùng con cháu.' },
  { id: 'tinh', word: 'Tĩnh', meaning: 'Ngoài kia ồn ào, trong lòng vẫn lặng.' },
  { id: 'hoa', word: 'Hòa', meaning: 'Nhường nhau một câu, vui cả một nhà.' },
  { id: 'nhan', word: 'Nhẫn', meaning: 'Chậm một nhịp để khỏi tiếc về sau.' },
  { id: 'ben', word: 'Bền', meaning: 'Đi chậm mà đi hoài thì cũng tới.' },
  { id: 'sang', word: 'Sáng', meaning: 'Mắt sáng, lòng sáng, đường phía trước cũng sáng.' },
];

export const wordById = (id: string): Word | undefined => WORDS.find((w) => w.id === id);

/** The hit writes the word: how it looks, and why (`flat`: the same reason on the page without 3D). */
export const STYLES: Record<Outcome, { code: string; name: string; why: string; flat: string }> = {
  perfect: { code: 'p', name: 'nét bay bổng', why: 'Húc trúng vạch vàng', flat: 'Thả đúng lúc viền sáng' },
  good: { code: 'g', name: 'nét vững vàng', why: 'Húc chắc tay', flat: 'Thả gần đúng lúc' },
  weak: { code: 'w', name: 'nét run run', why: 'Húc hơi hụt', flat: 'Thả hơi sớm' },
  over: { code: 'o', name: 'nét lem móng dê', why: 'Trượt chân mất rồi', flat: 'Giữ quá lâu' },
};

export interface WrittenWord {
  word: Word;
  style: Outcome;
}

export const encodeWord = (w: WrittenWord): string => `${w.word.id}-${STYLES[w.style].code}`;

export function decodeWord(v: unknown): WrittenWord | null {
  if (typeof v !== 'string') return null;
  const m = /^([a-z]+)-([pgwo])$/.exec(v);
  if (!m) return null;
  const [, id, code] = m;
  const word = wordById(id);
  const style = (Object.keys(STYLES) as Outcome[]).find((k) => STYLES[k].code === code);
  return word && style ? { word, style } : null;
}

/** Up to three words to choose from. While some were never asked for, only those are offered (the last rounds offer fewer). */
export function offerWords(seen: readonly string[], rand: () => number = Math.random): Word[] {
  const mix = (l: Word[]) => l.map((w) => ({ w, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.w);
  const fresh = WORDS.filter((w) => !seen.includes(w.id));
  return mix(fresh.length ? fresh : [...WORDS]).slice(0, 3);
}
