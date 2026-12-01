// Dữ liệu mẫu cho concept. Giá theo yêu cầu của chủ; các giá/ngưỡng khác là số minh hoạ.
export type Tone = "red" | "orange" | "yellow" | "green" | "purple" | "teal" | "pink";
export type Product = {
  id: string; name: string; origin: string; group: string; price: number; tone: Tone;
  taste: string; arrived: string; stock: "ok" | "low";
};
export const FREE_SHIP = 500000;       // ngưỡng miễn phí giao (minh hoạ)
export const SHIP_FEE = 30000;         // phí giao (minh hoạ)
export const COD_LIMIT = 2000000;      // hạn mức COD (minh hoạ)
export const TODAY = "30/11";

export const PRODUCTS: Product[] = [
  { id: "tao-envy", name: "Táo Envy", origin: "New Zealand", group: "Táo & lê", price: 154000, tone: "red", taste: "Giòn, ngọt thanh", arrived: TODAY, stock: "ok" },
  { id: "cherry-my", name: "Cherry Mỹ", origin: "Mỹ", group: "Nho & cherry", price: 484000, tone: "pink", taste: "Căng mọng, ngọt đậm", arrived: TODAY, stock: "low" },
  { id: "cam-my", name: "Cam Mỹ", origin: "Mỹ", group: "Cam & quýt", price: 86000, tone: "orange", taste: "Mọng nước, ngọt dịu", arrived: "29/11", stock: "ok" },
  { id: "xoai-hoa-loc", name: "Xoài cát Hoà Lộc", origin: "Hoà Lộc, Tiền Giang", group: "Nhiệt đới", price: 63000, tone: "yellow", taste: "Thơm, ngọt béo", arrived: TODAY, stock: "ok" },
  { id: "sau-rieng-ri6", name: "Sầu riêng Ri6", origin: "Việt Nam", group: "Nhiệt đới", price: 164000, tone: "green", taste: "Cơm vàng, béo thơm", arrived: "29/11", stock: "low" },
  { id: "mang-cut", name: "Măng cụt", origin: "Việt Nam", group: "Nhiệt đới", price: 145000, tone: "purple", taste: "Ngọt thanh, mát", arrived: TODAY, stock: "ok" },
  { id: "nho-xanh-uc", name: "Nho xanh Úc", origin: "Úc", group: "Nho & cherry", price: 189000, tone: "teal", taste: "Giòn, không hạt", arrived: "29/11", stock: "ok" },
  { id: "le-han-quoc", name: "Lê Hàn Quốc", origin: "Hàn Quốc", group: "Táo & lê", price: 98000, tone: "yellow", taste: "Mọng nước, ngọt mát", arrived: "29/11", stock: "ok" },
];
export const byId = (id: string) => PRODUCTS.find((p) => p.id === id)!;
export const vnd = (n: number) => new Intl.NumberFormat("vi-VN").format(Math.round(n)) + " ₫";
export const kg = (milli: number) => (milli < 1000 ? `${milli} g` : `${new Intl.NumberFormat("vi-VN").format(milli / 1000)} kg`);
export const est = (p: Product, milli: number) => Math.round((p.price * milli) / 1000);
export const BRAND = "Rau Huy Hùng";
export const LEGAL = "[TÊN HỘ KINH DOANH]";
export const MST = "[MST]";
