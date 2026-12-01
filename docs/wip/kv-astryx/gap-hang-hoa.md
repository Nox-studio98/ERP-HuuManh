# Đối chiếu nhóm Hàng hoá, Giá, Kho: KiotViet và Rau Huy Hùng (tiền tố HH-)

Nguồn: `kv/retail-hang-hoa__*.txt`, ảnh `kiotviet-anh-hh/`, mã nguồn `/home/user/wt-ref` (main). Viết tắt code: P = `src/web/screens/Products.tsx`, Pr = `Prices.tsx`, I = `Inventory.tsx`, Imp = `Import.tsx`, CI = `CountImport.tsx`.
Nguyên tắc chốt của chủ: **giao diện giống KiotViet và làm tốt hơn nếu được; nghiệp vụ hiện tại GIỮ NGUYÊN**. Mọi cải tiến nghiệp vụ nằm ở mục 5 (chờ duyệt), không coi là đã có.

## 1. Bảng đối chiếu

| Tính năng | KiotViet | Rau Huy Hùng hiện tại (file:dòng) | Trạng thái | Đề xuất (giao diện) | Ưu tiên |
|---|---|---|---|---|---|
| Cột lọc trái: nhóm, tồn, dự kiến hết hàng, thời gian tạo, NCC, thương hiệu, vị trí, loại, trạng thái | Cột lọc cố định bên trái, chọn nhiều giá trị | `FilterBar` có Nhóm, Đang bán, Tồn (P:46-52); lọc nằm ngang, gập thành "nâng cao" | Làm chưa tốt | Cột lọc trái trên máy tính (nhóm dạng cây, tồn, hạn dùng lô, xuất xứ, vị trí, NCC, trạng thái); điện thoại: chip + sheet | Cao |
| Tìm kiếm: theo mã, tên, ghi chú, mã vạch | Ô tìm có tuỳ chọn tìm theo | `SearchInput` tên/SKU/mã vạch (P:53) | Có | Thêm tìm nâng cao (theo ghi chú, xuất xứ, vị trí); phím `/` | Vừa |
| Chọn cột hiển thị | Biểu tượng "Tuỳ chọn hiển thị" | `useColumnPrefs`/`ColumnsMenu` có trong list.tsx nhưng P chưa dùng (cột ẩn theo `hideBelow`) | Làm chưa tốt | Dùng `ColumnsMenu` cho bảng hàng hoá | Vừa |
| Nhóm hàng nhiều cấp | Cây nhóm, nhóm cha, xoá chỉ khi nhóm rỗng | `product_groups` phẳng (migrations/0001_init.sql:114); P chỉ có select nhóm, không có màn quản lý nhóm | Thiếu | Màn quản lý nhóm (tạo/sửa/kéo thả/xoá khi rỗng); lọc theo nhóm gồm nhóm con. Cần cột `parent_id`: thuộc đề xuất mục 5 | Vừa |
| Thương hiệu | Danh mục riêng | Không có; chỉ `origin` text tự do (P:102) | Thiếu | Không làm thương hiệu. Xuất xứ dùng như danh mục có lọc (Mỹ, Úc, Hàn, NZ, Hoà Lộc) | Vừa |
| Vị trí (kệ, tủ) | Nhiều vị trí/hàng | Bảng `locations` (quầy, kho lạnh) gắn theo lô, không gắn theo hàng | Làm chưa tốt | Hiển thị vị trí lô trong tab Tồn kho; vị trí mặc định theo hàng: đề xuất mục 5 | Thấp |
| Loại hàng: Hàng hoá / Dịch vụ / Combo / Sản xuất | Menu "+ Tạo mới" 4 loại | Chỉ 1 loại. Combo ở `d4/Bundles.tsx` + `/assembly-orders` (đóng khay trừ thành phần FEFO) | Thiếu | Menu "+ Thêm mới": Hàng hoá, Dịch vụ (phí giao hàng, túi), Khay/combo (mở màn Bundles). Sản xuất: Không cần (đóng khay đã bao). Dịch vụ cần cờ loại: đề xuất mục 5 | Vừa (dịch vụ), Không cần (sản xuất) |
| Thêm/sửa hàng: mã tự sinh, mã vạch, ảnh, giá vốn, giá bán, tồn đầu, mô tả | Hộp thoại tab Thông tin / Mô tả | Sheet rộng 1 cột (P:70-133): SKU bắt buộc; ảnh nằm ở tab Bán online (P:96 `ProductOnline`); không có mô tả | Làm chưa tốt | Form 2 cột, ảnh lên đầu, thêm mô tả, SKU tự sinh nếu trống. KHÔNG thêm ô tồn đầu/giá vốn (nghiệp vụ giữ: tồn đầu qua phiếu nhập) | Cao |
| Sao chép hàng hoá | Nút "Sao chép" trên dòng | Không có | Thiếu | Nút Sao chép: mở form điền sẵn, bỏ mã vạch và SKU | Vừa |
| Đơn vị tính và quy đổi | Bật trong thiết lập; 1 thùng = 20 lốc | Có `product_units` (factor, mã vạch riêng) (P:116-125) | Có | Giữ; thêm dòng xem trước "1 thùng = 10 kg = 20 hộp" | Vừa |
| Thuộc tính / biến thể | Thuộc tính (size, màu) | Không có (KOANG-TRONG: Thấp) | Không cần | Trái cây dùng SKU riêng theo phân loại (loại 1/loại 2) | Không cần |
| Bán theo cân + tem cân | Không đặc thù | Có `sell_by_weight` + EAN-2 trong POS | Có | Giữ | Đã có |
| Ngừng kinh doanh / cho bán lại (từng dòng và hàng loạt) | Nút trên dòng + menu ... | Cờ `active`, chỉ đổi trong form; lọc "Đang bán" (P:49) | Làm chưa tốt | Nút Ngừng/Cho bán trên dòng và hàng loạt; hộp xác nhận nêu tồn, đơn giữ hàng, hiển thị website | Cao |
| Xoá hàng hoá, gợi ý kiểm kho về 0 | Xác nhận; nếu tồn ≠ 0 gợi ý phiếu kiểm về 0; tên thêm {DEL} | Không có xoá; có `merge-into` (P:139) | Thiếu | Nút Xoá có kiểm tra. Quy tắc xoá thuộc mục 5 | Vừa |
| Chọn nhiều + thao tác hàng loạt (đổi nhóm, ngừng, xoá, đặt điểm, in tem, xuất) | Tick + menu ... | `DataTable` của P không có cột tick | Thiếu | Cột tick + thanh hành động: Đổi nhóm, Đặt giá, In tem, Tạo đơn đặt NCC, Xuất file, Ngừng bán | Cao |
| Mở rộng dòng: tab Thông tin / Mô tả / Thẻ kho / Tồn kho / Lô-HSD | Panel mở rộng dưới dòng | Bấm dòng mở sheet sửa (P:57); thẻ kho chỉ có API `/stock/card` (inventory.ts:811); lô ở tab Truy vết của Kho | Thiếu | Panel xem nhanh bên phải (`SplitLayout` + `DetailPanel` đã có) với 4 tab; giữ "Sửa" là nút trong panel | Cao |
| Nhập Excel + tuỳ chọn | Xử lý trùng mã, cập nhật tồn/giá vốn/mô tả/trạng thái | `Import.tsx` đã có 2 bước, mẫu xlsx/csv, xem trước, KPI, lọc Tất cả/Lỗi/Tạo mới/Đã có, **chọn Bỏ qua hoặc Cập nhật dòng đã có** (ảnh import-3). Không có chọn cột ghi đè, không cảnh báo trùng tên gần giống | Có, làm chưa tốt | Thêm chọn cột được ghi đè (giá bán, nhóm, xuất xứ, mô tả...) và trạng thái "Có thể trùng". Không có tuỳ chọn cập nhật tồn/giá vốn (nghiệp vụ giữ) | Vừa |
| Xuất Excel | Toàn bộ hoặc theo chọn | `ExportButton` CSV, chỉ dòng đã tải (P:33; phân trang 100) | Làm chưa tốt | Hộp thoại xuất: Đang chọn / Đang lọc / Tất cả, chọn cột, .xlsx; giá vốn chỉ khi có quyền | Vừa |
| In tem mã vạch hàng loạt | Chọn nhiều, số tem = tồn, loại giấy, tuỳ chọn hiển thị | Chỉ 1 tem/lần bằng `window.print` (P:164) | Thiếu | Hộp thoại in: số tem theo tồn/lô vừa nhập/nhập tay, khổ tem, tem cân, tem lô, xem trước | Cao |
| Tự gợi ý thông tin theo mã vạch | Dữ liệu mẫu KiotViet | Có `/products/lookup` | Có | Giữ | Đã có |
| Dự kiến hết hàng (số ngày), lọc, tạo đặt hàng nhập | Cột + lọc khoảng ngày + chọn dòng "Đặt hàng nhập" | Có `/purchasing/suggestions` ở màn "Gợi ý đặt hàng" (`d4/Purchasing.tsx:67`: tốc độ bán, còn đủ N ngày) và `/stock/alerts` ở I:49; danh sách hàng hoá chưa có cột | Làm chưa tốt | Cột "Còn bán được" trong bảng hàng hoá (dùng cùng dữ liệu `daysCover`) + hành động hàng loạt "Tạo đơn đặt NCC" chuyển sang `/purchase-orders` | Cao |
| Phân tích hàng hoá | Trang "Xem phân tích" theo 1 hàng | Có báo cáo bán hàng theo SKU (`SalesReports`), chưa có trang theo từng hàng | Thiếu | Trang con phân tích (KPI, xu hướng, kênh, khách mua nhiều, giá vốn theo lô) | Vừa |
| Tồn kho theo vị trí; Thẻ kho | Tab Tồn kho / Thẻ kho | Dữ liệu có (`/stock/lots`, `/stock/card`); không có UI trong hàng hoá | Thiếu | Hai tab trong panel xem nhanh | Cao |
| Hàng theo Lô-HSD, FEFO, cách ly, truy vết | Bật tuỳ chọn; gợi ý lô gần hết hạn; báo cáo hạn dùng | Có đầy đủ, vượt KiotViet: `/stock/lots`, quarantine, trace (I:429); cảnh báo 4 nhóm (I:49-90) | Có | Thêm tab "Lô – HSD" liệt kê toàn bộ lô (hiện chỉ tìm theo hàng/quét mã) | Vừa |
| Thiết lập giá: bảng giá, lịch sử, đổi hàng loạt | Bảng giá + công thức + phạm vi | Có 3 tab Đổi giá / Bảng giá / Lịch sử (Pr:13-22), duyệt, cảnh báo dưới giá vốn, giá riêng theo khách | Có | Giữ 3 tab | Đã có |
| Công thức giá từ bảng gốc, làm tròn, tự cập nhật theo bảng gốc | Có | Không | Thiếu | Khối "Công thức" trong form bảng giá và trong tab Đổi giá (điền sẵn Giá mới, vẫn áp dụng qua `/prices/bulk`). Lưu công thức/tự cập nhật: mục 5 | Cao |
| Xem nhiều bảng giá cạnh nhau (tối đa 5) | Có | Không (KOANG-TRONG: CC) | Thiếu | Tab "So sánh": lưới giá vốn / giá nhập cuối / các bảng giá, sửa tại ô, biên lãi | Cao |
| Rà giá bán ≤ giá vốn / giá nhập cuối | Bộ lọc giá bán với toán tử | Chỉ cảnh báo lúc đổi giá (Pr:123, 129) | Thiếu | Bộ lọc "Giá bán ≤ giá vốn" toàn bảng, tô đỏ ô vi phạm | Cao |
| Xuất/nhập Excel bảng giá | Có | Không | Thiếu | Nút Xuất Excel; Nhập giá theo SKU đi qua xem trước như Import | Vừa |
| Cập nhật giá ngay trong phiếu nhập | Biểu tượng giá tại Nhập hàng | `/prices/suggested`; không có popup trong phiếu nhập | Làm chưa tốt | Popover "Giá bán các bảng" tại dòng phiếu nhập | Vừa |
| Chỉ bán hàng có trong bảng giá | Có | Không | Thiếu | Tuỳ chọn cảnh báo khi lập đơn | Thấp |
| Phân quyền bảng giá (xem/tạo/sửa/xoá/import/xuất) | Có | `prices.view_sell`, `prices.write`, `prices.view_cost` | Có | Tách quyền Xuất file (mục 5) | Thấp |
| Kiểm kho: phiếu tạm, Thực tế/Chênh lệch, cân bằng | Thêm hàng bằng tìm, quét, nhóm, Excel | Có `stock-docs` type `count` (snapshot, khoá lô, duyệt, chênh lệch vào P&L); `CountImport.tsx` nhập Excel vào phiếu nháp (ảnh count-import-*) | Có | Thêm "chọn theo nhóm hàng" khi tạo phiếu; quét mã | Vừa |
| Kiểm kho: gộp phiếu tạm, sao chép phiếu, huỷ cân bằng | Có | Thiếu gộp + sao chép (KOANG-TRONG) | Thiếu | Nút Gộp phiếu / Sao chép trong tab Chứng từ | Vừa |
| Chuyển hàng giữa chi nhánh | 2 bước: Đang chuyển, Nhận (SL nhận, ghi chú) | Có type `transfer` 2 bước giữa `locations`; `ReceiveSheet` bắt lý do khi nhận thiếu (I:350) | Có | Chỉ cần giữa kho lạnh và quầy; đổi tên hiển thị rõ "Kho lạnh → Quầy". Không làm chi nhánh | Đã có / Không cần (chi nhánh) |
| Xuất huỷ có lý do theo lô | Có, chọn lô | Có type `waste`, lý do dập/héo/hết hạn/hao cân (I:15), >5% lượng nhập cần duyệt (inventory.ts:508) | Có | Ảnh chứng từ khi huỷ, hiển thị % hao hụt của lô, báo cáo hao hụt (mục 5) | Cao |
| Serial/IMEI | Có | Không | Không cần | Trái cây không có số serial | Không cần |
| Giá vốn/trạng thái theo chi nhánh | Có | Không | Không cần | 1 cửa hàng | Không cần |

