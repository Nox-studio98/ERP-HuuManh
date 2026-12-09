# Bán khi hết tồn (tồn âm)

Góp ý khách, chủ đã chốt: "Không có tồn vẫn tạo được đơn bán", áp cho cả bán lẻ (POS) và bán sỉ, có công tắc trong Cài đặt.

- Công tắc: `stock.allow_negative` (Cài đặt → Bán hàng & giá → "Cho phép bán khi hết tồn (tồn âm)"). Mặc định **1 = bật**. Tắt = chặn `409 insufficient_stock` như cũ.
- Migration: `migrations/0091_ban_am.sql`. Code lõi: `src/worker/services/stock.ts` (phần "Bán khi hết tồn"). Test: `test/ban-am.test.ts`.

## Mô hình: lô âm

- Mỗi (mặt hàng, cửa hàng) có tối đa một **lô âm** `lots.is_deficit = 1`, mã `AM-P<hàng>-L<vị trí>`, đặt ở vị trí bán được (vị trí mặc định của hàng nếu bán được, không thì vị trí bán được đầu tiên). `received_at` cố định `2000-01-01` để không bao giờ thành "lô nhập gần nhất"; `expires_at` NULL; không NCC.
- CHECK mới: `qty_on_hand_milli >= 0 OR is_deficit = 1`; lô âm luôn `qty_reserved_milli = 0`. Lô thường giữ nguyên mọi CHECK cũ, nên chốt chặn bán đồng thời (EC-02) vẫn còn: hai lần bán cùng lúc không thể làm lô thật âm, lần sau rollback rồi POS tự tính lại một lần (phần thiếu khi đó vào lô âm).
- Lô âm được tạo rỗng (tồn 0, không thẻ kho) ngoài batch khi cần — vô hại nếu batch sau đó thất bại; `INSERT OR IGNORE` theo mã cố định chống tạo trùng.

## Bán / giao vượt tồn

`allocateForSale` (thay `allocateFefo` ở các chỗ xuất bán thật): FEFO lô thường trước → phần dương của lô âm (hàng khách trả về lô âm) → nếu cờ bật, phần còn thiếu ghi vào lô âm (`LotAllocation.deficit = true`).

Áp cho: POS bán (`pos.ts`), POS đổi hàng (`pos.ts`, `pos-returns.ts`), giao đơn sỉ (`b2b.ts` /deliveries/:id/confirm), giao đơn online / POS giao hàng (`online-ops.ts` shipOrder), nhận hàng đặt trước khuyến mãi (`promo-preorders.ts`).

**Không** áp cho: giữ hàng (đơn sỉ xác nhận, đơn online — `allocateFefo`/`allocateFefoPartial` loại lô âm), đóng giỏ quà (thành phần phải có thật), kiểm kê, xuất huỷ, xuất dùng nội bộ, chuyển kho, trả NCC (chứng từ kho có dòng lô âm → `422 deficit_lot`; cách ly lô âm → 422).

- **Đơn sỉ**: lúc xác nhận dùng luồng thiếu hàng có sẵn (`po.allow_short_confirm` + `so_shortages`). Lúc **giao**, cờ bật thì bỏ chặn `awaiting_stock`: phần chờ hàng xuất từ lô âm, dòng thiếu đó đóng với trạng thái `filled` (không phải `cancelled`) — hàng đặt NCC về vẫn cần để bù lô âm.
- **POS giao hàng** (`pos-delivery.ts` → `createSocialOrder` có `pos`): cờ bật thì giữ phần có tồn, phần thiếu không giữ và **không** thành đơn đặt trước; lúc giao phần thiếu xuất từ lô âm. Đơn online / mạng xã hội thường vẫn chặn như cũ (khách tự đặt trên web không được đặt vượt tồn).

### Giá vốn tạm

Phần bán âm lấy giá = bình quân gia quyền các lô bán được còn tồn; không còn thì giá nhập gần nhất (lô thường); không có gì thì 0 (`provisionalCost`). `lots.unit_cost` của lô âm = bình quân gia quyền giá tạm của phần đang âm, cập nhật **trong batch tại lúc ghi** (`deficitCostStmt`), đúng cả khi bán đồng thời.

## Tự bù khi hàng về

`settleDeficitStatements` chạy trong **cùng batch** với chứng từ làm tăng một lô thường ở vị trí **bán được** của cửa hàng đang âm:

