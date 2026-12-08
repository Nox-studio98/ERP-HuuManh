# Góp ý khách 8/12/2026 — 11 mục (nhánh `ccr-1c3e028f-qcg7fr`)

Chủ đã chốt phương án trong phiên (8/12/2026). Mỗi phần làm ở một worktree riêng rồi gộp vào nhánh.

| # | Góp ý | Đã làm | File chính |
|---|---|---|---|
| 1 | Tồn âm không tạo được đơn | Công tắc `stock.allow_negative` (mặc định **bật**), áp cả POS lẫn đơn sỉ. Phần thiếu ghi vào **lô âm** (`lots.is_deficit=1`), giá vốn tạm = bình quân → giá nhập gần nhất → 0. Hàng về tự bù lô âm, chênh lệch giá vốn vào dòng "Chênh lệch giá mua" trên lãi lỗ. Chi tiết + quyết định thiết kế: `docs/BAN-AM.md` | `migrations/0091_ban_am.sql`, `src/worker/services/stock.ts`, `test/ban-am.test.ts` |
| 2 | Tìm hàng phân biệt hoa/thường | Cột `name_fold` (chữ thường, bỏ dấu, đ→d) cho `products` và `customers`, tự tính bằng trigger SQL, tìm bằng `name_fold LIKE`. Gõ "dau" ra "Đậu" | `migrations/0090_name_fold_vat_kkk.sql`, `src/worker/lib/fold.ts` |
| 3–4 | Đơn mẫu hay đặt; chọn mã chi nhánh, nhập 1 lần ~10 chi nhánh | Đơn mẫu theo khách (`order_templates`), quản lý ở hồ sơ khách (tab "Đơn mẫu") và trên màn tạo đơn sỉ. Nút "Theo mẫu": chọn mẫu + nhiều chi nhánh (gõ "CN01" Enter), **lưới hàng × chi nhánh** gõ như bảng tính; ô trống tự bỏ, chi nhánh không đặt gì bỏ qua | `migrations/0093_order_templates.sql`, `src/worker/routes/order-templates.ts`, `src/web/screens/donsi/order/{DatTheoMau,BranchMatrix,MauBar,TemplateManager}.tsx`, `e2e/don-mau.mjs` |
| 5 | In hàng loạt cho từng chi nhánh | Một PDF nhiều trang: phiếu giao (`POST /b2b/print/delivery-notes`) và hoá đơn (`POST /invoices/print`). Nút ở danh sách đơn sỉ, danh sách hoá đơn, chi tiết đơn, và toast sau "Lưu tất cả". Bản "có giá" chỉ khi có quyền xem giá bán | `src/worker/services/pdf.ts`, `e2e/in-hang-loat.mjs` |
| 6–7 | Bán lẻ không có công nợ, gộp sỉ/lẻ; bỏ nhập theo bảng ở bán lẻ | Bật ghi nợ ở POS (`pos.retail_credit_enabled`=1, migration 0092), chọn chi nhánh khi ghi nợ, báo rõ khi khách chưa có hạn mức. Bỏ chế độ "Nhập theo bảng" POS (+ route `/pos/price-sheet`). Nút **"Chuyển thành đơn sỉ"** đưa giỏ sang màn tạo đơn sỉ | `migrations/0092_pos_credit_on.sql`, `src/web/screens/ban-le/*`, `src/web/screens/donsi/order/from-pos.ts` |
| 8 | Danh mục đơn vị, đơn vị quy đổi | Bảng `units`, API `/units`, nút "Đơn vị tính" ở màn Hàng hoá; trong form hàng có "+ Thêm đơn vị mới…" | `migrations/0094_units_catalog.sql`, `src/worker/routes/units.ts`, `src/web/screens/hh/UnitsDialog.tsx` |
| 9 | Thuế "Không kê khai" | Mã thuế suất **-2** ("KKK"): tiền thuế 0, báo cáo thuế hiện dòng riêng, HĐĐT MISA gửi "KKKNT" | migration 0090 (dựng lại bảng `products` để nới CHECK) |
| 12 | Popup thêm khách sỉ / chi nhánh không cuộn | `Modal` (khách hàng) có thân cuộn, chân nút luôn thấy | `src/web/screens/khach-hang/kit.tsx` |
| 13 | Tối ưu báo giá, chọn nhóm hàng | "Thêm theo nhóm hàng", "Chọn nhiều hàng", sửa giá tại chỗ, xếp theo nhóm (PDF có tiêu đề nhóm), "Lưu & gửi khách", nút chính theo trạng thái, "Sao chép báo giá" | `src/web/screens/donsi/{Quotes,QuoteAddGoods,Lines}.tsx` |

## Trước khi phát hành production — đọc kỹ
- Migration **0090** dựng lại bảng `products`, **0091** dựng lại bảng `lots` (để nới ràng buộc CHECK). Đã thử trên D1 local có dữ liệu, `foreign_key_check` sạch. **Nên chụp bản sao D1 production (Time Travel / export) ngay trước khi deploy.**
- Hai thay đổi mặc định ảnh hưởng vận hành: **bán âm bật**, **ghi nợ POS bật**. Muốn tắt: Cài đặt → Bán hàng & giá.
- Kiểm kê **không** đếm lô âm: hàng có thật mà chưa nhập sổ thì lập phiếu nhập để bù.
- Đơn sỉ lúc **xác nhận** vẫn đi luồng thiếu hàng (`po.allow_short_confirm`); chỉ lúc **giao** mới xuất âm.

## Còn lại / chưa chắc
- Website bán hàng (`src/shop`), `QuickProduct`, `ChatMode` vẫn dùng danh sách đơn vị cứng riêng (các mã đều có trong danh mục).
- Chuyển giỏ POS sang đơn sỉ chưa mang theo chi nhánh (màn đơn sỉ tự chọn chi nhánh mặc định).
- Lô lưu từ đơn mẫu ghi `source: "sheet"` trong `import_batches` (CHECK chưa có 'template').
- In hàng loạt chưa thử với 100 chứng từ trên gói Workers Free.
