-- Xếp lại nhóm khách tự động NGAY sau khi đơn hoàn tất (thay vì chờ cron 00:00).
-- Hàng đợi (outbox) một dòng / khách: trigger ghi cùng giao dịch với chứng từ, nên mọi đường ghi (POS, online, sỉ, trả hàng,
-- huỷ, thu nợ, điểm) đều được bắt mà không phải sửa từng route. Worker xử lý SAU request (waitUntil) và cron 5 phút quét bù.
CREATE TABLE customer_regroup_queue (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
  reason TEXT NOT NULL,                 -- vd. "tự động sau đơn POS-0001" (ghi vào audit)
  ver INTEGER NOT NULL DEFAULT 1,       -- tăng mỗi lần có sự kiện mới: xử lý xong chỉ xoá nếu ver không đổi
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  queued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE customer_groups ADD COLUMN last_auto_reason TEXT;   -- lý do lần tự động xếp gần nhất (cron / sau đơn …)

-- Đơn đổi trạng thái làm đổi "Tổng bán / số lần mua": hoàn tất, huỷ, trả, giao thất bại.
CREATE TRIGGER regroup_orders_status AFTER UPDATE OF status ON orders
WHEN NEW.customer_id IS NOT NULL AND OLD.status <> NEW.status AND (NEW.status IN ('completed','cancelled','returned','delivery_failed') OR OLD.status = 'completed')
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.customer_id, 'tự động sau đơn ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
CREATE TRIGGER regroup_orders_insert AFTER INSERT ON orders
WHEN NEW.customer_id IS NOT NULL AND NEW.status = 'completed'
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.customer_id, 'tự động sau đơn ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;

-- Điều kiện "Điểm tích luỹ" (đổi điểm, cộng điểm, điều chỉnh).
CREATE TRIGGER regroup_loyalty AFTER INSERT ON loyalty_ledger
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.customer_id, 'tự động sau thay đổi điểm tích luỹ')
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;

-- Điều kiện "Công nợ hiện tại": hoá đơn mới / đổi trạng thái, phiếu thu, điều chỉnh công nợ.
CREATE TRIGGER regroup_invoices_ins AFTER INSERT ON invoices
WHEN NEW.customer_id IS NOT NULL
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.customer_id, 'tự động sau hoá đơn ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
CREATE TRIGGER regroup_invoices_status AFTER UPDATE OF status ON invoices
WHEN NEW.customer_id IS NOT NULL AND OLD.status <> NEW.status
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.customer_id, 'tự động sau hoá đơn ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
CREATE TRIGGER regroup_debt_payments AFTER INSERT ON debt_payments
WHEN NEW.partner_type = 'customer'
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.partner_id, 'tự động sau thanh toán công nợ ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
CREATE TRIGGER regroup_debt_payments_status AFTER UPDATE OF status ON debt_payments
WHEN NEW.partner_type = 'customer' AND OLD.status <> NEW.status
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.partner_id, 'tự động sau thanh toán công nợ ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
CREATE TRIGGER regroup_debt_adj AFTER INSERT ON debt_adjustments
WHEN NEW.partner_type = 'customer' AND NEW.status = 'posted'
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.partner_id, 'tự động sau điều chỉnh công nợ ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
CREATE TRIGGER regroup_debt_adj_status AFTER UPDATE OF status ON debt_adjustments
WHEN NEW.partner_type = 'customer' AND NEW.status = 'posted' AND OLD.status <> NEW.status
BEGIN
  INSERT INTO customer_regroup_queue(customer_id, reason) VALUES (NEW.partner_id, 'tự động sau điều chỉnh công nợ ' || NEW.code)
  ON CONFLICT(customer_id) DO UPDATE SET reason = excluded.reason, ver = ver + 1, attempts = 0, last_error = NULL;
END;