## 2. 10 khoảng trống quan trọng nhất
1. Danh sách hàng hoá chưa có chọn nhiều và thao tác hàng loạt (đổi nhóm, ngừng/cho bán, đặt giá, in tem, xuất, tạo đặt NCC).
2. Chưa có xem nhanh một hàng với tab Tồn kho / Lô-HSD / Thẻ kho (dữ liệu và API đã có, thiếu giao diện).
3. In tem: chưa hàng loạt, chưa chọn khổ/số lượng, chưa tem cân, tem lô.
4. Cột "Còn bán được" (số ngày) và tạo đơn đặt NCC thẳng từ danh sách (dùng dữ liệu `/purchasing/suggestions`).
5. Thiết lập giá thiếu công thức từ bảng gốc, làm tròn, xem nhiều bảng giá cạnh nhau.
6. Rà giá bán ≤ giá vốn trên toàn bộ bảng giá.
7. Bộ lọc trái đầy đủ (nhóm cây, xuất xứ, hạn dùng lô, vị trí, NCC) và chọn cột hiển thị.
8. Nhóm hàng nhiều cấp và màn quản lý nhóm.
9. Nhập Excel chưa chọn cột ghi đè/không cảnh báo trùng tên; xuất Excel chỉ CSV dòng đã tải.
10. Ngừng bán/xoá chưa có kiểm tra tồn, đơn giữ hàng, website; chưa gợi ý kiểm kho về 0; xuất huỷ chưa có ảnh và báo cáo hao hụt.

