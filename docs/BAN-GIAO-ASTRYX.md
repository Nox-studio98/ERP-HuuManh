# Bàn giao: đợt "Astryx + đối chiếu KiotViet" (1/12/2026)

Tài liệu cho tài khoản/phiên Claude Code mới tiếp quản phần đang làm dở. Hướng dẫn từng bước cho tài khoản mới: `docs/HUONG-DAN-TAI-KHOAN-MOI.md`. Đọc kèm `CLAUDE.md`, `docs/BAN-GIAO.md` (production, deploy, E2E) và thư mục `docs/wip/kv-astryx/` (đặc tả, concept).

## 1. Bối cảnh và quyết định của chủ

- Mục tiêu: đối chiếu ERP với KiotViet (Bán hàng, Hàng hoá, Giao dịch, Nhà cung cấp, Khách hàng) để **giao diện giống bố cục/thao tác KiotViet** (bộ lọc trái + bảng + mở rộng dòng, tab nhiều hoá đơn, phím tắt, tìm nâng cao, chọn cột, thao tác hàng loạt), chỗ làm tốt hơn được thì làm tốt hơn; và viết lại website bán hàng.
- Giao diện mới viết bằng thư viện **Astryx 0.7.17** (React 19 + StyleX), áp dụng **dần theo màn**: các màn trong đợt này viết bằng Astryx, màn khác giữ nguyên tới đợt sau.
- Chủ đã duyệt concept và **toàn bộ 45 câu chốt theo cột "Đề xuất"**: `docs/wip/kv-astryx/questions.json` (gồm cả các mục "đề xuất, chờ duyệt" trong concept → làm). Hoãn: KH8 (nhập khách từ KiotViet), W4 (ảnh sản phẩm thật).
- Website: cửa hàng **chủ yếu bán rau củ quả**, trái cây ít → định vị "Rau củ quả tươi mỗi ngày", danh mục gợi ý Rau ăn lá · Rau gia vị · Củ · Quả · Nấm · Trái cây.
- Đã bỏ hẳn "Giỏ quà & đặt trước" (PR #38 đã gộp).
- **Gộp:** chủ sẽ gộp tất cả một lần khi mọi PR xong. Không gộp lẻ. Mỗi PR để nháp tới khi xong.
- **Nhịp làm:** chủ muốn chạy **tối đa 2 agent con cùng lúc**.

## 1b. Chia việc giữa hai tài khoản (chủ chốt 1/12)

- **Tài khoản mới làm ngay: #40 (Bán lẻ) và #45 (Bán sỉ).** Chỉ sửa trên hai nhánh `claude/kv-ban-le` và `claude/kv-don-si`, worktree riêng, cổng 9621–9639 và 9641–9659. Bắt đầu: `git fetch origin && git checkout <nhánh>` (commit cuối là WIP), `npm ci --legacy-peer-deps`, `npx tsc --noEmit` rồi làm tiếp mục 3.1 / 3.6.
- **Tài khoản cũ làm xong và gộp: #39 → #41 → #42 → #44 → #43 → #46** (theo thứ tự). Tài khoản mới KHÔNG sửa các nhánh này.
- Khi `main` đã có các PR trên: trên #40/#45 chạy `git merge origin/main`, giải xung đột (thường ở `src/web/App.tsx` menu, `settings-registry.ts`, `e2e/*.mjs`), chạy lại `tsc`, `vitest` toàn bộ, E2E liên quan; lưu ý quy tắc biên lãi 8% (#41) và hàng Dịch vụ không lô (#41) có thể làm vỡ test/luồng của #40/#45.
- Khi xong: để PR nháp, báo chủ; chủ gộp.

## 2. Tình trạng từng PR (lúc bàn giao)

| PR | Nhánh | Nhóm | Server | Giao diện | Còn lại chính |
|---|---|---|---|---|---|
| #39 | claude/astryx-nen | Nền móng Astryx | — | Xong | Không. E2E đạt (po cần chạy smoke trước, ncc cần `SHOP_BASE_URL` local) |
| #40 | claude/kv-ban-le | Bán lẻ (POS, hoá đơn, ca, sổ quỹ) | Xong | ~60% | Xem 3.1 |
| #41 | claude/kv-hang-hoa | Hàng hoá & kho | Xong | Gần xong (đang làm ở phiên cũ lúc bàn giao) | Xem 3.2 |
| #42 | claude/kv-khach-hang | Khách hàng gộp | Xong | Phần lớn đã đẩy | Xem 3.3 |
| #43 | claude/web-astryx | Website | (API nhỏ) | Phần lớn (đang làm ở phiên cũ lúc bàn giao) | Xem 3.4 |
| #44 | claude/kv-giao-dich | Giao dịch & NCC | Xong | ~75% | Xem 3.5 |
| #45 | claude/kv-don-si | Bán sỉ | Xong | Phần lớn | Xem 3.6 |

Commit cuối của #40, #44, #45 là commit **"WIP (tạm dừng để bàn giao)"**: chứa sửa dở chưa chạy kiểm tra — bắt đầu bằng `npx tsc --noEmit` và sửa lỗi trước.
Mô tả từng PR trên GitHub có mục "Còn lại" do agent ghi; ưu tiên đọc mô tả PR mới nhất (`gh api repos/Nox-studio98/ERP-HuuManh/pulls/<n> --jq .body`).

## 3. Việc còn lại theo nhóm

Đặc tả đầy đủ: `docs/wip/kv-astryx/gap-<nhom>.md` (bảng đối chiếu, edge case, đề xuất nghiệp vụ N…/DX…, "Danh sách màn cho concept"). Concept là **code Astryx thật**: `docs/wip/kv-astryx/concept-erp/src/pages/<nhom>/*` và `concept-website/src/**` — port thẳng, thay dữ liệu mẫu bằng API.

### 3.1 Bán lẻ (#40)
- `pos-kv` chập chờn ở bước quét mã gõ nhanh (2/5 lần): tìm nguyên nhân gốc trong code (mất focus/render lại khi gõ), không nới test; chạy 5 lần liên tiếp đạt.
- Port nốt concept: Hoá đơn mở rộng dưới dòng 3 tab (BL3), hộp thoại Cân ký có bàn phím số + bì, viết lại hộp thoại khuyến mãi/giảm giá, thanh toán nhiều phương thức, bán giao hàng, thêm nhanh khách/hàng; Bán thường lưới ảnh; 6 màn điện thoại P1–P6.
- Ảnh 1440/390 mọi màn, so concept.
- Hoãn (đã ghi PR): N11 link hoá đơn công khai; QR nhận thiếu lần 2 vào khoản chờ; quét tem cân qua `GET /products/lookup` sau khi #41 gộp; BL5 không làm.

### 3.2 Hàng hoá & kho (#41)
- Kiểm commit cuối, E2E `hang-hoa.mjs` đã đạt ở phiên cũ; còn xem ảnh, vitest toàn bộ, cập nhật mô tả PR.
- Quy tắc mới ảnh hưởng nhóm khác: chặn giá ≤ vốn/biên < 8% (`prices.min_margin_bp`), hàng Dịch vụ không lô.

### 3.3 Khách hàng (#42)
- Màn `/khach-hang` gộp lẻ + sỉ; công nợ theo chi nhánh dùng API của #45 (`GET /debts/customers/:id/by-branch`, `/debts/collect-requests`).
- Còn: sửa `gaps2` theo UI mới, chạy lại E2E liên quan, ảnh, cập nhật PR. Nhóm tự động chỉ chạy theo cron đêm (chưa chạy khi đơn hoàn tất).

### 3.4 Website (#43)
- **Bundle**: trước ~128 kB gzip JS đầu, sau khi viết lại ~427 kB → mục tiêu ≤ 200 kB ở trang chủ/danh mục/sản phẩm (import theo đường dẫn con, lazy theo route, tìm vì sao `accessibleName` vào bundle). Không gộp khi chưa đạt.
- E2E website (shop, shop-b2b, ncc, cms, phần website của d4) viết lại selector theo role/nhãn.
- API đổi mật khẩu khi đăng nhập + lịch sử điểm; "Giao đến" trên header điện thoại; mục lục trang tĩnh; seed rau `seed/seed-rau.sql` (id 960–969, chỉ cho dev/E2E, không vào prod-base); ảnh + Lighthouse mobile.
- Mã khách lẻ `KL-nnnn` cho khách tạo từ website: làm sau khi #42 gộp (dùng hàm sinh mã của #42).

### 3.5 Giao dịch & NCC (#44)
- Commit WIP có màn Đặt hàng nhập/Gợi ý đặt hàng/Nhận hàng theo PO đang dở.
- Còn: nút "Ghi sổ" bị cắt ở chân hộp thoại toàn màn hình trên 390px; M9 VAT đầu vào (thẻ cài đặt + tab báo cáo); màn loại chi phí nhập; màn xem bảng giá/báo giao/hoá đơn NCC gửi; VietQR trả NCC; phím tắt F3/F4/F8; nhiều tab phiếu nhập; vitest toàn bộ; ảnh.
- Hoãn: đảo phiếu trả đã ghi sổ, in tem lô, OCR hoá đơn đầu vào.

### 3.6 Bán sỉ (#45)
- Commit WIP có sửa dở ở `e2e/b2b.mjs`, `donsi/Debts.tsx`, `donsi/Zalo.tsx`.
- Còn: chạy E2E (b2b, bulk-batch, bulk-chat, bulk-image, shop-b2b, ncc phần ERP) trên DB mới, ảnh 1440/390, vitest, cập nhật PR.
- Ghi chú: dòng hàng loại Dịch vụ (từ #41) chưa được `priceLines`/`confirmOrderFlow` phân biệt — xử lý khi gộp. HĐĐT dòng có chiết khấu chưa gửi trường chiết khấu sang MISA.

## 4. Hợp đồng chéo, migration, cổng

| Nhóm | Migration | Id seed cố định | Cổng E2E |
|---|---|---|---|
| ban-le | 0057–0059 | 910–919 | 9621–9639 |
| don-si | 0060–0064 | 920–929 | 9641–9659 |
| hang-hoa | 0065–0069 | 930–939 | 9661–9679 |
| giao-dich | 0070–0074 | 940–949 | 9681–9699 |
| khach-hang | 0075–0079 | 950–959 | 9701–9719 |
| website | 0080–0081 | 960–969 | 9721–9739 |

- Công nợ theo chi nhánh + QR thu nợ nhiều hoá đơn: chủ sở hữu #45 (migration 0060). Hợp đồng chi tiết trong `docs/wip/kv-astryx/IMPLEMENT.md`.
- Tham số biên lãi dùng chung `prices.min_margin_bp` (#41); #44 đọc lại khoá này.
- Không PR nào thêm NHÓM tham số mới → `e2e/settings.mjs` không đổi số nhóm (kiểm lại khi gộp).
- Khung Astryx (#39) đổi E2E: `main#main` → `#main`; điện thoại không còn `.tabbar` (nút "Mở điều hướng"); menu máy tính `getByRole("navigation", {name:"Điều hướng"})`.

## 5. Thứ tự gộp đề xuất (khi chủ cho gộp)

1. Ghép thử tất cả trên một nhánh tích hợp theo thứ tự: #39 → #40 → #41 → #42 → #44 → #45 → #43, giải xung đột (App.tsx menu, settings-registry, inventory.ts/products.ts giữa #41 và #44), chạy `tsc`, `vitest` toàn bộ, E2E toàn bộ (mỗi bộ DB mới, smoke trước b2b/po, d4 DB riêng).
2. Báo chủ kết quả; chủ gộp theo đúng thứ tự trên (mỗi PR cập nhật theo main trước khi gộp).
3. Release `v1.2.0` (chủ tạo tag trên GitHub, duyệt `deploy-production`).

## 6. Thiết lập cho tài khoản mới

1. Quyền GitHub vào `Nox-studio98/ERP-HuuManh` (kết nối GitHub + Claude GitHub App) — xem `docs/BAN-GIAO.md` mục 4.
2. Mỗi nhóm một worktree: `git worktree add -b <nhánh> ../wt-<nhom> origin/<nhánh>`; trong worktree `npm ci --legacy-peer-deps` (không symlink node_modules — phụ thuộc Astryx mới); `.dev.vars` theo `docs/BAN-GIAO.md` mục 4.
3. E2E: `AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/<thư-mục-mới> <cổng>`; website cùng DB theo `docs/BAN-GIAO.md`; dừng server bằng PID của tiến trình `wrangler … --port <cổng>` (không pkill chung), xoá `.wrangler/<thư mục>` khi xong.
4. Astryx: đọc khối ASTRYX cuối `CLAUDE.md`; `npx astryx component <Tên>` trước khi dùng; màn mới không dùng `<div>/<span>/className/style`/hex tự viết.
5. Concept chạy được: `cd docs/wip/kv-astryx/concept-erp && npm i --legacy-peer-deps && npx vite` (theme lấy từ `themes/` ở gốc repo — chép `themes/rauhuyhung` thành `concept-erp/themes/rauhuyhung` rồi `npx astryx theme add rauhuyhung`; website tương tự với `rauhuyhungshop`).

## 7. Quy tắc làm việc của chủ (giữ nguyên)

- Opus điều phối, Sonnet thực thi; tối đa 2 agent con cùng lúc.
- Không `git stash`; không pkill chung `wrangler dev`.
- Trước khi báo xong: `tsc` sạch, `vitest` toàn bộ đạt, E2E liên quan đạt trên DB mới, chụp ảnh viewport 1440×900 và 390×844 mọi màn và tự xem.
- PR nháp, **chỉ gộp khi chủ nói** (chủ định gộp tất cả một lần).
- Không bí mật trong code/tài liệu (CI chạy gitleaks).

## 8. Lưu ý đã gặp

- Agent con hay chạm giới hạn 5 giờ và dừng giữa chừng; agent có ngữ cảnh quá lớn có thể dừng ngay khi được gọi lại → giao agent mới với đặc tả gọn, KHÔNG để hai agent cùng ghi một worktree.
- Bundle ERP tăng ~185 kB gzip do Astryx (#39): chấp nhận được ở máy cửa hàng; có thể tách chunk sau.
- Trên điện thoại, ERP không còn thanh tab đáy (dùng ngăn kéo điều hướng) — hỏi chủ nếu nhân viên cần lại thanh đáy.
- Artifact concept và ảnh (claude.ai) gắn với tài khoản cũ, tài khoản mới không mở được — dùng code concept trong repo để dựng lại ảnh.
