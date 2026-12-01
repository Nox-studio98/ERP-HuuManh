// Dữ liệu mẫu nhóm Hàng hoá & kho. Tiền: VND nguyên. Số lượng: milli (1 kg = 1000).
export type Product = {
  id: string; sku: string; name: string; group: string; origin: string; unit: string;
  byWeight: boolean; lot: boolean; stock: number; min: number; cost: number; price: number;
  wholesale: number; lastBuy: number; daysLeft: number | null; hsdDays: number | null;
  active: boolean; supplier: string; loc: string; barcode: string; tax: number; thumb: string;
};

export const PRODUCTS: Product[] = [
  { id: "p1", sku: "SP000001", name: "Táo Envy NZ", group: "Táo – Lê", origin: "New Zealand", unit: "kg", byWeight: true, lot: true, stock: 18500, min: 10000, cost: 98927, price: 154000, wholesale: 138000, lastBuy: 101200, daysLeft: 9, hsdDays: 6, active: true, supplier: "NCC Nhập khẩu An Phú", loc: "Quầy – Kệ A1", barcode: "2000001000007", tax: 5, thumb: "🍎" },
  { id: "p2", sku: "SP000002", name: "Cherry Mỹ", group: "Trái cây nhập khẩu", origin: "Hoa Kỳ", unit: "kg", byWeight: true, lot: true, stock: 3200, min: 5000, cost: 352000, price: 484000, wholesale: 439000, lastBuy: 361000, daysLeft: 2, hsdDays: 2, active: true, supplier: "NCC Nhập khẩu An Phú", loc: "Kho lạnh – Ngăn 2", barcode: "2000002000006", tax: 5, thumb: "🍒" },
  { id: "p3", sku: "SP000003", name: "Cam Mỹ", group: "Cam – Quýt – Bưởi", origin: "Hoa Kỳ", unit: "kg", byWeight: true, lot: true, stock: 42000, min: 15000, cost: 61500, price: 86000, wholesale: 78000, lastBuy: 62400, daysLeft: 21, hsdDays: 14, active: true, supplier: "NPP Sơn Hà", loc: "Kho thường – Pallet 3", barcode: "2000003000005", tax: 5, thumb: "🍊" },
  { id: "p4", sku: "SP000004", name: "Xoài cát Hoà Lộc", group: "Trái cây Việt", origin: "Tiền Giang", unit: "kg", byWeight: true, lot: true, stock: 12400, min: 8000, cost: 41800, price: 63000, wholesale: 55000, lastBuy: 43000, daysLeft: 3, hsdDays: 3, active: true, supplier: "Vựa Hai Tâm", loc: "Quầy – Kệ B2", barcode: "2000004000004", tax: 5, thumb: "🥭" },
  { id: "p5", sku: "SP000005", name: "Sầu riêng Ri6", group: "Trái cây Việt", origin: "Cai Lậy", unit: "kg", byWeight: true, lot: true, stock: 6800, min: 7000, cost: 118000, price: 164000, wholesale: 149000, lastBuy: 121000, daysLeft: 4, hsdDays: 4, active: true, supplier: "Vựa Hai Tâm", loc: "Kho lạnh – Ngăn 1", barcode: "2000005000003", tax: 5, thumb: "🌰" },
  { id: "p6", sku: "SP000006", name: "Măng cụt", group: "Trái cây Việt", origin: "Bến Tre", unit: "kg", byWeight: true, lot: true, stock: 9100, min: 4000, cost: 102000, price: 145000, wholesale: 131000, lastBuy: 104500, daysLeft: 12, hsdDays: 9, active: true, supplier: "Vựa Hai Tâm", loc: "Kho lạnh – Ngăn 1", barcode: "2000006000002", tax: 5, thumb: "🍇" },
  { id: "p7", sku: "SP000007", name: "Nho xanh Úc", group: "Trái cây nhập khẩu", origin: "Úc", unit: "kg", byWeight: true, lot: true, stock: 7400, min: 6000, cost: 188000, price: 259000, wholesale: 235000, lastBuy: 190000, daysLeft: 7, hsdDays: 5, active: true, supplier: "NCC Nhập khẩu An Phú", loc: "Kho lạnh – Ngăn 2", barcode: "2000007000001", tax: 5, thumb: "🍇" },
  { id: "p8", sku: "SP000008", name: "Lê Hàn Quốc", group: "Táo – Lê", origin: "Hàn Quốc", unit: "kg", byWeight: true, lot: true, stock: 15300, min: 8000, cost: 71000, price: 99000, wholesale: 89000, lastBuy: 72500, daysLeft: 16, hsdDays: 11, active: true, supplier: "NPP Sơn Hà", loc: "Quầy – Kệ A2", barcode: "2000008000000", tax: 5, thumb: "🍐" },
  { id: "p9", sku: "SP000009", name: "Dâu tây Đà Lạt hộp 250g", group: "Trái cây Việt", origin: "Đà Lạt", unit: "hộp", byWeight: false, lot: true, stock: 64000, min: 30000, cost: 36500, price: 55000, wholesale: 48000, lastBuy: 37000, daysLeft: 1, hsdDays: 1, active: true, supplier: "HTX Dâu Đà Lạt", loc: "Kho lạnh – Ngăn 3", barcode: "8938500000011", tax: 5, thumb: "🍓" },
  { id: "p10", sku: "SP000010", name: "Thanh long ruột đỏ", group: "Trái cây Việt", origin: "Bình Thuận", unit: "kg", byWeight: true, lot: true, stock: 21000, min: 9000, cost: 24500, price: 39000, wholesale: 33000, lastBuy: 25000, daysLeft: 18, hsdDays: 12, active: true, supplier: "Vựa Hai Tâm", loc: "Quầy – Kệ B1", barcode: "2000010000005", tax: 5, thumb: "🐉" },
  { id: "p11", sku: "SP000011", name: "Kiwi vàng Zespri", group: "Trái cây nhập khẩu", origin: "New Zealand", unit: "kg", byWeight: true, lot: true, stock: 0, min: 4000, cost: 142000, price: 199000, wholesale: 181000, lastBuy: 145000, daysLeft: null, hsdDays: null, active: true, supplier: "NCC Nhập khẩu An Phú", loc: "Kho lạnh – Ngăn 2", barcode: "2000011000004", tax: 5, thumb: "🥝" },
  { id: "p12", sku: "SP000012", name: "Bưởi da xanh", group: "Cam – Quýt – Bưởi", origin: "Bến Tre", unit: "quả", byWeight: false, lot: false, stock: 48000, min: 20000, cost: 38000, price: 62000, wholesale: 54000, lastBuy: 38500, daysLeft: 25, hsdDays: null, active: true, supplier: "Vựa Hai Tâm", loc: "Kho thường – Pallet 1", barcode: "8938500000028", tax: 5, thumb: "🍈" },
  { id: "p13", sku: "SP000013", name: "Bơ 034", group: "Trái cây Việt", origin: "Đắk Lắk", unit: "kg", byWeight: true, lot: true, stock: 0, min: 0, cost: 52000, price: 78000, wholesale: 69000, lastBuy: 53000, daysLeft: null, hsdDays: null, active: false, supplier: "Vựa Hai Tâm", loc: "—", barcode: "2000013000002", tax: 5, thumb: "🥑" },
  { id: "p14", sku: "SP000014", name: "Nhãn lồng Hưng Yên", group: "Trái cây Việt", origin: "Hưng Yên", unit: "kg", byWeight: true, lot: true, stock: 5200, min: 5000, cost: 48000, price: 79000, wholesale: 68000, lastBuy: 49500, daysLeft: 5, hsdDays: 4, active: true, supplier: "Vựa Hai Tâm", loc: "Quầy – Kệ B2", barcode: "2000014000001", tax: 5, thumb: "🟤" },
];

