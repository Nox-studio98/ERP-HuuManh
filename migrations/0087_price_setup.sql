-- Thiết lập giá theo KiotViet: hiệu lực, khung giờ/thứ/ngày/tháng, công thức từ vốn / giá nhập cuối / bảng khác (± ₫ hoặc %).
-- Trạng thái "Áp dụng / Chưa áp dụng" dùng cột active sẵn có. Chi nhánh: hiện chỉ có 1 cửa hàng nên chưa lưu.
ALTER TABLE price_lists ADD COLUMN valid_from TEXT;     -- 'YYYY-MM-DDTHH:mm' giờ VN; NULL = không giới hạn
ALTER TABLE price_lists ADD COLUMN valid_to TEXT;
ALTER TABLE price_lists ADD COLUMN schedule_json TEXT;  -- {"months":[..],"monthDays":[..],"weekdays":[1..7, 1=Thứ 2],"windows":[{"from":"13:00","to":"16:00"}]} (tối đa 3 khung giờ/ngày)
ALTER TABLE price_lists ADD COLUMN formula_base TEXT NOT NULL DEFAULT 'list' CHECK (formula_base IN ('list','cost','last_cost'));
ALTER TABLE price_lists ADD COLUMN formula_unit TEXT NOT NULL DEFAULT 'pct' CHECK (formula_unit IN ('pct','vnd'));
ALTER TABLE price_lists ADD COLUMN formula_vnd INTEGER NOT NULL DEFAULT 0;  -- số tiền cộng/trừ khi formula_unit='vnd' (âm = trừ)
