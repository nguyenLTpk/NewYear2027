/**
 * What to leave behind + the wish it turns into. Friendly to every age: nothing about money, marriage,
 * getting hired or fired, weight or looks. `leave` ≤ 24 characters, `wish` ≤ 120.
 */
export type Circle = 'all' | 'elders' | 'family' | 'friends' | 'love' | 'work';

export interface Topic {
  leave: string;
  wish: string;
  circle: Circle;
}

export const TOPICS: readonly Topic[] = [
  { circle: 'all', leave: 'Những đêm thiếu ngủ', wish: 'Năm mới ngủ ngon hơn, sáng dậy thấy đời dễ thương hơn một chút nhé!' },
  { circle: 'all', leave: 'Những ngày mệt nhoài', wish: 'Chúc năm Mùi có thật nhiều buổi chiều thong thả, chẳng phải chạy theo điều gì.' },
  { circle: 'all', leave: 'Nghĩ nhiều quá mức', wish: 'Bớt nghĩ một chút, cười thêm một chút. Chuyện gì rồi cũng có lối ra.' },
  { circle: 'friends', leave: 'Những lần lỡ hẹn', wish: 'Năm nay hẹn là gặp, gặp là vui, vui là quên cả giờ về!' },
  { circle: 'friends', leave: 'Tin nhắn chưa trả lời', wish: 'Năm mới mình nhắn nhau nhiều hơn, gặp nhau lâu hơn nhé!' },
  { circle: 'elders', leave: 'Cơn đau lưng dai dẳng', wish: 'Kính chúc năm mới lưng khỏe, gối êm, đi chơi Tết cả ngày không mỏi!' },
  { circle: 'family', leave: 'Những bữa cơm vội', wish: 'Mong nhà mình năm nay đủ mặt thường xuyên hơn, cơm nóng lâu hơn, chuyện kể dài hơn.' },
  { circle: 'love', leave: 'Những ngày xa nhau', wish: 'Năm mới bớt nhìn nhau qua màn hình, thêm nhiều sáng thức dậy là thấy nhau.' },
  { circle: 'work', leave: 'Deadline lúc nửa đêm', wish: 'Chúc năm Mùi việc xong trước giờ tan, tối về chỉ còn lo ăn gì cho ngon!' },
  { circle: 'all', leave: 'Kẹt xe giờ tan tầm', wish: 'Năm mới đèn xanh suốt đường, về tới nhà cơm còn nóng hổi!' },
  { circle: 'love', leave: 'Những lời chưa dám nói', wish: 'Năm nay mạnh dạn hơn nhé. Biết đâu người ta cũng đang đợi mình nói trước.' },
  { circle: 'all', leave: 'Nỗi buồn năm cũ', wish: 'Chuyện cũ để lại phía sau. Phía trước là nắng, là hoa và những người thương bạn.' },
];
