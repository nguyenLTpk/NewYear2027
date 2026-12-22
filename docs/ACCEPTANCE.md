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

## Phần 5. Chúc lại, nhịp bút, chạm vào Mùi
1. **[B]** Nhận lời chúc có tên người gửi: nút chính ở màn kết quả là "Chúc lại {tên}". Khung soạn đổi chỗ hai tên (vẫn sửa
   được), lời chúc trung tính, không chép lại nội dung đã nhận. Luôn dựa vào lời chúc trong link, không dựa vào bản đang xem thử.
2. **[B]** Chúc lại sau khi xin chữ: kèm chữ mới và chữ đã nhận (phần tử thứ 8 của mảng `?m=`, chỗ trống giữ bằng `""` và `0`).
   Người nhận thấy cả hai chữ dưới lời chúc và chung một ảnh khi mở xem. Link cũ vẫn mở được, phần giả mạo bị bỏ qua.
3. **[B]** Đổi tên người nhận hoặc "Chúc người tiếp theo": không còn chữ đã nhận, không còn lời cảm ơn soạn sẵn. Lời tự viết
   được giữ khi đổi tên. Chúc lại không bao giờ kèm thách đố. Luồng soạn và gửi thông thường không đổi.
4. **[B]** Bốn cú húc viết chữ theo bốn nhịp khác nhau; nét lem in dấu móng lần lượt; dấu sừng vàng đóng sau cùng, có tiếng và
   rung nhẹ. Tổng ≤ 1,8 giây, chạm để bỏ qua. Giảm chuyển động thì hiện ngay chữ hoàn chỉnh. Chữ viết xong giống hệt bản
   tĩnh, đủ dấu tiếng Việt.
5. **[B]** Chạm vào Mùi trong cảnh 3D, chỉ khi đã xong lượt: lần lượt rung chuông vẫy tai, lắc mình, hắt xì ra hoa giấy. Tắt
   tiếng thì im lặng; giảm chuyển động thì chỉ cử động nhẹ, không hoa giấy.
6. **[B]** Không thêm nút nào: mỗi màn kết quả vẫn tối đa ba nút.

## Phần 6. Góc xuân quanh Mùi
Kiểm bằng `scripts/qa.py … spring discover`. Chỉ có trong cảnh 3D, sau khi lời chúc đã hiện trọn vẹn.
1. **[B]** Không cản lời chúc: vẫn đúng ba nút, không thêm chế độ chơi. Hoa, cánh hoa, pháo hoa và chim én không bao giờ vẽ đè
   lên lời chúc, nút bấm hay Mùi, kể cả lời chúc 120 ký tự ở 360×640 và điện thoại xoay ngang. Mỗi lúc tối đa một gợi ý ngắn.
2. **[B]** Mùi chủ động mời: trong khoảng 1 giây sau khi lời chúc hiện trọn vẹn có bong bóng thoại viền đậm "Chạm vào Mùi nhé!"
   hướng về Mùi, bàn tay viền đậm gõ nhịp ngay cạnh, vòng sáng quanh Mùi; Mùi nghiêng đầu, vẫy tai, chuông phồng lên và rung.
   Sau 5 giây mời lại đúng một lần. Chỉ lần đầu có tiếng chuông, rất nhỏ. Chi tiết ở Phần 7.
3. **[B]** Hứng hoa: chạm năm bông hoa rơi gần Mùi thì năm nụ trên cành vẽ tay nở. Không đếm giờ, không phạt, bông bỏ lỡ có bông
   khác thay. Đủ năm bông thì Mùi nhảy mừng, có hoa giấy.
4. **[B]** Cành tiếp theo là tự nguyện: một nụ khác màu, có vòng sáng, chờ người chơi chạm. Thứ tự: mai vàng, đào hồng, rồi các
   cành năm màu, mỗi cành một cách phối.
