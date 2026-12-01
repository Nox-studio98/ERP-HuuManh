// Dữ liệu mẫu nhóm khách hàng: cửa hàng trái cây Hà Nội. Tiền VND nguyên, số lượng kg 3 chữ số.
export type Kh = {
  id: string; code: string; name: string; type: "retail" | "b2b"; group: string; phone: string; area: string;
  owner: string; sales: number; debt: number; overdue: number; last: string; points: number; status: "Đang hoạt động" | "Ngừng hoạt động" | "Đã ẩn danh";
  limit?: number; branches?: number;
};
export const KHACH: Kh[] = [
  { id: "k1", code: "KH-0007", name: "Nhà hàng Sen Hồ Tây", type: "b2b", group: "Sỉ cấp 1", phone: "0243 719 0xxx", area: "Tây Hồ", owner: "Phạm Văn Quý", sales: 148620000, debt: 6215000, overdue: 2140000, last: "28/11/2026", points: 0, status: "Đang hoạt động", limit: 30000000, branches: 3 },
  { id: "k2", code: "KH-0004", name: "Nhà hàng Hải Sản Biển Xanh", type: "b2b", group: "Sỉ cấp 1", phone: "0243 933 1xxx", area: "Cầu Giấy", owner: "Phạm Văn Quý", sales: 212480000, debt: 18450000, overdue: 18450000, last: "26/11/2026", points: 0, status: "Đang hoạt động", limit: 20000000, branches: 2 },
  { id: "k3", code: "KH-0011", name: "Quán cà phê Ban Mai", type: "b2b", group: "Sỉ cấp 2", phone: "0243 640 2xxx", area: "Đống Đa", owner: "Lê Minh Châu", sales: 38950000, debt: 0, overdue: 0, last: "29/11/2026", points: 0, status: "Đang hoạt động", limit: 8000000, branches: 1 },
  { id: "k4", code: "KH-0019", name: "Bếp ăn Trường MN Hoa Sen", type: "b2b", group: "Sỉ cấp 2", phone: "0243 556 7xxx", area: "Thanh Xuân", owner: "Lê Minh Châu", sales: 96300000, debt: 4120000, overdue: 0, last: "27/11/2026", points: 0, status: "Đang hoạt động", limit: 10000000, branches: 2 },
  { id: "k5", code: "KL-0132", name: "Nguyễn Thị Hương", type: "retail", group: "Khách thân thiết", phone: "0912 345 xxx", area: "Hoàn Kiếm", owner: "Chủ cửa hàng", sales: 18640000, debt: 0, overdue: 0, last: "29/11/2026", points: 842, status: "Đang hoạt động" },
  { id: "k6", code: "KL-0128", name: "Trần Quốc Bảo", type: "retail", group: "Khách lẻ", phone: "0987 654 xxx", area: "Ba Đình", owner: "Chủ cửa hàng", sales: 3420000, debt: 320000, overdue: 0, last: "27/11/2026", points: 96, status: "Đang hoạt động" },
  { id: "k7", code: "KL-0125", name: "Lê Thu Hà", type: "retail", group: "VIP chi tiêu cao", phone: "0903 112 xxx", area: "Tây Hồ", owner: "Chủ cửa hàng", sales: 41280000, debt: 0, overdue: 0, last: "30/11/2026", points: 2310, status: "Đang hoạt động" },
  { id: "k8", code: "KL-0119", name: "Đặng Minh Tuấn", type: "retail", group: "Khách lẻ", phone: "0966 220 xxx", area: "Cầu Giấy", owner: "Chủ cửa hàng", sales: 1980000, debt: 0, overdue: 0, last: "12/11/2026", points: 41, status: "Đang hoạt động" },
  { id: "k9", code: "KL-0112", name: "Vũ Ngọc Lan", type: "retail", group: "Khách thân thiết", phone: "0934 778 xxx", area: "Hai Bà Trưng", owner: "Chủ cửa hàng", sales: 9760000, debt: 0, overdue: 0, last: "25/11/2026", points: 405, status: "Đang hoạt động" },
  { id: "k10", code: "KH-0015", name: "Công ty Suất ăn Hà Thành", type: "b2b", group: "Sỉ cấp 1", phone: "0243 888 4xxx", area: "Long Biên", owner: "Phạm Văn Quý", sales: 176540000, debt: 9870000, overdue: 3560000, last: "28/11/2026", points: 0, status: "Đang hoạt động", limit: 25000000, branches: 4 },
  { id: "k11", code: "KL-0104", name: "Hoàng Thị Mai", type: "retail", group: "Khách lẻ", phone: "0977 505 xxx", area: "Đống Đa", owner: "Chủ cửa hàng", sales: 2150000, debt: 0, overdue: 0, last: "03/10/2026", points: 58, status: "Ngừng hoạt động" },
  { id: "k12", code: "KL-0098", name: "Khách đã xoá #98", type: "retail", group: "Khách lẻ", phone: "—", area: "—", owner: "Chủ cửa hàng", sales: 1240000, debt: 0, overdue: 0, last: "14/08/2026", points: 0, status: "Đã ẩn danh" },
  { id: "k13", code: "KH-0022", name: "Cơm văn phòng Bếp Nhà", type: "b2b", group: "Sỉ cấp 2", phone: "0243 777 9xxx", area: "Nam Từ Liêm", owner: "Lê Minh Châu", sales: 27410000, debt: 1850000, overdue: 0, last: "29/11/2026", points: 0, status: "Đang hoạt động", limit: 6000000, branches: 1 },
  { id: "k14", code: "KL-0091", name: "Phạm Quỳnh Anh", type: "retail", group: "Khách thân thiết", phone: "0913 090 xxx", area: "Hoàn Kiếm", owner: "Chủ cửa hàng", sales: 7320000, debt: 0, overdue: 0, last: "21/11/2026", points: 276, status: "Đang hoạt động" },
];
export const COUNT = { all: 1428, retail: 1391, b2b: 37 };

