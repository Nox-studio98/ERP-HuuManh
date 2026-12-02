# Tiến độ đợt Astryx (phiên điều phối 1/12/2026)

## Quyết định của chủ (1/12/2026)
- #40: làm P2/P4/P5/P6 thành màn riêng đúng concept; thêm dòng Ví điện tử vào hộp thoại thanh toán.
- #41: viết lại khung Kho + hộp thoại Kiểm kê/Chuyển kho/Huỷ hàng (M15–M18) bằng Astryx ngay trong #41. Xuất file hàng hoá trên điện thoại: chưa làm.
- #44: hộp thoại dài (trả hàng, hoá đơn đầu vào, mua dịch vụ, form NCC) ở 390px → toàn màn hình + chân dính như phiếu nhập.
- #44: hộp thoại ngắn (thanh toán, đặt cọc, lý do, loại chi phí, VietQR) giữ hộp thoại thường trên điện thoại.
- E2E: chủ quyết BỎ (16:10 UTC 1/12). Gộp dựa trên tsc + vitest toàn bộ + CI xanh.
- #43: chấp nhận bundle 199,8 kB gzip tính theo phần tải ngay ở index.html; cho phép 2 plugin Vite sửa module nội bộ Astryx 0.7.17 (nâng Astryx phải kiểm lại).
- Gộp: chủ cho gộp luôn khi xong (merge commit), không cần hỏi lại. Thứ tự #41 → #42 → #44 → #45 → #40 → #43.

## Hàng đợi
1. ~~#43 website~~ xong (fdde899).
2. ~~#45 sửa E2E gaps2/ux2b-shots; #41 sửa thẻ "Còn bán ≤ 3 ngày", mã hàng xuống dòng, `<div style>`~~ xong (e20e661, d7ad5fc).
3. ~~#41 Kho Astryx (M15–M18)~~ xong (b780fef). Còn: ngưỡng ảnh/hao hụt đọc từ settings thay vì ghi cứng ở giao diện; M14 hàng loạt "Cách ly" + "Tạo khuyến mãi xả"; sửa màu chữ nút chính trong theme rauhuyhung NGAY TRONG #41 (chủ chọn a).
4. ~~#44 hộp thoại 390px toàn màn hình~~ xong (a1464e4).
5. ~~#40 P2/P4/P5/P6 + Ví điện tử~~ xong (ce93be8).
6. Phụ thuộc chéo — #43 KL xong (2f0c0a3, nhánh chứa #42); #40, #45 đang làm (gộp nhánh #41 vào). (ghép thử): tem cân EAN-13 + Dịch vụ không lô ở POS (#40) và đơn sỉ (#45) sau #41; mã KL-nnnn website (#43) sau #42.
7. Gộp lần lượt: merge main vào nhánh → tsc + vitest toàn bộ → đẩy → CI xanh → bỏ nháp → merge.

## Kết quả (1/12/2026, ~20:50 UTC)
Đã gộp vào main theo thứ tự: #41, #42, #44, #45, #40, #43, #47 (việc còn lại của Hàng hoá). CI main xanh (3180dd7).
- Sửa khi gộp: #45 — bỏ b2b/Customers.tsx (thay bằng /khach-hang), nút Tạo đơn ở khách sỉ mở /b2b-orders/moi?customerId=; #40 — migration 0057 bỏ cột order_lines.note trùng 0061 (chưa áp dụng ở production).
- Sửa CSS: chữ trắng trên nút chính Astryx (app.css không còn đè màu).
- Không chạy E2E (chủ quyết bỏ).
- Việc của chủ: tạo release v1.2.0 trên GitHub, duyệt deploy-production, kiểm production.

