# Việc đang dở — ERP Rau Huy Hùng (29/11/2026)

Đọc sau `docs/BAN-GIAO.md`. Mỗi mục ghi: trạng thái, nằm ở đâu, việc còn lại, ai làm.

Ký hiệu: 👤 chủ cửa hàng / chủ dự án · 🤖 kỹ thuật (Claude Code) · ⏸ tạm dừng theo yêu cầu chủ dự án.

---

## 1. Ngay sau khi đổi tài khoản (🤖 + 👤)
1. 👤 Xoá secret `BOOTSTRAP_TOKEN` trên Worker `huu-manh-erp` (Cloudflare → Workers & Pages → huu-manh-erp → Settings → Variables and Secrets). Tài khoản chủ đã tạo xong ngày 29/11.
2. 👤 Kiểm tra **Cloudflare Access**: lúc kiểm tra cuối, `app.rauhuyhung.com` mở thẳng được (không bị Access hỏi đăng nhập). Zero Trust → Access → Applications: ứng dụng phải có domain đúng `app.rauhuyhung.com` (không phải `rauhuyhung.com` hay `*.rauhuyhung.com` — từng làm website không vào được) và đang bật.
3. 👤 Tạo release **`v1.1.0`** từ `main` để đưa PR #27 lên production (tắt `*.workers.dev` để không ai vòng qua Access; smoke test mới). Duyệt job `deploy-production` trong tab Actions.
4. 🤖 Mở 3 host `rauhuyhung.com`, `www.rauhuyhung.com`, `app.rauhuyhung.com` trong môi trường cloud mới để tự kiểm tra (BAN-GIAO mục 4).

## 2. Nạp dữ liệu thật — chưa làm (👤, 🤖 hỗ trợ)
Theo `docs/GO-LIVE.md` Bước 3. Làm trên `https://app.rauhuyhung.com`:
1. Nhân sự › **Cửa hàng**: tên, địa chỉ, toạ độ + bán kính chấm công.
2. Quản trị › **Cài đặt**: lọc "chỉ mục cần xác nhận" và chốt (ngưỡng duyệt, VAT, lương/tăng ca/BHXH, chấm công, tích điểm, phí giao khi huỷ…).
3. Quản trị › **Người dùng**: tài khoản + vai trò (mật khẩu tạm, bắt đổi lần đầu).
4. Hàng hoá, khách sỉ, nhà cung cấp (Kho & hàng › **Nhập Excel**, tối đa 1000 dòng/lần), bảng giá.
5. **Một ngày chốt**: tồn đầu kỳ (phiếu nhập kho theo lô, hạn dùng, giá vốn), công nợ đầu kỳ (Công nợ › Số dư đầu kỳ → **Khoá**), số dư quỹ (Thu chi › phiếu thu khoản mục "Số dư quỹ đầu kỳ").
6. Kế toán đối chiếu rồi mới bán thật. Chủ dự án có thể gửi file Excel đang dùng → 🤖 chuyển sang mẫu nhập.

## 2b. Đơn bán sỉ mới: thuế theo dòng, chọn nhiều hàng, gợi ý giá, mã khách/chi nhánh — code xong, chờ chủ duyệt PR (30/11)
- **Trạng thái:** nhánh `claude/don-si-thue-ma` (PR nháp), theo concept chủ đã duyệt. Migration `0054_b2b_vat_branch.sql`; hợp đồng API cập nhật ở `docs/API-dot2.md` (khách, đơn sỉ), `docs/API.md` (`/prices/quote`), `docs/API-dot3.md` (sản phẩm), `docs/API-dot4.md` (báo cáo thuế).
- **Quyết định đã chọn (cần chủ xác nhận):** (1) thuế suất dòng lưu `vat_rate_bp` ∈ {0, 500, 800, 1000}, **-1 = Không chịu thuế** (API nhận `null` hoặc -1); (2) `orders.total` giờ là **tổng thanh toán đã gồm thuế** với đơn mới (`orders.vat_by_line = 1`), nên **hạn mức nợ tính trên tổng có thuế** (đổi so với quyết định A-25 cũ "không VAT"; đơn cũ không đổi vì thuế = 0); (3) làm tròn thuế **từng dòng** rồi cộng; (4) hoá đơn sinh từ đơn có `vat_by_line = 1` lấy thuế theo dòng (gom theo mức ở PDF), đơn/hoá đơn cũ giữ cách cũ (một thuế suất cấp hoá đơn theo `invoice.vat_rate_bp`); (5) thuế suất mặc định 5% (`product.default_vat_bp`) áp cả cho đơn lặp, nhập hàng loạt, chuyển từ báo giá (báo giá hiện chưa hiển thị thuế); (6) gợi ý giá = giá nhập mới nhất × (1 + `b2b.suggest_margin_bp`, mặc định 15%) làm tròn LÊN nghìn, chỉ kênh sỉ, không lưu vào bảng giá; nhân viên không có `prices.view_cost` chỉ thấy giá gợi ý.
- **Còn lại / chưa làm:** không có trạng thái "Nháp" cho đơn sỉ (nút "Lưu nháp" trong concept bỏ, chỉ có Lưu); chưa có "Lưu và in"; màn Báo giá / Đơn lặp vẫn dùng `LinesEditor` cũ (chưa chọn nhiều, chưa thuế); form sửa khách chưa sửa mã khách/mã chi nhánh có sẵn (chỉ thêm khi tạo và khi thêm địa chỉ; API sửa địa chỉ nhận `code`); HĐĐT MISA gửi thuế theo dòng nhưng tên trường vẫn "[Cần xác nhận với tài liệu MISA]".

