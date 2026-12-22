/** Tủ Phụ Kiện Khai Xuân: procedural accessories for Dê Ngọc, unlocked with banked Lộc (store.wallet). */
export interface AccessoryDef {
  id: AccessoryId;
  name: string;
  desc: string;
  cost: number;
  /** Swatch colour for the wardrobe card. */
  swatch: string;
}

export type AccessoryId = 'khan' | 'mao' | 'vong' | 'sung';

export const ACCESSORIES: readonly AccessoryDef[] = [
  { id: 'khan', name: 'Khăn Đỏ Tết', desc: 'Khăn len đỏ thêu chỉ vàng, hai vạt bay theo bước chạy.', cost: 400, swatch: '#d42a2a' },
  { id: 'mao', name: 'Mũ Mão Vàng', desc: 'Mũ cánh chuồn sơn son thếp vàng giữa hai sừng.', cost: 600, swatch: '#f6c85f' },
  { id: 'vong', name: 'Vòng Ngọc Bích', desc: 'Chuỗi hạt ngọc bích xanh biếc, lấp lánh dưới trăng.', cost: 800, swatch: '#3fbf8f' },
  { id: 'sung', name: 'Sừng Vàng Ròng', desc: 'Đôi sừng xoắn dát vàng ròng, rực sáng khi húc đèn.', cost: 1200, swatch: '#ffd24a' },
];

export const isAccessory = (id: string): id is AccessoryId => ACCESSORIES.some((a) => a.id === id);
