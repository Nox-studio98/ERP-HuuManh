# Góp ý khách 8/12/2026 — 11 mục (nhánh `ccr-1c3e028f-qcg7fr`)

Chủ đã chốt phương án trong phiên (8/12/2026). Mỗi phần làm ở một worktree riêng rồi gộp vào nhánh.

| # | Góp ý | Đã làm | File chính |
|---|---|---|---|
| 1 | Tồn âm không tạo được đơn | Công tắc `stock.allow_negative` (mặc định **bật**), áp cả POS lẫn đơn sỉ. Phần thiếu ghi vào **lô âm** (`lots.is_deficit=1`), giá vốn tạm = bình quân → giá nhập gần nhất → 0. Hàng về tự bù lô âm, chênh lệch giá vốn vào dòng "Chênh lệch giá mua" trên lãi lỗ. Chi tiết + quyết định thiết kế: `docs/BAN-AM.md` | `migrations/0091_ban_am.sql`, `src/worker/services/stock.ts`, `test/ban-am.test.ts` |
| 2 | Tìm hàng phân biệt hoa/thường | Cột `name_fold` (chữ thường, bỏ dấu, đ→d) cho `products` và `customers`, tự tính bằng trigger SQL, tìm bằng `name_fold LIKE`. Gõ "dau" ra "Đậu" | `migrations/0090_name_fold_vat_kkk.sql`, `src/worker/lib/fold.ts` |
| 3–4 | Đơn mẫu hay đặt; chọn mã chi nhánh, nhập 1 lần ~10 chi nhánh | Đơn mẫu theo khách (`order_templates`), quản lý ở hồ sơ khách (tab "Đơn mẫu") và trên màn tạo đơn sỉ. Nút "Theo mẫu": chọn mẫu + nhiều chi nhánh (gõ "CN01" Enter), **lưới hàng × chi nhánh** gõ như bảng tính; ô trống tự bỏ, chi nhánh không đặt gì bỏ qua | `migrations/0093_order_templates.sql`, `src/worker/routes/order-templates.ts`, `src/web/screens/donsi/order/{DatTheoMau,BranchMatrix,MauBar,TemplateManager}.tsx`, `e2e/don-mau.mjs` |
| 5 | In hàng loạt cho từng chi nhánh | Một PDF nhiều trang: phiếu giao (`POST /b2b/print/delivery-notes`) và hoá đơn (`POST /invoices/print`). Nút ở danh sách đơn sỉ, danh sách hoá đơn, chi tiết đơn, và toast sau "Lưu tất cả". Bản "có giá" chỉ khi có quyền xem giá bán | `src/worker/services/pdf.ts`, `e2e/in-hang-loat.mjs` |
| 6–7 | Bán lẻ không có công nợ, gộp sỉ/lẻ; bỏ nhập theo bảng ở bán lẻ | Bật ghi nợ ở POS (`pos.retail_credit_enabled`=1, migration 0092), chọn chi nhánh khi ghi nợ, báo rõ khi khách chưa có hạn mức. Bỏ chế độ "Nhập theo bảng" POS (+ route `/pos/price-sheet`). **Từ 9/12/2026: MỘT giỏ, MỘT luồng** (máy chủ giữ nguyên 2 luồng, xem mục "Bổ sung 9/12/2026: gom đơn sỉ vào Bán hàng" bên dưới) | `migrations/0092_pos_credit_on.sql`, `src/web/App.tsx`, `src/web/screens/Pos.tsx`, `src/web/screens/ban-le/*`, `e2e/pos-don-si.mjs` |
| 8 | Danh mục đơn vị, đơn vị quy đổi | Bảng `units`, API `/units`, nút "Đơn vị tính" ở màn Hàng hoá; trong form hàng có "+ Thêm đơn vị mới…" | `migrations/0094_units_catalog.sql`, `src/worker/routes/units.ts`, `src/web/screens/hh/UnitsDialog.tsx` |
| 9 | Thuế "Không kê khai" | Mã thuế suất **-2** ("KKK"): tiền thuế 0, báo cáo thuế hiện dòng riêng, HĐĐT MISA gửi "KKKNT" | migration 0090 (dựng lại bảng `products` để nới CHECK) |
| 12 | Popup thêm khách sỉ / chi nhánh không cuộn | `Modal` (khách hàng) có thân cuộn, chân nút luôn thấy | `src/web/screens/khach-hang/kit.tsx` |
| 13 | Tối ưu báo giá, chọn nhóm hàng | "Thêm theo nhóm hàng", "Chọn nhiều hàng", sửa giá tại chỗ, xếp theo nhóm (PDF có tiêu đề nhóm), "Lưu & gửi khách", nút chính theo trạng thái, "Sao chép báo giá" | `src/web/screens/donsi/{Quotes,QuoteAddGoods,Lines}.tsx` |

