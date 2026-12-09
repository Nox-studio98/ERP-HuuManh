/**
 * "Chuyển thành đơn sỉ" từ POS: giỏ hiện tại (khách, chi nhánh, dòng hàng) đi qua sessionStorage sang /b2b-orders/moi?from=pos.
 * POS ghi bằng `putPosCart`, màn Tạo đơn sỉ đọc và xoá bằng `takePosCart` rồi dựng dòng bằng `posCartLines`.
 */
import { linesFor, productsByIds } from "../../b2b/OrderLines";
import type { FLine } from "./model";

const KEY = "hm_pos_to_b2b";
export type PosCartLine = { productId: number; unit: string; qty: number; /** giá sửa tay ở POS (VND / đơn vị chính) — có thì giữ, không thì lấy giá sỉ của khách */ priceOverride?: number; note?: string };
export type PosCart = { customerId: number | null; addressId: number | null; lines: PosCartLine[] };

export const putPosCart = (c: PosCart) => { try { sessionStorage.setItem(KEY, JSON.stringify(c)); } catch { /* bỏ qua */ } };
export function takePosCart(): PosCart | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const c = raw ? (JSON.parse(raw) as PosCart) : null;
    return c && Array.isArray(c.lines) && c.lines.length ? c : null;
  } catch { return null; }
}

/** Dựng dòng của tab đầu: giá sỉ theo khách (bảng giá/gợi ý như khi thêm hàng), giữ giá POS nếu thu ngân đã sửa tay. */
export async function posCartLines(c: PosCart, groupId?: number | null): Promise<FLine[]> {
  const pm = await productsByIds(c.lines.map((l) => l.productId));
  const ps = c.lines.map((l) => pm.get(l.productId) ?? { id: l.productId, name: `Hàng #${l.productId}`, baseUnit: l.unit });
  const gs = await linesFor(ps, { groupId, customerId: c.customerId }, c.lines.map((l) => ({ qty: l.qty, unit: l.unit })));
  return gs.map((g, i) => {
    const o = c.lines[i];
    const unitPrice = o.priceOverride != null ? o.priceOverride : g.source === "suggested" && g.sug ? g.sug.suggested : g.unitPrice;
    return { ...g, unitPrice, disc: 0, note: o.note ?? "" };
  });
}
