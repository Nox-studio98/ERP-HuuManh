-- Nhóm khách hàng (nhóm khach-hang, N3/N4): phạm vi áp dụng, điều kiện tự động, giảm giá mặc định, người phụ trách.
-- Mỗi khách vẫn thuộc ĐÚNG MỘT nhóm (customers.customer_group_id). Nhóm quyết định bảng giá.
ALTER TABLE customer_groups ADD COLUMN applies_to TEXT NOT NULL DEFAULT 'all' CHECK (applies_to IN ('all','retail','b2b'));
ALTER TABLE customer_groups ADD COLUMN discount_bp INTEGER NOT NULL DEFAULT 0 CHECK (discount_bp BETWEEN 0 AND 10000); -- giảm % mặc định (bp), chỉ nhóm lẻ (N4)
ALTER TABLE customer_groups ADD COLUMN auto_rule_json TEXT;                                                          -- {"all":[{"field","op","value"}],"windowDays":n}
ALTER TABLE customer_groups ADD COLUMN update_mode TEXT NOT NULL DEFAULT 'manual' CHECK (update_mode IN ('manual','add_only','add_remove'));
ALTER TABLE customer_groups ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;                                          -- nhiều nhóm tự động cùng khớp → ưu tiên lớn thắng
ALTER TABLE customer_groups ADD COLUMN owner_user_id INTEGER REFERENCES users(id);
ALTER TABLE customer_groups ADD COLUMN note TEXT;
ALTER TABLE customer_groups ADD COLUMN created_at TEXT;
ALTER TABLE customer_groups ADD COLUMN last_auto_run_at TEXT;

-- Ghim tay vào nhóm: không bị cron chuyển đi dù không còn đủ điều kiện.
ALTER TABLE customers ADD COLUMN group_locked INTEGER NOT NULL DEFAULT 0;

-- Loại khỏi điều kiện: cron không tự thêm lại khách này vào nhóm dù đủ điều kiện (như KiotViet).
CREATE TABLE customer_group_exclusions (
  group_id INTEGER NOT NULL REFERENCES customer_groups(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (group_id, customer_id)
);
CREATE INDEX idx_cge_customer ON customer_group_exclusions(customer_id);
