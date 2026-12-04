# Đối chiếu KiotViet: Khách hàng và Nhóm khách hàng (nhóm khach-hang, tiền tố KH-)

Nguồn code: `/home/user/wt-ref` (main mới nhất). KiotViet: `kv/retail-khach-hang__khach-hang.txt`, `nhom-khach-hang.txt`, `retail-khuyen-mai__khuyen-mai.txt`.
Nguyên tắc: xuất phát từ màn hiện có, giữ tên gọi/luồng quen, chỉ bổ sung. Nghiệp vụ hiện tại giữ nguyên; mọi thay đổi nghiệp vụ nằm ở mục "Đề xuất nghiệp vụ (chờ chủ duyệt)".

## 0. Hiện trạng (đã đọc code)

| Phần | Khách lẻ | Khách sỉ |
|---|---|---|
| Menu / route | "Khách lẻ" `/retail-customers` (nhóm BÁN LẺ), `src/web/App.tsx:70` | "Khách sỉ" `/customers`, `/customers/:id` (nhóm BÁN SỈ), `App.tsx:76` |
| Màn | `screens/RetailCustomers.tsx` (293 dòng): danh sách + KPI + `SplitLayout`/`DetailPanel` | `screens/b2b/Customers.tsx` (421 dòng): danh sách + trang chi tiết đầy đủ |
| API | `routes/retail-customers.ts`: GET list/detail, PATCH, PUT `/:id/credit`, POST `/:id/active`, `/assign-group`, `/:id/merge` | `routes/customers.ts`: GET list/detail/history, POST/PUT, contacts, addresses, PUT `/:id/prices`; `GET /customers` **không ép type** nên trả cả hai loại |
| Tạo khách | Chỉ tại POS (`POST /pos/customers` tên + SĐT, `promotions.ts:114`) hoặc đăng ký website; **không có nút Thêm khách ở ERP** | `POST /customers` (ép `type: 'b2b'`), mã KH-xxxx (`doc_sequences 'KH'`) |
| Mã | `KL-yyyymmdd-nnnn` (`nextCode "KL"`) | `KH-0007`, chi nhánh `KH-0007-CN01` (`branch-code.ts`) |
| Trường riêng | `birthday, gender, address, merged_into, points`, tài khoản web (`shop_accounts`), ẩn danh NĐ13 (`shop/worker/routes/me.ts:84`) | `tax_code, billing_address, owner_user_id, linked_supplier_id`, `customer_contacts`, `customer_addresses` (mã `-CNxx`), giá riêng (`price_lists.customer_id`) |
| Dùng chung | Một bảng `customers` (`type retail/b2b`, `customer_group_id`, `credit_limit`, `payment_terms_days`, `points`, `active`, `version`); công nợ `customerDebtStatus`, `invoices`, `debt_payments(partner_type='customer')`; sổ điểm `loyalty_ledger` | |
| Công nợ | Có tab Công nợ (xem), hạn mức/kỳ hạn qua `PUT /:id/credit` (B1: bán nợ lẻ). **Không có nút thu nợ/điều chỉnh ở ERP** (chỉ POS `/pos/debt-payments`) | Tab Công nợ + `PaymentSheet` thu tiền, "Xem sao kê" sang `/debts` (có điều chỉnh discount/write_off/offset/return_credit, nhắc nợ) |
| Nhóm khách | Bảng `customer_groups(id, code, name)` 4 dòng: le, than_thiet, si_1, si_2. **Chỉ có `GET /customer-groups`; không có màn quản lý**, dùng làm nhóm giá (`price_lists.customer_group_id`, `pricing.ts`) | |

## 1. Phân tích câu hỏi chính: có gộp khách lẻ và khách sỉ vào một route được không?

**Kết luận: gộp MỘT ĐIỂM VÀO (một danh sách, một bộ lọc, một màn nhóm khách) nhưng GIỮ HAI KIỂU CHI TIẾT.** Không gộp thành một form/hồ sơ chung vì hai loại khác nhau thật (công ty mẹ nhiều chi nhánh với công nợ/hạn mức chung và hoá đơn GTGT theo MST, so với cá nhân có điểm, tài khoản web, NĐ13). Artboard: `KH-PhuongAn-Desktop`.

### 1.1 Dữ liệu
- Đã dùng chung một bảng; `customers.type` đã phân loại. Gộp route **không cần migration**.
- Khác biệt thật, phải giữ:
  - Sỉ: công ty mẹ (`customers`) → nhiều chi nhánh (`customer_addresses` mã `-CNxx`, người nhận riêng). `orders.address_id` gắn chi nhánh vào đơn; hoá đơn đi theo đơn. **Hạn mức, kỳ hạn, công nợ ở cấp công ty mẹ**; chi nhánh không có hạn mức riêng. GTGT theo `tax_code` + `billing_address` công ty mẹ.
  - Lẻ: điểm (`points`, `loyalty_ledger` bất biến), ngày sinh/giới tính/địa chỉ, tài khoản website (`shop_accounts.customer_id` / `retail_customer_id`), ẩn danh NĐ13 (`name='Khách đã xoá #id', phone/email NULL, active=0`), gộp trùng (`merged_into`).
- Công nợ theo chi nhánh **tính được không cần bảng mới**: hoá đơn mở → `invoices.order_id` → `orders.address_id`. Đơn cũ không có `address_id` vào dòng "Chưa gán chi nhánh". Nên thêm chỉ mục `orders(customer_id, address_id)` nếu chậm.
- Điểm chung cần xử lý: "Tổng bán" hai nguồn khác nhau (lẻ: `orders` hoàn tất trừ phiếu trả, gồm thuế; sỉ: tab Lịch sử dùng `invoices.subtotal` trước thuế). Danh sách gộp dùng một công thức (orders hoàn tất trừ trả) và ghi rõ; cần kiểm tra các trạng thái đơn sỉ có kết thúc ở `completed` không (`ORDER_STATUS` có nhiều trạng thái).
- Chuyển hướng: không đổi dữ liệu; mã khách cũ giữ nguyên (đề xuất mã lẻ mới ngắn `KL-0132`, không đổi mã cũ; xem câu hỏi).