## Đợt hoàn thiện (1/12/2026 tối)
- #48 đã gộp: hoàn tiền trả hàng sỉ trong một batch; chiết khấu gửi MISA sau công tắc `einvoice.misa_send_discount` (mặc định tắt — chủ bật sau khi MISA xác nhận tên trường).
- Đang: E2E toàn bộ trên main (nhánh claude/e2e-main); Bán sỉ hoàn thiện (nhánh claude/don-si-hoan-thien).
- Hàng đợi: Giao dịch & NCC (nhập dòng phiếu nhập từ Excel/ảnh); Website (danh mục ~240 kB, CLS 0,11, preload font, seed demo lẫn trái cây).
- Chủ thêm (1/12 tối): làm nốt Bán lẻ (gợi ý mua thêm đạt KM + chọn KM thủ công; thêm nhanh khách đủ trường; QR nhận thiếu lần hai → khoản chờ gán tay; P3 thanh toán điện thoại màn riêng; còn nợ từng HĐ trên danh sách điện thoại), Hàng hoá (đối chiếu 59 biến thể concept; cách ly/KM xả hàng loạt trên điện thoại; KM xả chọn kênh), Khách hàng (nhóm tự động chạy ngay khi đơn hoàn tất).
- Thứ tự hàng đợi: Bán sỉ (đang) → GD&NCC → Website → Bán lẻ → Hàng hoá → Khách hàng. Tối đa 2 agent.
- 2/12 ~01:15 UTC: chủ cho chạy luôn subagent cho mọi nhóm còn lại → 6 agent song song: Bán sỉ (#49), GD&NCC (#51), Website (claude/web-hoan-thien), Bán lẻ (claude/ban-le-hoan-thien), Hàng hoá (claude/hang-hoa-hoan-thien), Khách hàng (claude/khach-hang-hoan-thien). Agent mới chỉ chạy test liên quan, vitest toàn bộ do CI. Gộp từng PR khi CI xanh; sau mỗi lần gộp các nhánh còn lại merge main.

## Kết quả đợt hoàn thiện (2/12/2026)
Đã gộp: #50 (E2E toàn bộ + 2 lỗi thật), #48, #55 Khách hàng (nhóm tự động tức thì, migration 0082), #51 GD&NCC (nhập dòng phiếu nhập Excel/CSV/dán/ảnh), #49 Bán sỉ (QR PDF, gộp đơn, đơn lặp, ngôn xưng, bảng kê tháng, in theo chi nhánh, chọn cột, nhập hàng loạt Astryx; 0083–0086), #53 Hàng hoá (56/59 biến thể Có, chọn nhiều Lô–HSD điện thoại, KM xả theo kênh, in tem viết lại), #52 Website (danh mục 235→205 kB, CLS ≈0, preload font, seed rau), #54 Bán lẻ (gợi ý/chọn KM, thêm khách đủ trường, QR lần hai chờ gán, P3, còn nợ P4), #56 (Ảnh bảng Astryx). CI main xanh 58d1e5f. Không còn PR mở.
Còn lại nhỏ (ghi trong PR): 3 biến thể concept Hàng hoá lệch có chủ ý; danh mục website 205 kB; khoản chờ gán chưa gán vào đơn đã trả đủ; P3 chưa có form giao hàng inline; GD: nhớ tên riêng theo NCC, số lô NCC, ảnh nhiều trang; gộp đơn sỉ không gộp đơn chờ hàng/khác trạng thái.
Việc của chủ: tạo release v1.2.0, duyệt deploy-production; bật einvoice.misa_send_discount sau khi MISA xác nhận.

## Phát hành v1.2.0 (2/12/2026 06:30 UTC)
- Chủ tạo release v1.2.0 (58d1e5f). deploy-production: migrations 0057–0086, prod-base, R2 font, deploy ERP + website, secrets đều thành công; Smoke test đỏ vì Cloudflare chặn bot (403 "Just a moment…"), không phải lỗi ứng dụng.
- E2E toàn bộ trên 58d1e5f: mọi bộ đạt; 2 bộ (d4, giao-dich) sửa selector/thời điểm chờ (#57, chỉ e2e, đã gộp). Không có lỗi thật trong code. Migration 0001–0086 + prod-base áp sạch trên DB trống.
- Không cần v1.2.1 (thay đổi sau release chỉ ở e2e/).

## Ưu tiên cao của chủ (2/12/2026 ~11:10 UTC) — làm trước audit
1. POS: chọn hàng cân vào giỏ ngay, sửa khối lượng trong giỏ (claude/uu-pos).
2. Hàng hoá production lỗi "Không tải được danh sách": log Cloudflare = D1_ERROR too many SQL variables (D1 tối đa 100 tham số; IN (?,?,…) theo 100–200 hàng). Sửa toàn hệ thống bằng json_each (claude/uu-hanghoa).
3. Giá: làm theo KiotViet "Thiết lập giá" (đã tải trang + 15 ảnh vào /home/user/kv-docs/) (claude/uu-gia).
4. Đơn sỉ: dòng hàng lệch cột; hộp "Chọn nhiều" tick rồi đóng không vào đơn (claude/uu-donsi).
- Môi trường mới "ERP-HuuManh" (personal): cho phép www.kiotviet.vn, cdn-kvweb.kiotviet.vn, rauhuyhung.com, www.rauhuyhung.com, app.rauhuyhung.com. Production /api/health = 200.
- 6 agent audit UX/UI (PR #60 GD, #61 Bán lẻ, + hàng hoá, khách hàng, bán sỉ, website) đang dừng do giới hạn 5 giờ — gọi lại sau khi xong ưu tiên.

## Thiết kế lại Bán hàng + Đơn sỉ (2/12 tối) — artifact https://claude.ai/artifact/6Km4jmfP1CycqGtNxENgtx
- Bố cục KiotViet (ảnh tham khảo đã tải ở /home/user/kv-docs/pos/). Chủ duyệt trước rồi mới làm code.
- Sidebar: "ẩn" = THU VỀ DẢI ICON MODULE như concept (không mất hẳn); /pos mặc định dải icon. PR #69 đang sửa theo (đã gồm #68 sao lưu).
- Đơn sỉ: mỗi chi nhánh một đơn/tab, tab ghi tên chi nhánh. Chủ chọn (a): quét ảnh/Excel nhiều chi nhánh → tự mở mỗi chi nhánh một tab, sửa từng tab, nút "Lưu tất cả (N chi nhánh)"; công nợ hiện tổng các đơn so với hạn mức chung.
- CI GitHub không chạy cho #68/#69 (nghi hết phút Actions) — chủ kiểm Billing.

## TẠM DỪNG theo yêu cầu chủ (2/12/2026 ~22:05 UTC)
- Đã gộp: #69 (sidebar dải icon + responsive, gồm #68 sao lưu). Chủ cần phát hành v1.2.3.
- Đang dở (đã đẩy lên GitHub, không còn agent/server nào chạy):
  - #71 claude/pos-kiotviet (2ef7672) ~50%: bố cục máy tính xong; còn Bán thường, co khi sidebar mở, điện thoại, E2E, ảnh.
  - #70 claude/donsi-kiotviet (53e3437) ~50%: màn tạo đơn + lô server xong; còn quét nhiều chi nhánh → tab + Lưu tất cả, điện thoại, E2E, ảnh.
  - claude/sua-o-gia (158eae0) ~70%: đã sửa code ô giá; còn E2E hang-hoa 5/5 (fill), mở PR.
- Bản thiết kế đã duyệt: https://claude.ai/artifact/6Km4jmfP1CycqGtNxENgtx (nguồn .dc.html: scratchpad pos-design/project — có thể mất khi container thay; đọc lại bằng Artifact read).
- Tạm dừng khác: audit UX/UI #59/#60/#61 (Bán lẻ/Đơn sỉ sẽ thay bằng thiết kế mới); truy vấn theo từng hàng ở products/products-ext/promotions/competitors.
