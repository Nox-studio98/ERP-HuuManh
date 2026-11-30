-- Tham số nhóm khách hàng / cảnh báo công nợ (khai báo trong settings-registry.ts).
INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('customers.debt_alert_enabled', '1', 'N10: hiện tiện ích khách nợ vượt hạn mức / quá hạn trên Tổng quan'),
  ('customers.debt_max_days', '0', 'N10: số ngày nợ tối đa trước khi cảnh báo (0 = không dùng); chỉ cảnh báo, không chặn');
