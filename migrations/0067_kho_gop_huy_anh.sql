-- Kho: gộp phiếu kiểm kê nháp (N15), ảnh chứng từ xuất huỷ (N17).
ALTER TABLE stock_docs ADD COLUMN merged_into INTEGER REFERENCES stock_docs(id);   -- phiếu nháp đã gộp vào phiếu này (giữ nguyên, không ghi sổ được nữa)
ALTER TABLE stock_docs ADD COLUMN copied_from INTEGER REFERENCES stock_docs(id);

CREATE TABLE stock_doc_attachments (
  id INTEGER PRIMARY KEY,
  doc_id INTEGER NOT NULL REFERENCES stock_docs(id),
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_stock_doc_att_doc ON stock_doc_attachments(doc_id);
-- ảnh chứng từ là bằng chứng: không sửa; chỉ xoá được khi chứng từ chưa ghi sổ
CREATE TRIGGER stock_doc_att_no_update BEFORE UPDATE ON stock_doc_attachments BEGIN SELECT RAISE(ABORT, 'stock_doc_attachments is immutable'); END;
CREATE TRIGGER stock_doc_att_no_delete_posted BEFORE DELETE ON stock_doc_attachments
  WHEN (SELECT status FROM stock_docs WHERE id = OLD.doc_id) NOT IN ('draft','pending_approval')
  BEGIN SELECT RAISE(ABORT, 'stock_doc_attachments of posted doc is immutable'); END;

INSERT OR IGNORE INTO settings(key, value, note) VALUES
 ('waste.photo_required_vnd', '500000', 'Phiếu xuất huỷ có giá trị theo giá vốn từ mức này (hoặc có lô cách ly) bắt buộc đính kèm ảnh chứng từ; 0 = tắt [chủ đã chốt đề xuất 500.000đ]');
