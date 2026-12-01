# Đối chiếu KiotViet — nhóm Bán lẻ (Bán hàng, Hoá đơn, Trả hàng, Đặt hàng, Sổ quỹ/ca & két)

Nguồn đối chiếu: `kv/retail-ban-hang__ban-hang.txt`, `retail-dat-hang__dat-hang.txt`, `retail-so-quy__so-quy.txt`, ảnh mục "Tìm kiếm và sắp xếp hoá đơn" (`kiotviet-anh/`). Trang "Trả hàng" của KiotViet tải về bị lỗi 404 (chỉ có tiêu đề) nên trả hàng đối chiếu theo mục Hoá đơn (Trả hàng theo hoá đơn, điện thoại), không có hướng dẫn riêng.
Code: `/home/user/wt-ref` (main mới nhất, đã gồm POS-KV đợt A, B1 bán nợ, B2 thu khác, B3 giao hàng tại quầy, trả hàng nhanh, sửa hoá đơn bằng chứng từ đảo, lịch sử ca, phiếu bàn giao, chuyển quỹ). Tài liệu `docs/POS-KV.md` ghi "tạm dừng" nhưng đã lỗi thời so với code: hầu hết đợt A và B đã làm.

Quy ước trạng thái: **Có** (tương đương KiotViet), **Làm chưa tốt** (có nhưng UX/dữ liệu/quyền chưa ổn), **Thiếu**, **Không cần**.
Đường dẫn tắt: `Pos.tsx` = `src/web/screens/Pos.tsx`, `Orders.tsx` = `src/web/screens/Orders.tsx`.

> Hướng đi của chủ (chốt cuối): giao diện bố cục/thao tác giống KiotViet, làm tốt hơn nếu được; **nghiệp vụ giữ nguyên**, cải tiến nghiệp vụ chỉ là đề xuất chờ duyệt (mục 6). Concept sẽ dựng riêng bằng Astryx (mục 7). Tôi đã vẽ 12 artboard HTML trước khi đổi hướng (mục 8) — giữ làm tham khảo, không vẽ thêm.

---

## 1. Bảng đối chiếu tính năng

### 1.1 Màn Bán hàng (POS)

| Tính năng | KiotViet | Rau Huy Hùng hiện tại (file:dòng) | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Nhiều hoá đơn cùng lúc (tab) | Tab "Hoá đơn 1, 2…" + mũi tên thêm | Tab hoá đơn tối đa 10, lưu localStorage, F3 thêm, Ctrl+1…9 chuyển (`Pos.tsx:30,151-182,325-336`) | Có | Giữ. Làm tốt hơn: hiện số dòng + tổng tiền trên tab, đánh dấu tab có khách/giao hàng | Thấp |
| Chế độ Bán nhanh / Bán thường / Bán giao hàng | 3 chế độ chọn trên màn | Có "Danh sách / Lưới ảnh" (`Pos.tsx:352`), giao hàng là nút "Giao hàng" mở sheet (`Pos.tsx:424`) | Có (khác tên) | Đổi nhãn thành Bán nhanh / Bán thường; giữ nút Giao hàng. Chỉ đổi chữ | Thấp |
| Tìm hàng theo mã/tên, quét mã vạch | Ô F3 + máy quét | Ô tìm F2, quét camera F4, máy quét USB/Bluetooth tuỳ chọn trong ⚙ (`Pos.tsx:339-342,440-448`, `scanner.ts`) | Có | Phím tắt khác KiotViet (F3 tìm, F4 khách). Đề xuất giữ F2/F3/F4 hiện có (thu ngân đã quen) — chủ quyết | Thấp |
| F6 chuyển Nhập nhanh / Nhập thường | Phím F6 | Công tắc "Sau khi quét: Cộng 1 / Hỏi số lượng" chôn trong ⚙ (`Pos.tsx:444-448`) | Làm chưa tốt | Kéo công tắc ra thanh tìm, thêm F6 | Vừa |
| Chọn theo ảnh + nhóm hàng | Lưới ảnh, lọc nhóm/thuộc tính | Lưới ảnh + chip nhóm hàng (`Pos.tsx:345-361`) | Có | Giữ. Thuộc tính (màu, cỡ): Không cần (trái cây không có) | — |
| Thêm hàng mới ngay trên POS | "+ Thêm mới hàng hoá" (có quyền) | Chỉ tạo hàng ở màn Hàng hoá | Thiếu | Nút "Hàng mới" mở form rút gọn (tên, nhóm, đơn vị, giá, bán theo cân); hàng có cờ chờ rà soát, chưa có tồn/giá vốn | Vừa |
| Thêm khách ngay trên POS (F4, dấu +) | Ô tìm khách F4 + "+" | CustomerSheet + QuickCustomer chỉ tên + SĐT (`Pos.tsx:618-660`) | Có / làm chưa tốt | Thêm nhóm khách, ngày sinh, địa chỉ hay dùng, ghi nhận đồng ý tích điểm | Vừa |
| Xem lịch sử mua của khách trên POS | Không rõ trong tài liệu (chỉ ở màn Khách) | Không có | Thiếu | Link "Lịch sử mua" trên thẻ khách (gợi ý hàng quen mua, nợ cũ) | Vừa |
| Dòng hàng: SL, đơn giá, giảm giá, ghi chú | Cột Giảm giá nhập ₫ hoặc %; ghi chú hàng hoá | SL stepper, đơn vị, giảm ₫ (`Pos.tsx:380-395`); **không có %**, **không có ghi chú dòng**, không sửa đơn giá | Làm chưa tốt | Giảm ₫ hoặc %; ghi chú dòng ("chọn quả to"); hiện lô FEFO + số ngày còn hạn trên dòng | Cao |
| Bán theo cân (kg, 3 số lẻ) | Không nổi bật | Ô nhập khối lượng `DecInput` (`Pos.tsx:556`), tem cân EAN-2 (đợt B8) | Có | Thêm bàn phím số lớn, nút nhanh 0,2/0,5/1/2/3 kg, trừ bì (hộp, túi). "Lấy số từ cân điện tử" chờ chủ xác nhận loại cân | Vừa |
| Khuyến mãi tự động (biểu tượng quà) | Hộp quà tự áp | `/promotions/preview`, dòng KM trong thanh toán (`Pos.tsx:668-698`) nhưng **không hiện trong giỏ**, chỉ thấy khi mở Thanh toán | Làm chưa tốt | Hiện KM thành dòng riêng ngay trong tổng của giỏ + gợi ý "mua thêm 0,5 kg để đạt KM" | Vừa |
| Giảm giá thủ công dòng / hoá đơn | Nhập ₫ hoặc % | Chỉ ₫ (`Pos.tsx:391,409`), có ngưỡng duyệt quản lý | Làm chưa tốt | Công tắc ₫/% cả dòng và hoá đơn; F8 | Cao |
| Giá bán theo bảng giá | Chọn bảng giá trên màn | Giá theo kênh + nhóm khách tự động, không hiện tên bảng giá | Làm chưa tốt | Chỉ hiện nhãn bảng giá đang áp (không cho đổi tay, tránh sai giá) | Thấp |
| Người bán ≠ thu ngân | Chọn người bán | Có `Select Người bán` (`Pos.tsx:403-408`), `/pos/sellers` | Có | Giữ | — |
| Thu khác (phí đóng gói…) | Thu khác trên hoá đơn | `ChargesSheet` (`Pos.tsx:471-525`) + `charge_types` | Có | Giữ | — |
| Thanh toán nhiều phương thức | Điểm, tiền mặt, chuyển khoản, thẻ, ví, voucher | CheckoutSheet: cash/transfer/qr/card/ewallet + voucher + điểm + ghi nợ (`Pos.tsx:662-790`) | Có | Làm tốt hơn: bảng phương thức cố định, gợi ý mệnh giá, tuỳ chọn in/Zalo | Vừa |
| Khách đưa / tiền thừa | Ô Khách thanh toán, tiền thừa | Có trong CheckoutSheet, **không có trong giỏ** | Làm chưa tốt | Đưa ô Khách đưa + gợi ý mệnh giá + Tiền thừa ra thẳng giỏ | Cao (thao tác mỗi đơn) |
| VietQR chờ tự xác nhận | QR + tự xác nhận khi tiền về | `QrLine` polling SePay (`Pos.tsx:568-600`), Huỷ mã, chặn Hoàn tất | Có / làm chưa tốt | Thêm đếm ngược hết hạn, Tạo lại mã, xử lý nhận thiếu/thừa, nút xác nhận thủ công khi mất kết nối SePay (đề xuất nghiệp vụ) | Cao |
| Bán giao hàng | Người nhận, đối tác vận chuyển | `PosDeliverySheet` đã chốt B3: người nhận, khu vực, phí, người giao, trả trước + COD (`PosDeliverySheet.tsx`) | Có | Không nối API hãng vận chuyển (Không cần: giao nội thành tự giao, xe ngoài ghi tay) | — |
| Bán nợ khách lẻ | Có (thanh toán công nợ) | B1: hạn mức, quản lý duyệt, hoá đơn phải thu, QR `HDS` (`Pos.tsx:700`, `pos-credit.ts`) | Có | Giữ | — |
| Trả hàng nhanh không hoá đơn | Có | `PosQuickReturnSheet` (`Pos.tsx:342`) | Có | Giữ | — |
| Thu nợ tại quầy | Thu nợ hoá đơn | `PosDebtSheet` (`Pos.tsx:341`) | Có | Giữ | — |
| Bán offline | Có (app) | Hàng đợi `offline.ts`, đồng bộ lại đúng ca/giá | Có | Giữ | — |
| Serial/IMEI | Có | Không | Không cần | Trái cây quản lý theo lô/HSD (FEFO), không có số serial | — |
| Đối tác vận chuyển tích hợp (Ahamove, KShip…) | Có | Nhập tay `carrier` + mã vận đơn | Không cần | Cửa hàng giao nội thành Hà Nội theo khung giờ; chưa có hợp đồng hãng | — |
| Máy POS Android riêng | Có | PWA trên máy tính bảng/điện thoại | Không cần | — | — |
| Điện thoại: chọn nhiều → Xong | Bật "Chọn nhiều" rồi chạm Xong | Chạm từng hàng là thêm, mở ô cân/số lượng từng lần | Thiếu | Chế độ Chọn nhiều trên 390px: chạm nhiều hàng, đặt SL trong giỏ, Xong → giỏ | Vừa |

