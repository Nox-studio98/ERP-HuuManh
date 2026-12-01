# Đối chiếu nhóm Giao dịch (Mua hàng) + Nhà cung cấp — KiotViet với Rau Huy Hùng

Phạm vi: Nhập hàng, Đặt hàng nhập, Trả hàng nhập, Chi phí nhập hàng (phân bổ giá vốn), Hoá đơn đầu vào, Mua dịch vụ, VAT nhập hàng, Nhà cung cấp (danh sách, nhóm, công nợ, thanh toán, lịch sử, cổng NCC).
Mã tham chiếu: `/home/user/wt-ref` (main, commit 8121c59). Chú giải trạng thái: **Có** / **Thiếu** / **Làm chưa tốt**. Ưu tiên xét cửa hàng trái cây Hà Nội: 1 cửa hàng, giá nhập đổi theo ngày, hàng tươi HSD ngắn, có khách sỉ cần hoá đơn VAT, nhập nhiều lần trong tuần từ vài NCC cố định + chợ đầu mối.

Cách đọc `file:dòng`: dòng đầu của hàm/khối liên quan.

**Quy ước báo cáo này (chốt của chủ):** nghiệp vụ hiện tại GIỮ NGUYÊN trong concept. Cột "Đề xuất" ở các bảng và mục "Đề xuất nghiệp vụ (chờ chủ duyệt)" chỉ là đề xuất; artboard/concept không thể hiện chúng như đã có (nếu cần vẽ thì ghi tiêu đề "(đề xuất, chờ duyệt)"). Concept sẽ dựng bằng Astryx (làm riêng); các artboard HTML đã vẽ dở (`project/GD-*`, 5 file, chưa chụp/rà) chỉ để tham khảo.

---

## 1. Nhập hàng

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Tạo phiếu nhập, lưu tạm, hoàn thành | Phiếu tạm → Hoàn thành, cập nhật tồn | Phiếu `receipt` nháp → ghi sổ, tạo lô + hoá đơn mua trong một batch (`src/worker/routes/inventory.ts:415-456`) | Có | Giữ nguyên | — |
| Màn tạo phiếu | 1 màn 2 cột: bảng hàng bên trái, tổng tiền + thanh toán bên phải | Sheet 2 bước: tạo phiếu rỗng (chọn kho, NCC, số CT) rồi "+ Thêm dòng" từng dòng qua form riêng (`src/web/screens/Inventory.tsx:244-320`) | Làm chưa tốt | Một màn: bảng dòng sửa tại chỗ + cột tóm tắt phải (xem concept `GD-NhapHang-Tao`) | Cao |
| Danh sách phiếu nhập riêng | Menu Mua hàng → Nhập hàng, cột NCC, tổng, giảm giá, đã trả, trạng thái, lọc NCC/người tạo/mã hàng | Lẫn trong Kho → Chứng từ cùng phiếu kiểm kê/chuyển kho; cột chỉ có Mã, Loại, Trạng thái, Ngày, Giá trị — **không có cột NCC, số HĐ NCC, còn nợ** (`Inventory.tsx:102-144`) | Làm chưa tốt | Màn "Nhập hàng" riêng trong nhóm Mua hàng: lọc NCC, số HĐ, mã/tên hàng, có nợ, có VAT; cột Cần trả, Đã trả, Còn nợ | Cao |
| Thanh toán ngay khi nhập (tiền trả NCC, phương thức, ghi nợ phần còn lại) | Có, trong cột phải | **Không**: phiếu ghi sổ sinh hoá đơn mua 100% nợ; muốn trả phải sang Công nợ → Phải trả → Trả tiền (`inventory.ts:441-456`, `Debts.tsx:245`) | Thiếu | Ô "Trả NCC lần này" + hình thức/quỹ; ghi phiếu chi + gạch nợ cùng batch ghi sổ. Thủ kho không có `debt.write` (`rbac.ts:58`) → ẩn ô, để kế toán trả | Cao |
| Giảm giá trên phiếu (VND hoặc %) và theo dòng | Có | **Không** có cột giảm giá; muốn giảm phải sửa đơn giá từng dòng (`LineForm`, `Inventory.tsx:272`) | Thiếu | Giảm giá dòng + giảm giá cả phiếu, phân bổ theo tỉ lệ vào giá vốn | Cao |
| Chi phí nhập hàng phân bổ vào giá vốn (cước xe, bốc xếp) | Có: loại chi phí cấu hình sẵn, "trả NCC" cộng vào nợ, "chi phí khác" trả bên thứ ba, phân bổ vào giá nhập từng dòng | **Không**. Chỉ có `purchase_cost_adjustments` cho chênh lệch giá khi chốt hoá đơn tạm (`migrations/0020:7`, `debts.ts:225`). Giá vốn trái cây không chứa cước vận chuyển Đà Lạt – Hà Nội | Thiếu | Xem mục 4 | Cao |
| VAT nhập hàng trên phiếu | Bật VAT, thuế suất theo dòng, tổng VAT vào "cần trả NCC" | API nhận một số `vatAmount` cho cả phiếu (`inventory.ts:124`) nhưng **UI không có ô nhập** (grep `vatAmount` trong `src/web` không có ở Inventory/Suppliers); `FinalizeSheet` cũng không gửi `vatAmount` dù API cho phép (`Suppliers.tsx:123`, `debts.ts:227`) → báo cáo VAT đầu vào luôn 0 | Làm chưa tốt | Xem mục 7 | Vừa |
| Số hoá đơn đầu vào (số HĐ NCC) | Ô "Số hoá đơn đầu vào" | Có `supplierRef` ở bước tạo phiếu; để trống thì hoá đơn mua "tạm tính" (EC-30) | Có | Thêm ngày hoá đơn, cảnh báo trùng số HĐ cùng NCC (xem Edge case 1) | Cao |
| Sao chép phiếu nhập | Có | Không | Thiếu | Nút "Sao chép" (NCC + hàng lần nhập trước, SL/giá điền sẵn từ lần gần nhất). Hợp với nhập lặp hằng tuần | Cao |
| Hủy / sửa phiếu đã hoàn thành | Hủy (đảo tồn + công nợ); sửa ngày, người nhập, ghi chú; "Mở phiếu" sửa cả phiếu | Chỉ huỷ nháp / chờ duyệt (`inventory.ts:617-621`). Phiếu đã ghi sổ sai thì phải Trả hàng NCC; hàng đã bán thì không trả được (`purchase-returns.ts:120`). Không sửa được ghi chú / số HĐ NCC sau ghi sổ (trừ chốt hoá đơn tạm) | Làm chưa tốt | Giữ bất biến (đúng quy ước). Thêm "Sửa thông tin" (ghi chú, số HĐ, ngày HĐ, người nhận) có audit; sai số lượng/giá → phiếu điều chỉnh có lý do (đảo + nhập lại), không "mở phiếu" | Vừa |
| Lịch sử thanh toán trên phiếu | Tab Lịch sử thanh toán | Không; phải đi vòng qua Công nợ → Sao kê (`Debts.tsx:157`) | Thiếu | Tab "Thanh toán" ngay trong chi tiết phiếu (đọc `/bills/:id` đã có allocations, `debts.ts:205`) | Vừa |
| Nhập nhiều mức giá cho một hàng (mua 10 tặng 1) | Dòng giá phụ | Không (một dòng = một lô một giá) | Thiếu | Dòng "hàng tặng / khuyến mãi NCC" giá 0 vẫn tạo lô riêng; hiếm với trái cây | Thấp |
| Sửa giá bán ngay trên phiếu nhập (Thiết lập giá) | Có | Không; phải sang màn Giá | Thiếu | Cột "Giá bán / biên lãi" cạnh giá nhập, cảnh báo khi giá nhập tăng làm biên dưới ngưỡng. Giá nhập trái cây đổi từng ngày nên rất hữu ích | Cao |
| Cảnh báo giá nhập bất thường | Không | Không (thiết kế PO có `po.price_alert_bp`, chưa áp cho phiếu nhập) | Thiếu | Hiện "+18% so với lần nhập trước (19/11)" ngay dòng | Vừa |
| Số lượng theo chứng từ NCC vs thực nhận | Không có | Có `docQty`, hiện chênh lệch (`Inventory.tsx:272`) | Có (hơn KiotViet) | Giữ; cho phép ghi nhận "hao cân / dập" lập tức thành phiếu trả hoặc ghi giảm công nợ | Vừa |
| Hạn dùng và lô | Hàng lô/date nhập tay | Có (HSD, tự tính theo `shelf_life_days`) | Có | Giữ | — |
| Thêm nhanh theo nhóm hàng, chọn nhiều hàng, quét mã, chế độ nhập nhanh F6 | Có | Quét/tìm 1 sản phẩm mỗi lần (`ProductPick`, `Inventory.tsx:146`) | Làm chưa tốt | Chọn nhiều hàng cùng lúc, "thêm hàng NCC hay giao" (từ `product_suppliers`); phím tắt F3 tìm hàng, F4 chọn NCC, F8 thanh toán | Vừa |
| Nhập dòng từ Excel / ảnh bảng giá NCC | Import Excel mẫu | `/import` chỉ cho hàng hoá, khách sỉ, NCC (`Import.tsx:10`); phiếu nhập không có | Thiếu | Nhập từ Excel; sau này tận dụng "AI đọc ảnh" (nhánh `claude/bulk-ocr`, xem `docs/WIP.md` mục 3) cho ảnh hoá đơn/bảng giá | Vừa |
| Tự điền số lượng theo phiếu đặt | Tuỳ chọn | Có cho PO (`ReceivePo.tsx`, mặc định = phần còn lại) | Có | Giữ | — |
| In tem mã cho lô vừa nhập | Có | Có Code128 từng sản phẩm; không in hàng loạt, không in theo phiếu (`docs/KIOTVIET-KHOANG-TRONG.md:23`) | Thiếu | Nút "In tem lô" trên phiếu: số tem = số lô/hộp | Vừa |
| In phiếu, xuất Excel phiếu / danh sách | Có | Không có PDF phiếu nhập (PO có `po-pdf.ts`); danh sách xuất CSV (`ExportButton`) | Thiếu | PDF phiếu nhập A5/A4, in nhiều phiếu | Vừa |
| Tuỳ chọn hiển thị cột | Mắt: ảnh, tồn, giá vốn, giá bán… | Cột ẩn theo bề rộng | Thiếu | Không cần ở bản đầu | Thấp |
| Serial / IMEI | Có | Không | Không cần | Trái cây không có serial | — |
| Phân quyền | Quyền nhập hàng chi tiết | `inventory.write` tạo phiếu; thủ kho thấy giá vốn (`rbac.ts:58`); trả tiền cần `debt.write` | Có | Ô thanh toán chỉ hiện khi có `debt.write` | — |

