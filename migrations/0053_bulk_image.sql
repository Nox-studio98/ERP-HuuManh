-- Nhập đơn hàng loạt: nguồn "Ảnh bảng" (docs/ZALO-ORDER.md mục 9.8)
-- Mẫu bảng ảnh của khách: vị trí các vạch cột (tỉ lệ theo chiều rộng ảnh, 0..1) để lần sau cùng khách dùng lại, chỉ chỉnh khi lệch.
CREATE TABLE customer_image_template (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
  left_cols INTEGER NOT NULL DEFAULT 3 CHECK (left_cols BETWEEN 1 AND 6),     -- số cột bên trái chi nhánh (Tên hàng, ĐVT, TỔNG)
  header_rows INTEGER NOT NULL DEFAULT 1 CHECK (header_rows BETWEEN 0 AND 6),  -- số dòng tiêu đề trên cùng
  col_lines_json TEXT NOT NULL,                                                -- JSON [0.0, 0.34, ...] vị trí vạch dọc / chiều rộng ảnh
  ref_width INTEGER,                                                           -- chiều rộng ảnh khi lưu (để tham khảo)
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Mỗi lần đọc ảnh một dòng (chỉ số liệu, KHÔNG lưu ảnh): đếm giới hạn số ảnh/ngày. status 'failed' không tính vào hạn mức.
CREATE TABLE bulk_image_reads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,                       -- ngày VN YYYY-MM-DD
  user_id INTEGER REFERENCES users(id),
  customer_id INTEGER REFERENCES customers(id),
  tiles INTEGER NOT NULL DEFAULT 0,
  cells INTEGER,
  duration_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started','done','failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_bulk_image_reads_day ON bulk_image_reads(day, status);

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('bulk.image_daily_limit', '30', 'Nhập hàng loạt: số ảnh bảng tối đa được đọc bằng AI mỗi ngày (giờ VN) cho cả cửa hàng');