### 1.2 Quyền
- Hiện cả hai màn cùng cần `b2b.view` (chủ, quản lý, kế toán, thủ kho, nhân viên online). Thu ngân chỉ qua POS (`/pos/customers`, che SĐT).
- SĐT/email/địa chỉ che khi thiếu `customers.view_pii` (đã có ở lẻ; sỉ che SĐT/email).
- **Lỗi cần sửa khi gộp:** `GET /customers` và `/customers/:id` trả công nợ cho mọi người có `b2b.view`, kể cả nhân viên online (không có `debt.view`). Lẻ đã đúng (`debt` null nếu thiếu `debt.view`) nhưng cột "Hạn mức nợ" vẫn lộ. Sau gộp: cột/KPI nợ, hạn mức và tab Công nợ chỉ khi `debt.view`; sửa `b2b.write`; đặt hạn mức `b2b.approve` (+ `b2b.credit_override` cho chủ); điều chỉnh điểm `loyalty.adjust`; thu nợ `debt.write`.
- Mặc định từ chối vẫn giữ: route mới đều `requirePerm` + zod.

### 1.3 API
- Phương án khuyến nghị: mở rộng `GET /customers` (đã trả cả hai loại) thêm lọc `type, groupId, debt(none|any|overdue|over_limit), lastFrom/lastTo, spendMin/Max, area, birthdayMonth, ownerUserId, status(active|inactive|anonymized)` và `summary` tính ở server (đúng quy tắc UI-KIT: lọc nặng ở server). Viết lại phần nợ thành **một truy vấn nhóm** thay vì `customerDebtStatus` từng dòng (hiện N+1, 100 dòng = 100+ truy vấn).
- `GET /customers/:id` trả thêm khối theo `type` (lẻ: điểm, tài khoản web; sỉ: chi nhánh, liên hệ, giá riêng).
- `POST /customers` nhận `type: 'retail'|'b2b'` (zod discriminated union); PATCH/PUT theo loại; giữ `/retail-customers/*` thêm 2 phiên bản rồi gỡ (e2e `pos-kv-b.mjs`, `b2b.mjs` đang dùng). `/pos/customers` giữ riêng (thu ngân không có `b2b.view`).
- Mọi ghi nhiều dòng vẫn một `db.batch` + `auditStmt` (+ `assertStmt` kiểm version) như code hiện có.

### 1.4 Ảnh hưởng
- POS: không đổi (dùng `/pos/customers`). Đề xuất nhỏ: tìm khách ở POS hiện trả cả khách sỉ (`ORDER BY type='retail' DESC`) — hiển thị nhãn "Sỉ" và cảnh báo nhẹ khi bán lẻ cho khách sỉ.
- Website: `shop_accounts` (kind retail/b2b) vẫn trỏ `customer_id`; gộp route không đổi. Tab Web hiện ở khách lẻ; khách sỉ có tài khoản kind b2b hiện ở khối Sỉ (tuỳ chọn).
- Đơn sỉ/báo giá: `CustomerSelect` (b2b/kit.tsx) đã lọc `type: 'b2b'` — giữ.
- Báo cáo: `/reports/sales/customers` đã dùng chung; thêm cột "Loại" là đủ.
- Ctrl K (`shell.tsx:182`) đã tìm `/customers` cả hai loại nhưng luôn mở `/customers/:id`; sau gộp sẽ mở đúng chi tiết theo loại. Màn Khuyến mãi › Tích điểm có ô tra khách riêng → dùng chung chọn khách.
- Nhập Excel: `import-excel.ts` chỉ khách sỉ (`type 'b2b'`); thêm khách lẻ.
- Chuyển hướng: menu "Khách lẻ" → `/customers?type=retail`, "Khách sỉ" → `/customers?type=b2b`; `/retail-customers?open=ID` chuyển hướng phía web; `/customers/:id` giữ.

### 1.5 Phương án đề xuất
1. Một màn `/customers` (menu "Tất cả khách" trong nhóm KHÁCH HÀNG; giữ menu "Khách lẻ" và "Khách sỉ" làm lối tắt đã quen).
2. Thanh tab Tất cả / Khách lẻ / Khách sỉ (kèm số lượng) + khung lọc trái (nhóm, công nợ, tổng bán, mua gần nhất, khu vực, sinh nhật, trạng thái) + nút Cột + Xuất/Nhập file.
3. Chi tiết: **khách lẻ** = khung phải (DetailPanel) với tab Đơn / Điểm / Công nợ / Web / Phân tích; **khách sỉ** = trang đầy đủ với tab Thông tin / Lịch sử mua / Công nợ / **Chi nhánh giao** / Giá riêng / Phân tích, thẻ KPI công nợ + hạn mức chung công ty mẹ, công nợ gom theo chi nhánh có dòng tổng.
4. Một Thêm khách: chọn loại → hiện đúng trường.
5. Nhóm khách hàng thành màn riêng (xem mục 5).

### 1.6 Rủi ro
1. Màn phình to: tách `RetailDetail` / `WholesaleDetail` dùng chung khung; không làm một form khổng lồ.
2. Hai nguồn "Tổng bán" lệch nhau (mục 1.1).
3. e2e và liên kết cũ: giữ API cũ, chỉ chuyển hướng giao diện.
4. Lộ công nợ cho `b2b.view` không có `debt.view` (đã có ở code; gộp phải sửa).
5. Hiệu năng `GET /customers` N+1 khi danh sách có 1.400+ khách.
6. Nhầm khách lẻ và sỉ cùng một người (chủ quán sỉ mua lẻ lấy điểm): dùng "liên kết", không gộp hồ sơ.

### 1.7 Việc phải làm / migration
- Không cần migration cho gộp route + công nợ theo chi nhánh + phân tích + thu nợ/điều chỉnh từ chi tiết khách.
- Cần migration (mới, `migrations/NNNN_*.sql`, id danh mục ≥ 900) chỉ cho: nhóm khách tự động (mục 5), khu vực khách, đồng ý nhận ưu đãi, liên kết khách lẻ–sỉ.
- Thứ tự gợi ý: (1) API `GET /customers` mới + sửa lộ nợ; (2) màn gộp + chuyển hướng; (3) thu nợ/điều chỉnh trong chi tiết lẻ; (4) công nợ theo chi nhánh; (5) nhóm khách; (6) nhập/xuất Excel; (7) phân tích.

## 2. Bảng đối chiếu tính năng

Ghi chú: "Có" = đã có đủ. Ưu tiên xét cửa hàng trái cây Hà Nội, 1 cửa hàng, khách lẻ + khách sỉ nợ.

