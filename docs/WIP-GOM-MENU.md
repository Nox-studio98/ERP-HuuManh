# Màn gom theo menu mới: phần chưa khớp concept (sửa sau)

> **Kết quả đợt sửa (8/12/2026, nhánh `ccr-1c3e028f-qcg7fr`) — đã xong cả 9 mục còn lỗi + lỗi ₫:**
> - [x] Khung tab (`App.tsx`): mọi bộ tab con lên hàng tiêu đề khi màn ≥ **1024px** (dưới 1024px — máy tính bảng dọc, điện thoại — tab vẫn nằm dưới thanh trên). Ô tìm Cài đặt xuống dòng riêng trên PC. Tab "Thu chi" → **"Tiền mặt"**.
> - [x] Nhãn tab điện thoại: chữ 14px, đệm hẹp, **nhãn ngắn** khi ở dưới thanh trên (Gợi ý / Đơn đặt / Từ NCC, SePay, Chung, Mẫu Zalo, Excel); tab tràn thì cuộn ngang + mép mờ phải (chỉ khi còn tab bị khuất), tự cuộn tab đang chọn vào khung.
> - [x] Chữ bị cắt 1440: Dịch vụ mua ngoài (mã đủ, hiện cột Đã trả), Gợi ý đặt hàng (tên NCC tối đa 3 dòng; nút khoá có nền/viền rõ), Hoá đơn đầu vào (₫ không rớt dòng — `Money` nowrap), Cài đặt (gợi ý "Tìm cài đặt (vd. tăng ca, thuế)").
> - [x] In báo cáo (Tổng hợp, Bán hàng, Tài chính; Cuối ngày dùng `PrintDoc` sẵn có): đầu trang có tên cửa hàng, tên báo cáo + mục chọn, kỳ, giờ in; lề 14mm; ẩn nút/ô nhập/mũi tên sắp xếp; nhãn biểu đồ đầy đủ khi in. Biểu đồ SVG cố định cao 220px khi in — trước đó Chrome chia trang sai làm **mất dòng cuối** tràn sang trang 2.
> - [x] "Áp khung chung cho màn chưa có concept": coi là xong nhờ khung tab chung ở trên.
> - Kiểm: tsc sạch; vitest 1797/1797; **E2E đủ 30 bộ đạt** trên bản gộp (`khach-si` lần đầu chập chờn, chạy lại đạt; `hr` cần `ATTENDANCE_QR_SECRET` trong `.dev.vars` — đã ghi chú ở `scripts/e2e-db.sh`).
> - Chưa chắc: tiêu đề cột bảng dài không lặp ở trang 2 khi in; Gợi ý đặt hàng với tên NCC rất dài vẫn có thể 3 dòng ở 1440.

