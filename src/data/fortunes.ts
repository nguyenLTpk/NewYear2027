export type FortuneCategory = 'elders' | 'family' | 'love' | 'friends' | 'work';
export type FortuneRarity = 'normal' | 'celestial';

export interface Fortune {
  id: string;
  category: FortuneCategory;
  title: string;
  text: string;
  rarity: FortuneRarity;
}

export const CATEGORY_LABEL: Record<FortuneCategory, string> = {
  elders: 'Ông bà · Cha mẹ',
  family: 'Gia đình',
  love: 'Người thương',
  friends: 'Bạn bè',
  work: 'Học hành & Sự nghiệp',
};

/** "Gửi cho ai?" in the share modal: each relation narrows the wish list to fitting categories. */
export interface Relation {
  id: string;
  label: string;
  categories: readonly FortuneCategory[];
}

export const RELATIONS: readonly Relation[] = [
  { id: 'all', label: 'Mọi người', categories: ['elders', 'family', 'love', 'friends', 'work'] },
  { id: 'ongba', label: 'Ông bà', categories: ['elders'] },
  { id: 'chame', label: 'Bố mẹ', categories: ['elders', 'family'] },
  { id: 'nguoithuong', label: 'Người thương', categories: ['love'] },
  { id: 'banbe', label: 'Bạn bè', categories: ['friends'] },
  { id: 'dongnghiep', label: 'Thầy cô · Đồng nghiệp', categories: ['work'] },
];