## 2c. Website bán hàng mới theo concept 1 "Siêu thị gọn" — code xong, chờ chủ xem PR nháp (30/11)
- **Trạng thái:** nhánh `claude/website-moi` (PR nháp, chưa gộp). Chỉ đổi `src/shop/web` (+ font trong `public/fonts`, sửa bước chọn nhóm hàng ở `e2e/shop.mjs` cho điện thoại). API/luồng nghiệp vụ (`src/shop/worker`) giữ nguyên.
- **Đã làm:** font Be Vietnam Pro tự lưu (4 file woff2 đã cắt Latin + Việt, không CDN); thanh tiện ích + header (tìm kiếm, "Giao đến" chọn quận lưu ở trình duyệt, giỏ có tạm tính) + chân trang lấy từ `/api/site`; trang chủ dựng từ `/api/home` `blocks` theo thứ tự CMS (banner, danh mục, giá tốt, nổi bật, mua lại nhanh cho khách đã đăng nhập qua `/me/orders`, cam kết, bài viết); danh mục có bộ lọc bên (nhóm, xuất xứ, khoảng giá — lọc **trên các sản phẩm đã tải**, API chưa có lọc xuất xứ/giá); chi tiết có chọn nhanh khối lượng; giỏ có thanh "còn X để miễn phí giao"; thanh toán, VietQR (bước + "đang chờ tiền về"), theo dõi (mốc ngang ở máy tính), đăng nhập/đăng ký (NĐ13), tài khoản (menu bên), `/gio-qua`, `/si`, `/ncc` đổi theo bảng màu mới. Điện thoại: thanh điều hướng đáy 4 mục, thanh giỏ nổi, tiêu đề có nút quay lại ở giỏ/thanh toán/chi tiết, thanh mua dính. Bundle tách riêng cho `/si`, tài khoản, `/ncc`.
- **Quyết định tự chọn (cần chủ xác nhận):** bỏ giao diện tối; tiền hiển thị "342.000đ" (không cách); `/gio-qua` là danh sách sản phẩm của nhóm có chữ "quà" (chưa có API in thiệp/lời nhắn nên chưa làm ô "Lời nhắn in thiệp" — cần mở rộng API checkout nếu muốn); không hiện nhãn giảm giá % và giá gạch (dữ liệu chưa có giá gốc); không có khối shipper ở trang theo dõi (chưa có dữ liệu).
- **Còn lại:** phân trang số (hiện nút "Xem thêm"); Lighthouse chưa đo; xem ảnh chụp trong thư mục chụp ảnh phiên và đối chiếu lại với chủ.