### 1.2 Quản lý Hoá đơn

| Tính năng | KiotViet | Hiện tại (file:dòng) | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Danh sách + bộ lọc | Bộ lọc **trái**: chi nhánh, thời gian, loại, trạng thái, HĐĐT, giao hàng, đối tác, PTTT, người tạo/bán, bảng giá, kênh, thu khác | Thanh lọc trên: khoảng ngày, kênh, trạng thái, thu ngân, người bán, thanh toán (`Orders.tsx:75-90`) | Có / làm chưa tốt | Chủ chốt "giống KiotViet": chuyển sang bộ lọc trái (thu gọn được) cho PC; thêm lọc Giao hàng, Công nợ (còn nợ), Thu khác, Ca. Chi nhánh/bảng giá/đối tác: Không cần (1 cửa hàng, giá theo kênh, không đối tác tích hợp) | Cao |
| Tìm nhiều tiêu chí | Ô tìm + "tìm nâng cao" 8 ô riêng | Một ô `q`: mã đơn, SĐT, khách, tên hàng, ghi chú (`Orders.tsx:85-88`) | Làm chưa tốt | Khung tìm nâng cao nhiều ô (mã HĐ, mã/tên hàng, khách/SĐT, mã vận đơn, ghi chú, ghi chú hàng); lưu bộ lọc hay dùng | Vừa |
| Sắp xếp theo cột | Bấm tiêu đề | Có `sort` ở các cột chính (`Orders.tsx:46-54`) | Có | Giữ | — |
| Chọn cột hiển thị | Biểu tượng tuỳ chọn → tích cột | `useColumnPrefs("orders")` (`Orders.tsx:55`) | Có | Thêm cột Giảm giá, Thu khác, Khách đã trả, Còn nợ | Vừa |
| Dòng tổng đầu bảng | Hàng tổng dưới tiêu đề (tổng tiền hàng, giảm giá, sau giảm…) | KPI row bên trên (số đơn, doanh thu, trả/huỷ, TB/đơn) | Làm chưa tốt | Giữ KPI + thêm hàng Tổng cộng theo cột trong bảng, theo đúng bộ lọc | Vừa |
| Mở rộng dòng / chi tiết | Mở rộng dòng; 3 tab Thông tin / Lịch sử thanh toán / Lịch sử giao hàng | `DetailPanel` bên phải bảng, 1 khối cuộn (`Orders.tsx:129-205`) | Làm chưa tốt | Giữ khung bên phải (hợp 1440+), chia 3 tab; hoặc mở rộng dòng nếu chủ muốn giống hẳn | Cao |
| Lịch sử thanh toán trên hoá đơn | Tab riêng | Liệt kê payments cuối chi tiết, không có ngày/ca/phiếu thu, không có khoản đang chờ QR | Làm chưa tốt | Tab riêng: từng phiếu thu (mã, giờ, phương thức, ca), khoản chờ QR, còn nợ, hạn trả | Cao |
| Tạo mới ▾ | Tạo mới → Hoá đơn (mở màn bán hàng) | Chỉ nút "Bán hàng" khi danh sách rỗng (`Orders.tsx:66`) | Thiếu | Nút Tạo mới ▾ (Hoá đơn / Trả hàng nhanh) | Vừa |
| Import Excel | Import hoá đơn từ file mẫu | Không có (có `Import.tsx` cho hàng/khách, không cho hoá đơn) | Thiếu | Hoá đơn bán lẻ tạo trực tiếp ở quầy nên nhu cầu thấp; chỉ làm nếu chủ cần nhập đơn cũ khi chuyển từ KiotViet | Thấp |
| Xuất file tổng quan / chi tiết | Xuất file ▾ (2 loại) | CSV danh sách + "Xuất chi tiết hàng (Excel)" (`Orders.tsx:74`) | Có / làm chưa tốt | Gom thành một nút Xuất file ▾ (Tổng quan, Chi tiết dòng hàng) | Thấp |
| Sửa thông tin hoá đơn (người bán, kênh, ghi chú) | Sửa từng hoá đơn + hàng loạt | `MetaForm` / `MetaSheet` bulk, quyền `orders.edit` (`Orders.tsx:206-260`) | Có | Giữ. Sửa ngày bán: Không cần (kỳ khoá, ngày bán là chứng từ) | — |
| Sửa chi tiết hoá đơn | Hệ thống **huỷ hoá đơn cũ, tạo mới** | Điều chỉnh: phiếu trả toàn bộ đơn cũ + đơn mới, thanh toán chuyển sang đơn mới (`OrderCorrection.tsx`) | Có (an toàn hơn KiotViet) | Đổi nhãn nút thành "Điều chỉnh" cho đúng bản chất | Thấp |
| Sao chép hoá đơn | Có | `copyToPos` (`Orders.tsx:160-170`) | Có | Giữ | — |
| Huỷ hoá đơn (giữ/huỷ phiếu thanh toán) | Hỏi giữ hay huỷ phiếu thu | Huỷ đơn hoàn kho đúng lô, tiền mặt hoàn vào két ca đang mở; **không có lựa chọn giữ phiếu thu** (`Orders.tsx:304-314`) | Làm chưa tốt (khác chủ ý) | Hiển thị rõ hậu quả trước khi huỷ (tiền hoàn bao nhiêu, bằng gì, vào quỹ nào, đơn có nợ/QR). Lựa chọn "giữ phiếu thu" không áp dụng (phiếu thu bất biến; xem đề xuất N7) | Vừa |
| Thao tác hàng loạt | Xuất, in, sửa người bán/kênh/ghi chú, sửa giao hàng, thanh toán đối tác, HĐĐT, huỷ | Chỉ sửa người bán/ghi chú (`Orders.tsx:98-108`) | Làm chưa tốt | Gom thanh thao tác: Xuất, In, Thao tác khác ▾ (Sửa người bán/ghi chú, Sửa giao hàng, Gửi Zalo, Huỷ hàng loạt). HĐĐT lẻ: để sau | Vừa |
| In lại / Chia sẻ Zalo | In; chia sẻ ảnh qua Zalo (điện thoại) | `Receipt` in trình duyệt + Web Share văn bản (`Orders.tsx:150-158`) | Có / làm chưa tốt | Chia sẻ **ảnh** hoá đơn (canvas) cho Zalo, hiện nút riêng | Vừa |
| Tạo QR thu nợ hoá đơn | Tạo QR trong chi tiết hoá đơn, tự xác nhận SePay | QR `HDS` có trên phiếu in và trong Thu nợ (`PosDebtSheet`); **không có nút Tạo QR trên chi tiết hoá đơn** | Thiếu (phần UI) | Nút Tạo QR trong chi tiết đơn còn nợ: số tiền gợi ý = còn nợ, sửa được, Sao chép/Tải/Gửi Zalo | Cao |
| HĐĐT bán lẻ (trạng thái, phát hành) | Cột/lọc HĐĐT, phát hành hàng loạt | Chỉ có cho hoá đơn sỉ | Thiếu | Chờ nhà cung cấp (MISA) + xác nhận hình thức kinh doanh; để chỗ giữ cột/lọc ẩn | Thấp (chờ pháp lý) |
| Điện thoại: tìm/lọc/sắp xếp, phát hành HĐĐT, tuỳ chọn hiển thị | Có | `Orders.tsx` responsive (card danh sách), chưa có sắp xếp/tuỳ chọn hiển thị trên 390px | Làm chưa tốt | Thanh tìm + chip lọc + nút sắp xếp (Mới nhất/Cũ nhất) + chọn dòng thông tin hiển thị | Vừa |

