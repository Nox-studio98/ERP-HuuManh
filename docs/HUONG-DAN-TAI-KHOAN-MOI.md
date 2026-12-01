# Hướng dẫn chạy dự án trên tài khoản Claude mới (làm tiếp PR #40–#45)

Tài liệu cho **chủ** (các bước bấm) và cho **phiên Claude Code mới** (các lệnh). Bối cảnh đợt việc: `docs/BAN-GIAO-ASTRYX.md`.

## A. Chủ làm (một lần, khoảng 10 phút)

1. **Đăng nhập tài khoản Claude mới** → vào claude.ai/code.
2. **Kết nối GitHub**: Settings → Connectors (hoặc lúc tạo phiên) → GitHub → cấp quyền cho repo `Nox-studio98/ERP-HuuManh` và cài *Claude GitHub App* cho repo đó.
3. **Tạo môi trường cloud** cho repo (khi tạo phiên chọn "New environment"):
   - Mạng: để mặc định (cho phép gói npm). Chỉ cần thêm host khi làm việc cần mạng ngoài: `rauhuyhung.com`, `www.rauhuyhung.com`, `app.rauhuyhung.com` (kiểm tra production); `www.kiotviet.vn`, `cdn-kvweb.kiotviet.vn` (đọc lại hướng dẫn KiotViet).
   - Không đưa token hay mật khẩu vào biến môi trường.
4. **Tạo phiên mới** với repo `Nox-studio98/ERP-HuuManh`, dán câu lệnh mở đầu ở mục B.
5. Muốn chạy song song: một phiên điều phối tự chia 2 agent con (khuyên dùng), hoặc mở tối đa hai phiên mỗi phiên một PR. Chủ đã chốt **tối đa 2 agent con cùng lúc**.
6. **Không gộp** PR từ tài khoản mới. Khi phiên báo xong, chủ xem PR trên GitHub rồi tự gộp (hoặc nói "gộp #…" với phiên).

## B. Câu lệnh mở đầu dán cho phiên mới

Một phiên điều phối tất cả (khuyên dùng):
> Đọc `CLAUDE.md`, `docs/BAN-GIAO-ASTRYX.md` và `docs/HUONG-DAN-TAI-KHOAN-MOI.md` trên `main`. Làm tiếp các PR nháp #40–#45 theo mục 3 của tài liệu bàn giao, tối đa 2 agent con cùng lúc, mỗi agent một worktree riêng; thứ tự: #41 + #42 trước, rồi #44 + #45, rồi #40 + #43. Tuân thủ quy tắc của chủ trong tài liệu. Chỉ gộp khi tôi nói.

Hoặc mỗi phiên một PR:
> Đọc `CLAUDE.md`, `docs/BAN-GIAO-ASTRYX.md` và `docs/HUONG-DAN-TAI-KHOAN-MOI.md` trên `main`. Làm tiếp PR #<số> trên nhánh <nhánh> theo mục 3.<x> của tài liệu bàn giao. Tuân thủ quy tắc của chủ trong tài liệu. Chỉ gộp khi tôi nói.

| PR | Nhánh | Mục | Cổng E2E |
|---|---|---|---|
| #40 Bán lẻ | claude/kv-ban-le | 3.1 | 9621–9639 |
| #41 Hàng hoá & kho | claude/kv-hang-hoa | 3.2 | 9661–9679 |
| #42 Khách hàng | claude/kv-khach-hang | 3.3 | 9701–9719 |
| #43 Website | claude/web-astryx | 3.4 | 9721–9739 |
| #44 Giao dịch & NCC | claude/kv-giao-dich | 3.5 | 9681–9699 |
| #45 Bán sỉ | claude/kv-don-si | 3.6 | 9641–9659 |

## C. Phiên Claude mới làm (lệnh)

### C1. Lấy code và cài
```bash
git fetch origin claude/kv-ban-le claude/kv-don-si claude/ban-giao-astryx main
```
```bash
git worktree add ../wt-ban-le origin/claude/kv-ban-le -b claude/kv-ban-le
```
```bash
cd ../wt-ban-le && npm ci --legacy-peer-deps && npx tsc --noEmit
```
(tương tự cho từng nhánh ở bảng mục B, mỗi nhánh một thư mục `../wt-<nhóm>`). Không symlink `node_modules` giữa các worktree. Commit cuối mỗi nhánh là **WIP chưa kiểm tra** — sửa lỗi `tsc` trước.

`.dev.vars` ở gốc mỗi worktree (không commit):
```
BOOTSTRAP_TOKEN=local-dev-bootstrap
ATTENDANCE_QR_SECRET=dev-qr-secret
```

