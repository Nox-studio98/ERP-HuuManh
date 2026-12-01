-- Bảng giá có công thức (N10): bảng con = bảng gốc ± %, làm tròn; "tự cập nhật" chỉ sinh dòng giá mới (lịch sử giá bất biến).
ALTER TABLE price_lists ADD COLUMN base_list_id INTEGER REFERENCES price_lists(id);
ALTER TABLE price_lists ADD COLUMN formula_pct_bp INTEGER NOT NULL DEFAULT 0;      -- điều chỉnh so với bảng gốc, basis point (âm = giảm)
ALTER TABLE price_lists ADD COLUMN round_to INTEGER NOT NULL DEFAULT 0;            -- 0 = không làm tròn; 100/500/1000/...
ALTER TABLE price_lists ADD COLUMN round_mode TEXT NOT NULL DEFAULT 'nearest' CHECK (round_mode IN ('nearest','up','down'));
ALTER TABLE price_lists ADD COLUMN auto_follow INTEGER NOT NULL DEFAULT 0;         -- bật: bảng gốc đổi giá thì sinh giá mới cho bảng con
ALTER TABLE price_lists ADD COLUMN fill_missing INTEGER NOT NULL DEFAULT 0;        -- bật: hàng chưa có giá ở bảng con cũng được tính từ bảng gốc
CREATE INDEX idx_price_lists_base ON price_lists(base_list_id);

-- N11: giá mới thấp hơn giá vốn bình quân × (1 + biên tối thiểu) thì bị chặn (trừ khi người có quyền duyệt giá chọn bỏ qua kèm lý do). 0 = tắt.
INSERT OR IGNORE INTO settings(key, value, note) VALUES
 ('prices.min_margin_bp', '800', 'Biên lãi tối thiểu khi đổi giá (8%); giá ≤ vốn luôn bị chặn khi bật. 0 = tắt [chủ đã chốt đề xuất]');