| Đường vào | Nơi gọi |
|---|---|
| Phiếu nhập kho (có / không NCC) | `inventory.ts` planPost receipt |
| Nhận hàng theo đơn đặt NCC | `po.ts` receive (ref_type `purchase_order`) |
| Nhận chuyển kho | `inventory.ts` /stock-docs/:id/receive |
| Kiểm kê tăng, điều chỉnh tăng | `inventory.ts` planPost count / adjust |
| Đóng giỏ quà (giỏ đang bán âm) | `bundle-assembly.ts` |

Bù = min(số vào, phần âm): cặp thẻ kho `deficit_settle` (lô nguồn −s theo giá thật, lô âm +s theo giá tạm) + một dòng `deficit_settlements` (bảng chỉ ghi thêm) với `cogs_diff = ROUND((giá thật − giá tạm) × s / 1000)`. Nhiều dòng cùng mặt hàng trong một phiếu không bù trùng (`planned`). `assertStmt` ở đầu mỗi lần bù: nếu phần âm đã nhỏ đi hoặc giá tạm đã đổi do giao dịch đồng thời → `409 state_changed`, làm lại là đúng.

- Trả hàng theo đơn (POS, online, sỉ), huỷ đơn: cộng lại đúng lô đã xuất (`order_line_lots`), nên hàng bán âm trả về sẽ giảm phần âm. Trả hàng nhanh (không theo đơn) chọn lô thường trước, chỉ khi không còn lô thường mới vào lô âm.
- `pos-returns.ts` tạo lô `TH-…` chỉ khi mặt hàng không có lô nào (khi đó không có lô âm) nên không cần bù.

### Lãi lỗ

`purchaseVariance` ("Chênh lệch giá mua") trên `/reports/pnl`, `pnl-by-channel`, kế hoạch tài chính = `purchase_cost_adjustments.cogs_amount` + `deficit_settlements.cogs_diff`, theo ngày hàng về bù. Giá vốn trên dòng đơn (`order_lines.cost_amount`) giữ giá tạm (bất biến) — lãi gộp theo đơn/hàng là theo giá tạm; phần chênh nằm ở dòng chi phí này. Nếu sau đó chốt hoá đơn mua khác giá (B-09), phần đã bù được tính như "đã bán" nên chênh lệch tiếp tục vào `purchase_cost_adjustments` — cộng lại đúng (giá thật cuối − giá tạm).

## Tồn hiển thị

Mọi tổng tồn `SUM(qty_on_hand_milli …)` đã gồm lô âm nên ra số âm: danh sách hàng, POS (tìm hàng + bảng hàng), bảng đặt hàng đơn sỉ, tồn khả dụng (`availableQty`), "còn bán được", báo cáo tồn. Các chỗ trước đây lọc `qty_on_hand_milli > 0` cho tổng tồn đã đổi thành `(qty_on_hand_milli > 0 OR is_deficit = 1)`. Bình quân giá vốn, danh sách lô, chọn lô kiểm kê/xuất vẫn chỉ lấy lô dương (lô âm không lẫn vào).

Giao diện: `/api/auth/me` trả `allowNegativeStock`; POS (quầy, bảng hàng, giỏ di động, cân), đơn sỉ (tìm từng món và nhập theo bảng) hiện "vượt tồn — sẽ ghi tồn âm" (không chặn) khi bật; tắt thì giữ "vượt tồn" và server chặn như cũ (lỗi kèm tên hàng).

Ảnh: `docs/screenshots/ban-am-{pos,donsi}-{1440,390}.png`.

## Test

`test/ban-am.test.ts` kiểm chế độ mặc định (bật). Các test cũ kiểm việc chặn (`pos`, `pos-delivery`, `po-shortage`, `fix6a-exchange`, `order-correction`) đặt `stock.allow_negative = 0` trong `beforeAll`. Test mới cần chặn vượt tồn thì cũng đặt cờ như vậy.

## Giới hạn đã biết / quyết định

- Lô âm theo **cửa hàng** (không theo từng vị trí) vì bán hàng phân bổ theo cửa hàng; hàng về ở bất kỳ vị trí bán được nào của cửa hàng đều bù. Hệ quả: tồn theo từng vị trí có thể lệch (Kho lạnh nhận 10, bù 3 cho Quầy → Kho lạnh 7, Quầy 0) nhưng tổng đúng.
- Kiểm kê không đếm lô âm. Hàng thực có mà chưa nhập sổ (nguyên nhân thường gặp của bán âm) → lập **phiếu nhập** (nhập kho khác) để bù, không dùng kiểm kê.
- Gộp mã hàng: lô âm đi theo mã đích; mã đích có thể có hai lô âm — vẫn chạy đúng (bù lần lượt, bán âm ghi vào lô âm đầu tiên).
- Đặt hàng online trên website không được đặt vượt tồn (tồn khả dụng âm = hết hàng).