## 3. Edge case còn thiếu
- Ngừng bán Táo Envy khi còn 18,500 kg và 2 đơn sỉ đang giữ 2,000 kg: phải hiện cảnh báo; hàng đã giữ vẫn giao; ẩn khỏi POS và website; không ẩn khỏi lô, thẻ kho, báo cáo.
- Xoá hàng đã có hoá đơn: không được xoá, chỉ ngừng; hàng còn tồn 0,800 kg phải đưa tồn về 0 bằng phiếu huỷ/kiểm kê rồi mới xoá.
- Đổi đơn vị chính của hàng đã có tồn (kg sang hộp) làm lệch số lượng milli của mọi lô: phải khoá, chỉ thêm đơn vị quy đổi.
- Sao chép hàng có mã vạch: mã vạch phải bị bỏ trống, không thì trùng với hàng gốc.
- Nhập Excel trùng tên khác mã (Cam Mỹ / Cam My) tạo hàng đôi; hiện chỉ gộp sau bằng `merge-into`. Cần cảnh báo "có thể trùng" từ lúc xem trước.
- Tem cân: tem in 1,250 kg × 154.000 = 192.500 ₫ phải khớp EAN-2 mà POS đọc; tem in rồi mới đổi giá thì POS tính giá mới hay giá in trên tem (cần chủ quyết, câu hỏi 1).
- Dự kiến hết hàng: sau Tết/lễ tốc độ bán gấp 3 nên trung bình 14 ngày cho kết quả sai; cần chọn cửa sổ 7/14/30 ngày. Hàng HSD 5 ngày: còn bán 8 ngày nhưng lô hết hạn sau 3 ngày thì không phải "đủ hàng".
- Bảng giá có công thức: bảng gốc đổi giá lúc có đơn sỉ nháp: giá bảng con đổi theo hay giữ (cần quy tắc hiệu lực).
- Làm tròn xuống 1.000 ₫ khiến giá sỉ bằng giá vốn (Sầu riêng Ri6 sỉ 118.000 = vốn 118.000): cảnh báo sau khi tính công thức.
- Kiểm kho khi đang bán: số hệ thống đổi giữa lúc đếm và lúc cân bằng; hiện đã có snapshot + khoá lô, cần hiển thị rõ "đã bán thêm sau khi chụp số liệu".
- Hai người kiểm kho lạnh và quầy rồi gộp: cùng một lô đếm ở 2 vị trí, gộp phải cộng theo vị trí, không cộng đôi một vị trí.
- Chuyển kho lạnh sang quầy nhận thiếu (chuyển 20 kg, nhận 19,2 kg): đã bắt lý do, nên cho chọn "hao hụt khi chuyển" để tự sinh phiếu huỷ 0,8 kg.
- Xuất huỷ lô đã cách ly hoặc lô đã bán một phần: lượng huỷ tối đa = còn lại; nhập số có 3 chữ số thập phân.
- Xuất Excel đang lọc nhưng bảng mới tải 100 dòng: file thiếu mà không báo.

