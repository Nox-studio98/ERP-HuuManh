-- Mẫu in theo chi nhánh giao: tiêu đề + ghi chú in riêng trên phiếu soạn, phiếu giao, PDF hoá đơn
-- (ví dụ "Giao cổng sau, gặp bếp trưởng"). Hoá đơn lưu bản chụp lúc lập nên đổi ghi chú sau không làm đổi hoá đơn đã lập.
ALTER TABLE customer_addresses ADD COLUMN print_title TEXT;
ALTER TABLE customer_addresses ADD COLUMN print_note TEXT;
ALTER TABLE invoices ADD COLUMN print_title TEXT;
ALTER TABLE invoices ADD COLUMN print_note TEXT;
