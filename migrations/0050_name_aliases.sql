-- Quy chuẩn tên gọi (nhập đơn hàng loạt): từ điển tên gọi chung, tên riêng theo khách, tên chưa nhận ra.
-- Không lưu nội dung tin nhắn gốc: chỉ tên gọi đã chuẩn hoá (bỏ dấu, chữ thường, gộp khoảng trắng).

-- Tên gọi khác của sản phẩm, dùng chung mọi khách.
CREATE TABLE product_aliases (
  product_id INTEGER NOT NULL REFERENCES products(id),
  alias_norm TEXT NOT NULL,             -- đã chuẩn hoá để tra
  alias TEXT NOT NULL,                  -- như người dùng nhập
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(alias_norm, product_id)
);
CREATE INDEX idx_product_aliases_product ON product_aliases(product_id);

-- Cách một khách cụ thể gọi tên hàng (học từ lần nhân viên chọn).
CREATE TABLE customer_product_aliases (
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  alias_norm TEXT NOT NULL,
  alias TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  unit TEXT,                            -- đơn vị khách hay dùng với tên này (vd 'bia')
  uses INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  PRIMARY KEY(customer_id, alias_norm)
);
CREATE INDEX idx_customer_product_aliases_product ON customer_product_aliases(product_id);

-- Tên khách nhắn mà hệ thống chưa chắc (gom để quản lý xử lý một lần).
CREATE TABLE unmatched_names (
  name_norm TEXT PRIMARY KEY,
  name TEXT NOT NULL,                   -- cách viết gặp gần nhất
  seen_count INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolved_product_id INTEGER REFERENCES products(id),
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT
);
CREATE TABLE unmatched_name_customers (
  name_norm TEXT NOT NULL REFERENCES unmatched_names(name_norm),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  PRIMARY KEY(name_norm, customer_id)
);

-- Quy tắc tự hiểu (bật/tắt được). 1 = bật.
INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('bulk.rule_accent', '1', 'Nhập hàng loạt: không phân biệt dấu, chữ hoa/thường khi nhận tên hàng'),
  ('bulk.rule_reorder', '1', 'Nhập hàng loạt: đảo thứ tự từ ("cải bắp" = "bắp cải")'),
  ('bulk.rule_generic', '1', 'Nhập hàng loạt: bỏ từ chung ở đầu (rau, quả, trái, củ)'),
  ('bulk.rule_typo', '1', 'Nhập hàng loạt: cho sai chính tả nhẹ (chỉ gợi ý, luôn hỏi lại)');
