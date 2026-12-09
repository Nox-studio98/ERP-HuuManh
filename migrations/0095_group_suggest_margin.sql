-- Góp ý khách 9/12/2026: % lãi gợi ý giá theo NHÓM KHÁCH.
-- Giá gợi ý (hàng chưa có bảng giá) = giá bán lần trước cho đúng khách đó; chưa bán lần nào thì
-- giá nhập gần nhất × (1 + % lãi của nhóm khách). NULL = dùng mức chung b2b.suggest_margin_bp (Cài đặt → Bán hàng & giá).
ALTER TABLE customer_groups ADD COLUMN suggest_margin_bp INTEGER CHECK (suggest_margin_bp IS NULL OR suggest_margin_bp BETWEEN 0 AND 10000);