### 1.3 Trả hàng

| Tính năng | KiotViet | Hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Trả hàng theo hoá đơn (một phần) | Có, chỉ đơn Hoàn thành; điện thoại chưa hỗ trợ đơn giao hàng | `ReturnForm` nhập SL từng dòng, nhập lại kho hoặc hao hụt, hoàn tiền theo phương thức, quản lý duyệt (`Orders.tsx:268-302`, `pos.ts:1007`) | Có | Giữ. Làm tốt hơn: chip "trả hết" từng dòng, hiện số tiền hoàn + phương thức + quỹ trước khi xác nhận, trừ nợ trước nếu đơn còn nợ (đã chốt B1) | Vừa |
| Lý do trả + hàng hỏng | Có ghi chú | Bắt buộc lý do; không nhập lại kho → hao hụt | Có | Chọn lý do từ danh mục (hỏng dập, sai hàng, khách đổi ý) để báo cáo hao hụt | Vừa |
| Đổi hàng | Không riêng | `ExchangeForm` (`Exchange.tsx`) | Có (hơn KiotViet) | Giữ | — |
| Trả hàng nhanh không hoá đơn | Có | Đã có, cần duyệt | Có | Giữ | — |
| Trả hàng đơn đã giao (giao hàng) | Điện thoại chưa hỗ trợ | Đơn giao đi qua luồng Đơn online (giao thất bại → trả hàng) | Có | Giữ | — |

### 1.4 Đặt hàng (khách đặt trước)

| Tính năng | KiotViet | Hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Phiếu đặt hàng, đặt cọc, giao nhiều lần, gộp phiếu, chuyển chi nhánh, kết thúc đơn | Cả mục | Code vẫn còn (`promo-preorders.ts`, màn `Giỏ quà & đặt trước` ở `App.tsx:98`) nhưng **chủ đã bỏ giỏ quà và đặt trước** | Không cần | Không vẽ concept. Gợi ý gỡ menu `/bundles` nếu chủ đã chốt bỏ (xem câu hỏi Q1). Nhu cầu "khách gọi đặt trước hàng" được phủ bằng: bán giao hàng tại quầy (đã có) + đơn online + đơn sỉ. Chuyển chi nhánh: Không cần (1 cửa hàng) | — |

### 1.5 Sổ quỹ, ca và két

| Tính năng | KiotViet | Hiện tại | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Sổ quỹ theo tab Tiền mặt / Ngân hàng / Ví / Tổng quỹ | Tab theo quỹ, phiếu thu/chi | `Finance.tsx` tab Quỹ / Phiếu thu chi / Chuyển tiền / Đối soát ca (`Finance.tsx:9-34`); danh sách quỹ có số dư | Có (khác bố cục) | Trong tab Phiếu thu chi: thêm tab con theo quỹ + 4 số đầu trang (Quỹ đầu kỳ, Tổng thu, Tổng chi, Tồn quỹ) + cột số dư luỹ kế | Vừa |
| Lập phiếu thu/chi thủ công, hạch toán kết quả KD | Có, tích "Hạch toán vào kết quả kinh doanh" | Phiếu theo danh mục (`/vouchers`, `cash-categories`) | Có | Hiển thị rõ loại thu chi có tính vào lãi lỗ hay không (theo danh mục) | Thấp |
| Chuyển quỹ nội bộ (tiền mặt → ngân hàng) | Phiếu chi "Chuyển/Rút", tự sinh phiếu thu | `TransferForm`: cặp phiếu liên kết, đảo cả cặp (`Finance.tsx:186-209`, `fund-transfers.ts`) | Có (tốt hơn: có chống bấm đúp, đảo cặp) | Giữ | — |
| Sửa / huỷ phiếu | Chỉnh sửa, Hủy | Phiếu bất biến: Đảo phiếu có lý do; phiếu chờ duyệt | Có (đúng quy ước mình) | Giữ | — |
| Tìm / lọc / xuất | Lọc mã, thời gian, trạng thái, người tạo, loại | Lọc quỹ, loại, trạng thái, tìm, xuất (`Finance.tsx:101-108`) | Có | Thêm lọc người tạo và loại thu chi | Thấp |
| Mở ca với tiền đầu ca | Kết ca | `OpenShift`: tiền đầu ca, gợi ý số kiểm đếm ca trước (`Pos.tsx:61-95`) | Có | Đếm tiền đầu ca theo mệnh giá (KiotViet cũng không có; hợp quầy tiền mặt) — đề xuất N8 | Vừa |
| Đóng ca: kiểm đếm, chênh lệch bắt buộc lý do | Có | `ShiftClose.tsx` + bảng bán theo hình thức thanh toán + phiếu bàn giao in A4/80mm + lịch sử ca (`ShiftHistory.tsx`) | Có | Làm tốt hơn: đếm theo mệnh giá, hiển thị công thức két (đầu ca + thu tiền mặt − chi − hoàn), chọn phần tiền giữ lại két và phần nộp về quỹ (chuyển quỹ một chạm) | Vừa |
| Thu/chi tiền mặt ngay trong ca (tạm ứng, chi lặt vặt, rút két giữa ca) | Phiếu thu/chi trong Sổ quỹ gắn ca | Phải sang màn Thu chi; không có lối tắt trên POS | Làm chưa tốt | Nút "Thu/chi két" trên POS (menu ca): lập phiếu gắn ca đang mở, hiện số dư két dự kiến | Vừa |
| Cảnh báo quên đóng ca | Không | Chỉ chip "Ca đang mở từ…" | Thiếu | Cảnh báo quản lý khi ca mở > 14 giờ (đề xuất N9) | Thấp |

