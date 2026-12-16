-- 0101: Tối ưu tìm kiếm hàng hoá (POS & danh mục):
--  1. Chỉ mục chọn lọc đúng cột hay lọc/sắp xếp (active, merged_into, name_fold), mã vạch đơn vị phụ và lô đang bán.
--  2. Full-Text Search SQLite FTS5 (`products_fts`) đồng bộ tự động qua trigger trên mọi đường ghi (INSERT/UPDATE/DELETE/gộp mã),
--     tránh quét toàn bảng bằng LIKE '%keyword%' khi tìm tên / SKU / mã vạch.
--     (backup.ts đã lọc sẵn CREATE VIRTUAL TABLE và bảng bóng products_fts_*.)

CREATE INDEX IF NOT EXISTS idx_products_active_fold ON products(active, merged_into, name_fold);
CREATE INDEX IF NOT EXISTS idx_product_units_barcode ON product_units(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lots_active_product ON lots(product_id, status, expires_at) WHERE status = 'active';

CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(
  name_fold,
  sku_fold,
  barcode,
  tokenize = 'unicode61'
);

DELETE FROM products_fts;
INSERT INTO products_fts(rowid, name_fold, sku_fold, barcode)
SELECT id,
       COALESCE(name_fold, lower(name)),
       lower(replace(replace(sku, 'đ', 'd'), 'Đ', 'd')),
       COALESCE(barcode, '')
  FROM products
 WHERE merged_into IS NULL;

-- Đồng bộ FTS5: mỗi trigger đúng 1 câu lệnh bên trong BEGIN...END (an toàn với mọi trình tách SQL).
-- Dùng trực tiếp bảng tra name_fold_map (migration 0090) vì PRAGMA recursive_triggers=OFF nên trigger name_fold chạy độc lập.
CREATE TRIGGER IF NOT EXISTS products_fts_ai AFTER INSERT ON products WHEN NEW.merged_into IS NULL
BEGIN INSERT INTO products_fts(rowid, name_fold, sku_fold, barcode) VALUES (NEW.id, trim(replace(replace(replace((WITH RECURSIVE r(i, s) AS (SELECT 1, '' UNION ALL SELECT i + 1, s || COALESCE((SELECT m.base FROM name_fold_map m WHERE m.ch = substr(NEW.name, i, 1)), lower(substr(NEW.name, i, 1))) FROM r WHERE i <= length(NEW.name)) SELECT s FROM r ORDER BY i DESC LIMIT 1), '  ', ' '), '  ', ' '), '  ', ' ')), lower(replace(replace(NEW.sku, 'đ', 'd'), 'Đ', 'd')), COALESCE(NEW.barcode, '')); END;

CREATE TRIGGER IF NOT EXISTS products_fts_bu BEFORE UPDATE OF name, sku, barcode, merged_into ON products
BEGIN DELETE FROM products_fts WHERE rowid = OLD.id; END;

CREATE TRIGGER IF NOT EXISTS products_fts_au AFTER UPDATE OF name, sku, barcode, merged_into ON products WHEN NEW.merged_into IS NULL
BEGIN INSERT INTO products_fts(rowid, name_fold, sku_fold, barcode) VALUES (NEW.id, CASE WHEN NEW.name = OLD.name AND NEW.name_fold IS NOT NULL THEN NEW.name_fold ELSE trim(replace(replace(replace((WITH RECURSIVE r(i, s) AS (SELECT 1, '' UNION ALL SELECT i + 1, s || COALESCE((SELECT m.base FROM name_fold_map m WHERE m.ch = substr(NEW.name, i, 1)), lower(substr(NEW.name, i, 1))) FROM r WHERE i <= length(NEW.name)) SELECT s FROM r ORDER BY i DESC LIMIT 1), '  ', ' '), '  ', ' '), '  ', ' ')) END, lower(replace(replace(NEW.sku, 'đ', 'd'), 'Đ', 'd')), COALESCE(NEW.barcode, '')); END;

CREATE TRIGGER IF NOT EXISTS products_fts_ad AFTER DELETE ON products
BEGIN DELETE FROM products_fts WHERE rowid = OLD.id; END;
