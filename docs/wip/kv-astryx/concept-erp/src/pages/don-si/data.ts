// Dữ liệu mẫu nhóm Bán sỉ. Tiền: số nguyên VND. Số lượng: milli (1 kg = 1000).
export const vnd = (n: number) => (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("vi-VN") + " ₫";
export const kg = (milli: number) => (milli / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export type Hang = { ma: string; ten: string; dvt: string; gia: number; thue: number; ton: number; giaTruoc?: number; ngayTruoc?: string };
export const HANG: Hang[] = [
  { ma: "TAO-ENVY", ten: "Táo Envy NZ", dvt: "kg", gia: 154000, thue: 5, ton: 182500, giaTruoc: 148000, ngayTruoc: "25/11" },
  { ma: "CAM-MY", ten: "Cam Mỹ", dvt: "kg", gia: 86000, thue: 5, ton: 96000, giaTruoc: 86000, ngayTruoc: "25/11" },
  { ma: "XOAI-HL", ten: "Xoài cát Hoà Lộc", dvt: "kg", gia: 63000, thue: 5, ton: 41200, giaTruoc: 60000, ngayTruoc: "27/11" },
  { ma: "CHERRY-MY", ten: "Cherry Mỹ", dvt: "kg", gia: 484000, thue: 5, ton: 12400 },
  { ma: "SR-RI6", ten: "Sầu riêng Ri6", dvt: "kg", gia: 164000, thue: 5, ton: 38000 },
  { ma: "MANG-CUT", ten: "Măng cụt", dvt: "kg", gia: 145000, thue: 5, ton: 9800 },
  { ma: "NUOC-CAM", ten: "Nước ép cam chai 330ml", dvt: "chai", gia: 25000, thue: 8, ton: 240000 },
];
export const hang = (ma: string) => HANG.find((h) => h.ma === ma)!;

export type Dong = { ma: string; sl: number; gia?: number; thue?: number; slGiao?: number };
export const tinhDong = (d: Dong) => {
  const h = hang(d.ma);
  const gia = d.gia ?? h.gia;
  const thue = d.thue ?? h.thue;
  const sl = d.slGiao ?? d.sl;
  const tien = Math.round((sl * gia) / 1000);
  const tienThue = Math.round((tien * thue) / 100);
  return { h, gia, thue, tien, tienThue, tong: tien + tienThue };
};
export const tongDon = (ls: Dong[]) => {
  let tien = 0, thue = 0;
  ls.forEach((d) => { const t = tinhDong(d); tien += t.tien; thue += t.tienThue; });
  return { tien, thue, tong: tien + thue };
};

export const KHACH = {
  ma: "KH-0007", ten: "Nhà hàng Sen Hồ Tây", mst: "0109876543", hanMuc: 30000000, duNo: 6215000, nguoiPhuTrach: "Lan (kinh doanh)",
  cn: [
    { ma: "KH-0007-CN01", ten: "CN01 Quảng An", dc: "28 Đặng Thai Mai, Tây Hồ", nguoiNhan: "Anh Tuấn · 0912 345 678", no: 3180000 },
    { ma: "KH-0007-CN02", ten: "CN02 Lạc Long Quân", dc: "112 Lạc Long Quân, Tây Hồ", nguoiNhan: "Chị Hạnh · 0903 222 118", no: 1835000 },
    { ma: "KH-0007-CN03", ten: "CN03 Trần Thái Tông", dc: "45 Trần Thái Tông, Cầu Giấy", nguoiNhan: "Anh Đạt · 0987 650 321", no: 1200000 },
  ],
};
export const KHACH_KHAC = [
  { ma: "KH-0003", ten: "Chuỗi cà phê Góc Phố", cn: 4, no: 41800000, hanMuc: 40000000 },
  { ma: "KH-0015", ten: "Trường MN Hoa Sen", cn: 1, no: 2460000, hanMuc: 10000000 },
];

export type TT = "moi" | "xac-nhan" | "dang-soan" | "dang-giao" | "da-giao" | "huy" | "cho-hang";
export const TT_NHAN: Record<TT, string> = { moi: "Mới", "xac-nhan": "Đã xác nhận", "dang-soan": "Đang soạn", "dang-giao": "Đang giao", "da-giao": "Đã giao", huy: "Đã huỷ", "cho-hang": "Chờ hàng về" };
export const TT_BIEN: Record<TT, "neutral" | "info" | "warning" | "success" | "error"> = { moi: "neutral", "xac-nhan": "info", "dang-soan": "warning", "dang-giao": "warning", "da-giao": "success", huy: "error", "cho-hang": "error" };

export type Don = {
  id: string; khach: string; khachMa: string; cn: string; cnMa: string; ngayGiao: string; gio: string; tt: TT;
  lines: Dong[]; daThu: number; hd?: string; hanNo?: string; quaHan?: number; nguoi: string; ghi?: string;
};
const L1: Dong[] = [{ ma: "TAO-ENVY", sl: 20000 }, { ma: "CAM-MY", sl: 30000 }, { ma: "XOAI-HL", sl: 15000 }, { ma: "NUOC-CAM", sl: 24 * 1000 }];
const L2: Dong[] = [{ ma: "CAM-MY", sl: 25000 }, { ma: "XOAI-HL", sl: 20000 }, { ma: "MANG-CUT", sl: 6000 }];
const L3: Dong[] = [{ ma: "TAO-ENVY", sl: 12000 }, { ma: "CHERRY-MY", sl: 3000 }, { ma: "NUOC-CAM", sl: 36 * 1000 }];
const L4: Dong[] = [{ ma: "CAM-MY", sl: 40000 }, { ma: "TAO-ENVY", sl: 18000 }];
const L5: Dong[] = [{ ma: "XOAI-HL", sl: 30000 }, { ma: "SR-RI6", sl: 8000 }, { ma: "CAM-MY", sl: 20000 }];
const L6: Dong[] = [{ ma: "TAO-ENVY", sl: 10000, slGiao: 10350 }, { ma: "CAM-MY", sl: 15000 }];
export const DON: Don[] = [
  { id: "DS-20261130-0012", khach: "Nhà hàng Sen Hồ Tây", khachMa: "KH-0007", cn: "CN01 Quảng An", cnMa: "KH-0007-CN01", ngayGiao: "01/12/2026", gio: "06:00–08:00", tt: "xac-nhan", lines: L1, daThu: 0, nguoi: "Lan", ghi: "Giao cổng sau, gọi anh Tuấn trước 15 phút" },
  { id: "DS-20261130-0011", khach: "Nhà hàng Sen Hồ Tây", khachMa: "KH-0007", cn: "CN02 Lạc Long Quân", cnMa: "KH-0007-CN02", ngayGiao: "01/12/2026", gio: "06:00–08:00", tt: "dang-soan", lines: L2, daThu: 0, nguoi: "Lan" },
  { id: "DS-20261130-0010", khach: "Nhà hàng Sen Hồ Tây", khachMa: "KH-0007", cn: "CN03 Trần Thái Tông", cnMa: "KH-0007-CN03", ngayGiao: "01/12/2026", gio: "08:00–10:00", tt: "moi", lines: L3, daThu: 0, nguoi: "Lan" },
  { id: "DS-20261129-0009", khach: "Chuỗi cà phê Góc Phố", khachMa: "KH-0003", cn: "Quán Hàng Bột", cnMa: "KH-0003-CN02", ngayGiao: "30/11/2026", gio: "14:00–16:00", tt: "cho-hang", lines: L4, daThu: 0, nguoi: "Hoà", ghi: "Bị chặn công nợ: vượt hạn mức 1.800.000 ₫" },
  { id: "DS-20261128-0007", khach: "Trường MN Hoa Sen", khachMa: "KH-0015", cn: "Cơ sở chính", cnMa: "KH-0015-CN01", ngayGiao: "29/11/2026", gio: "06:00–08:00", tt: "dang-giao", lines: L5, daThu: 0, nguoi: "Hoà" },
  { id: "DS-20261127-0005", khach: "Nhà hàng Sen Hồ Tây", khachMa: "KH-0007", cn: "CN01 Quảng An", cnMa: "KH-0007-CN01", ngayGiao: "28/11/2026", gio: "06:00–08:00", tt: "da-giao", lines: L6, daThu: 1000000, hd: "HD000123", hanNo: "12/12/2026", nguoi: "Lan" },
  { id: "DS-20261120-0003", khach: "Nhà hàng Sen Hồ Tây", khachMa: "KH-0007", cn: "CN02 Lạc Long Quân", cnMa: "KH-0007-CN02", ngayGiao: "21/11/2026", gio: "06:00–08:00", tt: "da-giao", lines: L2, daThu: 2659000, hd: "HD000118", hanNo: "05/12/2026", quaHan: 0, nguoi: "Lan" },
  { id: "DS-20261115-0004", khach: "Nhà hàng Sen Hồ Tây", khachMa: "KH-0007", cn: "CN03 Trần Thái Tông", cnMa: "KH-0007-CN03", ngayGiao: "15/11/2026", gio: "08:00–10:00", tt: "da-giao", lines: L3, daThu: 3237000, hd: "HD000109", hanNo: "29/11/2026", quaHan: 1, nguoi: "Lan" },
  { id: "DS-20261110-0002", khach: "Chuỗi cà phê Góc Phố", khachMa: "KH-0003", cn: "Quán Kim Mã", cnMa: "KH-0003-CN01", ngayGiao: "11/11/2026", gio: "14:00–16:00", tt: "da-giao", lines: L4, daThu: 0, hd: "HD000104", hanNo: "25/11/2026", quaHan: 5, nguoi: "Hoà" },
  { id: "DS-20261105-0001", khach: "Trường MN Hoa Sen", khachMa: "KH-0015", cn: "Cơ sở chính", cnMa: "KH-0015-CN01", ngayGiao: "06/11/2026", gio: "06:00–08:00", tt: "huy", lines: L5, daThu: 0, nguoi: "Hoà" },
];
export const tongDonId = (d: Don) => tongDon(d.lines).tong;

export const HOA_DON = [
  { so: "HD000123", don: "DS-20261127-0005", cn: "CN01 Quảng An", ngay: "28/11/2026", han: "12/12/2026", dienTu: "Đã phát hành", quaHan: 0 },
  { so: "HD000118", don: "DS-20261120-0003", cn: "CN02 Lạc Long Quân", ngay: "21/11/2026", han: "05/12/2026", dienTu: "Đã phát hành", quaHan: 0 },
  { so: "HD000109", don: "DS-20261115-0004", cn: "CN03 Trần Thái Tông", ngay: "15/11/2026", han: "29/11/2026", dienTu: "Lỗi gửi thuế", quaHan: 1 },
];
export const L2_MAU: Dong[] = [{ ma: "CAM-MY", sl: 25000 }, { ma: "XOAI-HL", sl: 20000 }, { ma: "MANG-CUT", sl: 6000 }];
// Hoá đơn còn nợ của KH-0007, gom theo chi nhánh (tổng = dư nợ chung 6.215.000)
export const NO_HD = [
  { so: "HD000111", cn: "CN01 Quảng An", ngay: "22/11/2026", han: "06/12/2026", no: 1151905, qua: 0 },
  { so: "HD000123", cn: "CN01 Quảng An", ngay: "28/11/2026", han: "12/12/2026", no: 2028095, qua: 0 },
  { so: "HD000118", cn: "CN02 Lạc Long Quân", ngay: "21/11/2026", han: "05/12/2026", no: 1835000, qua: 0 },
  { so: "HD000109", cn: "CN03 Trần Thái Tông", ngay: "15/11/2026", han: "29/11/2026", no: 1200000, qua: 1 },
];
