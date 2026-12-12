# CLAUDE.md — ERP Hữu Mạnh (tên hiển thị: Rau Huy Hùng)

Hệ thống ERP cho cửa hàng trái cây Hữu Mạnh gồm 9 module M1–M9. Có hai Worker:
- **ERP** (`huu-manh-erp`): API Hono trong `src/worker` và PWA React trong `src/web`.
- **Website bán hàng** (`huu-manh-shop`): API trong `src/shop/worker`, giao diện trong `src/shop/web`.

Nền tảng: Cloudflare Workers, D1 (SQLite), R2, Queues, Cron. Giao diện và tài liệu viết bằng **tiếng Việt**. Trả lời người dùng bằng tiếng Việt.

## Đọc trước khi làm

0000. **`docs/GOP-Y-KHACH-8-12.md`: 11 góp ý khách 8/12/2026 (bán âm, tìm không dấu, đơn mẫu nhiều chi nhánh, in hàng loạt, ghi nợ POS, đơn vị, thuế KKK, báo giá) + 9/12: định dạng số 1,300,000 và gom đơn sỉ vào giỏ Bán hàng (một giỏ, nhiều chi nhánh trong 1 tab); 9/12 tối (PR #110): giá gợi ý theo khách + % lãi theo nhóm khách (ưu tiên hơn Giá chung), phiếu 0 đồng + nút Điền giá kể cả đơn đã giao (hoá đơn điều chỉnh tăng), nhập hàng theo thành tiền, cột thuế ở giỏ Thu tiền ngay; **10/12: thuế ở Bán hàng mặc định 0% và CỘNG THÊM vào tổng (bỏ "giá đã gồm thuế"), áp thuế cả giỏ ở đầu cột, mẫu in hoá đơn bán lẻ mới, nhãn "bán âm được"** (PR #111, đã gộp; E2E 32 bộ đạt 10/12); **11/12: bỏ hạn mức công nợ** và mọi luồng duyệt/chặn công nợ — vẫn ghi nợ, giữ kỳ hạn, nợ quá hạn chỉ nhắc (migration 0096); **11/12 tối: làm lại toàn bộ mẫu in** — A4 đen trắng kẻ ô, giấy nhiệt 80/58mm, logo + MST + số tài khoản + chân phiếu (Cài đặt → In ấn, migration 0097, `pdf-kit.ts` + `print-kit.tsx`); đã gộp vào `main` (#113) và phát hành ở `v1.4.3` — đọc mục "Trước khi phát hành production"; **12/12: thuế GTGT theo loại khách** (Công ty → KKKNT, Hộ kinh doanh / Cá nhân → 5%, khoá cả đơn; migration 0098, tham số `b2b.vat_by_customer` / `pos.vat_by_customer`), phiếu in ghi "Thuế GTGT 5%" / "Thuế GTGT KKKNT" (PR #114, #115 đã gộp, chưa phát hành).**
000. **`docs/WIP-BAN-HANG-DON-SI.md`: việc đang dở mới nhất (tạm dừng 2/12/2026) — PR #71 Bán hàng và #70 Đơn sỉ theo bố cục KiotViet (bản thiết kế đã duyệt ở `docs/wip/thiet-ke-kiotviet/`), nhánh `claude/sua-o-gia`. Đọc trước mục 00.**
00. **`docs/BAN-GIAO-ASTRYX.md`: bàn giao đợt Astryx + đối chiếu KiotViet (1/12/2026) — 6 PR nháp #40–#45 đang làm dở (nền móng #39 đã gộp), việc còn lại từng nhóm, thứ tự gộp. Hướng dẫn thiết lập: `docs/HUONG-DAN-TAI-KHOAN-MOI.md`. Đặc tả và concept ở `docs/wip/kv-astryx/`.**
0. **`docs/BAN-GIAO.md`: bàn giao mới nhất (12/12/2026) — production `rauhuyhung.com` đang chạy `v1.4.3`; `main` có thêm #114, #115 (thuế theo loại khách) chưa phát hành, cách deploy, thiết lập lại khi đổi tài khoản. Sau đó `docs/WIP.md`: việc đang dở (AI đọc ảnh — code xong ở nhánh `claude/bulk-ocr`, chờ gộp + đo ảnh thật; slide hướng dẫn, SePay, nạp dữ liệu thật).**
1. `docs/HANDOFF.md`: trạng thái dự án, việc còn lại, cách deploy.
2. `docs/WIP-UX-PC.md`: giao diện PC (đã xong bước 1, 2B, 2C): cách chụp/rà ảnh, quyết định đã chốt, việc nhỏ còn để lại.
3. `docs/UI-KIT.md`: bộ thành phần giao diện dùng chung (danh sách, bộ lọc, khung chi tiết).
4. `docs/GO-LIVE.md`: kế hoạch go-live.
5. `docs/audit/README.md`: lỗi nghiệp vụ còn tồn sau audit.
6. Hợp đồng API trong `docs/API*.md`. Tài liệu bảo mật trong `docs/SECOPS.md`.

## Plugin và skill

### Đã dùng trong phiên phát triển gốc (đối chiếu cấu hình thực tế ngày 24/11/2026)

**Plugin cài thêm: chỉ có một.**

| Plugin | Nguồn | Skill có trong plugin |
|---|---|---|
| **Cloudflare** (bắt buộc) | claude.ai → Settings → Plugins → Anthropic Directory; mã nguồn `github.com/cloudflare/skills` | `wrangler`, `workers-best-practices`, `workers-development`, `workers-profiling`, `cloudflare`, `cloudflare-app-bootstrap`, `cf-cli`, `frameworks-on-cloudflare`, `durable-objects`, `agents-sdk`, `cloudflare-email-service`, `turnstile-spin`, `web-perf`, `cloudflare-one`, `cloudflare-one-migrations`, `sandbox-*`, `basin`, `k2`, `flagship`, `artifacts`, `gateway-workers`, `nextjs-on-cloudflare`; kèm Cloudflare MCP server |

Trong dự án, các skill dùng thực tế: `wrangler`, `workers-best-practices`, `workers-development`. Sẽ cần khi go-live: `cloudflare-email-service` (email thật), `turnstile-spin` (Turnstile thật), `web-perf`.

**Skill nằm trong repo** (`.claude/skills/`, không cần cài): `sepay` — tích hợp SePay (webhook xác nhận chuyển khoản, VietQR, đối soát). Đọc `references/integration-design.md` + `webhook.md` trước khi sửa phần thanh toán chuyển khoản; tài liệu dự án: `docs/SEPAY.md`.

**Skill mặc định của tài khoản claude.ai** (tự đồng bộ, không cần cài):
- File: `docx`, `xlsx`, `pptx`, `pdf`, `docs`.
- Khác: `deep-research`, `skill-creator`, `google-workspace`, `chrome-browser`, `built-in-browser`, `computer-use`, `morning`, `import-memory`.
- Trong dự án đã dùng `docx` để đọc tài liệu nghiệp vụ gốc (`.docx`).

**Skill có sẵn trong Claude Code** (không cần cài):
- `/code-review` và `/security-review`: rà trước khi mở PR.
- `simplify`, `run`, `init`, `loop`, `claude-api`, `dataviz`.
- `artifact-design`, `artifact-diagramming`, `artifact-capabilities`.
- `update-config`, `fewer-permission-prompts`, `session-start-hook`.

### Nên cài thêm (chưa cài ở phiên gốc)

Cài trong claude.ai → Settings → Plugins → Anthropic Directory. Với Claude Code CLI thì dùng `/plugin`.

| Plugin | Dùng khi | Skill chính |
|---|---|---|
| **UI Design Review** (UXKIN) | Rà, đánh bóng giao diện (xem `docs/WIP-UX-PC.md`) | `ui-review`, `ui-polish`, `ui-compare` |
| **Design** (Anthropic), tuỳ chọn | Rà khả năng tiếp cận, câu chữ trên giao diện | `accessibility-review`, `ux-copy`, `design-critique` |
| **design-skills** (Carlos Cuellar), tuỳ chọn | Tham khảo phương pháp UX: critique, design system, interaction | `design-critique`, `design-systems`, `interaction-design` |

Lưu ý: các skill "astryx", "stitch", "stageshow" được nhắc ở đầu dự án **không có** trong danh mục plugin. Phần UX/UI đã làm bằng design system riêng của dự án (`src/web/components`, `docs/UI-KIT.md`).

Cloudflare MCP chỉ cần nếu muốn thao tác tài nguyên Cloudflare trực tiếp. Deploy chạy qua GitHub Actions bằng token trong GitHub Secrets.

## Lệnh thường dùng

```bash
npm ci --legacy-peer-deps          # cài (vitest 4.1.12 cần --legacy-peer-deps)
npx tsc --noEmit                   # kiểm tra kiểu
npx vitest run                     # ~640 test, chạy trên workerd + D1 thật
npm run build && npm run build:shop
```

E2E (Playwright, 10 bộ, mỗi bộ cần một DB mới): xem lệnh đầy đủ ở `docs/WIP-UX-PC.md` mục "Cách làm tiếp".

## Quy ước bắt buộc

- **Tiền:** số nguyên VND. **Số lượng:** số nguyên "milli" của đơn vị chính (1 kg = 1000). **Thời gian:** lưu UTC, còn ngày/kỳ tính theo giờ VN (UTC+7), dùng helper trong `src/worker/lib/time.ts`.
- **Ghi dữ liệu:** mọi thao tác ghi nhiều dòng phải nằm trong **một** `db.batch([...])` kèm `auditStmt`.
  - Thao tác kiểu "kiểm tra rồi làm" có ảnh hưởng tới tiền hoặc kho: đặt `assertStmt(...)` ở đầu batch.
  - Thao tác chỉ được làm một lần: dùng `onceStmt(...)` (xem `src/worker/services/guard.ts`).
  - Lý do: một `UPDATE` khớp 0 dòng **không** làm batch thất bại.
- **Bảng bất biến:** `audit_log`, `stock_moves`, `attendance_punches`, `loyalty_ledger`, `purchase_cost_adjustments`. Hoá đơn đã phát hành, kỳ đã khoá và lương đã duyệt cũng không được sửa. Muốn sửa thì tạo chứng từ đảo hoặc điều chỉnh.
- **Phân quyền:** mặc định từ chối. Mọi route mới phải có `requirePerm(...)` và validate bằng zod. Không bao giờ lộ giá vốn hoặc lương cho vai trò không có quyền.
- **Khoá sổ:** dùng `assertPeriodOpen` trong `src/worker/services/period.ts` cho mọi chứng từ có ngày.
- **Migration:**
  - Thêm file mới `migrations/NNNN_*.sql`, đánh số tiếp theo; không sửa file cũ.
  - Khi `INSERT` danh mục có id cố định, dùng id ≥ 900 để không trùng seed.
- **Tham số mới:** khi thêm khoá vào bảng `settings` thì phải khai báo trong `src/worker/services/settings-registry.ts`, nếu không test `settings-ui` sẽ báo thiếu.
- **Giao diện:**
  - Dùng bộ thành phần trong `src/web/components` (xem `docs/UI-KIT.md`).
  - Thiết kế phải đẹp ở cả 390px và 1440–1920px.
  - Chụp ảnh và **tự xem lại** trước khi coi là xong.
- **Bí mật:** không đưa token hay mật khẩu vào code, tài liệu hoặc commit. CI chạy gitleaks. Trong lệnh mẫu, dùng biến môi trường như `$BOOTSTRAP_TOKEN`.

## Bẫy đã gặp

- `@cloudflare/vite-plugin` chọn môi trường **lúc build** (`CLOUDFLARE_ENV=staging npm run build`). Tham số `wrangler deploy --env` bị bỏ qua.
- `wrangler dev` phục vụ bản **đã build**. Sửa code xong phải chạy `npm run build` trước khi khởi động lại.
- E2E: mỗi bộ chạy trên DB mới. Bộ b2b cần font BeVietnamPro trên R2 local (để in PDF). Bộ hr cần toạ độ cửa hàng.
- `wrangler dev -c dist/huu_manh_erp/wrangler.json` đọc `.dev.vars` trong `dist/huu_manh_erp/` (không phải gốc repo); thiếu thì bootstrap trả 404. Dùng `scripts/e2e-db.sh` để dựng DB + server cho E2E.
- Thêm nhóm tham số trong `settings-registry.ts` → sửa số nhóm trong `e2e/settings.mjs`.
- Không dùng `git stash` khi có agent khác làm việc song song. Dùng `git worktree` cho mỗi nhánh.

## Git, PR, deploy

- Làm trên nhánh riêng, mở PR vào `main` và chờ CI xanh (typecheck, vitest, `npm audit`, gitleaks) rồi mới gộp.
- **Production** (`app.rauhuyhung.com` = ERP, `rauhuyhung.com` = website; tên hiển thị "Rau Huy Hùng"): deploy bằng cách **tạo release tag `vX.Y.Z` trên GitHub** (Releases → Draft a new release), job `deploy-production` cần duyệt. Phiên Claude Code trên cloud không tạo tag được, nên bước này do người làm. Bản demo `*.noxelis.co` đã gỡ (29/11/2026).
- Gói Workers Free: tối đa 5 cron / account — Worker ERP chỉ dùng **một** cron (`COMBINED_CRON` trong `src/worker/scheduled.ts`).
- Dữ liệu production: D1 `huu-manh-erp-prod` + R2 `huu-manh-erp-files-prod` (xem `docs/GO-LIVE.md`); **không** nạp `seed/seed*.sql`, chỉ `seed/prod-base.sql` (CI tự chạy).
- Có thể chia việc cho agent con: Opus điều phối, Sonnet thực thi theo hướng dẫn, Haiku làm việc ít suy luận (seed, README).

<!-- ASTRYX:START -->
Astryx v0.7.17 · 174 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then the xstyle prop / StyleX tokens. No raw hex/px.
- THEMES: palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app (`editor set <name> spacing tight`), never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page: `editor how "<ask>"` names the `set … --on <part>` line. No app yet: `astryx experimental theme preview app <dir>` makes a starter app that shows the theme. To make or change a theme (colors, fonts, corners, spacing, a look from a picture), prefer the experimental theme editor over hand-written theme files: `astryx experimental theme editor new <name> --like neutral`, then `editor set <name> <thing> <value>` or `editor how "<what you want>"`; wire it with `astryx theme add <name>`; after each change look at it with `astryx experimental theme editor show <name> --png` (takes pictures of real components) and open the PNGs it writes; a theme change is not done until you have looked at the pictures. In code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any className=, style={{…}}, raw <div>/<span>, imported .css/@apply, or hardcoded #hex/px with the component or the xstyle prop + a token.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->