## 2. Đặt hàng nhập (PO)

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Tạo PO, duyệt, gửi, NCC xác nhận | Phiếu đặt hàng nhập, theo dõi nhập một phần/hoàn thành | Rất đầy đủ: PO tự động từ phần thiếu, duyệt theo ngưỡng, NCC xác nhận/đề xuất sửa trên cổng, nhận hàng theo PO, tự giữ hàng cho SO chờ (`docs/PO-NCC.md`, `PurchaseOrders.tsx`, `ReceivePo.tsx`) | Có (vượt KiotViet) | Giữ | — |
| Đề xuất hàng nhập theo tồn / bán / NCC | Hộp thoại lọc chi nhánh, NCC, nhóm hàng, điều kiện tồn, 5 cách tính số lượng | "Gợi ý đặt hàng": tốc độ bán `lookback` 14 ngày × (lead time + `cover_days`) − tồn khả dụng (`purchasing.ts:22-84`); lọc NCC, "chỉ hàng cần đặt" | Làm chưa tốt | Thêm cột "Đang chờ về" (trừ PO đã gửi), "SO đang thiếu", chọn công thức (bán 14/30 ngày, lần đặt trước, tồn tối đa), hao hụt hàng tươi. Xem Edge case 6 | Vừa |
| Đặt cọc / tiền trả trước trên PO | Tiền trả NCC (đặt cọc) trên phiếu đặt | Không; PO không có tiền | Thiếu | Ô "Đặt cọc" tuỳ chọn khi gửi PO, ghi phiếu chi trả trước, tự gạch khi nhận hàng | Vừa |
| VAT, chi phí nhập, giảm giá trên PO | Có | Không (PO chỉ giá + SL, `po.ts`) | Thiếu | Chỉ ghi chú "đã gồm VAT" ở bản đầu; VAT/chi phí chốt khi nhận hàng | Thấp |
| Sao chép PO | Có | Không | Thiếu | Nút "Đặt lại như lần trước" | Vừa |
| Kết thúc PO khi không nhập đủ | Kết thúc | Có "Đóng PO (thiếu hàng)" (`PurchaseOrders.tsx:191`) | Có | Giữ | — |
| Một PO nhiều phiếu nhập, lịch sử | Có | Có (`partially_received`, danh sách phiếu nhập & hoá đơn mua trong chi tiết) | Có | Giữ | — |
| In / PDF PO, gửi tin nhắn | In | PDF `/purchase-orders/:id/pdf`, MessageSheet Zalo | Có | Giữ | — |
| Cột tồn / đặt NCC / KH đặt khi nhập số lượng | Có | Phần thiếu của SO có tab riêng | Có (một phần) | Hiện ngay trong dòng PO: tồn, đã đặt chờ về, SO thiếu | Vừa |
| Giao trễ / hết hạn đặt | Quản lý ngày dự kiến | KPI "Trễ hẹn giao" (`PurchaseOrders.tsx:91`) | Có | Giữ; dùng để chấm điểm NCC (mục 8) | — |

## 3. Trả hàng nhập

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Trả theo phiếu nhập | Có | Có, chọn lô + số lượng, giảm công nợ, chờ duyệt khi vượt ngưỡng (`purchase-returns.ts:104-178`, `Inventory.tsx:322`) | Có | Giữ | — |
| Danh sách phiếu trả hàng nhập | Menu Mua hàng → Trả hàng nhập: lọc, in, xuất file | **Không có màn nào**; chỉ gọi API từ nút trên phiếu nhập; không xem lại được phiếu đã trả hay hủy (`grep purchase-returns src/web` chỉ có `Inventory.tsx:331`). API `GET /purchase-returns` và `/:id/cancel` có (`purchase-returns.ts:81,229`) | Thiếu | Màn "Trả hàng nhập" với danh sách, chi tiết, huỷ (đảo kho + công nợ) | Cao |
| Trả nhanh không theo phiếu nhập | Có | Không: bắt buộc `receiptDocId`, và phiếu phải có hoá đơn mua (`purchase-returns.ts:111-116`) | Thiếu | Chế độ "Trả nhanh" chọn NCC + lô còn tồn (giá = giá vốn lô). Cần cho hàng nhập từ lâu, phiếu nhập cũ hoặc lô nhận qua PO | Vừa |
| NCC hoàn tiền khi đã thanh toán | "Tiền NCC trả" trên phiếu trả, chênh lệch vào công nợ | Chỉ giảm nợ; nếu hoá đơn đã trả thì banner dặn "lập phiếu thu thủ công" (`Inventory.tsx:336`) → dễ quên, NCC dư có không theo dõi | Làm chưa tốt | Chọn xử lý: trừ công nợ / NCC hoàn tiền mặt, chuyển khoản / NCC đổi hàng, bù lần sau; ghi phiếu thu liên kết | Cao |
| VAT hoàn lại, chi phí hoàn lại | Có | Không | Thiếu | Tính theo tỉ lệ hàng trả từ phiếu gốc | Vừa |
| Lý do trả theo danh mục | Không | Ô lý do tự do (min 3 ký tự) | Làm chưa tốt | Danh mục lý do (dập, héo, hết hạn, sai quy cách, sai giá, giao thiếu cân) để thống kê chất lượng NCC | Vừa |
| Hủy phiếu trả, sao chép, in, xuất | Có | API huỷ có, UI không | Thiếu | Gộp vào màn danh sách | Vừa |
| Ảnh chứng cứ hàng lỗi | Không | Không | Thiếu | Đính ảnh (R2) để làm việc với NCC | Thấp |

