# Dựng concept bằng Astryx thật (thay cho artboard HTML)

Dự án: /tmp/claude-0/-home-user-ERP-HuuManh/c4b95e4b-052a-58ad-a7ee-18f9fbceb87e/scratchpad/ax-erp (Vite + React 19 + Astryx 0.7.17, theme `rauhuyhung` xanh #1d7f46 đã gắn). Đọc AGENTS.md trong dự án TRƯỚC (quy tắc Astryx: bắt đầu từ template `npx astryx build "<ý>"` → `npx astryx template <tên> --type page <đường dẫn>`; đọc `npx astryx component <Tên>` trước khi dùng; không <div>/<span>, không className/style, không hex/px tự viết — dùng component + token/xstyle).

Khung chung: `src/frame/ErpFrame.tsx` (thanh bên menu ERP + logo). Mọi màn bọc trong `<ErpFrame active="<route>">…</ErpFrame>`. Không sửa ErpFrame, App.tsx, registry.tsx; nếu cần mục menu mới, ghi vào báo cáo.

Của bạn (nhóm <nhom>): chỉ viết `src/pages/<nhom>/*.tsx` và `src/registry-<nhom>.tsx` (thêm màn: `"<nhom>-<ten>": { title, group: "<Tên nhóm>", C: Component }`, khoá hash dạng ASCII-gạch-nối). Dữ liệu mẫu đặt trong `src/pages/<nhom>/data.ts`.

Nội dung: dựng các màn trong mục "Danh sách màn cho concept" của ../canvas-bh/gap-<nhom>.md (ưu tiên Cao/Vừa trước). Theo CHỐT CỦA CHỦ:
- GIAO DIỆN: bố cục và thao tác GIỐNG KiotViet (bộ lọc trái + bảng + mở rộng dòng/tab chi tiết, tìm nâng cao nhiều trường, sắp xếp cột, chọn cột hiển thị, thao tác hàng loạt, tab nhiều hoá đơn và phím tắt ở màn bán…), chỗ nào làm tốt hơn KiotViet được thì tối ưu thêm. Giữ màu/logo/menu Rau Huy Hùng. Ảnh KiotViet tham khảo ở ../canvas-bh/kiotviet-anh*/ và ../canvas-bh/kv-anh-*/.
- NGHIỆP VỤ: GIỮ NGUYÊN như hiện tại (thuế GTGT theo dòng; khách sỉ = công ty mẹ nhiều chi nhánh, bill riêng từng chi nhánh, công nợ/hạn mức chung; chứng từ đã phát hành bất biến → chứng từ điều chỉnh; tiền VND nguyên; số lượng kg 3 chữ số). Đề xuất nghiệp vụ mới (chờ duyệt) nếu muốn minh hoạ thì làm màn riêng, title có "(đề xuất, chờ duyệt)".
- Đã bỏ giỏ quà và đặt trước. Mỗi màn đầu trang có một dòng Text nhỏ "Dựa trên: <route hiện có> · MỚI/SỬA: <tóm tắt>" để chủ biết thay đổi gì.
- Tiếng Việt có dấu, dữ liệu mẫu thật của cửa hàng trái cây Hà Nội (Táo Envy NZ 154.000 ₫/kg, Cherry Mỹ 484.000 ₫/kg, Cam Mỹ 86.000 ₫/kg, Xoài cát Hoà Lộc 63.000 ₫/kg, Sầu riêng Ri6 164.000 ₫/kg, Măng cụt 145.000 ₫/kg…), mã HD000123, khách KH-0007, chi nhánh KH-0007-CN01. Không bịa tên pháp lý thật.
- Màn có trạng thái quan trọng (rỗng, lỗi, đang tải, không quyền) thì làm thêm biến thể màn riêng hoặc nút chuyển trạng thái.

Kiểm tra (bắt buộc): `npx tsc --noEmit -p .` không lỗi trong file của bạn (tạo tsconfig riêng nếu cần, không sửa tsconfig chung); build vào thư mục riêng `npx vite build --outDir dist-<nhom>`; chạy `npx vite preview --outDir dist-<nhom> --port <cổng của bạn> --strictPort`; chụp bằng `node ../ax-shot.cjs <cổng> <thư mục ảnh> <hash1,hash2…> 1440 900` và `… 390 844` (thư mục ảnh: ../ax-shots/<nhom>/); TỰ XEM từng ảnh, sửa tới khi sạch (không tràn, không chồng, chữ Việt đủ, căn thẳng). `npx astryx doctor --built dist-<nhom>` phải đạt. Cuối cùng dừng preview bằng PID của chính nó (`pgrep -f "vite preview.*--port <cổng>"`), không pkill chung.
Cổng: ban-le 9571, don-si 9572, hang-hoa 9573, giao-dich 9574, khach-hang 9575.
Không commit, không sửa repo ERP, không publish artifact.
Báo lại bằng SendMessage tới "main": danh sách màn (hash, title, ảnh 1440/390), template Astryx đã dùng, chỗ tốt hơn KiotViet, phần chưa làm.