export const GROUPS = [
  { id: "all", label: "Tất cả", n: 14 },
  { id: "Trái cây Việt", label: "Trái cây Việt", n: 6 },
  { id: "Trái cây nhập khẩu", label: "Trái cây nhập khẩu", n: 3 },
  { id: "Táo – Lê", label: "Táo – Lê", n: 2 },
  { id: "Cam – Quýt – Bưởi", label: "Cam – Quýt – Bưởi", n: 2 },
];

export type Lot = { id: string; pid: string; code: string; inDate: string; exp: string; days: number; qty: number; loc: string; cost: number; hold?: boolean };
export const LOTS: Lot[] = [
  { id: "l1", pid: "p1", code: "L240-TAO-01", inDate: "20/11/2026", exp: "06/12/2026", days: 6, qty: 4200, loc: "Quầy – Kệ A1", cost: 97800 },
  { id: "l2", pid: "p1", code: "L244-TAO-02", inDate: "24/11/2026", exp: "10/12/2026", days: 10, qty: 9800, loc: "Kho thường – Pallet 2", cost: 99400 },
  { id: "l3", pid: "p1", code: "L247-TAO-03", inDate: "27/11/2026", exp: "14/12/2026", days: 14, qty: 4500, loc: "Kho thường – Pallet 2", cost: 99100 },
  { id: "l4", pid: "p2", code: "L246-CHE-01", inDate: "26/11/2026", exp: "02/12/2026", days: 2, qty: 1200, loc: "Kho lạnh – Ngăn 2", cost: 348000 },
  { id: "l5", pid: "p2", code: "L248-CHE-02", inDate: "28/11/2026", exp: "05/12/2026", days: 5, qty: 2000, loc: "Kho lạnh – Ngăn 2", cost: 355000 },
  { id: "l6", pid: "p9", code: "L250-DAU-01", inDate: "29/11/2026", exp: "01/12/2026", days: 1, qty: 24000, loc: "Kho lạnh – Ngăn 3", cost: 36000 },
  { id: "l7", pid: "p9", code: "L251-DAU-02", inDate: "30/11/2026", exp: "04/12/2026", days: 4, qty: 40000, loc: "Kho lạnh – Ngăn 3", cost: 36800 },
  { id: "l8", pid: "p4", code: "L245-XOA-01", inDate: "25/11/2026", exp: "03/12/2026", days: 3, qty: 5400, loc: "Quầy – Kệ B2", cost: 41000 },
  { id: "l9", pid: "p4", code: "L249-XOA-02", inDate: "29/11/2026", exp: "07/12/2026", days: 7, qty: 7000, loc: "Quầy – Kệ B2", cost: 42400 },
  { id: "l10", pid: "p5", code: "L243-SAU-01", inDate: "23/11/2026", exp: "04/12/2026", days: 4, qty: 6800, loc: "Kho lạnh – Ngăn 1", cost: 118000 },
  { id: "l11", pid: "p7", code: "L242-NHO-01", inDate: "22/11/2026", exp: "05/12/2026", days: 5, qty: 7400, loc: "Kho lạnh – Ngăn 2", cost: 188000 },
  { id: "l12", pid: "p14", code: "L244-NHA-01", inDate: "24/11/2026", exp: "04/12/2026", days: 4, qty: 5200, loc: "Quầy – Kệ B2", cost: 48000 },
  { id: "l13", pid: "p6", code: "L241-MAN-01", inDate: "21/11/2026", exp: "09/12/2026", days: 9, qty: 9100, loc: "Kho lạnh – Ngăn 1", cost: 102000 },
  { id: "l14", pid: "p3", code: "L238-CAM-01", inDate: "18/11/2026", exp: "14/12/2026", days: 14, qty: 42000, loc: "Kho thường – Pallet 3", cost: 61500 },
  { id: "l0", pid: "p8", code: "L236-LE-01", inDate: "16/11/2026", exp: "29/11/2026", days: -1, qty: 800, loc: "Quầy – Kệ A2", cost: 70500, hold: true },
];