## 4. Làm chưa tốt (UX, dữ liệu, quyền)
- P: bấm dòng mở sheet sửa, không có xem nhanh; người chỉ có quyền xem mở ra là tem (P:57) và không thấy tồn theo lô.
- Form hàng hoá một cột dài trên 1440px; ảnh nằm ở tab khác; thiếu mô tả; SKU bắt buộc.
- Chỉ 3 tiêu chí lọc; tìm kiếm không theo xuất xứ, vị trí.
- Giá vốn đã ẩn theo quyền (tốt); cần giữ tương tự trong tem, xuất Excel, lưới so sánh giá, panel lô khi không có `prices.view_cost`.
- Bảng giá: không có công thức và làm tròn nên phải nhập từng giá hàng chục mặt hàng.
- Thẻ kho và danh sách lô nằm ngoài màn hàng hoá, người dùng khó tìm.
- Nhóm hàng không có màn quản lý riêng.
- `ExportButton` CSV chỉ lấy dòng đã tải.

## 5. Đề xuất nghiệp vụ (chờ chủ duyệt; nghiệp vụ hiện tại GIỮ NGUYÊN)

Mỗi mục: quy tắc mới | lý do | ảnh hưởng dữ liệu/API | giữ quy ước CLAUDE.md. Chưa vẽ vào concept như đã có.

