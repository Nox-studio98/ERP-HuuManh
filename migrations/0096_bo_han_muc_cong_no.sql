-- Bỏ hạn mức công nợ và mọi luồng duyệt công nợ (góp ý khách 11/12/2026).
-- Vẫn cho ghi nợ (đơn sỉ, bán nợ tại quầy) và giữ kỳ hạn nợ; không còn chặn vượt hạn mức / nợ quá hạn,
-- không còn duyệt ghi nợ tại quầy và duyệt đổi hạn mức / kỳ hạn.
-- Giữ nguyên cột customers.credit_limit, orders.credit_override_approval_id, import_batches.approval_id (dữ liệu cũ, code không dùng nữa).

-- 1. Nhật ký: ghi lại các phiếu chờ duyệt sẽ bị đóng (trước khi đổi trạng thái)
INSERT INTO audit_log(action, entity, entity_id, before_json, after_json, reason)
SELECT 'approval.auto_reject', 'approval', CAST(id AS TEXT), json_object('type', type, 'status', status), json_object('status', 'rejected'),
       'Bỏ hạn mức công nợ (11/12/2026)'
  FROM approvals
 WHERE status = 'pending' AND type IN ('order.credit_override', 'customer.credit_change', 'order.credit');

UPDATE approvals SET status = 'rejected', decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), decision_note = 'Bỏ hạn mức công nợ (11/12/2026)'
 WHERE status = 'pending' AND type IN ('order.credit_override', 'customer.credit_change', 'order.credit');

-- 2. Lô nhập hàng loạt đang chờ duyệt vượt hạn mức → 'created' (đơn còn ở trạng thái Mới, bấm "Giữ hàng" lại)
INSERT INTO audit_log(action, entity, entity_id, before_json, after_json, reason)
SELECT 'bulk_batch.unblock', 'import_batch', id, json_object('status', status), json_object('status', 'created'), 'Bỏ hạn mức công nợ (11/12/2026)'
  FROM import_batches WHERE status = 'pending_approval';

UPDATE import_batches SET status = 'created' WHERE status = 'pending_approval';

-- 3. Tham số không còn dùng
INSERT INTO audit_log(action, entity, entity_id, before_json, reason)
SELECT 'settings.remove', 'settings', key, json_object('value', value), 'Bỏ hạn mức công nợ (11/12/2026)'
  FROM settings WHERE key IN ('approval.pos_credit_vnd', 'pos.retail_credit_default_limit', 'b2b.new_credit_limit_max_vnd', 'b2b.new_payment_terms_max_days');

DELETE FROM settings WHERE key IN ('approval.pos_credit_vnd', 'pos.retail_credit_default_limit', 'b2b.new_credit_limit_max_vnd', 'b2b.new_payment_terms_max_days');
