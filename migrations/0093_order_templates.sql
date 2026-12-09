-- Đơn mẫu theo khách sỉ (góp ý khách nhiều chi nhánh): danh sách hàng hay đặt, dùng để đặt nhanh cho nhiều chi nhánh một lượt.
-- Mẫu thuộc KHÁCH MẸ (áp cho mọi chi nhánh). Dòng mẫu chỉ có hàng + đơn vị + số lượng mặc định (không lưu giá:
-- giá luôn tính lại theo bảng giá lúc lưu đơn).
CREATE TABLE order_templates (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  name TEXT NOT NULL,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by INTEGER REFERENCES users(id)
);
CREATE INDEX idx_order_templates_customer ON order_templates(customer_id, active);

-- default_qty_milli: số lượng mặc định theo ĐƠN VỊ CỦA DÒNG (unit) × 1000; NULL = để trống, nhân viên gõ khi đặt.
CREATE TABLE order_template_lines (
  template_id INTEGER NOT NULL REFERENCES order_templates(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  unit TEXT NOT NULL,
  default_qty_milli INTEGER CHECK (default_qty_milli IS NULL OR default_qty_milli > 0),
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (template_id, product_id)
);