## Trước khi phát hành production — đọc kỹ
- Migration **0090** dựng lại bảng `products`, **0091** dựng lại bảng `lots` (để nới ràng buộc CHECK). Đã thử trên D1 local có dữ liệu, `foreign_key_check` sạch. **Nên chụp bản sao D1 production (Time Travel / export) ngay trước khi deploy.**
- Hai thay đổi mặc định ảnh hưởng vận hành: **bán âm bật**, **ghi nợ POS bật**. Muốn tắt: Cài đặt → Bán hàng & giá.
- Kiểm kê **không** đếm lô âm: hàng có thật mà chưa nhập sổ thì lập phiếu nhập để bù.
- Đơn sỉ lúc **xác nhận** vẫn đi luồng thiếu hàng (`po.allow_short_confirm`); chỉ lúc **giao** mới xuất âm.
- **Bổ sung 9/12 tối (PR #110):** migration **0095** (cột `customer_groups.suggest_margin_bp`, tham số `b2b.suggest_before_general` = 1).
- Từ đó **đơn sỉ ưu tiên giá gợi ý hơn Giá chung**: giá lần trước của khách, hoặc giá nhập × % lãi. Muốn về cách cũ: Cài đặt → Bán hàng & giá → tắt "Đơn sỉ: ưu tiên giá gợi ý hơn Giá chung". Nhóm khách chưa đặt % lãi thì dùng mức chung 15%.
- **Điền giá cho đơn sỉ đã giao** lập hoá đơn điều chỉnh **tăng** (job `einvoice.adjust`). Chưa thử với MISA thật: thử một hoá đơn trên tài khoản MISA thử nghiệm trước khi dùng thật.

## Còn lại / chưa chắc
- Website bán hàng (`src/shop`), `QuickProduct`, `ChatMode` vẫn dùng danh sách đơn vị cứng riêng (các mã đều có trong danh mục).
- Người chỉ có quyền sỉ (`b2b.write`, không `pos.sell`) vào "Bán hàng" thì công tắc khoá ở "Đơn sỉ" (hiện chưa có vai trò nào như vậy).
- Đơn mẫu (mục 3–4) nay mở trong giỏ Bán hàng: "Theo mẫu" đổ hàng vào các chi nhánh của CÙNG một tab (xem bên dưới).
- Lô lưu từ đơn mẫu ghi `source: "sheet"` trong `import_batches` (CHECK chưa có 'template').
- In hàng loạt chưa thử với 100 chứng từ trên gói Workers Free.
- E2E: **đã chạy đủ 32 bộ ngày 10/12/2026, tất cả đạt** (PR #111, xem mục "Bổ sung 10/12/2026" → Kiểm thử). Đợt 9/12 tối (điền giá đơn sỉ, nhập theo thành tiền) có test máy chủ + ảnh tự rà; chưa có bộ E2E riêng cho các luồng này.
- **Trạng thái 11/12/2026:** PR #110, #111, #112, #113 đã gộp vào `main`; đã phát hành `v1.4.1`, `v1.4.2`, `v1.4.3`, deploy production thành công (riêng bước smoke test báo đỏ, xem `docs/BAN-GIAO.md`). Còn lại: thử một đơn Bán hàng có thuế 5% + in phiếu trên production.
- **Trạng thái 12/12/2026:** PR #114 (một dòng thuế + ghi chú ở mẫu in) và #115 (thuế GTGT theo loại khách, migration 0098) đã gộp vào `main`, CI xanh; **chưa phát hành** (production vẫn `v1.4.3`). Việc trước khi phát hành: xem `docs/BAN-GIAO.md` mục "Đã gộp, chưa phát hành".

## Bổ sung 9/12/2026: định dạng số giống KiotViet

- Cả ERP dùng **phẩy chia nghìn, chấm thập phân**: tiền `1,300,000 ₫`, số lẻ `1.5 kg`, áp dụng cho màn hình, PDF hoá đơn / phiếu giao / báo giá và tin nhắn. Helper chung: `src/web/format.ts` (`grp`, `money`, `num`, `fmtNum`, `NUM_LOCALE`) và `src/worker/lib/num.ts`. Ngày giờ vẫn theo `dd/mm/yyyy`.
- Mọi ô nhập tiền tự thêm dấu phẩy ngay khi gõ, giữ đúng vị trí con trỏ: `MoneyBox` (`src/web/components/money-box.tsx`), `MoneyInput`, `MoneyField`. Ô số lượng nhận cả `1,5` lẫn `1.5`.
- Website bán hàng (`src/shop`) **vẫn dùng dấu chấm**, đổi sau nếu chủ muốn.
- Phần đọc file Excel / ảnh nhập không đổi, vẫn nhận cả hai kiểu dấu.
- Đã sửa thêm: gợi ý tiền khách đưa ở POS tự xuống dòng khi số lớn; báo giá khoá nút khi nhóm đã chọn không có hàng.

## Bổ sung 9/12/2026: gom đơn sỉ vào Bán hàng — một giỏ, một luồng

Chủ chốt: bỏ màn/menu "Đơn sỉ" riêng, chỉ còn **một giỏ** ở màn Bán hàng. **Máy chủ không đổi** (không migration, không route mới): đơn sỉ vẫn lưu qua `POST /b2b/orders`, lưu nhiều chi nhánh qua `POST /b2b/orders/batch`, sửa qua `PUT /b2b/orders/:id`, xem trước hạn mức `/b2b/credit-preview`; luồng giữ hàng → soạn → giao → hoá đơn giữ nguyên.

### Hành vi
- Panel phải của giỏ (máy tính) và giỏ điện thoại có công tắc **"Thu tiền ngay | Đơn sỉ (giao sau)"**, chỉ hiện với người có `b2b.write`.
- Chọn **khách sỉ** (≥ 2 chi nhánh hoặc hạn mức nợ > 0) → công tắc **tự bật** Đơn sỉ, toast có nút gạt về "Thu tiền ngay" (khách lấy luôn, vẫn ghi nợ tại quầy được). Alt+S bật/tắt; F9 = "Lưu & giữ hàng" khi ở Đơn sỉ.
- Ở Đơn sỉ: giá theo bảng giá của khách (giữ giá sửa tay), cột **Thuế GTGT**, ô số lượng nhận số lẻ (3.5); panel phải thay phần thanh toán bằng chi nhánh giao, ngày giao (mặc định ngày mai), khung giờ, công nợ / hạn mức, chiết khấu cả đơn + lý do, cảnh báo đơn trùng cùng chi nhánh + ngày; nút "Lưu nháp", "Lưu & giữ hàng". Khuyến mãi, voucher, điểm, thu khác, phương thức thanh toán ẩn đi.
- Lưu xong: giỏ xoá, **vẫn ở màn Bán hàng**, toast có "In phiếu giao" và "Xem đơn". Vượt hạn mức (`credit_blocked`): hộp thoại như màn cũ; đơn được tạo ở trạng thái `new` (chờ duyệt) và chi nhánh đó rời khỏi giỏ.
- **Nhiều chi nhánh trong MỘT tab** (chỉ Đơn sỉ, khách ≥ 2 chi nhánh): dải nút chi nhánh trên bảng hàng (`CN01 · Bếp Quận 1 — 3 dòng · 1,250,000`, gõ mã để nhảy). Đổi chi nhánh → thấy đơn của chi nhánh đó; quay lại → đơn cũ còn nguyên. "Chép đơn này sang…" (hỏi trước khi ghi đè), "Dạng lưới" (hàng × chi nhánh), "Lưu tất cả (n chi nhánh)" → một lệnh batch + in phiếu giao cho cả lô. Lưu trong `localStorage` (`hm_pos_tabs`) như giỏ lẻ, tải lại trang không mất.
- Thanh công cụ sỉ trên ô tìm hàng: **Theo mẫu** (đổ vào các chi nhánh trong cùng tab), **Ảnh · Zalo · Excel** (mở `/b2b-orders/bulk`), **Báo giá / đơn cũ** (nạp dòng, gửi kèm `quoteId`).
- Điện thoại (390): công tắc và dải chi nhánh trong giỏ; nút chính mở bottom sheet "Đơn sỉ" (`MobileSiSheet`) thay màn thanh toán.

### Menu và đường dẫn
- Bỏ mục menu "Đơn sỉ". Mục "Hoá đơn" thành bộ tab **Hoá đơn | Đơn sỉ** (`/orders`, `/b2b-orders` — danh sách, bộ lọc, thao tác hàng loạt giữ nguyên).
- `/pos?mode=si`, Ctrl K "Tạo đơn sỉ", nút tạo đơn ở hồ sơ khách, `/b2b-orders/moi?customerId=…[&date=…]` → mở `/pos` ở Đơn sỉ (giữ `customerId`, `date`, `quoteId`).
- `/b2b-orders/:id/sua` trên máy tính → `/pos?suaDon=:id` (nạp đơn vào một tab, chỉ đơn nháp / mới / đã xác nhận). **Điện thoại vẫn dùng màn sửa cũ.**
- Màn đơn sỉ cũ `donsi/OrderForm.tsx` **còn giữ** cho: sao chép đơn, đơn từ "Ảnh · Zalo · Excel" (`from=bulk`), sửa đơn trên điện thoại. Có tham số lạ khác (vd. `manCu=1`) thì `/b2b-orders/moi` không chuyển hướng — `e2e/b2b.mjs` dùng cách này để kiểm màn cũ.
- Đã xoá `ban-le/PosSi.tsx` (chế độ Đơn sỉ dạng tab cũ) và nút "Chuyển thành đơn sỉ".

### File chính
`src/web/screens/ban-le/`: `useSiOrder.ts` (trạng thái `Cart.si`, dựng payload, lưu, batch, hạn mức, đơn trùng; `useWholesale`, `isSiKey`), `SiPanel.tsx` (công tắc + panel phải), `si-branches.ts` (hàm thuần nhiều chi nhánh, test `test/si-branches.test.ts`), `useSiBranches.ts`, `BranchStrip.tsx`, `SiTools.tsx`, `MobileSiSheet.tsx`; `PosDesk.tsx`, `MobileCart.tsx`, `Pos.tsx`; `donsi/order/model.ts` (`lineBody`, `orderBody`, `batchItem` dùng chung với màn cũ), `donsi/order/Blocked.tsx`; CSS `styles/pos-si-branch.css`, `styles/pos-desk.css`.

### Kiểm thử
- `tsc`, `npm run build`, vitest 1855/1855 (gồm 11 ca `si-branches`) — đạt.
- E2E đã viết lại theo luồng mới: `e2e/pos-don-si.mjs`, `e2e/don-mau.mjs`; cập nhật `e2e/b2b.mjs`, `e2e/sidebar.mjs`, `e2e/khach-si.mjs`. Cập nhật 10/12/2026: **đã chạy lại toàn bộ, tất cả đạt** (lệnh ở `docs/WIP-UX-PC.md`, mỗi bộ một DB mới, chạy `smoke` trước `pos-don-si` / `don-mau`).

### Còn lại / chưa chắc
- Sửa đơn có sẵn trong giỏ: mọi dòng hiện nhãn "sửa tay" (giá lấy theo đơn đã lưu).
- Chiết khấu cả đơn nhập bằng ₫ được quy ra % (bp) khi gửi máy chủ → có thể lệch vài đồng do làm tròn.
- Nút chính giỏ điện thoại chưa ghi số chi nhánh (máy tính có "Lưu tất cả (n chi nhánh)").
- `docs/UI-KIT.md` mục "Giỏ Bán hàng — Đơn sỉ" mô tả các thành phần mới.

## Bổ sung 9/12/2026 (tối): gợi ý giá theo khách / nhóm khách, phiếu 0 đồng, nhập hàng theo thành tiền

Góp ý của anh Mạnh qua Messenger 9/12/2026. Chủ chốt: **% lãi gợi ý đặt được theo nhóm khách, chủ tự điền sau** (để trống = mức chung).

| Góp ý | Đã làm | File chính |
|---|---|---|
| Gợi ý giá trong màn Bán hàng: "lấy giá mua gần nhất của khách và mặt hàng đó; thứ 2 là giá nhập gần nhất × lợi nhuận" | Hàng **chưa có bảng giá sỉ**: giá gợi ý = giá bán lần gần nhất cho **đúng khách đó** (đơn đã chốt, giá > 0); khách chưa mua lần nào → giá nhập gần nhất × (1 + % lãi), làm tròn lên nghìn. Giá gợi ý **tự điền** vào dòng khi thêm hàng (giỏ Bán hàng chế độ Đơn sỉ, màn đơn sỉ cũ, nhập theo mẫu / hàng loạt), nhân viên dùng được không cần quyền sửa giá. Nhãn dưới ô giá: "Giá lần trước (dd/mm)" hoặc "Gợi ý từ giá nhập · lãi 8% nhóm …". Có bảng giá thì bảng giá vẫn thắng | `src/worker/services/pricing.ts` (`suggestFromCostMany`, `suggestMargin`), `src/worker/routes/prices.ts` (`sugView`), `src/web/screens/b2b/OrderLines.tsx` (`sugLabel`) |
| % lãi theo nhóm khách | Cột `customer_groups.suggest_margin_bp` (NULL = mức chung `b2b.suggest_margin_bp`, mặc định 15%). Ô "% lãi gợi ý giá" trong hộp thoại Nhóm khách hàng; chỉ người có `prices.view_cost` thấy / đặt (biết % lãi + giá gợi ý là suy ra giá nhập — A11-02). Khách được tự xếp nhóm thì mức lãi đổi theo; giá đã chốt trên đơn cũ không đổi | `migrations/0095_group_suggest_margin.sql`, `src/worker/routes/customer-groups.ts`, `src/web/screens/khach-hang/Groups.tsx` |
| Cho thành tiền bằng 0 + "để mục nhắc phiếu 0 đồng" | Đơn sỉ: hàng chưa có giá và không gợi ý được → gửi `unitPrice: 0` = **chờ giá**, máy chủ lưu (không tính là sửa giá, không chặn biên lãi). Hàng có bảng giá mà gửi 0 → lấy bảng giá. Mục nhắc **"Đơn sỉ chưa có giá"** ở Tổng quan → `/b2b-orders?noPrice=1` (danh sách lọc đơn còn dòng giá 0, nhãn "Chưa có giá"). API: `GET /b2b/orders?noPrice=1`, mỗi đơn có `noPriceLines`; `GET /dashboard` → `todo.b2bNoPrice { orders, editable }` | `src/worker/services/b2b-orders.ts`, `src/worker/routes/b2b.ts`, `src/worker/routes/dashboard.ts`, `src/web/screens/Dashboard.tsx`, `src/web/screens/donsi/OrderList.tsx` |
| Nhập hàng tính ngược: có số lượng + thành tiền → tự ra đơn giá | Phiếu nhập: cột **Thành tiền** gõ được. Gõ thành tiền → đơn giá = (thành tiền + giảm giá dòng) / số lượng; đổi số lượng / giảm giá thì đơn giá tính lại, **thành tiền giữ đúng số đã gõ** (đơn giá gửi lên có thể lẻ, máy chủ tính `amount = round(SL × đơn giá)`). Gõ đơn giá thì về cách cũ. Mở lại phiếu: đơn giá lấy lại từ thành tiền đã lưu | `src/web/screens/giao-dich/NhapHang.tsx` (`patchLine`, `exactCost`) |
| Đơn sỉ: giá gợi ý trước "Giá chung" (chủ chốt 9/12 tối) | Thứ tự giá sỉ: **bảng giá riêng của khách / nhóm khách (kênh sỉ)** → **giá gợi ý** (lần trước của khách → giá nhập × % lãi) → **Giá chung** (bảng giá cơ bản dùng cho mọi kênh). Ô giá hiện thêm lựa chọn "Giá chung" để chọn lại khi cần (`generalPrice` trong `/prices/quote`, `/prices/quote-batch`). Công tắc `b2b.suggest_before_general` (Cài đặt → Bán hàng & giá; migration bật = 1, tắt = cách cũ: Giá chung trước). Áp cho lập / sửa đơn, nhập theo mẫu, nhập hàng loạt, báo giá, bảng đặt hàng | `src/worker/services/pricing.ts` (`b2bPricesFor`, `b2bUnitPrice`, `isGeneralPrice`), `src/web/screens/donsi/order/PriceCell.tsx`, `src/web/screens/ban-le/price-edit.tsx` |
| Phiếu 0 đồng: sếp điền giá trên máy, kể cả đơn đã giao | Chi tiết đơn sỉ có cảnh báo "Còn N dòng chưa có giá" + nút **Điền giá** (quyền `sales.price_edit`; giá điền sẵn theo gợi ý nếu có). `POST /b2b/orders/:id/set-prices { lines: [{ orderLineId, unitPrice }] }`, chỉ cho dòng đang 0 đồng, đơn chưa huỷ, mọi trạng thái. Đơn **chưa giao**: sửa dòng + tổng đơn. Đơn **đã giao**: hoá đơn gốc giữ nguyên, lập **hoá đơn điều chỉnh tăng** (kind `adjustment`, số lượng dương, nối `original_invoice_id`) cho phần giao − trả → công nợ tăng đúng; dòng đơn ghi `line_total` = giá × (giao − trả) để báo cáo doanh thu đúng. Cần kỳ hiện tại và kỳ hoàn tất đơn còn mở. Dưới giá vốn + biên lãi tối thiểu cần `b2b.approve`. Một batch: `assertStmt` (dòng vẫn 0 đồng, trạng thái đơn không đổi) + audit `b2b_order.set_prices` | `src/worker/routes/b2b.ts`, `src/web/screens/donsi/OrderDetail.tsx` (`SetPriceDialog`) |
| Cột thuế suất ở Bán hàng | Chế độ **Đơn sỉ**: có từ bản gom đơn sỉ 9/12 (thuế cộng thêm trên giá). Chế độ **Thu tiền ngay** (chủ chốt 9/12 tối): thêm cột Thuế GTGT, **giá bán lẻ đã gồm thuế — tổng khách trả không đổi**. ⚠️ **Đã đổi ngày 10/12** (xem mục bên dưới): mặc định 0%, thuế cộng thêm. Mặc định theo mặt hàng, mặt hàng chưa đặt thì theo mức chung (`product.default_vat_bp`); thu ngân đổi được từng dòng. Máy chủ lưu `order_lines.vat_rate_bp` + `vat_amount` = tiền thuế nằm trong giá (tổng × bp / (10000 + bp)) — `POST /pos/orders` nhận `lines[].vatRateBp` (tuỳ chọn). Chưa dùng cho hoá đơn điện tử bán lẻ / phiếu in | `src/worker/routes/pos.ts`, `src/worker/services/b2b-orders.ts` (`vatIncludedOf`), `src/web/screens/ban-le/PosDesk.tsx`, `src/web/styles/pos-desk.css` (`.vat-on`) |

### Giới hạn / chưa làm
- Trả hàng tính dòng "đã trả" theo dòng hoá đơn điều chỉnh có **số lượng âm** (`il.qty_milli < 0`); hoá đơn điều chỉnh tăng giá (số lượng dương) không bị tính là trả.
- Điền giá cho đơn chưa giao không kiểm lại hạn mức công nợ (đơn đã giữ hàng); đơn đã giao thì công nợ tăng theo hoá đơn điều chỉnh. Hoá đơn điện tử điều chỉnh tăng đi qua job `einvoice.adjust` như trả hàng — **cần thử với MISA thật trước khi phát hành**.
- Cột thuế ở "Thu tiền ngay" chỉ có ở màn máy tính (PosDesk); giỏ điện thoại (`MobileCart`) chưa có. Đơn giao từ quầy (`/pos/delivery-orders`) chưa nhận thuế theo dòng.
- Giỏ "Thu tiền ngay" (POS lẻ) không gợi ý giá tự động; dòng gợi ý dưới ô giá vẫn như cũ (Lần trước · Gợi ý từ giá nhập theo % của nhóm khách).
- Chưa có nút "Áp giá gợi ý cho cả phiếu": giá gợi ý đã tự điền khi thêm hàng nên chưa cần.
- ~~Mẫu in phiếu chưa thiết kế lại~~ — hoá đơn bán lẻ đã làm lại ngày 10/12 (xem mục bên dưới).
- Màn nhận hàng theo đơn đặt (`NhanHangPo`) và "Nhập dòng" từ file chưa có ô thành tiền.

### Kiểm thử
- `test/goi-y-gia-nhom.test.ts` (8 ca): % lãi nhóm / mức chung, giá lần trước đứng trước giá nhập, quyền xem / đặt % lãi, đơn 0 đồng + lọc + Tổng quan + hết nhắc sau khi sửa; giá gợi ý trước Giá chung (bật / tắt công tắc, bảng giá nhóm vẫn thắng); điền giá đơn chưa giao; điền giá đơn đã giao có trả hàng → hoá đơn điều chỉnh tăng đúng phần giao − trả, số còn trả được không đổi.
- `test/pos-thue-ban-le.test.ts` (2 ca): thuế chọn tay / theo mặt hàng / mức chung, tiền thuế tách trong giá, tổng không đổi; thuế suất sai → 422.
- `test/helpers.ts` đặt `b2b.suggest_before_general = 0` để các bộ test cũ (dựa vào Giá chung + lô) giữ hành vi cũ.

## Bổ sung 10/12/2026: thuế ở Bán hàng mặc định 0% + cộng thêm, áp thuế cả giỏ, mẫu in, xuất âm

Góp ý của anh Mạnh qua Messenger 10/12/2026 (ảnh giỏ "Thu tiền ngay" chọn 5% mà tổng vẫn 70,000 → "thiếu thuế xuất"). Chủ chốt: **cộng thêm thuế** (bỏ cách "giá đã gồm thuế" chốt tối 9/12); "xuất âm" **làm rõ trên giao diện** (cơ chế bán âm đã có từ v1.4.1).

| Góp ý | Đã làm | File chính |
|---|---|---|
| "Thuế suất ở mục bán hàng để mặc định 0%" | Giỏ **Thu tiền ngay**: mỗi dòng mặc định **0%**, không lấy thuế của mặt hàng nữa. `POST /pos/orders`: `lines[].vatRateBp` bỏ trống = 0 (trước đây = thuế mặt hàng / `product.default_vat_bp`). Đơn từ điện thoại / đơn offline cũ không gửi thuế → 0% | `src/worker/routes/pos.ts`, `src/web/screens/ban-le/PosDesk.tsx` |
| "Thiếu thuế xuất" | Thuế **cộng thêm** vào tổng: tiền thuế dòng = round((thành tiền dòng − giảm giá dòng − phần giảm giá cả đơn) × bp / 10000); giảm giá cả đơn chia theo tỉ lệ như cũ (làm tròn xuống, dòng cuối nhận dư). Khuyến mãi / voucher / điểm trừ **sau** thuế (không đổi tiền thuế), thu khác không chịu thuế. `order_lines.line_total` **gồm** tiền thuế, `vat_amount` = tiền thuế cộng thêm → trả hàng / đổi điểm / chốt chặn số tiền trả tự hoàn cả thuế theo tỉ lệ. `orders.subtotal` vẫn là tiền hàng chưa thuế, `orders.total` = tiền hàng − giảm giá + thuế + thu khác. Giỏ tính y hệt (`posVat`) → thu đủ tiền mặt / QR / ghi nợ không lệch; panel phải có dòng **Thuế GTGT** (nhiều mức thì tách từng mức), hộp thanh toán (máy tính + điện thoại) có "Tiền hàng" + "Thuế GTGT x%" | `src/worker/routes/pos.ts`, `src/web/screens/ban-le/pos-vat.ts`, `src/web/screens/Pos.tsx`, `Checkout.tsx`, `MobileCheckout.tsx` |
| "Thêm cái để toàn hàng hoá" (bấm từng dòng mất thời gian) | Đầu cột **Thuế GTGT** trong bảng giỏ là ô chọn: chọn 0% / 5% / 8% / 10% / KCT / KKK → áp cho **tất cả dòng** (cả Thu tiền ngay lẫn Đơn sỉ — Đơn sỉ áp cho chi nhánh đang mở). Từng dòng vẫn đổi riêng được | `PosDesk.tsx` (`VatAll`), `Pos.tsx` (`setVatAll`), `SiPanel.tsx`, `styles/pos-desk.css` (`.pk-vatall`) |
| "Biểu mẫu in" | Hoá đơn bán lẻ (khổ 80mm) làm lại: đầu phiếu tên / địa chỉ / hotline cửa hàng (`GET /shop-info`, nay thu ngân cũng đọc được — **không** kèm tài khoản ngân hàng), số + ngày, khách, thu ngân / người bán; bảng **Mặt hàng · SL · Đ.giá · T.tiền** (ghi chú dòng, nhãn "VAT 5%"), tổng: Tiền hàng, Giảm giá (kèm khuyến mãi), **Thuế GTGT theo mức**, Thu khác, TỔNG CỘNG, tiền khách đưa + tiền thừa (in lại cũng tính được tiền thừa), công nợ + QR như cũ | `src/web/components/Receipt.tsx`, `src/web/styles/app.css` (`.rc-*`), `src/worker/routes/shop-info.ts` |
| "Có cho xuất âm ko / thêm phần xuất âm" | Bán âm **đã có** từ v1.4.0 (`stock.allow_negative`, mặc định bật — `docs/BAN-AM.md`). Làm rõ: gợi ý tìm hàng và ô hàng hiện "tồn 0 kg · **bán âm được**" (màu cảnh báo) khi hết tồn; Cài đặt tắt thì "· hết hàng". Dòng giỏ vẫn "vượt tồn — sẽ ghi tồn âm" | `PosDesk.tsx` (`StockMeta`) |

### Giới hạn / chưa làm
- Giỏ điện thoại (`MobileCart`) chưa có cột thuế → bán từ điện thoại luôn 0%.
- **Giao hàng (F10)** từ quầy, **Đổi hàng**, **Sửa hoá đơn** chưa nhận thuế theo dòng (dòng mới 0%). Bấm Giao hàng khi giỏ có thuế → toast nhắc.
- Dòng phiếu trả hàng không ghi `vat_amount` riêng (tiền hoàn đã gồm thuế theo tỉ lệ).
- Hoá đơn điện tử bán lẻ chưa gửi thuế theo dòng của đơn POS.
- Thuế ở chế độ **Đơn sỉ** giữ như cũ (mặc định thuế mặt hàng, 5% khi chưa đặt) vì đi theo hoá đơn MISA; nếu khách muốn 0% cả ở Đơn sỉ thì đổi `useSiOrder.ts` (`vatRateBp: ... ?? 500`).
- **Trước khi phát hành:** đơn bán lẻ cũ (9/12–10/12, v1.4.1) lưu `vat_amount` = thuế nằm trong giá; đơn mới lưu thuế cộng thêm. Không có báo cáo nào đọc `order_lines.vat_amount` của đơn POS nên không cần chuyển dữ liệu.

### Kiểm thử
- `test/pos-thue-ban-le.test.ts` (3 ca, viết lại): mặc định 0% kể cả mặt hàng có thuế; 8% cộng thêm, trả thiếu → 422 kèm tổng đúng; giảm giá dòng + giảm giá cả đơn chia tỉ lệ rồi tính thuế; trả hàng hoàn cả thuế; thuế suất sai → 422. `test/pos-vat.test.ts` (4 ca): hàm giỏ cho đúng số như máy chủ. `test/message-templates.test.ts`: thu ngân đọc được `/shop-info`, không thấy ngân hàng.
- vitest đầy đủ 1866/1866 (sau khi sửa ca shop-info), `tsc`, `npm run build` — đạt.
- Ảnh tự rà (1440 + 390, DB local mới; `docs/screenshots/pos-thue-cong-them-1440.png`, `hoa-don-ban-le-in.png`, `hoa-don-ban-le-390.png`): giỏ 0% → áp 5% cả giỏ: 248,000 + thuế 12,400 = 260,400; phiếu in có dòng Thuế GTGT 5%; gợi ý "tồn 0 kg · bán âm được".
- **E2E 10/12/2026: chạy đủ 32 bộ, tất cả đạt** (gồm các bộ trước đó còn nợ: `pos-don-si`, `don-mau`, `pos-kv`, `pos-kv-b`, `khach-si`, `sidebar`, `in-hang-loat`, `smoke`, `bulk-*`, `hr`, `settings`). Lỗi thật tìm ra: ở màn 1280px cột **Giảm giá theo dòng** bị ẩn khi bật cột thuế (từ PR #110) → đã sửa CSS `pos-desk.css`, ô giảm giá và tiêu đề "Thuế GTGT" hiện đủ. Các sửa còn lại là cập nhật test cũ theo luồng 9/12 (`manCu=1` cho màn Đơn sỉ cũ, tắt `b2b.suggest_before_general` trong bộ bulk, menu mobile không còn "Đơn sỉ", chờ toast tắt).
- Lưu ý môi trường E2E: bộ `hr` cần `ATTENDANCE_QR_SECRET` trong `dist/huu_manh_erp/.dev.vars`; `e2e/settings.mjs` ghi đè `.dev.vars` (đổi BOOTSTRAP_TOKEN) nên chạy **cuối cùng**; chạy song song tối đa 2 bộ để workerd không ăn hết RAM.

## Bổ sung 11/12/2026: bỏ hạn mức công nợ

Khách thấy luồng duyệt công nợ quá rườm rà. Chủ chốt: **vẫn cho ghi nợ, bỏ hạn mức**, bỏ chặn cả nợ quá hạn (chỉ nhắc), bỏ ngưỡng duyệt ghi nợ ở quầy, **giữ kỳ hạn nợ** nhưng bỏ duyệt.

### Hành vi
- Đơn sỉ (Bán hàng → Đơn sỉ, màn Đơn sỉ cũ, chốt báo giá, nhập hàng loạt, đơn lặp tự động, website B2B): không còn 409 `credit_blocked`, không tạo phiếu `order.credit_override`; lưu là giữ hàng ngay (nếu đủ tồn). Lô nhập hàng loạt luôn `created`.
- Ghi nợ tại quầy: chỉ cần bật `pos.retail_credit_enabled` và chọn khách; không cần hạn mức, không cần quản lý duyệt.
- Khách hàng: bỏ ô "Hạn mức nợ", "Còn được nợ", thanh % đã dùng, bộ lọc "Vượt hạn mức". Nút "Đổi hạn mức" → "Đổi kỳ hạn nợ" (quyền `b2b.write`, lưu ngay). Nhận diện khách sỉ: ≥ 2 chi nhánh hoặc có MST.
- Công nợ, Tổng quan, Excel: bỏ cột hạn mức / % đã dùng / vượt hạn mức; giữ dư nợ, quá hạn, tuổi nợ, nhắc nợ.
- Tham số bỏ: `approval.pos_credit_vnd`, `pos.retail_credit_default_limit`, `b2b.new_credit_limit_max_vnd`, `b2b.new_payment_terms_max_days`. Quyền bỏ: `b2b.credit_override`.
- DB giữ cột `customers.credit_limit`, `orders.credit_override_approval_id`, `import_batches.approval_id` (dữ liệu cũ, code không đọc/ghi; khách mới ghi 0).

### Migration 0096 — báo chủ trước khi phát hành
- Phiếu duyệt công nợ đang chờ (`order.credit_override`, `customer.credit_change`, `order.credit`) chuyển **Từ chối** với ghi chú "Bỏ hạn mức công nợ (11/12/2026)".
- Lô nhập hàng loạt đang "Chờ duyệt" → "Đã tạo". **Đơn đang ở "Mới" vì từng bị chặn cần bấm "Giữ hàng" lại.**
- Xoá 4 tham số trên. Mọi thay đổi có dòng `audit_log`.

### Kiểm thử
- `test/bo-han-muc.test.ts` (mới) + sửa các test cũ kiểm chặn/duyệt hạn mức thành kiểm hành vi mới.
- vitest toàn bộ đạt (1.856 test). E2E 11/12/2026 đạt 15 bộ liên quan: `smoke`, `b2b`, `pos-don-si`, `pos-kv-b`, `khach-hang`, `khach-si`, `bulk-batch`, `bulk-chat`, `bulk-image`, `gaps2`, `po`, `d4`, `don-mau`, `shop-b2b`, `settings` (mỗi bộ một DB mới, chạy `smoke` trước trên cùng DB; `d4`/`shop-b2b` cần thêm worker shop dùng chung DB với `APP_ENV=dev` trong `dist-shop/huu_manh_shop/.dev.vars`; ERP cần `AI_MOCK=1` khi không có token Cloudflare).
- Đã chụp và rà ảnh 1440 + 390: giỏ Bán hàng ở Đơn sỉ (khách có nợ quá hạn — chỉ nhắc, nút Lưu & giữ hàng bấm được), hồ sơ khách (tab Công nợ, hộp Đổi kỳ hạn nợ), Công nợ, Tổng quan.

## Bổ sung 11/12/2026 (tối): làm lại toàn bộ mẫu in

Chủ chốt: **khổ A4 kiểu A — đen trắng, bảng kẻ ô đủ đường**; **giấy nhiệt 80mm và 58mm** (chọn trong Cài đặt); phiếu giao sỉ **A4, 1 bản**; đầu phiếu có **logo, tên hộ kinh doanh + MST, số tài khoản ngân hàng** (in cạnh QR ở chứng từ còn nợ), **dòng chân phiếu tuỳ chỉnh**.

### Cài đặt → In ấn (migration 0097)
| Khoá | Mặc định | Ý nghĩa |
|---|---|---|
| ~~`print.receipt_paper`~~ | `80` | **Thôi dùng từ 12/12/2026** (mọi mẫu in khổ A4). Khoá còn trong DB, ẩn khỏi Cài đặt (`RETIRED_KEYS` trong `settings-registry.ts`). |
| `print.footer_note` | "Cảm ơn quý khách, hẹn gặp lại!" | Dòng chân phiếu — chỉ in trên chứng từ gửi khách (hoá đơn, báo giá, phiếu giao, bảng kê) |
| `print.show_bank` | `1` | In số tài khoản (`payment.bank_*`) + QR khi chứng từ còn nợ |
| `print.show_signatures` | `1` | In ô ký tên |
| Logo | — | Cài đặt → In ấn → "Logo trên phiếu in": PNG/JPG ≤ 300KB, lưu R2 `print/logo` (`PUT/DELETE /api/v1/print/logo`, quyền `settings.manage`) |

Tên hộ KD / MST / địa chỉ / hotline lấy từ `shop.legal_name`, `shop.tax_code`, `stores` (tên, địa chỉ chi nhánh) rồi `shop.*`. Mọi màn in đọc chung `GET /api/v1/print/profile` (mọi vai trò có in chứng từ).

### Các mẫu
- **Máy chủ (PDF, pdf-lib)** dùng chung `src/worker/services/pdf-kit.ts` (`PdfWriter`: đầu phiếu, bảng kẻ ô lặp tiêu đề khi sang trang, khối thanh toán QR + tổng, số tiền bằng chữ `lib/doc-so.ts`, ô ký, chân trang "In lúc … · Trang x/y"): hoá đơn sỉ (QR SePay; không bật SePay mà có số tài khoản + còn nợ → VietQR nội dung = số hoá đơn), báo giá (cache R2 theo phiên bản mẫu `quotes/<mã>-m2.pdf`), phiếu giao có giá / không giá (in hàng loạt), đơn đặt hàng NCC, phiếu nhập kho, bảng kê công nợ tháng (QR + số tài khoản khi còn nợ), tuổi nợ, lãi lỗ, phiếu lương (giá vốn / lương vẫn theo quyền như cũ).
- **Trình duyệt** dùng `src/web/components/print-kit.tsx`: hoá đơn bán lẻ + phiếu giao từ quầy (giấy nhiệt, mỗi mặt hàng 2 dòng), báo cáo cuối ngày / bàn giao ca / phiếu thu chi (nút "In A4" + "In 80mm|58mm"), phiếu soạn gộp + phiếu giao chi tiết (Giao hàng sỉ, cửa sổ A4), phiếu soạn đơn online, tiêu đề in các báo cáo danh sách, tem cân (50×30 / 72×22 / A4).
- Giấy nhiệt: Chrome không nhận `@page { size: 80mm auto }` → đo chiều cao khối in rồi đặt `size: 80mm <h>mm` (một trang liền, không thừa giấy); khối in được chép vào `#pk-print-root` ngay dưới `<body>` để không bị khung ứng dụng che hoặc kéo dài nhiều trang.

### Kiểm thử
- `test/mau-in.test.ts` (mới): số tiền bằng chữ; `/print/profile` (thu ngân đọc được, ẩn tài khoản khi tắt); logo chỉ chủ tải, chỉ PNG/JPG, có audit. vitest toàn bộ đạt.
- Đã xuất PDF và tự rà: hoá đơn sỉ (QR + tài khoản), báo giá, phiếu giao có / không giá, đơn đặt hàng NCC, phiếu nhập, bảng kê tháng, tuổi nợ, phiếu lương; hoá đơn bán lẻ 80/58mm (màn 1440 + 390 và bản in), phiếu thu A4, báo cáo cuối ngày A4 + 58mm, bàn giao ca A4 + 58mm, phiếu soạn gộp, tem 50×30; Cài đặt → In ấn ở 1440 + 390.

## Bổ sung 12/12/2026: một dòng thuế GTGT + ghi chú dưới ô tổng ở các mẫu in (PR #114 đã gộp)

Góp ý: phiếu giao in "Cộng tiền hàng 126,000 → Tổng cộng 132,300" mà không có dòng thuế, khách không biết 6,300 là gì. Chủ chốt: **dòng tổng phải ghi rõ đã gồm thuế; chỉ in một dòng "Thuế GTGT: số tiền" cho cả đơn, không ghi %** (lúc đầu định ghi %, đổi lại vì thuế suất tuỳ khách).

- **Một dòng `Thuế GTGT` cho cả đơn** (gộp mọi mức, **không ghi thuế suất** — mỗi khách có thể một mức) ngay trên dòng tổng, và **ghi chú dưới ô tổng** (chữ nhỏ, căn phải): `(Tổng cộng đã bao gồm thuế GTGT)`; hoá đơn / báo giá dùng đúng tên dòng tổng `Tổng thanh toán`. Không có tiền thuế (> 0) thì không in dòng thuế lẫn ghi chú. Hàm `totalVatNote` (`src/worker/services/pdf.ts`), vẽ ở `PdfWriter.payBlock` (`pdf-kit.ts`, tham số thứ 3).
- **Áp dụng:** phiếu giao hàng sỉ (có giá), hoá đơn bán hàng, báo giá có thuế theo dòng, hoá đơn bán lẻ giấy nhiệt (`Receipt.tsx`, dưới "TỔNG CỘNG" khi có thuế), và **"In phiếu giao" ở màn chi tiết phiếu giao** (`src/web/screens/donsi/Delivery.tsx`, bản có giá: trước đây chỉ in "Cộng tiền hàng"; nay thêm `Thuế GTGT`, `Tổng cộng`, ghi chú, số tiền bằng chữ theo tổng đã gồm thuế; thuế tính theo số lượng giao thực tế × thuế suất dòng đơn, gộp một dòng). `printA4Window` (`print-kit.tsx`) có thêm tham số `vatNote`. Đã chụp bản in thật bằng cách gọi `printA4Window` trong Chromium: đơn có thuế ra 3 dòng + ghi chú, đơn không thuế giữ nguyên.
- **Phiếu giao** trước đây không in thuế: nay thêm dòng `Thuế GTGT` (cộng `order_lines.vat_amount`; tổng đơn = tiền hàng + thuế). Bản không in giá vẫn không có phần tổng.
- **Không đổi:** đơn đặt hàng NCC (không có dữ liệu thuế), bảng kê công nợ (chỉ "Còn phải thu"), phiếu thu chi, báo cáo cuối ngày.
- Test: `test/ghi-chu-thue-in.test.ts`; đã xuất PDF phiếu giao và hoá đơn (hàng thuế 5% + 8%) và tự xem: 31,000 + 2,030 = 33,030, ghi chú đúng. Chưa chạy lại E2E; chưa xem ảnh bản giấy nhiệt sau thay đổi.
- **Còn để nguyên:** cột `Thuế` (5% / 8% theo từng dòng hàng) trong bảng hàng của hoá đơn và báo giá; màn chi tiết đơn và tin nhắn Zalo vẫn gom thuế theo mức. Khách đang được hỏi lại về việc gắn thuế theo khách (một mức cho cả đơn) — chưa làm.

## Bổ sung 12/12/2026 (chiều): thuế GTGT theo loại khách (migration 0098, PR #115 đã gộp)

Khách góp ý: *"cái thuế này là cái tổng lúc nhập đấy — e phải nối theo MST — cty là KKKNT = 0%, HKD là 5%, cá nhân 5%"*.
Chủ chốt bốn điểm sau:
- Thêm ô "Loại khách (thuế)".
- Áp dụng cho cả đơn sỉ và bán lẻ; riêng bán lẻ bật/tắt được trong Cài đặt.
- Khoá theo khách.
- Phiếu in ghi "Thuế GTGT x%" theo đúng phân loại.

### Hành vi
- **Hồ sơ khách** có ô "Loại khách (thuế)": Công ty / HTX, Hộ kinh doanh, Cá nhân (`customers.tax_type`).
  - Khách mới: loại khách được tự đoán. Tên có "Công ty / Cty / TNHH / Cổ phần / HTX / Hợp tác xã" → Công ty. Có MST → Hộ kinh doanh. Còn lại → Cá nhân.
  - Khách cũ: migration 0098 điền theo cùng quy tắc. **Chủ nên rà lại danh sách khách trước khi phát hành.**
- **Mức thuế:** Công ty → **KKKNT** (mã -2, tiền thuế 0; hoá đơn MISA ghi "KKKNT"). Hộ kinh doanh và Cá nhân → **5%**.
- **Khoá theo khách:** cả đơn một mức. Máy chủ bỏ qua thuế máy khách gửi lên và thuế suất riêng của mặt hàng. Giỏ hàng bỏ ô thuế từng dòng, bỏ nút "áp thuế cả giỏ", chỉ hiện mức theo khách. Muốn đổi thì sửa loại khách trong hồ sơ.
- **Phạm vi:**
  - Đơn sỉ (giỏ Bán hàng chế độ Đơn sỉ, màn Đơn sỉ, nhập hàng loạt, đơn lặp), báo giá, website B2B. Theo tham số `b2b.vat_by_customer`, mặc định bật.
  - Bán lẻ "Thu tiền ngay" theo tham số `pos.vat_by_customer`, mặc định bật. Khách lẻ không chọn tên tính là Cá nhân (5%). Tắt thì về như 10/12: thuế theo dòng, mặc định 0%.
  - Cả hai tham số nằm ở Cài đặt → Bán hàng & giá.
- **Mẫu in** (phiếu giao, hoá đơn, báo giá, phiếu giao A4, giấy nhiệt): một dòng thuế ghi thuế suất.
  - "Thuế GTGT 5%", ghi chú "(Tổng cộng đã bao gồm thuế GTGT)".
  - Công ty: dòng "Thuế GTGT KKKNT", số tiền 0, ghi chú "(Không kê khai, tính nộp thuế GTGT)".
  - Đơn cũ nhiều mức thuế vẫn in "Thuế GTGT" không kèm %, như bản sáng 12/12.
- Đơn và hoá đơn đã lập không đổi. Sửa đơn hoặc lập đơn mới thì tính theo loại khách hiện tại.

### Kiểm thử
- `test/thue-theo-khach.test.ts` kiểm tra quy tắc, hồ sơ khách, đơn sỉ (công ty, hộ kinh doanh, cá nhân), báo giá, tra giá, tắt tham số, và `/pos-vat-mode`.
- Bộ test cũ (viết cho thuế theo dòng) chạy với hai tham số tắt. Xem `test/apply-migrations.ts`.

## Bổ sung 12/12/2026 (tối): mẫu in chỉ còn khổ A4, bỏ hẳn giấy nhiệt 80/58mm
- Chủ chốt: mọi mẫu in đều A4, không giữ giấy nhiệt làm lựa chọn phụ.
- **Hoá đơn bán lẻ / phiếu trả hàng** (`Receipt.tsx`): mẫu A4 kiểu A như hoá đơn sỉ — đầu phiếu (Số, Ngày), khách / thu ngân / người bán, bảng hàng kẻ ô STT | Tên hàng | ĐVT | SL | Đơn giá | Thuế | Thành tiền (ghi chú dòng in nghiêng dưới tên), ô Thanh toán + bảng tổng (Tiền hàng, Giảm giá + "trong đó", Thuế GTGT 5% / KKKNT, thu khác, TỔNG CỘNG), số tiền bằng chữ, còn nợ + hạn trả + QR trả nợ + số tài khoản, ký tên, chân phiếu. Trên màn hình hiện như tờ A4 thu nhỏ (đọc được ở 390px, bảng cuộn ngang khi cần); nút "In hoá đơn". Ảnh chia sẻ Zalo giữ nguyên.
- **Phiếu giao tại quầy** (`PosDeliverySheet.tsx`): A4 — người nhận, SĐT, địa chỉ, người giao, bảng hàng, tổng đơn / đã trả trước / THU HỘ + bằng chữ, mã vạch + link tra cứu, ký Người giao / Người nhận. Nút "In phiếu giao".
- **Báo cáo cuối ngày, phiếu bàn giao ca, phiếu thu/chi**: còn một nút "In" (A4).
- Cài đặt → In ấn: bỏ ô "Khổ giấy in nhiệt"; ô xem trước đầu phiếu là đầu phiếu A4 thu nhỏ. Không cần migration.
- Code: `print-kit.tsx` thêm `A4Sheet`, `A4Lines`, `TotTable`; bỏ `ThermalHead`, `thermalOf`, đo chiều cao giấy nhiệt. `GET /print/profile` không còn trường `paper`.
- E2E: selector bền `data-testid` `receipt-code`, `receipt-total`, `slip-code`, `slip-cod`, `slip-discount`; `pos-kv` kỳ vọng tổng tab 2 = 68.250 (khách lẻ chịu 5% theo `pos.vat_by_customer` mặc định).

## Bổ sung 13/12/2026: rút gọn mẫu in Hoá đơn bán hàng & chuyển Mã phiếu xuống dưới tiêu đề
- Góp ý khách 13/12/2026 trên `src/web/components/Receipt.tsx`:
  - Chuyển **Mã phiếu** và **Ngày** xuống căn giữa ngay dưới tiêu đề `HOÁ ĐƠN BÁN HÀNG` / `PHIẾU TRẢ HÀNG` (`Mã phiếu: <mã> · Ngày: <dd/mm/yyyy HH:mm>`), bỏ góc phải đầu phiếu.
  - Xoá dòng **Thu ngân** (và **Người bán**) — chỉ giữ dòng `Khách hàng`.
  - Xoá dòng ghi chú nghiêng dưới bảng hàng (`Đơn giá chưa gồm thuế GTGT; thuế cộng ở dòng …`); giữ nguyên ghi chú `(Tổng cộng đã bao gồm thuế GTGT)` dưới bảng tổng.
  - Xoá khối **Thanh toán** bên trái bảng tổng (bảng tổng vẫn căn phải 44%).
  - Tạm xoá khối **CÒN NỢ / Hạn trả** và **mã QR trả nợ** phía dưới `Số tiền bằng chữ`.
- E2E cập nhật theo mẫu mới: `e2e/smoke.mjs`, `e2e/pos-kv-b.mjs`, `e2e/pos-don-si.mjs` (lưu ý: chưa chạy E2E trên máy này vì chưa cài Node/Playwright; cần chạy lại trên CI/môi trường có Node trước khi phát hành).

## Bổ sung 13/12/2026 (chiều): gộp Bán lẻ + Đơn sỉ thành 1 luồng bán hàng 1 bước (migration 0099, PR #119, #120, #121)

Phản hồi anh Hữu Mạnh 13/12/2026: *"không phân biệt sỉ hay lẻ nữa — 1 thôi. Soạn là vật lý, còn giấy tờ chỉ là tổng hợp lại"*. Chủ chốt: **bỏ hẳn phân tách Sỉ/Lẻ và bỏ các bước xác nhận soạn / giao trên phần mềm**, mọi đơn bán hoàn tất ngay 1 bước, in hoá đơn A4 gọn.

### Hành vi
- **Bán hàng (`/pos`):**
  - Vào `/pos` **không còn bị chặn bởi màn Mở ca**; thanh trên hiện chip `Chưa mở ca · Mở ca ▾`. Thu **Tiền mặt** mới yêu cầu mở ca; **Chuyển khoản / QR / Ghi nợ / 0đ chờ giá** chốt ngay (`shift_id = NULL`).
  - Xoá công tắc `Thu tiền ngay | Đơn sỉ (giao sau)` (`SiSwitch`), phím tắt `Alt+S`, tự chuyển đơn sỉ khi chọn khách (`useWholesale`), nút "Chuyển thành đơn sỉ".
  - Báo giá gộp `POST /prices/quote-batch` (`unified: true`): ưu tiên bảng giá riêng của khách (`pos`/`b2b`/`all`) → giá gợi ý (lần trước của khách → giá nhập × % lãi nhóm) → Giá chung. Hàng chưa có giá hiển thị `chờ giá 0đ` và vẫn hoàn tất đơn được.
  - Giữ đầy đủ công cụ mạnh ngay trong giỏ 1 luồng: thanh **Nhập nhanh** (`Theo mẫu`, `Ảnh · Zalo · Excel`, `Báo giá / đơn cũ`), dải chi nhánh (`BranchStrip`), `Chép đơn này sang…`, `Dạng lưới` (`BranchMatrix`).
  - Nhiều chi nhánh trong 1 tab (≥ 2 chi nhánh có hàng): chốt 1 lượt qua `POST /pos/orders/batch` (Ghi nợ / Chuyển khoản / Tiền mặt), hiện bảng kết quả kèm nút **`In tất cả N hoá đơn A4`** (`POST /orders/print`).
  - `SheetMode` (Ảnh bảng / Excel) bàn giao kết quả về `/pos?from=bulk`; `ChatMode` (tin nhắn Zalo) chốt 1 bước qua `POST /pos/orders/batch`; `Nguon` (Sao chép đơn) nạp trực tiếp từ `GET /orders`.
- **Hoá đơn (`/orders`) & Điều hướng:**
  - Sidebar ẩn **Đơn sỉ** (`/b2b-orders`) và **Soạn & giao** (`/deliveries`), bỏ bộ tab `Hoá đơn | Đơn sỉ` (route cũ vẫn mở được theo URL trực tiếp để tra cứu dữ liệu đơn sỉ cũ).
  - Màn `Hoá đơn` (`/orders`) là nơi quản lý chung: lọc `Còn nợ / Quá hạn / Đã thu đủ` (`payment`), lọc `Chờ giá (0đ)` (`noPrice=1`), hiện chi nhánh dưới tên khách, chọn nhiều để **`In hoá đơn A4 (N)`** (`POST /orders/print`).
  - Chi tiết đơn hỗ trợ **`Điền giá`** (`POST /orders/:id/set-prices`), **`Thu nợ`** (`PosDebtSheet` chọn sẵn khách), và **`Xuất HĐĐT`** theo yêu cầu (`POST /orders/:id/issue-invoice` — dùng cột mới `invoices.paid_at_sale` để đơn đã thu không tạo nợ ảo).
  - Tổng quan: mục nhắc `Đơn chưa có giá` trỏ về `/orders?noPrice=1`; ẩn nhắc `Đơn sỉ cần giao` khi số lượng bằng 0.
- **Migration `0099_ban_hang_mot_luong.sql`:** thêm cột `invoices.paid_at_sale INTEGER NOT NULL DEFAULT 0`; đặt `po.allow_short_confirm = '0'` trên production. Không xoá bảng / route B2B cũ.

### Kiểm thử
- `test/ban-hang-mot-luong.test.ts`: kiểm bán không cần mở ca (ghi nợ/chuyển khoản qua, tiền mặt chặn `no_open_shift`), `quote-batch unified`, tạo & điền giá đơn 0đ, `POST /pos/orders/batch` (3 chi nhánh + idempotent), `POST /orders/print` (PDF nhiều trang), lọc `/orders`, và `POST /orders/:id/issue-invoice` (đơn trả ngay không tạo nợ ảo + đơn ghi nợ 1 phần nâng cấp giữ đúng số nợ).
- E2E cập nhật & đã chạy xanh trên GitHub Actions (`.github/workflows/e2e.yml`): `e2e/sidebar.mjs`, `e2e/pos-don-si.mjs`, `e2e/don-mau.mjs`, `e2e/in-hang-loat.mjs`, `e2e/smoke.mjs`, `e2e/pos-kv.mjs`, `e2e/pos-kv-b.mjs`, `e2e/b2b.mjs`.

## Bổ sung 13/12/2026 (tối): nhập & cập nhật Số dư nợ đầu kỳ 2 chiều cho Khách hàng (PR #123, #124)

Phản hồi khách khi chuyển đổi số từ sổ Excel: cần nhập **số dư nợ đầu kỳ** trực tiếp khi tạo khách thủ công và cập nhật được cho khách có sẵn, theo quy ước **âm (`< 0`) = khách đang nợ cửa hàng**, **dương (`> 0`) = cửa hàng đang nợ khách (dư có)**.

### Hành vi & kiến trúc (không cần migration DB mới)
- **Lưu trữ sổ cái:**
  - `amount < 0` (khách nợ cửa hàng) → `invoices(kind='sale', is_opening=1, order_id=NULL, einvoice_status='not_required')`; chặn phát hành HĐĐT (`422 opening_no_einvoice`) và loại khỏi doanh thu lịch sử khách.
  - `amount > 0` (cửa hàng nợ khách / dư có) → `debt_adjustments(type='opening_balance', partner_type='customer', status='posted')`; không tạo phiếu quỹ ảo, không tính vào P&L; hợp nhất vào `customerCreditSql` / `DEBT_CTE` / `customerDebtStatus` / `creditMap` để cấn trừ vào hoá đơn mới (`return_credit`) hoặc hoàn trả tiền (`direction='out'`).
- **API:** mở rộng `POST /customers` (`openingDebt`), bổ sung `GET/POST/PATCH/DELETE /customers/:id/opening-debt` (hỗ trợ sửa cùng chiều, đổi chiều âm ↔ dương nguyên tử, và huỷ kèm lý do khi chưa khoá đầu kỳ và chưa phát sinh thu/hoàn/cấn trừ); trả `isOpening` ở `GET /invoices` và `GET /pos/customers/:id/debts`; tách `docType = 'opening_balance_receivable'` trên sao kê.
- **Giao diện (Astryx):**
  - `ThemKhachDialog` & `SuaKhachDialog`: thêm 1 ô `MoneyBox(allowNegative)` **Số dư nợ đầu kỳ** (chỉ hiện với quyền `debt.write` khi chưa khoá đầu kỳ), dòng chú thích tự diễn giải theo dấu, chỉ mở Ngày chốt / Hạn trả / Ghi chú khi nhập khác 0.
  - `CustomerDetail` & `KhachHang.tsx`: hiển thị rõ **Dư có** khi `balance < 0` (không ẩn sau màn "Khách chưa có nợ"), bổ sung nút **Số dư đầu kỳ**, **Hoàn tiền**, **Cấn vào hoá đơn**, huy hiệu **`Đầu kỳ`** / **`Dư có đầu kỳ`**, và nút **Sửa / Huỷ** inline khi chưa thanh toán.
  - Đồng bộ huy hiệu **`Đầu kỳ`** trên `PosDebtSheet`, `Invoices.tsx`, và nhãn sao kê trên `Debts.tsx` / `DebtsOld.tsx`.

### Kiểm thử
- Unit test: `test/opening-debt.test.ts` (đủ 2 chiều âm/dương, hoàn tiền & cấn trừ dư có, sửa/đổi dấu/huỷ cho khách cũ, chặn sửa sau khi thu/hoàn, chặn HĐĐT, phân quyền, khoá đầu kỳ).
- Playwright E2E: `e2e/no-dau-ky.mjs` & `e2e/khach-hang.mjs` chạy trên `.github/workflows/e2e.yml`.


