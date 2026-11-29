// Dữ liệu giả tiếng Việt cho concept — đơn vị tiền: VND nguyên; khối lượng: gram.
import type {FruitKind} from './art';
export type Product = {
  kind: FruitKind;
  slug: string; name: string; group: string; origin: string; pricePerKg: number;
  byWeight: boolean; stock: 'con' | 'sap-het' | 'het'; desc: string; badge?: string; unitLabel?: string; packPrice?: number;
};

export const GROUPS = ['Táo & Lê', 'Quả mọng', 'Cam quýt', 'Nhiệt đới', 'Nho'] as const;
export const GROUP_KIND: Record<string, FruitKind> = {'Táo & Lê': 'tao', 'Quả mọng': 'cherry', 'Cam quýt': 'cam', 'Nhiệt đới': 'xoai', 'Nho': 'nho-tim'};
export const ORIGINS = ['New Zealand', 'Mỹ', 'Việt Nam', 'Úc', 'Hàn Quốc'] as const;

export const PRODUCTS: Product[] = [
  {slug: 'tao-envy-new-zealand', kind: 'tao', name: 'Táo Envy New Zealand', group: 'Táo & Lê', origin: 'New Zealand', pricePerKg: 154000, byWeight: true, stock: 'con', badge: 'Bán chạy', desc: 'Táo Envy giòn, ngọt đậm và thơm nhẹ, ruột trắng ngà ít thâm. Nhập khẩu chính ngạch, tuyển chọn quả đều tay.'},
  {slug: 'cherry-my', kind: 'cherry', name: 'Cherry Mỹ', group: 'Quả mọng', origin: 'Mỹ', pricePerKg: 389000, byWeight: true, stock: 'sap-het', badge: 'Theo mùa', desc: 'Cherry đỏ sẫm, vỏ căng bóng, vị ngọt thanh đầu lưỡi. Bảo quản mát, ngon nhất trong 3 ngày.'},
  {slug: 'sau-rieng-ri6', kind: 'sau-rieng', name: 'Sầu riêng Ri6', group: 'Nhiệt đới', origin: 'Việt Nam', pricePerKg: 135000, byWeight: true, stock: 'con', badge: 'Mới về', desc: 'Sầu riêng Ri6 cơm vàng dày, hạt lép, béo ngậy. Chọn trái chín tới, cân theo ký thực tế khi bóc.'},
  {slug: 'buoi-dien', kind: 'buoi', name: 'Bưởi Diễn', group: 'Cam quýt', origin: 'Việt Nam', pricePerKg: 48000, byWeight: true, stock: 'con', desc: 'Bưởi Diễn Hà Nội múi hồng nhạt, ráo, ngọt thanh, ít đắng. Giao nguyên quả hoặc tách múi theo yêu cầu.'},
  {slug: 'cam-vinh', kind: 'cam', name: 'Cam Vinh', group: 'Cam quýt', origin: 'Việt Nam', pricePerKg: 52000, byWeight: true, stock: 'con', desc: 'Cam Vinh vỏ mỏng, mọng nước, vị ngọt đậm hậu chua nhẹ. Thích hợp ép nước.'},
  {slug: 'xoai-cat-hoa-loc', kind: 'xoai', name: 'Xoài cát Hoà Lộc', group: 'Nhiệt đới', origin: 'Việt Nam', pricePerKg: 95000, byWeight: true, stock: 'con', badge: 'Đặc sản', desc: 'Xoài cát Hoà Lộc thơm lừng, thịt dày mịn, ngọt lịm. Giao quả chín tới, ăn ngay hoặc để 1–2 ngày.'},
  {slug: 'nho-mau-don', kind: 'nho-xanh', name: 'Nho mẫu đơn', group: 'Nho', origin: 'Hàn Quốc', pricePerKg: 320000, byWeight: true, stock: 'con', badge: 'Cao cấp', desc: 'Nho mẫu đơn (Shine Muscat) xanh vàng, không hạt, ăn được cả vỏ, thơm mùi hoa nhài.'},
  {slug: 'le-nam-phi', kind: 'le', name: 'Lê Nam Phi', group: 'Táo & Lê', origin: 'Úc', pricePerKg: 82000, byWeight: true, stock: 'het', desc: 'Lê giòn mát, ngọt dịu, rất hợp để hầm hoặc ăn tươi. Tạm hết hàng, dự kiến về cuối tuần.'},
  {slug: 'viet-quat-my', kind: 'viet-quat', name: 'Việt quất Mỹ (hộp 125g)', group: 'Quả mọng', origin: 'Mỹ', pricePerKg: 0, byWeight: false, stock: 'con', unitLabel: 'hộp 125g', packPrice: 69000, desc: 'Việt quất hộp 125g, quả to đều, phủ phấn trắng tự nhiên, vị chua ngọt cân bằng.'},
  {slug: 'thanh-long-ruot-do', kind: 'thanh-long', name: 'Thanh long ruột đỏ', group: 'Nhiệt đới', origin: 'Việt Nam', pricePerKg: 58000, byWeight: true, stock: 'con', desc: 'Thanh long ruột đỏ Bình Thuận, thịt đỏ tươi, ngọt mát, nhiều chất chống oxy hoá.'},
  {slug: 'nho-den-uc', kind: 'nho-tim', name: 'Nho đen không hạt Úc', group: 'Nho', origin: 'Úc', pricePerKg: 168000, byWeight: true, stock: 'con', desc: 'Nho đen Úc không hạt, quả tròn căng, vị ngọt đậm, vỏ mỏng.'},
  {slug: 'tao-fuji-han', kind: 'tao', name: 'Táo Fuji Hàn Quốc', group: 'Táo & Lê', origin: 'Hàn Quốc', pricePerKg: 125000, byWeight: true, stock: 'con', desc: 'Táo Fuji quả to, giòn, ngọt đậm nhiều nước.'},
];
export const bySlug = (s: string) => PRODUCTS.find(p => p.slug === s) ?? PRODUCTS[0];

