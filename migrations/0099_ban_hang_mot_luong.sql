-- Gộp luồng bán hàng (lẻ + sỉ thành 1 luồng 1 bước, phản hồi khách 13/12/2026):
-- 1. invoices.paid_at_sale: số tiền đã thu ngay tại quầy trên đơn gốc (khi xuất HĐĐT cho đơn đã thu tiền hoặc thu một phần,
--    không làm phát sinh công nợ ảo: còn nợ = total - paid_at_sale + điều chỉnh - đã gạch).
-- 2. Tắt mặc định giữ thiếu → PO tự động (po.allow_short_confirm = '0') vì bán hàng gộp trừ kho trực tiếp / cho phép tồn âm.
ALTER TABLE invoices ADD COLUMN paid_at_sale INTEGER NOT NULL DEFAULT 0;
UPDATE settings SET value = '0' WHERE key = 'po.allow_short_confirm';
