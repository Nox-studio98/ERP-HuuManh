import { api, type Card } from "./api";
import { cartActions, itemFromCard, ss, stepInUnit } from "./store";

/** "Mua lại": đưa các dòng của đơn cũ (đã làm mới giá/tồn từ server) vào giỏ. Trả số dòng đã thêm. */
export async function reorder(code: string) {
  const r = await api<{ items: { productId: number; slug: string; unit: string; qty: number }[]; unavailable: { name: string }[] }>(`/me/orders/${encodeURIComponent(code)}/reorder`, { body: {} });
  const cards = await Promise.all(r.items.map((i) => api<Card>(`/products/${encodeURIComponent(i.slug)}`).catch(() => null)));
  const items = [];
  const skipped: string[] = r.unavailable.map((u) => u.name);
  for (let k = 0; k < r.items.length; k++) {
    const c = cards[k];
    const i = r.items[k];
    if (!c || (!c.inStock && !c.allowPreorder)) { skipped.push(c?.name ?? i.slug); continue; }
    const base = itemFromCard(c, i.unit);
    const step = stepInUnit(base);
    const q = Math.max(step, Math.round(Math.round(i.qty * 1000) / step) * step);
    items.push({ ...base, qtyMilli: q });
  }
  if (items.length) cartActions.merge(items);
  if (skipped.length) ss.set("hm_reorder_note", `Một số sản phẩm không còn bán hoặc tạm hết hàng nên chưa thêm vào giỏ: ${skipped.join(", ")}.`);
  return items.length;
}
