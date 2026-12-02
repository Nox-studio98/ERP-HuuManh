-- Đơn lặp: ngày bỏ qua (lễ, nghỉ, khách báo không lấy). Cron sinh đơn lặp không sinh đơn cho ngày có trong bảng này.
CREATE TABLE recurring_order_skips (
  recurring_id INTEGER NOT NULL REFERENCES recurring_orders(id),
  skip_date TEXT NOT NULL,                      -- YYYY-MM-DD (ngày giao, giờ VN)
  reason TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (recurring_id, skip_date)
);
