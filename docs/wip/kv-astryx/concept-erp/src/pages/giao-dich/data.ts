// Dữ liệu mẫu nhóm Giao dịch & NCC (cửa hàng trái cây Hà Nội). Tiền VND nguyên, số lượng kg.
export const vnd = (n: number) => n.toLocaleString("vi-VN") + " ₫";
export const kg = (n: number) => n.toLocaleString("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export type Phieu = {
  id: string; ngay: string; ncc: string; soHd: string; tienHang: number; giam: number; chiPhi: number; vat: number;
  canTra: number; daTra: number; conNo: number; tt: "Nháp" | "Chờ duyệt" | "Đã ghi sổ" | "Đã huỷ"; tamTinh: boolean; nguoi: string;
};
export const PHIEU: Phieu[] = [
  { id: "PN-20261130-0004", ngay: "30/11/2026 08:42", ncc: "Nông sản Đà Lạt – anh Tùng", soHd: "0001284", tienHang: 18_600_000, giam: 0, chiPhi: 400_000, vat: 0, canTra: 19_000_000, daTra: 0, conNo: 19_000_000, tt: "Đã ghi sổ", tamTinh: false, nguoi: "Thu Hà" },
  { id: "PN-20261130-0003", ngay: "30/11/2026 07:15", ncc: "Đại lý Cherry Mỹ – chị Hạnh", soHd: "—", tienHang: 29_040_000, giam: 500_000, chiPhi: 0, vat: 0, canTra: 28_540_000, daTra: 10_000_000, conNo: 18_540_000, tt: "Đã ghi sổ", tamTinh: true, nguoi: "Thu Hà" },
  { id: "PN-20261129-0007", ngay: "29/11/2026 16:30", ncc: "Vựa trái cây Long Biên", soHd: "HD-5521", tienHang: 7_480_000, giam: 0, chiPhi: 0, vat: 598_400, canTra: 8_078_400, daTra: 8_078_400, conNo: 0, tt: "Đã ghi sổ", tamTinh: false, nguoi: "Minh Đức" },
  { id: "PN-20261129-0005", ngay: "29/11/2026 10:05", ncc: "Vườn Hoà Lộc – chú Sáu", soHd: "—", tienHang: 12_600_000, giam: 0, chiPhi: 250_000, vat: 0, canTra: 12_850_000, daTra: 0, conNo: 12_850_000, tt: "Chờ duyệt", tamTinh: false, nguoi: "Minh Đức" },
  { id: "PN-20261128-0003", ngay: "28/11/2026 14:20", ncc: "Kho nhập khẩu Gia Lâm", soHd: "GL-90417", tienHang: 15_400_000, giam: 0, chiPhi: 0, vat: 1_232_000, canTra: 16_632_000, daTra: 6_632_000, conNo: 10_000_000, tt: "Đã ghi sổ", tamTinh: false, nguoi: "Thu Hà" },
  { id: "PN-20261128-0001", ngay: "28/11/2026 09:00", ncc: "Vườn cam Cao Phong", soHd: "—", tienHang: 8_600_000, giam: 0, chiPhi: 0, vat: 0, canTra: 8_600_000, daTra: 0, conNo: 8_600_000, tt: "Nháp", tamTinh: false, nguoi: "Thu Hà" },
];

export type Ncc = {
  id: string; ten: string; nhom: string; sdt: string; mst: string; han: number; no: number; quaHan: number; tongMua: number; lanCuoi: string; cong: "Chưa mời" | "Đã mời" | "Hoạt động"; ngung?: boolean;
};
export const NCC: Ncc[] = [
  { id: "NCC-20260918-0001", ten: "Nông sản Đà Lạt – anh Tùng", nhom: "Rau củ Đà Lạt", sdt: "0903 118 245", mst: "0312345678", han: 7, no: 41_200_000, quaHan: 19_000_000, tongMua: 186_400_000, lanCuoi: "30/11/2026", cong: "Hoạt động" },
  { id: "NCC-20260918-0002", ten: "Vựa trái cây Long Biên", nhom: "Chợ đầu mối", sdt: "0912 556 031", mst: "0108765432", han: 3, no: 0, quaHan: 0, tongMua: 92_150_000, lanCuoi: "29/11/2026", cong: "Đã mời" },
  { id: "NCC-20260918-0003", ten: "Đại lý Cherry Mỹ – chị Hạnh", nhom: "Nhập khẩu", sdt: "0987 440 912", mst: "0109988776", han: 15, no: 18_540_000, quaHan: 0, tongMua: 145_800_000, lanCuoi: "30/11/2026", cong: "Hoạt động" },
  { id: "NCC-20260918-0004", ten: "Vườn Hoà Lộc – chú Sáu", nhom: "Vườn trực tiếp", sdt: "0918 207 733", mst: "—", han: 0, no: 12_850_000, quaHan: 0, tongMua: 61_300_000, lanCuoi: "29/11/2026", cong: "Chưa mời" },
  { id: "NCC-20260918-0005", ten: "Kho nhập khẩu Gia Lâm", nhom: "Nhập khẩu", sdt: "0243 876 5521", mst: "0105551234", han: 30, no: 10_000_000, quaHan: 10_000_000, tongMua: 233_900_000, lanCuoi: "28/11/2026", cong: "Đã mời" },
  { id: "NCC-20260918-0006", ten: "Vườn cam Cao Phong", nhom: "Vườn trực tiếp", sdt: "0976 331 208", mst: "—", han: 7, no: 8_600_000, quaHan: 0, tongMua: 38_700_000, lanCuoi: "28/11/2026", cong: "Chưa mời" },
  { id: "NCC-20260412-0009", ten: "Hợp tác xã Sầu riêng Cai Lậy", nhom: "Vườn trực tiếp", sdt: "0292 355 4410", mst: "1200456789", han: 7, no: 0, quaHan: 0, tongMua: 12_400_000, lanCuoi: "02/09/2026", cong: "Chưa mời", ngung: true },
];