> **Lựa chọn của chủ (8/12/2026)** — trang duyệt artifact không mở được từ tài khoản hiện tại nên chủ trả lời trực tiếp trong phiên. **Chọn "Sửa" tất cả**, không mục nào bỏ:
> - Chữ bị cắt ở 1440: Chi phí đầu vào (tên người bán), Dịch vụ mua ngoài (mã phiếu, cột Đã trả), Gợi ý đặt hàng (tên NCC, nút bị khoá tương phản thấp), Cài đặt (gợi ý ô tìm). Sổ quỹ đã xong 6/12.
> - Khung chung `App.tsx`: tab con lên hàng tiêu đề trên PC cho mọi bộ tab; nhãn tab không bị cắt trên điện thoại.
> - Lệch concept: tab "Thu chi" → "Tiền mặt"; gộp "Khung giờ giao" vào màn Website trên điện thoại; áp khung chung cho các màn chưa có concept.
> - Kiểm tra: sửa `e2e/gaps2.mjs` bước "Thiết lập giá"; chạy đủ E2E trên `main`; in thử báo cáo thật.
>
> **Đối chiếu trước khi sửa (8/12/2026, `main` = v1.3.1, ảnh 1440/390 với dữ liệu mẫu của `scripts/shots-nhom1/3/5.mjs`):**
> - ✅ Đã xong, không cần sửa: Chi phí đầu vào — tên người bán xuống 2 dòng, không còn cắt; Website điện thoại — "Khung giờ giao" đã nằm cùng một màn với khu vực (`Zones.tsx`); `gaps2` — chạy trên DB mới đạt toàn bộ, bước "Thiết lập giá" qua.
> - ❌ Còn lỗi: Dịch vụ mua ngoài — mã phiếu cắt "MDV-20261208-0…", cột "Đã trả" vẫn ẩn; Gợi ý đặt hàng — cột NCC cắt "Công ty …", hai nút "Tạo phiếu nhập nháp" / "Tạo đơn đặt NCC" khi khoá rất nhạt; Cài đặt — chữ gợi ý ô tìm cắt "…duyệt, th"; tab con lên hàng tiêu đề PC — mới có Ca bán hàng và Khách hàng (`inHeader`), 8 bộ tab còn lại vẫn nằm dưới; nhãn tab điện thoại — "Từ nhà c…" bị cắt; tab "Thu chi" chưa đổi "Tiền mặt".
> - ⚠️ Mới thấy: Chi phí đầu vào 1440 — số tiền dài ("12.800.000 ₫", "36.500.000 ₫") rớt ký hiệu ₫ xuống dòng ở cột Tiền hàng / VAT.
> - ⚠️ In báo cáo (bấm nút "In" → PDF A4 thật): ra được nội dung, nhưng thiếu tiêu đề báo cáo, tên cửa hàng và ngày in; không có lề trang (chữ dòng đầu sát mép, bị cắt); vẫn in nút "Xuất CSV" và mũi tên sắp xếp; nhãn biểu đồ cắt "Chủ cửa …".
> - Chưa rõ phạm vi: "áp khung chung cho các màn chưa có concept" — các màn này đã dùng `SetTabs`/`PageHeader` chung; cần chủ chỉ màn cụ thể nếu muốn đổi thêm.
> - Chưa chạy: E2E đủ các bộ (để chạy sau khi sửa xong).

> **Cập nhật 3/12/2026 (tối):**
> - Chủ quyết **bỏ đợt audit UX/UI theo nhóm** (Hàng hoá, Khách hàng, Giao dịch & NCC, Website). PR nháp #59, #60, #61 đã đóng, không gộp; không làm lại các sửa trong đó.
> - Đã đối chiếu ảnh chụp trên `main` với danh sách dưới: mục nào thực tế đã có thì đánh [x] kèm "Đã xong".
> - Danh sách việc còn lại để chủ duyệt (14 mục, có ảnh và đề xuất, chọn Sửa / Bỏ qua / Để sau): https://claude.ai/artifact/48xH35hzo73QAWdzE9PrTa. Phiên sau đọc lựa chọn bằng `ArtifactData` (collection `chon`, mỗi mục một doc: `choice` = `sua` | `bo` | `sau`, `note`) và **chỉ sửa các mục chọn "Sửa"**.
>
> Tóm tắt 14 mục trên trang duyệt:
> 1. Chữ bị cắt ở 1440: Sổ quỹ (bảng tràn, cột Trạng thái), Chi phí đầu vào (tên người bán), Dịch vụ mua ngoài (mã phiếu bị cắt, cột Đã trả ẩn), Gợi ý đặt hàng (tên NCC; nút bị khoá tương phản thấp), Cài đặt (gợi ý ô tìm).
> 2. Khung chung `App.tsx`: tab con lên hàng tiêu đề cho mọi bộ tab trên PC (đã có cờ `inHeader`); nhãn tab bị cắt trên điện thoại.
> 3. Lệch concept: tên tab "Thu chi"/"Tiền mặt"; In phiếu, cột Người lập, phân trang số ở Sổ quỹ; tab con "Khung giờ giao" của Website trên điện thoại; các màn chưa có concept chỉ áp khung chung.
> 4. Kiểm tra: E2E đủ 10 bộ trên `main`; sửa `gaps2` bước Thiết lập giá; thử in báo cáo thật.