| # | Quy tắc đề xuất | Lý do | Dữ liệu/API (migration?) | Tuân thủ quy ước |
|---|---|---|---|---|
| N1 | Khoá đơn vị chính khi hàng đã có lô/chứng từ; chỉ thêm đơn vị quy đổi | Tránh lệch số lượng milli (edge case 3) | Kiểm tra ở `PUT /products/:id`; không cần migration | Lỗi validation 422 |
| N2 | Xoá hàng chỉ khi chưa có `stock_moves`/dòng đơn/dòng phiếu; còn lại ép sang Ngừng bán; tên thêm hậu tố nếu có tham chiếu | Học KiotViet ({DEL}); bảo vệ lịch sử | `DELETE /products/:id` mới; có thể thêm `deleted_at` (migration) | Xoá + audit cùng 1 `db.batch`; `assertStmt` kiểm tra không có chứng từ |
| N3 | Ngừng bán: ghi audit; cảnh báo còn tồn/đơn giữ; ẩn khỏi POS, website, báo giá; lô vẫn bán nốt qua đơn đã giữ | Cửa hàng ngừng hàng mùa vụ nhưng còn tồn | Dùng cờ `active` sẵn có; cần lọc ở POS/website | 1 batch + audit |
| N4 | Nhóm hàng 2 cấp (`parent_id`), lọc theo nhóm gồm nhóm con; xoá nhóm chỉ khi rỗng | Học KiotViet; "Trái cây nhập khẩu › Táo" | Migration thêm `parent_id` vào `product_groups` (file mới, không sửa 0001) | Id danh mục mới ≥ 900 |
| N5 | Loại hàng Dịch vụ (`kind='service'`): không tạo lô/stock_moves, không in tem, doanh thu tách trong báo cáo | Phí giao hàng, túi, công cắt gọt hiện phải ghi tay | Migration thêm cột `kind`; POS/đơn sỉ bỏ qua kiểm tồn | Thuế GTGT theo dòng giữ nguyên |
| N6 | Tem cân sinh EAN-2 từ giá hiện hành lúc in; POS luôn tính theo giá hiện hành và cảnh báo nếu tem lệch giá | Tránh bán sai giá khi đổi giá giữa ngày | Không cần migration (chỉ cảnh báo) | Không ghi dữ liệu mới |
| N7 | Tem lô in từ phiếu nhập đã ghi sổ; mã tem = mã lô | Truy vết nhanh bằng quét | Chỉ đọc `lots`; không migration | Bảng lô bất biến |
| N8 | Cột "Còn bán được" = tồn khả dụng ÷ tốc độ bán (7/14/30 ngày) và so với HSD lô gần nhất | Học KiotViet "Dự kiến hết hàng"; đã có `daysCover` ở purchasing | Mở rộng `GET /products` hoặc gọi `/purchasing/suggestions` | Chỉ đọc |
| N9 | Hành động hàng loạt "Tạo đơn đặt NCC" gom theo NCC từ các hàng đã chọn | Rút ngắn luồng từ danh sách | Dùng `POST /purchase-orders` sẵn có | Mỗi PO 1 batch |
| N10 | Công thức giá: lưu `base_list_id`, `pct_bp`, `round_to`, `auto_follow` trên bảng giá; "tự cập nhật" chỉ sinh dòng giá mới có hiệu lực, qua duyệt nếu vượt ngưỡng | Học KiotViet; nhập tay hàng chục giá sỉ | Migration thêm cột vào `price_lists` | Lịch sử giá bất biến, không sửa dòng cũ; 1 batch |
| N11 | Chặn áp dụng giá nếu ≤ giá vốn khi bật "giữ biên tối thiểu x%" | Làm tròn công thức làm giá sỉ chạm vốn | Thêm setting `prices.min_margin_bp` vào `settings-registry.ts` | Khai báo trong registry (CLAUDE.md) |
| N12 | Lưới so sánh sửa tại ô vẫn đi qua `/prices/bulk` (duyệt, lịch sử) | Giữ kiểm soát giá | Không thêm API | Giữ nguyên |
| N13 | Import Excel hàng hoá: chọn cột được ghi đè; trạng thái "Có thể trùng" theo tên chuẩn hoá; vẫn không cập nhật tồn/giá vốn | Ngăn hàng đôi (edge case 5) | Mở rộng `/imports/products/preview` | Ghi trong 1 batch + audit |
| N14 | Xuất Excel xử lý ở server theo bộ lọc, cột giá vốn cần `prices.view_cost`; tách quyền xuất file; audit khi có giá vốn | Chống rò giá vốn, xuất thiếu dòng | `GET /products/export` mới | Mặc định từ chối, `requirePerm` |
| N15 | Kiểm kho: gộp phiếu nháp (cộng theo lô + vị trí), sao chép phiếu, chọn hàng theo nhóm | Học KiotViet; kiểm 2 khu cùng lúc | `POST /stock-docs/merge-count`; phiếu mới là nháp | Phiếu gốc giữ nguyên, đánh dấu đã gộp; không sửa chứng từ đã ghi sổ |
| N16 | Chuyển kho: khi nhận thiếu, cho chọn "hao hụt khi chuyển" và tự sinh phiếu huỷ phần thiếu | Chênh 0,8 kg do dập | Mở rộng `POST /stock-docs/:id/receive` | assertStmt + 1 batch |
| N17 | Xuất huỷ: ảnh chứng từ bắt buộc từ ngưỡng giá trị; hiển thị % hao hụt của lô; báo cáo hao hụt theo lý do/ngày/hàng | Chống thất thoát, thực tế hao hụt cao | Dùng R2 + bảng đính kèm (migration); báo cáo từ `stock_moves` waste | `stock_moves` bất biến |
| N18 | Vị trí mặc định theo hàng (kho lạnh/quầy) để gợi ý khi nhập và kiểm | Nhân viên biết để ở đâu | Migration cột `default_location_id` | — |

## 6. Danh sách màn cho concept (dựng bằng Astryx)

Quy ước chung cho mọi màn máy tính: giữ khung hiện có (thanh trên có tên màn, chỉ báo ca, Ctrl+K; sidebar nhóm Kho & hàng; `PageHeader` phụ đề + nút bên phải). Trạng thái chung: tải (skeleton bảng 8 dòng), rỗng (EmptyState + nút hành động), lỗi (banner đỏ + Thử lại), quyền (nút ẩn/vô hiệu; cột và ô giá vốn ẩn khi thiếu `prices.view_cost`; thông báo "Bạn chưa có quyền" khi vào route không có quyền).