## 3. AI đọc ảnh bảng (nguồn "Ảnh bảng" của Nhập đơn hàng loạt) — code xong, chờ gộp PR + đo ảnh thật (30/11)
- **Trạng thái:** đã hoàn thiện trên nhánh `claude/bulk-ocr` (PR nháp): migration `0053_bulk_image.sql`, `services/bulk-image.ts` + `routes/bulk-image.ts`, web `bulk/ImageMode.tsx` / `ImageReview.tsx` / `image-grid.ts` / `bulk-image.css`, nối vào `BulkImport.tsx` (nguồn Ảnh bảng, 4 bước), `tools/ocr-poc/` (PoC Python; `truth.json` chỉ số liệu ẩn danh, tên chi nhánh đã thay bằng "Chi nhánh 1…12"). Patch cũ `docs/wip/bulk-ocr.patch` đã xoá.
- **Kiểm thử:** `test/bulk-image.test.ts` (AI mock) + toàn bộ vitest đạt; E2E `e2e/bulk-image.mjs` (ảnh bảng giả lập render bằng Playwright, AI giả `AI_MOCK=1`, chạy: `AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e2e-ocr 8911`). Hợp đồng API: `docs/API-BULK-IMPORT.md`; thiết kế: `docs/ZALO-ORDER.md` mục 9.8.
- **Quy tắc TỔNG:** dòng lệch TỔNG luôn "cần xem", không tự nhận số; ô điền sẵn theo TỔNG cũng phải được người duyệt xác nhận (nút Tạo đơn khoá tới đó).
- **Còn lại:** (1) chủ chốt 29/11: không chờ ảnh đo lại, sửa theo phản hồi khách sau khi dùng (mới đo 1 ảnh: 99,6–100% ô số; tên chi nhánh ở dòng tiêu đề chưa đo; không đưa ảnh khách vào repo); (2) deploy: binding `ai` đã khai trong `wrangler.jsonc` (gói Free dùng được, ~50–60 ảnh/ngày miễn phí), kiểm hạn mức Workers AI chung account (có dự án `hatchday`) (`bulk.image_daily_limit` = 10 ảnh/ngày, chủ chốt 29/11); (3) slide hướng dẫn "Ảnh bảng".
- **Giới hạn đã biết:** Gemma trả kết quả hơi khác giữa các lần chạy; chủ dự án chọn đưa vào dùng rồi sửa theo phản hồi khách.

## 3b. Mẫu tin nhắn Zalo ở 4 chỗ — xong, chờ gộp PR (nhánh `claude/mau-tin-nhan`)
- Nút **"Gửi tin nhắn"** mở Sheet xem trước (sửa được) + "Chia sẻ / Sao chép" ở: chi tiết **đơn đặt NCC** (công tắc "Kèm giá nhập", chỉ hiện khi có `prices.view_cost`), **đơn sỉ** (xác nhận đơn), **báo giá**, **công nợ theo khách** (nhắc nợ; hết nợ thì hiện "Khách không còn nợ" và không cho gửi).
- Code: `src/web/lib/message-templates.ts` (hàm thuần, test `test/message-templates.test.ts`), `src/web/lib/share-text.ts`, `src/web/components/MessageSheet.tsx`; route mới `GET /shop-info` (hotline, địa chỉ, tài khoản nhận tiền từ settings `shop.hotline`, `payment.bank_*`).
- Giả định: hotline/ngân hàng chưa cấu hình thì bỏ dòng; không đưa ghi chú nội bộ của đơn sỉ vào tin; phí khác = tổng trừ tổng dòng.

## 4. ⏸ Bộ slide hướng dẫn sử dụng — dừng 29/11
- Artifact (riêng tư, tài khoản cũ): `https://claude.ai/artifact/5eu189UHAuKTASt7AXMjxC` — mới có slide bìa được đăng.
- **Nguồn đã viết** lưu ở `docs/wip/slides-huong-dan/` (định dạng của loại artifact "Slides"): `deck.json` (thứ tự 43 slide, 9 phần theo vai trò: tổng quan, chủ/quản lý, thu ngân, kho, bán sỉ, online, kế toán, nhân sự, mẹo), `deck.css` (màu và chữ theo app: xanh `#1d7f46`, nền `#f6f7f2`, chữ Be Vietnam Pro), 12 slide chữ đã xong (`cover`, `he-thong`, `vai-tro`, `thiet-lap`, 7 trang mở phần, `meo`).
- **Còn lại:** 31 slide có ảnh màn hình (`dang-nhap`, `nguoi-dung`, `hang-hoa`, `nhap-excel`, `gia`, `cai-dat`, `dau-ky`, `ban-hang`, `thanh-toan`, `don-hang`, `khach-le`, `chot-ca`, `kho`, `nhap-kho`, `dat-ncc`, `gio-qua`, `khach-si`, `don-si`, `nhap-chat`, `nhap-excel-cn`, `quy-chuan`, `soan-giao`, `don-online`, `website-khach`, `quan-ly-web`, `thu-chi`, `cong-no`, `bao-cao`, `cham-cong`, `bang-cham-cong`, `luong`) + một slide "Ảnh bảng" khi tính năng xong. Bố cục đã định trong `deck.css`: `.duo` (chữ 560px + ảnh 1040×650 `.shot`) và `.duo.phone` (ảnh điện thoại `.phone-shot`).
- **Ảnh màn hình:** cần chụp lại trên bản "Rau Huy Hùng" (ảnh cũ trong artifact gallery còn tên Hữu Mạnh). Cách chụp: dựng DB (`scripts/e2e-db.sh`), chạy các bộ E2E `smoke b2b pos-kv po bulk-batch bulk-chat gift-designer shop hr-board` trên cùng DB để có dữ liệu, rồi `BASE=… OUT=… SIZES=1440,390 node e2e/ux-audit-shots.mjs` (chụp mọi màn trong menu + hộp thoại chính).

