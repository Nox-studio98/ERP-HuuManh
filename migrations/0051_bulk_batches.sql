-- Nhập đơn hàng loạt: lô nhiều đơn của khách nhiều chi nhánh (docs/ZALO-ORDER.md mục 9)
-- Ghép cột trong bảng của khách -> địa chỉ giao (nhớ cho lần sau). address_id NULL = bỏ cột.
CREATE TABLE customer_column_map (
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  column_norm TEXT NOT NULL,
  address_id INTEGER REFERENCES customer_addresses(id),
  column_label TEXT,                         -- tên cột như khách viết (để hiển thị)
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (customer_id, column_norm)
);

-- Lô đơn: mỗi chi nhánh có hàng thành một đơn sỉ, cùng import_batch_id
CREATE TABLE import_batches (
  id TEXT PRIMARY KEY,                       -- mã lô: LO-YYYYMMDD-NNNN
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  delivery_date TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('sheet','image','chat')),
  client_uuid TEXT NOT NULL UNIQUE,
  order_count INTEGER NOT NULL,
  total INTEGER NOT NULL,                    -- VND, tổng các đơn trong lô
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','pending_approval','cancelled')),
  approval_id INTEGER REFERENCES approvals(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_import_batches_cust_date ON import_batches(customer_id, delivery_date);

ALTER TABLE orders ADD COLUMN import_batch_id TEXT REFERENCES import_batches(id);
CREATE INDEX idx_orders_import_batch ON orders(import_batch_id) WHERE import_batch_id IS NOT NULL;
