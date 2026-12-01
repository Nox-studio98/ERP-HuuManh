-- Công tắc gửi chiết khấu sang MISA (mặc định TẮT: gửi như cũ cho tới khi chủ xác nhận tên trường với MISA).
INSERT OR IGNORE INTO settings(key, value, note) VALUES
 ('einvoice.misa_send_discount', '0', 'Gửi chiết khấu dòng/đơn sang MISA [Cần xác nhận tên trường với MISA]');
