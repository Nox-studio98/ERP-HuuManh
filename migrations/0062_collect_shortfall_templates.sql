-- Thu nợ QR: chấp nhận thiếu một chạm (N7) + mẫu tin Zalo do chủ sửa (N14).
ALTER TABLE debt_collect_requests ADD COLUMN shortfall_adjustment_id INTEGER REFERENCES debt_adjustments(id);

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('message.tpl.order_confirm', '{cua_hang} xác nhận đơn {ma_don} của {ten_khach}.
Giao {ngay_giao} {khung_gio} tại {chi_nhanh}. Tổng: {tong}.
Cảm ơn {xung_ho} đã đặt hàng ạ. Liên hệ: {hotline}', 'Mẫu tin Zalo: xác nhận đơn'),
  ('message.tpl.preparing', '{cua_hang}: đơn {ma_don} đang được soạn, sẽ giao {ngay_giao} {khung_gio} tại {chi_nhanh}. {xung_ho} cần đổi gì nhắn em sớm giúp ạ.', 'Mẫu tin Zalo: đang soạn hàng'),
  ('message.tpl.delivered', '{cua_hang}: đơn {ma_don} đã giao tại {chi_nhanh}. Hoá đơn {so_hoa_don}, tổng {tong}, hạn thanh toán {han_thanh_toan}. Cảm ơn {xung_ho} ạ.', 'Mẫu tin Zalo: đã giao hàng'),
  ('message.tpl.invoice', '{cua_hang} gửi {xung_ho} hoá đơn {so_hoa_don} ({tong}), hạn {han_thanh_toan}.
Chuyển khoản đúng nội dung {ma_thanh_toan} để hệ thống tự gạch nợ ạ.', 'Mẫu tin Zalo: gửi hoá đơn kèm QR'),
  ('message.tpl.paid', '{cua_hang} đã nhận {so_tien} của {ten_khach}. Cảm ơn {xung_ho} ạ. Dư nợ còn lại: {no_con_lai}.', 'Mẫu tin Zalo: đã nhận tiền'),
  ('message.tpl.reminder_soon', '{cua_hang} xin nhắc {ten_khach}: khoản {so_tien} sắp đến hạn ({han_thanh_toan}). Dư nợ hiện tại {no_con_lai}. Cảm ơn {xung_ho} ạ.', 'Mẫu tin Zalo: nhắc nợ sắp đến hạn'),
  ('message.tpl.reminder_overdue', '{cua_hang} xin nhắc {ten_khach}: khoản {so_tien} đã quá hạn ({han_thanh_toan}). {xung_ho} sắp xếp thanh toán giúp em, chuyển khoản nội dung {ma_thanh_toan}. Nếu đã chuyển rồi xin bỏ qua tin này.', 'Mẫu tin Zalo: nhắc nợ quá hạn'),
  ('message.tpl.reminder_late', '{cua_hang} kính gửi {ten_khach}: công nợ {no_con_lai} đã quá hạn nhiều ngày (khoản gần nhất hạn {han_thanh_toan}). Rất mong {xung_ho} thanh toán sớm, liên hệ {hotline} nếu cần trao đổi.', 'Mẫu tin Zalo: nhắc nợ quá hạn nặng'),
  ('message.tpl.thanks', '{cua_hang} cảm ơn {ten_khach} đã đặt hàng. Hẹn {xung_ho} đơn kế tiếp ạ.', 'Mẫu tin Zalo: cảm ơn'),
  ('message.tpl.short_stock', '{cua_hang}: đơn {ma_don} của {ten_khach} hiện thiếu một số mặt hàng, em sẽ giao phần còn lại sau. {xung_ho} thông cảm giúp em ạ. Liên hệ: {hotline}', 'Mẫu tin Zalo: đơn thiếu hàng');