---

## 2. Edge case còn thiếu (tình huống cụ thể)

1. **Khách chuyển khoản QR thiếu tiền.** Hoá đơn 377.900 ₫, khách chỉ chuyển 277.900 ₫. `QrLine` chỉ chờ tới khi đủ, nút Hoàn tất bị khoá, quầy kẹt. Cần lối: thu nốt tiền mặt / chờ thêm / ghi nợ (nếu có hạn mức).
2. **Khách chuyển thừa hoặc sai nội dung.** Tiền vào màn Giao dịch SePay (`Sepay.tsx`) nhưng thu ngân ở quầy không biết; cần thông báo "có giao dịch chưa khớp" ngay trên POS.
3. **SePay chậm/mất kết nối khi khách đã chuyển.** Thu ngân không có cách xác nhận thủ công có kiểm soát; hiện chỉ huỷ mã rồi tạo lại → nguy cơ thu hai lần.
4. **Mua theo cân có tem/hộp.** Hộp nhựa 30 g tính vào cân: khách mua 0,5 kg Cherry bị tính 0,53 kg. Cần trừ bì.
5. **Lô sắp hết hạn.** Xoài còn 2 ngày: dòng hàng không hiện lô/ngày còn lại, thu ngân không biết đang bán vào lô nào; hao hụt cuối ngày khó đối chiếu.
6. **Giảm giá % không có.** Thu ngân tính nhẩm 6% của 172.000 rồi gõ ₫ → sai số, khó kiểm tra lý do. Giảm giá dòng tay không có ô lý do; ngưỡng duyệt chỉ áp ở bước thanh toán.
7. **Tiền thừa chỉ hiện ở màn Thanh toán.** Thu ngân phải mở màn mới mới thấy tiền thừa; trong lúc gói hàng không đọc được số cho khách.
8. **Huỷ đơn sau khi khách đã chuyển khoản QR.** Form huỷ chỉ nói chung "hoàn kho"; không hiện rằng tiền chuyển khoản phải hoàn qua ngân hàng (đi vào `refund_pending` ở SePay), thu ngân tưởng đã xong.
9. **Huỷ/trả hàng đơn ca đã chốt.** Tiền mặt hoàn tính vào két ca đang mở của người thực hiện (đã ghi trong form) — nhưng danh sách không báo trước, dễ gây lệch két ca nay. Cần cảnh báo trước khi bấm.
10. **Hai thu ngân cùng sửa một đơn.** `MetaForm` có `version`, nhưng form Điều chỉnh và Trả hàng không báo "đơn đã bị người khác sửa" khi đang mở.
11. **Khách lẻ chưa có SĐT mà chọn ghi nợ hoặc COD.** Cần chặn rõ (đã có chặn ghi nợ; COD chưa kiểm).
12. **Đơn offline.** Giá hay khuyến mãi đổi trong lúc mất mạng: đồng bộ lại ra giá khác thu ngân đã báo khách. Cần đánh dấu "đã dùng giá lúc bán" và báo chênh lệch cho quản lý (đã có `soldAt`/giá khách đã thấy; chưa có cảnh báo chênh).
13. **Ngưỡng duyệt khi quản lý vắng.** Giảm giá vượt ngưỡng: gửi yêu cầu duyệt, thu ngân đứng chờ; không có cách quản lý duyệt bằng mã PIN tại chỗ.
14. **Đóng ca khi còn đơn offline chưa đồng bộ.** Đã chặn (hiện banner) — tốt; cần nút "xem các đơn đang chờ" để xử lý.
15. **In hoá đơn lỗi / hết giấy.** Sau Hoàn tất, nếu in lỗi không có cách in lại ngay từ màn "Đã thanh toán" (phải vào Đơn hàng).
16. **Kỳ đã khoá.** Trả hàng/huỷ/điều chỉnh đơn thuộc kỳ khoá trả 423 chung chung; cần thông báo "tạo phiếu điều chỉnh ở kỳ hiện tại" (đã có hướng ở quy ước CLAUDE.md) thay vì chỉ báo lỗi.

## 3. Làm chưa tốt (UX, dữ liệu, quyền)

**UX**
- POS mặc định thu hẹp thành "sheet" nhiều tầng (Thanh toán, Giao hàng, Thu khác…) trên PC 1440: có chỗ rộng mà vẫn dùng khung nhỏ; tiền thừa, khuyến mãi, khách đưa nằm sâu trong sheet.
- Tab hoá đơn không hiện tổng tiền, không phân biệt đơn giao hàng / có khách.
- Bộ lọc hoá đơn nằm trên, chiếm 2 hàng và đẩy bảng xuống (ảnh `orders-detail-1440`): bảng chỉ thấy ~3 dòng trên 900px; KiotViet dùng bộ lọc trái giúp bảng rộng.
- Bảng hoá đơn không có hàng Tổng cộng; không có cột Còn nợ/Khách đã trả mặc định.
- Chi tiết hoá đơn một khối dài, các nút xếp nhiều hàng (Sửa thông tin, Trả hàng, Đổi hàng, Sửa chi tiết, Huỷ…), không phân nhóm; nút Huỷ (nguy hiểm) đặt lẫn.
- Nhãn "Sửa thông tin" khác "Sửa chi tiết" gây nhầm (một đổi người bán/ghi chú, một là điều chỉnh bằng chứng từ đảo).
- Tên màn "Đơn hàng" gộp đơn quầy, online, sỉ, trả hàng; KiotViet gọi "Hoá đơn". Giữ menu cũ (chủ giữ tên gọi) nhưng tiêu đề trang nên ghi rõ "Hoá đơn & đơn hàng".

**Dữ liệu**
- Chưa có ghi chú ở dòng hàng (`order_lines`) → thông tin "đóng hộp, chọn quả to" mất; phải ghi chú cả đơn.
- Lô FEFO đã chọn khi bán nhưng không trả về để hiện ở dòng giỏ/phiếu in (dữ liệu có trong `stock_moves`).
- Lý do giảm giá tay không lưu theo dòng (chỉ `overrideReason` cả đơn).
- Lịch sử thanh toán của một đơn không trả đủ thông tin (ca, mã phiếu thu).

**Quyền**
- Xem được danh sách đơn (`orders.view`) nhưng lọc/hiển thị giá vốn, lãi: bảo đảm cột lãi/giá vốn (nếu thêm) chỉ cho vai trò có quyền xem giá vốn.
- Thu ngân không có quyền tra cứu khách vẫn mở được CustomerSheet → hiện banner (đã xử lý); khi thêm "Lịch sử mua" phải dùng `customers.view_pii`.
- Huỷ hàng loạt (đề xuất) phải dùng `pos.void` từng đơn, không tạo quyền mới "huỷ hàng loạt".

---

## 4. Mười khoảng trống quan trọng nhất

