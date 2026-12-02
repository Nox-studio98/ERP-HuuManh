-- Gộp nhiều đơn sỉ thành một: đơn nguồn chuyển sang 'cancelled' (CHECK trạng thái không đổi) và trỏ tới đơn gộp.
ALTER TABLE orders ADD COLUMN merged_into_order_id INTEGER REFERENCES orders(id);
CREATE INDEX idx_orders_merged_into ON orders(merged_into_order_id) WHERE merged_into_order_id IS NOT NULL;