## 4. Chi phí nhập hàng (phân bổ vào giá vốn)

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Danh mục loại chi phí (tên, giá trị cố định hoặc %, hình thức trả NCC / bên thứ ba, tự động đưa vào phiếu, hoàn lại khi trả hàng) | Thiết lập → Mua hàng → Quản lý chi phí nhập hàng | Không có bảng | Thiếu | Cài đặt: "Chi phí nhập hàng" với các loại: Cước vận chuyển, Bốc xếp, Phí chợ/bãi đỗ, Bao bì thùng xốp | Cao |
| Áp vào phiếu nhập, phân bổ vào giá nhập từng dòng | Tự phân bổ theo giá trị | Không. Hiện chỉ phân bổ chênh lệch khi chốt hoá đơn tạm theo tỉ lệ thành tiền (`debts.ts:300-318`) → có thể dựa lại logic này | Thiếu | Phân bổ theo giá trị / khối lượng / đều; xem trước giá vốn mới từng dòng; ghi `stock_moves.cost_adjust` hoặc tính vào `lots.unit_cost` ngay lúc ghi sổ (bất biến, dùng batch) | Cao |
| Chi phí trả NCC cộng vào công nợ; chi phí bên thứ ba không | Có | Không | Thiếu | "Cước xe riêng" tạo phiếu chi (hoặc hoá đơn mua dịch vụ nếu nợ) | Cao |
| Hoàn chi phí khi trả hàng | Có | Không | Thiếu | Mặc định tắt; cấu hình theo loại | Thấp |
| Cột chi phí trong danh sách + xuất Excel | Có | Không | Thiếu | Cột "Chi phí nhập" | Vừa |
| Ảnh hưởng báo cáo lãi lỗ | Giá vốn đã gồm chi phí | `pnl` đọc `lots.unit_cost` | Có (khi lô có đúng giá) | Phân bổ đúng vào `unit_cost` lô thì báo cáo tự đúng | — |

## 5. Hoá đơn đầu vào

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Kết nối Cơ quan Thuế, tự đồng bộ hoá đơn điện tử đầu vào | Có (NĐ 70/2025), tối đa 90 ngày/lần | Không (`docs/KIOTVIET-KHOANG-TRONG.md:161`: chỉ có `vat_amount` tổng, thiếu nhập HĐ điện tử XML) | Thiếu | Chưa làm tự động (cần tài khoản tra cứu thuế, rủi ro lưu mật khẩu). Bản đầu: tải XML/PDF hoá đơn vào danh sách | Thấp (CQT) |
| Danh sách hoá đơn đầu vào, trạng thái Mới / Đã lập phiếu | Có | Không có màn. Hoá đơn mua (`supplier_bills`) chỉ xuất hiện trong chi tiết NCC (`Suppliers.tsx:95`) | Thiếu | Màn "Hoá đơn đầu vào": nhập tay, tải XML, chụp ảnh/AI; trạng thái Mới, Đã lập phiếu nhập, Đã lập phiếu dịch vụ, Bỏ qua | Vừa |
| Khớp NCC theo MST/tên, khớp hàng theo tên (≥ 80 %), nhớ lần sau | Có | Có sẵn logic khớp tên cho nhập đơn hàng loạt (`services/name-match.ts`, `name-aliases.ts`) | Có (tái dùng) | Tái dùng cho khớp hàng NCC ↔ hàng cửa hàng | Vừa |
| Tạo phiếu nhập / mua dịch vụ từ hoá đơn | Có | Không | Thiếu | Nút "Lập phiếu nhập" / "Lập phiếu mua dịch vụ"; điền sẵn NCC, hàng, giá, thuế | Vừa |
| Một hoá đơn chỉ gắn một phiếu | Có | Chưa có khái niệm | Thiếu | Ràng buộc duy nhất | Vừa |
| Phân quyền "Xử lý hoá đơn đầu vào" | Có | — | Thiếu | `purchasing.approve` hoặc quyền mới cho kế toán | Vừa |

## 6. Mua dịch vụ

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Phiếu mua dịch vụ có NCC, loại chi, số HĐ đầu vào, cần thanh toán, công nợ | Có (PMDVxxxxxx), thanh toán nhiều lần (phiếu chi PCMDV) | Không. Chi phí dịch vụ (điện, nước, thuê xe, thuê kho lạnh) ghi bằng phiếu chi ở Thu chi, chỉ có `counterparty` là chữ (`migrations/0001:383`), **không có công nợ**: dịch vụ ghi nợ cuối tháng không theo dõi được | Thiếu | Màn "Mua dịch vụ": phiếu có NCC (hoặc "Khác"), loại chi, VAT, thanh toán một phần, còn nợ vào công nợ phải trả chung | Vừa |
| Sao chép phiếu hằng tháng (điện, thuê kho, internet) | Có | Không | Thiếu | "Sao chép từ tháng trước" + tuỳ chọn nhắc lặp lại | Vừa |
| Hủy hàng loạt, sửa phiếu | Có | — | Thiếu | Huỷ = đảo (phiếu chi đảo, khoá sổ chặn) | Thấp |
| Chặn ngày trước khoá sổ / tương lai | Có | Có cơ chế `assertPeriodOpen` | Có | Tái dùng | — |
| Thanh toán nhiều lần, phiếu chi tự sinh | Có | Có cho công nợ NCC (`debts.ts:344`) | Có | Tái dùng | — |

## 7. VAT nhập hàng

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Chọn phương pháp thuế (khấu trừ / trực tiếp) trong thiết lập | Có | Không có tham số; chỉ `invoice.vat_rate_bp`, `product.default_vat_bp` cho bán sỉ (`settings-registry.ts:60-61`) | Thiếu | Tham số "Thuế GTGT đầu vào": Không theo dõi / Khấu trừ / Tính vào giá vốn. Cần chủ xác nhận hình thức kinh doanh | Vừa |
| Thuế suất theo dòng: 0, 5, 8, 10 %, KCT, KKKNT | Có | Dòng đơn sỉ có thuế suất theo mặt hàng (migration `0054`), phiếu nhập không | Thiếu | Cột VAT % theo dòng, lấy mặc định từ hàng hoá | Vừa |
| Khấu trừ: giá nhập chưa thuế vào giá vốn, VAT tách riêng, cộng vào cần trả NCC | Có | VAT chỉ là một số trên hoá đơn mua | Làm chưa tốt | Tách tiền hàng / VAT khi ghi sổ; giá vốn lô = chưa thuế | Vừa |
| Trực tiếp: giá nhập có VAT là giá vốn | Có | (Hiện ngầm hiểu như vậy) | Có (mặc định) | Tham số hoá | Vừa |
| VAT hoàn lại khi trả hàng nhập | Có | Không | Thiếu | Tính từ phiếu gốc | Vừa |
| Báo cáo VAT nhập hàng theo kỳ | Phân tích → NCC → Thuế VAT nhập hàng | `/reports/vat`: tổng đầu vào theo tháng (`finance-extra.ts:124`) | Làm chưa tốt | Liệt kê theo hoá đơn NCC, thuế suất, trạng thái "đủ điều kiện khấu trừ" (có số HĐ, không tạm tính) | Vừa |
| Khoá chế độ VAT sau hoàn thành, xung đột cấu hình | Có | — | Thiếu | Khoá sau ghi sổ | Thấp |

