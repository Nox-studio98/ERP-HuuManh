-- Thuế GTGT theo loại khách (góp ý khách 12/12/2026): "phải nối theo MST — cty là KKKNT = 0%, HKD 5%, cá nhân 5%".
-- customers.tax_type: company (Công ty/HTX → KKKNT), household (Hộ kinh doanh → 5%), personal (Cá nhân → 5%).
-- Đơn sỉ, báo giá, website B2B khoá thuế cả đơn theo loại khách; bán lẻ tại quầy theo tham số pos.vat_by_customer.
ALTER TABLE customers ADD COLUMN tax_type TEXT NOT NULL DEFAULT 'personal' CHECK (tax_type IN ('company','household','personal'));

-- Điền sẵn cho khách cũ (chủ rà lại ở hồ sơ khách): tên có Công ty / TNHH / Cổ phần / HTX → Công ty; còn lại có MST → Hộ kinh doanh.
-- LIKE của SQLite chỉ không phân biệt hoa thường với chữ ASCII → liệt kê thêm dạng viết hoa có dấu.
UPDATE customers SET tax_type = 'company'
 WHERE name LIKE '%công ty%' OR name LIKE '%CÔNG TY%' OR name LIKE '%cty%' OR name LIKE '%tnhh%'
    OR name LIKE '%cổ phần%' OR name LIKE '%CỔ PHẦN%' OR name LIKE '%htx%' OR name LIKE '%hợp tác xã%' OR name LIKE '%HỢP TÁC XÃ%';
UPDATE customers SET tax_type = 'household'
 WHERE tax_type = 'personal' AND tax_code IS NOT NULL AND trim(tax_code) <> '';

INSERT OR IGNORE INTO settings(key, value) VALUES ('pos.vat_by_customer', '1'), ('b2b.vat_by_customer', '1');
