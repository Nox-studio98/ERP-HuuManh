-- Ảnh giao hàng đính kèm cho đơn hàng (lưu tệp nhị phân trong R2 bucket FILES, khoá order-delivery/{order_id}/{uuid}.{ext}).
CREATE TABLE IF NOT EXISTS order_delivery_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  caption TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_delivery_photos_order ON order_delivery_photos(order_id, id);
