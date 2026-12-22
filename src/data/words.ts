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

/** The hit writes the word: how it looks, and why. */
export const STYLES: Record<Outcome, { code: string; name: string; why: string }> = {
  perfect: { code: 'p', name: 'nét bay bổng', why: 'Húc trúng vạch vàng' },
  good: { code: 'g', name: 'nét vững vàng', why: 'Húc chắc tay' },
  weak: { code: 'w', name: 'nét run run', why: 'Húc hơi hụt' },
  over: { code: 'o', name: 'nét lem móng dê', why: 'Trượt chân mất rồi' },
};

export interface WrittenWord {
  word: Word;
  style: Outcome;
}

export const encodeWord = (w: WrittenWord): string => `${w.word.id}-${STYLES[w.style].code}`;

export function decodeWord(v: unknown): WrittenWord | null {
  if (typeof v !== 'string') return null;
  const [id, code] = v.split('-');
  const word = wordById(id);
  const style = (Object.keys(STYLES) as Outcome[]).find((k) => STYLES[k].code === code);
  return word && style ? { word, style } : null;
}

/** Three words to choose from: ones never asked for come first. */
export function offerWords(seen: readonly string[], rand: () => number = Math.random): Word[] {
  const mix = (l: Word[]) => l.map((w) => ({ w, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.w);
  const fresh = mix(WORDS.filter((w) => !seen.includes(w.id)));
  const rest = mix(WORDS.filter((w) => seen.includes(w.id)));
  return [...fresh, ...rest].slice(0, 3);
}
