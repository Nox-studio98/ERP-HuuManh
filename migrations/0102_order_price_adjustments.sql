-- Lịch sử cập nhật giá hàng loạt cho đơn hàng cũ theo Bảng giá khách hàng (nhóm / giá riêng).
-- Cho phép điều chỉnh cả giảm giá và tăng giá; đồng bộ công nợ / dư có và giữ đầy đủ dấu vết kiểm toán.

CREATE TABLE order_price_adjustments (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                         -- DCG-YYYYMMDD-0001
  customer_id INTEGER REFERENCES customers(id),
  mode TEXT NOT NULL CHECK (mode IN ('customer_auto', 'price_list')),
  target_price_list_id INTEGER REFERENCES price_lists(id),
  date_from TEXT,
  date_to TEXT,
  orders_count INTEGER NOT NULL DEFAULT 0,
  old_total INTEGER NOT NULL DEFAULT 0,
  new_total INTEGER NOT NULL DEFAULT 0,
  delta_total INTEGER NOT NULL DEFAULT 0,            -- new_total - old_total (<0 giảm giá, >0 tăng giá)
  credit_created INTEGER NOT NULL DEFAULT 0,         -- dư có phát sinh cho khách
  extra_receivable INTEGER NOT NULL DEFAULT 0,       -- phải thu phát sinh thêm (đơn tăng giá đã thu tiền)
  reason TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_opa_customer ON order_price_adjustments(customer_id, created_at DESC);

CREATE TABLE order_price_adjustment_items (
  id INTEGER PRIMARY KEY,
  adjustment_id INTEGER NOT NULL REFERENCES order_price_adjustments(id),
  order_id INTEGER NOT NULL REFERENCES orders(id),
  order_line_id INTEGER NOT NULL REFERENCES order_lines(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty_milli INTEGER NOT NULL,
  old_unit_price INTEGER NOT NULL,
  new_unit_price INTEGER NOT NULL,
  old_price_list_id INTEGER REFERENCES price_lists(id),
  new_price_list_id INTEGER REFERENCES price_lists(id),
  price_list_name TEXT,
  old_line_total INTEGER NOT NULL,
  new_line_total INTEGER NOT NULL,
  old_vat_amount INTEGER NOT NULL DEFAULT 0,
  new_vat_amount INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_opai_adj ON order_price_adjustment_items(adjustment_id);
CREATE INDEX idx_opai_order ON order_price_adjustment_items(order_id);