| Tính năng | KiotViet | Rau Huy Hùng hiện tại (file:dòng) | Trạng thái | Đề xuất | Ưu tiên |
|---|---|---|---|---|---|
| Một màn Khách hàng, bộ lọc loại khách | Một danh sách, Loại khách là điều kiện | Hai màn riêng `App.tsx:70,76` | Làm chưa tốt | Gộp một điểm vào + tab loại (mục 1) | Cao |
| Thêm khách ở màn quản lý | Nút + Khách hàng | Lẻ: không có (chỉ POS/website); sỉ: có (`Customers.tsx:49-52`) | Thiếu (lẻ) | Một nút Thêm khách chọn loại | Cao |
| Thêm nhanh khi bán | + cạnh ô tìm khách (F4) | `Pos.tsx:654` | Có | Giữ; thêm báo trùng SĐT khi gõ | Vừa |
| Tên bắt buộc, SĐT không trùng | Có | Lẻ chặn trùng SĐT lẻ đang hoạt động (`retail-customers.ts:188`) ; sỉ không kiểm trùng SĐT/MST | Làm chưa tốt | Kiểm trùng khi gõ; trùng MST giữa khách sỉ | Vừa |
| Sửa thông tin | Chỉnh sửa | Có (`EditSheet`, `CustomerForm`) | Có | — | — |
| Lịch sử bán/trả | Tab Lịch sử bán/trả hàng, xuất file | Lẻ: tab Đơn (100 gần nhất); sỉ: tab Lịch sử mua + biểu đồ | Có | Lọc theo ngày/chi nhánh, xuất | Thấp |
| Công nợ: theo dõi | Tab Nợ cần thu | Có cả hai (`DebtTab`, `rc-debt-tab`) | Có | Sổ nợ có dư nợ sau từng dòng | Vừa |
| Công nợ: thanh toán (phiếu thu, gạch nợ cũ trước) | Có | Sỉ: `PaymentSheet`; **lẻ: chỉ ở POS** | Thiếu (lẻ ở ERP) | Nút Thu nợ trong chi tiết lẻ (dùng `/debts/payments` hoặc `/pos/debt-payments`) | Cao |
| Điều chỉnh công nợ | Có | `/debts/adjustments` (discount, write_off, offset, return_credit), chỉ từ màn Công nợ | Làm chưa tốt | Đưa vào tab Công nợ của khách | Vừa |
| Chiết khấu thanh toán | Có | Loại `discount` có sẵn | Có (nằm xa) | Như trên | Vừa |
| Thanh toán nợ qua QR | Tạo QR, tự xác nhận khi có thông báo | `pos-credit.ts` pay-info + SePay ở POS; không ở chi tiết khách | Thiếu ở màn khách | Nút Tạo QR trong tab Công nợ | Vừa |
| Công nợ gom theo chi nhánh | (KiotViet theo chi nhánh cửa hàng, khác nghĩa) | Chưa có; nợ chỉ một tổng | Thiếu (đặc thù sỉ) | Bảng nợ theo chi nhánh + dòng tổng công ty mẹ | Cao |
| Nhóm khách: tạo, sửa, xoá, màn quản lý | Có, có gợi ý nhanh | Chỉ bảng 4 dòng, không UI (`customers.ts:142`) | Thiếu | Màn Nhóm khách hàng | Cao |
| Điều kiện tự động (tổng bán, số lần mua, nợ, điểm, tuổi/tháng sinh, giới tính, khu vực, loại khách, thời gian) | Có, đếm trước số khách | Không có | Thiếu | Nhóm tự động (chạy trong cron hiện có) | Vừa |
| Thành viên nhóm: đủ điều kiện / thêm tay / loại khỏi điều kiện | 3 bộ lọc | Không có | Thiếu | Như KiotViet | Vừa |
| Giảm giá mặc định theo nhóm | Có | Không; có bảng giá theo nhóm (`pricing.ts`) | Thiếu | Cần chủ chốt có giữ % hay chỉ bảng giá | Vừa |
| Ưu đãi / khuyến mãi theo nhóm khách | Tab Ưu đãi, Khuyến mãi | Khuyến mãi chưa có phạm vi nhóm khách (`KIOTVIET-KHOANG-TRONG` dòng 89) | Thiếu | Thêm phạm vi nhóm khách | Vừa |
| Người phụ trách (khách và nhóm), phân quyền xem | Có | Sỉ có `owner_user_id`; lẻ không | Làm chưa tốt | Hiện cột/lọc Phụ trách cả hai; gán hàng loạt. Phân quyền "chỉ xem khách của mình": Thấp (1 cửa hàng) | Thấp |
| Gán nhóm hàng loạt, sửa phụ trách hàng loạt | Có | `POST /retail-customers/assign-group` **có API, UI chưa có** | Làm chưa tốt | Chọn nhiều dòng + thanh hành động | Vừa |
| Cảnh báo công nợ (số tiền + số ngày), bôi đỏ khi tạo hoá đơn | Có | Hạn mức chặn tạo đơn sỉ/POS (`pos-credit`), cờ quá hạn; không có "số ngày nợ tối đa" | Làm chưa tốt | Tiện ích Tổng quan "khách nợ vượt hạn mức/quá hạn" | Vừa |
| Khách vừa là NCC, cấn trừ | Có | `linked_supplier_id`, cấn trừ (`DebtTab`/Debts) | Có | Tick lúc tạo khách | Thấp |
| Phân tích khách | Khách từ, lần cuối, thứ/giờ hay mua, tỷ lệ trả, biểu đồ kênh, top 20 hàng | Sỉ có biểu đồ doanh thu tháng; lẻ không | Thiếu | Tab Phân tích | Vừa |
| Ngừng hoạt động | Có, hàng loạt | Lẻ: `POST /:id/active` + nút; **sỉ: `PUT active` có API nhưng không có nút** | Làm chưa tốt | Nút Ngừng cho sỉ; hàng loạt | Vừa |
| Xoá khách | Xoá, giữ lịch sử, hậu tố {DEL} | Không có xoá; NĐ13 chỉ ẩn danh khách web | Không cần (thay bằng ngừng + ẩn danh NĐ13) | Giữ; thêm nút "Ẩn danh theo yêu cầu NĐ13" cho lẻ không có tài khoản web | Thấp |
| Nhập Excel | Có, file mẫu | Chỉ khách sỉ (`import-excel.ts`) | Thiếu (lẻ) | Nhập khách lẻ kèm điểm đầu kỳ | Vừa (lúc go-live) |
| Xuất Excel theo bộ lọc/dòng chọn | Có | `ExportButton`: CSV, **chỉ dòng đã tải** | Làm chưa tốt | Xuất toàn bộ theo bộ lọc từ server, .xlsx, chọn cột | Vừa |
| Cột hiển thị chọn được | (KiotViet có chọn cột) | `useColumnPrefs` có trong UI-KIT, khách lẻ/sỉ chưa dùng | Làm chưa tốt | Dùng `ColumnsMenu` | Thấp |
| Gộp khách trùng | (không có) | Có cho lẻ (`/merge`); không phát hiện trùng; sỉ không có | Có (lẻ) / Làm chưa tốt | Danh sách phát hiện trùng + so sánh 2 hồ sơ | Vừa |
| Tích điểm, điều chỉnh điểm | Tab Tích điểm | Sổ điểm ở chi tiết lẻ; **điều chỉnh điểm nằm ở Khuyến mãi › Tích điểm** (`Promotions.tsx:311`) | Làm chưa tốt | Nút Điều chỉnh trong tab Điểm | Vừa |
| Sinh nhật khách, nhắc | Điều kiện nhóm, khuyến mãi sinh nhật | Có cột `birthday`; không nhắc, không lọc | Thiếu | Lọc "sinh nhật tháng này", nhóm tự động | Vừa |
| Khu vực khách | Điều kiện nhóm, lọc | Địa chỉ tự do; vùng giao hàng ở website (`zone`) | Thiếu | Cột khu vực (quận) | Thấp |
| Khách theo chi nhánh cửa hàng | Có | Một cửa hàng | Không cần | Không có nhiều chi nhánh cửa hàng. (Chi nhánh = địa chỉ giao của khách sỉ, đã có) | — |
| Serial/IMEI, hợp đồng bảo hành khách | KiotViet có ở ngành khác | — | Không cần | Trái cây không có | — |
| Điện thoại: quản lý khách, gọi nhanh | App KiotViet | PWA dùng chung màn (thẻ DataTable) | Làm chưa tốt | Nút Gọi, Zalo, Thu nợ chạm 44px, thanh Thu tiền cố định | Vừa |