export type Dong = { stt: number; ten: string; dvt: string; slCt: number; slThuc: number; gia: number; giamGia?: number; hsd: string; giaCu?: number };
export const DONG_PHIEU: Dong[] = [
  { stt: 1, ten: "Dâu tây Đà Lạt", dvt: "kg", slCt: 80_000, slThuc: 78_500, gia: 120_000, hsd: "04/12/2026", giaCu: 112_000 },
  { stt: 2, ten: "Hồng giòn Đà Lạt", dvt: "kg", slCt: 60_000, slThuc: 60_000, gia: 88_000, hsd: "09/12/2026", giaCu: 88_000 },
  { stt: 3, ten: "Bơ sáp Đắk Lắk", dvt: "kg", slCt: 40_000, slThuc: 40_000, gia: 70_000, hsd: "06/12/2026", giaCu: 72_000 },
  { stt: 4, ten: "Cam Mỹ", dvt: "kg", slCt: 25_000, slThuc: 25_000, gia: 86_000, hsd: "20/12/2026", giaCu: 86_000 },
];
export const HANG = [
  { ten: "Dâu tây Đà Lạt", gia: 120_000 }, { ten: "Hồng giòn Đà Lạt", gia: 88_000 }, { ten: "Bơ sáp Đắk Lắk", gia: 70_000 },
  { ten: "Cherry Mỹ", gia: 484_000 }, { ten: "Táo Envy NZ", gia: 154_000 }, { ten: "Cam Mỹ", gia: 86_000 },
  { ten: "Xoài cát Hoà Lộc", gia: 63_000 }, { ten: "Sầu riêng Ri6", gia: 164_000 }, { ten: "Măng cụt", gia: 145_000 },
];
export const THEM_PHIEU: Phieu["tt"][] = ["Nháp", "Chờ duyệt", "Đã ghi sổ", "Đã huỷ"];

export type Po = { id: string; ngay: string; hen: string; ncc: string; dong: number; tong: number; tt: string; nguoi: string; tre?: boolean };
export const PO: Po[] = [
  { id: "PO-20261130-0002", ngay: "30/11/2026", hen: "02/12/2026", ncc: "Vườn Hoà Lộc – chú Sáu", dong: 3, tong: 12_600_000, tt: "Đã xác nhận", nguoi: "Thu Hà" },
  { id: "PO-20261130-0001", ngay: "30/11/2026", hen: "01/12/2026", ncc: "Đại lý Cherry Mỹ – chị Hạnh", dong: 2, tong: 29_040_000, tt: "Đã gửi", nguoi: "Thu Hà" },
  { id: "PO-20261128-0004", ngay: "28/11/2026", hen: "29/11/2026", ncc: "Nông sản Đà Lạt – anh Tùng", dong: 5, tong: 21_300_000, tt: "Nhận một phần", nguoi: "Minh Đức", tre: true },
  { id: "PO-20261127-0002", ngay: "27/11/2026", hen: "28/11/2026", ncc: "Kho nhập khẩu Gia Lâm", dong: 4, tong: 15_400_000, tt: "NCC đề xuất", nguoi: "Minh Đức" },
  { id: "PO-20261126-0003", ngay: "26/11/2026", hen: "27/11/2026", ncc: "Vựa trái cây Long Biên", dong: 2, tong: 7_480_000, tt: "Chờ duyệt", nguoi: "Thu Hà" },
  { id: "PO-20261125-0001", ngay: "25/11/2026", hen: "26/11/2026", ncc: "Vườn cam Cao Phong", dong: 1, tong: 8_600_000, tt: "Nháp", nguoi: "Thu Hà" },
];
export type Tra = { id: string; ngay: string; ncc: string; goc: string; gt: number; tt: string; nguoi: string };
export const TRA: Tra[] = [
  { id: "TNC-20261130-0001", ngay: "30/11/2026", ncc: "Nông sản Đà Lạt – anh Tùng", goc: "PN-20261128-0003", gt: 1_320_000, tt: "Đã ghi sổ", nguoi: "Thu Hà" },
  { id: "TNC-20261129-0002", ngay: "29/11/2026", ncc: "Đại lý Cherry Mỹ – chị Hạnh", goc: "PN-20261126-0002", gt: 9_680_000, tt: "Chờ duyệt", nguoi: "Minh Đức" },
  { id: "TNC-20261127-0001", ngay: "27/11/2026", ncc: "Vựa trái cây Long Biên", goc: "PN-20261125-0006", gt: 640_000, tt: "Đã ghi sổ", nguoi: "Minh Đức" },
  { id: "TNC-20261125-0001", ngay: "25/11/2026", ncc: "Kho nhập khẩu Gia Lâm", goc: "PN-20261122-0001", gt: 2_200_000, tt: "Đã huỷ", nguoi: "Thu Hà" },
];
