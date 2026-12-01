-- Nhóm hàng hoá: nhóm 2 cấp (N4), loại hàng Hàng hoá/Dịch vụ (N5), vị trí mặc định theo hàng (N18).
-- Dữ liệu cũ giữ nguyên: nhóm cũ là nhóm gốc (parent_id NULL), hàng cũ là 'goods'.

ALTER TABLE product_groups ADD COLUMN parent_id INTEGER REFERENCES product_groups(id);
ALTER TABLE product_groups ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_product_groups_parent ON product_groups(parent_id);

-- kind='service': không có lô/thẻ kho, không in tem, không tính tồn (phí giao hàng, túi, công cắt gọt...)
ALTER TABLE products ADD COLUMN kind TEXT NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods','service'));
ALTER TABLE products ADD COLUMN default_location_id INTEGER REFERENCES locations(id);
CREATE INDEX idx_products_group ON products(group_id);

-- thời gian tạo hàng (bộ lọc "Thời gian tạo"): hàng cũ lấy theo updated_at; hàng mới do trigger điền (mọi đường INSERT đều không phải sửa)
ALTER TABLE products ADD COLUMN created_at TEXT;
UPDATE products SET created_at = updated_at WHERE created_at IS NULL;
CREATE TRIGGER products_set_created_at AFTER INSERT ON products WHEN NEW.created_at IS NULL
  BEGIN UPDATE products SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

INSERT OR IGNORE INTO settings(key, value, note) VALUES
 ('products.cover_window_days', '14', 'Cửa sổ tính "còn bán được" (7/14/30 ngày) [chủ đã chốt đề xuất 14]');