## 3. Mười khoảng trống quan trọng nhất

1. Không có màn quản lý nhóm khách (chỉ 4 dòng cố định, không tạo/sửa, không điều kiện tự động, không thành viên).
2. Khách lẻ không thể thu nợ/điều chỉnh nợ/tạo QR từ ERP (chỉ ở POS) dù hệ thống đã cho bán nợ lẻ (B1).
3. Công nợ khách sỉ không xem được theo chi nhánh (công nợ chung công ty mẹ, nhưng người thu nợ muốn biết chi nhánh nào nợ, quá hạn ở đâu).
4. Hai màn tách rời; không lọc/đếm chung (khách chủ quán sỉ vừa mua lẻ).
5. Không có Thêm khách lẻ ở ERP; không nhập khách lẻ từ Excel (go-live cần).
6. Lộ công nợ cho vai trò có `b2b.view` nhưng không có `debt.view` ở `GET /customers`.
7. Hành động hàng loạt thiếu UI (gán nhóm đã có API; ngừng, gán phụ trách chưa có).
8. Xuất file chỉ xuất các dòng đã tải; không .xlsx.
9. Không có phân tích khách (thứ/giờ mua, top hàng, tỷ lệ trả) và không có nhắc sinh nhật.
10. Điều chỉnh điểm ở màn Khuyến mãi, xa chi tiết khách; không phát hiện khách trùng.

## 4. Edge case còn thiếu (có tình huống)

1. **Khách lẻ đã ẩn danh NĐ13 bị "Kích hoạt lại".** Khách xoá tài khoản web, hồ sơ thành "Khách đã xoá #12", `active=0`. Nhân viên bấm Kích hoạt lại → hồ sơ rỗng hiện lại ở POS. (`POST /:id/active` không chặn.) → chặn và hiện chip "Đã ẩn danh".
2. **Cùng một người, hai hồ sơ cùng SĐT** do POS tạo nhanh khi khách đã có tài khoản web (checkout chỉ khớp SĐT 3 dạng, `checkout.ts:182`). → phát hiện trùng.
3. **Chủ quán sỉ vừa mua lẻ lấy điểm:** hai hồ sơ (sỉ và lẻ) cùng SĐT; `/merge` chỉ lẻ–lẻ (`type='retail'`). → liên kết, không gộp; không để điểm lẻ bị gom vào công nợ sỉ.
4. **Thu tiền vượt tổng nợ ở nhiều chi nhánh:** thu 5 triệu cho công ty mẹ nợ 6.215.000đ (CN01 2.215.000, CN02 3.600.000, CN03 400.000). Không rõ gạch hoá đơn nào. → mặc định cũ trước, cho tích tay; phần thừa vào "trả trước chưa gạch".
5. **Hạn mức chung bị vượt bởi hai chi nhánh cùng tạo đơn:** CN01 và CN02 cùng đặt khi còn 3 triệu hạn mức. Cần `assertStmt` kiểm hạn mức trong batch (đơn sỉ đã có luồng riêng; xác nhận cho cả đơn lập đồng thời).
6. **Khách sỉ nợ quá hạn nhưng chi nhánh khác đặt thêm:** cảnh báo ở cấp công ty mẹ, không phải từng chi nhánh.
7. **Đổi nhóm tự động làm đổi giá giữa chừng:** khách vừa lên "Khách thân thiết" lúc đơn đang mở ở POS. → áp từ đơn mới; đơn nháp tính lại giá khi mở lại và báo.
8. **Khách bị ghim tay vào nhóm rồi không còn đủ điều kiện;** khách bị loại khỏi điều kiện không được thêm lại dù đủ (như KiotViet). Cần ba trạng thái thành viên rõ ràng.
9. **Gộp khi nguồn còn hoá đơn nợ:** đã chặn (`has_unpaid_invoices`) nhưng thông báo chưa chỉ cách xử lý; thêm nút "Thu nợ rồi gộp".
10. **Nhập Excel khách lẻ trùng SĐT với khách sỉ (SĐT cửa hàng):** mặc định coi là khách khác loại → hỏi, không tự gộp.
11. **Sinh nhật chỉ MM-DD:** khách không nhớ năm (đã hỗ trợ); điều kiện "tuổi" bỏ qua khách thiếu năm.
12. **Xuất file có SĐT** cho vai trò không có `customers.view_pii` (hiện xuất `list.rows` đã che; khi xuất toàn bộ từ server phải che tương tự).
13. **Mã chi nhánh khi đổi mã khách:** đã có `renameBranches`; cần cảnh báo hoá đơn/PDF cũ vẫn mang mã cũ.
14. **Ngừng khách sỉ còn đơn lặp/báo giá mở:** chặn hoặc cảnh báo (hiện `PUT active` không kiểm).