## 8. Nhà cung cấp

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Danh sách, tìm, xuất Excel | Có, cột nợ hiện tại, tổng mua | Có: KPI công nợ, bộ lọc nợ/quá hạn, xuất CSV (`Suppliers.tsx:12-68`) | Có | Thêm cột Tổng mua kỳ, Lần nhập cuối, Nhóm, Cổng | Vừa |
| Nhóm nhà cung cấp | Có (tạo/sửa/xoá nhóm, lọc) | **Không** (`KIOTVIET-KHOANG-TRONG.md:74`) | Thiếu | Nhóm: Nông trại, Đầu mối, Nhập khẩu, Dịch vụ | Vừa |
| Hồ sơ: tên, SĐT, địa chỉ, MST, hạn trả | Có + email, ghi chú, người liên hệ | Chỉ tên, SĐT, địa chỉ, MST, hạn trả, đang giao dịch (`products.ts:395-455`, `Suppliers.tsx:70`) | Làm chưa tốt | Thêm người liên hệ, Zalo, email, tài khoản ngân hàng, ghi chú, nhóm | Cao |
| Chống trùng SĐT | Bắt buộc không trùng | Không kiểm; `code` trùng mới báo lỗi | Thiếu | Cảnh báo trùng SĐT / MST khi lưu | Vừa |
| Ngừng / cho hoạt động lại | Có | Có cờ `active` nhưng **không hiện ở danh sách**, và phiếu nhập vẫn chọn được NCC đã ngừng (`inventory.ts:143-147` chỉ kiểm tồn tại; `CreateDoc` lấy toàn bộ `/suppliers`, `Inventory.tsx:244`) | Làm chưa tốt | Nhãn "Ngừng", ẩn khỏi bộ chọn mặc định, chặn phiếu mới, vẫn trả nợ được | Vừa |
| Xoá NCC (giữ lịch sử, hậu tố {DEL}) | Có | Không xoá | Có (an toàn hơn) | Chỉ "Ngừng", không xoá | — |
| Lịch sử nhập/trả hàng của NCC + xuất file | Tab Lịch sử nhập/trả | Chỉ danh sách hoá đơn mua (`SupplierPanel`, `Suppliers.tsx:95`); không thấy phiếu nhập, phiếu trả | Thiếu | Tab "Lịch sử nhập / trả" gộp phiếu nhập + phiếu trả theo thời gian, lọc kỳ | Cao |
| Công nợ: danh sách phiếu còn nợ, thanh toán phân bổ | Tab Công nợ | Có `PaymentSheet` gạch nợ tự động / chọn hoá đơn (`Debts.tsx:245`) nhưng chi tiết NCC chỉ có nút "Trả tiền" | Có (một phần) | Tab Công nợ trong chi tiết NCC với đủ hành động | Cao |
| Chiết khấu thanh toán (trả sớm) | Nút riêng, phân bổ vào phiếu | Có kiểu "Chiết khấu" trong `AdjustSheet` (`Debts.tsx:313`), nhưng không có nút ở màn NCC; không có điều kiện thanh toán sớm (2/10 net 30) | Làm chưa tốt | Nút "Chiết khấu thanh toán" ngay tab Công nợ NCC | Vừa |
| Điều chỉnh thủ công công nợ | Có | Có (`debts.ts:447`) nhưng ẩn ở Công nợ | Làm chưa tốt | Nút "Điều chỉnh" trong tab Công nợ NCC, có lý do và duyệt | Vừa |
| Sao kê công nợ NCC | Có | Có API + `PartnerSheet` (`Debts.tsx:157`, `debts.ts:653`) | Có | Gắn vào tab Công nợ, xuất PDF/Zalo | Vừa |
| Nhập số dư đầu kỳ / import Excel NCC | Import có/không cập nhật dư nợ | Import NCC có (`Import.tsx`), số dư đầu kỳ nhập một lần khoá (`debts.ts:597`) | Có | Giữ | — |
| Cổng NCC (của mình) | Không có | Có: PO, công nợ, sao kê, thanh toán (`src/shop/web/pages/ncc/*`, `docs/PO-NCC.md` mục 12) | Có (vượt KiotViet) | Thêm: báo giá hằng ngày, báo giao hàng, gửi hoá đơn, NCC xác nhận số dư | Vừa |
| Chấm điểm / đánh giá NCC | Không | Có số liệu rải rác: PO trễ hẹn, phiếu trả, chênh lệch SL | Thiếu | Thẻ "Chất lượng": giao đúng hẹn, tỉ lệ hàng trả, hao cân, biến động giá | Vừa |
| So sánh giá nhập giữa các NCC cho cùng mặt hàng | Không | `product_suppliers` chỉ có lead time/đơn vị đặt/ưu tiên, **không có giá thoả thuận** (`migrations/0005:452`) | Thiếu | Bảng "Hàng cung cấp" giá nhập gần nhất / thấp nhất / trung bình 30 ngày từng NCC | Vừa |
| Báo cáo mua hàng theo NCC | Phân tích NCC | Có tab "Theo nhà cung cấp" (`SalesReports.tsx:164`) | Có | Giữ | — |

---

## Edge case còn thiếu (có tình huống cụ thể)

1. **Nhập trùng hoá đơn NCC.** Hôm thứ Hai nhập phiếu số HĐ `0001234` của Nông sản Đà Lạt; thứ Tư người khác nhập lại vì quên. Không có ràng buộc số HĐ duy nhất theo NCC (chỉ có `UNIQUE` theo `stock_doc_id`, `migrations/0003:192`; `grep supplier_ref` không thấy kiểm trùng) → tồn và nợ gấp đôi. Cần cảnh báo cứng khi trùng (NCC + số HĐ), cho phép bỏ qua có lý do.
2. **NCC đã ngừng giao dịch vẫn chọn được** ở phiếu nhập (`inventory.ts:143`) và ở danh sách (không có nhãn). Chọn nhầm → công nợ mới vào NCC không còn dùng.
3. **Trả hàng khi hoá đơn đã thanh toán.** Trả 5 thùng cherry hỏng sau khi đã trả đủ: nợ giảm âm, NCC dư có nhưng không có chỗ ghi "NCC hoàn tiền" hay "bù hàng lần sau"; banner chỉ dặn lập phiếu thu thủ công (`Inventory.tsx:336`).
4. **Trả hàng cho lô nhận qua PO hoặc phiếu cũ không có hoá đơn mua.** `purchase-returns.ts:114` ném `no_bill` nếu phiếu không có hoá đơn (NCC không chọn), không có trả nhanh.
5. **Hoá đơn tạm tính quá lâu.** Phiếu nhập không có số HĐ NCC → tạm tính (EC-30) nhưng không có nhắc "tạm tính quá 7 ngày", không chặn khấu trừ VAT, không báo cáo.
6. **Gợi ý đặt hàng không trừ hàng đã đặt chưa về.** `purchasing.ts:22-84` chỉ tính tồn khả dụng; sáng nay đã có PO "chờ NCC giao", chiều bấm Gợi ý vẫn đề xuất đặt lại. Job chốt đêm có trừ (`PO-NCC.md` mục 4.2), màn gợi ý thì không → đặt trùng.
7. **Giá nhập tăng bất thường.** Cherry Mỹ từ 460.000 lên 590.000 đ/kg (do lập lại số liệu nhầm hoặc NCC tăng giá) không có cảnh báo khi ghi sổ; giá bán hiện hành có thể dưới giá vốn mới.
8. **Giá vốn thiếu cước vận chuyển.** Chuyến xe Đà Lạt 1.200.000 đ chia cho 600 kg không vào giá vốn → biên lãi nhìn đẹp hơn thực tế, quyết định giá bán sai.
9. **Hao cân / dập khi nhận.** Có `docQty` so với thực nhận nhưng chênh lệch không đi đâu: không ghi nhận "NCC chịu", không giảm công nợ, không đưa vào chấm điểm NCC.
10. **Trả tiền nhiều lần / trả dư.** Trả dư làm "trả trước chưa gạch" (có `unapplied`) nhưng khi nhập hàng mới không gợi ý tự gạch phần trả trước (cần kiểm tra thêm ở `debts.ts` phần allocate).
11. **Thủ kho nhập hàng ở chợ, không có quyền `debt.write`** nên không thể ghi "đã trả tiền mặt cho NCC" → cuối ngày kế toán phải trả lại từng phiếu. Cần luồng "đã trả (chờ kế toán xác nhận)" hoặc cho thủ kho trả tiền mặt trong hạn mức.
12. **Phiếu nhập chọn NCC nhưng giá = 0** (hàng tặng) vẫn tạo lô giá vốn 0 → bán lãi 100 % làm sai báo cáo; chưa có cảnh báo giá 0.
13. **Phiếu nhập trong kỳ đã khoá sổ.** `assertPeriodOpen` chặn nhưng UI chỉ báo lỗi ở bước ghi sổ (sau khi đã nhập 30 dòng); nên báo ngay khi chọn ngày/phiếu.
14. **Ngày hoá đơn NCC ≠ ngày nhập.** Hạn thanh toán tính từ ngày ghi sổ (`issue = vnDate()`, `inventory.ts:446`) chứ không từ ngày trên hoá đơn NCC → hạn trả sai khi hoá đơn đến muộn.
15. **Lô hàng NCC giao nhiều đợt trong ngày** (xe 1 sáng, xe 2 chiều) gom một hoá đơn: phải tạo 2 phiếu rồi 2 hoá đơn mua; số HĐ trùng sẽ bị chặn theo edge case 1 nếu làm. Cần "gộp thành một hoá đơn" hoặc cho phép nhiều phiếu cùng số HĐ cùng NCC.
16. **Xoá/đổi mã số thuế NCC** sau khi đã có hoá đơn đầu vào khớp theo MST: cần giữ lịch sử.

