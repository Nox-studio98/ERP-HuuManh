// Dữ liệu mẫu nhóm Bán lẻ (cửa hàng trái cây Hà Nội). Tiền: số nguyên VND. Số lượng: kg, 3 chữ số.
export const vnd = (n: number) => (n < 0 ? "-" : "") + Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " ₫";
export const num = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const kg = (v: number) => v.toFixed(3).replace(".", ",");

export type Product = { id: string; ma: string; ten: string; nhom: string; gia: number; ton: number; lo: string; hsd: number; ban: "kg" | "cái"; mau: "green" | "red" | "orange" | "yellow" | "purple" | "teal" | "pink" | "blue" };
export const products: Product[] = [
  { id: "p1", ma: "TAO-ENVY", ten: "Táo Envy NZ", nhom: "Táo – Lê", gia: 154000, ton: 38.4, lo: "L2611-02", hsd: 9, ban: "kg", mau: "red" },
  { id: "p2", ma: "CHERRY-MY", ten: "Cherry Mỹ", nhom: "Nhập khẩu", gia: 484000, ton: 6.2, lo: "L2611-05", hsd: 2, ban: "kg", mau: "pink" },
  { id: "p3", ma: "CAM-MY", ten: "Cam Mỹ", nhom: "Cam – Quýt", gia: 86000, ton: 52.0, lo: "L2611-01", hsd: 12, ban: "kg", mau: "orange" },
  { id: "p4", ma: "XOAI-HL", ten: "Xoài cát Hoà Lộc", nhom: "Nội địa", gia: 63000, ton: 24.7, lo: "L2611-07", hsd: 4, ban: "kg", mau: "yellow" },
  { id: "p5", ma: "SR-RI6", ten: "Sầu riêng Ri6", nhom: "Nội địa", gia: 164000, ton: 15.3, lo: "L2611-04", hsd: 3, ban: "kg", mau: "yellow" },
  { id: "p6", ma: "MANG-CUT", ten: "Măng cụt", nhom: "Nội địa", gia: 145000, ton: 0, lo: "L2611-06", hsd: 5, ban: "kg", mau: "purple" },
  { id: "p7", ma: "NHO-MY", ten: "Nho đỏ không hạt Mỹ", nhom: "Nhập khẩu", gia: 189000, ton: 18.9, lo: "L2611-08", hsd: 7, ban: "kg", mau: "purple" },
  { id: "p8", ma: "LE-NASHI", ten: "Lê Nashi Hàn Quốc", nhom: "Táo – Lê", gia: 129000, ton: 21.0, lo: "L2611-03", hsd: 10, ban: "kg", mau: "green" },
  { id: "p9", ma: "THANH-LONG", ten: "Thanh long ruột đỏ", nhom: "Nội địa", gia: 42000, ton: 33.5, lo: "L2611-09", hsd: 6, ban: "kg", mau: "pink" },
  { id: "p10", ma: "DUA-HAU", ten: "Dưa hấu không hạt", nhom: "Nội địa", gia: 28000, ton: 80.0, lo: "L2611-10", hsd: 8, ban: "kg", mau: "teal" },
  { id: "p11", ma: "HOP-QUA", ten: "Hộp đựng trái cây 1kg", nhom: "Phụ kiện", gia: 6000, ton: 200, lo: "—", hsd: 999, ban: "cái", mau: "blue" },
  { id: "p12", ma: "KIWI-VANG", ten: "Kiwi vàng Zespri", nhom: "Nhập khẩu", gia: 175000, ton: 9.8, lo: "L2611-11", hsd: 5, ban: "kg", mau: "green" },
];
export const nhomHang = ["Tất cả", "Táo – Lê", "Cam – Quýt", "Nhập khẩu", "Nội địa", "Phụ kiện"];