## 5. Làm chưa tốt (UX, dữ liệu, quyền)

- Khách sỉ: lọc "Nhóm khách" và "Công nợ" chạy trên 100 dòng đã tải, KPI cũng từ trang đã tải (`Customers.tsx:36-62`); khách thứ 101 trở đi không được tính (trái UI-KIT: lọc nặng ở server).
- `GET /customers`: `customerDebtStatus` gọi từng dòng (N+1).
- Lộ công nợ cho `b2b.view` không có `debt.view`; khách lẻ lộ "Hạn mức nợ" tương tự.
- Khách lẻ: không có nút Thêm khách, không có hành động hàng loạt (API gán nhóm có, UI chưa), không dùng `ColumnsMenu`; xuất CSV chỉ dòng đã tải.
- Khách sỉ: không có nút Ngừng hoạt động; địa chỉ giao nằm trong tab Thông tin lẫn với thông tin chung, không có nợ theo chi nhánh.
- Điều chỉnh điểm ở màn Khuyến mãi; ô tra khách riêng (`Promotions.tsx` `Loyalty`) trùng chức năng tìm khách.
- Ctrl K luôn mở `/customers/:id` kể cả khách lẻ (màn sỉ); không ghi loại.
- Mã khách lẻ `KL-20261125-0003` dài, khó đọc/đọc to khi gọi điện.
- Nhóm khách chỉ là mã/tên; không biết nhóm nào áp cho Lẻ hay Sỉ, có thể gán nhầm nhóm sỉ cho khách lẻ.
- Hồ sơ đã gộp ẩn khỏi danh sách (`merged_into IS NULL`) nhưng không có bộ lọc xem lại; ẩn danh NĐ13 lẫn trong "Đã ngừng".
- Quyền "chỉ xem khách của mình" (KiotViet) chưa có; chấp nhận được với 1 cửa hàng.

## 6. Đề xuất nghiệp vụ (chờ chủ duyệt; nghiệp vụ hiện tại giữ nguyên)

Mỗi mục: quy tắc mới; lý do; ảnh hưởng dữ liệu/API; ràng buộc CLAUDE.md. Chỉ làm khi chủ duyệt.

**N1. Công nợ khách sỉ xem theo chi nhánh, thu theo công ty mẹ.**
- Quy tắc: hạn mức và công nợ chỉ ở công ty mẹ; chi nhánh chỉ là nơi giao và nơi phát sinh nợ. Thu tiền một phiếu cho công ty mẹ; phân bổ mặc định hoá đơn cũ trước, có thể chọn tay hoá đơn của một chi nhánh; thu thừa → "trả trước chưa gạch". Dòng tổng luôn bằng công nợ công ty mẹ.
- Lý do: thực tế chuỗi nhà hàng nhiều chi nhánh, bộ phận thu nợ cần biết chi nhánh nào nợ.
- Dữ liệu/API: không migration; truy vấn tổng hợp `invoices → orders.address_id` (chỉ mục `orders(customer_id, address_id)` nếu chậm); `GET /customers/:id/debt-by-branch`. Giữ `PaymentSheet` + `/debts/payments`.
- CLAUDE.md: phiếu thu một `db.batch` + `auditStmt`, `assertPeriodOpen`; phiếu đã ghi chỉ đảo.

**N2. Thu nợ, điều chỉnh, chiết khấu, QR ngay trong chi tiết khách (lẻ và sỉ).**
- Quy tắc: dùng đúng các luồng hiện có (`/debts/payments`, `/debts/adjustments`, pay-info/SePay), chỉ thêm lối vào. Chiết khấu/xoá nợ vượt ngưỡng `approval.writeoff_vnd` cần chủ duyệt; lý do bắt buộc.
- Lý do: KiotViet gom 4 thao tác trong tab Nợ; hiện khách lẻ chỉ thu được ở POS.
- Dữ liệu/API: không migration, route đã có. Quyền `debt.write` (thu), `debt.approve` (xoá nợ).
- CLAUDE.md: một batch + audit; QR idempotent (`onceStmt`).

**N3. Chuyển nhóm khách tự động và nhóm tự động theo điều kiện.**
- Quy tắc: mỗi khách thuộc ĐÚNG MỘT nhóm (nhóm quyết định bảng giá). Nhóm có `Áp dụng cho` Lẻ/Sỉ; điều kiện (tổng bán trừ trả, số lần mua, nợ hiện tại, điểm, tuổi/tháng sinh, giới tính, khu vực, loại khách, mua gần nhất) + khung thời gian; cơ chế: tự thêm+bỏ / chỉ thêm / thủ công. Thành viên ba loại: đủ điều kiện, ghim tay (`group_locked`), loại khỏi điều kiện (không tự thêm lại). Khi chuyển nhóm: audit (nhóm cũ → mới), áp từ đơn mới, không đổi đơn đã tạo. Không xoá nhóm còn khách/bảng giá.
- Lý do: KiotViet; thực tế "khách thân thiết" cần tự lên hạng.
- Dữ liệu: migration mới thêm cột vào `customer_groups` (`applies_to, discount_pct, auto_rule_json, update_mode, owner_user_id, note`), `customers.group_locked`, bảng `customer_group_exclusions`; nhóm seed mới id ≥ 900. Chạy trong `COMBINED_CRON` hiện có (không thêm cron, giới hạn 5 cron) và khi đơn hoàn tất. Khai báo tham số trong `settings-registry.ts` nếu thêm cài đặt.
- CLAUDE.md: mỗi lần chuyển nhóm một `db.batch` + `auditStmt`; không đụng bảng bất biến.
- **Cần chốt:** có cho một khách thuộc nhiều nhóm như KiotViet không (đề xuất KHÔNG; nhiều nhóm tiếp thị có thể dùng "nhãn" sau).

**N4. Giảm giá mặc định theo nhóm.**
- Quy tắc ưu tiên giá: giá riêng khách > khuyến mãi > bảng giá nhóm > giảm % mặc định của nhóm. Nhóm sỉ chỉ dùng bảng giá, không dùng %.
- Lý do: tránh hai cơ chế chồng nhau (`KIOTVIET-KHOANG-TRONG` đã nêu "cần kiểm tra trùng").
- Dữ liệu: `customer_groups.discount_pct` (N3); POS áp như giảm giá hoá đơn có ghi lý do nhóm.

