# API: Nhập đơn hàng loạt (tin nhắn chat, bảng Excel, ảnh bảng) và Quy chuẩn tên gọi

Tiền tố `/api/v1`. Phản hồi camelCase. Thiết kế: `docs/ZALO-ORDER.md`. Mã: `src/worker/routes/bulk-import.ts`, `services/name-match.ts`, `chat-parse.ts`, `bulk-lines.ts`, `name-aliases.ts`.

## Bộ khớp tên (dùng chung)
`matchNames(db, customerId: number | null, names: string[], rules?: MatchRules): Promise<NameMatch[]>`
`NameMatch = { input, status: 'ok'|'guess'|'choose'|'missing', productId?, productName?, via?: 'customer_alias'|'alias'|'rule'|'fuzzy', candidates: {productId, name, score 0-100}[] (≤3), reason?, unit? }`
Thứ tự: tên riêng theo khách → từ điển → quy tắc tự hiểu (bỏ dấu/hoa thường, bỏ từ chung đầu, đảo thứ tự từ) → so gần đúng (chứa từ, tiền tố, Levenshtein ≤ 2 với tên ≥ 4 ký tự; chỉ `guess`/`choose`, không bao giờ `ok`). Chỉ xét sản phẩm đang hoạt động, chưa gộp mã.

## Đọc / khớp (chỉ đọc, `b2b.write`)
| Route | Body | Trả |
|---|---|---|
| `POST /bulk-import/match` | `{customerId?, names[≤100]}` | `{items: NameMatch[]}` |
| `POST /bulk-import/parse-chat` | `{customerId?, text ≤4000 ký tự, ≤100 dòng}` | `{lines: BulkLine[], orderNote}` |
| `POST /bulk-import/resolve` | `{customerId, productId, qty, unit?}` | một `BulkLine` đã quy đổi + giá |
| `POST /bulk-import/sheet-units` | `{items:[{productId, unit?, prefUnit?}] ≤300}` | `{items:[{productId, sheetUnit, ok, unit, mult, baseUnit, hint, chatUnit, unitText}]}`: quy đổi ĐVT khách ghi trong bảng Excel sang đơn vị có trong danh mục sản phẩm, cùng quy tắc với tin nhắn (lạng → kg `mult` 0,1; chục → quả; đơn vị đếm có trong `product_units`; để trống = đơn vị chính hoặc `prefUnit`). `ok:false` kèm `hint` (thiếu đơn vị: thêm bằng `/bulk-import/product-unit`). Số lượng gửi vào lô = ô × `mult` |
| `GET /bulk-import/context?customerId=` | | `{priceList: {id,name,kind}\|null, productGroups[]}` (bảng giá sỉ để ghi giá SP tạo nhanh) |

`BulkLine`: `raw, name, qtyInput, unitInput (kg|lang|g|qua|bia|mo|bo|hop|thung|khay|tui|chuc|…), note, status (ok|guess|choose|missing|unparsed), via, reason, productId, productName, candidates[], unit, qty, qtyMilli, baseUnit, unitPrice, lineTotal, issue ('unit'|'no_price'), issueText`. `unit/qty` đã quy đổi theo `product_units` (lạng → kg, chục → quả…), gửi thẳng vào `POST /b2b/orders`. `issue='unit'`: đơn vị đếm chưa có ở sản phẩm (gợi ý thêm đơn vị). Không trả giá vốn.

## Tạo đơn
Dùng `POST /b2b/orders` hiện có, thêm hai trường tuỳ chọn:
- `aliasesToRemember: [{alias, productId, unit?}]`: lưu `customer_product_aliases` trong cùng batch (chỉ các productId có trong đơn) kèm audit `customer_alias.remember`.
- `unmatchedNames: string[]`: gom vào `unmatched_names` (tăng số lần/khách) cùng batch.
Chống bấm hai lần: `clientUuid` (phát lại không ghi thêm).

Bảng Excel nhiều chi nhánh: `POST /b2b/orders/batch` (docs/API-dot2.md) nhận **cùng hai trường** `aliasesToRemember` / `unmatchedNames` (giới hạn như trên), ghi trong **cùng `db.batch`** với lô (lô bị từ chối 422/409/403 thì không ghi gì; phát lại cùng `clientUuid` không tăng số lần dùng), kèm audit `customer_alias.remember` (có mã lô). Luồng ở UI: `POST /bulk-import/match` cho cột Mặt hàng (≤100 tên một lần) → `sheet-units` → tạo lô; tên do nhân viên chọn/tạo → `aliasesToRemember` (khi tick "Nhớ cho khách này"), tên có trạng thái khác `ok` → `unmatchedNames`.

## Ảnh bảng: AI đọc ảnh (`routes/bulk-image.ts`, `services/bulk-image.ts`, migration 0053)
Ảnh **không được lưu** (không R2, không D1): trình duyệt dò lưới, cắt thành các "dải" (cột Tên/ĐVT/TỔNG + tối đa 3 chi nhánh, phóng 3×, data URL png/jpeg/webp) và tính mặt nạ ô tô màu; server chỉ ghi số liệu lần đọc (`bulk_image_reads`) và audit.