5. **[B]** Nhại nhịp chuông: chạm chuông, Mùi rung trước, người chơi lặp lại bằng cách chạm bất kỳ đâu. Tắt tiếng vẫn chơi được nhờ
   chuỗi hạt, vạch đỏ chạy và vòng tròn khép đúng nhịp. Đúng thì Mùi nhảy múa và nhịp sau khó hơn; sai thì Mùi choáng váng, nói
   rõ sớm hay trễ, giữ nguyên mức và thử lại ngay. Chạm lúc Mùi đang rung không bị tính lỗi.
6. **[B]** Cảnh Tết: chạm đèn lồng để bật tắt, chạm trời bắn pháo hoa, vuốt ngang gọi gió cánh hoa, một chim én nấp dưới gốc cành.
7. **[B]** Chỉ một ngón tay. Chạm vào Mùi vẫn như Phần 5. Tắt tiếng thì im lặng. Giảm chuyển động: hoa đứng yên chờ chạm, không
   rơi, không hoa giấy, không nhảy; vạch nhịp chuông vẫn chạy vì đó là thông tin cần để chơi.
8. **[B]** Biến mất ngay khi xin chữ, soạn lời hoặc chúc lại, và không hiện ở màn kết quả chữ. Lời chúc kế tiếp trong cùng lần
   mở trang giữ nguyên cành hoa và chim én.
9. **[B]** Bàn phím: Space làm đúng việc bàn tay đang chỉ, không có gợi ý thì hứng hoa hoặc mở nụ mới, trong nhịp thì gõ nhịp;
   Enter rung chuông; M chạm Mùi lúc nào cũng được. Người dùng phím thấy gợi ý ghi tên phím.

## Phần 7. Dẫn đường sau lời chúc
Kiểm bằng `scripts/qa.py … discover`. Không thêm nút, không thêm chế độ, không có gì trước khi lời chúc hiện.
1. **[B]** Mỗi lúc chỉ một việc: một câu, một bàn tay và một vòng sáng trên đúng vật cần chạm. Chạm vào chính bàn tay cũng được tính.
2. **[B]** Thứ tự: chạm Mùi → hứng hoa, có đếm 0/5 đến 5/5 → mời nhại nhịp chuông, kể cả khi nụ của cành sau đang chờ → nụ mới. Ai
   hứng hoa trước thì gợi ý theo hoa, không bắt quay lại chạm Mùi. Mọi thứ khác vẫn chạm được bất kỳ lúc nào.
3. **[B]** 12 giây không ai chạm thì giới thiệu lần lượt, mỗi thứ 7 giây, những gì chưa thử (hoa, chuông, đèn lồng, trời, gió, chim
   nấp), bỏ qua thứ đã biết. Hết một vòng thì dừng ở bước kế tiếp với bàn tay đứng yên; chỉ khi có người chạm mới tính lại.
4. **[B]** Bong bóng và bàn tay không đè lên lời chúc, nút hay Mùi ở mọi cỡ màn hình, kể cả 360×640 và điện thoại xoay ngang với
   lời chúc 120 ký tự. Thiếu chỗ phía trên đầu thì bong bóng nằm cạnh chân Mùi. Không có gợi ý trong lúc chơi nhịp.
5. **[B]** Tắt tiếng thì im lặng. Giảm chuyển động: bàn tay và vòng sáng đứng yên, câu chữ không nói hoa đang rơi.
6. Mắt người kiểm: bàn tay dễ nhận ra, đuôi bong bóng chỉ vào Mùi, ba nút vẫn là phần nổi bật của kết quả.

## Chỉ chủ dự án kiểm được (cần thiết bị, hosting, người thật)
- Máy Android tầm trung thật; link thật mở trong Zalo và Messenger.
- 10 người mới dùng thử: ít nhất 8 tự húc được, 5 tự chơi lại.
- 5 người chơi tự do: ít nhất 3 tự xin chữ thứ hai, 2 lưu hoặc gửi chữ; hỏi xem họ nghĩ điều gì quyết định nét chữ.