Concept đã duyệt nằm ở `docs/wip/thiet-ke-menu/*.dc.html`. Đợt 2/12/2026 dựng lại 5 nhóm màn gom, chỉ kiểm bằng tsc và vitest, chưa chạy E2E (chủ tự chạy sau). Danh sách dưới đây ghi những chỗ còn lệch so với concept để làm ở đợt sau.

## Nhóm 1: Sổ quỹ + Chi phí đầu vào (PR #76)

- [ ] Tab cấp ứng dụng vẫn là Thu chi | Ngân hàng | SePay. "Tổng quỹ" mới chỉ là tab con trong Thu chi.
- [x] Chưa có bộ lọc "Loại thu chi" (API chưa hỗ trợ). Bộ lọc loại chứng từ chưa có "Chuyển quỹ". — **Đã xong** (đối chiếu ảnh 3/12: đã có bộ lọc Loại thu chi và loại chứng từ Chuyển quỹ).
- [x] Chưa có nút "In phiếu", chưa hiện cột "Người lập". — **Đã xong** (6/12, nhánh `claude/thao-tac-nhanh`: cột "In" có nút in từng phiếu, dùng lại mẫu in sẵn có; cột "Người lập" hiện ở PC).
- [x] Danh sách phiếu dùng nút "Tải thêm", concept dùng phân trang số. — **Đã xong** (6/12: `Pagination` của Astryx, điện thoại dùng kiểu gọn; API `GET /vouchers` nhận thêm `offset`, giữ nguyên `cursor` cũ).
- [ ] Các view Tổng quỹ, Sổ chi tiết, Chuyển quỹ, Đối soát ca mới chỉ đặt trong khung mới, nội dung bên trong vẫn như cũ.
- [ ] Màn Mua dịch vụ chưa chỉnh.
- [x] Sổ quỹ 1440: bảng phiếu tràn ngang, cột Trạng thái bị cắt. Cần thu hẹp cột "Người nộp / nhận · ghi chú" hoặc ẩn bớt cột ở độ rộng này. — **Đã xong** (6/12: đặt lại độ rộng cột, ảnh `docs/screenshots/nhanh-soquy-1440.png`).
- [ ] Chi phí đầu vào 1440: tên người bán bị cắt rất ngắn ("Công ty NK Tr...").
- [ ] E2E có thể vỡ: `smoke.mjs` (tab "Quỹ" đổi thành "Tổng quỹ", nút "+ Lập phiếu" tách thành "Phiếu thu" / "Phiếu chi", danh sách không còn `.dt-card`, "Đảo phiếu" nằm trong hàng mở rộng); `ban-le-shots` (tab "Sổ quỹ" đổi thành "Sổ chi tiết"); `import-internal-shots` và `ux-audit-shots` (nhãn nút bỏ tiền tố "+" và "⇄").

## Nhóm 2: Ca bán hàng + Khách hàng (PR #75)