1. Giảm giá dòng/hoá đơn theo %, kèm lý do + ngưỡng duyệt ngay lúc nhập (hiện chỉ ₫).
2. Khách đưa / tiền thừa / gợi ý mệnh giá ngay trong giỏ (hiện ở sheet Thanh toán).
3. VietQR nhận thiếu/thừa và xác nhận thủ công có kiểm soát (quầy dễ kẹt, nguy cơ thu hai lần).
4. Danh sách hoá đơn: bộ lọc trái + hàng Tổng cộng + cột chọn thêm (Giảm giá, Thu khác, Đã trả, Còn nợ) + tìm nâng cao.
5. Chi tiết hoá đơn 3 tab (Thông tin / Lịch sử thanh toán / Lịch sử giao hàng) và nhóm nút thao tác.
6. Nút Tạo QR thu nợ trên chi tiết hoá đơn còn nợ (SePay tự gạch nợ) + chia sẻ Zalo dạng ảnh.
7. Ghi chú dòng hàng và hiện lô FEFO + số ngày còn hạn trên dòng giỏ/phiếu in.
8. Trừ bì và bàn phím số/nút nhanh trong ô cân (bán theo cân là lõi của cửa hàng).
9. Đóng ca: đếm theo mệnh giá, công thức két, chọn tiền giữ lại và nộp về quỹ; thu/chi két ngay trên POS.
10. Thao tác hàng loạt đầy đủ: Xuất, In, Huỷ hàng loạt (lý do chung, từng đơn một batch), Gửi Zalo; thêm Tạo mới ▾ và Xuất file ▾ gom nút.

---

## 5. Câu hỏi cần chủ quyết (kèm đề xuất)

| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Menu "Giỏ quà & đặt trước" (`/bundles`) và API `promo-preorders` vẫn còn trong code dù chủ đã bỏ. Gỡ khỏi menu? | Ẩn menu, giữ code/dữ liệu một đợt rồi xoá. Concept Đặt hàng: không vẽ |
| Q2 | Phím tắt: giữ F2 tìm, F3 hoá đơn mới, F4 quét (đã quen) hay đổi theo KiotViet (F3 tìm, F4 khách)? | Giữ hiện có; thêm F6 nhập nhanh, F8 giảm giá hoá đơn, F10 giao hàng |
| Q3 | Bộ lọc hoá đơn chuyển sang cột trái (như KiotViet) hay giữ thanh trên? | Chuyển sang trái trên PC ≥ 1280px (bảng rộng hơn), thanh chip trên điện thoại |
| Q4 | Chi tiết hoá đơn: mở rộng ngay dưới dòng (KiotViet) hay khung bên phải (hiện có)? | Giữ khung bên phải, chia 3 tab |
| Q5 | Cửa hàng có cân điện tử nối máy tính không (loại, cổng)? Có dùng tem cân in sẵn mã EAN-2? | Nếu không có, bỏ nút "Lấy số từ cân", chỉ giữ gõ số + trừ bì |
| Q6 | Có cần Import hoá đơn từ Excel (chuyển dữ liệu từ KiotViet cũ) hay không? | Không làm; nhập số dư/khách bằng màn Nhập Excel hiện có |
| Q7 | HĐĐT cho bán lẻ: nhà cung cấp và thời điểm bật? | Giữ chỗ cột/lọc ẩn, chưa vẽ cho tới khi có MISA thật |
| Q8 | Quản lý duyệt giảm giá tại chỗ bằng PIN (không cần đứng chờ trên máy khác)? | Có, PIN 4–6 số của người có `approvals.decide`, ghi audit |

---

## 6. Đề xuất nghiệp vụ (chờ chủ duyệt)

Nghiệp vụ hiện tại **giữ nguyên**. Các mục dưới chỉ là đề xuất; không vẽ như đã có. Mọi mục tuân quy ước CLAUDE.md: một `db.batch` + `auditStmt`, `assertStmt`/`onceStmt` khi kiểm tra rồi làm, bảng bất biến không sửa, chứng từ đảo, `assertPeriodOpen`, `requirePerm` + zod, migration mới đánh số tiếp (id danh mục ≥ 900), tham số mới khai báo trong `settings-registry.ts`.

**N1. Xử lý QR nhận thiếu / thừa / xác nhận thủ công**
- Quy tắc: QR có `expected_amount`; giao dịch SePay về < expected → trạng thái `partial` giữ tiền đã nhận; thu ngân chọn (a) thu nốt tiền mặt: đơn có hai payments (QR phần đã nhận + tiền mặt phần còn), (b) chờ thêm, (c) ghi nợ nếu trong hạn mức (luồng B1). Tiền về > expected: phần thừa vào `refund_pending` như hiện (không tự trả thêm). Xác nhận thủ công (SePay không báo sau 60 giây): cần quyền `approvals.decide` + lý do + mã tham chiếu ngân hàng, tạo payment loại `qr_manual` kèm cờ cần đối soát; khi giao dịch thật về thì tự khớp, nếu quản lý xác nhận nhầm thì phát sinh `refund_pending`.
- Lý do: KiotViet chỉ có hai nhánh (đã đăng ký nhận thông báo → tự xác nhận / chưa → bấm Xác nhận thanh toán). Thực tế cửa hàng: khách hay chuyển thiếu vài chục nghìn hoặc SePay chậm.
- Dữ liệu/API: cột `status='partial'`, `received_amount` ở bảng QR quầy (cần migration nhỏ, kiểm tra tên bảng hiện có); route `POST /pos/qr-requests/:id/resolve`; test đồng thời hai quầy.

**N2. Giảm giá theo %, ngưỡng duyệt theo %, lý do theo dòng**
- Quy tắc: nhập % quy ra ₫ làm tròn xuống đồng nguyên; lưu `discount_reason` theo dòng; ngưỡng duyệt hiện theo ₫ (`approval.*`) thêm ngưỡng % (vd > 10%); không bao giờ cho giá sau giảm thấp hơn giá vốn nếu không có duyệt (đã có A-29).
- Lý do: KiotViet cho nhập ₫ hoặc %; thu ngân hiện tính nhẩm.
- Dữ liệu: `order_lines.discount_reason` (migration), tham số `approval.pos_discount_pct` (registry), API nhận `lines[].discountPct` hoặc quy ra ₫ phía client (khuyến nghị quy ra ₫ ở client, server chỉ lưu ₫ + lý do, giữ nguyên hợp đồng tiền nguyên).

**N3. Ghi chú dòng và lưu lô FEFO đã bán**
- Quy tắc: `order_lines.note` ≤ 200 ký tự, hiện trên phiếu in và phiếu soạn; không ảnh hưởng tiền/kho. Phiếu in và giỏ hiện lô + HSD lấy từ `stock_moves` (chỉ đọc).
- Lý do: "chọn quả to", "chín mềm" là thông tin thật ở quầy trái cây; cần truy vết hao hụt theo lô.
- Dữ liệu: migration thêm cột `note`; `GET /orders/:id` trả `lots`.

**N4. Trừ bì khi cân**
- Quy tắc: danh mục bao bì (`tare_types`: hộp 30 g, túi 5 g…); khối lượng bán = cân − bì, làm tròn milli-kg, không âm; lưu bì vào dòng để in và kiểm tra.
- Lý do: cân hộp cherry/nho thực tế; tránh bán lố khối lượng.
- Dữ liệu: bảng `tare_types` + `order_lines.tare_milli` (migration, id ≥ 900); settings: bật/tắt.