export type Move = { time: string; doc: string; kind: string; qty: number; after: number };
export const MOVES: Move[] = [
  { time: "30/11 08:12", doc: "HD000123", kind: "Bán lẻ", qty: -2350, after: 18500 },
  { time: "29/11 17:40", doc: "HD000118", kind: "Bán lẻ", qty: -1800, after: 20850 },
  { time: "29/11 10:05", doc: "DS000041", kind: "Đơn sỉ KH-0007-CN01", qty: -6000, after: 22650 },
  { time: "28/11 15:20", doc: "PN000072", kind: "Nhập hàng", qty: 9800, after: 28650 },
  { time: "27/11 09:30", doc: "PN000069", kind: "Nhập hàng", qty: 4500, after: 18850 },
  { time: "26/11 19:02", doc: "XH000009", kind: "Xuất huỷ (dập)", qty: -650, after: 14350 },
  { time: "25/11 11:44", doc: "KK000013", kind: "Kiểm kê", qty: -120, after: 15000 },
];

export const fmtVnd = (n: number) => n.toLocaleString("vi-VN") + " ₫";
export const fmtQty = (milli: number, unit = "kg") =>
  unit === "kg" ? (milli / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " kg"
    : (milli / 1000).toLocaleString("vi-VN") + " " + unit;
export const fmtNum = (milli: number) => (milli / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
export const margin = (price: number, cost: number) => Math.round(((price - cost) / price) * 1000) / 10;
export const pct = (n: number) => n.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