export type Line = { stt: number; ma: string; ten: string; lo: string; hsd: number; sl: number; gia: number; giamPct?: number; giamTien?: number; ghiChu?: string };
export const lineTotal = (l: Line) => {
  const raw = Math.round(l.sl * l.gia);
  const g = l.giamPct ? Math.round(raw * l.giamPct / 100) : l.giamTien ?? 0;
  return raw - g;
};
export const gioHang: Line[] = [
  { stt: 1, ma: "TAO-ENVY", ten: "Táo Envy NZ", lo: "L2611-02", hsd: 9, sl: 1.25, gia: 154000 },
  { stt: 2, ma: "CHERRY-MY", ten: "Cherry Mỹ", lo: "L2611-05", hsd: 2, sl: 0.5, gia: 484000, ghiChu: "Chọn quả to" },
  { stt: 3, ma: "CAM-MY", ten: "Cam Mỹ", lo: "L2611-01", hsd: 12, sl: 2, gia: 86000, giamPct: 10 },
  { stt: 4, ma: "XOAI-HL", ten: "Xoài cát Hoà Lộc", lo: "L2611-07", hsd: 4, sl: 1.5, gia: 63000 },
];
export const tienHang = gioHang.reduce((s, l) => s + lineTotal(l), 0); // 683.800
export const kmTuDong = 30000;
export const canTra = tienHang - kmTuDong; // 653.800

export const tabsHoaDon = [
  { id: "HD000124", dong: 4, tong: canTra },
  { id: "HD000125", dong: 2, tong: 330000 },
  { id: "HD000126", dong: 0, tong: 0 },
];

export const khachMau = { ma: "KH-0412", ten: "Chị Hương", sdt: "0912 345 678", diem: 120, nhom: "Khách thân thiết", no: 0, han: 2000000 };
export const nguoiBan = ["Hải", "Lan", "Minh"];

// Hoá đơn (danh sách)
export type Invoice = { ma: string; gio: string; khach: string; kenh: string; nguoiBan: string; thuNgan: string; tienHang: number; giam: number; canTra: number; daTra: number; pttt: string; tt: "Hoàn thành" | "Đã huỷ" | "Đã điều chỉnh" | "Trả một phần" | "Còn nợ" | "Đang giao"; ca: string; khoa?: boolean };
export const hoaDon: Invoice[] = [
  { ma: "HD000123", gio: "30/11/2026 09:42", khach: "Chị Hương (KH-0412)", kenh: "Tại quầy", nguoiBan: "Hải", thuNgan: "Lan", tienHang: 683800, giam: 30000, canTra: 653800, daTra: 653800, pttt: "Tiền mặt", tt: "Hoàn thành", ca: "Ca sáng 30/11" },
  { ma: "HD000122", gio: "30/11/2026 09:15", khach: "Khách lẻ", kenh: "Tại quầy", nguoiBan: "Hải", thuNgan: "Lan", tienHang: 154000, giam: 0, canTra: 154000, daTra: 154000, pttt: "Chuyển khoản", tt: "Hoàn thành", ca: "Ca sáng 30/11" },
  { ma: "HD000121", gio: "30/11/2026 08:58", khach: "Anh Dũng (KH-0188)", kenh: "Giao hàng", nguoiBan: "Minh", thuNgan: "Lan", tienHang: 1210000, giam: 60000, canTra: 1150000, daTra: 300000, pttt: "Tiền mặt + Ghi nợ", tt: "Còn nợ", ca: "Ca sáng 30/11" },
  { ma: "HD000120", gio: "30/11/2026 08:31", khach: "Khách lẻ", kenh: "Tại quầy", nguoiBan: "Hải", thuNgan: "Lan", tienHang: 302000, giam: 0, canTra: 302000, daTra: 302000, pttt: "Tiền mặt", tt: "Trả một phần", ca: "Ca sáng 30/11" },
  { ma: "HD000119", gio: "29/11/2026 19:47", khach: "Cô Thuỷ (KH-0231)", kenh: "Tại quầy", nguoiBan: "Minh", thuNgan: "Minh", tienHang: 968000, giam: 0, canTra: 968000, daTra: 968000, pttt: "Thẻ", tt: "Hoàn thành", ca: "Ca tối 29/11" },
  { ma: "HD000118", gio: "29/11/2026 18:20", khach: "Khách lẻ", kenh: "Tại quầy", nguoiBan: "Minh", thuNgan: "Minh", tienHang: 215000, giam: 0, canTra: 215000, daTra: 215000, pttt: "Tiền mặt", tt: "Đã huỷ", ca: "Ca tối 29/11" },
  { ma: "HD000117", gio: "29/11/2026 17:05", khach: "Chị Mai (KH-0305)", kenh: "Online", nguoiBan: "Hải", thuNgan: "Minh", tienHang: 726000, giam: 36000, canTra: 690000, daTra: 690000, pttt: "VietQR", tt: "Đang giao", ca: "Ca tối 29/11" },
  { ma: "HD000116", gio: "28/11/2026 20:11", khach: "Khách lẻ", kenh: "Tại quầy", nguoiBan: "Lan", thuNgan: "Lan", tienHang: 430000, giam: 0, canTra: 430000, daTra: 430000, pttt: "Tiền mặt", tt: "Đã điều chỉnh", ca: "Ca tối 28/11", khoa: true },
  { ma: "HD000115", gio: "28/11/2026 16:40", khach: "Anh Tùng (KH-0077)", kenh: "Tại quầy", nguoiBan: "Lan", thuNgan: "Lan", tienHang: 1584000, giam: 84000, canTra: 1500000, daTra: 1500000, pttt: "Chuyển khoản", tt: "Hoàn thành", ca: "Ca tối 28/11", khoa: true },
];
export const tongHoaDon = {
  tienHang: hoaDon.reduce((s, i) => s + i.tienHang, 0),
  giam: hoaDon.reduce((s, i) => s + i.giam, 0),
  canTra: hoaDon.reduce((s, i) => s + i.canTra, 0),
  daTra: hoaDon.reduce((s, i) => s + i.daTra, 0),
};

