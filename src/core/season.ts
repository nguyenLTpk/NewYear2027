/** Wording follows Vietnam time: end of 2026, the weeks before Tết, then Tết itself. */
export type Season = 'cuoi-nam' | 'giap-tet' | 'tet';

const NEW_YEAR = Date.UTC(2026, 11, 31, 17, 0, 0); // 00:00 1 Jan 2027, UTC+7
const TET = Date.UTC(2027, 1, 5, 17, 0, 0); // 00:00 6 Feb 2027, UTC+7

export interface SeasonCopy {
  id: Season;
  /** Header printed on the calendar. */
  header: string;
  /** First line for visitors without a personal link. */
  lead: string;
  /** Closing line under a wish. */
  greet: string;
}

const COPY: Record<Season, SeasonCopy> = {
  'cuoi-nam': { id: 'cuoi-nam', header: 'NĂM 2026', lead: 'Trước khi sang 2027, để Mùi giúp bạn bỏ lại một điều.', greet: 'Chúc mừng năm mới 2027!' },
  'giap-tet': { id: 'giap-tet', header: 'BÍNH NGỌ', lead: 'Trước thềm Đinh Mùi, để Mùi giúp bạn bỏ lại một điều.', greet: 'Hẹn gặp ở Tết Đinh Mùi!' },
  tet: { id: 'tet', header: 'BÍNH NGỌ', lead: 'Đầu năm Đinh Mùi, để Mùi húc bay giúp bạn một chuyện cũ.', greet: 'Chúc mừng năm mới Đinh Mùi!' },
};

export function seasonAt(ms: number): SeasonCopy {
  return COPY[ms < NEW_YEAR ? 'cuoi-nam' : ms < TET ? 'giap-tet' : 'tet'];
}