## 5. Chờ chủ dự án / khách (👤)
| Việc | Ghi chú |
|---|---|
| SePay thật | `docs/SEPAY.md` §7: liên kết TK ngân hàng thật, 3 cấu trúc mã DH/HDS/POS ở Live, webhook HMAC tới `https://app.rauhuyhung.com/api/integrations/sepay/webhook`, secret `PROD_SEPAY_WEBHOOK_SECRET` (+ `PROD_SEPAY_API_KEY`), **thêm quy tắc Bypass trong Cloudflare Access cho đúng đường webhook** và đảm bảo Bot Fight Mode không chặn, deploy lại, bật `sepay.enabled`, chuyển thử khoản nhỏ |
| Thông báo đẩy (VAPID) | 🤖 cần làm script tạo khoá (public raw base64url + private JWK), thêm var `VAPID_PUBLIC_KEY` cho cả 2 Worker và sửa job deploy đặt `VAPID_PRIVATE_KEY` cho **cả website** (hiện chỉ ERP) |
| Khẩu hiệu "Trái cây tươi" | Giữ hay đổi theo tên "Rau Huy Hùng" (logo website, tiêu đề trang, `shop.name`, `pdf.ts`, mô tả trang chủ). Tiêu đề phiếu in đã là "CỬA HÀNG RAU HUY HÙNG" |
| Gói Workers Paid (5 USD/tháng) | Không bắt buộc. Có thì thêm Queues, cron, giới hạn CPU/request cao hơn |
| Hoá đơn VAT gộp theo công ty cho khách chuỗi (`ZALO-ORDER.md` 9.6) | Khách chọn gộp theo ngày hay theo kỳ; chưa làm |
| Câu hỏi khách | `ZALO-ORDER.md` mục 11 (rau/đậu/trứng có bán sỉ không, "mớ"/"bìa" tính thế nào, kho trung tâm, giờ chốt nhận đơn…); PO: `po.horizon_days` (2), `approval.po_vnd` (20.000.000), thông báo NCC |
| R2 demo `huu-manh-erp-files` | Có thể xoá tay (dashboard R2 → bucket → Settings → Delete; xoá file trước nếu báo còn file) |

## 6. Giả định đã chọn, cần chủ xác nhận
- Audit đợt 10: chủ cũng không tự chấm công/ghi thưởng cho chính mình trừ khi không còn chủ/quản lý khác; chỉ chủ ghi thưởng tiền, mỗi khoản ≤ `hr.bonus_max_vnd` (2.000.000đ); phiếu thu/chi không chặn quỹ âm (chỉ chuyển quỹ chặn); nhận PO có thể giữ cả tồn đang trống cho phần thiếu đơn sỉ.
- PR #23: hoa hồng chỉ tính đơn tại quầy; chỉ chủ sửa quy tắc hoa hồng; màn khách lẻ dùng quyền xem khách sỉ (thủ kho thấy, SĐT bị che); chuyển quỹ không cho quỹ nguồn âm, không dùng quỹ chờ đối soát; thu nợ chuyển khoản tay cần `debt.write`.
- Giỏ quà: biến thể/nhân bản không chép giá bán; "sắp hết hạn" = 7 ngày; thành phần hết hàng lấy giá nhập gần nhất; chưa có nút đổi tên mẫu trên giao diện.
- Nhập hàng loạt: lô tối đa 60 chi nhánh / 2000 dòng; vượt hạn mức → cả lô chờ chủ duyệt rồi mới giữ hàng; "Đậu" có thể gợi ý cả "Dâu tây" (không dấu) — chủ thêm vào từ điển một lần.

## 7. Nợ kỹ thuật nhỏ (🤖, không chặn vận hành)
- Chấm phép hàng loạt trên Bảng chấm công chưa cảnh báo vượt số dư phép.
- Trần tạm ứng (`hr.advance_max_bp`) đã chặn trong batch nhưng chưa có test riêng.
- Giá giỏ quà đi qua nhánh "chờ duyệt" chưa có test (không có vai trò nào có `prices.write` mà thiếu `prices.approve`).
- Màn nhập Excel nhiều chi nhánh: ô "Mặt hàng" trên desktop hơi chật ở hàng cần chọn sản phẩm.
- Script chụp ảnh `e2e/ux-audit-shots.mjs`: 4 hộp thoại thanh toán POS (ghi nợ, giao hàng, chuyển khoản, thẻ) không bấm trúng nút.
- Bộ E2E `pos-kv-b` lỗi khi chạy nối tiếp sau nhiều bộ khác trên cùng DB (chạy riêng DB mới thì đạt).

