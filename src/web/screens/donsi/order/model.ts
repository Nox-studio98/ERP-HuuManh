import { todayVN, uuid } from "../../../format";
import { gridAmount, gridPrice, type GridLine } from "../../b2b/OrderLines";

/** Dòng trong tab đơn: dòng lưới + chiết khấu dòng (bp), ghi chú dòng, cờ "cần xem" (khớp tên chưa chắc, từ ảnh/Excel). */
export type FLine = GridLine & { disc: number; note: string; review?: boolean; /** dòng điền sẵn từ "Nhập theo bảng" (số lượng 0 = bỏ khi lưu) */ fromSheet?: boolean };
/** Cách nhập: "bang" = bảng hàng của khách điền sẵn, chỉ gõ số lượng; "tim" = tìm và thêm từng món. */
export type Mode = "bang" | "tim";
export type Tab = {
  key: string; orderId?: number; status?: string; customerId: string; addressId: string; date: string; window: string; quoteId?: number; note: string;
  discount: number; discountReason: string; lines: FLine[]; uuid: string;
  /** Tên chi nhánh giao (hiện trên tab). */
  branch?: string;
  /** Tab do "Nhập từ ảnh / Excel" mở ra: tab chỉ ghi tên chi nhánh + số hàng. */
  bulkTab?: boolean;
  /** Cách nhập của tab. Chưa đặt: khi bảng hàng của khách tải xong → "bang" nếu khách có hàng hay đặt / bảng giá riêng, không thì "tim". */
  mode?: Mode;
  /** Người dùng đã tự chọn cách nhập (không tự đổi theo khách nữa). */
  modePicked?: boolean;
  /** Mã khách đã trộn bảng hàng vào tab (tránh trộn lại khi tải lại). */
  sheetFor?: string;
  /** Tab mở từ "Đặt theo mẫu" (mỗi chi nhánh một tab): dòng số lượng trống/0 tự bỏ khi lưu ở mọi cách nhập; tab không có dòng nào thì bỏ qua khi lưu tất cả. */
  tplTab?: boolean;
};
export const newTab = (over: Partial<Tab> = {}): Tab => ({ key: Math.random().toString(36).slice(2, 8), customerId: "", addressId: "", date: todayVN(1), window: "", note: "", discount: 0, discountReason: "", lines: [], uuid: uuid(), ...over });

export const factor = (l: GridLine) => (l.unit === l.product.baseUnit ? 1000 : l.product.units?.find((u) => u.unit === l.unit)?.factorMilli ?? 1000);
export const lineNet = (l: FLine) => gridAmount(l) - Math.round((gridAmount(l) * l.disc) / 10000);

/** Tổng đơn như máy chủ: chiết khấu dòng, chiết khấu cả đơn chia theo tỷ lệ (dòng cuối nhận phần dư), thuế sau chiết khấu, làm tròn từng dòng. */
export function tong(lines: FLine[], orderDiscount: number) {
  const net = lines.map(lineNet);
  const base = net.reduce((s, x) => s + x, 0);
  let left = Math.min(orderDiscount, base);
  const cut = net.map((n, i) => { const sh = i === net.length - 1 ? left : Math.min(left, Math.round(((orderDiscount || 0) * n) / (base || 1))); left -= sh; return sh; });
  let goods = 0, vat = 0;
  lines.forEach((l, i) => { const a = net[i] - cut[i]; goods += a; vat += l.vatRateBp > 0 ? Math.round((a * l.vatRateBp) / 10000) : 0; });
  const lineDisc = lines.reduce((s, l) => s + (gridAmount(l) - lineNet(l)), 0);
  return { goods, vat, total: goods + vat, discount: lineDisc + Math.min(orderDiscount, base) };
}

/** Phần thiếu tồn của dòng (đơn vị gốc, milli); 0 nếu đủ / dịch vụ / chưa biết tồn. */
export function shortMilli(l: FLine): number {
  if (l.product.kind === "service" || l.product.availableMilli == null || !(l.qty > 0)) return 0;
  const q = Math.round(l.qty * factor(l));
  return Math.max(0, q - Math.max(0, l.product.availableMilli)); // tồn âm: thiếu tối đa bằng số đặt
}

