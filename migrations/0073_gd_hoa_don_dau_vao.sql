-- Nhóm Giao dịch — đợt 4: Hoá đơn đầu vào (DX-11, GD5: nhập tay / XML / ảnh, chưa nối cơ quan thuế) và Mua dịch vụ (DX-12, GD6: dùng chung sổ phải trả NCC).

CREATE TABLE purchase_invoices (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                                  -- HDV-YYYYMMDD-0001
  supplier_id INTEGER REFERENCES suppliers(id),               -- NULL = chưa khớp NCC
  seller_name TEXT,                                           -- tên người bán trên hoá đơn
  seller_tax_code TEXT,
  series TEXT,                                                -- ký hiệu
  invoice_no TEXT NOT NULL,                                   -- số hoá đơn
  invoice_date TEXT NOT NULL,                                 -- YYYY-MM-DD
  subtotal INTEGER NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  vat_amount INTEGER NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','xml','image')),
  file_key TEXT,                                              -- R2: ảnh/XML gốc
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','receipt_created','service_created','ignored','duplicate')),
  stock_doc_id INTEGER REFERENCES stock_docs(id),
  service_purchase_id INTEGER,
  note TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- Một hoá đơn (NCC + ký hiệu + số) chỉ nhập một lần; một hoá đơn chỉ gắn một phiếu.
CREATE UNIQUE INDEX uq_pinv_number ON purchase_invoices(supplier_id, COALESCE(series, ''), invoice_no) WHERE supplier_id IS NOT NULL AND status NOT IN ('duplicate','ignored');
CREATE UNIQUE INDEX uq_pinv_doc ON purchase_invoices(stock_doc_id) WHERE stock_doc_id IS NOT NULL;
CREATE UNIQUE INDEX uq_pinv_service ON purchase_invoices(service_purchase_id) WHERE service_purchase_id IS NOT NULL;
CREATE INDEX idx_pinv_status ON purchase_invoices(status, invoice_date);

CREATE TABLE purchase_invoice_lines (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES purchase_invoices(id),
  name_raw TEXT NOT NULL,
  product_id INTEGER REFERENCES products(id),                 -- khớp hàng (NULL = chưa khớp)
  match_score INTEGER,                                        -- 0–100
  unit TEXT,
  qty_milli INTEGER NOT NULL DEFAULT 0,
  unit_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  vat_rate_bp INTEGER,
  vat_amount INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_pinv_lines ON purchase_invoice_lines(invoice_id);

-- Phiếu mua dịch vụ (điện, nước, thuê xe, kho lạnh…): có NCC (hoặc "Dịch vụ khác"), loại chi, số HĐ, VAT; ghi nợ vào supplier_bills kind='service'.
CREATE TABLE service_purchases (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                                  -- MDV-YYYYMMDD-0001
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  category_id INTEGER NOT NULL REFERENCES cash_categories(id),-- loại chi (khoản mục chi, vào lãi lỗ khi trả)
  invoice_ref TEXT,
  invoice_date TEXT,
  service_date TEXT NOT NULL,                                 -- ngày phát sinh (giờ VN) — kiểm khoá sổ
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  vat_amount INTEGER NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  total INTEGER NOT NULL CHECK (total > 0),
  bill_id INTEGER REFERENCES supplier_bills(id),
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','cancelled')),
  recurring INTEGER NOT NULL DEFAULT 0,                       -- 1 = lặp hằng tháng (nhắc sao chép)
  copied_from_id INTEGER REFERENCES service_purchases(id),
  invoice_id INTEGER REFERENCES purchase_invoices(id),
  note TEXT,
  cancel_reason TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_service_purchases_date ON service_purchases(service_date);
CREATE INDEX idx_service_purchases_supplier ON service_purchases(supplier_id, status);
CREATE TRIGGER service_purchases_no_delete BEFORE DELETE ON service_purchases BEGIN SELECT RAISE(ABORT, 'service_purchases is immutable'); END;
CREATE TRIGGER purchase_invoices_no_delete BEFORE DELETE ON purchase_invoices BEGIN SELECT RAISE(ABORT, 'purchase_invoices is immutable'); END;
