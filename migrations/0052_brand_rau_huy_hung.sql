-- Đổi tên hiển thị thương hiệu "Hữu Mạnh" -> "Rau Huy Hùng".
-- Chỉ cập nhật khi vẫn còn giá trị mặc định cũ, không ghi đè tên chủ đã tự đặt.
UPDATE settings SET value = 'Rau Huy Hùng — Trái cây tươi' WHERE key = 'shop.name' AND value = 'Hữu Mạnh — Trái cây tươi';
UPDATE stores SET name = 'Rau Huy Hùng - Cửa hàng 1' WHERE name = 'Hữu Mạnh - Cửa hàng 1';
UPDATE settings SET value = 'Rau Huy Hùng <no-reply@rauhuyhung.com>' WHERE key = 'notify.email_from' AND value = 'Hữu Mạnh <no-reply@huumanh.vn>';
