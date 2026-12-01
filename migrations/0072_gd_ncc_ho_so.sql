-- Nhóm Giao dịch — đợt 3: hồ sơ nhà cung cấp (DX-14): nhóm, liên hệ, Zalo, email, ngân hàng (VietQR trả NCC), ghi chú, loại NCC (hàng / dịch vụ — GD6),
-- chiết khấu trả sớm; giá thoả thuận theo mặt hàng (so sánh giá giữa NCC).
CREATE TABLE supplier_groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
INSERT INTO supplier_groups(id, name, sort_order) VALUES
  (940, 'Nông trại', 1), (941, 'Đầu mối', 2), (942, 'Nhập khẩu', 3), (943, 'Dịch vụ', 4);

ALTER TABLE suppliers ADD COLUMN group_id INTEGER REFERENCES supplier_groups(id);
ALTER TABLE suppliers ADD COLUMN kind TEXT NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods','service'));
ALTER TABLE suppliers ADD COLUMN contact_name TEXT;
ALTER TABLE suppliers ADD COLUMN zalo TEXT;
ALTER TABLE suppliers ADD COLUMN email TEXT;
ALTER TABLE suppliers ADD COLUMN bank_code TEXT;          -- mã ngân hàng (VN_BANKS) cho VietQR
ALTER TABLE suppliers ADD COLUMN bank_account TEXT;
ALTER TABLE suppliers ADD COLUMN bank_holder TEXT;
ALTER TABLE suppliers ADD COLUMN note TEXT;
ALTER TABLE suppliers ADD COLUMN early_pay_days INTEGER CHECK (early_pay_days IS NULL OR early_pay_days >= 0);            -- trả sớm trong N ngày…
ALTER TABLE suppliers ADD COLUMN early_pay_discount_bp INTEGER CHECK (early_pay_discount_bp IS NULL OR early_pay_discount_bp BETWEEN 0 AND 10000); -- …được chiết khấu x%
ALTER TABLE suppliers ADD COLUMN created_at TEXT;
CREATE INDEX idx_suppliers_phone ON suppliers(phone);
CREATE INDEX idx_suppliers_tax ON suppliers(tax_code);

-- Giá thoả thuận / báo giá của NCC theo mặt hàng (giá nhập gần nhất, thấp nhất tính từ lô; báo giá hằng ngày từ cổng NCC ở migration 0074)
ALTER TABLE product_suppliers ADD COLUMN agreed_price INTEGER CHECK (agreed_price IS NULL OR agreed_price >= 0);   -- VND / đơn vị chính

-- NCC loại "Dịch vụ" mặc định cho phiếu mua dịch vụ không có đối tượng cụ thể (GD6)
INSERT OR IGNORE INTO suppliers(id, code, name, payment_terms_days, active, kind, group_id) VALUES (940, 'NCC-DV-KHAC', 'Dịch vụ khác (không có NCC)', 0, 1, 'service', 943);
