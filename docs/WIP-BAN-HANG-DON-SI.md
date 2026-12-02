# WIP: Bán hàng và Đơn sỉ theo bố cục KiotViet (PR #70, #71) — tạm dừng 2/12/2026

Tài liệu bàn giao cho phiên Claude Code tiếp theo. Chủ đã **duyệt bản thiết kế** và yêu cầu **tạm dừng** lúc ~22:05 UTC ngày 2/12/2026. Không còn agent hay server nào chạy; mọi commit đã đẩy lên GitHub.

Đọc trước: `CLAUDE.md`, mục "Quy ước bắt buộc" và khối ASTRYX; `docs/BAN-GIAO.md` (deploy bằng release tag, E2E).

## 1. Bản thiết kế đã duyệt (nguồn chuẩn)

- Artifact (Design canvas) trên claude.ai: https://claude.ai/artifact/6Km4jmfP1CycqGtNxENgtx — gắn với tài khoản chủ, chỉ chủ mở được trừ khi chủ chia sẻ.
- Bản sao mã nguồn từng màn (HTML tĩnh `.dc.html`, đọc bằng trình soạn thảo; không phải code chạy được của app): `docs/wip/thiet-ke-kiotviet/`

| File | Màn |
|---|---|
| `Main.dc.html` | Bán nhanh, máy tính 1440, sidebar thu về dải icon |
| `BanThuong.dc.html` | Bán thường: giỏ trái + lưới ô hàng, chip nhóm |
| `SidebarMo.dc.html` | Bán nhanh khi sidebar mở: màn tự co (gộp mã vào cột tên, panel phải 360px, mệnh giá 2 cột) |
| `Mobile.dc.html` | Bán hàng điện thoại 390 |
| `DonSi.dc.html` | Tạo đơn bán sỉ, máy tính |
| `DonSiMobile.dc.html` | Tạo đơn bán sỉ, điện thoại |
| `DonSiNhieuCN.dc.html` | Quét ảnh/Excel nhiều chi nhánh → tự mở mỗi chi nhánh một tab, "Lưu tất cả (N chi nhánh)" |

- Ảnh tham khảo KiotViet (màn Bán hàng, Thiết lập giá) đã tải ở máy phiên cũ (`/home/user/kv-docs/`), **không** có trong repo. Tải lại từ `https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/retail-ban-hang/ban-hang/` (môi trường cloud phải cho phép `www.kiotviet.vn` và `cdn-kvweb.kiotviet.vn`).

## 2. Quyết định của chủ liên quan

