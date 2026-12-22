# Mùi Húc Bay: tiêu chí nghiệm thu

Codex (Project Manager kiêm Tester) đặt tiêu chí và duyệt từng phần. Claude Code (Senior Product Developer) làm và tự
kiểm trước bằng `scripts/qa.py`. **[B]** là bắt buộc. Kích thước chuẩn: 390×844, 360×640, 1440×900.

## Phần 1. Cú húc
1. **[B]** Mở trang thấy ngay Mùi và khối chữ. Không intro, không nút bắt đầu, tối đa một hướng dẫn thao tác.
2. **[B]** Trên điện thoại Mùi rộng 32–48 % màn hình; mắt, sừng, mặt khối và toàn bộ chữ không bị che hoặc cắt.
3. **[B]** Giữ có phản hồi trong 100 ms, thả là húc. Chuột và cảm ứng đều chạy.
4. **[B]** Bốn kết quả (yếu, tốt, hoàn hảo, quá đà) theo thời gian giữ, hoạt ảnh riêng, đều phá khối.
5. **[B]** Vỡ thành ít nhất 12 mảnh độc lập, chữ vỡ theo bề mặt. Không bloom.
6. **[B]** Từ lúc thả đến bình minh trọn vẹn ≤ 4 giây. Không kẹt sau 20 lượt liên tiếp.
7. Giả lập CPU chậm 4 lần vẫn ≥ 30 FPS. Chạm để bỏ qua hoạt ảnh kết quả.

## Phần 2. Vòng gửi quà
1. **[B]** Cú húc nào cũng mở trọn lời chúc bằng chữ HTML, đọc được cả 120 ký tự.
2. **[B]** Link giữ đúng bốn trường, nguyên tiếng Việt, emoji, ký tự đặc biệt.
3. **[B]** Link cũ `?gift=` mở được, link hỏng không gây lỗi, nội dung nhập không chạy HTML/script.
4. **[B]** Soạn lời: khối cập nhật ≤ 150 ms, giới hạn 24/120 ký tự, không tràn khi mở bàn phím.
5. **[B]** Gửi bằng Web Share hoặc sao chép link; hủy chia sẻ không mất dữ liệu.
6. **[B]** Ảnh PNG cạnh dài ≥ 1080 px, đúng khoảnh khắc va chạm, không dính giao diện.
7. Ít nhất 8 mẫu lời chúc, tránh tiền bạc, hôn nhân, được mất việc, cân nặng.

## Phần 3. Hoàn thiện
1. **[B]** Chơi lại ≤ 1 giây. Chuỗi hoàn hảo tăng/reset đúng, vùng hoàn hảo hẹp dần nhưng có giới hạn dưới.
2. **[B]** Nội dung đổi đúng lúc 00:00 ngày 1/1 và 6/2/2027 (UTC+7).
3. **[B]** Không có WebGL vẫn nhận và gửi được lời chúc. Giảm chuyển động thì bỏ rung và chuyển động mạnh.
4. **[B]** Âm thanh chỉ phát sau thao tác, nhớ trạng thái tắt.
5. **[B]** Bản build: chơi được ≤ 5 giây với mạng 10 Mbps và CPU chậm 4 lần.
6. **[B]** Ảnh OG 1200×630 và tài liệu cập nhật.

## Phần 4. Chơi tiếp sau cú húc đầu
1. **[B]** Trước lời chúc đầu tiên không xuất hiện gì về xin chữ, chuỗi hay thách đố. Các tiêu chí phần 1–3 vẫn giữ nguyên.
2. **[B]** Húc xin chữ: chọn một trong ba chữ, bốn kết quả ra bốn kiểu nét khác nhau rõ rệt và có câu nói rõ vì sao.
   Không có WebGL vẫn chọn được chữ, và lúc thả tay vẫn quyết định nét chữ.
3. **[B]** 12 chữ viết đúng dấu tiếng Việt ở cả bốn kiểu nét. Chưa xin đủ 12 chữ thì không lặp lại
   (hai lượt cuối chỉ còn 2 rồi 1 chữ để chọn).
4. **[B]** Chữ lưu được thành PNG 1080×1350, gửi kèm được lời chúc, người nhận thấy đúng chữ và kiểu nét đó.
5. **[B]** Chúc đúng người: sáu nhóm, mỗi nhóm ít nhất 5 gợi ý, tổng khoảng 30, theo đúng quy tắc nội dung. Đổi nhóm không xóa chữ tự viết.
6. **[B]** Đố bạn: mặc định tắt, không có với ông bà, bố mẹ, thầy cô; người nhận chỉ thấy sau lời chúc.
7. **[B]** Link cũ vẫn mở được; phần thêm bị giả mạo thì bỏ qua.
8. Mỗi màn kết quả tối đa ba nút.

## Chỉ chủ dự án kiểm được (cần thiết bị, hosting, người thật)
- Máy Android tầm trung thật; link thật mở trong Zalo và Messenger.
- 10 người mới dùng thử: ít nhất 8 tự húc được, 5 tự chơi lại.
- 5 người chơi tự do: ít nhất 3 tự xin chữ thứ hai, 2 lưu hoặc gửi chữ; hỏi xem họ nghĩ điều gì quyết định nét chữ.