**N5. Tiền khách đưa / tiền thừa lưu cùng đơn**
- Quy tắc: lưu `tendered_amount` và `change_amount` của payments tiền mặt để in/ đối soát két (hiện `change` chỉ trả về lúc thanh toán, không lưu); tiền thừa chỉ trên tiền mặt; chuyển khoản/thẻ đúng số.
- Lý do: đối soát két khi lệch; KiotViet lưu "khách thanh toán".
- Dữ liệu: cột `payments.tendered` (migration nhỏ); công thức két giữ nguyên (tiền mặt thực nhận trừ tiền thừa đã có).

**N6. Duyệt bằng PIN tại chỗ**
- Quy tắc: người có `approvals.decide` đặt PIN; nhập PIN tại quầy thay cho gửi yêu cầu rồi chờ; mỗi lần duyệt gắn một lần dùng (`onceStmt`), đúng đơn/đúng số tiền, ghi audit người duyệt + thu ngân; sai PIN 5 lần khoá 15 phút.
- Lý do: tránh thu ngân đứng chờ; KiotViet có "xác nhận quản lý" tương tự.
- Dữ liệu: bảng `approval_pins` (băm, không lưu rõ), cần migration; tham số bật/tắt.

**N7. Huỷ đơn: hiển thị rõ tiền hoàn và đường hoàn**
- Quy tắc (không đổi nghiệp vụ): giữ nguyên việc phiếu thu bất biến. Chỉ thêm bước xem trước: tiền mặt hoàn bao nhiêu vào két ca nào; chuyển khoản/QR → chuyển `refund_pending`; đơn còn nợ → phát hành hoá đơn điều chỉnh. KiotViet cho "giữ phiếu thu" — **không áp dụng** vì phiếu thu bất biến và gắn đơn đã huỷ sẽ lệch quỹ.
- Dữ liệu/API: endpoint xem trước `GET /orders/:id/void-preview` (chỉ đọc, không migration).

**N8. Đếm tiền theo mệnh giá khi mở/đóng ca và nộp két**
- Quy tắc: nhập số tờ theo mệnh giá (500k…1k), tự cộng; lưu bảng kê vào ca (bất biến sau khi đóng); khi đóng ca chọn "giữ lại két" (tiền đầu ca ca sau) và "nộp về quỹ tiền mặt/ngân hàng" tạo cặp phiếu chuyển quỹ (dùng `fund-transfers`, một batch với đóng ca).
- Lý do: KiotViet không có, nhưng quầy tiền mặt nhiều; giảm sai số đếm; nối kết quả vào quỹ để sổ quỹ khớp.
- Dữ liệu: `shifts.opening_denoms_json`, `closing_denoms_json`, `kept_cash` (migration); đóng ca thêm bước tạo chuyển quỹ tuỳ chọn, `assertStmt` số dư két ≥ tiền nộp.

**N9. Thu/chi két trong ca và cảnh báo ca mở lâu**
- Quy tắc: phiếu thu/chi tiền mặt lập từ POS gắn `shift_id`, phải thuộc danh mục cho phép trong ca (tạm ứng, chi lặt vặt, nộp két giữa ca); số tiền chi ≤ két dự kiến; vượt `approval.shift_cash_out_vnd` cần duyệt. Ca mở > 14 giờ: gửi cảnh báo cho quản lý (cron đã có một lịch kết hợp `COMBINED_CRON`).
- Dữ liệu: dùng phiếu `/vouchers` có sẵn (không migration), tham số mới trong registry.

**N10. Huỷ hàng loạt**
- Quy tắc: mỗi đơn một `db.batch` riêng (đảo kho khác nhau), dùng đúng quy tắc huỷ hiện tại (đơn ca đang mở hoặc quản lý); một lý do chung bắt buộc; trả báo cáo từng đơn thành công/thất bại; tối đa 50 đơn; `assertPeriodOpen` từng đơn.
- Lý do: KiotViet có Huỷ hàng loạt; hữu ích khi nhập nhầm cả loạt.
- Dữ liệu/API: `POST /orders/void/bulk`, không migration.

**N11. Gửi hoá đơn qua Zalo dạng ảnh/liên kết**
- Quy tắc: tạo liên kết công khai có chữ ký, hết hạn (vd 30 ngày), chỉ đọc, không lộ giá vốn, SĐT che bớt; chia sẻ bằng Web Share (ảnh canvas) ở điện thoại.
- Lý do: KiotViet chia sẻ ảnh hoá đơn qua Zalo; khách hay xin.
- Dữ liệu: token ký HMAC (không bảng mới) hoặc bảng `receipt_links`; route công khai nằm ở Worker shop hay ERP — cần chủ quyết, có liên quan SECOPS.

**N12. Lọc và lưu bộ lọc, API tìm theo mã vận đơn / ghi chú hàng**
- Quy tắc: `GET /orders` thêm tham số `trackingNo`, `lineNote`, `debt=open|closed`, `delivery=status`; bộ lọc lưu theo người dùng (`user_prefs`, nếu có) hoặc localStorage.
- Dữ liệu: chỉ thêm tham số truy vấn; lưu bộ lọc: cần migration nếu muốn đồng bộ thiết bị.

---

## 7. Danh sách màn cho concept (dựng bằng Astryx)

Cột "Hiện có" = route/màn trong repo. Mọi màn dùng bố cục KiotViet; màu/logo/menu Rau Huy Hùng. Trạng thái chung cho mọi màn: **tải** (skeleton bảng/thẻ), **rỗng** (có hướng dẫn + nút hành động), **lỗi** (banner + Tải lại), **quyền** (ẩn nút / hiện "Bạn không có quyền …"). Dữ liệu mẫu chung: Táo Envy NZ 154.000 ₫/kg, Cherry Mỹ 484.000 ₫/kg, Cam Mỹ 86.000 ₫/kg, Xoài cát Hoà Lộc 63.000 ₫/kg, Sầu riêng Ri6 164.000 ₫/kg, Măng cụt 145.000 ₫/kg; khách chị Hương KH-0412 (120 điểm); mã HD000123; thu ngân Lan, người bán Hải; hạn mức nợ 2.000.000 ₫.

### M1. Bán hàng — Bán nhanh (`/pos`, hiện có `Pos.tsx`)
- Mục đích: lập hoá đơn nhanh bằng bàn phím/máy quét.
- Vùng: thanh tab hoá đơn (số dòng + tổng) + nút + (F3/F7) · ô tìm F2/F3 + Quét mã F4 + công tắc Nhập nhanh F6 · bảng dòng hàng (mã, tên, lô + ngày còn hạn, SL kg, đơn giá, giảm giá ₫/%, ghi chú, thành tiền) hoặc lưới sản phẩm bên trái · khung phải: khách (tìm F4, +, lịch sử mua), người bán, nhãn bảng giá, Tổng tiền hàng, KM tự động, giảm giá cả đơn (₫/%, F8), thu khác, Khách cần trả, Khách đưa + mệnh giá nhanh, Tiền thừa, nút Thanh toán F9, Giao hàng F10 · thanh phím tắt dưới đáy.
- Trạng thái: giỏ rỗng; hàng hết tồn / lô còn ≤ 2 ngày (cam); offline (banner + hàng đợi); chưa mở ca (chuyển sang M16); không quyền `pos.sell`.
- PC: giữ bố cục hiện tại (sản phẩm trái, giỏ phải 400px). Điện thoại: M-mobile (M17–M18).
- Tốt hơn KiotViet: tiền thừa + KM + lô FEFO hiện ngay trong giỏ; tab hiện tổng tiền; gợi ý KM sắp đạt; cảnh báo hạn dùng.

