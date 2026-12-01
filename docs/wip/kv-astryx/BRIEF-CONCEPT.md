# Quy ước artboard concept (canvas Design)

- Mỗi artboard là 1 file `project/<Ten>.dc.html` theo đúng khung của các file mẫu: /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/canvas/project/DS-DonSi-Desktop.dc.html (máy tính) và /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/canvas/project/DS-DonSi-Mobile.dc.html (điện thoại). Đọc kỹ 2 file mẫu: `<script src="./support.js">`, `<x-dc>`, `<helmet>` (font Be Vietnam Pro + style), toàn bộ giao diện là HTML + style inline, không JS ngoài, không ảnh ngoài.
- Kích thước: máy tính rộng 1440 (cao theo nội dung, thường 900–1600); điện thoại 390×844.
- Nhận diện ERP Rau Huy Hùng (KHÔNG dùng màu/nhãn/logo KiotViet; chỉ học bố cục và luồng): nền #f6f7f2, mặt #fff, viền #dde3d6, chữ #1b2420, phụ #5d6b57, nhấn #1d7f46 (đậm #145c32), vàng #f2b705, đỏ #c0392b; bo 10–12px; thanh bên trái 232px như file mẫu, NHƯNG logo đầu thanh bên thay bằng ảnh logo mới: `<img src="<data URI trong /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/canvas-bh/logo-datauri.txt>" width="40" height="40">` + chữ "Rau Huy Hùng".
- Dữ liệu mẫu thật của cửa hàng trái cây Hà Nội: Táo Envy NZ 154.000đ/kg, Cherry Mỹ 484.000đ/kg, Cam Mỹ 86.000đ/kg, Xoài cát Hoà Lộc 63.000đ/kg, Sầu riêng Ri6 164.000đ/kg, Măng cụt 145.000đ/kg, Nho xanh Úc, Lê Hàn Quốc… Số lượng theo kg có 3 chữ số thập phân (1,250 kg), tiền VND "154.000đ" hoặc "154.000 ₫" thống nhất 1 kiểu. Mã hoá đơn kiểu HD000123, mã khách KH-0007, chi nhánh KH-0007-CN01. Không bịa tên pháp lý.
- Cửa hàng ĐÃ BỎ "giỏ quà" và "đặt trước": không đưa vào concept.
- Mỗi artboard có chú thích nhỏ (khung vàng nhạt) đánh dấu "MỚI" / "SỬA" / "ĐÃ CÓ" cho các vùng chính, và ghi phím tắt nếu có.
- Văn bản tiếng Việt có dấu, ngắn, rõ, viết từ phía người dùng.
- Sau khi viết, MỞ bằng Playwright (file://, viewport đúng kích thước; support.js không có ở local thì bỏ qua lỗi tải) chụp ảnh và TỰ XEM: không tràn chữ, không chồng lấn, căn thẳng hàng; sửa tới khi sạch.
- Ghi file `boards-<nhóm>.json`: mảng { file, w, h, title, section } theo thứ tự trình bày, section là tên nhóm luồng (vd "1 · Màn bán hàng").
- KHÔNG publish artifact (công cụ bị chặn với agent con).