## Làm chưa tốt (UX, dữ liệu, quyền)

- **Nhập hàng nằm trong Kho → Chứng từ**, lẫn kiểm kê, chuyển kho; không tìm được theo NCC/số HĐ; không thấy còn nợ (`Inventory.tsx:102`). Người mua hàng phải đi 3 màn (Kho, Công nợ, NCC) cho một lần nhập.
- **Nhập từng dòng bằng form riêng** (`LineForm`) thay vì bảng sửa tại chỗ; mỗi dòng 5–6 thao tác; trái cây nhập 15–30 dòng mỗi lần.
- **Không thấy tổng tiền và nợ NCC khi nhập** (không có cột tóm tắt): người nhập không biết nợ cũ của NCC trước khi cộng thêm.
- **Thông tin NCC mỏng**, không ngân hàng (không tạo được VietQR khi chuyển khoản trả NCC bằng SePay), không người liên hệ nên cổng NCC mời bằng email nhập riêng (`Suppliers.tsx:InviteSheet`).
- **Chi tiết NCC chỉ có hoá đơn mua** (`SupplierPanel`, `Suppliers.tsx:95-121`); sao kê, chiết khấu, điều chỉnh, thanh toán đã trả nằm ở màn Công nợ khác → người dùng không tìm thấy.
- **Chốt hoá đơn tạm tính** (`FinalizeSheet`, `Suppliers.tsx:123`) không có ô VAT dù API có.
- **Trả hàng NCC không có màn xem lại**; muốn biết đã trả gì phải mở từng phiếu nhập.
- **Danh sách NCC không hiện trạng thái ngừng**, không lọc theo nhóm / cổng NCC (đã mời, đang hoạt động).
- **Quyền:** thủ kho thấy giá vốn (đúng, cần để nhập) nhưng không trả được nợ; nhân viên bán hàng không thấy mục Mua hàng nào (đúng). Thanh toán NCC vượt ngưỡng nên có duyệt (đã có cho điều chỉnh và trả hàng, chưa cho phiếu chi lớn).
- **Dữ liệu:** `product_suppliers` không có giá thoả thuận; `suppliers` thiếu cột nhóm/ngân hàng/liên hệ/ghi chú; `stock_docs` thiếu ngày hoá đơn NCC, giảm giá, chi phí, VAT chi tiết, số tiền đã trả; chưa có `purchase_cost_types`.

---

## 10 khoảng trống quan trọng nhất (xếp theo ưu tiên)

1. Màn Nhập hàng riêng, một màn có bảng sửa tại chỗ + cột tóm tắt (NCC, nợ, giảm giá, cần trả) — thay luồng "tạo rỗng rồi thêm dòng".
2. Thanh toán ngay trên phiếu nhập (phiếu chi + gạch nợ cùng batch) và ghi nhận phần còn lại vào công nợ.
3. Chi phí nhập hàng (cước vận chuyển, bốc xếp, phí chợ) phân bổ vào giá vốn lô, xem trước giá vốn mới.
4. Giảm giá dòng / phiếu và cột giá bán – biên lãi, cảnh báo giá nhập tăng ngay khi nhập.
5. Chặn trùng số hoá đơn NCC và chặn chọn NCC đã ngừng; cảnh báo hoá đơn tạm tính quá hạn.
6. Màn Trả hàng nhập (danh sách, chi tiết, huỷ) + xử lý NCC hoàn tiền / bù hàng; trả nhanh không theo phiếu.
7. Chi tiết NCC đủ tab: Thông tin, Hàng cung cấp (giá nhập), Lịch sử nhập/trả, Công nợ (thanh toán, chiết khấu, điều chỉnh, sao kê), Cổng NCC, Chất lượng.
8. Hồ sơ NCC đầy đủ: nhóm, liên hệ, Zalo, email, ngân hàng (VietQR trả NCC), ghi chú; cảnh báo trùng SĐT/MST; nhãn Ngừng.
9. VAT đầu vào có UI (theo dòng, khấu trừ hay tính vào giá vốn) và báo cáo VAT đầu vào theo hoá đơn; cần chủ chốt hình thức thuế.
10. Hoá đơn đầu vào (nhập tay, XML, ảnh) làm cầu nối sang phiếu nhập / mua dịch vụ; Mua dịch vụ có công nợ.

## Câu hỏi cần chủ quyết (gắn với đề xuất nghiệp vụ bên dưới)

1. **Hình thức thuế của cửa hàng** (hộ kinh doanh nộp theo tỉ lệ hay doanh nghiệp khấu trừ)? Đề xuất: tham số "Thuế GTGT đầu vào" mặc định *Tính vào giá vốn*; chỉ bật *Khấu trừ* khi kế toán xác nhận. Quyết định này mở/đóng cả mục 5, 7.
2. **Thủ kho có được ghi "đã trả tiền mặt cho NCC" ngay khi nhập hàng ở chợ không?** Đề xuất: được, với hạn mức/ngày (tham số), phiếu chi vào quỹ tiền mặt ca và chờ kế toán đối soát.
3. **Chi phí cước xe** thường nhập thế nào: chủ trả tiền mặt cho tài xế (bên thứ ba) hay NCC giao hàng thu hộ? Đề xuất: hỗ trợ cả hai (chi phí trả NCC cộng vào nợ; chi phí bên thứ ba ghi phiếu chi), phân bổ mặc định theo khối lượng.
4. **Chặn cứng hay cảnh báo** khi trùng số hoá đơn NCC? Đề xuất: chặn, mở khoá bằng lý do (ghi audit).
5. **Hoá đơn đầu vào:** có cần nối Cơ quan Thuế tự động không? Đề xuất: chưa; làm nhập tay + XML + ảnh trước, vì kết nối CQT cần tài khoản tra cứu và lưu mật khẩu.
6. **Mua dịch vụ có công nợ riêng không?** Đề xuất: có, dùng chung sổ phải trả NCC (NCC loại "Dịch vụ"), để một chỗ xem tổng nợ.
7. **Trả hàng khi đã thanh toán:** mặc định "trừ công nợ lần sau" hay "NCC hoàn tiền"? Đề xuất: chọn từng lần, mặc định "trừ nợ lần sau"; NCC dư có hiện rõ ở danh sách.
8. **Chấm điểm NCC** hiển thị cho ai (chỉ chủ/quản lý)? Đề xuất: chủ, quản lý; không hiện trên cổng NCC.

---

## Đề xuất nghiệp vụ (chờ chủ duyệt)

Nghiệp vụ hiện tại giữ nguyên. Mỗi đề xuất: quy tắc mới | lý do | dữ liệu/API (migration?) | giữ quy ước CLAUDE.md. Mã DX-n để chủ duyệt từng mục.

