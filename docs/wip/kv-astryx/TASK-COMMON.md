# Việc chung cho mọi agent đối chiếu KiotViet + concept

CHỈ đọc code và viết file báo cáo/concept trong thư mục này; KHÔNG sửa repo, KHÔNG commit, KHÔNG publish artifact.

Nguồn:
- Code tham chiếu (chỉ đọc): /home/user/wt-ref (= main mới nhất). Đọc CLAUDE.md, docs/KIOTVIET-DOI-CHIEU.md, docs/KIOTVIET-KHOANG-TRONG.md, docs/UI-KIT.md và các docs liên quan phần của bạn; màn trong src/web/screens, route trong src/web/App.tsx, API trong src/worker/routes + services, migrations để biết dữ liệu.
- KiotViet: văn bản đã tải ở ./kv/*.txt (cuối mỗi file có danh sách URL ảnh; tải vài ảnh quan trọng bằng curl vào ./kv-anh-<nhóm>/ để xem bố cục, CHỈ học bố cục/luồng).
- Quy ước vẽ: ./BRIEF-CONCEPT.md (đọc kỹ).
- Bối cảnh: cửa hàng trái cây Hà Nội, 1 cửa hàng, bán theo cân (kg) và theo cái/hộp, có website bán online, có khách sỉ (nhà hàng, quán, công nợ, thuế GTGT theo dòng), lô hàng có hạn dùng ngắn, hao hụt. Đã BỎ giỏ quà và đặt trước.

Bước 1 — Báo cáo ./gap-<nhóm>.md: bảng Tính năng | KiotViet | Rau Huy Hùng hiện tại (file:dòng) | Trạng thái (Có / Thiếu / Làm chưa tốt) | Đề xuất | Ưu tiên (Cao/Vừa/Thấp, xét bối cảnh trên; tính năng không hợp ngành như serial/IMEI ghi "Không cần" kèm lý do). Thêm mục "Edge case còn thiếu" (cụ thể, có tình huống) và "Làm chưa tốt" (UX, dữ liệu, quyền).
Bước 2 — Concept artboard (máy tính 1440 + điện thoại 390 cho màn chính) vào ./project/ với tiền tố của nhóm; phủ đầy đủ luồng của nhóm theo cách KiotViet làm, bổ sung chỗ thiếu ưu tiên Cao/Vừa; đánh dấu MỚI/SỬA/ĐÃ CÓ. Tự chụp ảnh và tự xem từng artboard (Playwright file://), sửa tới khi sạch.
Bước 3 — Ghi ./boards-<nhóm>.json theo BRIEF.
Báo lại bằng SendMessage tới "main": 10 khoảng trống quan trọng nhất, danh sách artboard (file, kích thước, tiêu đề), phần chưa vẽ và lý do, câu hỏi cần chủ quyết (gom lại, kèm đề xuất).

## NGUYÊN TẮC CỦA CHỦ (bắt buộc, cập nhật sau)
Đối chiếu KiotViet để làm UX/UI của MÌNH đẹp hơn và BỔ SUNG phần còn thiếu — KHÔNG đập đi làm lại. Cụ thể:
- Xuất phát từ màn hiện có (chụp/đọc màn thật trong src/web, dùng đúng bộ thành phần src/web/components + docs/UI-KIT.md: PageHeader, bảng, bộ lọc, khung chi tiết, Segmented…), giữ bố cục, menu, tên gọi, luồng đã quen; chỉ cải tiến chỗ cụ thể (thêm bộ lọc, cột, thao tác hàng loạt, tab chi tiết, phím tắt…) và thêm màn/khối còn thiếu.
- Mỗi artboard ghi rõ "Dựa trên màn: <route hiện có>" và đánh dấu từng thay đổi MỚI / SỬA; phần giữ nguyên ghi ĐÃ CÓ.
- Không đổi kiến trúc, không đổi tên route, không bê nguyên bố cục KiotViet nếu màn của mình đã ổn.
- Mục tiêu kép: cải thiện cả NGHIỆP VỤ (quy tắc tiền/kho/công nợ, trạng thái chứng từ, quyền, kiểm tra, edge case) chứ không chỉ giao diện. Trong gap-<nhóm>.md thêm mục "Cải thiện nghiệp vụ": mỗi đề xuất ghi quy tắc mới, lý do (học từ KiotViet hoặc thực tế cửa hàng), ảnh hưởng dữ liệu/API (có cần migration không), giữ đúng quy ước CLAUDE.md (bất biến, chứng từ đảo, khoá kỳ, một batch).

## CHỐT CUỐI CỦA CHỦ (thay thế hai mục trên nếu mâu thuẫn)
- GIAO DIỆN: bố cục và thao tác GIỐNG KiotViet (bộ lọc trái + bảng + mở rộng dòng, tab nhiều hoá đơn, phím tắt, tìm nâng cao, chọn cột, thao tác hàng loạt…), chỗ nào làm tốt hơn KiotViet được thì làm tốt hơn (tối ưu UX/UI); vẫn giữ màu, logo, bộ thành phần src/web/components và menu của Rau Huy Hùng.
- NGHIỆP VỤ: GIỮ NGUYÊN như hiện tại trong concept (quy tắc tiền/kho/công nợ, thuế theo dòng, công ty mẹ – chi nhánh, chứng từ bất biến…). Cải tiến nghiệp vụ học từ KiotViet CHỈ liệt kê thành danh sách đề xuất riêng trong gap-<nhóm>.md mục "Đề xuất nghiệp vụ (chờ chủ duyệt)" — KHÔNG vẽ vào artboard như đã có. Artboard nào cần đề xuất nghiệp vụ mới thì vẽ riêng, tiêu đề ghi "(đề xuất, chờ duyệt)".

## ĐỔI HƯỚNG (mới nhất, ưu tiên cao nhất)
Chủ chọn dựng concept bằng thư viện Astryx thật (React + StyleX), sẽ làm riêng. Bạn: DỪNG vẽ artboard HTML (giữ nguyên file đã vẽ, không vẽ thêm). Hoàn tất và trau chuốt báo cáo ./gap-<nhóm>.md: bảng đối chiếu, edge case, làm chưa tốt, "Đề xuất nghiệp vụ (chờ chủ duyệt)" (nghiệp vụ hiện tại GIỮ NGUYÊN, cải tiến chỉ là đề xuất), và THÊM mục "Danh sách màn cho concept": mỗi màn = route hiện có hoặc mới, mục đích, các vùng/khối (bố cục giống KiotViet: bộ lọc trái + bảng + mở rộng dòng/tab chi tiết, tìm nâng cao, chọn cột, thao tác hàng loạt, phím tắt…), trạng thái cần thể hiện (rỗng, đang tải, lỗi, quyền), dữ liệu mẫu, khác biệt máy tính/điện thoại, và chỗ có thể làm TỐT HƠN KiotViet. Rồi báo lại main.