export const NHOM_OPTIONS = ["Khách lẻ", "Khách thân thiết", "VIP chi tiêu cao", "Sỉ cấp 1", "Sỉ cấp 2"];

export type Group = { id: string; name: string; scope: "Khách lẻ" | "Khách sỉ" | "Cả hai"; rule: string; auto: boolean; updated: string; members: number; price: string };
export const NHOM: Group[] = [
  { id: "g1", name: "Khách lẻ", scope: "Khách lẻ", rule: "Mặc định, không điều kiện", auto: false, updated: "01/06/2026", members: 1204, price: "Giá bán lẻ" },
  { id: "g2", name: "Khách thân thiết", scope: "Khách lẻ", rule: "Tổng bán ≥ 5.000.000 ₫ trong 12 tháng", auto: true, updated: "30/11/2026 02:00", members: 138, price: "Giảm 3%" },
  { id: "g3", name: "VIP chi tiêu cao", scope: "Khách lẻ", rule: "Tổng bán ≥ 20.000.000 ₫ trong 12 tháng", auto: true, updated: "30/11/2026 02:00", members: 49, price: "Giảm 5%" },
  { id: "g4", name: "Sỉ cấp 1", scope: "Khách sỉ", rule: "Gán tay; bảng giá Sỉ cấp 1", auto: false, updated: "12/09/2026", members: 14, price: "Bảng giá Sỉ 1" },
  { id: "g5", name: "Sỉ cấp 2", scope: "Khách sỉ", rule: "Gán tay; bảng giá Sỉ cấp 2", auto: false, updated: "12/09/2026", members: 23, price: "Bảng giá Sỉ 2" },
];

