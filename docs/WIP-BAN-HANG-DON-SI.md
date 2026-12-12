# WIP: Bán hàng và Đơn sỉ theo bố cục KiotViet (PR #70, #71) — tạm dừng 2/12/2026

> **Cập nhật 3/12/2026:** #70 và #71 **đã gộp** vào `main` (sau đó thêm #87 phím tắt, #90 tìm hàng ưu tiên khớp, #91 thông tin xuất hoá đơn ở chi tiết đơn sỉ; phát hành tới v1.2.5). PR nháp #59, #60, #61 chủ đã đóng, không gộp. Chủ quyết **bỏ đợt audit UX/UI theo nhóm**. Việc còn lại của tài liệu này chỉ là chạy lại E2E (mục 3, 4 "Còn lại" bước chạy E2E) — xem danh sách chung ở `docs/WIP-GOM-MENU.md`.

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

- Ảnh dựng từ bản thiết kế (deviceScaleFactor 2): `docs/wip/thiet-ke-kiotviet/anh/*.png` — xem mục 1A. Dựng lại ảnh: lấy `dc-runtime.js` của artifact (Artifact `read` path `artifact-type/dc-runtime.js`), thay dòng `<script src="./support.js">` trong `.dc.html` bằng `dc-runtime.js`, mở bằng Playwright.
- Ảnh tham khảo KiotViet (màn Bán hàng, Thiết lập giá) đã tải ở máy phiên cũ (`/home/user/kv-docs/`), **không** có trong repo. Tải lại từ `https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/retail-ban-hang/ban-hang/` (môi trường cloud phải cho phép `www.kiotviet.vn` và `cdn-kvweb.kiotviet.vn`).

## 1A. Chi tiết từng màn (kèm ảnh concept)

Màu: xanh thương hiệu `#1d7f46` (thanh trên, nút chính), xanh nhạt `#dcf3e3` (chọn), nền `#eef1ee`, vàng cảnh báo `#fdf1e3`/`#944a05`, đỏ giảm giá/xoá `#a8221b`. Khi làm code: dùng token theme `rauhuyhung` gần nhất, không hex cứng. Font Be Vietnam Pro. Số tiền định dạng `653.800`, khối lượng `1,25 kg`.

### Bán nhanh — máy tính, sidebar dải icon (`Main.dc.html`)

![Bán nhanh](wip/thiet-ke-kiotviet/anh/Main.png)