export const DISTRICTS = ['Ba Đình', 'Hoàn Kiếm', 'Tây Hồ', 'Long Biên', 'Cầu Giấy', 'Đống Đa', 'Hai Bà Trưng', 'Hoàng Mai', 'Thanh Xuân', 'Nam Từ Liêm', 'Bắc Từ Liêm', 'Hà Đông'];
export const SLOTS = [
  {v: '8-10', label: '08:00 – 10:00', note: 'Còn chỗ'},
  {v: '10-12', label: '10:00 – 12:00', note: 'Còn chỗ'},
  {v: '14-16', label: '14:00 – 16:00', note: 'Sắp đầy'},
  {v: '16-18', label: '16:00 – 18:00', note: 'Còn chỗ'},
  {v: '18-20', label: '18:00 – 20:00', note: 'Đã đầy'},
];

export const FREE_SHIP = 300000;
export const SHIP_FEE = 25000;
export const COD_LIMIT = 2000000;

export const vnd = (n: number) => `${new Intl.NumberFormat('vi-VN').format(Math.round(n))}đ`;
export const kg = (g: number) => (g >= 1000 ? `${g / 1000} kg`.replace('.', ',') : `${g} g`);
export const lineTotal = (p: Product, g: number) => (p.byWeight ? Math.round((p.pricePerKg * g) / 1000) : (p.packPrice ?? 0) * g);
export const priceLabel = (p: Product) => (p.byWeight ? `${vnd(p.pricePerKg)}/kg` : `${vnd(p.packPrice ?? 0)}/${p.unitLabel}`);

export type CartLine = {slug: string; grams: number};
export const CART: CartLine[] = [
  {slug: 'tao-envy-new-zealand', grams: 1500},
  {slug: 'cherry-my', grams: 500},
  {slug: 'viet-quat-my', grams: 2},
];

