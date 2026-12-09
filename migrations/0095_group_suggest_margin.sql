-- Góp ý khách 9/12/2026: % lãi gợi ý giá theo NHÓM KHÁCH.
-- Giá gợi ý (hàng chưa có bảng giá) = giá bán lần trước cho đúng khách đó; chưa bán lần nào thì
-- giá nhập gần nhất × (1 + % lãi của nhóm khách). NULL = dùng mức chung b2b.suggest_margin_bp (Cài đặt → Bán hàng & giá).
ALTER TABLE customer_groups ADD COLUMN suggest_margin_bp INTEGER CHECK (suggest_margin_bp IS NULL OR suggest_margin_bp BETWEEN 0 AND 10000);

-- Đơn sỉ: giá gợi ý (giá lần trước của khách → giá nhập × % lãi) đứng TRƯỚC "Giá chung" (bảng giá cơ bản áp mọi kênh).
-- Bảng giá riêng của khách / bảng giá sỉ của nhóm vẫn đứng đầu. 0 = như cũ (Giá chung trước, chỉ gợi ý khi hàng chưa có giá nào).
INSERT OR IGNORE INTO settings(key, value, note) VALUES
  ('b2b.suggest_before_general', '1', 'Đơn sỉ: giá gợi ý (lần trước / giá nhập + % lãi) ưu tiên hơn Giá chung (1 = bật)');
