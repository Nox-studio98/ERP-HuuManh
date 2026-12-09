-- Gộp bán lẻ và bán sỉ: bật bán nợ tại quầy theo mặc định (khách có hạn mức nợ dùng chung với đơn sỉ).
-- Chỉ đổi khi giá trị còn là mặc định cũ '0'; ai đã chủ động chỉnh thì giữ nguyên.
UPDATE settings SET value = '1' WHERE key = 'pos.retail_credit_enabled' AND value = '0';
INSERT INTO settings(key, value, note) SELECT 'pos.retail_credit_enabled', '1', 'Cho phép bán nợ tại quầy (mặc định bật)' WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'pos.retail_credit_enabled');
