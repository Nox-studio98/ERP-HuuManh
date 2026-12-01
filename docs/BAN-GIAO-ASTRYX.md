# Bàn giao: đợt "Astryx + đối chiếu KiotViet" (cập nhật 1/12/2026)

Tài liệu cho tài khoản/phiên Claude Code mới tiếp quản **toàn bộ** phần đang làm dở. Phiên cũ đã dừng hẳn; không còn agent nào ghi vào các nhánh dưới đây.

Đọc theo thứ tự:
1. `CLAUDE.md` (quy ước bắt buộc, khối ASTRYX cuối file).
2. Tài liệu này.
3. `docs/HUONG-DAN-TAI-KHOAN-MOI.md` (các bước thiết lập và lệnh chạy).
4. `docs/BAN-GIAO.md` (production, deploy bằng release tag, E2E).
5. `docs/wip/kv-astryx/` (đặc tả và concept).

---

## 1. Bối cảnh và quyết định của chủ

### 1.1 Mục tiêu đợt này
- Đối chiếu ERP với KiotViet Retail ở 5 phần: Bán hàng (POS + hoá đơn), Hàng hoá & kho, Giao dịch (nhập hàng) & Nhà cung cấp, Khách hàng, Bán sỉ; và viết lại website bán hàng.
- **Giao diện**: bố cục và thao tác **giống KiotViet** (bộ lọc trái + bảng + mở rộng dòng/tab chi tiết, tab nhiều hoá đơn, phím tắt, tìm nâng cao, sắp xếp cột, chọn cột hiển thị, thao tác hàng loạt). Chỗ làm tốt hơn KiotViet được thì làm tốt hơn. Giữ màu, logo, menu Rau Huy Hùng.
- **Nghiệp vụ**: giữ nguyên quy tắc hiện có (tiền VND nguyên, số lượng milli, thuế GTGT theo dòng, khách sỉ = công ty mẹ nhiều chi nhánh — bill riêng từng chi nhánh, công nợ/hạn mức chung; chứng từ phát hành bất biến → chứng từ điều chỉnh; khoá kỳ).
- **Thư viện giao diện**: Astryx 0.7.17 (React 19 + StyleX), theme `rauhuyhung` (ERP) và `rauhuyhungshop` (website). Áp dụng **dần theo màn**: các màn của đợt này viết bằng Astryx; màn khác giữ bộ thành phần cũ `src/web/components` tới đợt sau.

### 1.2 Câu chốt
- Chủ duyệt concept và **toàn bộ 45 câu chốt theo cột "Đề xuất"** trong `docs/wip/kv-astryx/questions.json` (mã C1–C2, W1–W5, BL1–BL7, DS1–DS8, HH1–HH8, GD1–GD8, KH1–KH8). Các mục ghi "đề xuất, chờ duyệt" trong concept/đặc tả cũng **làm**.
- **Hoãn**: KH8 (nhập khách từ KiotViet), W4 (ảnh sản phẩm thật — tạm khung "Ảnh minh hoạ"), BL5 (import hoá đơn bán lẻ từ Excel — không làm).

### 1.3 Website
- Cửa hàng **chủ yếu bán rau củ quả**, trái cây ít. Định vị "Rau củ quả tươi mỗi ngày"; danh mục gợi ý Rau ăn lá · Rau gia vị · Củ · Quả · Nấm · Trái cây (danh mục thật lấy từ nhóm hàng/CMS, không ghi cứng).
- Font tiêu đề Fraunces + nội dung Be Vietnam Pro; chỉ giao diện sáng; không bịa tên pháp lý, MST, đánh giá khách.

### 1.4 Đã xong trước đợt này
- PR #38 (đã gộp): bỏ hẳn "Giỏ quà & đặt trước" ở ERP và website (giữ bảng/API để đảo lại được).
- Production đang chạy release `v1.1.0` (website mới bản cũ, CMS, logo mới).

### 1.5 Cách làm chủ yêu cầu
- Opus điều phối, Sonnet thực thi; **tối đa 2 agent con chạy cùng lúc**.
- Mỗi nhóm một worktree riêng; **không `git stash`**; không `pkill` chung `wrangler dev`, chỉ dừng server theo cổng của mình.
- Trước khi báo xong: `npx tsc --noEmit` sạch, `npx vitest run` toàn bộ đạt, E2E liên quan đạt trên DB mới, chụp ảnh viewport 1440×900 và 390×844 mọi màn và **tự xem**, so với concept.
- PR nháp; **chỉ gộp khi chủ nói**.

