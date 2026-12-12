/**
 * Đơn mẫu theo khách sỉ (API /b2b/customers/:id/templates) + hàm thuần cho "Đặt theo mẫu" nhiều chi nhánh.
 * Phần thuần (lọc chi nhánh, dựng tab, gõ ô lưới hàng × chi nhánh, chia lô lưu) không phụ thuộc React.
 */
import { del, get, items, post, put } from "../../../api";
import { fold } from "../../../components/sheet-tools";
import { linesFor, productsByIds } from "../../b2b/OrderLines";
import { linesToSave, newTab, type FLine, type Tab } from "./model";

export type TplSummary = { id: number; customerId: number; name: string; note: string | null; active: boolean; lineCount?: number; updatedAt: string; createdByName?: string };
export type TplLine = { productId: number; name: string; sku: string | null; baseUnit: string; kind: string; unit: string; defaultQty: number | null; productActive: boolean };
export type TplDetail = TplSummary & { lines: TplLine[]; skipped?: number };
export type TplBody = { name: string; note?: string | null; active?: boolean; lines?: { productId: number; unit: string; defaultQty?: number | null }[]; fromOrderId?: number; withQty?: boolean };

const base = (cid: string | number) => `/b2b/customers/${cid}/templates`;
export const tplApi = {
  list: (cid: string | number, all = false) => get(base(cid), all ? { all: 1 } : undefined, { silent: true }).then((r) => items<TplSummary>(r)),
  get: (cid: string | number, id: number) => get<TplDetail>(`${base(cid)}/${id}`, undefined, { silent: true }),
  create: (cid: string | number, b: TplBody) => post<TplDetail>(base(cid), b, { silent: true }),
  update: (cid: string | number, id: number, b: Partial<TplBody>) => put<TplDetail>(`${base(cid)}/${id}`, b, { silent: true }),
  remove: (cid: string | number, id: number) => del(`${base(cid)}/${id}`, undefined, { silent: true }),
};

/** Chi nhánh (customer_addresses) như hồ sơ khách trả về. */
export type Branch = { id: number; code?: string | null; label: string; address?: string | null; active?: boolean; isDefault?: boolean };

/** Mã chi nhánh ngắn để hiện trên cột lưới: "KH-0007-CN01" → "CN01"; mã nhập tay giữ nguyên. */
export const branchShort = (code?: string | null) => (code ? /(CN\d+)$/i.exec(code)?.[1]?.toUpperCase() ?? code : "");
/** "KH-0007-CN01 · Bếp Quận 1" (không có mã thì chỉ tên). */
export const branchText = (b: Pick<Branch, "code" | "label">) => (b.code ? `${b.code} · ${b.label}` : b.label);
/** Tìm chi nhánh theo mã hoặc tên, không dấu, không phân biệt hoa thường ("cn01", "quan 1"). Mọi từ phải khớp. */
export function matchBranch(b: Pick<Branch, "code" | "label" | "address">, q: string): boolean {
  const words = fold(q.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(`${b.code ?? ""} ${b.label} ${b.address ?? ""}`);
  return words.every((w) => hay.includes(w));
}

const key = (pid: number) => `${pid}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Mẫu + các chi nhánh đã chọn → mỗi chi nhánh một tab (dòng của mẫu, số lượng = SL mặc định hoặc để trống).
 * Hàng ngừng bán bị bỏ (đếm vào `dropped`). Giá lấy một lệnh cho cả mẫu, như khi mở đơn từ ảnh / Excel.
 */
export async function tabsFromTemplate(tpl: TplDetail, branches: Branch[], ctx: { customerId: string; groupId?: number | null; date: string }): Promise<{ tabs: Tab[]; dropped: number }> {
  const live = tpl.lines.filter((l) => l.productActive);
  const pm = await productsByIds(live.map((l) => l.productId));
  const ps = live.map((l) => pm.get(l.productId) ?? { id: l.productId, name: l.name, sku: l.sku ?? undefined, baseUnit: l.baseUnit });
  const gs = await linesFor(ps, { customerId: Number(ctx.customerId), groupId: ctx.groupId }, live.map((l) => ({ unit: l.unit })));
  const proto: FLine[] = gs.map((g) => ({ ...(g.source === "suggested" && g.sug ? { ...g, unitPrice: g.sug.suggested } : g), disc: 0, note: "" }));
  const tabs = branches.map((b) => newTab({
    customerId: ctx.customerId, addressId: String(b.id), branch: b.label, date: ctx.date, mode: "tim", modePicked: true, tplTab: true,
    lines: proto.map((g, i) => ({ ...g, key: key(g.product.id), qty: live[i].defaultQty ?? 0 })),
  }));
  return { tabs, dropped: tpl.lines.length - live.length };
}

/** Dòng hàng của lưới hàng × chi nhánh: hợp các hàng của các tab theo thứ tự xuất hiện. */
export type MatrixRow = { productId: number; name: string; sku?: string | null; unit: string; proto: FLine };
export function matrixRows(tabs: Tab[]): MatrixRow[] {
  const m = new Map<number, MatrixRow>();
  for (const t of tabs) for (const l of t.lines) if (!m.has(l.product.id)) m.set(l.product.id, { productId: l.product.id, name: l.product.name, sku: l.product.sku, unit: l.unit, proto: l });
  return [...m.values()];
}

/** Gõ số lượng ở ô (tab, hàng). Tab chưa có dòng hàng đó (đã xoá ở tab chi tiết) → thêm lại từ dòng mẫu của hàng. */
export function setCellQty(tabs: Tab[], tabKey: string, row: MatrixRow, qty: number): Tab[] {
  return tabs.map((t) => {
    if (t.key !== tabKey) return t;
    const first = t.lines.find((l) => l.product.id === row.productId);
    // ô lưới là tổng của hàng: nhiều dòng cùng hàng thì dồn về dòng đầu
    if (first) return { ...t, lines: t.lines.flatMap((l) => (l === first ? [{ ...l, qty }] : l.product.id === row.productId ? [] : [l])) };
    if (!(qty > 0)) return t;
    return { ...t, lines: [...t.lines, { ...row.proto, key: key(row.productId), qty, disc: 0, note: "" }] };
  });
}

/** Chia các tab đặt theo mẫu khi lưu: tab có hàng để lưu và số chi nhánh bỏ qua (không nhập số lượng nào). Tab khác giữ nguyên. */
export function splitEmpty(tabs: Tab[]): { send: Tab[]; empty: Tab[] } {
  const empty = tabs.filter((t) => t.tplTab && !t.orderId && linesToSave(t).length === 0);
  return { send: tabs.filter((t) => !empty.includes(t)), empty };
}

/** Câu báo bỏ qua chi nhánh không đặt gì (rỗng nếu không bỏ). */
export const skipNote = (n: number) => (n > 0 ? `Bỏ qua ${n} chi nhánh không đặt gì` : "");

/** Số lượng gõ trong ô lưới: "1,5" / "1.5" / "" → số (0 = trống). */
export function parseQty(s: string): number | null {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  if (!t) return 0;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null;
}