### M2. Bán hàng — Bán thường (lưới ảnh) (`/pos`, chế độ Lưới ảnh)
- Vùng: chip nhóm hàng cuộn ngang, lưới ảnh 4 cột (ảnh, tên, giá, tồn, nhãn "sắp hết hạn"), giỏ phải như M1.
- Trạng thái: nhóm không có hàng; ảnh chưa có (ô chữ cái màu); tải ảnh chậm.
- Tốt hơn: nhãn tồn và hạn dùng ngay trên ô; ghi nhớ nhóm cuối chọn theo ca.

### M3. Cân ký (hộp thoại từ M1/M2)
- Vùng: tên hàng + giá + tồn/lô · ô khối lượng lớn · nút nhanh 0,2/0,5/1/2/3 · trừ bì (chọn hộp/túi) · thành tiền · bàn phím số · "Lấy số từ cân" (tuỳ chọn, chờ Q5) · Thêm vào giỏ (Enter).
- Trạng thái: vượt tồn (cảnh báo, vẫn cho bán nếu cấu hình), khối lượng 0 (khoá nút), cân mất kết nối.
- PC dạng hộp thoại; điện thoại dạng sheet dưới, bàn phím lớn.
- Tốt hơn: KiotViet không có cân ký; ở đây bán theo cân là chính.

### M4. Khuyến mãi tự động + giảm giá dòng/hoá đơn
- Vùng: popover giảm giá dòng (công tắc ₫/%, số, lý do) · panel "Khuyến mãi áp dụng" (danh sách KM, gợi ý KM sắp đạt, ô voucher, đổi điểm).
- Trạng thái: giảm vượt ngưỡng → banner "cần quản lý duyệt" + nút Gửi duyệt / nhập PIN (đề xuất N6, đánh dấu "chờ duyệt"); voucher hết lượt / không áp dụng (đã có thông báo lý do); không có KM.
- Tốt hơn: gợi ý "mua thêm … để được …"; hiện rõ KM nào được chọn khi nhiều KM (chỉ áp KM tốt nhất).

### M5. Thanh toán nhiều phương thức (hộp thoại từ M1)
- Vùng: bảng phương thức (tiền mặt, QR, thẻ, ví, điểm, ghi nợ) · tóm tắt (tiền hàng, giảm, thu khác, cần trả, đã nhập, còn thiếu) · tuỳ chọn In / Zalo / mở ngăn kéo · Hoàn tất F9.
- Trạng thái: còn thiếu (khoá Hoàn tất), tiền thừa, ghi nợ vượt hạn mức → cần duyệt, offline (ẩn ghi nợ), lỗi máy chủ (đã báo giá khác: "Tổng thực tế …").
- Điện thoại: sheet toàn chiều cao, mỗi phương thức một dòng, bàn phím số.
- Tốt hơn: gợi ý mệnh giá; bảng cố định thay vì thêm dòng.

### M6. Thanh toán VietQR chờ tự xác nhận
- Vùng: QR + mã `HDS…` + số tiền + đếm ngược · trạng thái Chờ / Đã nhận / Nhận thiếu · Huỷ mã, Tạo lại mã.
- Trạng thái: hết hạn; mất kết nối SePay (nút xác nhận thủ công — đề xuất N1, ghi "(đề xuất, chờ duyệt)"); nhận thừa.
- Điện thoại: QR lớn full-width, giữ màn hình sáng.

### M7. Bán giao hàng (hộp thoại từ M1)
- Vùng: người nhận, SĐT, địa chỉ (gợi ý từ sổ địa chỉ), khu vực + phí gợi ý, khung giờ (còn chỗ), người giao (nhân viên / xe ngoài + mã vận đơn), ghi chú · tiền: tổng đơn giao, trả trước, COD · Tạo đơn giao.
- Trạng thái: khung giờ đầy (409), ngoài khu vực, thiếu SĐT khi chọn COD, offline.

### M8. Thêm nhanh khách / hàng
- Vùng: form khách (SĐT, tên, nhóm, ngày sinh, địa chỉ, đồng ý tích điểm) · form hàng (tên, mã tự sinh, nhóm, đơn vị, bán theo cân, giá bán, giá vốn nếu có quyền, mã vạch).
- Trạng thái: SĐT trùng (dùng khách cũ), không có quyền thêm hàng (ẩn nút), lỗi validate.

### M9. Hoá đơn — danh sách (`/orders`, hiện có `Orders.tsx`)
- Vùng (giống KiotViet): bộ lọc **trái** (thời gian có preset + khoảng, kênh, loại hoá đơn, trạng thái, giao hàng, thanh toán, thu ngân, người bán, công nợ, thu khác, ca) · ô tìm + Tìm nâng cao · nút Tạo mới ▾ / Import / Xuất file ▾ / ⋯ / chọn cột / Chọn nhiều · KPI · bảng có hàng **Tổng cộng** · khung chi tiết bên phải khi chọn dòng.
- Trạng thái: rỗng (có/không bộ lọc), tải, lỗi, không quyền `orders.view`; đơn thuộc kỳ khoá (nhãn khoá).
- Điện thoại: M-mobile (M19).
- Tốt hơn: giữ KPI, bộ lọc hay dùng lưu được, "Còn nợ" lọc 1 chạm.

### M10. Hoá đơn — tìm nâng cao
- Vùng: khung nhiều ô (mã HĐ, mã/tên hàng, số HĐĐT (khi có), khách/SĐT, mã vận đơn, ghi chú, ghi chú hàng) · Thu gọn / Tìm kiếm · Lưu bộ lọc.

### M11. Hoá đơn — chi tiết 3 tab
- Vùng: tiêu đề + trạng thái · tab Thông tin (khách, người bán, bảng giá, hạn nợ, ghi chú, dòng hàng, tổng, còn nợ) / Lịch sử thanh toán (từng phiếu thu, khoản chờ QR) / Lịch sử giao hàng (các mốc, người giao, COD) · hàng nút: Huỷ, Sao chép, Xuất file, Sửa thông tin, Điều chỉnh, Trả hàng, In, Tạo QR.
- Trạng thái: đơn đã huỷ (nút bị khoá, banner lý do), đơn đã điều chỉnh (liên kết đơn thay thế), đơn kỳ khoá, đơn không có giao hàng (ẩn tab 3), thiếu quyền từng nút.

### M12. Hoá đơn — thao tác hàng loạt
- Vùng: thanh "Đã chọn N" · Xuất file ▾, In, Thao tác khác ▾ (Sửa người bán/ghi chú, Sửa giao hàng, Thanh toán cho người giao, Gửi Zalo, Huỷ hàng loạt (đề xuất N10, chờ duyệt), Phát hành HĐĐT (chờ pháp lý)).
- Trạng thái: chọn lẫn đơn trả/huỷ (cảnh báo bỏ qua), quá 100 đơn, kết quả từng đơn sau khi chạy (thành công/thất bại + lý do).

### M13. Huỷ hoá đơn
- Vùng: tóm tắt đơn · lý do bắt buộc · khối "Hậu quả": kho (nhập lại lô nào), tiền (hoàn bao nhiêu, bằng gì, vào két ca nào / refund_pending), nợ (hoá đơn điều chỉnh) · Xác nhận huỷ.
- Trạng thái: đơn ca đã chốt (chỉ quản lý; cảnh báo tiền vào két ca đang mở), kỳ khoá (hướng dẫn tạo điều chỉnh), thiếu `pos.void`.
- Tốt hơn KiotViet: hiện hậu quả trước khi huỷ; không có "giữ phiếu thu" vì phiếu bất biến.

