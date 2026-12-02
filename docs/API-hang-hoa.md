# API nhóm Hàng hoá / Giá / Kho (đối chiếu KiotViet, tiền tố HH-)

Nhánh `claude/kv-hang-hoa`, migration 0065–0067. Mọi tiền/ số lượng theo quy ước (VND nguyên, milli). Giá vốn chỉ trả khi có `prices.view_cost`.
Quyền mới: `products.export` (chủ + quản lý). Tham số mới: `products.cover_window_days` (14), `prices.min_margin_bp` (800), `waste.photo_required_vnd` (500000).

## Hàng hoá (`routes/products.ts`, `routes/products-ext.ts`)
| Method | Đường dẫn | Quyền | Ghi chú |
|---|---|---|---|
| GET | /products | inventory.view | Lọc: `q` (+`searchIn=name,sku,barcode,note,origin,location`), `groupId` (gồm nhóm con), `active`, `kind=goods\|service`, `origin`, `stock=in\|out\|low`, `coverMax=<ngày>` (+`coverDays=7\|14\|30`), `expiry=soon\|expired` (+`expiryDays`), `locationId`, `supplierId`, `createdFrom/createdTo` (YYYY-MM-DD giờ VN), `ids`. Mỗi dòng thêm `kind`, `description`, `defaultLocationId`, `createdAt`, `daysCover`, `nearestExpiryDays`, `sellableDays` (= min của hai số trước), `expiryRisk`. Phản hồi có `coverWindowDays`. |
| GET | /products/summary | inventory.view | KPI: `active, inactive, belowMin, coverLe3, coverLe7, expiringSoon, expired, services`. |
| GET | /products/filter-options | inventory.view | `origins[], locations[], suppliers[]` cho cột lọc trái. |
| POST/PUT | /products(/:id) | products.write | Thêm `kind` (`goods`\|`service`), `description`, `defaultLocationId`. Dịch vụ: không cân/tồn tối thiểu/hạn dùng/đơn vị quy đổi (422). N1: đổi đơn vị chính hoặc loại hàng khi đã có lô/chứng từ → 409 `base_unit_locked` / `kind_locked`. |
| GET | /products/:id/impact | inventory.view | Tồn, giữ, số lô, đơn mở, dòng PO mở, đang hiện website; `canDelete`, `deleteBlockedBy[]`, `deleteHint`. |
| POST | /products/:id/deactivate · /activate | products.write | `{reason?}`. Ngừng bán ẩn khỏi POS/website/báo giá/đơn sỉ mới (đã có sẵn kiểm `active`), lô + thẻ kho + đơn đã giữ giữ nguyên. Trả `{changed, impact}`. |
| DELETE | /products/:id | products.write | Chỉ khi chưa có lô/chứng từ nào (dò khoá ngoại tự động); còn lại 409 `product_has_documents` (`details.suggest="deactivate"`). Xoá kèm đơn vị, giá, alias, liên kết NCC trong một batch + audit. |
| POST | /products/bulk | products.write | `{action:"set_group",ids,groupId\|null}` hoặc `{action:"deactivate"\|"activate",ids,reason?}` (tối đa 200). |
| POST | /products/:id/copy | products.write | `{sku?,name?}`; mã vạch KHÔNG sao chép (sinh mã nội bộ HMP…). |
| GET | /products/:id/stock | inventory.view | Tồn/giữ/khả dụng/cách ly/hết hạn theo vị trí (tab Tồn kho). |
| GET | /products/:id/analysis?from&to | reports.view | Doanh thu, số lượng, đơn, hao hụt, theo ngày, theo kênh, khách sỉ mua nhiều; `cost`, `grossProfit`, `costByLot` chỉ khi có quyền vốn. |
| GET | /products/export | products.export | `format=xlsx\|csv`, `scope=filtered\|all\|selected` (+`ids`), `columns=sku,name,group,kind,baseUnit,barcode,origin,onHand,minStock,price,avgCost,active,byWeight,shelfLife,vat,description,location`. Cột `avgCost` cần `prices.view_cost` (403 `cost_forbidden`). CSV chặn chèn công thức. Tối đa 20.000 dòng. Audit `product.export`. |
| POST | /products/po-plan | purchasing.view | `{productIds,coverDays}` → gom theo NCC ưu tiên, `suggestedMilli`; chỉ đọc (tạo PO bằng `POST /purchase-orders`). |
| POST | /labels/render | inventory.view | `{items:[{productId,kind:"product"\|"weight"\|"lot",copies,weightMilli?,lotId?,unit?}]}` → nhãn + `warnings` (`no_price`,`no_barcode`). Không bao giờ có giá vốn. Dịch vụ 422. |
| GET | /products/lookup?code= | inventory.view | Hiểu thêm tem cân EAN-13 `2`+id(5)+gram(6)+số kiểm: trả `weight:{qtyMilli,unitPrice,amount}`; tiền tính theo giá hiện hành (N6). Tem sai số kiểm → 422 `bad_weight_barcode`. |

