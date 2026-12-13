# Bàn giao công việc — ERP Rau Huy Hùng (cập nhật 13/12/2026)

Dành cho **người hoặc tài khoản tiếp nhận** (kể cả một phiên Claude Code mới). Đọc theo thứ tự:
1. File này — trạng thái, cách vận hành production, thiết lập lại khi đổi tài khoản.
2. **`docs/WIP.md`** — việc đang dở, việc chờ chủ cửa hàng / khách, giả định cần xác nhận.
3. `CLAUDE.md` — quy ước code bắt buộc; `docs/GO-LIVE.md` — các bước go-live còn lại (nạp dữ liệu thật).

Tên dự án trong repo vẫn là "ERP Hữu Mạnh" (`huu-manh-*`). Tên hiển thị cho người dùng từ 29/11/2026 là **"Rau Huy Hùng"**.

---

## 1. Trạng thái nhanh

| Hạng mục | Trạng thái |
|---|---|
| `main` | Gồm mọi thứ tới loạt PR bán hàng 1 luồng 13/12/2026 ([#118](https://github.com/Nox-studio98/ERP-HuuManh/pull/118), [#119](https://github.com/Nox-studio98/ERP-HuuManh/pull/119), [#120](https://github.com/Nox-studio98/ERP-HuuManh/pull/120), [#121](https://github.com/Nox-studio98/ERP-HuuManh/pull/121)). Xem mục "Đã gộp, chưa phát hành" bên dưới. |
| **Production** | ✅ **Đang chạy**, dữ liệu trống (chưa nạp dữ liệu thật, chưa mở bán). ERP `https://app.rauhuyhung.com`, website `https://rauhuyhung.com` (+ `www`). Tài khoản chủ đã tạo. |
| Bản đang chạy trên production | Release **`v1.4.3`** (11/12/2026). Lịch sử release: trang Releases trên GitHub và `docs/GOP-Y-KHACH-8-12.md`. Với v1.4.0 → v1.4.3, các bước migration, deploy ERP và website đều xong; chỉ bước smoke test báo đỏ (xem dòng dưới). |
| Job `deploy-production` | ⚠️ Bước **Smoke test** báo lỗi ở v1.4.0, v1.4.1, v1.4.2, v1.4.3. Nguyên nhân: `https://rauhuyhung.com/api/health` trả trang challenge "Just a moment..." của Cloudflare (Bot Fight Mode hoặc quy tắc chặn) cho GitHub Actions. Deploy vẫn xong. Chưa sửa. |
| Bản demo `*.noxelis.co` | **Đã gỡ** (29/11): xoá 2 Worker demo + D1 demo, bỏ `env.demo` và job `deploy-demo`. R2 `huu-manh-erp-files` (demo) có thể còn, xoá tay nếu muốn. |
| Kiểm thử trên `main` | CI job `test` xanh ở v1.4.0 → v1.4.3, và ở PR #114, #115 (12/12/2026). Ghi nhận 11/12/2026: vitest toàn bộ đạt (1.856 test); E2E 15 bộ liên quan đạt (chi tiết ở `docs/GOP-Y-KHACH-8-12.md`). E2E đủ 32 bộ lần cuối: 10/12/2026 (trước PR #113). |
| Đang dở / tạm dừng | Sửa smoke test; AI đọc ảnh bảng (code xong ở PR nháp `claude/bulk-ocr`, chờ gộp + đo ảnh thật), bộ slide hướng dẫn, SePay thật, push VAPID — xem **`docs/WIP.md`**. |

### Release sau 29/11 (đến v1.4.3)
| Release | Ngày (UTC) | Nội dung chính |
|---|---|---|
| `v1.1.0` | 30/11 | Website mới "Siêu thị gọn", CMS, đơn sỉ có thuế theo dòng, logo mới. |
| `v1.2.0` | 2/12 | Giao diện Astryx và đối chiếu KiotViet (#39–#56); migration 0057–0086. |
| `v1.2.1` → `v1.2.5` | 2–3/12 | Sửa lỗi hàng hoá khi nhiều mặt hàng (D1 quá 100 tham số), bán hàng chọn hàng cân, phím tắt, sidebar điện thoại, sửa lệch concept (#62–#66, #87, #88 và các PR concept #77–#86). |
| `v1.3.0` / `v1.3.1` | 8/12 | Xử lý ghi chú khách (#93–#108): nhập đơn sỉ theo bảng, sửa giá tay kèm gợi ý, công nợ theo MST, nguồn đơn, skeleton loading, ghi theo lô. |
| `v1.4.0` | 9/12 | Góp ý khách 8/12 (PR #109): bán âm, tìm không dấu, đơn mẫu nhiều chi nhánh, in hàng loạt, đơn vị, KKK, báo giá, gom đơn sỉ vào giỏ Bán hàng. |
| `v1.4.1` | 10/12 | Góp ý 9/12 tối (PR #110): giá gợi ý theo khách / nhóm, phiếu 0 đồng + điền giá, nhập theo thành tiền. Ghi chú release để trống. |
| `v1.4.2` | 11/12 | Thuế Bán hàng cộng thêm (mặc định 0%), áp thuế cả giỏ, mẫu hoá đơn bán lẻ, nhãn bán âm (PR #111, #112). |
| `v1.4.3` | 11/12 | Bỏ hạn mức công nợ; làm lại toàn bộ mẫu in (PR #113). |

Các release này đều chạy job `deploy-production`; bước smoke test báo đỏ ở v1.4.0 → v1.4.3 (xem mục 1).

### Đã gộp vào `main`, chưa phát hành (12/12/2026)
| PR | Nội dung | Migration |
|---|---|---|
| [#114](https://github.com/Nox-studio98/ERP-HuuManh/pull/114) | Mẫu in: một dòng "Thuế GTGT" cho cả đơn + ghi chú "(Tổng cộng đã bao gồm thuế GTGT)" dưới ô tổng (phiếu giao, hoá đơn, báo giá, giấy nhiệt, phiếu giao A4, bảng kê). Cập nhật tài liệu theo v1.4.3. | — |
| [#115](https://github.com/Nox-studio98/ERP-HuuManh/pull/115) | **Thuế GTGT theo loại khách** (góp ý khách 12/12). Hồ sơ khách có ô "Loại khách (thuế)": Công ty/HTX → **KKKNT**, Hộ kinh doanh / Cá nhân → **5%**. Cả đơn một mức, nhân viên không đổi được trên đơn. Áp cho đơn sỉ, báo giá, website B2B (tham số `b2b.vat_by_customer`) và bán lẻ tại quầy (`pos.vat_by_customer`), cả hai mặc định bật. Phiếu in ghi "Thuế GTGT 5%" / "Thuế GTGT KKKNT". Chi tiết: `docs/GOP-Y-KHACH-8-12.md`. | `0098_customer_tax_type.sql` |
| [#118](https://github.com/Nox-studio98/ERP-HuuManh/pull/118) | Rút gọn mẫu in A4 `HOÁ ĐƠN BÁN HÀNG` (`Receipt.tsx`): chuyển Mã phiếu + Ngày xuống dưới tiêu đề, bỏ Thu ngân, ghi chú thuế dưới bảng, khối Thanh toán, Còn nợ & QR. | — |
| [#119](https://github.com/Nox-studio98/ERP-HuuManh/pull/119), [#120](https://github.com/Nox-studio98/ERP-HuuManh/pull/120), [#121](https://github.com/Nox-studio98/ERP-HuuManh/pull/121) | **Gộp bán lẻ & đơn sỉ thành 1 luồng bán hàng 1 bước** (phản hồi 13/12): không bắt buộc mở ca khi không thu tiền mặt, bỏ công tắc Sỉ/Lẻ và các bước soạn/giao, chốt nhiều chi nhánh 1 lượt (`POST /pos/orders/batch`), in hoá đơn A4 hàng loạt (`POST /orders/print`), dòng chờ giá 0đ + `Điền giá` (`POST /orders/:id/set-prices`), `Xuất HĐĐT` theo yêu cầu (`POST /orders/:id/issue-invoice`), gộp màn Hoá đơn `/orders` & ẩn Đơn sỉ / Soạn & giao khỏi sidebar. Chi tiết: `docs/GOP-Y-KHACH-8-12.md`. | `0099_ban_hang_mot_luong.sql` |

Trên nhánh `claude/sharp-einstein-m14azz` (chưa gộp, 12/12/2026): thêm hàng đã có trong giỏ → luôn thêm dòng mới; **mọi mẫu in chỉ còn khổ A4, bỏ giấy nhiệt 80/58mm** (hoá đơn bán lẻ, phiếu trả hàng, phiếu giao tại quầy, báo cáo cuối ngày, bàn giao ca, phiếu thu chi; bỏ tham số `print.receipt_paper` khỏi Cài đặt). Chi tiết: `docs/GOP-Y-KHACH-8-12.md`.

**Trước khi phát hành bản tiếp theo** (gợi ý `v1.5.0`, vì đổi cách tính thuế):
1. Chủ rà lại "Loại khách (thuế)" của khách cũ trên production. Migration 0098 chỉ đoán theo tên (Công ty / TNHH / Cổ phần / HTX → Công ty) và MST (có MST → Hộ kinh doanh, còn lại → Cá nhân). Hiện production chưa có dữ liệu thật nên rủi ro thấp.
2. Chốt với chủ: bán lẻ tại quầy giờ **mặc định cộng 5%** cho khách lẻ, khác quyết định 0% ngày 10/12. Muốn giữ 0% thì tắt "Bán lẻ: thuế GTGT theo loại khách" ở Cài đặt → Bán hàng & giá.
3. Sau deploy: thử một đơn sỉ cho khách công ty (in phiếu thấy "Thuế GTGT KKKNT") và một đơn cho hộ kinh doanh (in thấy "Thuế GTGT 5%").

### Những gì đã có (tóm tắt theo PR gần đây)
- **PR #23** (26–28/11): POS kiểu KiotViet đợt A+B (tab nhiều hoá đơn, bán nợ khách lẻ, thu khác, giao hàng tại quầy), báo cáo cuối ngày/ca, khách lẻ, báo cáo bán hàng + hoa hồng, nhập Excel, xuất dùng nội bộ, chuyển quỹ, SePay ↔ sổ quỹ, audit đợt 8–9.
- **PR #24** (28/11): audit đợt 10 (PO/phần thiếu, kho, nhân sự chống tự duyệt, website COD/NĐ13, chốt ca lệch két tự lập phiếu), test bất biến liên module, **Thiết kế giỏ quà** (định giá theo giá vốn), **Nhập đơn hàng loạt** (tin nhắn Zalo, dán Excel nhiều chi nhánh, Quy chuẩn tên gọi, Mẫu bảng khách, Lô đã nhập). Chi tiết: `docs/audit/README.md` (Đợt 10), `docs/ZALO-ORDER.md`, `docs/API-BULK-IMPORT.md`.
- **PR #25** (29/11): cấu hình production `rauhuyhung.com`, D1/R2 production riêng, `seed/prod-base.sql` (danh mục bắt buộc), job CI `deploy-production`, đổi tên hiển thị sang "Rau Huy Hùng" (migration 0052).
- **PR #26** (29/11): gộp 4 cron thành **1** (`COMBINED_CRON` trong `src/worker/scheduled.ts`) vì gói Workers Free giới hạn 5 cron / account; gỡ bản demo.
- **PR #27** (29/11): script E2E local gọi D1 theo binding `DB`; production `workers_dev: false`; smoke test chấp nhận Cloudflare Access.

Migration mới nhất trên `main`: **`0099_ban_hang_mot_luong.sql`** (13/12/2026: `invoices.paid_at_sale`, tắt `po.allow_short_confirm` mặc định — xem `docs/GOP-Y-KHACH-8-12.md`). Số tiếp theo: **0100**.

---

## 2. Production — vận hành

### 2.1 Hạ tầng Cloudflare (account của chủ dự án, gói **Workers Free**)
| Thứ | Tên | Ghi chú |
|---|---|---|
| Worker ERP | `huu-manh-erp` | Custom domain `app.rauhuyhung.com`; 1 cron `0-59/5 * * * *` |
| Worker website | `huu-manh-shop` | Custom domain `rauhuyhung.com`, `www.rauhuyhung.com` |
| D1 | `huu-manh-erp-prod` (id `1fbd64c3-7b9d-43d4-848a-8d1d8bccd679`, APAC) | ERP và website dùng chung |
| R2 | `huu-manh-erp-files-prod` | PDF, xuất Excel, sao lưu đêm, font PDF |
| Queues | Không dùng | Cần gói Paid; job tích hợp do cron 5 phút xử lý (`sweepJobs`) |
| Rate limit | `RL_AUTH`, `RATE_LIMITER`, `RL_CHECKOUT` | Khai trong `wrangler*.jsonc` |
| Account còn có | Worker `hatchday`, `hatchday-admin`, `hatchday-cron` | **Dự án khác — không đụng tới.** Dùng chung hạn mức cron/AI của account |

Bảo mật zone (chủ dự án đã bật 29/11): Cloudflare Access (Zero Trust), Bot Fight Mode, Security Level. Lúc kiểm tra cuối, `app.rauhuyhung.com` **mở thẳng được không qua Access** → cần xem lại ứng dụng Access (xem `docs/WIP.md`). Access/Bot Fight sẽ chặn webhook SePay → cần quy tắc Bypass khi bật SePay.

### 2.2 Deploy
- Tạo **release tag `vX.Y.Z`** trên GitHub từ `main` (Releases → Draft a new release). Job `deploy-production` chạy sau job `test`, **cần duyệt** (environment `production` có Required reviewers): migrations → `seed/prod-base.sql` → font R2 → build + deploy ERP → secrets ERP → build + deploy website → secret Turnstile → smoke test.
- Phiên Claude Code trên cloud **không tạo được tag** → chủ dự án bấm. Link mẫu: `https://github.com/Nox-studio98/ERP-HuuManh/releases/new?tag=v1.1.0&target=main&title=v1.1.0`.
- Lượt lỗi: mở run trong tab Actions → **Re-run failed jobs** (không cần tag mới nếu commit không đổi).
- Release kế tiếp sẽ đưa PR #27 lên (tắt `*.workers.dev` — sau đó địa chỉ `huu-manh-*.mut-mmowork.workers.dev` không còn).

### 2.3 Secrets (GitHub → Settings → Environments → `production`)
| Tên | Loại | Trạng thái 29/11 |
|---|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | secret (cũng có ở Repository secrets) | ✅ Token cần: Account · Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, Account Settings Read; Zone `rauhuyhung.com` · Workers Routes Edit, DNS Edit. Thiếu Workers Scripts → lỗi "No access to the specified service" |
| `PROD_BOOTSTRAP_TOKEN` | secret | ✅ Đã dùng tạo tài khoản chủ. Nên xoá secret `BOOTSTRAP_TOKEN` trên Worker `huu-manh-erp` (Cloudflare → Settings → Variables and Secrets) |
| `PROD_ATTENDANCE_QR_SECRET` | secret | ✅ |
| `PROD_TURNSTILE_SECRET` + variable `PROD_TURNSTILE_SITE_KEY` | secret + variable | ✅ Đã đặt (log deploy v1.0.1 có bước "Uploaded secret TURNSTILE_SECRET") |
| `PROD_SEPAY_WEBHOOK_SECRET`, `PROD_SEPAY_API_KEY` | secret | ⏸ Làm sau (`docs/SEPAY.md` §7) |
| `PROD_VAPID_PRIVATE_KEY` | secret | ⏸ Chưa; CI hiện chỉ đặt cho ERP, website cũng cần + var `VAPID_PUBLIC_KEY` (xem `docs/WIP.md`) |

### 2.4 Kiểm tra nhanh sau deploy
- `https://app.rauhuyhung.com/api/health` → `{"ok":true,"env":"production"}`.
- `https://rauhuyhung.com/robots.txt` có `Sitemap: https://rauhuyhung.com/sitemap.xml`; `https://rauhuyhung.com/api/products` trả 200.
- Môi trường cloud `ERP-HuuManh` của tài khoản cũ đã được mở 3 host `rauhuyhung.com`, `www.rauhuyhung.com`, `app.rauhuyhung.com` để kiểm tra; tài khoản mới phải mở lại (mục 4).

### 2.5 Dữ liệu
- Production **không** nạp `seed/seed*.sql` (dữ liệu mẫu). Chỉ `seed/prod-base.sql` (CI chạy, `INSERT OR IGNORE`, chạy lại an toàn): cửa hàng "Rau Huy Hùng - Cửa hàng 1", vị trí kho, tài khoản hệ thống, 5 quỹ, khoản mục thu chi, nhóm khách, 4 bảng giá, 4 nhóm hàng, ngày lễ 2026–2027.
- Sao lưu: cron 00:00 VN xuất ra R2; khôi phục: `scripts/restore-from-r2.mjs` (mặc định bucket production) + D1 Time Travel 30 ngày.
- Việc nạp dữ liệu thật (người dùng, hàng, giá, tồn/công nợ/quỹ đầu kỳ): `docs/GO-LIVE.md` Bước 3 và `docs/WIP.md`.

---

## 3. Quyết định đã chốt (gần nhất trước)
- **30/11 bỏ "Giỏ quà & đặt trước"** (chủ: khách không cần): ẩn khỏi ERP (menu `/bundles`, màn Thiết kế giỏ / Đóng giỏ / Đặt trước tại quầy, nút "Cho phép đặt trước" ở sản phẩm online, ô "Chấp nhận đặt trước" khi tạo đơn online) và website (`/gio-qua` chuyển 301 về `/san-pham`, thẻ/link/gợi ý giỏ quà, nhãn và luồng đặt trước; sản phẩm hết hàng chỉ hiện "Tạm hết"). **Giữ nguyên** bảng DB, migration, API ERP (`/gift/*`, `/bundles/*`, `/assembly-orders`, `/pos/preorders*`, `/online-orders` nhận `acceptPreorder`) và xử lý đơn đặt trước đã có (hiện ở danh sách đơn thường, nhãn "Đặt trước", xác nhận chờ hàng, PO phần thiếu) để đảo lại được. API website `/api/checkout` bỏ qua `acceptPreorder`, thiếu hàng luôn 409 `insufficient_stock`. Màn ERP cũ nằm trong lịch sử git (`src/web/screens/d4/Bundles.tsx`, `GiftDesigner.tsx`, `gift-calc.ts`; bộ E2E `gift-designer.mjs`).
- **29/11**: tên miền `rauhuyhung.com` (website) + `app.rauhuyhung.com` (ERP); đổi tên hiển thị "Rau Huy Hùng" (tagline "Trái cây tươi" giữ nguyên chờ chủ quyết); dựng production **trống**, chưa mở bán; gỡ bản demo; gói Workers Free → 1 cron, không Queues; SePay làm sau.
- **28–29/11 nhập đơn hàng loạt**: một màn trong Bán sỉ (nút "Nhập hàng loạt" ở Đơn sỉ, không thêm menu), 4 thẻ; Quy chuẩn tên gọi là một thẻ trong màn này; ảnh khách chuỗi = bảng hàng × chi nhánh, tách mỗi chi nhánh một đơn, hạn mức nợ kiểm trên **tổng lô**; đọc ảnh bằng **Workers AI Gemma 4** (`@cf/google/gemma-4-26b-a4b-it`); chủ yêu cầu đưa vào dùng rồi sửa theo phản hồi khách (sau đó tạm dừng, xem WIP).
- **28/11 giỏ quà**: định giá theo biên/hệ số/giá tay, làm tròn lên; cảnh báo khi biên tụt dưới ngưỡng, **giá bán không tự đổi**.
- **28/11 audit đợt 10**: bậc công chỉ tính giờ thường; tài khoản website chịu giới hạn COD như khách vãng lai; chốt ca lệch két tự lập phiếu thừa/thiếu quỹ; ngưỡng miễn phí giao tính sau giảm giá ở mọi kênh.
- **26/11 POS-KV B**: thu ngân tự ghi nợ khi trong hạn mức; vượt 500.000đ/lần hoặc vượt hạn mức → quản lý duyệt; khách lẻ mới hạn mức 0, kỳ hạn 7 ngày; thu khác chỉ hoàn khi trả toàn bộ đơn; giao hàng tại quầy sang thẳng "Đang giao".
- **Trả hàng nhanh**: giá hiện hành (chỉ giảm), quản lý duyệt.
- **Phép có lương** theo giờ ca đã xếp (8 giờ khi không có ca); lương ca 1 ca/ngày phép.
- Trước nữa: `HANDOFF.md`, `SEPAY.md`, `PO-NCC.md`.

---

## 4. Chuyển sang tài khoản / phiên mới — thiết lập lại

| Thứ | Cách làm lại |
|---|---|
| Quyền GitHub vào `Nox-studio98/ERP-HuuManh` | Kết nối GitHub + cài Claude GitHub App cho repo trên tài khoản mới |
| Môi trường cloud (mạng) | Tạo môi trường riêng cho repo, mở host: `rauhuyhung.com`, `www.rauhuyhung.com`, `app.rauhuyhung.com` (kiểm tra production); khi làm SePay: `developer.sepay.vn`, `my.sepay.vn`, `userapi.sepay.vn`, `userapi-sandbox.sepay.vn`, `cli-api.sepay.vn`, `cli-api-sandbox.sepay.vn`; `vietqr.app` (mã BIN); `www.kiotviet.vn`, `cdn-kvweb.kiotviet.vn` chỉ khi đọc lại hướng dẫn KiotViet. Gói npm mặc định đã được phép |
| Cloudflare MCP (tạo/xoá D1, R2, xem Worker) | Kết nối connector Cloudflare cho tài khoản mới (tài khoản cũ dùng "Cloudflare Developer Platform"). Không có thì làm trên dashboard |
| Token Workers AI cho PoC đọc ảnh | API token quyền **Workers AI** đúng account, lưu làm *network secret* cho host `api.cloudflare.com` qua form bảo mật của phiên — không dán vào chat/code |
| Token deploy | Đã ở GitHub Secrets — không làm lại |
| `.dev.vars` (dev local, không commit) | `BOOTSTRAP_TOKEN=local-dev-bootstrap` và `ATTENDANCE_QR_SECRET=<chuỗi dev bất kỳ>` (bộ `settings`, `hr` cần đúng như vậy) |
| Artifact trên claude.ai (trang ảnh màn hình, bộ slide) | Riêng tư theo tài khoản cũ. Nguồn bộ slide đã lưu ở `docs/wip/slides-huong-dan/`; concept HTML ở `docs/concept-*.html` |
| Tag/release | Người bấm trên GitHub (phiên cloud không tạo tag được) |

Cài đặt lần đầu:
```bash
npm ci --legacy-peer-deps
```
```bash
npx tsc --noEmit && npx vitest run
```
E2E (mỗi bộ một DB mới; `smoke` trước `b2b` trên cùng DB):
```bash
npm run build && bash scripts/e2e-db.sh .wrangler/e2e-a 8901
```
```bash
BASE=http://localhost:8901 ERP=http://localhost:8901 PERSIST=.wrangler/e2e-a SHOTS=0 node e2e/smoke.mjs
```
Bộ website (`shop`, `shop-b2b`, `d4`, `ncc`) cần ERP + website cùng DB: build thêm `npm run build:shop`, chép `.dev.vars` vào `dist-shop/huu_manh_shop/` và **thêm dòng `APP_ENV=dev`** (không có thì checkout trả 503 Turnstile), chạy `wrangler dev -c dist-shop/huu_manh_shop/wrangler.json` cùng `--persist-to`. Biến: `ERP`, `SHOP`, `BASE`, `PERSIST`.

**Thứ tự trên cùng một DB:** `smoke` → `b2b` → `cms` → `shop` → `ncc` → `shop-b2b`; `d4` chạy trên DB riêng hoặc **sau** `shop`. `d4` tạo khuyến mãi giảm 10% Táo Envy còn hiệu lực, nên `shop` chạy sau `d4` trên cùng DB sẽ báo "số tiền chuyển khoản = tổng đơn" lệch 10% (158.600 thay vì 174.000) — không phải lỗi code. Trước khi dựng server, kiểm cổng trống (`fuser <cổng>/tcp`); server của phiên khác/lần trước chiếm cổng sẽ làm bộ chạy nhầm DB cũ.

---

## 5. Cách làm việc đã dùng (nên giữ)
- **Opus điều phối, Sonnet thực thi**; mỗi agent một `git worktree` tạo từ đúng commit (`git worktree add ../wt-X -b claude/X HEAD`), symlink `node_modules`, chép `.dev.vars`. Không dùng `git stash`. Cho mỗi agent cổng E2E và thư mục `.wrangler/` riêng; dừng server **theo cổng**, không `pkill -f "wrangler dev"` chung.
- Hợp đồng trước, code sau (`docs/API-*.md` + migration) cho tính năng lớn; concept HTML + ảnh 1440/390 cho chủ duyệt trước khi làm giao diện.
- Giao diện: chụp 1440 và 390 bằng viewport (fullPage làm thanh dính đáy hiện giữa trang) và **tự xem từng ảnh**.
- Mở PR nháp sau khi push, theo dõi CI, **chỉ gộp khi chủ dự án nói**.
- Agent có thể dừng vì giới hạn 5 giờ của tài khoản → nhắn agent đó chạy tiếp, không tạo agent mới.

## 6. Bẫy đã gặp (bổ sung cho `CLAUDE.md`)
- Gói **Workers Free giới hạn 5 cron / account** (tính cả dự án khác) → Worker ERP chỉ khai 1 cron `COMBINED_CRON`; thêm việc định kỳ thì chia việc trong `runScheduled`, đừng thêm cron.
- Custom domain trong `routes` được **thừa kế** sang env khác → env `staging` khai `"routes": []`.
- Script/E2E gọi D1 local theo binding **`DB`** (`wrangler d1 execute DB --local …`), không theo tên DB (tên production là `huu-manh-erp-prod`).
- Test so khớp origin cố định (`http://localhost`) vỡ khi cấu hình gốc có `SHOP_BASE_URL` → so bằng regex.
- Cloudflare Access / Bot Fight / Under Attack chặn máy CI (403) — smoke test đã chấp nhận 302/403 cho ERP; webhook từ bên ngoài (SePay) cần quy tắc Bypass.
- Token thiếu `Workers Scripts: Edit` → "No access to the specified service" dù D1/R2 vẫn chạy.
- Đẩy commit khi CI commit trước đang chạy → gitleaks lần cũ báo "Invalid revision range" (không phải lộ secret).
- Workers AI: model có suy luận cần `reasoning_effort: "none"`; ảnh bị co về ~440 token → phải cắt dải; hạn mức miễn phí tính chung account.
- `.dev.vars` local cần `BOOTSTRAP_TOKEN=local-dev-bootstrap` và `ATTENDANCE_QR_SECRET`; `wrangler dev -c dist/...` đọc `.dev.vars` trong thư mục `dist/...`.
- Thêm nhóm tham số mới trong `settings-registry.ts` → sửa số nhóm trong `e2e/settings.mjs`.