- [ ] Tab "Lịch sử ca / Chốt ca" và huy hiệu ca trên thanh trên thuộc khung chung (`App.tsx`) nên chưa sửa theo concept.
- [x] Khách hàng: chi tiết vẫn mở ở khung bên phải. Concept mở rộng ngay trong dòng của bảng, với các tab Thông tin / Chi nhánh / Lịch sử đơn / Công nợ / Bảng giá. — **Đã xong** (đối chiếu ảnh 3/12: đã mở rộng ngay trong dòng (ảnh `gom-khach-mo-dong-*`)).
- [x] Khách hàng: bộ lọc Công nợ vẫn là radio, concept dùng checkbox; các bộ lọc còn lại vẫn chung một thẻ. — **Đã xong** (đối chiếu ảnh 3/12: Công nợ đã là checkbox).
- [x] Khách hàng 1440: tên khách sỉ bị cắt ngắn vì nhãn "Sỉ · N chi nhánh" chiếm chỗ. — **Đã xong** (đối chiếu ảnh 3/12: tên xuống 2 dòng, không còn cắt).
- [x] Lịch sử ca trên điện thoại vẫn dùng thanh chọn khoảng ngày cũ, chưa thành chip "7 ngày ▾" và "Thu ngân ▾". — **Đã xong** (đối chiếu ảnh 3/12: đã là chip).
- [ ] Màn Tài khoản website (`/shop-accounts`) chưa đổi.
- [ ] E2E: `smoke.mjs` và `khach-hang.mjs` đã sửa locator nhưng chưa chạy. Kiểm cả việc Button của Astryx có đưa aria-label xuống thẻ nút hay không (các nút "Thêm khách hàng", "Thu / chi két trong ca", "Chốt ca").

## Nhóm 3: Đặt hàng NCC + Website (PR #78)

- [ ] Website trên điện thoại vẫn giữ tab con "Khung giờ giao" (để E2E `online.mjs` không phải sửa). Concept gộp vào cùng một màn.
- [x] Khu vực giao lưu bằng nút "Lưu khu vực", concept lưu tự động. — **Đã xong** (đối chiếu ảnh 3/12: đã lưu tự động).
- [x] Chưa có liên kết "Xem rauhuyhung.com". — **Đã xong** (đối chiếu ảnh 3/12: đã có).
- [x] Gợi ý đặt hàng: không có cột "Đề xuất" riêng, số đề xuất được điền sẵn vào ô "SL đặt". — **Đã xong** (đối chiếu ảnh 3/12: đã có cột Đề xuất).
- [ ] Tab "Nội dung website", "Đơn đặt NCC", "Từ nhà cung cấp" chưa có concept riêng nên chưa sửa.
- [ ] Gợi ý đặt hàng 1440: ảnh vòng 2 thấy cột "Giá nhập gần nhất" bị cắt và chữ đơn vị cạnh ô SL đặt xuống dòng từng chữ. Đã đưa đơn vị vào trong ô và thu hẹp cột NCC nhưng chưa chụp lại để xác nhận.
- [ ] Ảnh 390 của Gợi ý đặt hàng mới chụp trạng thái trống (dữ liệu E2E không có hàng cần đặt).
- Ghi chú quyền: cột "Giá nhập gần nhất" và "Tạm tính" ở Gợi ý đặt hàng giờ chỉ hiện với `prices.view_cost` (trước đây ai có `purchasing.view` cũng thấy). Đây là thay đổi cố ý; nếu chủ muốn giữ như cũ thì đổi lại.

## Nhóm 4: Chấm công + Lương (PR #80)

