-- Dữ liệu demo RAU CỦ QUẢ cho website (chỉ để chạy thử/E2E; KHÔNG nạp vào production, không nằm trong seed/prod-base.sql).
-- Chạy SAU seed/seed.sql và seed/seed-dot3.sql. Id nhóm 960–964, sản phẩm 9601–9623, giá 96001+ (không đụng id cũ). Chạy lại an toàn.

INSERT OR IGNORE INTO product_groups (id, name, target_margin_bp) VALUES
  (960, 'Rau ăn lá', 3000),
  (961, 'Rau gia vị', 3000),
  (962, 'Củ', 3000),
  (963, 'Quả (bí, cà, ớt, dưa…)', 3000),
  (964, 'Nấm', 3000);

INSERT OR IGNORE INTO products (id, sku, barcode, name, group_id, base_unit, sell_by_weight, origin, shelf_life_days, min_stock_milli, active) VALUES
  (9601, 'RAU-MUONG', NULL, 'Rau muống', 960, 'bo', 0, 'Vĩnh Phúc', 2, 5000, 1),
  (9602, 'CAI-NGOT', NULL, 'Cải ngọt', 960, 'kg', 1, 'Đà Lạt', 3, 5000, 1),
  (9603, 'XA-LACH-XOAN', NULL, 'Xà lách xoăn', 960, 'kg', 1, 'Đà Lạt', 3, 5000, 1),
  (9604, 'CAI-THIA', NULL, 'Cải thìa', 960, 'kg', 1, 'Củ Chi', 3, 5000, 1),
  (9605, 'HANH-LA', NULL, 'Hành lá', 961, 'bo', 0, 'Củ Chi', 4, 5000, 1),
  (9606, 'NGO-RI', NULL, 'Ngò rí', 961, 'bo', 0, 'Củ Chi', 3, 5000, 1),
  (9607, 'RAU-THOM-TONG-HOP', NULL, 'Rau thơm tổng hợp', 961, 'goi', 0, 'Đà Lạt', 3, 5000, 1),
  (9608, 'CA-ROT', NULL, 'Cà rốt', 962, 'kg', 1, 'Đà Lạt', 14, 5000, 1),
  (9609, 'KHOAI-TAY', NULL, 'Khoai tây', 962, 'kg', 1, 'Đà Lạt', 21, 5000, 1),
  (9610, 'CU-CAI-TRANG', NULL, 'Củ cải trắng', 962, 'kg', 1, 'Đà Lạt', 10, 5000, 1),
  (9611, 'CA-CHUA', NULL, 'Cà chua', 963, 'kg', 1, 'Đà Lạt', 7, 5000, 1),
  (9612, 'BI-DO', NULL, 'Bí đỏ', 963, 'kg', 1, 'Long An', 20, 5000, 1),
  (9613, 'DUA-LEO', NULL, 'Dưa leo', 963, 'kg', 1, 'Đà Lạt', 5, 5000, 1),
  (9614, 'NAM-ROM', NULL, 'Nấm rơm', 964, 'goi', 0, 'Long An', 2, 5000, 1),
  (9615, 'NAM-KIM-CHAM', NULL, 'Nấm kim châm', 964, 'goi', 0, 'Đà Lạt', 7, 5000, 1),
  (9616, 'MONG-TOI', NULL, 'Mồng tơi', 960, 'bo', 0, 'Củ Chi', 2, 5000, 1),
  (9617, 'OT-SUNG-TRAU', NULL, 'Ớt sừng', 961, 'kg', 1, 'Đà Lạt', 7, 5000, 1),
  (9618, 'GUNG-TUOI', NULL, 'Gừng tươi', 961, 'kg', 1, 'Đà Lạt', 21, 5000, 1),
  (9619, 'BAP-CAI', NULL, 'Bắp cải', 962, 'kg', 1, 'Đà Lạt', 10, 5000, 1),
  (9620, 'CU-DEN', NULL, 'Củ dền', 962, 'kg', 1, 'Đà Lạt', 14, 5000, 1),
  (9621, 'CA-TIM', NULL, 'Cà tím', 963, 'kg', 1, 'Long An', 5, 5000, 1),
  (9622, 'BAU', NULL, 'Bầu', 963, 'kg', 1, 'Long An', 6, 5000, 1),
  (9623, 'NAM-DUI-GA', NULL, 'Nấm đùi gà', 964, 'goi', 0, 'Đà Lạt', 5, 5000, 1);