### M1. Danh sách hàng hoá (`/products`, sửa)
- **Mục đích:** tìm, rà, thao tác hàng loạt mọi mặt hàng.
- **Vùng (giống KiotViet):** (a) cột lọc trái: nhóm hàng dạng cây có số lượng, tồn kho (còn/dưới tối thiểu/hết), còn bán được (≤3, ≤7 ngày), hạn dùng lô (sắp hết/đã hết), xuất xứ, vị trí, NCC, trạng thái bán, thời gian tạo; (b) hàng đầu: tìm nâng cao (mã/tên/mã vạch/ghi chú), nút Cột, Xuất file, Nhập từ Excel, `+ Thêm mới` (menu Hàng hoá/Dịch vụ/Khay); (c) KpiRow (đang bán, dưới tối thiểu, còn bán ≤3 ngày, ngừng bán); (d) bảng: tick, ảnh+tên, SKU, nhóm, tồn, còn bán được, giá vốn*, giá bán, nút Tem; dòng tổng cộng; sắp xếp theo cột; (e) thanh thao tác hàng loạt khi có tick; (f) mở rộng dòng hoặc panel phải (M2).
- **Trạng thái:** rỗng (chưa có hàng / không khớp lọc + Xoá lọc), tải, lỗi; hàng ngừng bán mờ + nhãn; tồn dưới tối thiểu cam; còn bán ≤ 3 ngày đỏ.
- **Dữ liệu mẫu:** Táo Envy NZ 18,500 kg, vốn 98.927, giá 154.000/kg; Cherry Mỹ 3,200 kg, 484.000; Cam Mỹ 42,000 kg, 86.000; Xoài cát Hoà Lộc 63.000; Sầu riêng Ri6 164.000; Măng cụt 145.000; Nho xanh Úc 259.000; Lê Hàn Quốc 99.000; Dâu tây Đà Lạt hộp 250g 55.000; Bơ 034 ngừng bán.
- **Điện thoại:** thẻ 1 hàng (ảnh, tên, tồn, nhãn còn bán, giá), chip lọc nhanh + sheet bộ lọc, giữ lâu để chọn nhiều, nút nổi `+`.
- **Làm tốt hơn KiotViet:** nhãn "còn bán được" tính cả HSD lô; chọn cột nhớ theo thiết bị; phím `/` tìm, `N` thêm, `Esc` đóng panel; KpiRow bấm để lọc.
- **Phím tắt:** `/`, `N`, `E` sửa dòng đang chọn, `Space` tick, `Ctrl+P` in tem.

### M2. Xem nhanh một hàng (panel phải của `/products`, mới)
- **Vùng:** đầu panel (ảnh, tên, SKU, nhóm, nhãn: bán theo cân, quản lý lô, đang bán); 4 tab: **Thông tin** (mã vạch, đơn vị + quy đổi, giá bán các bảng giá, giá vốn*, HSD mặc định, tồn tối thiểu, thuế, vị trí, mô tả), **Tồn kho** (theo vị trí: tồn/giữ/khả dụng; tổng), **Lô – HSD** (lô, ngày nhập, HSD còn bao nhiêu ngày, còn, vị trí; màu theo FEFO; nút Xuất huỷ, Truy vết, Cách ly), **Thẻ kho** (lọc ngày, loại; thời gian, chứng từ, số lượng, tồn sau; bấm mở phiếu). Chân panel: Sửa, Sao chép, In tem, Phân tích, menu ... (Ngừng bán, Gộp mã trùng, Xoá).
- **Trạng thái:** Lô rỗng ("Chưa có lô tồn"), thẻ kho rỗng, tải, quyền (không có `inventory.view` thì ẩn tab Lô/Thẻ; ẩn giá vốn theo quyền).
- **Điện thoại:** mở thành trang chi tiết toàn màn hình với tab cuộn ngang.
- **Tốt hơn KiotViet:** lô có đề xuất xử lý (≤2 ngày: gợi ý khuyến mãi xả cuối ngày); thẻ kho có số dư chạy và nhảy tới phiếu.

### M3. Thêm/sửa hàng hoá (Sheet từ `/products`, sửa)
- **Vùng:** tab Thông tin / Bán online (đã có); khối 2 cột: SKU (tự sinh nếu trống), tên, nhóm (select cây + "Tạo mới"), xuất xứ, đơn vị chính (khoá khi có lô), mã vạch, HSD, tồn tối thiểu, thuế, vị trí; ảnh lớn + 3 ô phụ; cờ Bán theo cân, Quản lý lô-HSD, Đang bán; khối Đơn vị quy đổi (đơn vị, hệ số, mã vạch, giá riêng) + dòng xem trước; Mô tả. Chân: Sao chép, Gộp mã trùng, Ngừng bán, Bỏ qua, Lưu.
- **Trạng thái:** lỗi từng ô (SKU trùng, mã vạch trùng), xung đột phiên bản (`version`), quyền `products.write`.
- **Điện thoại:** các khối gập thành trang con; ảnh chụp bằng camera; Lưu cố định ở đáy.
- **Tốt hơn KiotViet:** nhắc rõ "tồn đầu nhập qua phiếu nhập"; xem trước quy đổi bằng ví dụ thực.

