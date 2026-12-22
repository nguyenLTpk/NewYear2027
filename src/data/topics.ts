/**
 * What to leave behind + the wish it turns into, grouped by who it is for. Friendly to every age: nothing about money,
 * marriage, getting hired or fired, weight or looks. `leave` ≤ 24 characters, `wish` ≤ 120.
 */
export type Circle = 'all' | 'elders' | 'parents' | 'love' | 'friends' | 'work';

export interface Topic {
  leave: string;
  wish: string;
  circle: Circle;
}

/** `play`: a friendly challenge may be attached (never for elders, parents or teachers). */
export const CIRCLES: readonly { id: Circle; label: string; play: boolean }[] = [
  { id: 'all', label: 'Mọi người', play: true },
  { id: 'elders', label: 'Ông bà', play: false },
  { id: 'parents', label: 'Bố mẹ', play: false },
  { id: 'love', label: 'Người thương', play: true },
  { id: 'friends', label: 'Bạn bè', play: true },
  { id: 'work', label: 'Thầy cô, đồng nghiệp', play: false },
];

export const TOPICS: readonly Topic[] = [
  { circle: 'all', leave: 'Những đêm thiếu ngủ', wish: 'Năm mới ngủ ngon hơn, sáng dậy thấy đời dễ thương hơn một chút nhé!' },
  { circle: 'all', leave: 'Những ngày mệt nhoài', wish: 'Chúc năm Mùi có thật nhiều buổi chiều thong thả, chẳng phải chạy theo điều gì.' },
  { circle: 'all', leave: 'Nghĩ nhiều quá mức', wish: 'Bớt nghĩ một chút, cười thêm một chút. Chuyện gì rồi cũng có lối ra.' },
  { circle: 'all', leave: 'Kẹt xe giờ tan tầm', wish: 'Năm mới đèn xanh suốt đường, về tới nhà cơm còn nóng hổi!' },
  { circle: 'all', leave: 'Nỗi buồn năm cũ', wish: 'Chuyện cũ để lại phía sau. Phía trước là nắng, là hoa và những người thương bạn.' },

  { circle: 'elders', leave: 'Cơn đau lưng dai dẳng', wish: 'Kính chúc năm mới lưng khỏe, gối êm, đi chơi Tết cả ngày không mỏi!' },
  { circle: 'elders', leave: 'Những đêm trở giấc', wish: 'Kính chúc ông bà ngủ một mạch tới sáng, dậy pha ấm trà nghe chim hót.' },
  { circle: 'elders', leave: 'Những ngày vắng con cháu', wish: 'Năm nay con cháu về thường xuyên hơn, nhà lúc nào cũng rộn tiếng cười.' },
  { circle: 'elders', leave: 'Cái lạnh nhức xương', wish: 'Chúc ông bà năm mới ấm áp, khỏe khoắn, sáng nào cũng thong dong dạo vài vòng.' },
  { circle: 'elders', leave: 'Tìm kính cả buổi', wish: 'Kính để đâu nhớ đó, báo đọc rõ từng chữ, chuyện xưa kể hoài không quên!' },

  { circle: 'parents', leave: 'Những bữa cơm vội', wish: 'Mong nhà mình năm nay đủ mặt thường xuyên hơn, cơm nóng lâu hơn, chuyện kể dài hơn.' },
  { circle: 'parents', leave: 'Những lần lo cho con', wish: 'Con lớn rồi. Năm nay bố mẹ bớt lo một chút, đi chơi nhiều thêm một chút nhé!' },
  { circle: 'parents', leave: 'Cuộc gọi vội của con', wish: 'Năm nay con sẽ gọi về lâu hơn, và về nhà còn nhiều hơn gọi.' },
  { circle: 'parents', leave: 'Việc nhà không tên', wish: 'Năm mới bố mẹ được nghỉ tay sớm, việc nhà đã có cả nhà cùng làm.' },
  { circle: 'parents', leave: 'Những đêm chờ cửa', wish: 'Năm nay ai cũng về sớm, để bố mẹ yên lòng ngủ một giấc thật ngon.' },

  { circle: 'love', leave: 'Những ngày xa nhau', wish: 'Năm mới bớt nhìn nhau qua màn hình, thêm nhiều sáng thức dậy là thấy nhau.' },
  { circle: 'love', leave: 'Những lời chưa dám nói', wish: 'Năm nay mạnh dạn hơn nhé. Biết đâu người ta cũng đang đợi mình nói trước.' },
  { circle: 'love', leave: 'Giận nhau quá ba câu', wish: 'Năm mới giận chưa quá ba câu đã làm lành, mà làm lành thì lâu hơn giận.' },
  { circle: 'love', leave: 'Xem mà không trả lời', wish: 'Năm nay nhắn là trả lời, trả lời là thật lòng, thật lòng là gặp nhau luôn!' },
  { circle: 'love', leave: 'Những lần đến trễ', wish: 'Buổi hẹn nào cũng đúng giờ, quán quen lúc nào cũng còn bàn đẹp cho hai đứa.' },

  { circle: 'friends', leave: 'Những lần lỡ hẹn', wish: 'Năm nay hẹn là gặp, gặp là vui, vui là quên cả giờ về!' },
  { circle: 'friends', leave: 'Tin nhắn chưa trả lời', wish: 'Năm mới mình nhắn nhau nhiều hơn, gặp nhau lâu hơn nhé!' },
  { circle: 'friends', leave: 'Bùng kèo phút chót', wish: 'Hội mình năm nay hẹn là đi, đi là đủ, đủ là vui!' },
  { circle: 'friends', leave: 'Nhóm chat im lìm', wish: 'Năm mới nhóm chat rôm rả trở lại, còn ảnh dìm thì chỉ giữ trong nhóm thôi nhé!' },
  { circle: 'friends', leave: 'Báo thức lần thứ năm', wish: 'Chúc bạn năm nay ngủ đủ giấc, báo thức kêu một lần là dậy, dậy là tươi!' },
  { circle: 'friends', leave: 'Quên áo mưa ở nhà', wish: 'Ra đường gặp nắng, về nhà mới mưa, lúc nào cũng khô ráo và tươi tỉnh!' },

  { circle: 'work', leave: 'Deadline lúc nửa đêm', wish: 'Chúc năm Mùi việc xong trước giờ tan, tối về chỉ còn lo ăn gì cho ngon!' },
  { circle: 'work', leave: 'Cuộc họp dài lê thê', wish: 'Năm mới họp ngắn, việc gọn, chiều về còn kịp ngắm hoàng hôn.' },
  { circle: 'work', leave: 'Xấp bài chưa chấm', wish: 'Kính chúc thầy cô năm mới học trò ngoan, bài viết sạch đẹp, giọng nói luôn khỏe!' },
  { circle: 'work', leave: 'Máy treo lúc cần gấp', wish: 'Máy móc năm nay ngoan ngoãn: lưu là có, mở là chạy, in là ra!' },
  { circle: 'work', leave: 'Email gửi thiếu file', wish: 'Năm mới gửi là đủ, kiểm là đúng, xong việc là được nghỉ ngơi trọn vẹn.' },
];

/** First draft of a reply: suits any age and relation, and repeats nothing from the wish that was received. */
export const REPLY: Topic = { circle: 'all', leave: 'Nỗi buồn năm cũ', wish: 'Cảm ơn vì lời chúc thật ấm lòng. Chúc năm mới bình an, khỏe mạnh và thật nhiều niềm vui!' };

export const topicsFor = (c: Circle): readonly Topic[] => TOPICS.filter((t) => t.circle === c);
