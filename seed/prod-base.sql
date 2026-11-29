-- Danh mục BẮT BUỘC cho production (không phải dữ liệu mẫu): cửa hàng, vị trí kho, tài khoản hệ thống,
-- quỹ, khoản mục thu chi, nhóm khách, bảng giá, nhóm hàng, ngày lễ. Không có sản phẩm, khách, NCC, giá, nhân viên.
-- Chạy sau migrations (job CI deploy-production). INSERT OR IGNORE + id tường minh nên chạy lại an toàn,
-- và KHÔNG ghi đè khi chủ đã sửa tên/địa chỉ trên màn hình.
PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO stores (id, code, name, address, active)
VALUES (1, 'CH1', 'Rau Huy Hùng - Cửa hàng 1', NULL, 1);


INSERT OR IGNORE INTO locations (id, store_id, code, name, sellable) VALUES
  (1, 1, 'QUAY',    'Quầy',                    1),
  (2, 1, 'KHOLANH', 'Kho lạnh',                1),
  (3, 1, 'HONG',    'Khu hàng hỏng/chờ huỷ',   0);


INSERT OR IGNORE INTO users (id, username, full_name, pass_hash, role, store_id, active)
VALUES (1, 'system', 'Hệ thống', '!disabled', 'owner', 1, 0);


INSERT OR IGNORE INTO funds (id, store_id, code, name, type, active) VALUES
  (1, 1, 'TM-CH1',     'Tiền mặt tại cửa hàng 1',       'cash',                 1),
  (2, 1, 'NH-01',      'Tài khoản ngân hàng chính',     'bank',                 1),
  (3, 1, 'VI-01',      'Ví điện tử',                    'ewallet',              1),
  (4, 1, 'COD-01',     'Đối soát COD (giao hàng thu hộ)', 'cod_clearing',       1),
  (5, 1, 'SAN-FRESCO', 'Đối soát sàn Fresco',           'marketplace_clearing', 1);


INSERT OR IGNORE INTO cash_categories (id, code, name, direction, pnl_line) VALUES
  (1,  'BAN_HANG',  'Doanh thu bán hàng',        'in',  'revenue'),
  (2,  'TIEN_HANG', 'Tiền hàng nhập',            'out', 'cogs'),
  (3,  'MAT_BANG',  'Tiền mặt bằng',             'out', 'opex'),
  (4,  'DIEN_NUOC', 'Tiền điện, nước',           'out', 'opex'),
  (5,  'VAN_CHUYEN','Vận chuyển',                'out', 'opex'),
  (6,  'BAO_BI',    'Bao bì, túi, hộp',          'out', 'opex'),
  (7,  'KHAC',      'Chi phí khác',              'out', 'opex'),
  (8,  'LUONG',     'Lương nhân viên',           'out', 'payroll'),
  (9,  'HAO_HUT',   'Hao hụt, huỷ hàng',         'out', 'shrinkage'),
  (10, 'THU_KHAC',  'Thu khác',                  'in',  'other');


INSERT OR IGNORE INTO customer_groups (id, code, name) VALUES
  (1, 'le',         'Khách lẻ'),
  (2, 'than_thiet', 'Khách thân thiết'),
  (3, 'si_1',       'Sỉ cấp 1'),
  (4, 'si_2',       'Sỉ cấp 2');


INSERT OR IGNORE INTO price_lists (id, name, channel, customer_group_id, kind, priority, active) VALUES
  (1, 'Giá chung',   'all',    NULL, 'base',  0,  1),
  (2, 'Giá online',  'online', NULL, 'base',  5,  1),
  (3, 'Sỉ cấp 1',    'b2b',    3,    'group', 20, 1),
  (4, 'Sỉ cấp 2',    'b2b',    4,    'group', 20, 1);


INSERT OR IGNORE INTO product_groups (id, name, target_margin_bp) VALUES
  (1, 'Trái cây nhập khẩu', 3500),
  (2, 'Trái cây nội địa',   3000),
  (3, 'Giỏ quà',            4000),
  (4, 'Hàng đóng gói',      2500);


INSERT OR IGNORE INTO holidays (day, name, multiplier_bp, paid_off) VALUES
  ('2026-01-01', 'Tết Dương lịch', 30000, 1),
  ('2026-02-16', 'Tết Nguyên Đán (ngày 1)', 30000, 1),
  ('2026-02-17', 'Tết Nguyên Đán (ngày 2)', 30000, 1),
  ('2026-02-18', 'Tết Nguyên Đán (ngày 3)', 30000, 1),
  ('2026-02-19', 'Tết Nguyên Đán (ngày 4)', 30000, 1),
  ('2026-02-20', 'Tết Nguyên Đán (ngày 5)', 30000, 1),
  ('2026-04-26', 'Giỗ Tổ Hùng Vương', 30000, 1),
  ('2026-04-30', 'Giải phóng miền Nam', 30000, 1),
  ('2026-05-01', 'Quốc tế Lao động', 30000, 1),
  ('2026-09-01', 'Quốc khánh (ngày nghỉ liền kề)', 30000, 1),
  ('2026-09-02', 'Quốc khánh', 30000, 1),
  ('2027-01-01', 'Tết Dương lịch', 30000, 1),
  ('2027-02-05', 'Tết Nguyên Đán (ngày 1)', 30000, 1),
  ('2027-02-06', 'Tết Nguyên Đán (ngày 2)', 30000, 1),
  ('2027-02-07', 'Tết Nguyên Đán (ngày 3)', 30000, 1),
  ('2027-02-08', 'Tết Nguyên Đán (ngày 4)', 30000, 1),
  ('2027-02-09', 'Tết Nguyên Đán (ngày 5)', 30000, 1),
  ('2027-04-16', 'Giỗ Tổ Hùng Vương', 30000, 1),
  ('2027-04-30', 'Giải phóng miền Nam', 30000, 1),
  ('2027-05-01', 'Quốc tế Lao động', 30000, 1),
  ('2027-09-01', 'Quốc khánh (ngày nghỉ liền kề)', 30000, 1),
  ('2027-09-02', 'Quốc khánh', 30000, 1);