### M4. Menu loại hàng + form Dịch vụ (đề xuất, chờ duyệt)
- Menu `+ Thêm mới` 3 lựa chọn; form Dịch vụ rút gọn (mã, tên, nhóm, giá, thuế, đơn vị, bán trực tiếp). Ẩn mọi trường kho. Ghi rõ "(đề xuất, chờ duyệt)".

### M5. Quản lý nhóm hàng (hộp thoại từ ô Nhóm, đề xuất chờ duyệt vì cần `parent_id`)
- Cây 2 cấp có số hàng, kéo thả; form phải: tên, nhóm cha, Xoá (chỉ khi rỗng), Lưu. Rỗng: "Chưa có nhóm nào".

### M6. Ngừng bán và xoá có kiểm tra (hộp thoại)
- Ngừng bán: nêu tồn, số lô, đơn sỉ đang giữ, đang hiện website. Xoá: nếu có chứng từ thì chặn và đề xuất Ngừng bán; nếu còn tồn đề xuất phiếu huỷ/kiểm kê về 0. Xoá hẳn (đề xuất, chờ duyệt); Ngừng bán là cờ `active` hiện có.

### M7. Chọn nhiều và thao tác hàng loạt (`/products`, mới)
- Thanh thao tác: Đổi nhóm, Đặt giá (mở `/prices` tab Đổi giá với hàng đã chọn), In tem, Tạo đơn đặt NCC, Xuất file, Ngừng bán, Xoá. Số đã chọn + tên rút gọn; bỏ chọn.

### M8. In tem mã vạch và tem cân (hộp thoại, mới)
- **Vùng:** bảng hàng + số tem (nguồn: theo tồn / lô vừa nhập / nhập tay); lựa chọn Loại tem (sản phẩm, cân, lô-HSD), khổ giấy (cuộn 50×30, 72×22, A4 65 tem), máy in, tuỳ chọn hiển thị (giá + /kg, tên cửa hàng, xuất xứ, ngày đóng gói/HSD, EAN-2 cân); khung xem trước 3 loại; Xuất Excel; In N tem.
- **Trạng thái:** chưa có mã vạch (tự sinh nội bộ), thiếu giá (cảnh báo), không kết nối máy in (xem trước + in PDF), quyền (giá vốn không bao giờ in).
- **Điện thoại:** bước đơn giản, tem lô sau khi ghi sổ phiếu nhập, in qua máy in di động.
- **Tốt hơn KiotViet:** tem cân khớp EAN-2 của POS; tem lô để truy vết.

### M9. Nhập Excel hàng hoá (`/import?kind=products`, sửa)
- **Vùng (giữ):** tab loại dữ liệu, bước 1 tải mẫu, bước 2 chọn file, KPI, lọc kết quả, bảng. **Thêm:** khối tuỳ chọn (Bỏ qua/Cập nhật đã có; chọn cột ghi đè; cảnh báo trùng tên, mã vạch) và trạng thái "Có thể trùng". Không có tuỳ chọn tồn/giá vốn.
- **Trạng thái:** file quá 1000 dòng, sai định dạng, dòng lỗi không ghi; xong: Tạo mới/Cập nhật/Bỏ qua.
- **Điện thoại:** đã hỗ trợ (ảnh import-*-390); chỉ thêm khối tuỳ chọn gập.

### M10. Xuất Excel (hộp thoại, sửa)
- Phạm vi Đang chọn/Đang lọc/Tất cả; lưới chọn cột; khoá cột giá vốn khi thiếu quyền; xuất .xlsx hoặc CSV.

### M11. Phân tích một hàng (trang con của `/products`, mới)
- KPI (doanh thu, số lượng, giá vốn*, lãi gộp*, hao hụt), biểu đồ cột kg/ngày, so sánh kênh POS/online/sỉ, khách sỉ mua nhiều, giá vốn theo lô/NCC. Bộ lọc thời gian. Rỗng: "Chưa có giao dịch trong kỳ". Ẩn lãi/giá vốn theo quyền.

### M12. Thiết lập giá: tab So sánh (`/prices`, mới) và Đổi giá có công thức (sửa)
- Giữ 3 tab Đổi giá / Bảng giá / Lịch sử, thêm tab **So sánh**: chọn tối đa 5 bảng giá (chip), cột giá vốn BQ, giá nhập cuối, các bảng giá; bộ lọc rà soát (Giá bán ≤ giá vốn / ≤ giá nhập cuối); sửa tại ô; ô đỏ + biên %; Xuất/Nhập Excel.
- Tab **Đổi giá**: thêm khối Công thức (áp cho hàng đang hiện/nhóm, bảng gốc ± %, làm tròn, giữ biên tối thiểu) điền sẵn ô Giá mới; áp dụng như hiện nay.
- **Điện thoại:** thẻ mỗi hàng (giá chung, sỉ, biên), chạm sửa.
- **Tốt hơn KiotViet:** biên lãi hiện ngay dưới mỗi giá; cảnh báo chạm giá vốn sau làm tròn; vẫn qua duyệt.

### M13. Bảng giá với công thức (Sheet từ `/prices` tab Bảng giá, đề xuất chờ duyệt)
- Giữ trường hiện có (tên, kênh, loại, nhóm khách, khách riêng, ưu tiên) và thêm khối Công thức (bảng gốc, điều chỉnh %, làm tròn, hàng chưa có, tự cập nhật, thêm sẵn mọi hàng). Cột "Công thức" trong danh sách.

