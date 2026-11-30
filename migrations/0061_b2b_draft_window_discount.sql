-- Đơn sỉ: khung giờ giao (orders.receiver_name/phone đã có từ 0004), ghi chú dòng, lý do chiết khấu, tham số mới (nhóm don-si, N1/N8/N9/N10/N12/N13).
-- Trạng thái 'draft' đã có sẵn trong CHECK của orders (migration 0001).
ALTER TABLE orders ADD COLUMN delivery_window TEXT;       -- ví dụ '06:00-08:00'
ALTER TABLE orders ADD COLUMN discount_reason TEXT;       -- bắt buộc khi có chiết khấu (orders.discount / order_lines.discount đã có từ 0001)
ALTER TABLE order_lines ADD COLUMN note TEXT;             -- ghi chú theo dòng ("chín vừa"), in lên phiếu soạn
CREATE INDEX idx_orders_b2b_dup ON orders(customer_id, address_id, delivery_date) WHERE channel = 'b2b';

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('b2b.delivery_windows', '05:00-06:00,06:00-08:00,08:00-10:00,10:00-12:00,12:00-17:00', 'Các khung giờ giao đơn sỉ (cách nhau dấu phẩy)'),
  ('b2b.max_discount_bp', '500', 'Chiết khấu đơn sỉ vượt % này (tính trên tiền hàng) cần quyền duyệt b2b.approve (500 = 5%)'),
  ('b2b.weight_tolerance_bp', '500', 'Hàng cân: giao lệch quá % so với đặt thì phải ghi lý do (500 = 5%)'),
  ('b2b.return_max_days', '2', 'Trả hàng sỉ quá số ngày kể từ ngày giao cần quyền duyệt và mặc định không nhập lại kho'),
  ('debt.small_writeoff_vnd', '50000', 'Khách chuyển thiếu dưới số tiền này: nhân viên được ghi chiết khấu/xoá nợ một chạm (kèm lý do); trên mức này cần duyệt');