INSERT OR IGNORE INTO product_units (product_id, unit, factor_milli, barcode) VALUES
  (9601, 'bo', 1000, NULL),
  (9602, 'kg', 1000, NULL),
  (9603, 'kg', 1000, NULL),
  (9604, 'kg', 1000, NULL),
  (9605, 'bo', 1000, NULL),
  (9606, 'bo', 1000, NULL),
  (9607, 'goi', 1000, NULL),
  (9608, 'kg', 1000, NULL),
  (9609, 'kg', 1000, NULL),
  (9610, 'kg', 1000, NULL),
  (9611, 'kg', 1000, NULL),
  (9612, 'kg', 1000, NULL),
  (9613, 'kg', 1000, NULL),
  (9614, 'goi', 1000, NULL),
  (9615, 'goi', 1000, NULL),
  (9616, 'bo', 1000, NULL),
  (9617, 'kg', 1000, NULL),
  (9618, 'kg', 1000, NULL),
  (9619, 'kg', 1000, NULL),
  (9620, 'kg', 1000, NULL),
  (9621, 'kg', 1000, NULL),
  (9622, 'kg', 1000, NULL),
  (9623, 'goi', 1000, NULL);

UPDATE products SET slug = 'rau-muong', description = 'Rau muống xanh non, ngọt giòn, cắt gốc sáng nay. Mỗi bó khoảng 400–500 g.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 100, online_step_milli = 1000 WHERE id = 9601;
UPDATE products SET slug = 'cai-ngot', description = 'Cải ngọt lá xanh, thân mềm, xào hoặc nấu canh đều ngon.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 101, online_step_milli = 500 WHERE id = 9602;
UPDATE products SET slug = 'xa-lach-xoan', description = 'Xà lách xoăn giòn, rửa sạch dùng ngay cho salad và cuốn.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 102, online_step_milli = 500 WHERE id = 9603;
UPDATE products SET slug = 'cai-thia', description = 'Cải thìa non, bẹ trắng giòn, hợp xào tỏi và nấu canh.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 103, online_step_milli = 500 WHERE id = 9604;
UPDATE products SET slug = 'hanh-la', description = 'Hành lá tươi, thơm, bó gọn.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 104, online_step_milli = 1000 WHERE id = 9605;
UPDATE products SET slug = 'ngo-ri', description = 'Ngò rí tươi, thơm nồng, rắc lên canh và các món trộn.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 105, online_step_milli = 1000 WHERE id = 9606;
UPDATE products SET slug = 'rau-thom-tong-hop', description = 'Gói rau thơm gồm húng quế, tía tô, kinh giới, rau răm.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 106, online_step_milli = 1000 WHERE id = 9607;
UPDATE products SET slug = 'ca-rot', description = 'Cà rốt Đà Lạt ngọt, màu cam đậm, ăn sống hoặc nấu chín đều hợp.', published_online = 1, featured = 1, allow_preorder = 0, online_sort = 107, online_step_milli = 500 WHERE id = 9608;
UPDATE products SET slug = 'khoai-tay', description = 'Khoai tây vàng, ruột bở, chiên, hầm hoặc nghiền.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 108, online_step_milli = 500 WHERE id = 9609;
UPDATE products SET slug = 'cu-cai-trang', description = 'Củ cải trắng ngọt nước, hầm xương hoặc muối dưa.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 109, online_step_milli = 500 WHERE id = 9610;
UPDATE products SET slug = 'ca-chua', description = 'Cà chua chín cây, mọng nước, vị chua ngọt cân bằng.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 110, online_step_milli = 500 WHERE id = 9611;
UPDATE products SET slug = 'bi-do', description = 'Bí đỏ ruột cam, bở và ngọt, nấu canh, hầm hoặc nấu chè.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 111, online_step_milli = 500 WHERE id = 9612;
UPDATE products SET slug = 'dua-leo', description = 'Dưa leo giòn mát, ăn sống, muối hoặc trộn gỏi.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 112, online_step_milli = 500 WHERE id = 9613;
UPDATE products SET slug = 'nam-rom', description = 'Nấm rơm tươi, gói khoảng 200 g. Nên dùng trong ngày.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 113, online_step_milli = 1000 WHERE id = 9614;
UPDATE products SET slug = 'nam-kim-cham', description = 'Nấm kim châm gói 150 g, dùng cho lẩu và xào.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 114, online_step_milli = 1000 WHERE id = 9615;

