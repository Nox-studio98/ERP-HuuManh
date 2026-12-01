-- Nhóm Bán lẻ (KiotViet-gap): cột mới cho dòng hàng, thanh toán, QR quầy, ca & két; bảng PIN duyệt tại quầy, bì cân.
-- Chỉ thêm cột/bảng; không đổi nghiệp vụ cũ.

-- N2/N3/N4: ghi chú dòng (≤200 ký tự), lý do giảm giá dòng, khối lượng bì đã trừ (milli-kg; qty_milli là khối lượng tịnh)
-- order_lines.note: do 0061_b2b_draft_window_discount.sql tạo (cùng kiểu TEXT, dùng chung cho bán lẻ và bán sỉ).
ALTER TABLE order_lines ADD COLUMN discount_reason TEXT;
ALTER TABLE order_lines ADD COLUMN tare_milli INTEGER NOT NULL DEFAULT 0 CHECK (tare_milli >= 0);

-- N5: tiền khách đưa (chỉ tiền mặt); tiền thừa = tendered − amount
ALTER TABLE payments ADD COLUMN tendered INTEGER;

-- N1: QR quầy nhận thiếu (status vẫn 'pending', received_amount > 0) và xác nhận thủ công khi SePay chậm
ALTER TABLE pos_qr_requests ADD COLUMN received_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pos_qr_requests ADD COLUMN partial_event_id INTEGER REFERENCES sepay_events(id);
ALTER TABLE pos_qr_requests ADD COLUMN manual_by INTEGER REFERENCES users(id);
ALTER TABLE pos_qr_requests ADD COLUMN manual_ref TEXT;
ALTER TABLE pos_qr_requests ADD COLUMN manual_reason TEXT;
ALTER TABLE pos_qr_requests ADD COLUMN manual_at TEXT;
CREATE INDEX idx_pos_qr_manual ON pos_qr_requests(manual_at) WHERE manual_by IS NOT NULL;

-- N8: bảng kê mệnh giá lúc mở / đóng ca (JSON {"500000":2,...}), tiền giữ lại két cho ca sau, phiếu chuyển quỹ nộp két
ALTER TABLE shifts ADD COLUMN opening_denoms_json TEXT;
ALTER TABLE shifts ADD COLUMN closing_denoms_json TEXT;
ALTER TABLE shifts ADD COLUMN kept_cash INTEGER;
ALTER TABLE shifts ADD COLUMN deposit_transfer_id INTEGER REFERENCES fund_transfers(id);

-- N6: PIN duyệt tại quầy của người có quyền duyệt (băm PBKDF2, không lưu rõ); sai 5 lần khoá 15 phút
CREATE TABLE approval_pins (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  pin_hash TEXT NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- N4: danh mục bao bì trừ bì khi cân (milli-kg: 30 g = 30)
CREATE TABLE tare_types (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  tare_milli INTEGER NOT NULL CHECK (tare_milli > 0 AND tare_milli <= 100000),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