export const FORTUNES: readonly Fortune[] = [
  // ── Ông bà · Cha mẹ ────────────────────────────────────
  { id: 'e1', category: 'elders', rarity: 'normal', title: 'Dẻo Dai Như Dê Núi', text: 'Ông bà mạnh khỏe, cha mẹ dẻo dai như dê núi, cả nhà quên luôn đường ra tiệm thuốc.' },
  { id: 'e2', category: 'elders', rarity: 'normal', title: 'Ăn Ngon Ngủ Kỹ', text: 'Năm mới ăn ngon miệng, ngủ trọn giấc, sáng nào thức dậy cũng thấy nhẹ người và vui vẻ.' },
  { id: 'e3', category: 'elders', rarity: 'normal', title: 'Con Cháu Đầy Nhà', text: 'Tết này con cháu về đông đủ, ríu rít quanh nhà, mâm cỗ chật chỗ mà lòng thì rộng thênh thang.' },
  { id: 'e4', category: 'elders', rarity: 'normal', title: 'Ngày Nào Cũng Như Tết', text: 'Mỗi ngày trong năm đều vui như sáng mùng Một: trà ngon, bạn cũ ghé chơi, chuyện xưa kể mãi chẳng chán.' },
  { id: 'e5', category: 'elders', rarity: 'celestial', title: 'Phúc Thọ Song Toàn', text: 'Phúc như Đông Hải, thọ tỷ Nam Sơn. Chúc sống vui, sống khỏe, sống thật lâu bên con cháu.' },
  { id: 'e6', category: 'elders', rarity: 'celestial', title: 'Gốc Vững Cành Xanh', text: 'Như cây mai già trổ hoa mỗi Tết, gia đình mình năm nào cũng thêm vững gốc, thêm sum suê.' },
  // ── Gia đình ───────────────────────────────────────────
  { id: 'f1', category: 'family', rarity: 'normal', title: 'Nhà Đầy Tiếng Cười', text: 'Chúc mái ấm lúc nào cũng rộn tiếng cười, mâm cơm đủ mặt, chuyện kể mãi chẳng hết.' },
  { id: 'f2', category: 'family', rarity: 'normal', title: 'Thuận Buồm Xuôi Gió', text: 'Việc lớn việc nhỏ đều thuận buồm xuôi gió, đi đến đâu cũng gặp người tử tế dang tay.' },
  { id: 'f3', category: 'family', rarity: 'normal', title: 'Bình An Mỗi Ngày', text: 'Ra đường bình an, về nhà ấm áp. Chúc mỗi ngày của năm mới đều nhẹ nhàng như một sáng mùng Một.' },
  { id: 'f4', category: 'family', rarity: 'normal', title: 'Sum Vầy Bên Bếp Lửa', text: 'Dù đi xa đến đâu, Tết này ai cũng kịp về, quây quần bên nồi bánh chưng đỏ lửa đêm Giao Thừa.' },
  { id: 'f5', category: 'family', rarity: 'celestial', title: 'Phúc Như Nước Thiên Hà', text: 'Phúc như nước Thiên Hà chảy mãi không cạn, lộc như hoa nở kín cành suốt bốn mùa.' },
  { id: 'f6', category: 'family', rarity: 'celestial', title: 'Cửa Nhà Rộng Mở', text: 'Năm Đinh Mùi gõ cửa mang theo an khang: nhà thêm ấm, bếp thêm thơm, lòng người thêm gần.' },
  // ── Người thương ───────────────────────────────────────
  { id: 'l1', category: 'love', rarity: 'normal', title: 'Crush Rep Liền Tay', text: 'Crush xem là rep, rep là có tâm, có tâm là có duyên. Năm Mùi tạm biệt cảnh “đã xem” nhé!' },
  { id: 'l2', category: 'love', rarity: 'normal', title: 'Hẹn Hò Đúng Giờ', text: 'Buổi hẹn nào cũng đúng giờ, quán nào cũng còn bàn đẹp, ảnh chụp chung tấm nào cũng ưng.' },
  { id: 'l3', category: 'love', rarity: 'normal', title: 'Giận Chưa Quá Ba Câu', text: 'Giận nhau chưa quá ba câu đã làm lành, và cuối mỗi lần làm lành luôn là một cái ôm.' },
  { id: 'l4', category: 'love', rarity: 'normal', title: 'Tết Này Ra Mắt', text: 'Tết này dắt tay nhau về ra mắt, hai bên gia đình gật đầu cái rụp, họ hàng chỉ còn hỏi “bao giờ cưới?”.' },
  { id: 'l5', category: 'love', rarity: 'celestial', title: 'Chỉ Hồng Giữa Ngân Hà', text: 'Dê Ngọc buộc chỉ hồng giữa dải Ngân Hà: người thương đến đúng lúc và ở lại thật lâu.' },
  { id: 'l6', category: 'love', rarity: 'celestial', title: 'Thương Như Thuở Ban Đầu', text: 'Bao mùa Tết qua đi, hai bạn vẫn thương nhau như lần đầu nắm tay ngắm pháo hoa Giao Thừa.' },
  // ── Bạn bè ─────────────────────────────────────────────
  { id: 'b1', category: 'friends', rarity: 'normal', title: 'Ví Dày Như Bánh Chưng', text: 'Năm Mùi ví căng như bánh chưng ngày Tết: chuyển khoản đến tới tấp, hóa đơn đi đâu mất tăm.' },
  { id: 'b2', category: 'friends', rarity: 'normal', title: 'Ngủ Đủ Tám Tiếng', text: 'Chúc bạn năm nay ngủ đủ tám tiếng mà vẫn kịp mọi việc, báo thức chỉ còn là đồ trang trí.' },
  { id: 'b3', category: 'friends', rarity: 'normal', title: 'Hội Bạn Không Bùng Kèo', text: 'Hội bạn năm nay hẹn là đi, đi là đủ, đủ là vui. Không ai bùng kèo thêm một lần nào nữa!' },
  { id: 'b4', category: 'friends', rarity: 'normal', title: 'Ăn Tết Không Lo Cân', text: 'Bánh mứt cứ ăn, cân nặng cứ đứng yên. Mọi calo năm Mùi đều hóa thành năng lượng tích cực.' },
  { id: 'b5', category: 'friends', rarity: 'celestial', title: 'Hào Quang Nhân Vật Chính', text: 'Năm 2027 bạn là nhân vật chính: đi đâu cũng có nhạc nền, làm gì cũng có ánh sáng đẹp.' },
  { id: 'b6', category: 'friends', rarity: 'celestial', title: 'Lương Lên Như Thác Ngược', text: 'Như thác Thiên Hà chảy ngược lên trời, thu nhập của bạn năm nay chỉ có một chiều: đi lên.' },
  // ── Học hành & Sự nghiệp ───────────────────────────────
  { id: 'w1', category: 'work', rarity: 'normal', title: 'Thi Đâu Trúng Đó', text: 'Học tủ trúng tủ, đề nào cũng quen, bút chạy đều tay và điểm số nở rộ như hoa sáng mùng Một.' },
  { id: 'w2', category: 'work', rarity: 'normal', title: 'Deadline Hiền Như Cừu', text: 'Deadline năm nay ngoan như cừu non: đến từ từ, đi nhẹ nhàng, không bao giờ dồn vào đêm Chủ nhật.' },
  { id: 'w3', category: 'work', rarity: 'normal', title: 'Việc Gì Cũng Trơn Tru', text: 'Kế hoạch nào cũng chạy ngay từ lần đầu, máy móc ngoan ngoãn, họp ít mà việc vẫn xong sớm.' },
  { id: 'w4', category: 'work', rarity: 'normal', title: 'Sếp Khen, Thưởng Đến', text: 'Dự án nào cũng về đích sớm, sếp khen trước mặt, thưởng Tết đến còn nhanh hơn lời khen.' },
  { id: 'w5', category: 'work', rarity: 'celestial', title: 'Thăng Tiến Như Dê Leo Núi', text: 'Dê leo vách đá chẳng ngại dốc cao: sự nghiệp của bạn cũng bước vững, lên đều, chạm đỉnh lúc nào không hay.' },
  { id: 'w6', category: 'work', rarity: 'celestial', title: 'Học Bổng Gõ Cửa', text: 'Học bổng tìm đến tận nhà, thầy cô khen hết lời, kiến thức vào đầu nhanh như Wi-Fi mới lắp.' },
];

export function getFortune(id: string): Fortune | undefined {
  return FORTUNES.find((f) => f.id === id);
}

/** Pick a wish of the requested rarity, preferring ones the player hasn't unlocked yet. */
export function pickFortune(rarity: FortuneRarity, unlocked: readonly string[], rand: () => number = Math.random): Fortune {
  const pool = FORTUNES.filter((f) => f.rarity === rarity);
  const fresh = pool.filter((f) => !unlocked.includes(f.id));
  const source = fresh.length > 0 ? fresh : pool;
  return source[Math.floor(rand() * source.length) % source.length];
}