export type Branch = { code: string; name: string; recv: string; phone: string; addr: string; debt: number; overdue: number; orders: number };
export const CHI_NHANH: Branch[] = [
  { code: "KH-0007-CN01", name: "Sen Hồ Tây (cơ sở chính)", recv: "Chị Phạm Thu Trang", phone: "0912 220 xxx", addr: "18 Thuỵ Khuê, Tây Hồ, Hà Nội", debt: 2480000, overdue: 0, orders: 64 },
  { code: "KH-0007-CN02", name: "Sen Cầu Giấy", recv: "Anh Đỗ Văn Hải", phone: "0983 411 xxx", addr: "52 Trần Thái Tông, Cầu Giấy, Hà Nội", debt: 2140000, overdue: 2140000, orders: 41 },
  { code: "KH-0007-CN03", name: "Sen Ba Đình", recv: "Chị Ngô Thị Lệ", phone: "0905 330 xxx", addr: "7 Liễu Giai, Ba Đình, Hà Nội", debt: 1595000, overdue: 0, orders: 27 },
];
export type Inv = { code: string; branch: string; date: string; due: string; total: number; paid: number; left: number; late: number };
export const HOA_DON_NO: Inv[] = [
  { code: "HD000123", branch: "KH-0007-CN01", date: "22/11/2026", due: "07/12/2026", total: 1480000, paid: 0, left: 1480000, late: 0 },
  { code: "HD000131", branch: "KH-0007-CN01", date: "27/11/2026", due: "12/12/2026", total: 1000000, paid: 0, left: 1000000, late: 0 },
  { code: "HD000104", branch: "KH-0007-CN02", date: "28/10/2026", due: "12/11/2026", total: 2140000, paid: 0, left: 2140000, late: 18 },
  { code: "HD000127", branch: "KH-0007-CN03", date: "24/11/2026", due: "09/12/2026", total: 1595000, paid: 0, left: 1595000, late: 0 },
];
export type Line = { name: string; qty: string; price: number; vat: string; amount: number };
export const DONG_HANG: Line[] = [
  { name: "Táo Envy NZ", qty: "4,000 kg", price: 154000, vat: "5%", amount: 616000 },
  { name: "Cherry Mỹ", qty: "1,500 kg", price: 484000, vat: "5%", amount: 726000 },
  { name: "Cam Mỹ", qty: "3,000 kg", price: 86000, vat: "5%", amount: 258000 },
];
export type Ord = { code: string; date: string; channel: string; total: number; status: string; branch?: string };
export const DON_LE: Ord[] = [
  { code: "HD000131", date: "29/11/2026 18:42", channel: "Tại quầy", total: 1286000, status: "Hoàn tất" },
  { code: "HD000118", date: "23/11/2026 09:15", channel: "Website", total: 742000, status: "Hoàn tất" },
  { code: "HD000096", date: "15/11/2026 17:30", channel: "Tại quầy", total: 2158000, status: "Hoàn tất" },
  { code: "HD000071", date: "02/11/2026 10:05", channel: "Tại quầy", total: 538000, status: "Có trả hàng" },
];
export const DON_SI: Ord[] = [
  { code: "HD000131", date: "27/11/2026", channel: "Đơn sỉ", total: 1000000, status: "Còn nợ", branch: "CN01 Tây Hồ" },
  { code: "HD000127", date: "24/11/2026", channel: "Đơn sỉ", total: 1595000, status: "Còn nợ", branch: "CN03 Ba Đình" },
  { code: "HD000123", date: "22/11/2026", channel: "Đơn sỉ", total: 1480000, status: "Còn nợ", branch: "CN01 Tây Hồ" },
  { code: "HD000117", date: "19/11/2026", channel: "Đơn sỉ", total: 3280000, status: "Đã thu đủ", branch: "CN02 Cầu Giấy" },
  { code: "HD000109", date: "12/11/2026", channel: "Đơn sỉ", total: 4720000, status: "Đã thu đủ", branch: "CN01 Tây Hồ" },
];
export const SO_DIEM = [
  { date: "29/11/2026", why: "Mua HD000131 (1.286.000 ₫)", pts: 128, bal: 842 },
  { date: "23/11/2026", why: "Mua HD000118 (website)", pts: 74, bal: 714 },
  { date: "20/11/2026", why: "Đổi điểm giảm giá HD000104", pts: -200, bal: 640 },
  { date: "15/11/2026", why: "Mua HD000096", pts: 215, bal: 840 },
];
export const SO_NO_LE = [
  { date: "27/11/2026", why: "Bán nợ HD000127", inc: 320000, dec: 0, bal: 320000 },
];
export const SO_NO_SI = [
  { date: "27/11/2026", why: "Bán nợ HD000131 · CN01", inc: 1000000, dec: 0, bal: 6215000 },
  { date: "24/11/2026", why: "Bán nợ HD000127 · CN03", inc: 1595000, dec: 0, bal: 5215000 },
  { date: "22/11/2026", why: "Bán nợ HD000123 · CN01", inc: 1480000, dec: 0, bal: 3620000 },
  { date: "20/11/2026", why: "Phiếu thu PT000412 (chuyển khoản)", inc: 0, dec: 4000000, bal: 2140000 },
  { date: "28/10/2026", why: "Bán nợ HD000104 · CN02", inc: 2140000, dec: 0, bal: 6140000 },
];
export const MONTHS = [
  { m: "T6/2026", v: 9800000 }, { m: "T7/2026", v: 11250000 }, { m: "T8/2026", v: 10420000 }, { m: "T9/2026", v: 12600000 },
  { m: "T10/2026", v: 14880000 }, { m: "T11/2026", v: 16140000 },
];
export const TOP_HANG = [
  { name: "Sầu riêng Ri6", kg: "86,500 kg", v: 14186000 }, { name: "Cherry Mỹ", kg: "21,300 kg", v: 10309000 },
  { name: "Táo Envy NZ", kg: "58,200 kg", v: 8963000 }, { name: "Măng cụt", kg: "34,800 kg", v: 5046000 },
  { name: "Xoài cát Hoà Lộc", kg: "70,000 kg", v: 4410000 }, { name: "Cam Mỹ", kg: "42,000 kg", v: 3612000 },
];
export const THU = [
  { d: "Thứ Hai", v: 4 }, { d: "Thứ Ba", v: 2 }, { d: "Thứ Tư", v: 7 }, { d: "Thứ Năm", v: 3 }, { d: "Thứ Sáu", v: 9 }, { d: "Thứ Bảy", v: 14 }, { d: "Chủ nhật", v: 11 },
];
export const DUP = [
  { id: "d1", a: { code: "KL-0132", name: "Nguyễn Thị Hương", phone: "0912 345 xxx", orders: 38, points: 842, sales: 18640000, debt: 0, since: "03/2025", web: "Có (huong.nt@…)" },
    b: { code: "KL-0087", name: "Nguyen Thi Huong", phone: "0912 345 xxx", orders: 6, points: 120, sales: 2290000, debt: 0, since: "09/2025", web: "Không" }, why: "Trùng SĐT" },
  { id: "d2", a: { code: "KL-0125", name: "Lê Thu Hà", phone: "0903 112 xxx", orders: 52, points: 2310, sales: 41280000, debt: 0, since: "01/2025", web: "Có" },
    b: { code: "KL-0101", name: "Thu Hà (chợ Long Biên)", phone: "0903 112 xxx", orders: 3, points: 35, sales: 610000, debt: 0, since: "08/2026", web: "Không" }, why: "Trùng SĐT" },
  { id: "d3", a: { code: "KL-0128", name: "Trần Quốc Bảo", phone: "0987 654 xxx", orders: 11, points: 96, sales: 3420000, debt: 320000, since: "04/2026", web: "Không" },
    b: { code: "KL-0066", name: "Bảo Trần", phone: "0987 654 xxx", orders: 2, points: 10, sales: 380000, debt: 0, since: "02/2026", web: "Không" }, why: "Trùng SĐT" },
];
