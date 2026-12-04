-- PR5 (phản hồi khách): nguồn đơn — đơn website/Zalo/Facebook/điện thoại… gộp chung danh sách đơn, gán theo nguồn.
-- `orders.channel` vẫn là kênh xử lý nghiệp vụ (pos/online/b2b/fresco/social); `orders.source_code` là nguồn khách đặt,
-- danh mục mở rộng được ở Cài đặt → Nguồn đơn.
CREATE TABLE IF NOT EXISTS order_sources (
  code TEXT PRIMARY KEY CHECK (length(code) BETWEEN 2 AND 30),
  name TEXT NOT NULL,
  channel TEXT CHECK (channel IS NULL OR channel IN ('pos','online','b2b','fresco','social')), -- kênh mặc định gắn với nguồn (chỉ để gợi ý)
  is_builtin INTEGER NOT NULL DEFAULT 0,  -- nguồn hệ thống: không đổi mã, không ẩn các nguồn hệ thống tự gán
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT OR IGNORE INTO order_sources(code, name, channel, is_builtin, sort) VALUES
  ('quay', 'Tại quầy', 'pos', 1, 10),
  ('website', 'Website', 'online', 1, 20),
  ('zalo', 'Zalo', 'social', 0, 30),
  ('facebook', 'Facebook', 'social', 0, 40),
  ('dien_thoai', 'Điện thoại', 'social', 0, 50),
  ('mang_xa_hoi', 'Mạng xã hội (khác)', 'social', 1, 60),
  ('si', 'Đơn sỉ', 'b2b', 1, 70),
  ('fresco', 'Fresco', 'fresco', 1, 80);

ALTER TABLE orders ADD COLUMN source_code TEXT;

-- Gán nguồn cho đơn cũ theo kênh. Kênh 'social' trước đây là đơn nhân viên tạo hộ (Zalo/Facebook/điện thoại… không phân biệt)
-- → 'mang_xa_hoi'; riêng đơn giao hàng tạo từ quầy (source='pos') → 'quay'.
UPDATE orders SET source_code = CASE
    WHEN channel = 'pos' THEN 'quay'
    WHEN channel = 'online' THEN 'website'
    WHEN channel = 'b2b' THEN 'si'
    WHEN channel = 'fresco' THEN 'fresco'
    WHEN channel = 'social' AND source = 'pos' THEN 'quay'
    ELSE 'mang_xa_hoi' END
  WHERE source_code IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_source_code ON orders(source_code, created_at);

-- Lưới an toàn: mọi nơi tạo đơn chưa ghi nguồn (phiếu trả, đơn đặt trước, tách đơn…) tự nhận nguồn theo kênh.
-- Nơi tạo đơn chính ghi rõ source_code; trigger chỉ chạy khi còn NULL.
CREATE TRIGGER IF NOT EXISTS orders_default_source AFTER INSERT ON orders
WHEN NEW.source_code IS NULL
BEGIN
  UPDATE orders SET source_code = CASE
      WHEN NEW.kind = 'return' AND NEW.original_order_id IS NOT NULL
        THEN COALESCE((SELECT o2.source_code FROM orders o2 WHERE o2.id = NEW.original_order_id), CASE NEW.channel WHEN 'pos' THEN 'quay' WHEN 'online' THEN 'website' WHEN 'b2b' THEN 'si' WHEN 'fresco' THEN 'fresco' ELSE 'mang_xa_hoi' END)
      WHEN NEW.channel = 'pos' THEN 'quay'
      WHEN NEW.channel = 'online' THEN 'website'
      WHEN NEW.channel = 'b2b' THEN 'si'
      WHEN NEW.channel = 'fresco' THEN 'fresco'
      WHEN NEW.channel = 'social' AND NEW.source = 'pos' THEN 'quay'
      ELSE 'mang_xa_hoi' END
  WHERE id = NEW.id;
END;