**N5. Gộp khách trùng: phát hiện và liên kết lẻ–sỉ.**
- Quy tắc: giữ nguyên `/merge` cho lẻ–lẻ (chuyển đơn, voucher, tài khoản web; điểm bằng hai bút toán adjust). Thêm phát hiện trùng (cùng SĐT; tên gần giống). Khách lẻ và khách sỉ **không gộp**; cho liên kết "cũng là khách lẻ KL-xxxx" để xem chung điểm/đơn lẻ, công nợ sỉ không đổi. Hai khách sỉ trùng: chưa làm (hoá đơn GTGT bất biến).
- Dữ liệu: `customers.linked_retail_id` (migration nhỏ) hoặc dùng `shop_accounts.retail_customer_id` đã có.
- CLAUDE.md: một batch + `assertStmt` kiểm version/điểm/hoá đơn nợ (đã có); sổ điểm bất biến.

**N6. Chặn kích hoạt lại hồ sơ đã ẩn danh NĐ13.**
- Quy tắc: nhận biết ẩn danh (`name` bắt đầu "Khách đã xoá #" hoặc cờ `anonymized_at`); không cho kích hoạt lại; hiện chip "Đã ẩn danh" và bộ lọc riêng.
- Dữ liệu: có thể thêm `customers.anonymized_at` (migration) để không dựa vào tên.

**N7. Quyền xem công nợ/hạn mức.**
- Quy tắc: chỉ trả `debt`, `creditLimit`, `paymentTermsDays` khi có `debt.view`; danh sách ẩn cột/KPI nợ khi thiếu; xuất file che SĐT/email khi thiếu `customers.view_pii`.
- Dữ liệu/API: sửa `routes/customers.ts` và `retail-customers.ts` (không migration); thêm test phân quyền.

**N8. Nhập khách lẻ từ Excel và điểm đầu kỳ.**
- Quy tắc: tối đa 1000 dòng/lần, nhập lặp lại cùng file không tạo trùng (`onceStmt` theo hash file); trùng SĐT → hỏi cập nhật; điểm đầu kỳ ghi bút toán `adjust` lý do "Nhập đầu kỳ" (không sửa trực tiếp số dư, sổ điểm bất biến).
- Dữ liệu: không migration; mở rộng `import-excel.ts` (thêm `ImportKind`).

**N9. Khu vực, đồng ý nhận ưu đãi, nhắc sinh nhật.**
- Quy tắc: lưu quận/phường chuẩn (`customers.area`), ngày + nguồn đồng ý nhận ưu đãi (NĐ13), danh sách "sinh nhật tuần này" trên Tổng quan. Không làm ZNS/SMS (đã bỏ CSKH).
- Dữ liệu: migration thêm `area, marketing_consent_at, marketing_consent_source`.

**N10. Cảnh báo công nợ trên Tổng quan.**
- Quy tắc: tiện ích "khách nợ vượt hạn mức / quá hạn" (ngưỡng tách riêng, không ảnh hưởng chặn giao dịch); thêm "số ngày nợ tối đa" nếu chủ muốn chặn theo ngày.
- Dữ liệu: `dashboard.ts` (chỉ khi `debt.view`); setting mới đăng ký trong `settings-registry.ts`.

**N11. Mã khách lẻ ngắn.** Khách lẻ mới dùng `KL-0132` (dãy `doc_sequences 'KL'`), không đổi mã cũ. Cần chủ chốt (xem câu hỏi).

## 7. Danh sách màn cho concept (dựng bằng Astryx)

Quy ước chung: máy tính 1440 (khung chi tiết bên phải ≥ 1280) và điện thoại 390; dữ liệu mẫu: khách lẻ Nguyễn Thị Hương KL-0132 (842 điểm), Trần Quốc Bảo KL-0128 (nợ 320.000đ), Lê Thu Hà; khách sỉ Nhà hàng Sen Hồ Tây KH-0007 (MST 0108 765 432, hạn mức 30.000.000đ, kỳ hạn 15 ngày, 3 chi nhánh KH-0007-CN01 Tây Hồ, CN02 Cầu Giấy, CN03 Ba Đình; nợ 6.215.000đ, quá hạn 2.140.000đ), Quán cà phê Ban Mai KH-0011, Nhà hàng Hải Sản Biển Xanh KH-0004 (nợ 18.450.000đ quá hạn 12 ngày), Bếp ăn Trường MN Hoa Sen KH-0019; nhóm: Khách lẻ, Khách thân thiết, VIP chi tiêu cao, Sỉ cấp 1, Sỉ cấp 2; hoá đơn HD000104/118/121/124. Tiền "154.000đ", số lượng "1,250 kg". Cần quyền: owner, manager, accountant, warehouse, online_staff, cashier (xem ma trận ở `KH-PhuongAn-Desktop`).
Trạng thái chung cho mọi màn: **tải** (khung xương/Spinner), **rỗng** (EmptyState có nút "Xoá lọc" / "Thêm khách"), **lỗi** (Banner danger + "Tải lại"), **quyền** (ẩn khối nợ/hạn mức khi thiếu `debt.view`; ẩn SĐT/email khi thiếu `customers.view_pii`, hiện "Đã ẩn").