| # | Quy tắc mới | Lý do | Dữ liệu / API | Tuân thủ quy ước |
|---|---|---|---|---|
| DX-1 | Trả NCC ngay khi ghi sổ phiếu nhập (tiền mặt/chuyển khoản): phiếu chi + gạch nợ cùng lúc; chỉ người có `debt.write`; thủ kho: hạn mức tiền mặt/ngày (tham số) chờ kế toán đối soát | KiotViet "Tiền trả NCC"; nhập ở chợ trả tiền mặt ngay | Có migration nhỏ (cột `paid_now` trên `stock_docs` hoặc dùng `debt_payments` tham chiếu phiếu); API `POST /stock-docs/:id/post` nhận `payment` | Một `db.batch` + `assertStmt` (quỹ đủ, kỳ mở); `debt_payments` là chứng từ, huỷ bằng đảo |
| DX-2 | Giảm giá dòng và cả phiếu, phân bổ theo tỉ lệ vào giá vốn lô | KiotViet; NCC hay bớt tròn số | Cột `discount` ở `stock_doc_lines`/`stock_docs` (migration) | Tiền nguyên VND; làm tròn dồn dòng cuối (như B-18) |
| DX-3 | Chi phí nhập hàng: loại chi phí cấu hình sẵn; "trả NCC" cộng nợ, "bên thứ ba" tạo phiếu chi; phân bổ theo giá trị/khối lượng/đều vào `lots.unit_cost` lúc ghi sổ | KiotViet; giá vốn trái cây thiếu cước xe | Bảng `purchase_cost_types` + cột chi phí trên phiếu (migration, id seed ≥ 900); khai báo `settings-registry` | Lô đã ghi sổ không sửa; `stock_moves` cost_adjust; một batch |
| DX-4 | Chặn trùng số HĐ NCC cùng NCC (mở khoá bằng lý do + audit); cho "gộp nhiều phiếu một số HĐ" có cờ rõ | Tránh nhập đôi, nợ gấp đôi | Index duy nhất một phần trên `supplier_bills(supplier_id, supplier_ref)`; API trả 409 `duplicate_supplier_ref` | `assertStmt`; audit lý do |
| DX-5 | NCC `active = 0` không chọn được ở phiếu nhập, PO, gợi ý; vẫn trả nợ, xem lịch sử | KiotViet "Ngừng hoạt động"; hiện `inventory.ts:143` chỉ kiểm tồn tại | Không migration; sửa kiểm tra trong route | — |
| DX-6 | Hạn thanh toán tính từ ngày hoá đơn NCC (không từ ngày ghi sổ); cảnh báo hoá đơn tạm tính quá N ngày | Hoá đơn NCC đến muộn làm hạn sai | Cột `invoice_date` trên `stock_docs`/`supplier_bills` (migration); tham số `purchase.provisional_alert_days` | Khoá kỳ theo `assertPeriodOpen` cả ngày HĐ |
| DX-7 | Cảnh báo giá nhập lệch > X % so với lần nhập trước và giá bán < giá vốn mới (vẫn ghi sổ được) | Giá trái cây đổi từng ngày | Không migration; tham số `purchase.price_alert_pct` | Chỉ cảnh báo, không đổi sổ |
| DX-8 | Màn Trả hàng NCC + xử lý khi đã trả tiền: trừ nợ lần sau / NCC hoàn tiền (phiếu thu liên kết) / NCC bù hàng; lý do theo danh mục | KiotViet; hiện chỉ dặn lập phiếu thu tay (`Inventory.tsx:336`) | `purchase_returns` thêm `settle_mode` (migration); API `GET /purchase-returns` đã có | Phiếu trả bất biến, huỷ = đảo kho + công nợ trong một batch |
| DX-9 | Trả nhanh không theo phiếu nhập: chọn NCC + lô còn tồn, giá = giá vốn lô; duyệt theo ngưỡng như hiện tại | KiotViet "Trả hàng nhập nhanh"; hiện bắt buộc `receiptDocId` + hoá đơn mua | Cho `receipt_doc_id` null (migration), `bill_id` null | Một batch; `approval.purchase_return_vnd` giữ nguyên |
| DX-10 | VAT đầu vào theo dòng, tham số 3 chế độ (không theo dõi / khấu trừ / tính vào giá vốn); VAT hoàn lại khi trả hàng; báo cáo theo hoá đơn | KiotViet; hiện UI không nhập được `vatAmount` | Cột `vat_rate_bp`, `vat_amount` ở `stock_doc_lines` (migration) + tham số mới | Hoá đơn đã phát hành/kỳ khoá không sửa; **cần chủ xác nhận hình thức thuế trước** |
| DX-11 | Hoá đơn đầu vào: bảng `purchase_invoices` (nhập tay, XML, ảnh/AI), khớp NCC theo MST, khớp hàng theo tên (tái dùng `name-match.ts`), một HĐ chỉ gắn một phiếu | KiotViet Hoá đơn đầu vào (không nối CQT) | Migration mới + route + lưu file R2 | Bảng mới theo quy ước (id seed ≥ 900, quyền `requirePerm`, zod) |
| DX-12 | Mua dịch vụ có NCC dịch vụ + công nợ chung sổ phải trả; thanh toán nhiều lần; sao chép hàng tháng | KiotViet Mua dịch vụ; hiện chỉ phiếu chi, `counterparty` là chữ | `service_purchases` hoặc `supplier_bills` loại `service` (migration) | `assertPeriodOpen`; huỷ = đảo |
| DX-13 | PO: đặt cọc (phiếu chi trả trước tự gạch khi nhận hàng); sao chép PO; gợi ý đặt hàng trừ hàng đã đặt chưa về | KiotViet; tránh đặt trùng (`purchasing.ts:22-84`) | Cọc dùng `unapplied` sẵn có (không migration); trừ PO mở: sửa truy vấn | Một batch |
| DX-14 | Hồ sơ NCC: nhóm, người liên hệ, Zalo, email, ngân hàng (VietQR trả NCC), ghi chú, cảnh báo trùng SĐT/MST; chiết khấu trả sớm | KiotViet nhóm NCC; SePay VietQR | Migration cột + bảng `supplier_groups` | Quyền `inventory.write`; không lộ STK cho vai trò không `debt.view` |
| DX-15 | Chi tiết NCC có đủ tab (Thông tin, Hàng cung cấp + giá nhập, Nhập/trả, Công nợ với Thanh toán / Chiết khấu thanh toán / Điều chỉnh / Sao kê, Cổng, Chất lượng) | KiotViet; hiện hành động rải ở Công nợ | Không migration (đọc API sẵn có); điểm chất lượng tính từ PO trễ, trả hàng, chênh SL | Điều chỉnh/chiết khấu có duyệt như hiện tại |
| DX-16 | Cổng NCC: bảng giá hằng ngày, báo giao hàng (ASN), gửi hoá đơn, xác nhận số dư cuối tháng | Giá trái cây đổi mỗi ngày; giảm gọi điện | Bảng mới `supplier_quotes`, `po_deliveries`; API `/api/ncc/*` lọc `supplier_id` | IDOR test, audit `actor = supplier_account` |
| DX-17 | Sao chép phiếu nhập; sửa thông tin phiếu đã ghi sổ (ghi chú, số HĐ, ngày HĐ) có audit; in phiếu PDF, in tem lô | KiotViet | Không migration (trừ sửa HĐ); PDF qua `services/pdf.ts` | Phiếu bất biến, chỉ trường phụ |

Thứ tự gợi ý khi chủ duyệt: DX-4, DX-5, DX-1, DX-3, DX-8, DX-15 (ít rủi ro, giá trị cao) → DX-2, DX-6, DX-7, DX-13, DX-14 → DX-10, DX-11, DX-12, DX-16.

---

## Danh sách màn cho concept

Quy ước chung: bố cục giống KiotViet (bộ lọc trái hoặc FilterBar + bảng, bấm dòng mở rộng/panel chi tiết, tab chi tiết, tìm nâng cao, chọn cột, thao tác hàng loạt, phím tắt), giữ màu/logo/menu/bộ thành phần của Rau Huy Hùng. Nghiệp vụ trong màn = hiện tại; phần đề xuất ghi DX-n và vẽ riêng ghi "(đề xuất, chờ duyệt)". Trạng thái chung mọi màn: đang tải (khung xương/Spinner), rỗng (EmptyState + nút hành động), lỗi (Banner + Thử lại), thiếu quyền (thẻ giải thích, ẩn giá vốn/ô tiền theo quyền). Điện thoại 390px: bảng thành thẻ (`dt-card`), bộ lọc gập, bottom bar hành động.