> Chốt của chủ (30/11): hạn mức công nợ đơn sỉ tính trên tổng ĐÃ GỒM thuế GTGT (`orders.total`), **thay quyết định A-25 cũ** ("không VAT"); mọi nhân viên được bán đúng giá gợi ý từ giá nhập.

## Audit đợt 11 (30/11): đã sửa ở nhánh `claude/audit-fixes`, phần còn lại
Chi tiết bảng mã A11-01..13 ở `docs/audit/README.md`. Việc còn lại / quyết định:
- **A11-12 — thuế mặc định 5% (chủ đã chốt GIỮ):** `product.default_vat_bp` = 5% tự áp cho hàng chưa đặt thuế riêng, gồm báo giá cũ (không thuế theo dòng) khi chuyển thành đơn, đơn lặp cũ từ lần sinh kế tiếp, nhập hàng loạt và cổng khách sỉ. Hệ quả cần biết: tổng đơn sinh từ báo giá cũ đã gửi khách (không thuế) cao hơn tổng báo giá 5%; hai tham số cùng nhãn "Thuế suất GTGT mặc định" (`invoice.vat_rate_bp` cho đơn cũ, `product.default_vat_bp` cho đơn mới) dễ nhầm; nếu chủ đang đặt `invoice.vat_rate_bp = 0` thì migration 0054 không kế thừa giá trị đó. Chủ xác nhận lại trước go-live; việc nên làm sau: đổi nhãn hai tham số, thông báo trên màn báo giá cũ/đơn lặp.
- **A11-11 — đã sửa (30/11):** `ImageMode.tsx` giảm dần chất lượng/kích thước JPEG cho vừa 2,5 triệu ký tự/dải và kiểm tổng 12 MB trước khi gửi (`fitTileEncoding`, `tilesSizeError` trong `image-grid.ts`). Vẫn nên đo với ảnh thật.
- **A11-13 — đã sửa (30/11):** smoke test website kiểm `/api/health` phải 200 và `"ok":true`; ERP giữ 302/401/403, nếu 200 thì body phải có `"ok":true`.
- **A11-09 — đã sửa (30/11):** địa chỉ của khách nhập Excel có mã `<mã khách>-CN01`.

## Nợ kỹ thuật: e2e/gaps2.mjs chập chờn ở bước "form xin nghỉ của NV" (30/11)
- Triệu chứng: assert `form xin nghỉ của NV có loại nghỉ mới từ API` đôi khi thấy danh sách loại nghỉ chưa có "Nghỉ cưới" vừa tạo (chỉ Phép năm, Nghỉ ốm, Nghỉ không lương).
- Đã kiểm chứng (DB mới mỗi lần): trên `claude/bao-gia-don-lap` bộ smoke → gaps2 đạt; smoke → po → gaps2 lỗi 1 lần, đạt 3 lần; smoke → b2b → gaps2 đạt; trên `origin/main` smoke → po (đã vá) → gaps2 đạt. Không tái hiện ổn định nên coi là chập chờn (nghi đua dữ liệu khi trang NV tải loại nghỉ), không do thay đổi báo giá/đơn lặp. Chưa tìm gốc; việc cần làm: thêm chờ `waitForResponse` /hr/leave-types hoặc làm mới danh sách trước khi assert.

---

## CMS website — Đợt 1B (nhánh `claude/cms-website`, PR nháp)
- Xong: migration `0056`, API ERP (`/cms/site|pages|home|menu`), website (`/api/site`, `/api/pages/:slug`, `/api/home` `blocks`, sitemap), ERP web 3 tab mới (Thông tin cửa hàng, Trang tĩnh, Trang chủ & menu), website: chân trang từ `/site`, `/trang/:slug`, chip danh mục theo menu. E2E `e2e/cms.mjs` (chạy smoke → cms → shop trên ERP + website cùng DB).
- Còn: giao diện website mới theo concept (Đợt 2) sẽ dùng `blocks`; khối `reorder` lấy dữ liệu ở trình duyệt; kéo thả chỉ chuột (cảm ứng dùng nút lên/xuống); nội dung 6 trang tĩnh mặc định là bản trung tính, 👤 chủ cần soạn lại số liệu thật (phí giao, hạn mức…); nhập hotline/địa chỉ/MST thật ở tab Thông tin cửa hàng.