### M14. Điều chỉnh hoá đơn (sửa chi tiết, `OrderCorrection.tsx`)
- Vùng: trước/sau (đơn cũ bị đảo, đơn mới) · sửa dòng, SL, thêm hàng (giá không cao hơn giá cũ) · khoản đã trả chuyển sang đơn mới · chênh lệch thu thêm/hoàn qua két ca · lý do.
- Trạng thái: cần duyệt (giá trị lớn / khác ca), kỳ khoá, đơn đã điều chỉnh rồi.

### M15. Trả hàng một phần (`ReturnForm` trong `Orders.tsx`)
- Vùng: bảng dòng (đã mua, đã trả, trả lần này, chip "trả hết") · nhập lại kho / hao hụt + lý do · hoàn tiền bằng (tiền mặt, chuyển khoản, QR, trừ nợ trước) · tóm tắt số tiền hoàn · Xác nhận.
- Trạng thái: cần duyệt (ca khác, giá trị lớn, không nhập lại kho), đơn còn nợ (trừ nợ trước), đơn đã trả hết, kỳ khoá.

### M16. Tạo QR thu nợ trên hoá đơn
- Vùng: chọn tài khoản nhận, số tiền (gợi ý = còn nợ), QR, Sao chép / Tải QR / Gửi Zalo · trạng thái Chờ / Đã nhận (tự tạo phiếu thu) / Xác nhận thủ công (chờ duyệt).
- Trạng thái: đơn không còn nợ (ẩn nút), SePay chưa cấu hình (chỉ có thu tay).

### M17. Import hoá đơn từ Excel (chờ chủ duyệt — Q6, mặc định không làm)
- Vùng: tải mẫu · chọn file · kết quả kiểm tra (dòng lỗi) · Thực hiện. Chỉ vẽ nếu chủ chọn làm.

### M18. Mở ca / Đóng ca & két (`/pos` khi chưa mở ca, `/shift-close`)
- Mở ca: tiền đầu ca (gợi ý số kiểm đếm ca trước, đếm theo mệnh giá — N8 "đề xuất").
- Đóng ca: thông tin ca · bán theo hình thức thanh toán · công thức két (đầu ca + tiền mặt bán + thu − chi − hoàn = dự kiến) · đếm tiền thực tế theo mệnh giá · chênh lệch + lý do bắt buộc · giữ lại két / nộp về quỹ (đề xuất) · phiếu bàn giao in A4/80mm · đơn offline chờ đồng bộ.
- Trạng thái: chênh lệch (cam/đỏ), còn đơn offline (khoá chốt), ca đã đóng (chỉ xem + in lại), không quyền `pos.shift`.
- Điện thoại: một cột; ô đếm tiền dạng stepper theo mệnh giá.

### M19. Thu/chi két trong ca (đề xuất N9, chờ duyệt)
- Vùng: menu ca trên POS → Thu/chi két: loại (tạm ứng, chi lặt vặt, nộp két giữa ca), số tiền, lý do; hiện két dự kiến sau phiếu.

### M20. Sổ quỹ (`/finance`, hiện có `Finance.tsx`)
- Vùng (giống KiotViet): tab quỹ (Tổng quỹ / Tiền mặt / Ngân hàng / Ví) · 4 số đầu (Quỹ đầu kỳ, Tổng thu, Tổng chi, Tồn quỹ) · bộ lọc trái (thời gian, loại thu chi, trạng thái, người tạo) · bảng phiếu (mã, thời gian, loại, đối tượng, người nộp/nhận, thu/chi, **số dư luỹ kế**) · + Phiếu thu / + Phiếu chi / Chuyển quỹ / Xuất file · chi tiết phiếu (Đảo phiếu, In, Chia sẻ).
- Trạng thái: phiếu chờ duyệt, phiếu đã đảo (gạch/nhãn), kỳ khoá, quỹ ngân hàng đối soát SePay chưa khớp (link sang M-SePay).
- Tốt hơn: giữ chuyển quỹ cặp phiếu + đảo cặp (KiotViet không có); số dư luỹ kế đối soát từng dòng.

### Màn điện thoại 390×844
- **P1 Bán chọn nhiều**: lưới/danh sách + công tắc Chọn nhiều + chip nhóm, thanh dưới "Xong (N)" → giỏ.
- **P2 Giỏ / chi tiết hoá đơn đang lập**: khách (chạm để đổi), dòng chạm để sửa SL/giá/ghi chú, tổng, Thanh toán (nút dính đáy).
- **P3 Thanh toán**: giảm giá, khách đưa, phương thức (chip), bật Giao hàng → form người nhận; Hoàn thành.
- **P4 Danh sách hoá đơn**: thanh tìm (quét mã), chip lọc (thời gian, trạng thái, kênh, người bán), sắp xếp Mới nhất/Cũ nhất, dòng Tổng tiền hàng chạm để chọn thông tin hiển thị, nút + tạo mới.
- **P5 Chi tiết hoá đơn + chia sẻ Zalo**: ⋯ menu (Trả hàng, In, Chia sẻ, Huỷ, Điều chỉnh, Tạo QR), bottom sheet chia sẻ.
- **P6 Mở/đóng ca**.

---

## 8. Artboard HTML đã vẽ trước khi đổi hướng (giữ làm tham khảo)

Thư mục `project/`, kích thước 1440 × (900–1440). Tiền tố `BL-`. Đã chụp và tự xem sạch các bản đầu; **4 bản sau (HoaDon-*) đã dựng và chụp nhưng chưa xem lại kỹ trước khi dừng** (có thể còn chữ sát lề). Mỗi artboard ghi "Dựa trên màn" và chú thích MỚI/SỬA/ĐÃ CÓ (xây trước khi chủ chốt "nghiệp vụ giữ nguyên" nên có vài chú thích quy tắc mới; coi các quy tắc đó là đề xuất ở mục 6).

| File | Tiêu đề |
|---|---|
| BL-Ban-Nhanh-Desktop.dc.html | Bán nhanh: tab hoá đơn, tìm/quét, giỏ có khách, khuyến mãi, khách đưa/tiền thừa |
| BL-Ban-Thuong-Desktop.dc.html | Bán thường: lưới ảnh + nhóm hàng |
| BL-Can-Ky-Desktop.dc.html | Cân ký: số lớn, nút nhanh, trừ bì |
| BL-KhuyenMai-GiamGia-Desktop.dc.html | Khuyến mãi tự động, giảm giá dòng ₫/% |
| BL-ThanhToan-Desktop.dc.html | Thanh toán nhiều phương thức |
| BL-ThanhToan-VietQR-Desktop.dc.html | VietQR: chờ / đã nhận / nhận thiếu |
| BL-BanGiaoHang-Desktop.dc.html | Bán giao hàng tại quầy |
| BL-ThemNhanh-Desktop.dc.html | Thêm nhanh khách và hàng |
| BL-HoaDon-DanhSach-Desktop.dc.html | Hoá đơn: danh sách, tổng đầu bảng |
| BL-HoaDon-TimNangCao-Desktop.dc.html | Tìm nâng cao |
| BL-HoaDon-ChiTiet-Desktop.dc.html | Chi tiết 3 tab |
| BL-HoaDon-HangLoat-Desktop.dc.html | Thao tác hàng loạt |

Chưa vẽ (dừng theo đổi hướng): Huỷ hoá đơn, Điều chỉnh, Trả hàng một phần, Tạo QR thu nợ, Import, Mở/đóng ca, Thu/chi két, Sổ quỹ và toàn bộ màn điện thoại. Ghi `boards-ban-le.json` liệt kê 12 artboard trên. Công cụ dựng: `gen/` (Python). Bố cục các artboard cũ dựa trên màn hiện có (thanh lọc trên, khung chi tiết bên phải); theo chốt cuối của chủ, bản Astryx nên chuyển bộ lọc sang cột trái như KiotViet (Q3).