| # | Route | Mục đích | Vùng/khối (theo bố cục KiotViet) | Trạng thái rỗng / tải / lỗi / quyền | Máy tính vs điện thoại | Chỗ tốt hơn KiotViet |
|---|---|---|---|---|---|---|
| 1 | `/customers` (+ `?type=retail|b2b`, `?open=ID`) | Danh sách khách gộp | Hàng tab Tất cả / Khách lẻ / Khách sỉ + Nhập / Xuất / Cột / Thêm khách; 4 KPI (số khách, tổng bán, nợ, nợ quá hạn); khung lọc trái (nhóm khách, công nợ, tổng bán, mua gần nhất, khu vực, sinh nhật, trạng thái); thanh tìm; bảng cột chọn được; thanh hành động hàng loạt khi chọn dòng | Rỗng "Chưa có khách" + Thêm khách; lọc không khớp → Xoá lọc; thiếu `debt.view` → ẩn cột/KPI nợ | PC: khung lọc trái + bảng + khung chi tiết bên phải khi chọn dòng. ĐT: tab Lẻ/Sỉ, nút Lọc mở tờ lọc, thẻ khách, nút + nổi | Chip Lẻ/Sỉ cùng danh sách; số nợ đỏ khi quá hạn; KPI tính ở server trên toàn bộ kết quả lọc; hàng loạt gán nhóm/phụ trách/ngừng/gộp |
| 2 | `/customers` khung chi tiết (lẻ) | Hồ sơ khách lẻ | Đầu: tên, mã, nhóm, chip trạng thái; nút Sửa / Thu nợ / Gọi / Gộp / Ngừng; 4 thẻ (tổng bán, điểm, nợ, mua gần nhất); tab Đơn / Điểm / Công nợ / Web / Phân tích; khối liên hệ (SĐT, email, ngày sinh, địa chỉ, khu vực, đồng ý ưu đãi) | Chưa có đơn / chưa có điểm / chưa liên kết web; hồ sơ ẩn danh khoá nút Kích hoạt | PC: DetailPanel phải, nút ⤢ mở `/customers/:id`. ĐT: Sheet toàn màn, hàng nút Gọi/Zalo/Thu nợ/Sửa | Điều chỉnh điểm và thu nợ ngay trong chi tiết; phân tích hành vi mua |
| 3 | `/customers/:id` (sỉ) | Hồ sơ khách sỉ = công ty mẹ + chi nhánh | Quay lại; tên + mã + MST + chip; Tạo báo giá / Tạo đơn / Thu tiền / Sửa; 5 thẻ KPI (công nợ công ty mẹ, quá hạn, hạn mức chung, còn được nợ, tổng bán 12 tháng); tab Thông tin / Lịch sử mua / Công nợ / **Chi nhánh giao** / Giá riêng / Phân tích | Chưa có chi nhánh (bắt buộc ≥ 1); chưa có hoá đơn; giá riêng rỗng → "dùng bảng giá nhóm" | PC: trang đầy đủ hai cột (thông tin công ty mẹ | chi nhánh + liên hệ). ĐT: thẻ hạn mức + thanh sử dụng, tab cuộn, thanh dưới Thu tiền/QR/Nhắc nợ | Bảng chi nhánh có nợ/quá hạn/đơn 30 ngày từng chi nhánh và dòng tổng công ty mẹ; hạn mức chung hiển thị rõ |
| 4 | `/customers/:id` tab Công nợ | Thu và theo dõi nợ | Nút Thu tiền / Điều chỉnh / Chiết khấu thanh toán / Tạo QR / Nhắc nợ / Sao kê; chuyển chế độ Theo chi nhánh / Theo hoá đơn / Sổ nợ; bảng nợ theo chi nhánh + tổng; hoá đơn còn nợ nhóm theo chi nhánh (tích chọn gạch nợ) | Không nợ: "Khách chưa có nợ"; thiếu `debt.view` → ẩn cả tab; kỳ khoá → chặn có thông báo | PC: bảng rộng. ĐT: thẻ theo chi nhánh + thanh Thu tiền cố định | Công nợ theo chi nhánh (KiotViet không có); sổ nợ có dư sau từng dòng; phân bổ thu chọn tay |
| 5 | Hộp thoại Thu tiền / Điều chỉnh / QR | Ghi phiếu | Thu: số tiền, hình thức, quỹ, phân bổ hoá đơn; Điều chỉnh: loại (tăng/giảm, chiết khấu, xoá nợ, cấn trừ NCC, hàng trả), số tiền, hoá đơn, ngày, lý do; QR: mã VietQR, nội dung, trạng thái chờ + xác nhận tay | Vượt ngưỡng → "chờ chủ duyệt"; QR hết hạn/lỗi SePay → xác nhận tay | PC: hộp thoại ngang. ĐT: sheet đáy | Gạch nợ cũ trước tự động nhưng sửa tay được |
| 6 | Thêm/Sửa khách (hộp thoại) | Tạo/sửa hồ sơ | Chọn loại Lẻ / Sỉ; Lẻ: tên, SĐT (báo trùng), ngày sinh, giới tính, email, khu vực, địa chỉ, nhóm, phụ trách, đồng ý ưu đãi, cho nợ (thu gọn); Sỉ: tên công ty, mã (tự sinh), MST, SĐT, email, nhóm giá, hạn mức, kỳ hạn, phụ trách, địa chỉ xuất hoá đơn, liên hệ (≥ 1 nhận hàng), chi nhánh giao (≥ 1, mã -CNxx), cũng là NCC | Lỗi trường; trùng SĐT/MST; quản lý vượt ngưỡng hạn mức → gửi chủ duyệt (cần lý do); thiếu `b2b.write` → không hiện nút | PC: hộp thoại 760px. ĐT: toàn màn, nút Lưu cố định | Báo trùng ngay khi gõ; kiểm MST |
| 7 | `/customers` Nhập / Xuất / Cột | Dữ liệu hàng loạt | Cột hiển thị (nhớ theo máy); Xuất (phạm vi lọc/đã chọn, cột, .xlsx/.csv); Nhập (loại, file mẫu, kết quả hợp lệ/trùng/lỗi, tải dòng lỗi) | Lỗi file; quá 1000 dòng; thiếu quyền xuất PII → che | PC: hộp thoại. ĐT: ẩn (làm trên máy tính) | Xuất đúng toàn bộ kết quả lọc |
| 8 | `/customer-groups` | Danh sách nhóm khách | Tìm tên nhóm; gợi ý nhanh (chi tiêu cao, sinh nhật tháng này, lâu không mua, nợ quá hạn) kèm số khách; bảng: tên, áp dụng cho, điều kiện, cập nhật, số khách, giá/giảm giá; Xoá; + Nhóm khách hàng | Chưa có nhóm tự động; không xoá nhóm còn khách | PC đầy đủ. ĐT: danh sách thẻ, tạo/sửa ở máy tính | Mẫu có đếm trước số khách; hiển thị Lẻ/Sỉ |
| 9 | Tạo/sửa nhóm | Điều kiện nhóm | Chọn mẫu hoặc tự tạo; tên, áp dụng cho, giảm giá, phụ trách; điều kiện (tiêu chí, toán tử, giá trị), điều kiện thời gian; bộ đếm "Có N khách"; cơ chế cập nhật; chuyển ngay khách thoả mãn; ghi chú | "Không lấy được" khi chưa đủ điều kiện; thiếu tên; điều kiện trống giá trị | PC hộp thoại. ĐT: không dựng | Đếm số khách trước khi tạo |
| 10 | `/customer-groups/:id` | Chi tiết nhóm | Tab Thông tin / Danh sách khách (Đủ điều kiện, Thêm thủ công, Đã loại; thêm, bỏ, khôi phục) / Ưu đãi / Khuyến mãi (nút tạo khuyến mãi cho nhóm) | Nhóm rỗng; thành viên ghim/loại | PC hai cột. ĐT: không dựng | Nối thẳng Khuyến mãi hiện có |
| 11 | Gộp khách trùng | So sánh và gộp | Danh sách phát hiện trùng; hai hồ sơ cạnh nhau (giữ lại / sẽ ngừng); kết quả (đơn, điểm hợp nhất); lý do; cảnh báo chặn (nợ chưa trả, báo giá/đơn lặp) | Không có trùng; chặn khi còn hoá đơn nợ | PC; ĐT dùng Sheet đơn giản | So sánh trước khi gộp; không cho lẻ–sỉ |
| 12 | Tab Phân tích | Hành vi mua | Khách từ, lần cuối, thường mua (thứ, khung giờ), tổng mua/trả, tỷ lệ trả, biểu đồ theo tháng, kênh bán, top sản phẩm; bộ lọc 30 ngày / 3 tháng / 12 tháng (sỉ thêm theo chi nhánh) | Chưa đủ dữ liệu; lợi nhuận ẩn khi thiếu `prices.view_cost` | PC; ĐT cuộn dọc | Gợi ý chuẩn bị hàng theo ngày giờ khách hay mua |