### C2. Kiểm tra
```bash
npx tsc --noEmit
```
```bash
npx vitest run
```
(khoảng 7–10 phút, ~1400 test). Chạy nền với thời gian chờ đủ dài, không cắt giữa chừng.

E2E: mỗi bộ một DB mới, `AI_MOCK=1` (binding Workers AI là remote, chạy local phải giả lập):
```bash
npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/bl-1 9621
```
```bash
BASE=http://localhost:9621 ERP=http://localhost:9621 PERSIST=.wrangler/bl-1 SHOTS=0 node e2e/smoke.mjs
```
- `smoke` trước `b2b`/`po` trên cùng DB; `d4` DB riêng hoặc sau `shop`.
- Bộ website cần ERP + website cùng DB: xem `docs/BAN-GIAO.md` mục 4 (`APP_ENV=dev` trong `dist-shop/huu_manh_shop/.dev.vars`; bộ `ncc` cần `SHOP_BASE_URL` trỏ cổng website local).
- Cổng theo bảng ở mục B. Kiểm cổng trống trước (`fuser <cổng>/tcp`), dừng server bằng PID của tiến trình `wrangler … --port <cổng>` (không `pkill` chung), xoá thư mục `.wrangler/<…>` khi xong.
- Bộ E2E theo PR ở mục 3 của `docs/BAN-GIAO-ASTRYX.md`. Ví dụ #40: smoke, b2b, pos-kv (chạy 5 lần liên tiếp phải đạt), pos-kv-b, pos-kv-b-delivery, pos-return-fix, online, settings.
- Ví dụ #45: smoke → b2b, bulk-batch, bulk-chat, bulk-image, shop-b2b, ncc (phần ERP).

### C3. Giao diện Astryx
- Đọc khối ASTRYX cuối `CLAUDE.md`. Trước khi dùng component: `npx astryx component <Tên>`.
- Port từ concept: `docs/wip/kv-astryx/concept-erp/src/pages/<nhóm>/*` (ERP) và `docs/wip/kv-astryx/concept-website/src/**` (website). Thay dữ liệu mẫu bằng API thật; giữ nguyên nghiệp vụ.
- Chụp ảnh viewport 1440×900 và 390×844 (deviceScaleFactor 2 cho bản gửi chủ) mọi màn, **tự xem** từng ảnh, so với concept (dựng lại concept: `docs/BAN-GIAO-ASTRYX.md` mục 6.5).

### C4. Commit, PR
- Commit tiếng Việt, nhỏ theo màn/luồng. Đẩy lên đúng nhánh của PR.
- Cập nhật mô tả PR (Tóm tắt / Kiểm tra / Còn lại) bằng `gh api -X PATCH repos/Nox-studio98/ERP-HuuManh/pulls/<n> -F body=@<file>`.
- Không bí mật trong code/tài liệu (CI chạy gitleaks). Để PR nháp; chủ gộp.

### C5. Khi `main` có thêm PR khác (sau mỗi lần chủ gộp)
```bash
git fetch origin main && git merge origin/main
```
Giải xung đột (thường `src/web/App.tsx`, `src/worker/services/settings-registry.ts`, `e2e/*.mjs`), rồi chạy lại toàn bộ C2. Chú ý từ #41: đổi giá dưới vốn/biên < 8% bị chặn (`prices.min_margin_bp`), hàng loại Dịch vụ không có lô — kiểm luồng POS (#40) và đơn sỉ `priceLines`/`confirmOrderFlow` (#45). Bộ E2E theo từng PR: xem mục 3 của `docs/BAN-GIAO-ASTRYX.md`.

## D. Lỗi hay gặp

| Hiện tượng | Cách xử lý |
|---|---|
| bootstrap trả 404 khi E2E | `.dev.vars` phải nằm trong `dist/huu_manh_erp/` (script `e2e-db.sh` tự chép) |
| `wrangler dev` chạy bản cũ | phải `npm run build` lại trước khi khởi động |
| checkout website 503 | thiếu `APP_ENV=dev` trong `.dev.vars` của bản build website |
| `shop` lệch 10% số tiền chuyển khoản | đã chạy `d4` trước trên cùng DB — chạy `d4` DB riêng |
| `po` treo ở "Kèm giá nhập" | chưa chạy `smoke` trước trên cùng DB |
| Agent con dừng giữa chừng | giới hạn 5 giờ; gọi lại sau giờ reset. Không giao 2 agent cùng một worktree |
| Server chạy thử còn chiếm cổng | dừng theo PID của tiến trình `wrangler … --port <cổng>` (tiến trình cha tự bật lại workerd nếu chỉ `fuser -k`) |
