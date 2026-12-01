# Đối chiếu KiotViet — nhóm don-si (đơn bán sỉ, soạn & giao, hoá đơn sỉ, công nợ & thu nợ QR, trả hàng sỉ, tin Zalo)

Nguồn: `kv/retail-ban-hang__ban-hang.txt`, `kv/retail-dat-hang__dat-hang.txt`, ảnh `kiotviet-anh/`. Code: `/home/user/wt-ref` (main). Viết tắt: B2bOrders = `src/web/screens/b2b/B2bOrders.tsx`, OL = `OrderLines.tsx`, DS = `Delivery.tsx`, INV = `Invoices.tsx`, DB = `Debts.tsx`, MT = `src/web/lib/message-templates.ts`, API = `src/worker/routes/b2b.ts`.

Bối cảnh áp dụng: một cửa hàng, khách sỉ là nhà hàng/quán có nhiều chi nhánh, công nợ + thuế GTGT theo dòng, hàng cân theo kg, lô hạn ngắn. Cửa hàng đã bỏ giỏ quà và đặt trước, nên "Đặt hàng + đặt cọc" của KiotViet chỉ học phần quản lý phiếu (gộp, kết thúc, chuyển chi nhánh), không học đặt cọc.

## 1. Bảng đối chiếu

### A. Danh sách và quản lý đơn (KiotViet: Đơn hàng → Hoá đơn / Đặt hàng)

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Danh sách có bộ lọc bên trái (chi nhánh, thời gian, trạng thái, người tạo…) | Cột lọc trái, tích nhiều trạng thái cùng lúc | Thanh lọc ngang, trạng thái chọn 1 (B2bOrders.tsx:55-62) | Làm chưa tốt | Cột lọc trái kiểu KiotViet trên PC (chi nhánh giao, thời gian, trạng thái tích nhiều, thanh toán, khung giờ, người phụ trách); điện thoại dùng ngăn lọc trượt từ dưới lên | Vừa |
| Tìm nhiều tiêu chí (mã đơn, mã/tên hàng, mã/SĐT khách, ghi chú, số HĐ) | Ô tìm có 8 tiêu chí | Chỉ mã đơn + tên khách (API 68) | Thiếu | Tìm theo mã hàng/tên hàng trong đơn, mã khách KH-xxxx, mã chi nhánh, số HĐ, ghi chú | Cao |
| Cột tuỳ chọn hiển thị | Bánh răng chọn cột | Ẩn/hiện cột tự động theo bề rộng, không cho chọn (B2bOrders.tsx:78-80) | Thiếu | Nút chọn cột, nhớ theo người dùng | Thấp |
| Thanh tổng/KPI trên danh sách | Dòng tổng ngay dưới tiêu đề cột | KpiRow 4 ô (B2bOrders.tsx:63-68) | Có | Thêm "Còn phải thu từ các đơn này" | Vừa |
| Cột thanh toán / còn nợ trên từng đơn | Khách cần trả, khách đã trả | Danh sách đơn không có cột đã thu / còn nợ; phải mở hoá đơn (API 83-103 không trả `paid`) | Thiếu | Thêm cột "Đã thu / Còn nợ", chip "Quá hạn" | Cao |
| Mở rộng dòng xem chi tiết ngay trong danh sách | Bấm dòng mở khung chi tiết nhiều tab (Thông tin, Lịch sử giao hàng…) | Bấm dòng chuyển sang trang riêng (B2bOrders.tsx:70) | Làm chưa tốt | Dùng DetailPanel/SplitLayout đã có ở Hoá đơn và Công nợ cho đơn sỉ (giữ trang chi tiết đầy đủ), tab Thông tin · Phiếu giao · Hoá đơn & thu tiền · Lịch sử | Vừa |
| Thao tác hàng loạt trên nhiều đơn | Tích chọn → Xuất file, In, Sửa người bán/kênh/ghi chú, Kết thúc, Huỷ, Gộp đơn | Không có ô tích chọn; DataTable không có chọn nhiều (ui.tsx:144) | Thiếu | Tích nhiều đơn → Soạn hàng loạt, In phiếu soạn tổng, Gửi tin Zalo, Xuất file chi tiết, Đổi ngày giao | Cao |
| Xuất file tổng quan + chi tiết (theo dòng hàng) | Hai loại file | Chỉ xuất tổng quan 7 cột (B2bOrders.tsx:47) | Làm chưa tốt | Thêm "Xuất chi tiết (từng dòng hàng, thuế, lô)" cho kế toán | Vừa |
| Gộp nhiều đơn cùng khách / cùng ngày giao | Gộp phiếu cùng khách, cùng chi nhánh, đang tạm/xác nhận | Không có | Thiếu | Gộp đơn cùng khách + cùng chi nhánh giao + cùng ngày (khách nhắn thêm tối): tạo đơn mới, đơn cũ huỷ có ghi chú | Vừa |
| Kết thúc đơn khi giao không đủ | "Kết thúc" đặt hàng khi không giao tiếp | Có đơn bổ sung tự động `b2b.backorder_on_short` (settings-registry:101) | Có | Giữ; hiển thị rõ nút "Không giao phần còn thiếu" trên chi tiết | Thấp |
| Chuyển chi nhánh xử lý / chi nhánh cửa hàng | Chuyển đơn sang chi nhánh khác của cửa hàng | Chỉ một cửa hàng | Không cần | Cửa hàng 1 chi nhánh. Lưu ý khác: "chi nhánh" ở đây là chi nhánh của khách | Không cần |
| Đặt cọc khi tạo đơn | Khách thanh toán (cọc) khi đặt hàng | Không có | Không cần | Cửa hàng đã bỏ đặt trước/đặt cọc; khách sỉ ghi nợ | Không cần |
| Trạng thái Nháp / Phiếu tạm | Phiếu tạm, lưu tạm nhiều tab | Không có nháp; chỉ Lưu là tạo và giữ hàng ngay (docs/WIP.md 2b) | Thiếu | Trạng thái Nháp (chưa giữ hàng, chưa tính hạn mức), tab nhiều đơn nháp trên màn tạo đơn | Cao |
| Sao chép đơn | Nút Sao chép trên chi tiết | Có ở bảng "Phiếu gần đây" trong form tạo đơn (B2bOrders.tsx:115-125, 213-225); chi tiết đơn không có nút | Làm chưa tốt | Thêm "Sao chép đơn" ở danh sách + chi tiết; hiển thị giá cũ so với giá hiện tại | Cao |
| Sửa đơn | Chỉnh sửa → mở lại màn bán hàng, thêm/xoá/sửa dòng | EditSheet chỉ đổi ngày/địa chỉ (B2bOrders.tsx:342-353) dù API cho sửa dòng khi mới/đã xác nhận (API 143-145) | Làm chưa tốt | Nút "Sửa đơn" mở lại màn tạo đơn với dòng cũ; đơn đã soạn chỉ cho sửa SL qua phiếu giao | Cao |
| Sửa ghi chú / người phụ trách hàng loạt | Sửa người bán, kênh, ghi chú | Không | Thiếu | Gộp vào thao tác hàng loạt (đổi ngày giao, ghi chú) | Thấp |
| Lịch sử thao tác trên đơn | Lịch sử thao tác | Audit log có nhưng không hiện trên đơn sỉ | Thiếu | Tab "Lịch sử" (ai tạo, ai duyệt hạn mức, ai đổi ngày) | Vừa |
| Import hoá đơn từ Excel | Import file mẫu | Nhập hàng loạt từ chat/bảng/ảnh (B2bOrders.tsx:22, bulk/*) | Có (tốt hơn) | Giữ; thêm lối vào từ màn tạo đơn | Thấp |
| Serial/IMEI, bảo hành | Có | Không | Không cần | Trái cây không có serial; lô/hạn đã có | Không cần |

### B. Tạo / sửa đơn (KiotViet: màn Bán hàng, Bán nhanh/Bán thường/Bán giao hàng)

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Nhiều tab đơn mở cùng lúc | Tab Hoá đơn 1, 2, 3… | Một Sheet, tạo xong mới mở đơn khác (B2bOrders.tsx:166) | Thiếu | Tab đơn nháp (nhận điện thoại nhiều khách cùng lúc) | Cao |
| Tìm hàng bằng phím tắt, F6 nhập nhanh/thường | F3 tìm hàng, F4 khách, F6 chế độ, F9 thanh toán | Ô "Gõ mã hàng rồi Enter" + Chọn nhiều hàng (OL.tsx:237-240) | Có một phần | Hiển thị phím tắt: F2 tìm hàng, F4 khách, F8 chọn nhiều, F9 lưu, Ctrl+Enter lưu & in | Vừa |
| Chọn nhiều hàng một lần | Chế độ Chọn nhiều (mobile) | MultiProductPicker (OL.tsx:91-111) | Có | Giữ; thêm lọc nhóm hàng, "hàng khách hay mua" lên đầu | Vừa |
| Hàng khách hay mua / mua gần nhất | Không có (KiotViet không làm sỉ theo khách) | Chỉ có bảng phiếu gần đây | Thiếu | Gợi ý "Khách hay đặt": 8 mặt hàng mua nhiều nhất trong 90 ngày, một chạm thêm | Cao |
| Giảm giá từng dòng, giảm giá cả đơn | Cột Giảm giá (số tiền/%) + ô giảm giá hoá đơn | Không có giảm giá dòng/đơn sỉ; đổi giá bằng cách sửa đơn giá (OL.tsx:174) | Thiếu | Cột Chiết khấu % theo dòng + giảm giá cả đơn (bắt buộc lý do, vượt ngưỡng cần chủ duyệt, thuế tính sau giảm) | Vừa |
| Thuế GTGT theo dòng | Giảm thuế/ thuế theo hàng | Có: chọn 0/5/8/10/Không chịu thuế (OL.tsx:223, WIP 2b) | Có | Giữ | — |
| Gợi ý giá từ giá nhập | Không có | Có (OL.tsx:145-157, `b2b.suggest_margin_bp`) | Có | Giữ; thêm giá bán lần trước của chính khách này | Vừa |
| Giá bán lần trước của khách | Bảng giá theo khách | `PUT /customers/:id/prices` có giá riêng; dòng đơn không hiện giá lần trước | Thiếu | Dưới ô giá: "Lần trước 128.000 (25/11)", cảnh báo khi khác quá 15% | Cao |
| Thu khác, phí giao hàng | Thu khác + phí giao | Chỉ phí khác suy từ tổng−dòng với đơn cũ (MT:56); đơn sỉ mới không có | Thiếu | Dòng "Phí giao hàng" và "Thu khác" (túi/thùng xốp) có thuế riêng nếu cần | Vừa |
| Chi nhánh giao của khách + người nhận | Giao hàng: người nhận, địa chỉ, khu vực | Có chọn địa chỉ/chi nhánh (B2bOrders.tsx:186) | Có | Hiện người nhận + SĐT + giờ nhận hàng của chi nhánh | Vừa |
| Ngày giờ giao / khung giờ | Thời gian giao | Chỉ ngày giao (`deliveryDate`), không có giờ | Thiếu | Khung giờ (trước 6h, 6–8h, 8–10h…) vì nhà hàng cần hàng trước giờ mở cửa | Cao |
| Cảnh báo hạn mức nợ ngay khi chọn khách / thêm hàng | Cảnh báo công nợ khách | Banner chỉ báo quá hạn; vượt hạn mức chỉ biết sau khi lưu (B2bOrders.tsx:184, 130, 167) | Làm chưa tốt | Thanh hạn mức: nợ hiện tại + đơn này so với hạn mức, đổi màu theo ngưỡng; chặn trước khi lưu | Cao |
| Khách mới nhanh tại màn đơn | Dấu + thêm khách | Phải sang màn khách (CustomerSelect không có thêm nhanh) | Thiếu | Thêm khách + 1 chi nhánh ngay trong ô chọn | Vừa |
| Báo giá → đơn | Không có | Có chế độ "Từ báo giá" (B2bOrders.tsx:189-207); báo giá chưa hiện thuế đủ | Làm chưa tốt | Hiển thị so sánh giá báo và giá hiện tại; báo giá hết hạn vẫn dùng được nhưng cảnh báo | Vừa |
| Đơn lặp | Không có | Mẫu lặp 08:00 hàng tuần (Recurring.tsx:31) | Làm chưa tốt | Xem trước đơn ngày mai, bỏ qua một ngày, đổi SL một lần, báo thiếu hàng trước 1 ngày; `LinesEditor` cũ chưa chọn nhiều/thuế (WIP 2b) | Vừa |
| Nhập hàng loạt chat / bảng / ảnh | Import Excel | Có 3 chế độ + lô nhập (bulk/*) | Có | Giữ; lối vào từ màn tạo đơn | Thấp |
| Kiểm tra tồn khả dụng khi nhập SL | Cảnh báo tồn | Chỉ biết thiếu sau khi lưu ("không đủ tồn khả dụng", B2bOrders.tsx:170) | Làm chưa tốt | Dưới SL: "Tồn khả dụng 40 kg · lô HSD 03/12", đủ/thiếu; thiếu thì đề nghị "gom vào PO" | Cao |
| Ghi chú theo dòng | Ghi chú hàng hoá | Không (chỉ ghi chú đơn) | Thiếu | Ghi chú dòng ("chín vừa", "xanh") in cả lên phiếu soạn | Cao |
| Lưu & in / Lưu & gửi Zalo | Thanh toán + in | Chỉ "Lưu"; WIP ghi chưa có "Lưu và in" | Thiếu | Nút Lưu, "Lưu & gửi Zalo" | Vừa |

### C. Soạn và giao theo chi nhánh (KiotViet: giao hàng trong hoá đơn, đối tác vận chuyển)

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Bảng việc soạn/giao dạng cột | Trạng thái giao hàng, lọc đối tác | Kanban 3 cột Cần soạn/Đang soạn/Đang giao (DS.tsx:19-72) | Có | Giữ | — |
| Soạn gộp theo mặt hàng (tổng hợp nhiều đơn) | Không có | Không có, soạn từng đơn một | Thiếu | "Danh sách soạn gộp": mỗi mặt hàng tổng kg cần lấy + chia theo chi nhánh/đơn, quét lô một lần | Cao |
| Nhóm theo tuyến / chi nhánh khách | Khu vực giao hàng, đối tác | Không nhóm; bảng giao khu vực chỉ dùng cho đơn online (online-orders.ts:364) | Thiếu | Nhóm thẻ theo tuyến (Tây Hồ, Cầu Giấy…), sắp theo khung giờ | Cao |
| In phiếu soạn / phiếu giao | In hoá đơn, in vận đơn | Không có PDF cho đơn/phiếu giao (chỉ `/invoices/:id/pdf`, `/quotes/:id/pdf`) | Thiếu | PDF phiếu soạn (theo lô, vị trí, ghi chú dòng) và phiếu giao 2 liên (có/không giá), ô ký nhận | Cao |
| Quét lô FEFO khi soạn | Lô, hạn sử dụng | Có (DS.tsx:147-170, API 269) | Có | Giữ | — |
| Xác nhận giao: thực giao, từ chối kèm lý do, đơn bổ sung | Xác nhận giao, chuyển hoàn | Có (DS.tsx:228-265) | Có | Thêm ảnh hàng giao / chữ ký nhận | Vừa |
| Thu tiền khi giao (khách trả ngay) | Khách thanh toán trên hoá đơn | Không: chỉ ghi nợ rồi thu sau (confirm không có phương thức thanh toán, API 392+) | Thiếu | Ở bước xác nhận giao: "Khách trả ngay" tiền mặt hoặc QR, tạo phiếu thu tự gạch HĐ vừa lập | Cao |
| Giao thất bại / giao lại | Hoàn/thất bại | Có (DS.tsx:184-199) | Có | Giữ; đề xuất giao lại ngày kế | Thấp |
| Hàng thiếu: chờ hàng về | Không có | Có chờ hàng/đơn đặt NCC (B2bOrders.tsx:274) | Có | Giữ | — |
| Đối tác vận chuyển ngoài (GHN, Ahamove…) | Tích hợp | Không | Không cần | Cửa hàng tự giao; chỉ cần tên người giao/biển số | Không cần |

### D. Hoá đơn sỉ

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Danh sách + chi tiết hoá đơn | Hoá đơn: lọc, mở rộng | Có (INV.tsx:11-60), chi tiết panel | Có | Giữ FilterBar; thêm ô tích chọn + thao tác hàng loạt | Vừa |
| Phát hành HĐĐT từng cái/hàng loạt | Chuyển/Phát hành HĐĐT hàng loạt | Từng cái (INV.tsx:103) | Làm chưa tốt | Tích nhiều HĐ → Phát hành hàng loạt, báo lỗi từng cái | Vừa |
| Mẫu in có QR thanh toán | Token `{Ma_QR}` trên mẫu in | PDF hoá đơn (`/invoices/:id/pdf`) chưa chắc có QR; QR chỉ trên màn (INV.tsx:62-80) | Làm chưa tốt | In/PDF có VietQR đúng số còn nợ + mã nội dung HDS… | Cao |
| Gửi hoá đơn cho khách qua Zalo | Chia sẻ Zalo/Messenger | Chưa có mẫu tin cho hoá đơn (MT chỉ có đơn, báo giá, nhắc nợ, PO) | Thiếu | Mẫu "Gửi hoá đơn" kèm link PDF + QR | Cao |
| Lịch sử thanh toán trên hoá đơn | Tab Lịch sử thanh toán | Có "Đã thu / gạch nợ" (INV.tsx:119) | Có | Giữ | — |
| Hoá đơn thay thế khi sai thông tin | Huỷ + tạo mới | `kind=replacement` có nhãn nhưng chưa thấy nút | Thiếu | Nút "Lập hoá đơn thay thế" khi sai MST/tên (chưa HĐĐT) | Vừa |

### E. Công nợ và thu nợ QR

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Thu nợ hoá đơn qua QR, tự xác nhận | Tạo QR trên chi tiết hoá đơn, tự tạo phiếu | Có theo từng hoá đơn (INV.tsx:62-80, sepay.ts:101) | Có | Giữ | — |
| QR một lần cho nhiều hoá đơn của khách | Không có | Không: mỗi QR một hoá đơn; thu nợ gộp phải nhập tay (DB.tsx:112) | Thiếu | "Thu nợ QR" ở sao kê khách: chọn hoá đơn (hoặc tự gạch cũ nhất), một QR cho tổng, tự gạch khi tiền về | Cao |
| Trạng thái chờ tiền về thời gian thực | Thông báo trên Tổng quan + app | Phải tải lại (INV.tsx:62 không thấy poll) | Làm chưa tốt | Màn "Đang chờ chuyển khoản…" tự cập nhật → "Đã nhận 6.215.000đ" | Vừa |
| Khách chuyển thiếu / thừa / sai nội dung | Xác nhận thanh toán thủ công | Giao dịch chưa khớp ở màn Ngân hàng, gán tay (Bank.tsx:108); hoá đơn sỉ nhận mọi số tiền, phần dư thành số dư có (SEPAY.md:38) | Làm chưa tốt | Gợi ý khớp (đúng số tiền, tên người chuyển, hoá đơn cũ nhất) 1 chạm + báo "thu thiếu 200.000đ, còn nợ" | Cao |
| Tuổi nợ + sao kê khách | Công nợ khách hàng | Có (DB.tsx:114-155, sao kê 157+) | Có | Thêm nút Thu nợ QR, Gửi Zalo ngay trên dòng khách | Vừa |
| Nhắc nợ qua Zalo | Không có | Có Sheet nhắc nợ (MT:99, DB.tsx:18) | Có | Mẫu nhắc 3 mức (sắp đến hạn, quá hạn, quá hạn nặng) + kèm QR | Vừa |
| Hạn mức vượt: xử lý | Cảnh báo | Chặn, gửi chủ duyệt (kit.tsx:188, API 33) | Có | Cho 3 lối: thu bớt nợ bằng QR, gửi duyệt, giảm đơn | Vừa |

### F. Trả hàng sỉ và hoá đơn điều chỉnh

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Trả hàng theo hoá đơn | Hoá đơn hoàn thành → Trả hàng | Có (ReturnSheet B2bOrders.tsx:356, API 549) | Có | Giữ | — |
| Chọn cách hoàn tiền (trừ nợ / tiền mặt / giữ số dư) | Phiếu chi trả khách | Không chọn: chỉ tạo HĐ điều chỉnh âm giảm công nợ (API 549-690) | Thiếu | Chọn hình thức khi khách đã trả đủ hoá đơn: hoàn tiền mặt/chuyển khoản hoặc giữ số dư có | Cao |
| Nhập lại kho vs huỷ (hao hụt) theo từng dòng | Trả hàng nhập kho | Có `restock` + lý do (API 556-560) | Có | Hiển thị rõ: trái cây dập nát thường không nhập lại, chuyển sang hao hụt | Vừa |
| Thuế hiển thị trong phiếu trả | — | HĐ điều chỉnh có thuế theo dòng gốc? chưa hiển thị trước khi xác nhận | Làm chưa tốt | Xem trước: tiền hàng, thuế hoàn, tổng giảm công nợ | Cao |
| Ngưỡng thời gian trả hàng | — | Không giới hạn (chỉ chặn kỳ khoá, API 566) | Thiếu | Cảnh báo quá N ngày (trái cây: 1–2 ngày) và cần chủ duyệt | Vừa |
| HĐ điều chỉnh gắn HĐĐT | Phát hành HĐĐT điều chỉnh | Có (INV.tsx:124-127) | Có | Hiển thị liên kết hoá đơn gốc ↔ điều chỉnh trên cả hai | Vừa |
| Đổi hàng (trả + bán mới trong một thao tác) | Đổi trả | POS có Exchange, sỉ không | Thiếu | Không ưu tiên: sỉ thường trừ vào đơn kế tiếp bằng số dư có | Thấp |

### G. Mẫu tin Zalo

| Tính năng | KiotViet | Rau Huy Hùng hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Chia sẻ hoá đơn qua Zalo/Messenger | Chia sẻ ảnh hoá đơn | Sheet xem trước, sửa, Chia sẻ/Sao chép cho 4 loại tin (MT:26, 51, 82, 99) | Có một phần | Thêm mẫu: đang soạn/đã giao, hoá đơn + QR, xác nhận đã nhận tiền, cảm ơn, đơn thiếu hàng | Cao |
| Chọn mẫu / sửa mẫu | — | Mẫu cố định trong code, người dùng chỉ sửa văn bản từng lần | Thiếu | Chủ cửa hàng sửa mẫu có biến {tên_khách}, {mã_đơn}, {tổng}; xem trước | Vừa |
| Ngôn xưng theo khách | — | "anh/chị" cố định | Thiếu | Trường xưng hô (anh/chị/cô/chú/bên mình) trong hồ sơ khách | Thấp |

## 2. Edge case còn thiếu

1. Khách nhắn thêm hàng lúc 22h khi đơn ngày mai đã "Đã xác nhận" nhưng chưa soạn. UI chỉ cho đổi ngày/địa chỉ (B2bOrders.tsx:342) dù API cho sửa dòng (API 143). Cần "Sửa đơn" đầy đủ và cảnh báo nếu hàng giữ theo lô bị đổi.
2. Khách có 4 chi nhánh cùng gọi một ngày: hiện tạo 4 đơn rời, phiếu soạn 4 lần. Cần soạn gộp theo mặt hàng rồi chia chi nhánh, in 4 phiếu giao một lần.
3. Đơn chạm hạn mức nhưng khách đang đứng chuyển khoản: hiện chặn rồi chờ chủ duyệt. Cần lối "thu bớt nợ bằng QR rồi tự mở chặn" và hiển thị số tiền cần thu để đủ hạn mức.
4. Khách chuyển khoản gộp 3 hoá đơn nhưng nội dung chỉ ghi một mã HDS. Hệ thống nhận mọi số tiền cho hoá đơn đó, phần dư thành số dư có (SEPAY.md:38); chưa gợi ý tự gạch sang hoá đơn cũ nhất, nhân viên phải đối soát tay.
5. Khách chuyển thiếu 200.000đ do tự trừ hàng hỏng: không có đường 1 chạm "chấp nhận thiếu → ghi chiết khấu/xoá nợ có lý do" (chỉ có điều chỉnh công nợ ở DB.tsx:170, mở từ sao kê).
6. Hàng cân thực tế khi giao lệch so với đặt (đặt 12 kg, cân 12,350): tổng hoá đơn khác tổng đơn. Cần hiển thị "chênh +350 g, +54.000đ" ở bước xác nhận giao và ghi vào tin gửi khách (đã có `WEIGHT_NOTE` nhưng chưa có chênh lệch).
7. Trả hàng sau 3 ngày: trái cây đã hết hạn dùng nhưng hệ thống vẫn cho nhập lại kho đúng lô gốc (API 570-600). Cần mặc định "Huỷ / hao hụt" khi quá hạn dùng của lô và cảnh báo.
8. Trả hàng khi khách đã trả đủ tiền: HĐ điều chỉnh làm công nợ âm (khách dư có) nhưng không có bước hoàn tiền hay cấn vào đơn sau.
9. Huỷ đơn đã soạn một phần: nhả hàng giữ; phiếu soạn đã in vẫn nằm trong tay thủ kho. Cần cờ "Phiếu soạn đã bị huỷ" khi mở lại.
10. Hai nhân viên cùng tạo đơn cho một khách trong 5 phút (khách gọi hai lần): không cảnh báo trùng. Cần banner "Khách đã có đơn ngày 01/12 tạo 10 phút trước — mở đơn đó?" để gộp.
11. Ngày lễ / cuối tuần: đơn lặp vẫn sinh. Cần chọn ngày bỏ qua và báo trước khi nhà cung cấp nghỉ.
12. Nhập hàng loạt từ ảnh: ô "cần xem" nhiều nhưng không có phím tắt duyệt nhanh bằng bàn phím trên điện thoại; không lưu lại ảnh gốc gắn vào đơn (xem WIP ảnh).
13. Thuế: đơn nhiều mức 5%, 8% làm tròn từng dòng (WIP 2b). Khách đối chiếu bằng máy tính cộng tổng có thể lệch vài đồng. Cần ghi chú "thuế làm tròn từng dòng" trên hoá đơn và tin gửi.
14. Hoá đơn đã phát hành HĐĐT mà khách báo sai MST: cần luồng "Thay thế / Điều chỉnh thông tin" thay vì chỉ điều chỉnh số lượng.

## 3. Làm chưa tốt (UX, dữ liệu, quyền)

- **Tạo đơn trong Sheet**: Sheet rộng trên PC nhưng không có tab nhiều đơn, không phím tắt, không nháp; trên điện thoại thẻ dòng ổn nhưng thanh dưới thiếu tóm tắt hạn mức (B2bOrders.tsx:156-164).
- **Danh sách đơn thiếu thông tin tiền**: không biết đơn nào đã thu, còn nợ (API 83-103 không trả `paid`); phải mở hoá đơn từng cái.
- **Chi tiết đơn nhiều nút rời**: "Giữ hàng lại", "Soạn hàng", "Đổi ngày/địa chỉ", "Trả hàng", "Huỷ đơn" xếp một hàng không phân cấp (B2bOrders.tsx:303-311); thiếu nút chính theo trạng thái và thiếu dòng thời gian trạng thái.
- **Phiếu giao không in được**: thủ kho phải cầm điện thoại; nhà hàng cần tờ ký nhận.
- **QR thu nợ chỉ nằm ở hoá đơn**: không có trên sao kê khách và không có ở bước xác nhận giao.
- **Quyền**: nhân viên không có `prices.view_cost` chỉ thấy giá gợi ý (đúng); cần kiểm tra chiết khấu dòng/đơn mới (nếu làm) dùng quyền `b2b.approve` và không để lộ giá vốn ở tin Zalo. Mẫu tin do chủ sửa; nhân viên không sửa mẫu, chỉ sửa nội dung từng lần gửi.
- **Tin Zalo**: không đưa ghi chú nội bộ (đúng, WIP); cần chặn đưa giá vốn nếu sau này thêm biến.
- **Dữ liệu**: đơn không lưu khung giờ giao, người phụ trách, người nhận riêng theo đơn; ghi chú theo dòng chưa có cột.

## 4. 10 khoảng trống quan trọng nhất

1. Nháp + nhiều tab đơn trên màn tạo đơn (thay Sheet).
2. Sửa đơn đầy đủ (dòng hàng) cho đơn mới/đã xác nhận.
3. Cột đã thu / còn nợ + lọc thanh toán + thao tác hàng loạt trên danh sách đơn.
4. Cảnh báo hạn mức + tồn khả dụng ngay khi nhập (không đợi lưu).
5. Giá lần trước của khách + hàng khách hay đặt + ghi chú dòng.
6. Khung giờ giao + soạn gộp theo mặt hàng + nhóm theo tuyến/chi nhánh.
7. In phiếu soạn và phiếu giao (ký nhận), PDF hoá đơn có QR.
8. Thu tiền ngay khi giao (tiền mặt/QR) và thu nợ QR một lần cho nhiều hoá đơn, tự xác nhận.
9. Trả hàng: chọn cách hoàn (trừ nợ / hoàn tiền / số dư), xem trước thuế, hao hụt thay vì nhập kho.
10. Mẫu tin Zalo đủ vòng đời (đang soạn, giao xong, hoá đơn + QR, nhắc nợ, đã nhận tiền) + chủ sửa mẫu.

## 5. Bổ sung theo yêu cầu chủ: công ty mẹ nhiều chi nhánh, và nhập đơn hàng loạt

Nguyên tắc: giữ màn hiện có (menu, tên gọi, FilterBar/KpiRow/DataTable, Sheet "Tạo đơn bán sỉ", DetailPanel công nợ), chỉ thêm khối còn thiếu.

### 5.1 Một khách (công ty mẹ) nhiều chi nhánh: code làm đúng tới đâu

| Việc | Hiện tại (file:dòng) | Kết luận |
|---|---|---|
| Chi nhánh = địa chỉ của khách, mã KH-0007-CN01 | `customer_addresses.code` (migrations/0054_b2b_vat_branch.sql, `routes/customers.ts:205-232, 370-393`), mỗi địa chỉ có người nhận riêng | Có |
| Đơn chọn chi nhánh giao | `orders.address_id`, chọn ở B2bOrders.tsx:186 | Có |
| Phiếu giao riêng theo chi nhánh | `deliveries.address_id` (migrations/0003:109), một đơn một phiếu | Có (mỗi đơn một chi nhánh) |
| Mỗi chi nhánh bill/hoá đơn RIÊNG | Hoá đơn sinh từ đơn nên tách theo đơn; người mua lấy từ khách mẹ (`b2b-invoice.ts:47, 82`: tên, MST, địa chỉ xuất hoá đơn = `customers.billing_address`) | Đúng một phần: hoá đơn không lưu `address_id` chi nhánh, PDF/HĐĐT không in địa chỉ giao chi nhánh (chỉ dùng làm dự phòng khi thiếu địa chỉ xuất hoá đơn, `b2b-invoice.ts:49`) |
| Công nợ và hạn mức tính chung công ty mẹ | `invoices.customer_id`, `/debts/receivables` và `/debts/statements/customer/:id` gom theo khách (`debts.ts:155, 653-670`); hạn mức theo khách | Đúng |
| Công nợ gom theo chi nhánh (dư nợ từng chi nhánh + tổng) | Không có: sao kê và tuổi nợ chỉ một dòng cho cả khách (`debts.ts:653+`, Debts.tsx:157+) | Thiếu |
| Danh sách đơn/hoá đơn lọc theo chi nhánh | Chỉ lọc theo khách (B2bOrders.tsx:57, INV.tsx:30); API `/b2b/orders` và `/invoices` không có `addressId` | Thiếu |
| Thu nợ một lần nhiều hoá đơn nhiều chi nhánh | Thu tiền "tự gạch cũ nhất" hoặc "chọn hoá đơn" có sẵn (Debts.tsx:130-138), không hiện chi nhánh; QR chỉ theo từng hoá đơn (INV.tsx:62) | Một phần: có phân bổ, thiếu cột chi nhánh và QR theo tổng |
| Vượt hạn mức khi cộng các chi nhánh | Hạn mức theo khách mẹ nên cộng tự nhiên | Đúng; thiếu hiển thị "chi nhánh nào đang chiếm" |
| Bảng kê cuối tháng theo chi nhánh cho công ty mẹ | Sao kê theo khách có lọc ngày (Debts.tsx:23); xuất công nợ theo khách (Exports.tsx:11) | Thiếu: không nhóm theo chi nhánh, không PDF bảng kê gửi khách |
| Hoá đơn GTGT theo tên/MST công ty mẹ, địa chỉ giao chi nhánh | Tên + MST mẹ có; địa chỉ giao chi nhánh không in | Thiếu (ghi "Giao tại KH-0007-CN02: ..." trên hoá đơn/PDF) |
| Giá riêng theo chi nhánh | Giá theo khách mẹ (`PUT /customers/:id/prices`) | Đúng, giữ chung |

Đề xuất: thêm `invoices.address_id` (copy từ đơn), `addressId` vào bộ lọc `/b2b/orders`, `/invoices` và nhóm theo chi nhánh trong sao kê; không đổi mô hình khách.

Edge case: (a) chi nhánh ngừng hoạt động nhưng còn hoá đơn nợ: vẫn hiện trong sao kê; (b) khách chuyển khoản ghi mã CN02 nhưng tiền trả chung: phân bổ cũ nhất trước, cho đổi sang "theo chi nhánh"; (c) hai chi nhánh cùng nhận một đơn lớn: tách thành hai đơn (nhập hàng loạt đã làm: mỗi chi nhánh một đơn, SheetMode.tsx:498); (d) hạn mức chung bị một chi nhánh dùng hết khiến chi nhánh khác bị chặn: banner nêu rõ nợ theo chi nhánh.

### 5.2 Nhập đơn hàng loạt trong luồng tạo đơn

Hiện có: nút "Nhập hàng loạt" trên danh sách (B2bOrders.tsx:51), màn `/b2b-orders/bulk` với 3 nguồn Ảnh bảng / Chat / Bảng dán (bulk/BulkImport.tsx:40), tab Quy chuẩn tên gọi, Lô đã nhập, Cột Excel (BatchesTab, NamingTab, ColumnMapTab), khớp tên, ô "cần xem", mỗi chi nhánh 1 đơn (SheetMode.tsx:498).

Thiếu so với KiotViet "Import hoá đơn" và so với yêu cầu chủ:
| Việc | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|
| Lối vào trong Sheet "Tạo đơn bán sỉ" (không chỉ nút trên danh sách) | Thiếu: Sheet chỉ có "Nhập hàng"/"Từ báo giá" (B2bOrders.tsx:189) | Thêm lựa chọn thứ 3 "Nhập từ ảnh / tin nhắn / Excel" giữ khách đã chọn, chuyển sang màn bulk với khách + ngày giao điền sẵn | Cao |
| Tải file mẫu Excel + hướng dẫn cột | Thiếu file mẫu tải về (có ColumnMapTab nhưng không có mẫu) | Nút "Tải file mẫu" (cột: Mã khách/CN, Mã hàng, SL, Đơn giá, Thuế, Ngày giao, Ghi chú) | Vừa |
| Báo lỗi theo dòng với số dòng, tải danh sách lỗi | Một phần: "cần xem" theo ô, không có danh sách lỗi tải về | Bảng "Dòng lỗi" (dòng 7: không khớp hàng; dòng 12: SL không hợp lệ) | Vừa |
| Xử lý trùng (đã có đơn chi nhánh đó ngày đó) | Thiếu | Cảnh báo "CN02 đã có đơn DS-... ngày 01/12": Cộng thêm vào đơn đó / Tạo đơn mới / Bỏ qua | Cao |
| Tuỳ chọn khi nhập (ngày giao chung, thuế mặc định, giữ hàng ngay hay để nháp) | Một phần (ngày giao, địa chỉ ở BulkImport.tsx:130-139) | Khối "Tuỳ chọn nhập" | Vừa |
| Xem trước hạn mức khi tạo nhiều đơn của nhiều chi nhánh | Có thẻ "Hạn mức công nợ" (SheetMode.tsx:490) | Giữ; cộng cả khách mẹ | — |

## 6. Đề xuất nghiệp vụ (chờ chủ duyệt)

**Nghiệp vụ hiện tại GIỮ NGUYÊN** (tiền, kho, công nợ, thuế theo dòng, công ty mẹ – chi nhánh, chứng từ bất biến, hạn mức tính trên tổng đã gồm thuế). Bảng dưới chỉ là đề xuất; chưa vẽ vào concept như đã có. Artboard nào cần đề xuất sẽ ghi "(đề xuất, chờ duyệt)".

Mỗi mục: quy tắc đề xuất | lý do | dữ liệu/API (migration?) | tuân thủ CLAUDE.md.

| # | Quy tắc mới | Lý do | Dữ liệu / API | Quy ước |
|---|---|---|---|---|
| N1 | Đơn có trạng thái **Nháp**: chưa giữ lô, chưa tính vào hạn mức, sửa/xoá tự do; "Lưu và giữ hàng" mới kiểm hạn mức rồi giữ tồn FEFO | KiotViet "Phiếu tạm"; nhận điện thoại nhiều khách cùng lúc | Thêm status `draft` cho `orders` (migration mới, đã có nhãn `draft` trong `ORDER_STATUS`); `POST /b2b/orders` nhận `draft:true` | Ghi trong một `db.batch` + `auditStmt`; chuyển nháp → xác nhận dùng `onceStmt` + `assertStmt` kiểm hạn mức và tồn |
| N2 | **Sửa đơn có dòng hàng** khi mới/đã xác nhận: tính lại giữ lô trong một batch, tổng đổi thì kiểm lại hạn mức bằng số chênh; đã soạn chỉ chỉnh SL ở phiếu giao | KiotViet "Chỉnh sửa" mở lại màn bán hàng; khách đổi số lượng buổi tối | API `PUT /b2b/orders/:id` đã nhận `lines` (b2b.ts:143); chỉ thiếu UI, không migration | `assertStmt` trạng thái + hạn mức ở đầu batch; audit trước/sau |
| N3 | **Hạn mức kiểm theo khách mẹ trước khi lưu**: cộng dư nợ mọi chi nhánh + đơn đang mở chưa lập hoá đơn + đơn này; vượt thì hiện 3 lối: thu bớt nợ QR, gửi chủ duyệt, giảm đơn | Thực tế: biết vượt sau khi lưu rất mất công; hạn mức chung công ty mẹ | `GET /customers/:id` đã có `debt`; thêm `openOrdersTotal` vào `debt` (không migration) | Chỉ đọc; quyết định duyệt vẫn qua `order.credit_override` (b2b.ts:33) |
| N4 | **Hoá đơn lưu chi nhánh giao** (`invoices.address_id` = địa chỉ của đơn); PDF/HĐĐT ghi "Giao tại KH-0007-CN02 …" còn người mua giữ tên/MST công ty mẹ | Nghiệp vụ chủ yêu cầu; đối soát theo chi nhánh | Migration thêm cột + điền từ `orders.address_id`; không sửa hoá đơn đã phát hành (hoá đơn cũ để trống) | Hoá đơn phát hành bất biến: chỉ đổ dữ liệu cột mới cho bản chưa phát hành, bản đã phát hành để NULL và lấy từ đơn khi hiển thị |
| N5 | **Công nợ gom theo chi nhánh**: sao kê khách mẹ hiện dư nợ từng chi nhánh + tổng; thu một lần phân bổ cũ nhất trước hoặc chọn hoá đơn, mỗi dòng gạch ghi chi nhánh | Chủ yêu cầu; kế toán đối soát cuối tháng | `/debts/statements/customer/:id?groupBy=branch` (join `invoices.address_id`); không đổi bảng `debt_allocations` | Bảng gạch nợ là chứng từ đảo được, không sửa; phân bổ trong một batch kèm `auditStmt` |
| N6 | **QR thu nợ theo tổng** cho nhiều hoá đơn: mã nội dung riêng cho đợt thu (khoản chờ), khi SePay báo tiền về thì tự gạch cũ nhất trước; thiếu tiền: gạch tới đâu hết tiền; dư: số dư có của khách | KiotViet thu nợ QR từng hoá đơn; chủ cần một QR cho nhiều chi nhánh | Bảng yêu cầu thu mới (cùng kiểu `pos_qr_requests`, migration); webhook SePay đã có (`sepay.ts`) | `onceStmt` theo mã giao dịch ngân hàng để không gạch hai lần; ghi `debt_payments` + `debt_allocations` + audit trong một batch |
| N7 | **Chấp nhận thiếu một chạm**: khách chuyển thiếu dưới ngưỡng (`debt.small_writeoff_vnd`) thì "ghi chiết khấu/xoá nợ" kèm lý do, quản lý duyệt; trên ngưỡng cần chủ | Thực tế: khách tự trừ hàng hỏng | Dùng `debt_adjustments` có sẵn (`debts.ts:447`); thêm tham số vào `settings-registry.ts` (không migration bảng) | Chứng từ điều chỉnh, không sửa số cũ; khai báo tham số mới trong `settings-registry.ts` |
| N8 | **Thu tiền khi giao**: bước "Xác nhận giao" có "Khách trả ngay" (tiền mặt vào quỹ ca / QR); hệ thống lập hoá đơn rồi phiếu thu tự gạch hoá đơn đó | KiotViet thanh toán ngay trên hoá đơn; quán trả tiền mặt cho shipper | `POST /deliveries/:id/confirm` thêm `paid:{method, amount}`; không migration (dùng `debt_payments`) | Hoá đơn + phiếu thu + gạch nợ trong cùng batch với xuất kho thật (`confirm` đã một batch); `assertPeriodOpen` |
| N9 | **Chênh lệch cân khi giao**: tổng hoá đơn theo số thực giao; hiện "đặt 12,000 · giao 12,350 · +54.000đ" và ghi vào tin gửi khách; chênh quá ±5% cần ghi lý do | Thực tế hàng cân theo kg | Không migration (đã có `deliveredMilli`); thêm ngưỡng vào settings | Số lượng milli nguyên; audit lý do |
| N10 | **Trả hàng sỉ chọn cách hoàn**: khách còn nợ thì trừ vào nợ; đã trả đủ thì chọn hoàn tiền (phiếu chi) hoặc giữ số dư có; lô quá hạn dùng mặc định "Huỷ/hao hụt", không nhập lại kho; quá N ngày kể từ ngày giao cần quản lý duyệt | KiotViet trả theo hoá đơn có phiếu chi; trái cây hỏng nhanh | `POST /b2b/orders/:id/returns` thêm `refund:{mode}`; tham số `b2b.return_max_days` (settings-registry); không migration bảng | Hoá đơn điều chỉnh là chứng từ đảo, không sửa hoá đơn gốc; `assertPeriodOpen` (đã có b2b.ts:566); mọi ghi trong một batch kèm `assertStmt` số trả ≤ số đã giao |
| N11 | **Cảnh báo trùng đơn**: cùng khách mẹ, cùng chi nhánh, cùng ngày giao đã có đơn mở: hỏi Cộng thêm vào đơn đó / Tạo đơn mới | Khách gọi hai lần; nhập hàng loạt lặp lại | Truy vấn đọc `GET /b2b/orders?customerId&addressId&deliveryDate`; không migration | Chỉ đọc; cộng thêm thực hiện bằng `PUT` đơn trong một batch |
| N12 | **Khung giờ giao** + người nhận theo đơn; phiếu soạn gộp theo mặt hàng, sắp theo giờ giao sớm nhất | Nhà hàng cần hàng trước giờ mở cửa | Migration thêm `orders.delivery_window` (TEXT, ví dụ `06:00-08:00`); danh mục khung giờ trong settings | Không ảnh hưởng chứng từ đã khoá |
| N13 | **Chiết khấu dòng/đơn** có lý do bắt buộc, vượt `b2b.max_discount_bp` cần `b2b.approve`; thuế tính sau chiết khấu, làm tròn từng dòng như hiện tại | KiotViet giảm giá dòng + toàn đơn | Thêm `order_lines.discount_amount`, `orders.discount_total` (migration); tham số mới | Tiền số nguyên VND; hoá đơn bất biến sau phát hành; không lộ giá vốn |
| N14 | **Mẫu tin Zalo do chủ sửa**, biến cố định, không có biến giá vốn/ghi chú nội bộ; nhân viên chỉ sửa từng lần gửi | Thực tế cửa hàng đổi lời chào/hotline | Thêm khoá `message.tpl.*` vào `settings-registry.ts` (không migration); nhớ cập nhật `e2e/settings.mjs` nếu thêm nhóm | Quyền `settings.write` của chủ; validate zod độ dài và biến hợp lệ |
| N15 | **Nhập hàng loạt có xử lý trùng/báo lỗi dòng**: dòng lỗi có số dòng, tải CSV lỗi; chọn Cộng thêm / Đơn mới / Bỏ qua khi trùng; tạo nhiều đơn trong một lô, mỗi đơn một batch, lỗi đơn nào chỉ ảnh hưởng đơn đó | KiotViet Import hoá đơn báo lỗi dòng; chủ yêu cầu | Dùng `bulk_batches` (migration 0051); thêm trường `duplicate_action` vào yêu cầu tạo, không migration | Mỗi đơn `onceStmt` theo `clientUuid` để chạy lại không tạo trùng |

Lưu ý nhất quán với WIP/CLAUDE.md: hạn mức tính trên `orders.total` đã gồm thuế (chủ chốt 30/11), thuế làm tròn từng dòng, quyền xem giá vốn không đổi.

## 7. Danh sách màn cho concept (dựng bằng Astryx)

Nguyên tắc chung: bố cục và thao tác giống KiotViet (cột lọc trái + bảng + mở rộng dòng/tab chi tiết, tìm nâng cao, chọn cột, thao tác hàng loạt, phím tắt), giữ màu #1d7f46, logo, menu Rau Huy Hùng và nghiệp vụ hiện tại. Mọi màn có 4 trạng thái: đang tải (khung xương), rỗng (kèm nút hành động), lỗi (banner + thử lại), không quyền (ẩn nút / hiện khoá). Dữ liệu mẫu chung: khách Nhà hàng Sen Hồ Tây KH-0007 (CN01 Quảng An, CN02 Lạc Long Quân, CN03 Trần Thái Tông; hạn mức 30.000.000đ, dư nợ chung 6.215.000đ), Chuỗi cà phê Góc Phố KH-0003 (4 chi nhánh, vượt hạn mức), Trường MN Hoa Sen KH-0015; hàng: Táo Envy NZ 154.000đ/kg, Cam Mỹ 86.000đ/kg, Xoài cát Hoà Lộc 63.000đ/kg, Nước ép cam chai 330ml 25.000đ (thuế 8%); mã DS-20261130-0012, HD000123, GH-20261201-0003.

Quyền: xem `b2b.view`; tạo/sửa `b2b.write`; giá nhập `prices.view_cost`; duyệt `b2b.approve`; vượt hạn mức `b2b.credit_override`; soạn/giao `b2b.deliver`; công nợ `debt.view`/`debt.write`; phát hành HĐĐT `invoices.issue`.

| # | Màn (route) | Mục đích | Vùng / khối (bố cục KiotViet) | Trạng thái cần vẽ | Điện thoại | Làm tốt hơn KiotViet |
|---|---|---|---|---|---|---|
| 1 | Danh sách đơn sỉ `/b2b-orders` | Quản lý đơn như "Hoá đơn" của KiotViet | Cột lọc trái (thời gian, chi nhánh giao, trạng thái tích nhiều, thanh toán, khung giờ, người phụ trách) · ô tìm nâng cao (mã đơn, mã/tên hàng, mã/SĐT khách, mã chi nhánh, số HĐ, ghi chú) · nút chọn cột · KPI · bảng có ô tích chọn · bấm dòng mở rộng 4 tab (Thông tin, Phiếu giao, Hoá đơn & thu tiền, Lịch sử) · thanh thao tác hàng loạt (soạn, in phiếu soạn tổng, Zalo, gộp đơn, đổi ngày, xuất tổng quan/chi tiết) · nút Nhập từ ảnh · tin nhắn · Excel, + Tạo đơn | Rỗng (chưa có đơn / lọc không khớp), tải, lỗi, không có `b2b.write` thì ẩn Tạo đơn | Thẻ đơn, ngăn lọc dưới lên, quét/tìm, chọn nhiều bằng nhấn giữ | Cột Đã thu / Còn nợ + chip Quá hạn; gom theo khách mẹ / chi nhánh; khung giờ giao |
| 2 | Chi tiết đơn `/b2b-orders/:id` | Xem và xử lý một đơn | Tiêu đề + trạng thái · KPI (giá trị, công nợ công ty mẹ, hạn mức còn, quá hạn) · bảng hàng (thuế dòng, giữ lô) · nút chính theo trạng thái · cột phải: phiếu giao & hoá đơn, công nợ theo chi nhánh, lịch sử | Chờ hàng, đơn bị chặn công nợ, đã huỷ | Một cột, thanh dưới có tổng + nút chính | Dòng thời gian trạng thái; nợ theo chi nhánh |
| 3 | Tạo / sửa đơn (Sheet trên `/b2b-orders`, nên thành màn `/b2b-orders/new`) | Màn bán hàng sỉ | Tab nhiều đơn · ô khách (F4) + chi nhánh giao + ngày/khung giờ · thanh hạn mức công ty mẹ · ô gõ mã hàng (F2) + Chọn nhiều (F8) · lưới hàng (tồn, SL, giá, thuế, thành tiền) · cột phải phiếu gần đây · chân: Lưu (F9) | Dòng thiếu SL, vượt hạn mức, thiếu tồn, trùng đơn | Thẻ dòng + thanh dưới | Giá lần trước, "khách hay đặt", tồn từng dòng (một số ý là đề xuất nghiệp vụ, đánh dấu riêng) |
| 4 | Hộp thoại vượt hạn mức | Xử lý đơn bị chặn | Cơ cấu nợ theo chi nhánh, 3 lối ra | Quá hạn, vượt hạn mức, cả hai | Sheet đáy | Hiện trước khi lưu |
| 5 | Nguồn đơn: báo giá / sao chép / đơn lặp | Tạo nhanh từ dữ liệu cũ | Chọn nguồn · so sánh giá cũ-mới · điền SL thiếu | Báo giá hết hạn, trùng đơn | Danh sách + bước | So sánh giá |
| 6 | Đơn lặp `/b2b-orders` (tab) | Quản lý mẫu | Bảng mẫu · panel sửa · (đề xuất) xem trước đơn sắp sinh | Rỗng, tắt | Thẻ | Đề xuất |
| 7 | Nhập hàng loạt `/b2b-orders/bulk` bước 1 | Chọn nguồn | 4 tab (Nhập đơn, Quy chuẩn tên gọi, Lô đã nhập, Cột Excel) · khách + ngày giao · 3 nguồn: ảnh bảng (AI), tin nhắn Zalo, bảng dán/Excel · tải file mẫu | AI chưa cấu hình, ảnh mờ, đang đọc | Chọn nguồn dạng thẻ | File mẫu, tuỳ chọn nhập |
| 8 | Nhập hàng loạt bước 2 | Khớp tên + duyệt ô | Lưới hàng × chi nhánh (ô cần xem) · thẻ hạn mức · Sẽ tạo N đơn · dòng lỗi · đơn trùng · ảnh gốc | Còn ô cần xem (chặn tạo), lỗi dòng | Chip chi nhánh + duyệt từng ô | Báo lỗi theo dòng |
| 9 | Quy chuẩn tên gọi + Lô đã nhập | Quản trị từ điển, xem lô | Hai bảng có sửa | Rỗng | Danh sách | Quy đổi thùng/trái |
| 10 | Soạn & giao `/deliveries` | Việc của thủ kho | Bộ lọc trái (ngày, tuyến, khung giờ, chi nhánh) · 3 cột Cần soạn/Đang soạn/Đang giao · (đề xuất) soạn gộp theo mặt hàng | Không có việc, hàng chờ về | 3 tab | Nhóm theo tuyến/chi nhánh |
| 11 | Phiếu soạn / giao `/deliveries/:id` | Quét lô, giao | Quét FEFO · thực giao / từ chối · xác nhận · (đề xuất) thu tiền khi giao | Lệch SL, giao thất bại | Chính | Chênh cân |
| 12 | Mẫu in phiếu soạn, phiếu giao | Giấy tờ | A4/A5, có/không giá, ô ký nhận | — | — | Phiếu theo chi nhánh |
| 13 | Hoá đơn `/invoices` | Quản lý hoá đơn sỉ | Cột lọc trái (thanh toán, HĐĐT, chi nhánh, quá hạn) · bảng mở rộng · chi tiết (thuế dòng, HĐĐT, QR, thu/gạch, điều chỉnh) · chọn nhiều phát hành HĐĐT | HĐĐT lỗi, quá hạn | Thẻ | QR trên PDF, chi nhánh giao trên hoá đơn |
| 14 | Mẫu PDF hoá đơn | In/gửi | Người mua = công ty mẹ, địa chỉ giao = chi nhánh, thuế gom theo mức, QR | — | — | QR + chi nhánh |
| 15 | Công nợ `/debts` | Phải thu theo khách mẹ | Tuổi nợ · bảng khách · panel sao kê (gom theo chi nhánh) · Thu tiền · Nhắc nợ | Không nợ, quá hạn | Danh sách + sao kê | Dư nợ từng chi nhánh |
| 16 | Thu nợ QR | Thu nhiều hoá đơn nhiều chi nhánh | Chọn hoá đơn / tự gạch cũ nhất · QR theo tổng · trạng thái chờ → đã nhận (SePay) | Chờ, đã nhận, thiếu/thừa, hết hạn QR | Hiện QR lớn + gửi Zalo | Một QR cho nhiều chi nhánh |
| 17 | Bảng kê cuối tháng | Đối soát công ty mẹ | Theo chi nhánh, tổng, xuất PDF/Excel | Kỳ chưa khoá | — | Gửi khách một bấm |
| 18 | Trả hàng sỉ `/b2b-orders/:id` (sheet) | Trả sau hoá đơn | Chọn dòng, SL ≤ đã giao, lý do, nhập kho / huỷ, xem trước thuế & hoá đơn điều chỉnh | Quá số đã giao, kỳ khoá | Sheet đáy | Xem trước thuế |
| 19 | Hoá đơn điều chỉnh | Chứng từ đảo | Liên kết gốc ↔ điều chỉnh, HĐĐT điều chỉnh | — | — | Liên kết hai chiều |
| 20 | Gửi tin Zalo (sheet) | Chia sẻ đơn, hoá đơn, nhắc nợ | Chọn mẫu · xem trước bong bóng · sửa · Chia sẻ/Sao chép | Hết nợ thì khoá nhắc nợ | Sheet đáy | Mẫu theo vòng đời |
| 21 | Cài đặt mẫu tin (đề xuất, chờ duyệt) | Chủ sửa mẫu | Danh sách mẫu · biến · xem trước | Không quyền | — | Đề xuất |

Đã vẽ HTML (giữ nguyên, KHÔNG vẽ thêm theo chỉ đạo đổi hướng): `DSK-DanhSach-Desktop/Mobile`, `DSK-ChiTiet-Desktop/Mobile`, `DSK-TaoDon-Desktop/Mobile`, `DSK-HanMuc-Desktop` trong `project/`, ghi trong `boards-don-si.json`. Các bản này vẽ theo nguyên tắc cũ (giữ bố cục hiện có), cần dựng lại theo bố cục KiotViet khi làm bằng Astryx. `gen3.py.dung` (nguồn dở dang cho nguồn đơn, đơn lặp, nhập hàng loạt) không dùng.
