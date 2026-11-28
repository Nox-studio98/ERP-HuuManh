-- Màn "Thiết kế giỏ quà": mẫu giỏ + biến thể size, thành phần phân loại, chi phí khác (không trừ kho), cấu hình định giá theo biến thể.
-- Giỏ quà vẫn là một sản phẩm thường (nhóm "Giỏ quà"); bảng mới chỉ bổ sung siêu dữ liệu thiết kế. Giá bán ghi qua luồng bảng giá có sẵn (prices).
-- Id danh mục >= 900 để không trùng seed.

-- Cờ nhóm bao bì: thành phần thuộc nhóm có cờ này (hoặc tên chứa "bao bì"/"trang trí") được xếp vào phần "Bao bì & trang trí".
ALTER TABLE product_groups ADD COLUMN is_packaging INTEGER NOT NULL DEFAULT 0;
INSERT OR IGNORE INTO product_groups(id, name, target_margin_bp, is_packaging) VALUES (900, 'Bao bì & trang trí', 3000, 1);
-- Nhóm "Giỏ quà" đã có trong seed (id 3); nếu thiếu, API tạo giỏ mới sẽ tự tạo — không INSERT ở đây để khỏi trùng tên với seed chạy sau migration.
UPDATE product_groups SET is_packaging = 1 WHERE name LIKE '%bao bì%' OR name LIKE '%trang trí%';

-- Mẫu giỏ (vd "Giỏ Tết Phú Quý"): gom các biến thể size.
CREATE TABLE gift_templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Một dòng cho mỗi sản phẩm giỏ quà: thuộc mẫu nào, size gì, cấu hình định giá (KHÔNG phải giá bán — giá bán nằm ở bảng prices).
-- version = 0 khi dòng được tạo lười (giỏ cũ chưa từng thiết kế); khoá lạc quan cho mọi lần lưu thiết kế / định giá.
CREATE TABLE gift_designs (
  product_id INTEGER PRIMARY KEY REFERENCES products(id),
  template_id INTEGER REFERENCES gift_templates(id),
  size_label TEXT NOT NULL DEFAULT 'M',
  sort INTEGER NOT NULL DEFAULT 0,
  pricing_mode TEXT NOT NULL DEFAULT 'margin' CHECK (pricing_mode IN ('margin','markup','manual')),
  margin_bp INTEGER CHECK (margin_bp IS NULL OR (margin_bp >= 0 AND margin_bp < 10000)),
  markup_milli INTEGER CHECK (markup_milli IS NULL OR markup_milli >= 1000),  -- hệ số ×1000 (1,61 → 1610)
  round_to INTEGER CHECK (round_to IS NULL OR round_to IN (1000, 10000, 50000)),
  manual_price INTEGER CHECK (manual_price IS NULL OR manual_price >= 0),
  min_margin_bp INTEGER CHECK (min_margin_bp IS NULL OR (min_margin_bp >= 0 AND min_margin_bp < 10000)), -- ngưỡng cảnh báo riêng; NULL = theo gift.min_margin_alert_bp
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by INTEGER REFERENCES users(id)
);
CREATE INDEX idx_gift_designs_template ON gift_designs(template_id, sort);

-- Chi phí khác của một giỏ (công đóng giỏ...): nhập tay, không trừ kho. Khi đóng giỏ, extra_cost mặc định = tổng × số giỏ.
CREATE TABLE gift_extra_costs (
  id INTEGER PRIMARY KEY,
  bundle_product_id INTEGER NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),   -- VND / giỏ
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_gift_extra_costs_bundle ON gift_extra_costs(bundle_product_id);

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('gift.target_margin_bp', '3500', 'Giỏ quà: biên lãi mục tiêu mặc định (bp)'),
  ('gift.round_to', '50000', 'Giỏ quà: làm tròn LÊN giá bán theo bậc này (1000 / 10000 / 50000)'),
  ('gift.min_margin_alert_bp', '3000', 'Giỏ quà: cảnh báo khi biên thực thấp hơn ngưỡng này (bp); giá bán không tự đổi');
