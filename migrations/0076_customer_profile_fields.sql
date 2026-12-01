-- Hồ sơ khách (N5, N6, N9): khu vực, đồng ý nhận ưu đãi (NĐ13), mốc ẩn danh, liên kết khách lẻ – sỉ cùng người.
ALTER TABLE customers ADD COLUMN area TEXT;                       -- quận/huyện chuẩn để lọc (tuỳ chọn)
ALTER TABLE customers ADD COLUMN marketing_consent_at TEXT;       -- thời điểm khách đồng ý nhận ưu đãi
ALTER TABLE customers ADD COLUMN marketing_consent_source TEXT;   -- nguồn đồng ý: store | web | phone | import
ALTER TABLE customers ADD COLUMN anonymized_at TEXT;              -- đã ẩn danh theo NĐ13: không kích hoạt lại
ALTER TABLE customers ADD COLUMN linked_retail_id INTEGER REFERENCES customers(id); -- khách sỉ "cũng là khách lẻ" KL-xxxx (không gộp hồ sơ)

UPDATE customers SET anonymized_at = COALESCE(anonymized_at, created_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE name LIKE 'Khách đã xoá #%';

CREATE INDEX IF NOT EXISTS idx_customers_linked_retail ON customers(linked_retail_id) WHERE linked_retail_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_customer_address ON orders(customer_id, address_id);
