-- Đơn sỉ (nhóm don-si): hoá đơn lưu chi nhánh giao + yêu cầu thu nợ QR theo tổng cho nhiều hoá đơn.

-- N4: chi nhánh giao của hoá đơn (= orders.address_id lúc lập). Hoá đơn đã phát hành HĐĐT để NULL; khi đọc lấy từ đơn (COALESCE).
ALTER TABLE invoices ADD COLUMN address_id INTEGER REFERENCES customer_addresses(id);
UPDATE invoices
   SET address_id = (SELECT o.address_id FROM orders o WHERE o.id = invoices.order_id)
 WHERE order_id IS NOT NULL AND einvoice_status <> 'issued';
CREATE INDEX idx_invoices_address ON invoices(address_id) WHERE address_id IS NOT NULL;

-- N6: yêu cầu thu nợ QR theo tổng. Mã thanh toán riêng (cùng tiền tố nợ sỉ + 8 chữ số, không trùng pay_codes).
-- mode: oldest = gạch hoá đơn cũ nhất trước (có thể giới hạn một chi nhánh); selected = chỉ các hoá đơn đã chọn (items_json).
CREATE TABLE debt_collect_requests (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  mode TEXT NOT NULL CHECK (mode IN ('oldest','selected')),
  address_id INTEGER REFERENCES customer_addresses(id),   -- chỉ với mode oldest: giới hạn một chi nhánh
  items_json TEXT,                                        -- mode selected: [{"invoiceId":1,"amount":123}]
  amount INTEGER NOT NULL CHECK (amount > 0),             -- số tiền trên QR
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','cancelled')),
  expires_at TEXT NOT NULL,
  event_id INTEGER REFERENCES sepay_events(id),
  payment_id INTEGER REFERENCES debt_payments(id),
  paid_amount INTEGER,
  paid_at TEXT,
  note TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_collect_customer ON debt_collect_requests(customer_id, status);

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('sepay.collect_qr_ttl_hours', '48', 'Số giờ mã QR thu nợ theo tổng còn hiệu lực');