UPDATE products SET slug = 'mong-toi', description = 'Mồng tơi lá dày, nấu canh cua hoặc tôm đều mát.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 115, online_step_milli = 1000 WHERE id = 9616;
UPDATE products SET slug = 'ot-sung', description = 'Ớt sừng đỏ, cay vừa, dùng xào hoặc làm tương ớt.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 116, online_step_milli = 500 WHERE id = 9617;
UPDATE products SET slug = 'gung-tuoi', description = 'Gừng củ già thơm cay, dùng nấu ăn và pha trà.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 117, online_step_milli = 500 WHERE id = 9618;
UPDATE products SET slug = 'bap-cai', description = 'Bắp cải cuộn chắc, ăn sống, luộc hoặc xào.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 118, online_step_milli = 500 WHERE id = 9619;
UPDATE products SET slug = 'cu-den', description = 'Củ dền đỏ ngọt, hầm xương, ép nước hoặc làm salad.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 119, online_step_milli = 500 WHERE id = 9620;
UPDATE products SET slug = 'ca-tim', description = 'Cà tím dài, nướng mỡ hành hoặc kho tộ.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 120, online_step_milli = 500 WHERE id = 9621;
UPDATE products SET slug = 'bau', description = 'Bầu xanh non, nấu canh tôm hoặc luộc chấm mắm.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 121, online_step_milli = 500 WHERE id = 9622;
UPDATE products SET slug = 'nam-dui-ga', description = 'Nấm đùi gà gói 200 g, thịt dày, xào hoặc nướng.', published_online = 1, featured = 0, allow_preorder = 0, online_sort = 122, online_step_milli = 1000 WHERE id = 9623;

INSERT OR IGNORE INTO prices (id, price_list_id, product_id, unit_price, effective_from, effective_to, status, created_by, note) VALUES
  (96001, 1, 9601, 12000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96101, 2, 9601, 12000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96002, 1, 9602, 28000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96102, 2, 9602, 27000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96003, 1, 9603, 55000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96103, 2, 9603, 53000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96004, 1, 9604, 32000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96104, 2, 9604, 31000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96005, 1, 9605, 8000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96105, 2, 9605, 8000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96006, 1, 9606, 8000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96106, 2, 9606, 8000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96007, 1, 9607, 15000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96107, 2, 9607, 15000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96008, 1, 9608, 25000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96108, 2, 9608, 24000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96009, 1, 9609, 30000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96109, 2, 9609, 29000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96010, 1, 9610, 18000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96110, 2, 9610, 17000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96011, 1, 9611, 38000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96111, 2, 9611, 37000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96012, 1, 9612, 24000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96112, 2, 9612, 23000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96013, 1, 9613, 26000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96113, 2, 9613, 25000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96014, 1, 9614, 35000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96114, 2, 9614, 34000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96015, 1, 9615, 15000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96115, 2, 9615, 15000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96016, 1, 9616, 13000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96116, 2, 9616, 12000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96017, 1, 9617, 60000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96117, 2, 9617, 58000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96018, 1, 9618, 45000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96118, 2, 9618, 44000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96019, 1, 9619, 20000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96119, 2, 9619, 19000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96020, 1, 9620, 35000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96120, 2, 9620, 34000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96021, 1, 9621, 32000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96121, 2, 9621, 31000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96022, 1, 9622, 22000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96122, 2, 9622, 21000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo'),
  (96023, 1, 9623, 28000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, NULL),
  (96123, 2, 9623, 27000, '2026-01-01T00:00:00.000Z', NULL, 'active', 1, 'Giá online demo');

-- Website demo chuyển hẳn sang rau củ quả: chỉ còn 3 loại trái cây (Táo Envy, Cam Mỹ, Dưa hấu) trên website, xếp sau rau.
-- Dữ liệu ERP (POS, kho, giá) của các sản phẩm trái cây trong seed.sql giữ nguyên.
UPDATE products SET published_online = 0, featured = 0 WHERE published_online = 1 AND id < 960 AND sku NOT IN ('TAO-ENVY', 'CAM-MY', 'DUA-HAU');
UPDATE products SET featured = 0, online_sort = 200 + online_sort WHERE sku IN ('TAO-ENVY', 'CAM-MY', 'DUA-HAU') AND online_sort < 100;
UPDATE products SET featured = 1 WHERE id IN (9616, 9618, 9619, 9621, 9623);