export const GIFTS = [
  {slug: 'gio-qua-an-nhien', kind: 'cam' as FruitKind, name: 'Giỏ quà An Nhiên', price: 690000, desc: 'Giỏ mây 6 loại trái cây theo mùa, phù hợp thăm hỏi, biếu tặng.', items: [['Táo Envy New Zealand', '1 kg'], ['Cam Vinh', '1 kg'], ['Nho mẫu đơn', '500 g'], ['Xoài cát Hoà Lộc', '1 kg'], ['Lê Nam Phi', '500 g'], ['Việt quất Mỹ', '1 hộp']]},
  {slug: 'hop-qua-tan-gia', kind: 'cherry' as FruitKind, name: 'Hộp quà Tân gia', price: 890000, desc: 'Hộp gỗ cao cấp, nho – cherry – táo nhập khẩu, kèm thiệp viết tay.', items: [['Cherry Mỹ', '500 g'], ['Nho đen không hạt Úc', '1 kg'], ['Táo Fuji Hàn Quốc', '1 kg'], ['Việt quất Mỹ', '2 hộp']]},
  {slug: 'gio-qua-suc-khoe', kind: 'buoi' as FruitKind, name: 'Giỏ quà Sức khoẻ', price: 520000, desc: 'Trái cây nhiều vitamin C và chất xơ, hợp tặng người lớn tuổi, người ốm.', items: [['Cam Vinh', '2 kg'], ['Bưởi Diễn', '1 quả'], ['Thanh long ruột đỏ', '1 kg']]},
  {slug: 'gio-qua-tet', kind: 'tao' as FruitKind, name: 'Giỏ quà Tết Đoàn viên', price: 1290000, desc: 'Set 8 loại quả cao cấp, đóng hộp sang trọng, giao đúng giờ.', items: [['Táo Envy New Zealand', '2 kg'], ['Nho mẫu đơn', '1 kg'], ['Cherry Mỹ', '500 g'], ['Xoài cát Hoà Lộc', '1 kg'], ['Sầu riêng Ri6', '1 kg']]},
];

export const ORDERS = [
  {code: 'RHH-241129-018', date: '29/11/2026', status: 'Đang giao', tone: 'info' as const, total: 612500, items: 3},
  {code: 'RHH-241122-007', date: '22/11/2026', status: 'Hoàn tất', tone: 'success' as const, total: 328000, items: 2},
  {code: 'RHH-241110-031', date: '10/11/2026', status: 'Hoàn tất', tone: 'success' as const, total: 904000, items: 5},
  {code: 'RHH-241102-012', date: '02/11/2026', status: 'Đã huỷ', tone: 'error' as const, total: 154000, items: 1},
];

export const POSTS: Record<string, {title: string; body: string[]}> = {
  'giao-hang': {title: 'Chính sách giao hàng', body: ['Rau Huy Hùng giao trong ngày tại 12 quận nội thành Hà Nội theo khung giờ khách chọn. Đơn đặt trước 16:00 được giao ngay trong ngày.', 'Đơn từ 300.000đ được miễn phí giao hàng. Đơn dưới mức này phụ thu 25.000đ.', 'Hàng cân theo ký được cân lại khi đóng gói; giá cuối cùng tính theo cân thực tế. Phần chênh lệch (nếu có) sẽ hiển thị rõ trong đơn hàng và chỉ chốt sau khi bạn đồng ý.']},
  'doi-tra': {title: 'Chính sách đổi trả', body: ['Nếu trái cây dập, hỏng hoặc không đúng mô tả, hãy báo cho cửa hàng trong vòng 2 giờ kể từ khi nhận hàng, kèm ảnh chụp.', 'Chúng tôi đổi sản phẩm mới hoặc hoàn tiền phần hàng lỗi — tuỳ bạn chọn. Hoàn tiền về đúng phương thức đã thanh toán trong 1–3 ngày làm việc.']},
  'bao-mat': {title: 'Chính sách bảo mật dữ liệu cá nhân', body: ['Chúng tôi thu thập họ tên, số điện thoại, địa chỉ và email chỉ để xử lý đơn hàng, chăm sóc khách hàng và tích điểm — theo Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân.', 'Bạn có quyền truy cập, chỉnh sửa, rút lại sự đồng ý và yêu cầu xoá dữ liệu bất cứ lúc nào trong mục Tài khoản.']},
};

export const NCC_ORDERS = [
  {code: 'PO-2611-014', date: '28/11/2026', due: '30/11/2026', status: 'Chờ xác nhận', tone: 'warning' as const, total: 18750000},
  {code: 'PO-2611-012', date: '25/11/2026', due: '27/11/2026', status: 'Đã xác nhận', tone: 'info' as const, total: 9240000},
  {code: 'PO-2611-009', date: '20/11/2026', due: '22/11/2026', status: 'Đã nhận hàng', tone: 'success' as const, total: 12600000},
];
export const NCC_LINES = [
  {name: 'Táo Envy New Zealand', qty: 120, unit: 'kg', price: 118000},
  {name: 'Cherry Mỹ', qty: 40, unit: 'kg', price: 310000},
  {name: 'Nho mẫu đơn', qty: 25, unit: 'kg', price: 250000},
];