export const menhGia = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000];
export const phieuQuy = [
  { ma: "PT000341", gio: "30/11/2026 09:42", loai: "Thu tiền khách trả", doiTuong: "Chị Hương (KH-0412)", nguoi: "Lan", quy: "Tiền mặt", thu: 653800, chi: 0, soDu: 18453800, tt: "Đã thanh toán" },
  { ma: "PC000212", gio: "30/11/2026 09:20", loai: "Chi lặt vặt", doiTuong: "Mua túi nilon", nguoi: "Lan", quy: "Tiền mặt", thu: 0, chi: 120000, soDu: 17800000, tt: "Đã thanh toán" },
  { ma: "PT000340", gio: "30/11/2026 09:15", loai: "Thu tiền khách trả", doiTuong: "Khách lẻ", nguoi: "Lan", quy: "Ngân hàng", thu: 154000, chi: 0, soDu: 17920000, tt: "Đã thanh toán" },
  { ma: "PC000211", gio: "30/11/2026 08:40", loai: "Chi trả nhà cung cấp", doiTuong: "Vựa Hoà Lộc", nguoi: "Hải", quy: "Tiền mặt", thu: 0, chi: 4200000, soDu: 17766000, tt: "Chờ duyệt" },
  { ma: "CQ000009", gio: "30/11/2026 08:05", loai: "Chuyển quỹ", doiTuong: "Tiền mặt → Ngân hàng", nguoi: "Hải", quy: "Tiền mặt", thu: 0, chi: 3000000, soDu: 21966000, tt: "Đã thanh toán" },
  { ma: "PT000339", gio: "29/11/2026 21:10", loai: "Thu tiền khách trả", doiTuong: "Anh Dũng (KH-0188)", nguoi: "Minh", quy: "Tiền mặt", thu: 500000, chi: 0, soDu: 24966000, tt: "Đã đảo" },
  { ma: "PC000210", gio: "29/11/2026 20:30", loai: "Chi điện nước", doiTuong: "Tiền điện tháng 11", nguoi: "Minh", quy: "Ngân hàng", thu: 0, chi: 2350000, soDu: 24466000, tt: "Đã thanh toán" },
];