- Giao diện **giống KiotViet**, giữ màu, logo, tên Rau Huy Hùng; nghiệp vụ giữ nguyên (tiền VND nguyên, số lượng milli, lô FEFO, khuyến mãi, bảng giá, điểm, ghi nợ, VietQR/SePay, PIN duyệt, ca/két).
- **Sidebar**: "ẩn" = **thu về dải icon module** như concept, không mất hẳn (đã làm ở #69, đã gộp). `/pos` mặc định dải icon, trang khác mặc định mở rộng, nhớ riêng theo người dùng (`hm_sb_rail_pos_<uid>`, `hm_sb_rail_<uid>`). Ctrl+B. Màn POS và Đơn sỉ phải đẹp ở cả 3 trạng thái: dải icon (56px), sidebar mở (~240px), điện thoại.
- **Hàng cân**: chọn hàng là vào giỏ ngay, ô khối lượng được chọn sẵn để gõ (#65, đã gộp).
- **Bán hàng máy tính**: panel thanh toán **luôn hiện bên phải** (thay hộp thoại thanh toán). VietQR/PIN/xác nhận QR vẫn mở hộp thoại riêng khi cần.
- **Đơn sỉ**: mỗi chi nhánh một đơn/tab, tab ghi tên chi nhánh. Quét ảnh/Excel nhiều chi nhánh → **tự mở mỗi chi nhánh một tab** (phương án a), sửa từng tab, "Lưu tất cả (N chi nhánh)"; panel công nợ cộng tất cả tab so với hạn mức chung công ty mẹ.
- **Bảng giá**: chỉ chủ được sửa giá và đổi bảng giá của đơn sỉ (`prices.setup`, #64).

## 3. PR #71 — Bán hàng kiểu KiotViet (nhánh `claude/pos-kiotviet`, PR nháp)

Đầu nhánh lúc dừng: `2ef7672` (đã merge `main` sau #69). Ước tính **~55%**.

**Đã làm** (commit `8441ff6`, `0ebb87f`):
- `src/web/screens/ban-le/PosDesk.tsx` (mới, ~570 dòng) + `src/web/styles/pos-desk.css` (mới): Bán nhanh: thanh xanh, ô tìm (F3) có gợi ý thả xuống, tab hoá đơn có tổng tiền, bảng giỏ, panel phải (khách + chip nhóm, tổng, voucher, điểm, phương thức, gợi ý mệnh giá, tiền thừa), thanh chế độ dưới. Bán thường: giỏ trái + lưới ô hàng có phân trang. Co giãn theo khung chứa bằng container query (dải icon / sidebar mở).
- `Pos.tsx` nối màn mới; `ban-le/Checkout.tsx`: `useCheckout` không xem trước khuyến mãi khi giỏ trống, lộ `setApproval`.
- `src/worker/routes/promotions.ts`: `/pos/customers` trả thêm tên nhóm khách.
- E2E đã chuyển selector theo màn mới: `pos-kv`, `pos-kv-b`, `pos-kv-b-delivery`, `tem-can` — **chưa chạy lại xác nhận** trên bản cuối.

**Còn lại**:
1. Điện thoại theo `Mobile.dc.html` (P1–P6 hiện có giữ nghiệp vụ, đổi giao diện cho khớp).
2. Kiểm lại `pos-desk.css`: CLAUDE.md/ASTRYX yêu cầu không CSS rời, không hex/px cứng — đổi sang thành phần Astryx + xstyle/token nếu được, hoặc ít nhất màu lấy từ token theme `rauhuyhung`.
3. Chạy E2E trên DB mới (mỗi bộ một DB, `AI_MOCK=1`): `smoke`, `pos-kv` (2 lần), `pos-kv-b`, `pos-kv-b-delivery`, `pos-return-fix`, `tem-can`, `ban-le-hoan-thien-shots`; test vitest liên quan (`ban-le*`, `pos*`, `promo*`).
4. Chụp 1440 (dải icon), 1440 (sidebar mở), 1920, 390; tự xem, đặt cạnh bản thiết kế; cập nhật mô tả PR; bỏ nháp; CI xanh rồi gộp.
5. PR nháp **#61** (`claude/audit-ban-le`, audit cũ + commit WIP `f063644`) bị thay thế bởi #71 — đóng sau khi #71 gộp (hỏi chủ).

## 4. PR #70 — Đơn sỉ theo bản thiết kế (nhánh `claude/donsi-kiotviet`, PR nháp)

Đầu nhánh lúc dừng: `53e3437` (đã merge `main` sau #69). Ước tính **~60%**.

**Đã làm** (commit `9260c26`, `e8789eb`):
- Server: lô đơn sỉ (`routes/bulk-batch.ts`, `services/bulk-batch.ts`) nhận thuế, chiết khấu, ghi chú, khung giờ **theo từng đơn**; lỗi nói rõ chi nhánh nào; test `test/bulk-batch.test.ts` thêm ca.
- Giao diện: `donsi/OrderForm.tsx` viết lại + thư mục mới `donsi/order/` (`LinesGrid.tsx`, `Side.tsx`, `model.ts`, `handoff.ts`, `order.css`): thanh xanh, tab theo chi nhánh, bảng dòng căn thẳng, panel công nợ.
- Quét nhiều chi nhánh: `b2b/bulk/SheetMode.tsx`, `BulkImport.tsx` chuyển kết quả duyệt sang màn tạo đơn (qua `handoff.ts`), mở mỗi chi nhánh một tab, dải "Từ ảnh bảng … đã tách thành N đơn".
- **Cách lưu nhiều tab** (theo chú thích trong `OrderForm.tsx`): tab cùng khách + cùng ngày giao + khác chi nhánh, đều là đơn mới từ bảng đã nhập → lưu **một lô nguyên tử** (ghi vào "Lô đã nhập", huỷ cả lô được); các trường hợp khác → lưu **độc lập từng tab**, báo kết quả từng tab, tab lỗi giữ lại. Cần kiểm lại bằng test/E2E.
- E2E `bulk-batch` đã sửa selector — **chưa chạy lại xác nhận**.

**Còn lại**:
1. Điện thoại theo `DonSiMobile.dc.html` (tab chi nhánh cuộn ngang khi nhiều chi nhánh).
2. Kiểm `order.css` theo quy tắc ASTRYX (như mục 3.2).
3. E2E trên DB mới: `smoke` → `b2b`, `bulk-batch`, `bulk-chat`, `bulk-image`, `khach-si`, `gaps2`; **thêm** bước: ảnh bảng 3 chi nhánh → 3 tab → Lưu tất cả → 3 đơn đúng chi nhánh, và trường hợp một tab bị chặn (vượt hạn mức/giá dưới vốn).
4. Chụp 1440 (dải icon), 1440 sidebar mở, 1920, 390, màn nhiều chi nhánh; đặt cạnh bản thiết kế; cập nhật PR; bỏ nháp; CI xanh rồi gộp.
5. PR nháp **#59** (`claude/audit-don-si`, audit cũ) bị thay thế — đóng sau khi #70 gộp (hỏi chủ).

## 5. Nhánh `claude/sua-o-gia` — ô giá bị nối số (chưa mở PR)

Đầu nhánh: `158eae0`. Ước tính **~70%**.
- Lỗi: ở màn Thiết lập giá, gõ nhanh ngay sau khi bấm vào ô giá có thể nối số mới vào số cũ (25.000 → 2.500.045.000). Đã có hộp xác nhận "giá lớn bất thường" nên khó lưu nhầm, nhưng phải sửa tận gốc.
- Đã sửa: `src/web/components/ui.tsx` (+12 dòng), `hh/PriceSetup.tsx`; `e2e/hang-hoa.mjs` trở lại dùng `fill()`.
- Còn: chạy `hang-hoa` 5/5 lần trên DB mới; rà ô số tương tự (số lượng giỏ POS/đơn sỉ, giá phiếu nhập); mở PR (không nháp); CI; gộp.

## 6. Thứ tự đề xuất khi làm tiếp

1. `claude/sua-o-gia` (nhỏ) → PR, gộp.
2. #71 và #70 song song (khác file; chú ý cùng sửa `src/web/styles/*.css`, `e2e/*.mjs`). Mỗi lần một PR vào `main`, nhánh còn lại merge `main` rồi chạy lại kiểm tra.
3. Chủ phát hành release (`v1.2.4` hoặc số tiếp theo) — phiên Claude không tạo được release (GitHub trả 403).

## 7. Trạng thái khác lúc dừng

- `main` = `4b7f029` (đã gồm #69 sidebar dải icon + responsive, #68 sửa sao lưu). Production đang ở `v1.2.2`; **chưa** phát hành `v1.2.3` cho #68/#69.
- Tạm dừng, chưa làm: audit UX/UI các nhóm Hàng hoá, Khách hàng, Giao dịch & NCC, Website (PR nháp #60 và các nhánh `claude/audit-*`); các vòng lặp truy vấn theo từng hàng còn lại ở `routes/products.ts` (danh sách), `products-ext.ts` (xuất Excel), `promotions.ts`, `competitors.ts`, `competitor-crawler.ts` — có thể chạm giới hạn truy vấn D1 của Workers Free khi nhiều hàng (xem #62, #67).
- Kinh nghiệm phiên: agent con hay chạm giới hạn 5 giờ — giao việc nhỏ, commit + đẩy sau mỗi phần; CI GitHub có lúc chậm vài chục phút trước khi chạy.