---

## 2. Tình trạng các PR

`main` lúc bàn giao: có #38. Nền móng #39 và tài liệu này #46 được gộp ngay khi bàn giao (xem mục 6). Các PR khác **nhánh đã chứa nền móng** (đã merge `claude/astryx-nen`), sau khi #39 vào `main` chỉ cần `git merge origin/main`.

| PR | Nhánh | Nhóm | Server | Giao diện | CI lúc bàn giao | Commit cuối |
|---|---|---|---|---|---|---|
| #39 | claude/astryx-nen | Nền móng Astryx | — | Xong | Đạt | 51a5683 |
| #40 | claude/kv-ban-le | Bán lẻ | Xong | ~75% | Đạt (trước commit WIP) | 208576f (WIP) |
| #41 | claude/kv-hang-hoa | Hàng hoá & kho | Xong | ~90% | Đạt | 84a71b7 |
| #42 | claude/kv-khach-hang | Khách hàng | Xong | ~90% | Đạt | e35b71e |
| #43 | claude/web-astryx | Website | Xong (API nhỏ) | ~85% | Đạt | fa3cb86 |
| #44 | claude/kv-giao-dich | Giao dịch & NCC | Xong | ~85% | Đạt (trước commit WIP) | 6b3eabb (WIP) |
| #45 | claude/kv-don-si | Bán sỉ | Xong | ~80% | Đỏ do gitleaks (đã sửa 1de9f4a, chờ CI) | 1de9f4a |