/** Tổng khối lượng (kg) các dòng tính theo kg. */
export const totalKg = (lines: FLine[]) => lines.reduce((s, l) => s + (l.product.baseUnit === "kg" && l.product.kind !== "service" ? (l.qty * factor(l)) / 1000 : 0), 0);

export const modeOf = (t: Tab): Mode => t.mode ?? "tim";

/** Dòng sẽ gửi khi lưu: chế độ "Nhập theo bảng" và tab đặt theo mẫu bỏ mọi dòng số lượng 0; chế độ tìm từng món giữ nguyên (dòng 0 bị chặn ở hopLeTab). */
export const linesToSave = (t: Tab): FLine[] => (modeOf(t) === "bang" || t.tplTab ? t.lines.filter((l) => l.qty > 0) : t.lines);

/** Ghi chú đơn đã gửi kèm body khi tạo / sửa; dùng chung cho lưu lẻ và lưu cả lô. */
export const hopLeTab = (t: Tab): string => {
  if (!t.customerId) return "Chọn khách hàng";
  if (!t.addressId) return "Chọn chi nhánh giao";
  const ls = linesToSave(t);
  if (!ls.length) return t.tplTab ? "Chưa nhập số lượng cho chi nhánh này" : modeOf(t) === "bang" && t.lines.length ? "Chưa nhập số lượng cho mặt hàng nào — gõ số lượng vào bảng hàng" : "Chưa có hàng trong đơn";
  if (ls.some((l) => !(l.qty > 0))) return "Có dòng chưa nhập số lượng";
  if ((ls.some((l) => l.disc > 0) || t.discount > 0) && t.discountReason.trim().length < 3) return "Chiết khấu cần ghi lý do";
  return "";
};

/** Một dòng như gửi lên máy chủ (POST /b2b/orders, PUT, batch): giá chỉ gửi khi nhập tay / giá gợi ý từ giá nhập, còn lại máy chủ tự lấy bảng giá. */
export const lineBody = (l: FLine) => ({
  productId: l.product.id, unit: l.unit, qty: l.qty, vatRateBp: l.vatRateBp === -1 ? null : l.vatRateBp,
  // hàng chưa có giá (không bảng giá, không gợi ý): gửi 0 = "chờ giá" — máy chủ lưu phiếu 0 đồng và nhắc ở Tổng quan
  ...(l.unitPrice > 0 || l.source === "suggested" ? { unitPrice: gridPrice(l) } : l.source === "none" ? { unitPrice: 0 } : {}), ...(l.disc ? { discountBp: l.disc } : {}), ...(l.note ? { note: l.note } : {}),
});
/** Thân yêu cầu tạo / sửa MỘT đơn sỉ từ tab (không kèm clientUuid / draft — nơi gọi thêm). */
export const orderBody = (x: Tab) => ({
  customerId: Number(x.customerId), addressId: Number(x.addressId), deliveryDate: x.date, ...(x.quoteId ? { quoteId: x.quoteId } : {}), deliveryWindow: x.window || undefined, note: x.note || undefined,
  lines: linesToSave(x).map(lineBody),
  ...(x.discount > 0 ? { orderDiscount: x.discount } : {}), ...(x.discountReason ? { discountReason: x.discountReason } : {}),
});
/** Một phần tử của `orders` trong POST /b2b/orders/batch (khách + ngày giao dùng chung cả lô). */
export const batchItem = (x: Tab) => ({
  addressId: Number(x.addressId), lines: linesToSave(x).map(lineBody),
  ...(x.window ? { deliveryWindow: x.window } : {}), ...(x.note ? { note: x.note } : {}),
  ...(x.discount > 0 ? { orderDiscount: x.discount } : {}), ...(x.discountReason ? { discountReason: x.discountReason } : {}),
});
