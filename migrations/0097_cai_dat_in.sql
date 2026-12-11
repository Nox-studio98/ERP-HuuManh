-- Mẫu in mới (11/12/2026): nhóm cài đặt "In ấn".
-- Logo lưu trên R2 (khoá print/logo), không nằm trong bảng settings.
-- Tên hộ KD, MST, địa chỉ, hotline, số tài khoản dùng lại các khoá shop.* và payment.* đã có.
INSERT OR IGNORE INTO settings(key, value, note) VALUES
 ('print.footer_note', 'Cảm ơn quý khách, hẹn gặp lại!', 'Dòng chân phiếu in'),
 ('print.receipt_paper', '80', 'Khổ giấy in nhiệt tại quầy: 80 hoặc 58 (mm)'),
 ('print.show_bank', '1', 'In số tài khoản cạnh mã QR trên hoá đơn và bảng kê còn nợ'),
 ('print.show_signatures', '1', 'In ô ký tên trên chứng từ A4');

INSERT INTO audit_log(action, entity, entity_id, after_json, reason)
SELECT 'settings.add', 'settings', key, json_object('value', value), 'Mẫu in mới (11/12/2026)'
  FROM settings WHERE key IN ('print.footer_note', 'print.receipt_paper', 'print.show_bank', 'print.show_signatures');