| Vùng | Chi tiết | Nguồn dữ liệu / hành vi |
|---|---|---|
| Dải icon trái (56px) | Logo, 1 icon mỗi module (Tổng quan, Bán lẻ đang sáng, Khách hàng, Kho & hàng, Giao dịch, Bán sỉ, Bán online, Tài chính, Nhân sự, Quản trị), nút `»` mở rộng | Đã có ở #69 (`SideNav collapsible`), `/pos` mặc định dải icon, Ctrl+B |
| Thanh trên (xanh, 52px) | Ô **Tìm hàng hoá (F3)** có gợi ý thả xuống (+ Thêm mới hàng hoá), nút **Quét mã (F4)**, **tab hoá đơn** có tổng tiền + `×` + nút `+`, nút Trả hàng, In lại, chip **Ca #2 · mở 07:00**, tên thu ngân | Tab = nhiều giỏ song song (đã có); máy quét chịu nhịp giật; tem cân EAN-13 |
| Bảng giỏ | Cột `# · xoá · Mã hàng · Tên hàng · lô · Số lượng + ĐVT · Đơn giá · Giảm giá · Thành tiền · ⋮`. Dưới tên: lô, còn N ngày, ghi chú dòng. Dòng hàng cân vừa thêm: nền xanh nhạt, ô số lượng viền xanh, chọn sẵn để gõ | Giảm giá dòng: ₫ hoặc %, có lý do; ⋮ = ghi chú, bì, cân, xoá |
| Dải khuyến mãi | "Khuyến mãi hoá đơn: … — mua thêm X ₫ để được giảm Y ₫" | KM tự động + gợi ý (#54) |
| Chân giỏ | Ô **Ghi chú đơn hàng**, "4 dòng · 7,5 kg" | |
| Panel phải (420px, luôn hiện) | Người bán ▾, **Bảng giá** ▾, ngày giờ; ô khách (F4) + nút `+`; chip mã KL + nhóm, điểm, nợ/hạn mức; Tổng tiền hàng (số dòng), **Giảm giá (F8)** + nhãn KM, Thu khác, Mã voucher; **Khách cần trả** (lớn, xanh); Điểm (công tắc dùng điểm); **Khách thanh toán** + chọn Tiền mặt / Chuyển khoản–QR / Thẻ / Ví / Ghi nợ; gợi ý mệnh giá (Vừa đủ, 700.000, 800.000, 1.000.000); **Tiền thừa trả khách**; nút **Giao hàng (F10)** + **THANH TOÁN (F9)** | Thay hộp thoại thanh toán trên máy tính. Chia nhiều phương thức vẫn làm được. VietQR/PIN/xác nhận QR mở hộp thoại riêng. Bảng giá theo quyền (#64) |
| Thanh dưới | Bán nhanh / Bán thường / Bán giao hàng; dải phím tắt F2 Tìm · F3 Hàng · F4 Khách · F6 Nhập nhanh · F8 Giảm giá · F9 Thanh toán · F10 Giao hàng | |

### Bán thường — lưới ảnh (`BanThuong.dc.html`)

![Bán thường](wip/thiet-ke-kiotviet/anh/BanThuong.png)

- Trái (560px): giỏ dạng danh sách (tên, giá/ĐVT, ô khối lượng, ĐVT, thành tiền, xoá); dòng vừa thêm chọn sẵn ô khối lượng; chân: ghi chú đơn + Tổng tiền hàng.
- Phải: ô tìm khách (F4) + `+`; **chip nhóm hàng** (Tất cả, Rau ăn lá, Rau gia vị, Củ, Quả, Nấm, Trái cây — lấy từ nhóm hàng thật, không ghi cứng); **lưới 4 cột** ô hàng (khung "Ảnh minh hoạ"/chữ cái đầu, tên, tồn, giá/ĐVT); "Trang 1/4"; nút **THANH TOÁN 256.500 (F9)**.
- Chạm ô hàng cân → vào giỏ 1 kg ngay, ô khối lượng chọn sẵn.

### Bán nhanh — sidebar mở (`SidebarMo.dc.html`)

![Bán nhanh khi sidebar mở](wip/thiet-ke-kiotviet/anh/SidebarMo.png)

- Sidebar 232px: nhóm thu gọn, chỉ "Bán lẻ" mở, mục **Bán hàng** tô sáng; chân "Ctrl+B để ẩn/hiện".
- Màn tự co cho vừa 1440: ô tìm ngắn hơn, tab ghi gọn "HĐ 1"; **gộp mã hàng vào cột tên** (bỏ cột Mã hàng); cột Giảm ngắn; panel phải **360px**, phương thức 4 lựa chọn, **gợi ý mệnh giá 2 cột**; mọi nút và tổng vẫn hiện, không cuộn.

### Bán hàng — điện thoại 390 (`Mobile.dc.html`)

![Bán hàng điện thoại](wip/thiet-ke-kiotviet/anh/Mobile.png)

- Thanh xanh: nút mở điều hướng (ngăn kéo), "Hoá đơn 1", nút "+ HĐ mới"; ô tìm + nút quét.
- Thẻ khách (tên, SĐT, điểm) + "Bảng giá chung ▾".
- Giỏ dạng thẻ: tên + thành tiền; nút `−` / ô khối lượng / `+`; "kg × giá". Dải gợi ý KM.
- Chân cố định: Tổng tiền hàng, Giảm giá · KM, **Khách cần trả**, nút **Giao hàng** + **THANH TOÁN**.

### Tạo đơn bán sỉ — máy tính (`DonSi.dc.html`)

![Tạo đơn bán sỉ](wip/thiet-ke-kiotviet/anh/DonSi.png)

| Vùng | Chi tiết | Nguồn dữ liệu / hành vi |
|---|---|---|
| Thanh trên (xanh) | Ô tìm hàng (F2), **Chọn nhiều**, **Nhập từ ảnh · Zalo · Excel**, **Từ báo giá · đơn cũ · đơn lặp**; **tab đơn ghi tên chi nhánh** ("Đơn 1 · Tây Hồ", "Đơn 2 · Cầu Giấy") + `+` | Mỗi tab = một đơn = một chi nhánh. Chọn nhiều có chân hộp thoại "Thêm N hàng" (#63) |
| Bảng dòng hàng | Cột `# · xoá · Hàng hoá (mã, tồn, giá lần trước) · Số lượng + ĐVT (một khối) · Đơn giá · CK % · Thuế · Thành tiền`; **ghi chú dòng ở hàng phụ bên dưới** (không làm lệch cột); dòng thiếu tồn tô vàng "thiếu 1 kg — chờ hàng về"; dòng **dịch vụ** (phí vận chuyển, không lô, VAT 8%) | Chặn giá ≤ vốn/biên; CK có lý do; thuế theo dòng; giữ tồn/chờ hàng (#45, #49) |
| Chân bảng | **Chiết khấu cả đơn** (₫), ghi chú đơn / ghi chú in phiếu giao, "5 dòng · 33 kg" | |
| Panel phải (400px) | **Khách mẹ** (tên, mã KS); **Chi nhánh giao**, **Ngày giao**, **Khung giờ**, **Bảng giá** (xám, "chỉ chủ đổi"); ghi chú in chi nhánh | `prices.setup` mới đổi bảng giá (#64); ghi chú in theo chi nhánh (#49) |
| Công nợ công ty mẹ | Thanh hạn mức 2 màu (đang nợ / + đơn này), "Đang nợ … · + đơn này …", "Hạn mức chung … · Còn …", dòng trạng thái (trong hạn mức / có hoá đơn quá hạn) | API công nợ theo chi nhánh + hạn mức chung (#45) |
| Khách hay đặt (90 ngày) | Danh sách "+ tên hàng · lần trước giá" bấm để thêm | Đã có API "khách hay đặt" (#45) |
| Tổng + nút | Tiền hàng trước thuế, Thuế GTGT, **Tổng cộng**; **Lưu nháp** + **LƯU VÀ GIỮ HÀNG (F9)** | |

### Đơn sỉ từ ảnh bảng — nhiều chi nhánh (`DonSiNhieuCN.dc.html`)

![Đơn sỉ nhiều chi nhánh](wip/thiet-ke-kiotviet/anh/DonSiNhieuCN.png)

- Sau bước duyệt lưới của nhập hàng loạt (ảnh bảng / dán Excel có nhiều cột chi nhánh): **tự mở mỗi chi nhánh một tab** — "Tây Hồ · 5 hàng", "Cầu Giấy · 4 hàng", "Đống Đa · **2 cần xem**" (nhãn cam khi còn dòng chưa khớp chắc).
- Dải xanh nhạt trên bảng: "**Từ ảnh bảng 03/12** · đã tách thành **3 đơn theo chi nhánh** (…). Kiểm từng tab rồi lưu." + nút **Xem ảnh gốc**.
- Panel công nợ cộng **tất cả tab**: "+ 3 đơn 5.910.000", "Còn 2.490.000", cảnh báo nếu vượt hạn mức trước khi lưu.
- Nút **Lưu tab này** và **LƯU TẤT CẢ (3 CHI NHÁNH)** — cách lưu đã làm ở #70: xem mục 4.

### Tạo đơn bán sỉ — điện thoại 390 (`DonSiMobile.dc.html`)

![Đơn sỉ điện thoại](wip/thiet-ke-kiotviet/anh/DonSiMobile.png)

- Thanh xanh: mở điều hướng, "Đơn sỉ mới", "Nhập nhanh"; thẻ trắng: **khách · chi nhánh**, "Giao 03/12 · 05:00–07:00 · Giá sỉ nhà hàng"; ô tìm hàng.
- Thẻ dòng: tên + thành tiền; ô số lượng; "kg × giá · VAT"; dòng phụ (ghi chú / CK / cảnh báo thiếu tồn màu cam).
- Chân cố định: "Nợ 11,6tr + đơn này / hạn mức 20tr · Trong hạn mức", **Tổng cộng (gồm VAT)**, **Lưu nháp** + **LƯU VÀ GIỮ HÀNG**. Nhiều chi nhánh: tab cuộn ngang ở đầu.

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

**Đợt 2 (3/12/2026)**:
- Điện thoại theo `Mobile.dc.html`: `ban-le/MobileBar.tsx` (thanh xanh: ☰ mở ngăn kéo điều hướng của AppShell, tab "Hoá đơn N", "+ HĐ mới", ô tìm + nút quét; gõ tìm ở màn giỏ hiện gợi ý thả xuống), `ban-le/MobileCart.tsx` viết lại (thẻ khách + bảng giá, giỏ dạng thẻ −/ô khối lượng/+, "kg × giá", dải KM, chân cố định Tổng tiền hàng / Giảm giá · KM / Khách cần trả / Giao hàng + THANH TOÁN). Nghiệp vụ P1–P6 giữ nguyên (sửa dòng ở BottomSheet khi chạm tên hàng, hàng cân mở bảng gõ khối lượng, P3 thanh toán màn riêng).
- `pos-desk.css`: màu chỉ lấy từ token `--color-*` của theme `rauhuyhung` (vài nền nhạt pha bằng `color-mix` từ token, khai báo một chỗ), khoảng cách `--spacing-*`, bo góc `--radius-*`, kích thước rem. Vẫn là CSS rời cho bố cục POS dày đặc (bảng giỏ theo cột, container query) — lý do ghi trong mô tả PR.
- Kiểm tra: `tsc` sạch; vitest `ban-le*`, `pos*`, `promo*` 16 file / 175 test đạt.
- **E2E chưa chạy lại đầy đủ theo yêu cầu chủ** (dừng giữa chừng 3/12). Kết quả đã có trước khi dừng (DB mới, `AI_MOCK=1`): `pos-kv-b`, `pos-kv-b-delivery`, `pos-return-fix`, `tem-can` đạt; `smoke` đạt sau khi sửa selector bước máy tính; `ban-le-hoan-thien-shots` chạy hết (riêng ảnh "chờ gán" 1440 lỗi vì máy dev không có `SEPAY_WEBHOOK_SECRET`); `pos-kv` đạt 1 lần trên bản cuối (lần chạy thứ hai bị dừng). Hai lần `pos-kv` trước đó hỏng ở bước quét mã khi ô tìm đang focus (bộ nhận máy quét lỡ nhịp) → đã sửa ở `PosDesk.tsx` (Enter với chuỗi 8–14 chữ số không khớp gợi ý thì tra mã như máy quét). Các commit sau `2f51145` chưa qua E2E.
- Ảnh: `docs/screenshots/pos-kv-*.png` (`e2e/pos-kv-anh.mjs`).

**Còn lại**:
0. Chạy lại E2E khi chủ cho phép: `smoke`, `pos-kv` (2 lần), `pos-kv-b`, `pos-kv-b-delivery`, `pos-return-fix`, `tem-can`, `ban-le-hoan-thien-shots`.
1. Bỏ nháp PR #71, chờ CI xanh rồi gộp (do chủ quyết).
2. ~~PR nháp **#61** (`claude/audit-ban-le`) bị thay thế bởi #71 — đóng sau khi #71 gộp (hỏi chủ).~~ Đã đóng 3/12.

## 4. PR #70 — Đơn sỉ theo bản thiết kế (nhánh `claude/donsi-kiotviet`, PR nháp)

Cập nhật 2/12/2026 (phiên tiếp theo). Ước tính **~85%**. **E2E chưa chạy lại theo yêu cầu chủ** (chủ yêu cầu bỏ qua E2E cho #70 ở phiên này).

**Đã làm**:
- Server: lô đơn sỉ (`routes/bulk-batch.ts`, `services/bulk-batch.ts`) nhận thuế, chiết khấu, ghi chú, khung giờ **theo từng đơn**; lỗi nói rõ chi nhánh nào (`details.addressId`).
- Server (mới): lô nhận `unitPrice` **chỉ** cho hàng chưa có giá bán sỉ (giá gợi ý từ giá nhập), cùng luật quyền như đơn lẻ (`keepPriceOnlyIfNoList`); hàng có bảng giá vẫn bỏ giá client. Trước đó "Lưu tất cả" hỏng cả lô (`no_price`) khi một tab có hàng "Giá gợi ý". Test `test/bulk-batch.test.ts` thêm ca.
- Giao diện máy tính: `donsi/OrderForm.tsx` + `donsi/order/` (thanh xanh, tab theo chi nhánh, bảng dòng căn thẳng, panel công nợ). Sửa ô Ngày giao tràn cột khi sidebar mở.
- Điện thoại 390 theo `DonSiMobile.dc.html`: thanh xanh có nút ≡ (mở ngăn kéo điều hướng của khung ứng dụng; thanh đầu chung ẩn trên màn này ở điện thoại), "Đơn sỉ mới", "Nhập nhanh"; thẻ khách · chi nhánh + "Giao … · khung giờ · bảng giá" (bấm để sửa); ô tìm hàng + "Chọn nhiều"; thẻ dòng (tên + thành tiền, ô SL, "kg × giá · VAT", dòng phụ ghi chú/CK/tồn, thiếu tồn màu cam, nút ⋯ mở CK/thuế/ghi chú/xoá); chân cố định (nợ + hạn mức, Tổng cộng gồm VAT, Lưu nháp + LƯU VÀ GIỮ HÀNG). Nhiều chi nhánh: tab cuộn ngang; "Nhập nhanh" có "Thêm đơn cho chi nhánh khác".
- `order.css`: bỏ hết hex, màu lấy từ token Astryx theme `rauhuyhung` (`--color-*`), khoảng cách/bo góc/chiều cao từ token. Vẫn là CSS rời vì bảng dày đặc + container query (lý do ghi ở đầu file).
- "Xem ảnh gốc" sau khi quét ảnh: đổi ảnh sang data URL bằng `<img>` + canvas (trước dùng `fetch(blob:)` bị CSP `connect-src 'self'` chặn → mất nút).
- Lưu tất cả xong chuyển sang Lô đã nhập kèm `customerId` (giữ ngữ cảnh khách).
- E2E đã sửa/ thêm (CHƯA chạy lại sau lần sửa cuối): `bulk-image` (ảnh bảng 3 chi nhánh → 3 tab → tab Láng Hạ bị chặn vì chiết khấu vượt tiền hàng → không lưu đơn nào, nhảy đúng tab, báo rõ chi nhánh → sửa → Lưu tất cả → 3 đơn đúng chi nhánh, tiền từng chi nhánh), `bulk-batch` (chờ trạng thái AI), `b2b` (ngăn kéo #69), bộ ảnh mới `e2e/donsi-kv-shots.mjs`.
- Ảnh: `docs/screenshots/donsi-kv-{1440-dai-icon,1440-sidebar-mo,1920,390,nhieu-cn-1440,nhieu-cn-390}.png` (chụp trước 2 sửa nhỏ: ô Ngày giao, nhãn nút "Lưu tất cả (N)" trên điện thoại).

**Kết quả lần chạy E2E gần nhất (trước các sửa cuối)**: `smoke` đạt, `bulk-chat` đạt, `khach-si` đạt; `bulk-image` lỗi "Xem ảnh gốc" (đã sửa, chưa chạy lại); `bulk-batch` lỗi nút "Xem mọi khách" (đã sửa, chưa chạy lại); `b2b` lỗi ngăn kéo điện thoại do #69 (đã sửa selector, chưa chạy lại); `gaps2` lỗi ở bước Thiết lập giá ("Chưa áp dụng") — ngoài phạm vi #70, có thể đã có trên `main`.

**Còn lại**:
1. Chạy lại E2E trên DB mới (`AI_MOCK=1`): `smoke` → `b2b`, `bulk-batch`, `bulk-chat`, `bulk-image`, `khach-si`, `smoke` → `gaps2`; chụp lại ảnh bằng `e2e/donsi-kv-shots.mjs`.
2. Ca "lưu độc lập từng tab" (khác ngày giao / đơn đang sửa) chưa có E2E.
3. Kiểm `gaps2` trên `main` để biết lỗi Thiết lập giá có sẵn hay không.
4. ~~Bỏ nháp, CI xanh rồi gộp. PR nháp **#59** (`claude/audit-don-si`) bị thay thế — đóng sau khi #70 gộp (hỏi chủ).~~ #70 đã gộp, #59 đã đóng 3/12.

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

- `main` = `4b7f029` (đã gồm #69 sidebar dải icon + responsive, #68 sửa sao lưu). Production đang ở `v1.2.2`; **chưa** phát hành `v1.2.3` cho #68/#69. *(Cập nhật 11/12/2026: production đã ở `v1.4.3`; các bản 1.2.3 → 1.4.3 đã phát hành.)*
- ~~Tạm dừng, chưa làm: audit UX/UI các nhóm Hàng hoá, Khách hàng, Giao dịch & NCC, Website (PR nháp #60 và các nhánh `claude/audit-*`)~~ — **bỏ** theo quyết định của chủ 3/12, #60 đã đóng. Vẫn còn: các vòng lặp truy vấn theo từng hàng còn lại ở `routes/products.ts` (danh sách), `products-ext.ts` (xuất Excel), `promotions.ts`, `competitors.ts`, `competitor-crawler.ts` — có thể chạm giới hạn truy vấn D1 của Workers Free khi nhiều hàng (xem #62, #67).
- Kinh nghiệm phiên: agent con hay chạm giới hạn 5 giờ — giao việc nhỏ, commit + đẩy sau mỗi phần; CI GitHub có lúc chậm vài chục phút trước khi chạy.