Dữ liệu mẫu dùng chung: NCC "Nông sản Đà Lạt – anh Tùng" (nợ 41.200.000 ₫, hạn 7 ngày), "Vựa trái cây Long Biên", "Đại lý Cherry Mỹ – chị Hạnh", "Vườn Hoà Lộc – chú Sáu", "Kho nhập khẩu Gia Lâm", "Vườn cam Cao Phong". Hàng: Dâu tây Đà Lạt 120.000 ₫/kg, Hồng giòn 88.000, Bơ sáp 70.000, Cherry Mỹ 484.000, Táo Envy NZ 154.000, Cam Mỹ 86.000. Mã: PN-20261130-0004, CNP-20261130-0003, PO-20261130-0002, TNC-20261130-0001, NCC-20260918-0001.

### M1. Danh sách phiếu nhập hàng — `/inventory` tab Chứng từ (lọc loại Nhập hàng)
- Mục đích: xem, tìm, theo dõi nợ từng phiếu nhập; tạo phiếu mới.
- Vùng: (1) PageHeader: Xuất CSV, Nhận hàng theo PO, + Phiếu nhập; (2) Segmented tab Cảnh báo / Chứng từ / Truy vết lô / Trả hàng NCC (tab cuối mới); (3) bộ lọc trái kiểu KiotViet (thời gian, NCC, trạng thái, thanh toán còn nợ, HĐ tạm tính, người tạo) + ô tìm theo mã phiếu / số HĐ NCC / tên hàng; (4) KpiRow (số phiếu, giá trị ghi sổ, còn nợ, HĐ tạm tính); (5) bảng cột chọn được (Mã, Ngày, NCC, Số HĐ NCC, Tiền hàng, Giảm giá, Chi phí, VAT, Cần trả, Đã trả, Còn nợ, Trạng thái), nhấn tiêu đề để sắp xếp; (6) bấm dòng mở rộng ngay dưới dòng (hoặc panel phải ≥1280px) với tab Hàng & tiền / Thanh toán / Trả hàng; (7) chọn nhiều dòng: In phiếu hàng loạt, Xuất file, Thanh toán gộp.
- Trạng thái: rỗng "Chưa có phiếu nhập" + nút "+ Phiếu nhập"; nháp / chờ duyệt / đã ghi sổ / đã huỷ; HĐ tạm tính (badge vàng); thiếu `prices.view_cost` thì ẩn đơn giá; thiếu `debt.view` ẩn cột nợ.
- Mẫu: 6 phiếu như bảng trong `gd1.py` (PN-20261130-0004 …); một phiếu có HĐ tạm tính, một nháp.
- PC/điện thoại: PC bảng + panel; điện thoại thẻ (mã, NCC, cần trả, còn nợ, badge), vuốt trái để Huỷ (như KiotViet), nút nổi "+".
- Tốt hơn KiotViet: cột nợ và HĐ tạm tính ngay danh sách; lọc nhanh "còn nợ"/"tạm tính" bằng KPI bấm được; lô và HSD hiện trong chi tiết.

### M2. Tạo / sửa phiếu nhập — Sheet rộng từ `/inventory` (DocEditor)
- Mục đích: nhập hàng nhanh, một màn.
- Vùng (bố cục KiotViet): trái bảng dòng (STT, Hàng, ĐVT, SL theo CT NCC, SL thực nhận, Đơn giá, Giảm giá*, Thành tiền, HSD) + ô tìm hàng (F3) + chế độ nhập nhanh (F6) + thêm theo nhóm/NCC hay giao + nhập Excel*; phải cột tóm tắt (NCC + nợ hiện tại (F4), số HĐ NCC, ngày HĐ*, tiền hàng, giảm giá*, chi phí*, VAT*, cần trả, trả NCC lần này (F8)*, tính vào công nợ, ghi chú); chân: Huỷ phiếu, Lưu nháp, Ghi sổ (Ctrl+Enter). Dấu * = đề xuất (DX-1, 2, 3, 10) vẽ riêng "(đề xuất, chờ duyệt)"; bản "hiện tại" chỉ có các trường đang có (kho, NCC, số CT NCC, ghi chú; dòng: SL theo CT, thực nhận, giá nhập, HSD).
- Tab nhiều phiếu (nhập dở nhiều NCC cùng lúc, như tab hoá đơn của KiotViet): thanh tab trên cùng "Phiếu 1 · Đà Lạt", "Phiếu 2 · Long Biên", "+".
- Trạng thái: nháp tự lưu; dòng chưa có giá; kỳ đã khoá (chặn ngay khi chọn ngày); NCC ngừng giao dịch (DX-5); lỗi ghi sổ (409 tồn/kỳ); mất mạng.
- Điện thoại: 2 bước (Hàng, rồi Thanh toán), bottom bar tổng tiền + "Tiếp tục".
- Tốt hơn KiotViet: cảnh báo giá nhập tăng và biên lãi ngay dòng (DX-7); chênh lệch SL theo chứng từ (đã có); HSD theo vòng đời trái cây.

### M3. Chi phí nhập hàng — Sheet con (DX-3, đề xuất, chờ duyệt)
- Vùng: chip loại chi phí; chọn người trả (NCC / bên thứ ba); chọn cách phân bổ; bảng xem trước giá vốn mới theo dòng; tổng phân bổ. Quản lý loại chi phí ở Cài đặt → Mua hàng (danh sách, thứ tự kéo thả, ngừng dùng, xoá khi chưa dùng).
- Trạng thái: chưa có loại nào (hướng tới Cài đặt); chi phí lớn hơn tiền hàng (cảnh báo).

### M4. Đặt hàng nhập (PO) — `/purchase-orders` (đã có), giữ nguyên + đề xuất
- Vùng giữ nguyên: PageHeader (Chốt ngay, Tính lại, + Tạo PO), tab Đơn đặt NCC / Phần thiếu, KpiRow, FilterBar, bảng, panel chi tiết (Hàng đặt, Phiếu nhập & hoá đơn mua, Lịch sử, nút Duyệt/Gửi/Nhận hàng/Đóng/Huỷ).
- Cải tiến giao diện (không đổi nghiệp vụ): bộ lọc trái giống KiotViet (trạng thái, NCC, người tạo, thời gian, trễ hẹn), chọn cột, chọn nhiều + xuất, tìm theo mã PO / hàng / NCC.
- Đề xuất nghiệp vụ vẽ riêng: đặt cọc, sao chép PO (DX-13).
- Trạng thái: nháp / chờ duyệt / đã gửi / NCC đề xuất / đã xác nhận / nhận một phần / trễ hẹn / từ chối.

### M5. Gợi ý đặt hàng (đề xuất hàng nhập) — `/purchasing` (đã có)
- Giữ: nhóm theo NCC, tick dòng, số lượng sửa được, Tạo PO, Tạo phiếu nhập nháp, "NCC theo sản phẩm".
- Làm tốt hơn: popup "Thiết lập đề xuất" kiểu KiotViet (NCC, nhóm hàng, điều kiện tồn, cách tính số lượng) thay cho các ô rời; cột "Đang chờ về" và "SO đang thiếu" (đề xuất DX-13 phần trừ hàng đặt chưa về; vẽ riêng).

### M6. Trả hàng nhập — tab mới "Trả hàng NCC" trong `/inventory` + Sheet trả hàng
- Danh sách (bố cục như M1): mã TNC, ngày, NCC, phiếu nhập gốc, giá trị, trạng thái (chờ duyệt / đã ghi sổ / đã huỷ), người tạo; bộ lọc thời gian, NCC, trạng thái; chi tiết: dòng lô + lý do, tác động kho và công nợ, nút Huỷ (đảo), In, Sao chép.
- Sheet tạo (theo phiếu nhập — đã có): chọn lô + SL, lý do; (đề xuất) "Trả nhanh" (DX-9), xử lý tiền (DX-8), VAT/chi phí hoàn (DX-10, DX-3).
- Trạng thái: hàng đã bán hết không trả được; vượt ngưỡng → chờ duyệt (banner); thiếu quyền duyệt.
- Điện thoại: chọn phiếu, nhập SL từng lô, thanh toán, hoàn thành (như KiotViet mobile).