### Tem cân
`lib/weight-barcode.ts`: `2` + mã hàng 5 chữ số (products.id) + khối lượng 6 chữ số (milli kg = gram) + số kiểm EAN-13. Giá không nằm trong mã nên đổi giá sau khi in thì POS vẫn tính theo giá mới.

### Nhóm hàng 2 cấp
`GET /product-groups` trả `parentId, sortOrder, productCount, childCount, totalCount`. `POST/PUT /product-groups(/:id)` nhận `parentId` (nhóm cha phải là nhóm gốc, 422 `group_depth`), `PUT /product-groups/reorder` (kéo thả), `DELETE /product-groups/:id` chỉ khi không hàng và không nhóm con (409 `group_not_empty`).

### Nhập Excel hàng hoá
`POST /imports/products/preview|commit` thêm trường form `overwrite=name,group,byWeight,barcode,origin,shelfLife,minStock,price` (khi `mode=update`; bỏ trống = như cũ). Dòng mới trùng tên chuẩn hoá (bỏ dấu/hoa thường) với hàng đã có hoặc dòng khác trong file → `rows[].possibleDuplicate` + cảnh báo, `summary.possibleDuplicate`. Không có tuỳ chọn cập nhật tồn / giá vốn.

## Giá (`routes/prices.ts`)
| Method | Đường dẫn | Quyền | Ghi chú |
|---|---|---|---|
| GET/POST/PUT | /price-lists | prices.view_sell / prices.write | Thêm `baseListId, formulaPctBp, roundTo, roundMode(nearest\|up\|down), autoFollow, fillMissing`. Vòng lặp gốc → 422 `price_list_cycle`; `autoFollow` cần bảng gốc. |
| POST | /prices/formula-preview | prices.write | `{priceListId?|baseListId,pctBp,roundTo,roundMode,productIds?|groupId?,includeMissing?}` → giá mới + `warnings` (`at_or_below_cost`,`below_min_margin`, cần quyền vốn mới thấy). Không ghi. |
| POST | /price-lists/:id/apply-formula | prices.write | Áp công thức qua luồng đổi giá hàng loạt (lịch sử, duyệt, chặn biên). |
| POST | /prices/bulk | prices.write | N11: giá ≤ vốn hoặc < vốn × (1 + `prices.min_margin_bp`) → 422 `below_min_margin` (`details.items[]`). Người có `prices.approve` gửi `overrideMargin:true` + `note` ≥ 3 ký tự để bỏ qua. Bảng giá con bật `autoFollow` tự sinh dòng giá mới khi bảng gốc có giá hiệu lực (kết quả `followed[]`; hàng chạm biên bị bỏ qua, không làm hỏng giao dịch gốc). |
| GET | /prices/compare?lists=1,2,3&groupId&q&review=below_cost\|below_last_cost | prices.view_sell | Tối đa 5 bảng; giá từng bảng, `avgCost`, `lastCost`, `marginBp` (chỉ khi có quyền vốn; `review` cần quyền vốn). Sửa tại ô vẫn dùng `POST /prices/bulk`. |

### Thiết lập giá kiểu KiotViet (`routes/price-setup.ts`, migration 0087)
Bảng giá có thêm: hiệu lực `validFrom/validTo` (giờ VN `YYYY-MM-DDTHH:mm`), khung thời gian `schedule` `{months, monthDays, weekdays(1=Thứ 2…7=CN), windows:[{from,to}] tối đa 3}`, công thức `formulaBase(list|cost|last_cost)` + `formulaUnit(pct|vnd)` + `formulaPctBp/formulaVnd` + làm tròn. Nền giá vốn / giá nhập cuối không có tự cập nhật. "Chưa áp dụng" = `active=false`. Chọn giá (`resolvePrice`): bảng đang áp dụng, đúng kênh + nhóm khách, trong hiệu lực VÀ khung giờ (giờ VN), nhiều bảng hợp lệ → `priority` cao thắng (cuối khung giờ loại trừ). Mọi danh sách id đi qua `json_each` (không vượt 100 tham số D1).

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| GET | /price-setup/grid | prices.view_sell | `lists=1,2` (tối đa 4), `q, groupId, ids, scope(all\|in\|out), sort(sku\|name\|cost\|lastCost\|base\|l<id>), dir, page, pageSize`. Trả hàng × bảng giá (`prices[listId]`), `basePrice` (bảng chung); `avgCost/lastCost/minMarginBp` chỉ khi có prices.view_cost. |
| POST | /price-lists/:id/products | prices.write | Thêm hàng: `productIds` \| `groupId` \| `all` \| `q`. Giá khởi tạo = công thức của bảng, không có thì = bảng giá chung. Hàng chạm biên tối thiểu bị bỏ qua (`skipped`). |
| POST | /price-lists/:id/remove-products | prices.write | `productIds` \| `all`: đóng hiệu lực giá hiện hành (giữ lịch sử). |
| POST | /price-lists/:id/formula-set | prices.write | "Đặt giá theo công thức": `spec{base(current\|list\|cost\|last_cost), baseListId, sign, amount, unit}`, `productIds` \| `allInList`, `preview`. Bảng tự cập nhật → 409 `formula_locked`. |
| POST | /price-lists/:id/recalc | prices.write | Tính lại giá đang có theo công thức đã lưu. |
| DELETE | /price-lists/:id | prices.write | Chỉ khi chưa phát sinh giao dịch; đã bán → 409 `price_list_used` (`details.hint=deactivate`: chuyển Chưa áp dụng); là bảng gốc của bảng khác → 409 `price_list_is_base`. |
| GET | /price-lists/applicable | prices.view_sell | `channel, customerId`: bảng giá áp dụng được lúc này + `current` (bảng thắng ưu tiên) cho ô "Bảng giá" ở POS. POS gửi thêm `priceListId` khi thu ngân chọn tay (`/prices/quote`, `/pos/orders`). |
| GET | /price-setup/export | prices.view_sell | xlsx: Mã hàng, Tên hàng, [Giá vốn, Giá nhập cuối], Bảng giá chung, các bảng đã chọn. |
| GET | /price-setup/template.xlsx | prices.write | File mẫu nhập. |
| POST | /price-setup/import/preview \| commit | prices.write | multipart `file`: cột "Mã hàng" + cột trùng tên bảng giá; ghi đè theo mã; dòng lỗi báo, dòng đúng vẫn ghi; ô công thức bị từ chối; bảng tự cập nhật bị bỏ qua. |

