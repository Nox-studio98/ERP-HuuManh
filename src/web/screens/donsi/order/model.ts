import { todayVN, uuid } from "../../../format";
import { gridAmount, type GridLine } from "../../b2b/OrderLines";

/** Dòng trong tab đơn: dòng lưới + chiết khấu dòng (bp), ghi chú dòng, cờ "cần xem" (khớp tên chưa chắc, từ ảnh/Excel). */
export type FLine = GridLine & { disc: number; note: string; review?: boolean };
export type Tab = {
  key: string; orderId?: number; status?: string; customerId: string; addressId: string; date: string; window: string; quoteId?: number; note: string;
  discount: number; discountReason: string; lines: FLine[]; uuid: string;
  /** Tên chi nhánh giao (hiện trên tab). */
  branch?: string;
  /** Tab do "Nhập từ ảnh / Excel" mở ra: tab chỉ ghi tên chi nhánh + số hàng. */
  bulkTab?: boolean;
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
  return Math.max(0, Math.round(l.qty * factor(l)) - l.product.availableMilli);
}

/** Tổng khối lượng (kg) các dòng tính theo kg. */
export const totalKg = (lines: FLine[]) => lines.reduce((s, l) => s + (l.product.baseUnit === "kg" && l.product.kind !== "service" ? (l.qty * factor(l)) / 1000 : 0), 0);

/** Ghi chú đơn đã gửi kèm body khi tạo / sửa; dùng chung cho lưu lẻ và lưu cả lô. */
export const hopLeTab = (t: Tab): string => {
  if (!t.customerId) return "Chọn khách hàng";
  if (!t.addressId) return "Chọn chi nhánh giao";
  if (!t.lines.length) return "Chưa có hàng trong đơn";
  if (t.lines.some((l) => !(l.qty > 0))) return "Có dòng chưa nhập số lượng";
  if ((t.lines.some((l) => l.disc > 0) || t.discount > 0) && t.discountReason.trim().length < 3) return "Chiết khấu cần ghi lý do";
  return "";
};