### M7. Hoá đơn đầu vào — route mới `/purchase-invoices` (nhóm Tài chính) (DX-11, đề xuất, chờ duyệt)
- Vùng: nút + Nhập hoá đơn / Tải XML / Chụp ảnh; thẻ "Kết nối Cơ quan Thuế: chưa hỗ trợ"; KPI (mới chưa lập phiếu, tạm tính chưa có HĐ, VAT đầu vào kỳ, nghi trùng); tab Danh sách / Lịch sử tải; bảng (ngày HĐ, ký hiệu/số, NCC + MST, tiền hàng, VAT, tổng, nguồn, trạng thái Mới / Đã lập phiếu nhập / Đã lập phiếu dịch vụ / Bỏ qua / Trùng, nút Lập phiếu); Sheet "Xác nhận dữ liệu": ảnh/XML bên trái, khớp NCC + khớp hàng (điểm khớp, "+ Thêm mới") bên phải, nút Tạo phiếu nhập chỉ bật khi khớp hết.
- Trạng thái: rỗng (hướng dẫn 3 nguồn), AI đọc lỗi, XML sai định dạng, trùng số HĐ, MST không khớp NCC nào.
- Điện thoại: chụp ảnh hoá đơn, kết quả AI đọc, sửa dòng, lập phiếu.

### M8. Mua dịch vụ — route mới `/service-purchases` (nhóm Tài chính) (DX-12, đề xuất, chờ duyệt)
- Vùng: KPI (chi dịch vụ tháng, còn nợ, quá hạn, phiếu lặp sắp tới); bộ lọc (thời gian, NCC, loại chi, còn nợ); bảng (mã MDV, ngày, loại chi, NCC, số HĐ, tổng, đã trả, còn nợ, trạng thái); panel tạo/chi tiết: loại chi bắt buộc, đối tượng NCC hoặc Khác, số HĐ đầu vào (gợi ý HĐ chưa liên kết), cần thanh toán, VAT, thanh toán ngay (một phần/toàn bộ), "Lặp hàng tháng", nút Thanh toán / Sao chép / Huỷ.
- Trạng thái: kỳ khoá chặn ngày; huỷ khi đã có phiếu chi (đảo); thiếu quyền.
- Điện thoại: form dọc + nút Lưu cố định đáy.

### M9. VAT nhập hàng — Cài đặt + `/fin-reports` tab Thuế GTGT (DX-10, đề xuất, chờ duyệt)
- Vùng: thẻ Cài đặt "Thuế GTGT đầu vào" (3 chế độ, thuế suất mặc định theo hàng); báo cáo theo kỳ: bảng theo thuế suất, bảng theo hoá đơn NCC (đủ/chưa đủ điều kiện khấu trừ: có số HĐ, không tạm tính), đối chiếu đầu ra – đầu vào, xuất Excel.
- Trạng thái: chế độ "không theo dõi" (báo cáo ẩn); kỳ đã khoá (chỉ xem).

### M10. Danh sách nhà cung cấp — `/suppliers` (đã có)
- Vùng (bố cục KiotViet: bộ lọc trái + bảng): lọc trái Nhóm NCC*, Tổng mua (từ–tới)*, Nợ hiện tại (từ–tới), Trạng thái (Đang giao dịch / Ngừng), Cổng NCC (chưa mời / đã mời / hoạt động)*; ô tìm tên/mã/SĐT/MST; KpiRow đã có; bảng cột chọn được (Mã, Tên, Nhóm*, SĐT, MST, Hạn trả, Nợ cần trả, Quá hạn, Tổng mua kỳ*, Lần nhập cuối*, Cổng*); chọn nhiều: Xuất file, Ngừng hoạt động hàng loạt, Mời vào cổng; Import Excel (đã có ở `/import`).
- Trạng thái: rỗng; NCC ngừng (nhãn xám); nợ quá hạn (đỏ); thiếu `debt.view` ẩn cột nợ.
- Điện thoại: thẻ (tên, nợ, quá hạn, SĐT bấm gọi/Zalo).
- Tốt hơn KiotViet: nút gọi/Zalo ngay thẻ; "NCC cần trả tuần này" ở KPI.

### M11. Chi tiết nhà cung cấp — panel/tab trong `/suppliers`
- Tab: Thông tin (liên hệ, MST, ngân hàng*, ghi chú, hạn trả, nhóm*) | Hàng cung cấp* (giá nhập gần nhất / thấp nhất / lead time / NCC ưu tiên, so sánh giữa NCC) | Lịch sử nhập/trả* (phiếu nhập + trả theo thời gian, xuất file) | Công nợ (hoá đơn mua còn nợ, Trả tiền, Chiết khấu thanh toán*, Điều chỉnh*, Sao kê, Phiếu chi đã trả) | Cổng NCC (đã có: mời, khoá, link) | Chất lượng* (giao đúng hẹn, tỉ lệ hàng trả, hao cân, biến động giá).
- Trạng thái: chưa có hoá đơn; NCC dư có (trả trước); hoá đơn tạm tính (nút Chốt đã có); thiếu quyền → ẩn tab Công nợ.
- Điện thoại: tab cuộn ngang, nút hành động cố định đáy (Trả tiền).

### M12. Thanh toán công nợ NCC — Sheet (PaymentSheet, đã có) + chiết khấu
- Giữ: quỹ, số tiền, hình thức, gạch tự động hoặc chọn hoá đơn, kết quả gạch. Làm tốt hơn: bố cục KiotViet (thời gian, người chi, hình thức, số tiền, nợ còn, bảng hoá đơn cột Giá trị / Đã trả / Còn cần trả / Tiền trả), nút "Tạo phiếu chi & In"; VietQR khi chuyển khoản (cần DX-14); dialog "Chiết khấu thanh toán" (DX-15, đã có nghiệp vụ `discount` ở Công nợ).
- Trạng thái: số tiền vượt nợ (trả trước chưa gạch), kỳ khoá, vượt ngưỡng chờ duyệt.

### M13. Form tạo/sửa nhà cung cấp — Sheet (SupplierForm, đã có)
- Giữ: tên, SĐT, MST, địa chỉ, hạn thanh toán, đang giao dịch. Thêm (DX-14, đề xuất): nhóm, liên hệ, Zalo, email, ngân hàng, ghi chú; cảnh báo trùng SĐT/MST; thêm nhanh ngay trong phiếu nhập (tên + SĐT).
- Trạng thái: lỗi mã trùng (có), SĐT trùng.

### M14. Cổng NCC — website `/ncc` (đã có: Đơn đặt hàng, Công nợ, Thanh toán, Tài khoản)
- Giữ nguyên các trang. Cải tiến giao diện: bộ lọc + bảng giống M4 phía NCC; tải PDF PO.
- Đề xuất (DX-16, vẽ riêng): Bảng giá hôm nay, Báo giao hàng trên PO, Gửi hoá đơn, Xác nhận số dư.
- Trạng thái: chưa đăng nhập/khoá; link mời hết hạn; cổng tắt; PO đã huỷ.
- Điện thoại: ưu tiên (NCC dùng điện thoại): thẻ PO, nút Xác nhận / Đề xuất sửa lớn.

### M15. Nhận hàng theo PO — Sheet (ReceivePo, đã có)
- Giữ nguyên nghiệp vụ; giao diện: bảng dòng theo bố cục M2 (còn phải nhận, thực nhận, HSD, đơn giá), số HĐ NCC, hiển thị đơn đang chờ hàng được giữ sau khi ghi sổ.
- Trạng thái: nhận vượt PO (chặn), PO chưa xác nhận, thiếu quyền giá.