### M14. Kho: tab "Lô – HSD" (`/inventory`, mới) và Cảnh báo (sửa)
- **Vùng:** tab thứ 4 cạnh Cảnh báo/Chứng từ/Truy vết lô; KPI (đã hết hạn, ≤2 ngày, ≤5 ngày, cách ly); bảng lô theo FEFO: hàng, lô, nhập, HSD còn N ngày, còn, vị trí, giá vốn lô*, cột "Đề xuất" (giảm giá xả / xuất huỷ / bán trước); chọn nhiều: Xuất huỷ, Cách ly, Tạo khuyến mãi xả.
- **Trạng thái:** không có lô sắp hết hạn ("Kho đang ổn" như hiện nay); quyền `inventory.view`.
- **Điện thoại:** thẻ lô theo mức độ khẩn, vuốt để huỷ.

### M15. Kho: Chứng từ kiểm kê, gộp, sao chép (`/inventory` tab Chứng từ, sửa)
- Danh sách phiếu (loại, trạng thái, ngày, giá trị) giữ nguyên; thêm tick các phiếu nháp để **Gộp phiếu**, nút **Sao chép** trên phiếu; lọc loại "Kiểm kê".

### M16. Phiếu kiểm kê (Sheet DocEditor type count, sửa)
- Bảng lô: hàng, lô, vị trí, hệ thống, thực tế (nhập), chênh lệch (đỏ khi thiếu, xanh khi dư), thành tiền chênh*; thêm hàng bằng tìm / quét / theo nhóm / nhập Excel (`CountImportSheet` đã có); Lưu tạm, Gửi duyệt/Hoàn thành. Cảnh báo "đã bán thêm sau khi chụp số liệu".
- **Điện thoại:** đếm bằng quét mã, nút ± lớn, bàn phím số 3 chữ số thập phân.

### M17. Chuyển kho lạnh sang quầy (Sheet type transfer + ReceiveSheet, đã có, sửa nhẹ)
- Phiếu: kho đi, kho nhận (2 vị trí), dòng lô + SL chuyển; trạng thái Đang chuyển; nhận: SL nhận, ghi chú nhận, "hao hụt khi chuyển" (đề xuất chờ duyệt).

### M18. Xuất huỷ và hao hụt (Sheet type waste, sửa; báo cáo hao hụt, mới)
- Phiếu huỷ: lô, số lượng, lý do (dập/héo/hết hạn/hao cân/khác), ảnh chứng từ (đề xuất), % hao hụt của lô, cảnh báo >5% cần duyệt (đã có). Báo cáo: tổng hao hụt theo lý do/ngày/hàng, % so lượng nhập, top hàng hao hụt.
- **Điện thoại:** quét lô → chọn lý do → chụp ảnh → Huỷ (luồng 3 chạm).

## 7. Artboard HTML đã vẽ (giữ nguyên, không vẽ thêm)
Thư mục `project/`, tiền tố HH-, 20 file; danh sách và kích thước trong `boards-hang-hoa.json`. Đã tự xem kỹ 12 bản (danh sách, chọn nhiều, xem nhanh x3, phân tích, form, loại hàng, ngừng/xoá, nhóm, in tem, nhập Excel, danh sách mobile); các bản Giá (so sánh, đổi giá, bảng giá, mobile), Xuất Excel, In tem mobile chỉ qua kiểm tra tràn chữ tự động, chưa xem lại bằng mắt. Một số artboard thể hiện đề xuất nghiệp vụ (quy tắc nền xanh "Quy tắc mới") cần coi là "(đề xuất, chờ duyệt)": Nhóm nhiều cấp, Dịch vụ, Xoá hàng, Công thức bảng giá. Chưa vẽ: kho Lô-HSD, kiểm kê, chuyển kho, xuất huỷ, hao hụt (dừng theo hướng đổi sang Astryx).

## 8. Câu hỏi cần chủ quyết
1. Tem cân đã in rồi mà đổi giá: POS tính theo giá hiện hành (đề xuất, kèm cảnh báo lệch) hay theo giá in trên tem?
2. Có làm nhóm hàng 2 cấp (cần migration `parent_id`) hay giữ phẳng, dùng nhãn nhóm như hiện nay? Đề xuất: làm 2 cấp.
3. Có cần loại "Dịch vụ" (phí giao hàng, túi, công cắt gọt) trên POS/đơn sỉ không? Hiện phí giao hàng đang tính ở đâu? Đề xuất: làm loại dịch vụ rút gọn.
4. Cửa sổ tính "còn bán được": 7, 14 hay 30 ngày (đề xuất 14, cho đổi)?
5. Bảng giá con có tự cập nhật theo bảng gốc không (đề xuất: tắt mặc định, bật theo bảng, mọi thay đổi vẫn qua duyệt)?
6. Ngưỡng biên tối thiểu khi đổi giá (đề xuất 8%, chặn khi giá ≤ vốn)?
7. Xuất huỷ có bắt ảnh chứng từ từ ngưỡng giá trị nào (đề xuất 500.000 ₫ hoặc lô cách ly)?
8. Quyền Xuất file riêng (`products.export`) có cần tách khỏi `products.write` không?