## Kho (`routes/inventory.ts`, `routes/inventory-ext.ts`)
| Method | Đường dẫn | Quyền | Ghi chú |
|---|---|---|---|
| GET | /stock/expiry?days=5&locationId&q | inventory.view | Lô theo FEFO trong cửa sổ hạn (+ lô quá hạn, cách ly): `daysLeft`, `suggestion` (`waste`\|`clearance`\|`sell_first`\|`review`), `wastePctBp`, KPI `{expired,le2,le5,quarantined}`. |
| POST | /stock-docs/merge-count | inventory.write | `{ids:[2..10],note?}` gộp phiếu kiểm kê nháp thành phiếu nháp mới; cùng một lô ở nhiều phiếu KHÔNG cộng dồn (lấy phiếu lập sau, báo `conflicts`). Phiếu gốc giữ nguyên nhưng `mergedInto` và không ghi sổ được (409 `doc_merged`). |
| POST | /stock-docs/:id/copy | inventory.write | Sao chép phiếu nháp/đã ghi (trừ nhập hàng). Kiểm kê chụp lại số hệ thống lúc sao chép. |
| POST | /stock-docs/:id/lines/bulk-count | inventory.write | `{groupId?|productIds?,fill:"system"\|"zero"}` thêm lô theo nhóm vào phiếu kiểm kê (tối đa 500 lô). |
| POST/GET/DELETE | /stock-docs/:id/attachments(/:attId) | inventory.write / inventory.view | Ảnh chứng từ (JPG/PNG/WebP ≤ 2 MB, tối đa 10); chỉ thêm/xoá khi phiếu chưa ghi sổ (trigger chặn xoá ảnh của phiếu đã ghi sổ). `GET /stock-docs/:id` trả `attachments[]`. |
| POST | /stock-docs/:id/post | inventory.write | N17: phiếu huỷ có giá trị theo giá vốn ≥ `waste.photo_required_vnd` hoặc có lô cách ly mà chưa có ảnh → 422 `photo_required`. |
| GET | /stock/waste-report?from&to | inventory.view | Tổng, theo lý do (`stock_doc_lines.reason` / `lost_reason` khi nhận chuyển kho thiếu), theo ngày, top hàng + `wastePctBp` so lượng nhập trong kỳ. Giá trị chỉ khi có quyền vốn. |
| GET | /stock/lots · /stock/card | inventory.view | `/stock/lots` thêm `wastedMilli, wastePctBp`; `/stock/card` thêm `refCode` (mã phiếu/đơn để nhảy tới chứng từ). |

N16 (nhận chuyển kho thiếu): `POST /stock-docs/:id/receive` vốn đã bắt lý do, tạo lô đích đúng số nhận và ghi `waste` vào thẻ kho cho phần thiếu — báo cáo hao hụt lấy từ đó.

## Hàng Dịch vụ (kind='service')
Không có lô/thẻ kho; `allocateFefoPartial` trả phân bổ rỗng, `availableQty` trả 1.000.000.000 milli; không nhập kho (422 `service_not_stocked`), không tem, không có `daysCover`/`avgCost`. Các luồng bán (POS, đơn sỉ, website) dùng các hàm này nên không cần kiểm tồn; nhóm POS/đơn sỉ cần tự kiểm tra khi thêm dòng dịch vụ vào đơn (không tạo `order_line_lots`).
