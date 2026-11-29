-- Báo giá sỉ: thuế GTGT theo dòng (cùng quy ước 0054: bp 0/500/800/1000, -1 = KCT).
-- Báo giá cũ giữ nguyên: dòng vat_rate_bp = 0, vat_amount = 0, quotes.vat_by_line = 0, subtotal không đổi.
-- quotes.subtotal = tiền hàng; tổng có thuế = subtotal + vat_amount.
ALTER TABLE quote_lines ADD COLUMN vat_rate_bp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quote_lines ADD COLUMN vat_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN vat_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN vat_by_line INTEGER NOT NULL DEFAULT 0;
-- Đơn lặp lưu dòng ở lines_json: thêm khoá vatRateBp trong JSON (không cần cột).
