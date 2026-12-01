-- Nhóm Bán lẻ: danh mục cố định (id 910–919) và tham số mới.
-- Bì cân (milli-kg)
INSERT OR IGNORE INTO tare_types(id, name, tare_milli) VALUES (910, 'Túi nilon', 5), (911, 'Hộp nhựa nhỏ', 30), (912, 'Hộp nhựa lớn', 60), (913, 'Rổ nhựa', 250);

-- Khoản mục thu/chi két trong ca (không dùng id 910–911: đã là CHUYEN_QUY_RA/VAO). Không vào lãi lỗ trừ chi lặt vặt.
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (912, 'CHI_LAT_VAT_CA', 'Chi lặt vặt trong ca', 'out', 'opex');
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (913, 'TAM_UNG_CA', 'Tạm ứng từ két trong ca', 'out', 'transfer');
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (914, 'NOP_KET_GIUA_CA', 'Nộp két giữa ca', 'out', 'transfer');
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (915, 'BO_SUNG_KET_CA', 'Bổ sung tiền lẻ vào két', 'in', 'transfer');
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (916, 'THU_KHAC_KET_CA', 'Thu khác vào két trong ca', 'in', 'other_income');

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('pos.approval_pin_enabled', '1', 'Cho phép quản lý duyệt giảm giá/trả hàng/chi két bằng PIN tại quầy'),
  ('pos.tare_enabled', '0', 'Bật trừ bì khi cân tại quầy'),
  ('approval.shift_cash_out_vnd', '500000', 'Chi két trong ca vượt mức này cần quản lý duyệt (PIN)'),
  ('pos.shift_max_open_hours', '14', 'Ca mở quá số giờ này thì báo quản lý'),
  ('pos.manual_qr_confirm_enabled', '1', 'Cho quản lý xác nhận thủ công mã VietQR khi SePay chậm');
