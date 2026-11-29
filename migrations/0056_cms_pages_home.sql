-- Đợt 1B CMS website: trang tĩnh, khối trang chủ, menu danh mục, thông tin cửa hàng.
-- Hiển thị công khai ở website qua /api/site, /api/pages/:slug, /api/home (blocks). ERP sửa ở màn Website.

CREATE TABLE cms_pages (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body_md TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  in_footer INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by INTEGER REFERENCES users(id)
);
CREATE INDEX idx_cms_pages_footer ON cms_pages(status, in_footer, sort);

CREATE TABLE cms_home_blocks (
  key TEXT PRIMARY KEY CHECK (key IN ('banner','categories','deals','featured','reorder','promises','posts')),
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL DEFAULT '{}'
);

-- Menu danh mục website. Bảng trống = website dùng mọi nhóm hàng đang bán như trước.
CREATE TABLE cms_menu (
  id INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES product_groups(id),
  label TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX idx_cms_menu_group ON cms_menu(group_id);

-- Trang tĩnh mặc định (id >= 900). Nội dung trung tính: số điện thoại, địa chỉ… xem ở chân trang (lấy từ Thông tin cửa hàng).
INSERT OR IGNORE INTO cms_pages(id, slug, title, body_md, status, in_footer, sort) VALUES
 (901, 'gioi-thieu', 'Giới thiệu',
  '# Giới thiệu' || char(10) || char(10) || 'Rau Huy Hùng bán trái cây tươi chọn lọc mỗi ngày, giao tận nhà tại TP. Hà Nội. Rõ nguồn gốc, cân đúng, đổi trả nếu không hài lòng.' || char(10) || char(10) || '## Chúng tôi cam kết' || char(10) || '- Chọn kỹ trái cây mỗi sáng.' || char(10) || '- Cân đúng ký khi soạn đơn.' || char(10) || '- Đổi trả nếu bạn không hài lòng.' || char(10) || char(10) || 'Địa chỉ và giờ mở cửa xem ở chân trang.',
  'published', 1, 10),
 (902, 'chinh-sach-giao-hang', 'Chính sách giao hàng',
  '# Chính sách giao hàng' || char(10) || char(10) || '## Phạm vi và thời gian' || char(10) || '- Giao tận nhà tại TP. Hà Nội. Khu vực giao được và thời gian giao hiển thị khi bạn thanh toán.' || char(10) || '- Chọn khung giờ nhận hàng khi đặt đơn.' || char(10) || char(10) || '## Phí giao hàng' || char(10) || '- Phí giao và mức miễn phí giao hàng theo khu vực, hiển thị trước khi bạn đặt hàng.' || char(10) || char(10) || '## Hàng cân theo ký' || char(10) || 'Trái cây được cân khi soạn đơn nên khối lượng thực tế có thể lệch nhẹ so với lúc đặt. Nếu khối lượng thực tế **thiếu** so với đơn, cửa hàng hoàn lại phần chênh lệch cho bạn.' || char(10) || char(10) || '## Cần hỗ trợ?' || char(10) || 'Gọi hotline ở chân trang để đổi giờ giao.',
  'published', 1, 20),
 (903, 'doi-tra-hoan-tien', 'Đổi trả và hoàn tiền',
  '# Đổi trả và hoàn tiền' || char(10) || char(10) || '## Khi nào được đổi trả' || char(10) || '- Hàng không đúng loại, dập nát hoặc không tươi khi nhận.' || char(10) || '- Hãy báo cho cửa hàng ngay khi nhận hàng, kèm ảnh chụp sản phẩm.' || char(10) || char(10) || '## Hoàn tiền' || char(10) || '- Đơn đã thanh toán sẽ được hoàn tiền theo cách bạn đã thanh toán.' || char(10) || '- Đơn bị huỷ: cửa hàng liên hệ để hoàn tiền nếu bạn đã thanh toán.' || char(10) || char(10) || '## Liên hệ' || char(10) || 'Thông tin liên hệ xem ở chân trang.',
  'published', 1, 30),
 (904, 'bao-mat-du-lieu', 'Bảo mật dữ liệu',
  '# Bảo mật dữ liệu' || char(10) || char(10) || 'Theo Nghị định 13/2023/NĐ-CP, bạn có quyền yêu cầu xoá dữ liệu cá nhân.' || char(10) || char(10) || '## Dữ liệu chúng tôi lưu' || char(10) || '- Tên, email, số điện thoại và địa chỉ giao hàng bạn cung cấp khi đặt hàng.' || char(10) || '- Lịch sử đơn hàng.' || char(10) || char(10) || '## Quyền của bạn' || char(10) || '- Yêu cầu xoá dữ liệu cá nhân ở mục Tài khoản. Thông tin sẽ được ẩn danh hoá; chứng từ đơn hàng được giữ lại theo quy định kế toán.',
  'published', 1, 40),
 (905, 'thanh-toan', 'Thanh toán',
  '# Thanh toán' || char(10) || char(10) || '## Hình thức thanh toán' || char(10) || '- Thanh toán khi nhận hàng (COD), nếu đơn nằm trong hạn mức cho phép.' || char(10) || '- Chuyển khoản qua mã VietQR hiển thị sau khi đặt hàng.' || char(10) || char(10) || 'Đơn chuyển khoản được giữ một thời gian ngắn chờ tiền về; quá hạn đơn sẽ tự huỷ.',
  'published', 1, 50),
 (906, 'lien-he', 'Liên hệ',
  '# Liên hệ' || char(10) || char(10) || 'Gọi hotline, nhắn Zalo hoặc ghé cửa hàng. Số điện thoại, địa chỉ và giờ mở cửa xem ở chân trang.',
  'published', 0, 60);

-- Khối trang chủ, đúng thứ tự concept; "Bài viết" tắt mặc định.
INSERT OR IGNORE INTO cms_home_blocks(key, enabled, sort, config_json) VALUES
 ('banner', 1, 10, '{}'),
 ('categories', 1, 20, '{}'),
 ('deals', 1, 30, '{"title":"Giá tốt hôm nay","buttonLabel":"Xem tất cả","productIds":[]}'),
 ('featured', 1, 40, '{}'),
 ('reorder', 1, 50, '{}'),
 ('promises', 1, 60, '{"items":[{"title":"Giao trong ngày","desc":"Đặt sớm, nhận hàng trong ngày tại Hà Nội."},{"title":"Cân đúng ký","desc":"Cân khi soạn đơn, thiếu cân hoàn lại phần chênh."},{"title":"Tuyển chọn mỗi sáng","desc":"Trái cây được chọn lọc mỗi sáng, rõ nguồn gốc."},{"title":"Đổi trả dễ dàng","desc":"Không hài lòng, cửa hàng đổi hoặc hoàn tiền."}]}'),
 ('posts', 0, 70, '{}');

-- Thông tin cửa hàng hiển thị ở đầu/chân trang (nhóm Online/website).
INSERT OR IGNORE INTO settings(key, value, note) VALUES
 ('shop.tagline', 'Trái cây tươi', 'Khẩu hiệu dưới tên cửa hàng'),
 ('shop.zalo', '', 'Số Zalo nhận tin nhắn của khách'),
 ('shop.email', '', 'Email liên hệ hiển thị ở chân trang'),
 ('shop.address', '', 'Địa chỉ cửa hàng'),
 ('shop.hours', '', 'Giờ mở cửa'),
 ('shop.legal_name', '', 'Tên hộ kinh doanh'),
 ('shop.tax_code', '', 'Mã số thuế'),
 ('shop.legal_line', '', 'Dòng pháp lý cuối trang'),
 ('shop.facebook_url', '', 'Liên kết Facebook (https)'),
 ('shop.zalo_oa_url', '', 'Liên kết Zalo OA (https)');