| Route | Quyền | Body / Trả |
|---|---|---|
| `GET /bulk-import/image-status` | `b2b.write` | `{aiConfigured, usedToday, dailyLimit}` — để giao diện báo trước |
| `POST /bulk-import/read-image` | `b2b.write` | Body `{customerId, branchCount ≤40, rowCount? ≤200, mask?: string[] ('0'/'1' mỗi dòng, dài = branchCount), tiles: [{image: dataURL ≤2,5 MB, cols: number[] ≤8}] ≤12}` (tổng ≤12 MB; giới hạn body riêng 13 MB cho route này). Trả `{branches[], rows: [{name, unit, total, cells[], states[]('ok'\|'review'\|'empty'), machine[], suggest[], review}], stats, warnings[], ms, neurons, usedToday, dailyLimit}` |
| `GET/PUT/DELETE /bulk-import/image-template` | xem `b2b.view` / sửa `b2b.write` | mẫu vạch cột theo khách `{leftCols, headerRows, colLines[0..1 tăng dần], refWidth}` (PUT/DELETE ghi cùng `db.batch` với audit) |

Model: `@cf/google/gemma-4-26b-a4b-it`, `reasoning_effort: "none"`, `temperature: 0`; thử lại 2 lần khi 429/408/lỗi JSON.

**Quy tắc TỔNG (không tự nhận số):** dòng cộng các ô không khớp cột TỔNG → mọi ô có số của dòng là `review` (kèm `suggest` = TỔNG − các ô còn lại); ô tô màu mà model không đọc được và là ô duy nhất thiếu → số điền sẵn theo TỔNG nhưng vẫn `review` (`machine = null`); giao diện khoá nút Tạo đơn tới khi người duyệt chọn/nhập từng ô (hoặc "giữ nguyên cả dòng"). Tạo đơn dùng `POST /b2b/orders/batch` với `source: "image"` — số lượng vẫn do server kiểm.

**Hạn mức:** `bulk.image_daily_limit` (Cài đặt › Bán hàng & giá, mặc định 10 ảnh/ngày giờ VN (chủ chốt 29/11), cho cả cửa hàng). Giữ chỗ trong một `db.batch` với `assertStmt` nên gửi song song không vượt; lần lỗi (`failed`) không tính.

| Lỗi | Mã | Khi |
|---|---|---|
| 422 | `validation_error` / `image_too_large` / `payload_too_large` / `customer_not_found` | dữ liệu sai, ảnh quá lớn, khách sỉ không tồn tại |
| 429 | `image_daily_limit` | hết hạn mức ảnh/ngày |
| 429 | `ai_quota_exhausted` | Workers AI hết hạn mức miễn phí (đặt lại 07:00 VN) |
| 502 | `ai_failed` | AI quá tải / không đọc được (hoặc một dải lỗi mà không có mặt nạ) |
| 503 | `ai_not_configured` | máy chủ không có binding AI — thông báo tiếng Việt gợi ý dùng "Dán từ Excel" |

AI giả cho E2E: chỉ khi `APP_ENV=dev` và `AI_MOCK=1` (`services/bulk-image-mock.ts`); môi trường khác bỏ qua. Chạy: `AI_MOCK=1 bash scripts/e2e-db.sh <thư mục> <cổng>` (script bỏ binding `ai` trong bản build ở `dist/`, không đụng `wrangler.jsonc`).

## Quy chuẩn tên gọi
Xem: `b2b.view`. Sửa: `products.write` (chủ, quản lý).
| Route | Mô tả |
|---|---|
| `GET /bulk-import/summary` | `{unmatched, dictionary, customerAliases}` |
| `GET /bulk-import/unmatched` | tên chưa nhận ra (open) kèm gợi ý `candidates` |
| `POST /bulk-import/unmatched/resolve` `{nameNorm, productId}` | thêm vào từ điển, đóng mục |
| `POST /bulk-import/unmatched/dismiss` `{nameNorm}` | bỏ qua / để chọn theo từng khách |
| `GET /bulk-import/dictionary?q=` | sản phẩm + tên gọi chung + tên riêng theo khách |
| `POST /bulk-import/dictionary` `{productId, alias}` | thêm (409 nếu trùng / trùng tên SP; trả `alsoUsedBy` nếu tên đã thuộc SP khác) |
| `DELETE /bulk-import/dictionary/:productId/:aliasNorm` | xoá |
| `GET /bulk-import/customer-aliases?customerId=` | tên riêng theo khách |
| `POST /bulk-import/customer-aliases/promote` `{customerId, aliasNorm}` | nâng lên dùng chung |
| `DELETE /bulk-import/customer-aliases/:customerId/:aliasNorm` | xoá |
| `GET/PUT /bulk-import/rules` | `{accent, reorder, generic, typo}` (cũng khai ở Cài đặt: `bulk.rule_*`) |
| `POST /bulk-import/product-unit` `{productId, unit, factorMilli}` | thêm đơn vị quy đổi (vd 1 mớ = 300 milli kg) |

Gộp mã sản phẩm chuyển luôn tên gọi chung + tên riêng theo khách sang mã đích (tên cũ thành tên gọi). Tạo SP mới: màn gọi `POST /products` + `POST /prices/bulk` (cần `products.write` + `prices.write`).