**Commit "WIP (tạm dừng để bàn giao)"** (#40, #44, #45): sửa dở chưa chạy kiểm tra. Việc đầu tiên trên nhánh đó: `npx tsc --noEmit`, sửa lỗi, rồi chạy test.

Mô tả trên GitHub của #41, #42, #43, #45 **chưa cập nhật** phần giao diện (giai đoạn B); tình trạng đúng là bảng trên và mục 3. Khi làm xong, cập nhật mô tả PR.

---

## 3. Chi tiết từng nhóm

Đặc tả đầy đủ: `docs/wip/kv-astryx/gap-<nhom>.md` — bảng đối chiếu KiotViet (file:dòng), edge case, "Làm chưa tốt", đề xuất nghiệp vụ (N…/DX…), mục "Danh sách màn cho concept". Concept là **code Astryx thật** trong `docs/wip/kv-astryx/concept-erp/src/pages/<nhom>/*` và `concept-website/src/**`: port thẳng, thay dữ liệu mẫu bằng API thật.

### 3.0 Nền móng (#39) — XONG
- Phụ thuộc ghim chính xác: `@astryxdesign/core`, `cli`, `theme-neutral` 0.7.17; `@stylexjs/stylex`, `@stylexjs/unplugin` 0.19.2, `unplugin` 3.7.0, `lucide-react`, `@fontsource/be-vietnam-pro`, `@fontsource-variable/fraunces`. StyleX plugin ở `vite.config.ts` (ERP) và `vite.shop.config.ts` (website).
- Theme: `src/web/themes/rauhuyhung` + `src/web/astryx-themes.js`; `src/shop/web/themes/rauhuyhungshop` + `src/shop/web/astryx-themes.js`; nguồn chỉnh bằng editor ở `themes/`. (`astryx theme add` không nhận theme chép từ dự án khác nên module astryx-themes viết tay theo đúng định dạng file sinh.)
- ERP: `main.tsx` bọc `<Theme>` + `InternationalizationProvider` vi-VN; `App.tsx` dùng `AppShell`/`SideNav` (`height="auto"`, trang cuộn theo cửa sổ); giữ quyền, Ctrl K, chuông, menu tài khoản, chỉ báo ca, huy hiệu duyệt; icon lucide; mục `/khach-hang`. Một quy tắc CSS: `.main svg, .topbar svg {display:inline-block}` (reset Astryx đặt `svg{display:block}`).
- Website: chỉ chép theme, không bọc Theme (nhóm website tự bọc).
- E2E đạt: smoke, b2b, cms, shop, shop-b2b, ncc, pos-kv, pos-kv-b, online, hr, settings, gaps2, d4, po. `po` **bắt buộc** chạy `smoke` trước (cần lô có giá vốn); `ncc` cần `SHOP_BASE_URL` trỏ cổng website local.
- Bundle ERP JS entry tăng ~185 kB gzip (80 → 266 kB). Chấp nhận được ở máy cửa hàng; có thể tách chunk đợt sau.
- Thay đổi cho E2E: `main#main` → `#main` (khung mới là `div#main.main` trong `role=main`); điện thoại không còn `.tabbar` (nút "Mở điều hướng" mở ngăn kéo dạng dialog); máy tính không còn `.sidebar`, dùng `getByRole("navigation", {name:"Điều hướng"})`; liên kết logo đầu menu cũng là một link; `click body {x:5,y:5}` nay trúng logo → dùng `document.activeElement.blur()`.

### 3.1 Bán lẻ (#40) — nhánh `claude/kv-ban-le`
**Server (xong)** — migration `0057_ban_le_nen.sql`, `0058_ban_le_seed.sql` (0059 trống); id bì 910–913, khoản mục két 912–916 (không dùng 910/911 cho `cash_categories` vì 0035 đã dùng). File chính: `src/worker/routes/pos-ban-le.ts`, `routes/pos.ts`, `services/approval-pin.ts`, `services/shift-cash.ts`, `test/ban-le.test.ts`.
- Dòng hàng: `note` (≤200), `discountReason`, `tareMilli`; `payments.tendered`; phiếu in `/pos/receipt/:id` có lô + HSD. Bì khi bật `pos.tare_enabled`; danh mục `GET/POST/PATCH /tare-types`.
- PIN duyệt tại quầy (N6): `PUT/GET/DELETE /approval-pin`, `GET /pos/pin-approvers`, `POST /approvals/:id/pin-decide`; sai 5 lần khoá 15 phút; áp cho `order.discount/below_cost/credit/return` của chính thu ngân.
- QR quầy (N1): trạng thái `partial` (`receivedAmount`, `shortfall`), `POST /pos/qr-requests/:id/resolve` (`settle`/`cancel`), `POST /pos/qr-requests/:id/manual-confirm` (quản lý hoặc PIN), `GET /pos/qr-requests/manual/unmatched`; giao dịch thật về sau thì tự khớp, không ghi quỹ lần hai.
- Huỷ (N7/N10): `GET /orders/:id/void-preview`, `POST /orders/void/bulk` (≤50, mỗi đơn một batch).
- Ca & két (N8/N9): mệnh giá `denoms` khi mở/đóng ca, `keptCash` + `depositFundId` (nộp két = cặp phiếu chuyển quỹ trong batch chốt ca), `GET /shifts/last`, `POST/GET /shifts/:id/cash-moves`, `GET /shifts/deposit-funds`, cảnh báo ca mở quá `pos.shift_max_open_hours` (cron `*/30` có sẵn).
- Sổ quỹ luỹ kế `GET /funds/:id/ledger`. Lọc hoá đơn (N12): `code, product, customer, trackingNo, note, lineNote, debt, delivery`.
- Tham số: `pos.approval_pin_enabled`, `pos.tare_enabled`, `pos.manual_qr_confirm_enabled`, `pos.shift_max_open_hours`, `approval.shift_cash_out_vnd` (nhóm sẵn có).
- QR thu nợ khách lẻ dùng cơ chế sẵn có `POST /pos/invoices/:id/pay-info` + `POST /pos/debt-payments` (không dùng API của #45).

**Giao diện (đã có)** trong `src/web/screens/ban-le/` (`kit.tsx`, `PinApproval.tsx`, `CashMoveDialog.tsx`, `VoidDialog.tsx`, `QrExtras.tsx`, `AdvancedSearch.tsx`…): PIN, thu/chi két, mệnh giá + nộp két, xem trước/huỷ hàng loạt, QR thiếu/thủ công, tìm nâng cao 6 trường; Hoá đơn: lọc cột trái (≥1280px), hàng tổng cộng, chi tiết **mở rộng dưới dòng 3 tab** (BL3), QR thu nợ lẻ; POS: Bán nhanh/Bán thường, ghi chú dòng, bì, Cân ký, giảm giá %/lý do, chọn nhiều (P1), F6/F8/F10; Chốt ca; Sổ quỹ (tab trong Thu chi). Commit `eb199ac` sửa máy quét chịu nhịp giật (liên quan pos-kv chập chờn) — **chưa xác nhận** pos-kv ổn định.

**Còn lại**
1. Kiểm commit WIP `208576f` (`e2e/ban-le-shots2.mjs`): `tsc`, chạy.
2. `pos-kv` phải đạt **5 lần liên tiếp** trên DB mới (trước đây lỗi 2/5 ở bước quét mã gõ 5 ms). Nếu còn lỗi: tìm nguyên nhân gốc trong code (focus/render lại), không nới test.
3. Viết lại bằng Astryx theo concept: hộp thoại thanh toán nhiều phương thức (gợi ý mệnh giá, tiền thừa), bán giao hàng, khuyến mãi tự động, thêm nhanh khách/hàng; Bán thường lưới ảnh + lọc nhóm; 6 màn điện thoại P1–P6 (concept `ban-le-p1…p6`).
4. Ảnh 1440/390 mọi màn (đã có: Bán nhanh, Hoá đơn, Chi tiết, Đóng ca, Sổ quỹ; thiếu 390 của Huỷ, Tìm nâng cao, Thu/chi két; thiếu Bán thường, QR thiếu, PIN, P1–P6), so concept.
5. E2E: smoke, b2b, pos-kv, pos-kv-b, pos-kv-b-delivery, pos-return-fix, online, settings. `vitest` toàn bộ (lần gần nhất 1398/1398).
6. Sau khi #41 vào main: quét tem cân EAN-13 qua `GET /products/lookup` (giá hiện hành, HH1).
7. Ghi "Còn lại" trong PR: N11 link hoá đơn công khai (hoãn — cần chọn Worker, xem `docs/SECOPS.md`); QR nhận thiếu lần hai vào cùng mã → khoản chờ gán tay.

### 3.2 Hàng hoá & kho (#41) — nhánh `claude/kv-hang-hoa`
**Server (xong)** — migration `0065_hang_hoa_nhom_loai.sql`, `0066_gia_cong_thuc.sql`, `0067_kho_gop_huy_anh.sql` (0068–0069 trống, id 930–939 chưa dùng). Hợp đồng: `docs/API-hang-hoa.md`.
- N1 khoá đơn vị/loại khi đã có lô/chứng từ; N2 xoá chỉ khi chưa có chứng từ (409 gợi ý ngừng bán); N3 `/products/:id/impact|deactivate|activate`, `/products/bulk`; N4 nhóm 2 cấp (`parent_id`, `sort_order`, `/product-groups/reorder`); N5 loại **Dịch vụ** (`products.kind`: không lô/nhập kho/tem; `availableQty` trả rất lớn); N6 tem cân EAN-13 (2 + id 5 số + gram 6 số + số kiểm), `/products/lookup`; N7 `POST /labels/render` (không bao giờ có giá vốn); N8 daysCover/sellableDays/expiryRisk, bộ lọc, `/products/summary`, `/products/filter-options`; N9 `POST /products/po-plan` (chỉ đọc); N10 bảng giá công thức + tự cập nhật, `/prices/formula-preview`, `/price-lists/:id/apply-formula`; N11 **chặn giá ≤ vốn hoặc biên < 8%** (`prices.min_margin_bp`, 422 `below_min_margin`, bỏ qua bằng `overrideMargin` + lý do); N12 `/prices/compare`; N13 nhập Excel ghi đè cột + `possibleDuplicate`; N14 quyền `products.export`, `GET /products/export`; N15 gộp/sao chép/đếm theo nhóm phiếu kiểm kê; N17 ảnh chứng từ huỷ (≥ `waste.photo_required_vnd` = 500.000 ₫ hoặc lô cách ly), `/stock/waste-report`; N18 `default_location_id`; `GET /stock/expiry`.
- Tham số: `prices.min_margin_bp`, `products.cover_window_days` (14), `waste.photo_required_vnd`.
- Đã sửa 3 test cũ theo quy tắc mới (prices, fix5a-sales, fix2-reservation).

**Giao diện (đã có)** — commit `bd9636a` trở đi: danh sách lọc trái, xem nhanh, form, giá, kho, nhập Excel; E2E mới `e2e/hang-hoa.mjs` **đạt**; vitest toàn bộ **đạt** (lần chạy cuối của phiên cũ); `e2e/settings.mjs` nhận cổng qua `E2E_PORT`.

**Còn lại**
1. Chạy E2E `settings` (phiên cũ đang chạy dở) và các bộ liên quan: smoke → po, count-import, gaps2, d4 (DB riêng).
2. Ảnh 1440/390 mọi màn M1–M18, so concept `docs/wip/kv-astryx/concept-erp/src/pages/hang-hoa/*` (59 biến thể), sửa lệch.
3. Cập nhật mô tả PR #41 (giai đoạn B).

### 3.3 Khách hàng (#42) — nhánh `claude/kv-khach-hang`
**Server (xong)** — migration `0075_customer_groups_auto.sql`, `0076_customer_profile_fields.sql`, `0077_customer_code_short.sql` (dãy `KL-nnnn`), `0078_customer_settings.sql` (0079 trống). Chi tiết trong mô tả PR #42.
- `GET /customers` một điểm vào lẻ + sỉ (lọc, sắp xếp, tổng hợp toàn bộ kết quả, `summary.byType`); công nợ một truy vấn nhóm (hết N+1); **thiếu `debt.view` thì không trả công nợ/hạn mức/kỳ hạn** (sửa lỗ hổng); nhóm khách (`/customer-groups`, mẫu, preview, apply, thành viên 3 loại; mỗi khách một nhóm; nhóm sỉ không tự động; cron 00:00 có sẵn); xuất xlsx/csv, trùng, gộp, liên kết lẻ–sỉ, hàng loạt, ẩn danh NĐ13, phân tích, sinh nhật, cảnh báo nợ trên Tổng quan, nhập Excel khách lẻ có điểm đầu kỳ, mã `KL-nnnn` ở POS ERP.
- Tham số: `customers.debt_alert_enabled`, `customers.debt_max_days`.

**Giao diện (đã có)** — `145e143` trở đi: màn `/khach-hang` gộp, chi tiết lẻ/sỉ, nhóm khách, gộp trùng, phân tích; mã khách/mã chi nhánh nhập tay + đổi mã kèm đổi mã chi nhánh; người phụ trách; chuyển hướng `/customers/:id`, `/retail-customers/:id` → `/khach-hang/:id`; E2E mới `e2e/khach-hang.mjs`; đã sửa E2E b2b, gaps2, pos-kv-b, fix5-shots theo màn mới.

**Còn lại**
1. Có commit `c7d19b1 wip: tạo báo giá trên điện thoại` — kiểm lại.
2. Tab Công nợ dùng API của #45 (`/debts/customers/:id/by-branch`, `/debts/collect-requests`); trước khi #45 vào main thì ẩn khối gọn khi API 404 (kiểm đã làm chưa).
3. Chạy lại E2E liên quan (smoke → b2b, gaps2, pos-kv-b, online, khach-hang, d4), vitest toàn bộ, ảnh 1440/390 12 màn so concept, cập nhật PR.
4. Chưa làm (ghi PR): nhóm tự động chạy ngay khi đơn hoàn tất (hiện cron đêm + nút Chạy ngay).

### 3.4 Website (#43) — nhánh `claude/web-astryx`
**Đã có**: viết lại `src/shop/web` bằng Astryx (bỏ `ui.tsx`, `shop.css`, `lib/art.tsx`; thêm `kit.tsx`, `styles.ts`, `lib/content.tsx`) — trang chủ, danh mục + lọc, sản phẩm, giỏ, thanh toán, theo dõi/đặt thành công/chờ VietQR/xác nhận cân, đăng nhập/đăng ký/quên/đặt lại/xác minh, tài khoản (đơn, địa chỉ, điểm, hồ sơ, xoá TK), mua sỉ, bài viết, trang tĩnh (+ mục lục máy tính), 404, cổng `/ncc`. Migration `0080_dinh_vi_rau_cu_qua.sql` (chỉ đổi tên/khẩu hiệu khi còn mặc định cũ; trang CMS 901/902; "Rau về mỗi sáng"). API đổi mật khẩu + lịch sử điểm (kèm test). Seed rau riêng `seed/seed-rau.sql` (id 960–969, nạp trong `scripts/e2e-db.sh`, KHÔNG vào prod-base). E2E đã chuyển selector theo vai trò/nhãn: shop, shop-b2b, cms, d4 (phần website); script dựng ERP + website + `SHOP_BASE_URL`. Sửa a11y hero, header điện thoại.

**Còn lại**
1. **Bundle**: JS + CSS tải ngay ở `index.html` hiện ~266 kB gzip (trước viết lại ~128 kB; mục tiêu ≤ 200 kB cho trang chủ/danh mục/sản phẩm). Chunk lớn còn lại: `DateInput` 62 kB, `BottomSheet` 22 kB, `Selector`… — kiểm chunk nào đang preload ở đường đầu và lazy tiếp. **Không gộp khi chưa đạt mục tiêu** (khách dùng điện thoại 4G).
2. Chạy lại E2E: shop, shop-b2b, ncc (ERP + website cùng DB, `SHOP_BASE_URL` local), cms, d4 (DB riêng); vitest toàn bộ.
3. Ảnh 1440/390 mọi màn + /ncc + hồ sơ, so concept `concept-website`; Lighthouse mobile trang chủ và sản phẩm (ghi điểm vào PR).
4. "Giao đến" (chọn khu vực) trên header điện thoại — kiểm đã có chưa.
5. Sau khi #42 vào main: khách tạo từ website (`src/shop/worker/routes/auth.ts`, `checkout.ts`) dùng hàm sinh mã `KL-nnnn` của #42.
6. Cập nhật mô tả PR #43.

### 3.5 Giao dịch & NCC (#44) — nhánh `claude/kv-giao-dich`
**Server (xong)** — migration `0070_gd_phieu_nhap.sql` … `0074_gd_cong_ncc.sql`, id 940–943 (khoản mục chi 940/941 — chi phí bên thứ ba không vào lãi lỗ; NCC "Dịch vụ khác" id 940). Chi tiết API trong mô tả PR #44 (đầy đủ, đã cập nhật).
- Phiếu nhập: giảm giá dòng/phiếu, chi phí nhập phân bổ giá vốn lô, trả NCC ngay (thủ kho tiền mặt trong hạn mức `purchase.warehouse_cash_limit_vnd`/ngày, kế toán đối soát), chặn trùng số HĐ (mở khoá bằng lý do), cảnh báo giá tăng, sao chép, PDF.
- Trả hàng NCC: `settleMode` credit/refund/exchange, trả nhanh, VAT hoàn. VAT đầu vào `GET /reports/vat-input` (mặc định `purchase.vat_mode=cost`; khấu trừ chỉ khi kế toán xác nhận — GD1).
- NCC: nhóm, hồ sơ đầy đủ, cảnh báo trùng SĐT/MST, tổng quan/hàng/lịch sử/chất lượng (chỉ chủ + quản lý)/VietQR (số TK chỉ lộ khi có `debt.view`), giá thoả thuận. Hoá đơn đầu vào (XML, khớp MST/hàng), mua dịch vụ (chung sổ phải trả, lặp tháng), cọc PO, sao chép PO, gợi ý trừ hàng chờ về. Cổng NCC server: bảng giá, báo giao, gửi hoá đơn, xác nhận số dư (lọc theo `supplier_id`, test IDOR).
- Tham số biên lãi dùng chung `prices.min_margin_bp` của #41 (fallback 800 khi chưa có).

**Giao diện (đã có)**: `/nhap-hang` (danh sách + phiếu toàn màn hình), `/tra-hang-nhap`, `/purchase-invoices`, `/service-purchases`, `/suppliers` viết lại (6 tab), Đặt hàng nhập, Gợi ý đặt hàng, Nhận hàng theo PO, Cài đặt mua hàng + VAT đầu vào (`927ae78`). E2E mới `e2e/giao-dich.mjs`; đã sửa smoke, online, b2b, ncc. Vitest toàn bộ 1435 đạt (trước 3 sửa server nhỏ cuối).

**Còn lại**
1. Kiểm commit WIP `6b3eabb` (`e2e/po.mjs`, `DatHangNhap.tsx`): `tsc`, chạy `po` (smoke trước).
2. Nút "Ghi sổ" bị cắt ở chân hộp thoại toàn màn hình phiếu nhập trên 390px (`NhapHang.tsx`, `Dialog variant="fullscreen"` + `LayoutFooter`).
3. Màn: loại chi phí nhập (`/purchase-cost-types`), xem bảng giá/báo giao/hoá đơn NCC gửi (`/supplier-quotes`, `/supplier-submissions`, accept/reject), VietQR trả NCC, phím tắt F3/F4/F8, nhiều tab phiếu nhập (kiểm commit `927ae78` đã làm phần nào).
4. Vitest toàn bộ, E2E (smoke → po, giao-dich, ncc, gaps2, count-import, d4), ảnh 1440/390 so concept, cập nhật PR.
5. Hoãn (ghi PR): đảo phiếu trả hàng đã ghi sổ, in tem lô, OCR hoá đơn đầu vào từ ảnh.

### 3.6 Bán sỉ (#45) — nhánh `claude/kv-don-si`
**Server (xong)** — migration `0060_invoice_branch_collect.sql`, `0061_b2b_draft_window_discount.sql`, `0062_collect_shortfall_templates.sql` (0063–0064 trống; id 920–927 chỉ trong test). Chi tiết trong mô tả PR #45.
- Hoá đơn lưu chi nhánh `invoices.address_id` (backfill từ đơn, trừ HĐĐT đã phát hành; đọc COALESCE với đơn); `GET /debts/customers/:id/by-branch`; sao kê `?groupBy=branch`; `/invoices?addressId=`; PDF ghi "Giao tại".
- QR thu nợ nhiều hoá đơn: `POST/GET /debts/collect-requests`, `/:id`, `/:id/cancel`, `/:id/accept-shortfall` (thiếu ≤ `debt.small_writeoff_vnd` xoá ngay, lớn hơn chờ duyệt); SePay gạch cũ nhất trước, thiếu gạch tới hết tiền, dư thành số dư có; mã huỷ/hết hạn/đã thu → chờ hoàn.
- Đơn: nháp (`draft:true`, `POST /b2b/orders/:id/confirm`), `GET /b2b/credit-preview` (3 lối ra), chiết khấu dòng/đơn (lý do bắt buộc, vượt `b2b.max_discount_bp` cần `b2b.approve`, thuế sau chiết khấu), khung giờ + `GET /b2b/pick-list` + `/b2b/delivery-windows`, `GET /b2b/duplicate-check`, khách hay đặt + giá lần trước, lịch sử đơn; danh sách có đã thu/còn nợ + lọc.
- Giao: thu ngay khi giao (`paid`), chênh cân (`variance`, quá `b2b.weight_tolerance_bp` bắt buộc lý do). Trả hàng: `refund.mode` debt/keep_credit/cash/transfer; quá `b2b.return_max_days` cần duyệt, không nhập kho; lô quá hạn không nhập lại.
- Mẫu tin Zalo 10 mẫu `message.tpl.*` (chủ sửa qua Cài đặt; không có biến giá vốn); nhập hàng loạt: trùng theo chi nhánh, `GET /bulk-import/template.csv`, `POST /bulk-import/errors.csv`.

**Giao diện (đã có)**: danh sách, tạo/sửa, chi tiết đơn sỉ, mẫu tin Zalo (`3188f06`); soạn & giao, hoá đơn sỉ, công nợ theo chi nhánh + QR (`c5da7d7`); E2E b2b + nhập hàng loạt nhận khách/ngày/nguồn từ màn tạo đơn (`6681f61`). Giai đoạn B hoàn thiện (phiên 1/12): **trả hàng sỉ** (`donsi/Return.tsx`: lý do + nhập kho/huỷ theo từng dòng, xem trước hoá đơn điều chỉnh, sau khi lập mở hoá đơn điều chỉnh liên kết hai chiều), **báo giá** (`donsi/Quotes.tsx`: lọc, tạo, gửi tin, gia hạn, huỷ, chuyển thành đơn có so giá báo với giá hiện tại), **nguồn đơn** (`donsi/Nguon.tsx`, nút trong màn tạo đơn: báo giá / sao chép / đơn lặp; báo giá gắn `quoteId` vào đơn), **đơn lặp** (`donsi/Recurring.tsx`), khung **nhập hàng loạt** (`b2b/bulk/BulkImport.tsx`: tiêu đề, thẻ, chọn khách/ngày/nguồn bằng Astryx; thanh tóm tắt nằm ở chân trang dính đáy), **bản điện thoại** (hộp thoại dài toàn màn hình có chân dính `FormDialog` trong `donsi/kit.tsx`; chân trang dính của tạo đơn, chi tiết đơn). Lưu ý: `Tab` của Astryx không có vai trò `tab` (là `button`) nên E2E bulk-* đã đổi selector. Mã trong `src/web/screens/donsi/`.

**Còn lại**
1. Dòng hàng **Dịch vụ** (sau khi #41 vào main): `products.kind`, không lô — `priceLines` và `confirmOrderFlow` chưa phân biệt; xử lý + test (mục 4).
2. Đơn lặp: xem trước đơn sắp sinh, bỏ qua một ngày, báo thiếu hàng trước 1 ngày (concept đề xuất, cần API).
3. Chưa làm: bảng kê cuối tháng (concept "đề xuất, chờ duyệt"); mẫu in phiếu soạn/giao theo chi nhánh; chọn cột + gộp nhiều đơn thành một ở danh sách; bản vẽ lại từng bước của nhập hàng loạt (lưới duyệt ô, quy chuẩn tên, lô) vẫn dùng bộ thành phần cũ trong `b2b/bulk/`.
4. HĐĐT dòng có chiết khấu chưa gửi trường chiết khấu sang MISA; QR hình trên PDF hoá đơn (hiện chỉ in nội dung chuyển khoản).
5. Ngôn xưng theo khách (anh/chị/cô/chú) trong mẫu tin Zalo.
6. Hoàn tiền cash/transfer khi trả hàng là bước riêng sau phiếu trả (lỗi thì số dư có vẫn nằm trên khách).
7. `e2e/gaps2.mjs` (đơn lặp theo thẻ cũ) và `ux2b-shots.mjs` còn dựa vào giao diện cũ của báo giá/đơn lặp: sửa khi cần chạy lại.

---

## 4. Hợp đồng chéo, migration, cổng

| Nhóm | Nhánh | Migration | Id seed cố định | Cổng E2E |
|---|---|---|---|---|
| nền móng | claude/astryx-nen | — | — | 9601–9619 |
| ban-le | claude/kv-ban-le | 0057–0059 | 910–919 | 9621–9639 |
| don-si | claude/kv-don-si | 0060–0064 | 920–929 | 9641–9659 |
| hang-hoa | claude/kv-hang-hoa | 0065–0069 | 930–939 | 9661–9679 |
| giao-dich | claude/kv-giao-dich | 0070–0074 | 940–949 | 9681–9699 |
| khach-hang | claude/kv-khach-hang | 0075–0079 | 950–959 | 9701–9719 |
| website | claude/web-astryx | 0080–0081 | 960–969 | 9721–9739 |

- Công nợ theo chi nhánh + QR thu nợ nhiều hoá đơn: chủ sở hữu #45 (0060); #42 chỉ gọi API.
- Biên lãi: `prices.min_margin_bp` (#41), #44 đọc lại.
- Dịch vụ không lô (#41) ảnh hưởng POS (#40) và đơn sỉ (#45).
- Không PR nào thêm **nhóm** tham số → số nhóm trong `e2e/settings.mjs` giữ nguyên (kiểm lại khi gộp).
- File dễ xung đột khi gộp: `src/web/App.tsx` (route + menu), `src/worker/services/settings-registry.ts`, `src/worker/routes/inventory.ts` + `routes/products.ts` (#41 và #44 cùng sửa), `src/worker/services/debt.ts` / `routes/debts.ts` (#44 và #45), `e2e/*.mjs` (nhiều nhóm cùng sửa selector), `.gitleaksignore`, `scripts/e2e-db.sh` (#43 thêm seed rau).

## 5. Thứ tự gộp đề xuất

1. #39 (nền móng) và #46 (tài liệu) — gộp ngay lúc bàn giao.
2. Mỗi PR còn lại khi xong: `git merge origin/main`, giải xung đột, chạy lại toàn bộ kiểm tra, CI xanh, báo chủ.
3. Thứ tự gợi ý: #41 → #42 → #44 → #45 → #40 → #43 (server trước, website cuối vì phụ thuộc mã KL của #42).
4. Tốt nhất ghép thử tất cả trên một nhánh tích hợp trước khi gộp, chạy `vitest` + E2E toàn bộ (mỗi bộ DB mới, smoke trước b2b/po, d4 DB riêng).
5. Sau khi gộp hết: chủ tạo release `v1.2.0` trên GitHub, duyệt `deploy-production`; kiểm production (website, `/api/health`, ERP).

## 6. Lưu ý đã gặp
- Agent con chạm giới hạn 5 giờ và dừng giữa chừng; agent có ngữ cảnh quá lớn có thể dừng ngay khi gọi lại → giao agent mới với đặc tả gọn. **Không để hai agent cùng ghi một worktree** (đã xảy ra một lần).
- gitleaks báo nhầm `generic-api-key` cho dòng khai báo khoá tham số trong `settings-registry.ts` → thêm fingerprint vào `.gitleaksignore` (dạng `<commit>:<file>:generic-api-key:<dòng>`), không đổi tên khoá.
- Điện thoại: ERP không còn thanh tab đáy (ngăn kéo điều hướng). Hỏi chủ nếu nhân viên cần lại thanh đáy cho POS.
- Artifact concept/ảnh trên claude.ai gắn với tài khoản cũ — tài khoản mới dựng lại concept từ `docs/wip/kv-astryx/concept-*` (xem `docs/HUONG-DAN-TAI-KHOAN-MOI.md`).
- Production: `app.rauhuyhung.com` chưa có Cloudflare Access; `BOOTSTRAP_TOKEN` vẫn được nạp mỗi lần deploy từ GitHub Secret `PROD_BOOTSTRAP_TOKEN`; Cloudflare chặn bot làm bước "Smoke test" của job deploy đỏ dù deploy thành công (xem `docs/BAN-GIAO.md`).
