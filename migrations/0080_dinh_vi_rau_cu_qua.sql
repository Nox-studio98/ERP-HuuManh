-- Đổi định vị website: cửa hàng bán chủ yếu RAU CỦ QUẢ, trái cây rất ít.
-- Chỉ đổi khi vẫn là giá trị mặc định cũ; chủ đã tự sửa thì giữ nguyên.
UPDATE settings SET value = 'Rau Huy Hùng — Rau củ quả tươi' WHERE key = 'shop.name' AND value = 'Rau Huy Hùng — Trái cây tươi';
UPDATE settings SET value = 'Rau củ quả tươi' WHERE key = 'shop.tagline' AND value = 'Trái cây tươi';

UPDATE cms_pages SET body_md = replace(replace(replace(body_md,
  'bán trái cây tươi chọn lọc', 'bán rau củ quả tươi chọn lọc'),
  'Chọn kỹ trái cây mỗi sáng', 'Rau về mỗi sáng, chọn kỹ từng bó'),
  'Trái cây được cân khi soạn đơn', 'Rau củ quả được cân khi soạn đơn')
WHERE id IN (901, 902);

UPDATE cms_home_blocks SET config_json = replace(replace(config_json,
  '"Tuyển chọn mỗi sáng"', '"Rau về mỗi sáng"'),
  'Trái cây được chọn lọc mỗi sáng, rõ nguồn gốc.', 'Rau củ quả được chọn lọc mỗi sáng, rõ nguồn gốc.')
WHERE key = 'promises';
