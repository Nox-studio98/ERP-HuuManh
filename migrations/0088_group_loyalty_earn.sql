-- PR 4b "Khách theo khả năng": bỏ phân biệt khách lẻ/sỉ ở quy tắc nghiệp vụ.
-- Tích điểm do NHÓM khách quyết định (không còn theo customers.type): nhóm có loyalty_earn = 0 thì khách trong nhóm không được tích điểm
-- (vẫn đổi được điểm đã có). Mặc định 1 cho MỌI nhóm hiện có → không đổi hành vi hiện tại, không đổi số dư điểm của bất kỳ khách nào.
-- Kênh vẫn như cũ: tích ở bán tại quầy và đơn online; đơn sỉ không tích điểm.
ALTER TABLE customer_groups ADD COLUMN loyalty_earn INTEGER NOT NULL DEFAULT 1 CHECK (loyalty_earn IN (0, 1));