- [ ] **Bỏ qua (có lý do)** — Thanh tab con (Bảng chấm công / Bảng công / Lịch ca, Bảng lương / Hoa hồng) thuộc khung chung `App.tsx`, vẫn nằm tách khỏi hàng tiêu đề. `SetTabs` dùng chung cho khoảng 9 bộ tab (Ca bán hàng, Sổ quỹ, Báo cáo, Cài đặt…); muốn gộp vào hàng tiêu đề thì phải đổi khung chung cho mọi màn, nên để làm riêng một đợt cho cả khung.
- [x] Chấm công 1440: thanh công cụ còn một dòng. Ở PC 1024–1599 "Xếp lịch" + "Xuất file" gom vào nút "⋯" (Thêm thao tác); từ 1600 trở lên hiện đủ nút. Nhãn phân đoạn rút về "Tuần/Tháng", "Theo ca/Theo nhân viên". Giữ `data-testid="approve-btn"`, nút "Chọn"; điện thoại giữ nguyên các nút.
- [x] Lương: dòng tổng là hàng cuối trong bảng (`DataTable` thêm prop `totalRow`: PC là `<tfoot>`, điện thoại là thẻ "Tổng" cuối danh sách).
- [x] Lương trên điện thoại: thanh nút dính đáy (Tính lại / Duyệt bảng lương / Chi lương / Đảo chi lương theo trạng thái, `data-testid="payroll-dock"`); PC vẫn để nút trong thẻ tiến trình. Chỉ có một bản nút ở mỗi cỡ màn, không thêm thao tác sửa lương đã duyệt.
- [x] Ô chọn tháng "Kỳ lương" (và "Kỳ" ở Thưởng/phạt, "Kỳ lương (tháng)" ở Hoa hồng) đổi sang `MonthSelect` hiện "Tháng 11/2026", giá trị gửi API vẫn là `YYYY-MM`.
- [x] Ảnh chụp có công chờ duyệt: `scripts/shots-nhom4.mjs` (SEED=1) tạo 3 yêu cầu bổ sung công qua `/me/attendance/corrections` nên thấy nút "Duyệt 3 công chờ".
- [ ] E2E (chưa chạy): `hr.mjs` đổi `fill` ô "Kỳ lương"/"Kỳ" thành `selectOption`; `hr-board.mjs` đổi tên tab "Tháng" (`exact: true`).
- Ghi chú quyền: giữ nguyên chặn `hr.sensitive`; tài khoản quản lý vào `/payroll` thấy "Bạn không có quyền xem trang này" (ảnh `gom-luong-quanly-1440.png`).

## Nhóm 5: Báo cáo + Cài đặt (PR #79)

- [x] Báo cáo: chưa có "Kiểu hiển thị: Biểu đồ / Báo cáo" và nút "In".
- [x] Báo cáo: tab Cuối ngày và Xuất Excel giữ bố cục cũ.
- [x] Báo cáo 390: các nút chọn thời gian xuống hai dòng.
- [x] Báo cáo: ảnh chụp chỉ có trạng thái trống (seed không có đơn trong tháng), cần chụp lại với dữ liệu thật để rà biểu đồ và bảng.
- [x] Cài đặt: vẫn sửa qua nút "Sửa" + hộp xem trước, chưa bật/tắt tại chỗ như concept.
- [x] Cài đặt: ô tìm nằm trên khung, concept đặt ở thanh tab.
- [x] Cài đặt: nhóm chưa có câu mô tả riêng (đang ghép tên vài tham số đầu).
- [x] Cài đặt 1440: một số tham số có nhãn dài làm chữ "Cần xác nhận" xuống dòng riêng.
  (Đã sửa ở nhánh `claude/sua-concept-nhom5`: nút "In" dùng `window.print()` + CSS in; công tắc bool vẫn đi qua hộp "Xác nhận thay đổi cài đặt"; mô tả nhóm là map trong `Settings.tsx`, không thêm khoá. Ảnh: `docs/screenshots/gom-baocao-*`, `gom-caidat-*`, script `scripts/shots-nhom5.mjs`.)
- [ ] E2E: `settings.mjs` đã đổi locator "Xem & lưu" → "Lưu cài đặt", chưa chạy.

## Đợt sửa lệch concept (3/12/2026): việc còn để lại

