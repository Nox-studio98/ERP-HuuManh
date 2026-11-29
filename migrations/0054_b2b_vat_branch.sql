-- Đơn sỉ: thuế GTGT theo từng dòng hàng; gợi ý giá từ giá nhập; mã khách / mã chi nhánh.
-- Quy ước thuế suất (basis point): 0 / 500 / 800 / 1000; -1 = "Không chịu thuế" (KCT, tiền thuế luôn 0).
-- Chứng từ cũ không đổi tiền: dòng cũ vat_rate_bp = 0, vat_amount = 0, đơn/hoá đơn cũ vat_by_line = 0 (hoá đơn vẫn tính thuế ở cấp hoá đơn như trước).

-- Thuế suất riêng của mặt hàng; NULL = theo tham số product.default_vat_bp
ALTER TABLE products ADD COLUMN vat_rate_bp INTEGER CHECK (vat_rate_bp IS NULL OR vat_rate_bp IN (-1, 0, 500, 800, 1000));

-- Dòng đơn (order_lines dùng chung đơn sỉ/POS; POS giữ 0)
ALTER TABLE order_lines ADD COLUMN vat_rate_bp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_lines ADD COLUMN vat_amount INTEGER NOT NULL DEFAULT 0;
-- 1 = đơn sỉ tính thuế theo dòng: orders.subtotal = tiền hàng, orders.total = tiền hàng + thuế
ALTER TABLE orders ADD COLUMN vat_by_line INTEGER NOT NULL DEFAULT 0;

-- Hoá đơn sinh từ đơn tính thuế theo dòng
ALTER TABLE invoice_lines ADD COLUMN vat_rate_bp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invoice_lines ADD COLUMN vat_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN vat_by_line INTEGER NOT NULL DEFAULT 0;

-- Mã chi nhánh / địa chỉ giao (KH-0007-CN01), duy nhất trong từng khách
ALTER TABLE customer_addresses ADD COLUMN code TEXT;
CREATE UNIQUE INDEX idx_customer_addresses_code ON customer_addresses(customer_id, code) WHERE code IS NOT NULL;
-- Địa chỉ cũ: sinh mã theo thứ tự tạo trong từng khách
UPDATE customer_addresses
   SET code = (SELECT c.code FROM customers c WHERE c.id = customer_addresses.customer_id) || '-CN' ||
              printf('%02d', (SELECT COUNT(*) FROM customer_addresses a2 WHERE a2.customer_id = customer_addresses.customer_id AND a2.id <= customer_addresses.id))
 WHERE code IS NULL;

INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('product.default_vat_bp', '500', 'Thuế suất GTGT mặc định cho hàng chưa đặt thuế suất riêng (hộ kinh doanh thường 5%)'),
  ('b2b.suggest_margin_bp', '1500', 'Gợi ý giá sỉ từ giá nhập: % lãi cộng vào giá nhập gần nhất (1500 = 15%)');