## 8. Câu hỏi cần chủ quyết (kèm đề xuất)

1. Chốt phương án "một điểm vào, hai kiểu chi tiết" và giữ menu Khách lẻ / Khách sỉ làm lối tắt? **Đề xuất: đồng ý.**
2. Mỗi khách chỉ MỘT nhóm (nhóm quyết định giá) hay nhiều nhóm như KiotViet? **Đề xuất: một nhóm; nhiều nhãn tiếp thị làm sau nếu cần.**
3. Có làm nhóm khách tự động và giảm % mặc định? Hay chỉ dùng bảng giá theo nhóm? **Đề xuất: làm tự động cho nhóm lẻ (Khách thân thiết, VIP), nhóm sỉ chỉ bảng giá; bỏ % cho sỉ.**
4. Thu tiền sỉ: mặc định gạch hoá đơn cũ trước, có chọn tay theo chi nhánh? **Đề xuất: đồng ý.**
5. Khách lẻ có được thu nợ/điều chỉnh nợ từ ERP (không chỉ POS)? **Đề xuất: có, quyền `debt.write`.**
6. Liên kết khách lẻ–sỉ cùng người (không gộp)? **Đề xuất: có, qua SĐT.**
7. Mã khách lẻ mới ngắn `KL-0132` (giữ mã cũ)? **Đề xuất: có.**
8. "Tổng bán" thống nhất theo đơn hoàn tất trừ trả (có thuế), thêm cột "trước thuế" cho sỉ? **Đề xuất: đồng ý.**
9. Có cần "chỉ xem khách của mình" theo người phụ trách? **Đề xuất: chưa (1 cửa hàng).**
10. Khu vực (quận) và đồng ý nhận ưu đãi: bắt buộc nhập hay tuỳ chọn? **Đề xuất: tuỳ chọn, bắt buộc ghi đồng ý khi gửi ưu đãi.**
11. Cảnh báo công nợ: thêm "số ngày nợ tối đa" ngoài hạn mức tiền? **Đề xuất: có, mặc định chỉ cảnh báo, không chặn.**
12. Nhập khách lẻ từ KiotViet lúc go-live: có dữ liệu để nhập không? **Đề xuất: làm nhập Excel trước go-live.**

## 9. Artboard HTML đã vẽ (giữ nguyên, ngừng vẽ thêm)

18 file `project/KH-*.dc.html`, danh sách trong `boards-khach-hang.json`. Chưa vẽ: nhóm khách và gộp khách trên điện thoại (dùng máy tính); trạng thái rỗng/lỗi từng màn (mô tả ở mục 7); hộp thoại sửa hạn mức nợ (đã có: `CreditSheet`).

## PR 4b: khách theo khả năng (nhánh `claude/khach-theo-kha-nang`)

`customers.type` chỉ còn là dữ liệu cũ (lọc hồ sơ cũ, báo cáo cũ). Mọi khách đang hoạt động, chưa gộp đều làm được: MST, chi nhánh,
người liên hệ, hạn mức / kỳ hạn nợ, bảng giá / nhóm, tích điểm, ngày sinh, đơn sỉ, báo giá, nhập hàng loạt, bảng kê tháng, đơn lặp, bán nợ tại quầy.

| Quy tắc | Cách làm |
|---|---|
| Tích điểm | Theo kênh: POS và website tích, đơn sỉ không tích (như cũ). Thêm cờ nhóm `customer_groups.loyalty_earn` (migration 0088, mặc định 1 → không đổi điểm cũ). Nhóm tắt cờ → khách trong nhóm không tích. |
| Nhóm mặc định khách mới | Có MST, chi nhánh hoặc hạn mức → `si_1`; còn lại `le`. Nhóm không còn giới hạn theo loại. |
| Hạn mức | Một hạn mức chung: nợ hoá đơn mở + đơn sỉ đang mở chưa lập hoá đơn, dùng cho cả đơn sỉ và bán nợ tại quầy. |
| Đổi nhóm | Đổi sang/từ nhóm có bảng giá nhóm hoặc giảm giá → cần quyền `b2b.approve`. |
| Trùng SĐT | Chặn khi cả hai khách cùng không có MST (gợi ý gộp); có MST → chỉ cảnh báo. Trùng MST → cảnh báo. |
| Gộp / ẩn danh | Mọi khách. Gộp chuyển cả chi nhánh, liên hệ, giá riêng, báo giá, đơn lặp. Ẩn danh bị chặn khi có HĐ GTGT đã phát hành (`has_issued_vat_invoice`). |
| Hoá đơn GTGT | `buyer_tax_code` lấy từ MST của khách; không MST → người mua cá nhân. |
| Website giá sỉ | Liên kết tài khoản cần khách thuộc nhóm có bảng giá sỉ hoặc có giá riêng (hồ sơ sỉ cũ được giữ quyền); thiếu → `not_wholesale_customer`. |
| Nhập Excel | Hai mẫu (có MST / cá nhân) chỉ khác cột; khớp SĐT trên mọi khách; mã mới `KH-`. |

Còn để lại: bí danh tên hàng, mẫu ảnh nhập hàng loạt, lô nhập hàng loạt của khách nguồn chưa chuyển khi gộp; website vẫn tạo mã `KL-` khi khách tự đăng ký; ô chọn khách ở đơn sỉ / báo giá nạp sẵn 200 khách đang hoạt động (đơn mở từ hồ sơ khách vẫn chọn đúng).