Đợt này sửa phần lớn các mục ở trên trong 5 PR nháp (#83 nhóm 1, #82 nhóm 2, #81 nhóm 3, nhóm 4 và 5 đang làm). Gộp theo thứ tự nhóm 1 → 5; các PR sau có thể xung đột ở `src/web/styles/app.css` và `src/web/App.tsx` (thường chỉ là hai bên cùng thêm khối CSS, giữ cả hai). Những mục dưới đây chưa làm, để chủ sửa sau.

### Nhóm 1 (PR #83)

- [ ] Nhãn tab vẫn là "Thu chi", chưa đổi thành "Tiền mặt" như concept (danh sách gồm mọi quỹ, không chỉ tiền mặt).
- [ ] Sổ chi tiết, Chuyển quỹ, Đối soát ca vẫn là tab con trong Thu chi (concept không có thiết kế riêng).
- [ ] Cột "Đã trả" ở Dịch vụ mua ngoài vẫn ẩn mặc định để bảng không tràn ở 1440.
- [ ] Ảnh `gom-soquy-*`, `gom-chiphi-*` chụp trước lần sửa độ rộng cột cuối: cần chụp lại 1440 để xác nhận bảng phiếu Sổ quỹ hết tràn ngang và tên người bán ở Chi phí đầu vào không còn bị cắt.
  - Sổ quỹ: **đã chụp lại** 6/12 (`docs/screenshots/nhanh-soquy-1440.png`, `-390.png`) sau khi thêm cột In, Người lập và phân trang số. Chi phí đầu vào chưa chụp lại.
- [ ] `e2e/smoke.mjs` mục 8 đã sửa locator, chưa chạy.
- Ghi chú API (6/12): `GET /vouchers` nhận thêm `offset` cho phân trang số (chỉ dùng khi không gửi `cursor`).
- Ghi chú API: `GET /vouchers` thêm tham số `categoryIds` (bộ lọc "Loại thu chi") và trả thêm `created_by_name`; quyền `finance.view` giữ nguyên.

### Nhóm 2 (PR #82)

- [ ] Màn Tài khoản website (`/shop-accounts`) giữ nội dung cũ (concept không có thiết kế riêng).
- [ ] Khách lẻ không có tab Chi nhánh / Bảng giá (không có dữ liệu tương ứng).
- [ ] Ảnh `gom-ca-lich-su-390.png` chụp trước khi rút gọn huy hiệu ca nên tiêu đề còn bị cắt; chụp lại nếu cần.
- [ ] E2E `khach-hang.mjs`, `pos-kv-b.mjs` đã sửa locator, chưa chạy.

### Nhóm 3 (PR #81)

- [ ] Nút ở trạng thái trống còn tương phản thấp, và nhãn tab trên điện thoại bị cắt ("Từ nhà c…"): cả hai nằm trong `App.tsx`, chưa sửa.
- [ ] Gợi ý đặt hàng 1440: tên nhà cung cấp còn bị cắt ("Công ty …").
- [ ] E2E `online.mjs`, `ux2b-shots.mjs` đã sửa locator, chưa chạy.

### Nhóm 4 (PR #85)

- [ ] Thanh tab con (Bảng chấm công / Bảng công / Lịch ca, Bảng lương / Hoa hồng) vẫn tách khỏi hàng tiêu đề: thuộc khung chung `App.tsx`, dùng cho khoảng 9 bộ tab ở màn khác nên chưa đụng.
- [ ] E2E `hr.mjs` (chọn kỳ bằng `selectOption`), `hr-board.mjs` (tab "Tháng", `exact: true`) đã sửa locator, chưa chạy.

### Nhóm 5 (PR #86)

- [ ] Cài đặt 1440: chữ gợi ý trong ô tìm trên thanh tab bị cắt ("tăng ca, duyệt, th…"); rút ngắn chữ gợi ý.
- [ ] Nút "In" báo cáo chưa thử in thật trên trình duyệt (chỉ kiểm CSS in).
- [ ] E2E `settings.mjs` không đổi locator nhưng chưa chạy lại với công tắc bật/tắt mới.

### Chung cho đợt này

- [ ] Vitest của PR #85, #86 chỉ chạy trên CI (không chạy cục bộ).

## Việc chung

- [ ] Chạy đủ 10 bộ E2E trên `main` sau khi gộp 5 nhóm.
- [ ] Sửa `e2e/gaps2.mjs` bước "Thiết lập giá": test chờ chữ "Chưa áp dụng" không thấy, dù kiểm tra API ngay trước đó qua. Lỗi có sẵn trên `main`.
