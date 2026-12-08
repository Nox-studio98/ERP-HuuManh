-- Bán khi hết tồn (tồn âm) — xem docs/BAN-AM.md.
-- 1) lots thêm cờ is_deficit: "lô âm" (lô thiếu) của một mặt hàng tại một cửa hàng, được phép qty_on_hand_milli < 0.
--    Lô âm không bao giờ giữ hàng (qty_reserved_milli = 0). Lô thường giữ nguyên mọi CHECK cũ (EC-02).
--    SQLite không sửa được CHECK → dựng lại bảng lots, giữ đủ cột, chỉ mục; defer_foreign_keys cho DROP/RENAME khi
--    stock_moves, reservations, order_line_lots, stock_doc_lines, purchase_cost_adjustments... còn trỏ tới lots.
PRAGMA defer_foreign_keys = true;
CREATE TABLE lots_new (
  id INTEGER PRIMARY KEY,
  lot_code TEXT NOT NULL UNIQUE,    -- mã vạch lô nội bộ (Code128); lô âm: AM-P<product>-L<location>
  product_id INTEGER NOT NULL REFERENCES products(id),
  location_id INTEGER NOT NULL REFERENCES locations(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  receipt_doc_id INTEGER,
  received_at TEXT NOT NULL,
  expires_at TEXT,                  -- hạn dùng / ngày đánh giá độ tươi
  unit_cost INTEGER NOT NULL,       -- VND / 1 đơn vị chính (theo lô); lô âm: giá vốn tạm bình quân của phần đang âm
  qty_in_milli INTEGER NOT NULL,
  qty_on_hand_milli INTEGER NOT NULL,
  qty_reserved_milli INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','quarantine','expired','closed')),
  quarantine_reason TEXT,
  quarantined_at TEXT,
  quarantined_by INTEGER REFERENCES users(id),
  is_deficit INTEGER NOT NULL DEFAULT 0 CHECK (is_deficit IN (0,1)),
  -- EC-02: ràng buộc là "chốt chặn" cuối — batch D1 vi phạm sẽ rollback toàn bộ. Chỉ lô âm được âm.
  CHECK (qty_on_hand_milli >= 0 OR is_deficit = 1),
  CHECK (qty_reserved_milli >= 0),
  CHECK (qty_reserved_milli <= qty_on_hand_milli OR (is_deficit = 1 AND qty_reserved_milli = 0)),
  CHECK (is_deficit = 0 OR qty_reserved_milli = 0)
);
INSERT INTO lots_new (id, lot_code, product_id, location_id, supplier_id, receipt_doc_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, qty_reserved_milli, status, quarantine_reason, quarantined_at, quarantined_by, is_deficit)
  SELECT id, lot_code, product_id, location_id, supplier_id, receipt_doc_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, qty_reserved_milli, status, quarantine_reason, quarantined_at, quarantined_by, 0 FROM lots;
DROP TABLE lots;
ALTER TABLE lots_new RENAME TO lots;
CREATE INDEX idx_lots_fefo ON lots(product_id, status, expires_at);
CREATE INDEX idx_lots_deficit ON lots(product_id, location_id) WHERE is_deficit = 1;
PRAGMA defer_foreign_keys = false;

-- 2) Bù lô âm khi hàng về (chỉ ghi thêm): mỗi lần chuyển phần hàng mới vào lô âm ghi một dòng,
--    cogs_diff = (giá thật − giá tạm) × số lượng → vào "Chênh lệch giá mua" trên báo cáo lãi lỗ (dương = chi phí).
CREATE TABLE deficit_settlements (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  deficit_lot_id INTEGER NOT NULL REFERENCES lots(id),
  source_lot_id INTEGER NOT NULL REFERENCES lots(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  provisional_cost INTEGER NOT NULL,     -- giá vốn tạm của lô âm lúc bù (VND / đơn vị chính)
  actual_cost INTEGER NOT NULL,          -- giá vốn thật của lô nguồn
  cogs_diff INTEGER NOT NULL,            -- ROUND((actual − provisional) × qty / 1000)
  ref_type TEXT NOT NULL,                -- stock_doc | purchase_order | order | assembly_order
  ref_id INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_deficit_settle_at ON deficit_settlements(created_at);
CREATE INDEX idx_deficit_settle_product ON deficit_settlements(product_id);
CREATE TRIGGER deficit_settle_no_update BEFORE UPDATE ON deficit_settlements BEGIN SELECT RAISE(ABORT, 'deficit_settlements is immutable'); END;
CREATE TRIGGER deficit_settle_no_delete BEFORE DELETE ON deficit_settlements BEGIN SELECT RAISE(ABORT, 'deficit_settlements is immutable'); END;

-- 3) Công tắc: 1 = cho bán khi hết tồn (ghi tồn âm), 0 = chặn như cũ
INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('stock.allow_negative', '1', 'Cho phép bán khi hết tồn (tồn âm): POS, đơn sỉ, đơn online lúc giao vẫn xuất được, phần thiếu ghi vào lô âm và tự bù khi nhập hàng (1 = bật, 0 = chặn như cũ)');
