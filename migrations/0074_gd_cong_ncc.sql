-- Nhóm Giao dịch — đợt 5: cổng NCC mở rộng (DX-16) + đặt cọc PO / sao chép PO (DX-13).
-- Bảng giá hằng ngày của NCC, báo giao hàng (ASN), hoá đơn NCC gửi lên, xác nhận số dư cuối tháng. API /api/ncc/* luôn lọc theo supplier_id của tài khoản.

CREATE TABLE supplier_quotes (
  id INTEGER PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quote_date TEXT NOT NULL,                                   -- YYYY-MM-DD (giờ VN)
  price INTEGER NOT NULL CHECK (price >= 0),                  -- VND / đơn vị chính (kg)
  note TEXT,
  account_id INTEGER REFERENCES supplier_accounts(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(supplier_id, product_id, quote_date)
);
CREATE INDEX idx_supplier_quotes_date ON supplier_quotes(quote_date, supplier_id);

CREATE TABLE po_deliveries (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  po_id INTEGER NOT NULL REFERENCES purchase_orders(id),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  eta TEXT NOT NULL,                                          -- giờ/ngày dự kiến tới (ISO, giờ VN khi hiển thị)
  vehicle TEXT,
  driver_phone TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'announced' CHECK (status IN ('announced','received','cancelled')),
  account_id INTEGER REFERENCES supplier_accounts(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_po_deliveries_po ON po_deliveries(po_id, status);
CREATE TABLE po_delivery_lines (
  id INTEGER PRIMARY KEY,
  delivery_id INTEGER NOT NULL REFERENCES po_deliveries(id),
  po_line_id INTEGER NOT NULL,
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0)
);

CREATE TABLE supplier_invoice_uploads (
  id INTEGER PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  account_id INTEGER REFERENCES supplier_accounts(id),
  po_id INTEGER REFERENCES purchase_orders(id),
  series TEXT,
  invoice_no TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total >= 0),
  vat_amount INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','accepted','rejected')),
  purchase_invoice_id INTEGER REFERENCES purchase_invoices(id), -- sau khi kế toán nhận vào danh sách hoá đơn đầu vào
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX uq_supplier_invoice_uploads ON supplier_invoice_uploads(supplier_id, COALESCE(series, ''), invoice_no);

CREATE TABLE supplier_balance_confirms (
  id INTEGER PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  account_id INTEGER REFERENCES supplier_accounts(id),
  period TEXT NOT NULL,                                       -- YYYY-MM
  our_balance INTEGER NOT NULL,                               -- số dư phải trả theo sổ của cửa hàng lúc NCC xác nhận
  result TEXT NOT NULL CHECK (result IN ('agree','dispute')),
  their_balance INTEGER,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(supplier_id, period)
);

-- Đặt cọc cho PO: phiếu chi trả trước (debt_payments out, chưa gạch) gắn PO; khi nhận hàng tự gạch vào hoá đơn mua.
CREATE TABLE po_deposits (
  id INTEGER PRIMARY KEY,
  po_id INTEGER NOT NULL REFERENCES purchase_orders(id),
  payment_id INTEGER NOT NULL UNIQUE REFERENCES debt_payments(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_po_deposits_po ON po_deposits(po_id);

ALTER TABLE purchase_orders ADD COLUMN copied_from_id INTEGER REFERENCES purchase_orders(id);
