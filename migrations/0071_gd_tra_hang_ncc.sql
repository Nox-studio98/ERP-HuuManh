-- Nhóm Giao dịch — đợt 2: trả hàng NCC (DX-8 xử lý tiền khi đã thanh toán + lý do theo danh mục, DX-9 trả nhanh không theo phiếu nhập,
-- DX-10 VAT hoàn lại). purchase_returns.receipt_doc_id phải cho phép NULL → dựng lại bảng (như migration 0035), giữ chỉ mục + trigger bất biến.
PRAGMA defer_foreign_keys = true;
CREATE TABLE purchase_returns_new (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  receipt_doc_id INTEGER REFERENCES stock_docs(id),            -- NULL = trả nhanh (không theo phiếu nhập)
  bill_id INTEGER REFERENCES supplier_bills(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','posted','rejected','cancelled')),
  total INTEGER NOT NULL DEFAULT 0,
  credited_amount INTEGER NOT NULL DEFAULT 0,
  refund_due INTEGER NOT NULL DEFAULT 0,
  bill_cancelled INTEGER NOT NULL DEFAULT 0,
  adjustment_id INTEGER REFERENCES debt_adjustments(id),
  approval_id INTEGER,
  reason TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  approved_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  posted_at TEXT,
  settle_mode TEXT NOT NULL DEFAULT 'credit' CHECK (settle_mode IN ('credit','refund','exchange')),  -- trừ nợ lần sau / NCC hoàn tiền / NCC bù hàng
  reason_code TEXT,                                            -- dap | heo | het_han | sai_quy_cach | sai_gia | thieu_can | khac
  refund_fund_id INTEGER REFERENCES funds(id),
  refund_method TEXT CHECK (refund_method IN ('cash','transfer')),
  refund_voucher_id INTEGER REFERENCES cash_vouchers(id),      -- phiếu thu NCC hoàn tiền
  exchange_done_at TEXT,                                       -- NCC đã bù hàng (chế độ exchange)
  vat_refund INTEGER NOT NULL DEFAULT 0,                       -- VAT đầu vào hoàn lại theo tỉ lệ hàng trả (DX-10)
  quick INTEGER NOT NULL DEFAULT 0
);
INSERT INTO purchase_returns_new (id, code, supplier_id, receipt_doc_id, bill_id, status, total, credited_amount, refund_due, bill_cancelled, adjustment_id, approval_id, reason, created_by, approved_by, created_at, posted_at)
  SELECT id, code, supplier_id, receipt_doc_id, bill_id, status, total, credited_amount, refund_due, bill_cancelled, adjustment_id, approval_id, reason, created_by, approved_by, created_at, posted_at FROM purchase_returns;
DROP TABLE purchase_returns;
ALTER TABLE purchase_returns_new RENAME TO purchase_returns;
CREATE INDEX idx_pret_supplier ON purchase_returns(supplier_id, status);
CREATE INDEX idx_pret_doc ON purchase_returns(receipt_doc_id);
CREATE TRIGGER pret_no_delete BEFORE DELETE ON purchase_returns BEGIN SELECT RAISE(ABORT, 'purchase_returns is immutable'); END;
PRAGMA defer_foreign_keys = false;

ALTER TABLE purchase_return_lines ADD COLUMN vat_amount INTEGER NOT NULL DEFAULT 0;
