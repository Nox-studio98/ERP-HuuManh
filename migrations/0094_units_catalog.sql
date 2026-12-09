-- Danh mục đơn vị tính (mã cố định, tên hiển thị, có phải đơn vị cân). products.base_unit / product_units.unit vẫn lưu mã chuỗi.
CREATE TABLE IF NOT EXISTS units (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_weight INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO units(code, name, is_weight, active, sort) VALUES
  ('kg','kg',1,1,10),('trai','trái',0,1,20),('khay','khay',0,1,30),('hop','hộp',0,1,40),
  ('thung','thùng',0,1,50),('tui','túi',0,1,60),('bo','bó',0,1,70);

-- Các đơn vị từng có trong bảng tên cũ của web / dịch vụ: ngừng dùng nếu dữ liệu không dùng tới.
INSERT OR IGNORE INTO units(code, name, is_weight, active, sort) VALUES
  ('g','g',1,0,110),('mo','mớ',0,0,120),('bia','bìa',0,0,130),('goi','gói',0,0,140),('vi','vỉ',0,0,150),
  ('chai','chai',0,0,160),('lon','lon',0,0,170),('cai','cái',0,0,180),('qua','quả',0,0,190),('lan','lần',0,1,200);

-- Mọi đơn vị đang dùng mà chưa có trong danh mục: thêm với tên = mã.
INSERT OR IGNORE INTO units(code, name, is_weight, active, sort)
  SELECT u, u, 0, 1, 900 FROM (SELECT base_unit AS u FROM products UNION SELECT unit FROM product_units) WHERE u IS NOT NULL AND u <> '';

UPDATE units SET active = 1 WHERE active = 0 AND (
  code IN (SELECT base_unit FROM products) OR code IN (SELECT unit FROM product_units));
