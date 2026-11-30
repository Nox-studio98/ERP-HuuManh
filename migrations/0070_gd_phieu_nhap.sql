-- Nhóm Giao dịch (Mua hàng) — đợt 1: phiếu nhập hàng nâng cấp (DX-1 trả NCC ngay, DX-2 giảm giá, DX-3 chi phí nhập, DX-4 chặn trùng số HĐ, DX-6 ngày HĐ,
-- DX-10 VAT theo dòng, DX-17 sao chép/sửa thông tin). Id seed cố định 940–949 (≥ 900). Không sửa migration cũ.

-- ===== Phiếu nhập: giảm giá cả phiếu, ngày hoá đơn NCC, trả NCC ngay, mở khoá trùng số HĐ =====
ALTER TABLE stock_docs ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);   -- giảm giá cả phiếu (VND), phân bổ theo tỉ lệ vào giá vốn lô
ALTER TABLE stock_docs ADD COLUMN invoice_date TEXT;                                                          -- ngày trên hoá đơn NCC (YYYY-MM-DD, giờ VN); hạn trả tính từ ngày này
ALTER TABLE stock_docs ADD COLUMN pay_now_amount INTEGER NOT NULL DEFAULT 0 CHECK (pay_now_amount >= 0);     -- tiền trả NCC ngay khi ghi sổ
ALTER TABLE stock_docs ADD COLUMN pay_now_method TEXT CHECK (pay_now_method IN ('cash','transfer'));
ALTER TABLE stock_docs ADD COLUMN pay_now_fund_id INTEGER REFERENCES funds(id);
ALTER TABLE stock_docs ADD COLUMN pay_recon_status TEXT NOT NULL DEFAULT 'none' CHECK (pay_recon_status IN ('none','pending','confirmed')); -- thủ kho trả tiền mặt → chờ kế toán đối soát (GD2)
ALTER TABLE stock_docs ADD COLUMN pay_recon_by INTEGER REFERENCES users(id);
ALTER TABLE stock_docs ADD COLUMN pay_recon_at TEXT;
ALTER TABLE stock_docs ADD COLUMN dup_ref_reason TEXT;                                                        -- lý do cho phép trùng số HĐ NCC (GD4), có nhật ký
ALTER TABLE stock_docs ADD COLUMN cost_amount INTEGER NOT NULL DEFAULT 0;                                     -- tổng chi phí nhập đã phân bổ (ghi khi ghi sổ)
ALTER TABLE stock_docs ADD COLUMN source_doc_id INTEGER REFERENCES stock_docs(id);                            -- sao chép từ phiếu nào
CREATE INDEX idx_stock_docs_supplier ON stock_docs(supplier_id, type, status);

-- ===== Dòng phiếu nhập: giảm giá dòng, VAT theo dòng, giá vốn lô sau phân bổ =====
ALTER TABLE stock_doc_lines ADD COLUMN discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0);            -- giảm giá dòng (VND)
ALTER TABLE stock_doc_lines ADD COLUMN vat_rate_bp INTEGER;                                                   -- thuế suất VAT đầu vào (bp); NULL = không khai báo
ALTER TABLE stock_doc_lines ADD COLUMN vat_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stock_doc_lines ADD COLUMN landed_unit_cost INTEGER;                                              -- giá vốn / đơn vị chính của lô sau giảm giá + chi phí (ghi khi ghi sổ)

-- ===== Hoá đơn mua: ngày HĐ, giảm giá, chi phí NCC thu, loại (hàng / dịch vụ) =====
ALTER TABLE supplier_bills ADD COLUMN invoice_date TEXT;
ALTER TABLE supplier_bills ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE supplier_bills ADD COLUMN cost_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE supplier_bills ADD COLUMN kind TEXT NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods','service'));
CREATE INDEX idx_bills_supplier_ref ON supplier_bills(supplier_id, supplier_ref);

-- ===== Loại chi phí nhập hàng (DX-3) =====
CREATE TABLE purchase_cost_types (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  payer TEXT NOT NULL DEFAULT 'third_party' CHECK (payer IN ('supplier','third_party')),   -- supplier: NCC thu hộ, cộng vào nợ; third_party: ta trả bên thứ ba (phiếu chi)
  method TEXT NOT NULL DEFAULT 'weight' CHECK (method IN ('value','weight','equal')),      -- cách phân bổ mặc định
  default_amount INTEGER NOT NULL DEFAULT 0 CHECK (default_amount >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO purchase_cost_types(id, code, name, payer, method, sort_order) VALUES
  (940, 'CUOC_XE',  'Cước vận chuyển',     'third_party', 'weight', 1),
  (941, 'BOC_XEP',  'Bốc xếp',             'third_party', 'weight', 2),
  (942, 'PHI_CHO',  'Phí chợ / bãi đỗ',    'third_party', 'weight', 3),
  (943, 'BAO_BI',   'Bao bì, thùng xốp',   'supplier',    'value',  4);

-- Chi phí áp vào một phiếu nhập (nháp → sửa được; ghi sổ rồi bất biến). fund_id/method: cách ta trả bên thứ ba (phiếu chi tạo lúc ghi sổ).
CREATE TABLE stock_doc_costs (
  id INTEGER PRIMARY KEY,
  doc_id INTEGER NOT NULL REFERENCES stock_docs(id),
  type_id INTEGER NOT NULL REFERENCES purchase_cost_types(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  payer TEXT NOT NULL CHECK (payer IN ('supplier','third_party')),
  method TEXT NOT NULL CHECK (method IN ('value','weight','equal')),
  fund_id INTEGER REFERENCES funds(id),
  voucher_id INTEGER REFERENCES cash_vouchers(id),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_stock_doc_costs_doc ON stock_doc_costs(doc_id);

-- Khoản mục chi: chi phí nhập bên thứ ba (chi phí đã nằm trong giá vốn lô → không vào lãi lỗ lần nữa, pnl_line = transfer) và NCC hoàn tiền khi trả hàng.
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (940, 'CHI_PHI_NHAP_HANG', 'Chi phí nhập hàng (đã tính vào giá vốn)', 'out', 'transfer');
INSERT OR IGNORE INTO cash_categories(id, code, name, direction, pnl_line) VALUES (941, 'NCC_HOAN_TIEN', 'NCC hoàn tiền trả hàng', 'in', 'transfer');

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('purchase.vat_mode', 'cost', '[Cần xác nhận] Thuế GTGT đầu vào: off = không theo dõi, cost = tính vào giá vốn (mặc định), deduct = khấu trừ (giá nhập chưa thuế, VAT tách riêng)'),
  ('purchase.price_alert_pct', '15', 'Cảnh báo khi giá nhập lệch hơn mức % này so với lần nhập trước'),
  ('purchase.provisional_alert_days', '7', 'Cảnh báo hoá đơn mua tạm tính (chưa có số HĐ NCC) quá số ngày này'),
  ('purchase.warehouse_cash_limit_vnd', '2000000', 'Thủ kho được ghi "đã trả tiền mặt cho NCC" khi nhập hàng, tối đa mức này mỗi ngày; kế toán đối soát [Cần xác nhận]'),
  ('purchase.min_margin_bp', '800', 'Cảnh báo khi giá bán hiện hành thấp hơn giá vốn mới cộng biên lãi tối thiểu (bp)');
