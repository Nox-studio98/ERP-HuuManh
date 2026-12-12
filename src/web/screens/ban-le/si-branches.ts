// Nhiều chi nhánh trong MỘT tab giỏ (chủ chốt 9/12): một tab = một khách sỉ, mỗi chi nhánh có giỏ dòng riêng.
// Hàm THUẦN (không React, không gọi máy chủ) để dùng chung máy tính / điện thoại và để kiểm thử.
//
// Quy ước lưu: giỏ ĐANG XEM nằm ngay trên `Cart` (lines / discount / note / cartId) + `si` (addressId, window, reason, vat);
// các chi nhánh KHÁC nằm ở `si.byBranch[addressId]`. Đổi chi nhánh = cất giỏ đang xem vào byBranch[cũ], nạp byBranch[mới]
// (không có thì trống). Chi nhánh đang xem KHÔNG nằm trong byBranch (tránh hai nguồn sự thật).
// Mỗi chi nhánh một `uuid` riêng (clientUuid khi lưu → lưu lại không tạo đơn trùng).
import { uuid } from "../../format";
import type { Cart, Line } from "../Pos";
import type { SiState } from "./useSiOrder";

/** Giỏ của một chi nhánh khi KHÔNG đang xem. */
export type BranchCart = {
  lines: Line[]; discount: number; note: string; reason: string; window: string; vat: Record<string, number>;
  /** clientUuid của đơn chi nhánh này */ uuid: string;
  /** tên chi nhánh (hiện ở dải / báo lỗi) */ branch?: string;
};
export type ByBranch = Record<string, BranchCart>;
export type BranchRef = { id: string; label?: string };

/** Mã giỏ ảo của một chi nhánh khi gom "Lưu tất cả": `<mã tab>::<addressId>`. */
export const VSEP = "::";
export const vid = (tabId: string, addr: string) => `${tabId}${VSEP}${addr}`;
export const parseVid = (id: string): { tabId: string; addr: string } | null => { const i = id.indexOf(VSEP); return i < 0 ? null : { tabId: id.slice(0, i), addr: id.slice(i + VSEP.length) }; };

const byOf = (c: Cart): ByBranch => c.si?.byBranch ?? {};
const emptyBranch = (label?: string, window = ""): BranchCart => ({ lines: [], discount: 0, note: "", reason: "", window, vat: {}, uuid: uuid(), ...(label ? { branch: label } : {}) });
/** Có gì để cất không (dòng hàng, chiết khấu hoặc ghi chú). Dòng số lượng 0 vẫn cất (hàng của "Theo mẫu" để gõ số lượng ở dạng lưới). */
const filled = (b: { lines: Line[]; discount: number; note: string }) => b.lines.length > 0 || b.discount > 0 || !!b.note.trim();
/** Dòng có số lượng (dòng số lượng 0 tự bỏ khi lưu). */
export const qtyLines = (ls: Line[]) => ls.filter((l) => l.qty > 0).length;
/** Có hàng để lưu: ít nhất một dòng có số lượng. */
const saveable = (ls: Line[]) => ls.some((l) => l.qty > 0);

/** Giỏ đang xem → BranchCart. */
export function snapshot(c: Cart): BranchCart {
  const si = c.si;
  return { lines: c.lines, discount: c.discount, note: c.note, reason: si?.reason ?? "", window: si?.window ?? "", vat: si?.vat ?? {}, uuid: c.cartId, ...(si?.branch ? { branch: si.branch } : {}) };
}

/** Đặt `b` làm giỏ đang xem của chi nhánh `addr` (byBranch mới = `by`, đã bỏ `addr`). */
function load(c: Cart, addr: string, b: BranchCart, by: ByBranch): Cart {
  const si = c.si as SiState;
  return {
    ...c, lines: b.lines, discount: b.discount, note: b.note, cartId: b.uuid,
    si: { ...si, addressId: addr, branch: b.branch, window: b.window, reason: b.reason, vat: b.vat, byBranch: Object.keys(by).length ? by : undefined },
  };
}

/**
 * Đổi chi nhánh đang xem. Chưa chọn chi nhánh nào (giỏ mới) thì dòng đang có thuộc về chi nhánh vừa chọn.
 * Chi nhánh mới chưa có đơn: giỏ trống, thừa hưởng khung giờ của chi nhánh đang xem (cùng ngày giao).
 */
export function switchBranch(c: Cart, toId: string, toLabel?: string): Cart {
  const si = c.si;
  if (!si || !toId || si.addressId === toId) return c;
  const by = { ...byOf(c) };
  if (!si.addressId) {
    // giỏ chưa gán chi nhánh: dòng đang có thuộc về chi nhánh vừa chọn (giỏ trống mà chi nhánh đó có đơn cất sẵn thì nạp đơn đó)
    const stored = by[toId];
    if (stored && !c.lines.length) { delete by[toId]; return load(c, toId, { ...stored, branch: toLabel ?? stored.branch }, by); }
    delete by[toId];
    return { ...c, si: { ...si, addressId: toId, branch: toLabel, byBranch: Object.keys(by).length ? by : undefined } };
  }
  if (filled(snapshot(c))) by[si.addressId] = snapshot(c); else delete by[si.addressId];
  const next = by[toId] ?? emptyBranch(toLabel, si.window);
  delete by[toId];
  return load(c, toId, { ...next, branch: toLabel ?? next.branch }, by);
}

/** Id các chi nhánh đang có dòng hàng (đang xem trước, rồi theo thứ tự cất). */
export function filledBranches(c: Cart): string[] {
  const out: string[] = [];
  if (saveable(c.lines)) out.push(c.si?.addressId ?? "");
  for (const [k, b] of Object.entries(byOf(c))) if (saveable(b.lines)) out.push(k);
  return out;
}
/** Số chi nhánh có hàng (kể cả đang xem). */
export const branchCount = (c: Cart) => filledBranches(c).length;
/** Còn chi nhánh KHÁC (không phải đang xem) có hàng. */
export const hasOtherBranchLines = (c: Cart) => Object.values(byOf(c)).some((b) => saveable(b.lines));

/** Số dòng có số lượng của một chi nhánh (đang xem hoặc đã cất). */
export const linesOf = (c: Cart, addr: string): number => qtyLines(addr === (c.si?.addressId ?? "") ? c.lines : byOf(c)[addr]?.lines ?? []);

/** Giỏ ảo của MỘT chi nhánh (để định giá / lưu như một tab riêng). */
export function branchCart(c: Cart, addr: string): Cart {
  const si = c.si as SiState;
  const b = addr === si.addressId ? snapshot(c) : byOf(c)[addr] ?? emptyBranch();
  return { ...c, id: vid(c.id, addr), cartId: b.uuid, lines: b.lines, discount: b.discount, note: b.note, si: { ...si, addressId: addr, branch: b.branch, window: b.window, reason: b.reason, vat: b.vat, byBranch: undefined } };
}

/**
 * Các giỏ cần lưu của một tab. Tab không dùng nhiều chi nhánh → chính tab (mã giữ nguyên);
 * có chi nhánh cất thêm → mỗi chi nhánh có hàng một giỏ ảo (mã `tab::addressId`).
 */
export function cartsToSave(c: Cart): Cart[] {
  if (!hasOtherBranchLines(c)) return saveable(c.lines) ? [c] : [];
  return filledBranches(c).map((addr) => branchCart(c, addr));
}

/** Sau khi ĐÃ ghi đơn của chi nhánh `addr`: bỏ chi nhánh đó. Hết chi nhánh có hàng → null (đóng tab). Chi nhánh đang xem vừa lưu → chuyển sang chi nhánh có hàng kế tiếp. */
export function afterSaved(c: Cart, addr: string): Cart | null {
  const si = c.si;
  if (!si) return null;
  const by = { ...byOf(c) };
  if (addr === si.addressId || !addr) {
    const next = Object.keys(by).find((k) => saveable(by[k].lines));
    if (!next) return null;
    const b = by[next]; delete by[next];
    return load(c, next, b, by);
  }
  delete by[addr];
  const left = Object.keys(by).length ? by : undefined;
  if (!saveable(c.lines) && !Object.values(by).some((b) => saveable(b.lines))) return null;
  return { ...c, si: { ...si, byBranch: left } };
}

/** Nhân bản dòng sang chi nhánh khác: khoá dòng mới, thuế theo khoá mới. */
function cloneLines(lines: Line[], vat: Record<string, number>): { lines: Line[]; vat: Record<string, number> } {
  const nv: Record<string, number> = {};
  const out = lines.map((l) => { const key = uuid(); if (vat[l.key] != null) nv[key] = vat[l.key]; return { ...l, key }; });
  return { lines: out, vat: nv };
}

/** Các chi nhánh trong `ids` đã có hàng (để hỏi trước khi chép đè). */
export const overwriteTargets = (c: Cart, ids: string[]) => ids.filter((id) => id !== c.si?.addressId && linesOf(c, id) > 0);

/** Chép đơn đang xem (dòng, chiết khấu, ghi chú, lý do, khung giờ, thuế) sang các chi nhánh `targets`; đè nếu đã có đơn. Không đổi chi nhánh đang xem. */
export function copyToBranches(c: Cart, targets: BranchRef[]): Cart {
  const si = c.si;
  if (!si) return c;
  const by = { ...byOf(c) };
  for (const t of targets) {
    if (!t.id || t.id === si.addressId) continue;
    const cl = cloneLines(c.lines, si.vat);
    by[t.id] = { lines: cl.lines, discount: c.discount, note: c.note, reason: si.reason, window: si.window, vat: cl.vat, uuid: uuid(), branch: t.label ?? by[t.id]?.branch };
  }
  return { ...c, si: { ...si, byBranch: Object.keys(by).length ? by : undefined } };
}

/** Bỏ mọi chi nhánh cất sẵn (đổi sang khách khác: chi nhánh của khách cũ không dùng được). */
export const clearOtherBranches = (c: Cart): Cart => (c.si?.byBranch ? { ...c, si: { ...c.si, byBranch: undefined } } : c);

/**
 * Đặt số lượng một hàng ở một chi nhánh (lưới hàng × chi nhánh). qty ≤ 0 → bỏ dòng. Chưa có dòng → thêm từ `proto`
 * (dòng của chính hàng đó ở chi nhánh khác: giữ đơn vị, giá sửa tay). Chi nhánh chưa có đơn → tạo giỏ cất mới.
 */
export function setBranchQty(c: Cart, addr: string, label: string | undefined, productId: number, qty: number, proto?: Line): Cart {
  const si = c.si as SiState;
  const edit = (lines: Line[]): Line[] => {
    // Một hàng có thể nằm ở nhiều dòng (mỗi lần thêm một dòng): ô lưới là TỔNG → gõ số mới thì dồn về dòng đầu, bỏ các dòng trùng còn lại
    const first = lines.find((l) => l.product.id === productId);
    if (first) return qty > 0 ? lines.flatMap((l) => (l === first ? [{ ...l, qty }] : l.product.id === productId ? [] : [l])) : lines.filter((l) => l.product.id !== productId);
    if (!(qty > 0) || !proto) return lines;
    return [...lines, { ...proto, key: uuid(), qty, discount: 0, discountReason: undefined, note: undefined }];
  };
  if (addr === (si.addressId ?? "")) return { ...c, lines: edit(c.lines) };
  const by = { ...byOf(c) };
  const b = by[addr] ?? emptyBranch(label, si.window);
  const lines = edit(b.lines);
  if (!lines.length && !filled({ ...b, lines })) delete by[addr]; else by[addr] = { ...b, lines, branch: label ?? b.branch };
  return { ...c, si: { ...si, byBranch: Object.keys(by).length ? by : undefined } };
}

/** Dòng mẫu của một hàng (tìm ở mọi chi nhánh) để thêm sang chi nhánh khác từ lưới. */
export function protoLine(c: Cart, productId: number): Line | undefined {
  const all = [c.lines, ...Object.values(byOf(c)).map((b) => b.lines)];
  for (const ls of all) { const l = ls.find((x) => x.product.id === productId); if (l) return l; }
  return undefined;
}

/** Mọi mã hàng đang có ở mọi chi nhánh của tab (để lấy giá một lần cho cả tab). */
export function allProductIds(c: Cart): number[] {
  return [...new Set([c.lines, ...Object.values(byOf(c)).map((b) => b.lines)].flat().map((l) => l.product.id))];
}

/**
 * Nạp NHIỀU chi nhánh một lượt vào tab (Theo mẫu): `list[i]` = giỏ của chi nhánh `list[i].id`; chi nhánh đầu thành chi nhánh đang xem.
 * Các chi nhánh đã có đơn trong tab bị ĐÈ bởi mẫu (người gọi đã hỏi); chi nhánh khác của tab giữ nguyên.
 */
export function loadBranches(c: Cart, list: { id: string; label?: string; lines: Line[]; vat?: Record<string, number>; note?: string }[]): Cart {
  const si = c.si as SiState;
  if (!list.length) return c;
  const by = { ...byOf(c) };
  // giỏ đang xem (nếu chi nhánh không bị đè) cất vào byBranch trước
  const over = new Set(list.map((x) => x.id));
  if (si.addressId && !over.has(si.addressId) && filled(snapshot(c))) by[si.addressId] = snapshot(c);
  for (const x of list) by[x.id] = { lines: x.lines, discount: 0, note: x.note ?? "", reason: "", window: si.window, vat: x.vat ?? {}, uuid: uuid(), branch: x.label };
  const first = by[list[0].id]; delete by[list[0].id];
  return load({ ...c, si: { ...si, addressId: list[0].id } }, list[0].id, first, by);
}

/** Đọc lại `byBranch` từ localStorage: bỏ mục hỏng, giữ kiểu. */
export function cleanByBranch(x: any): ByBranch | undefined {
  if (!x || typeof x !== "object") return undefined;
  const out: ByBranch = {};
  for (const [k, v] of Object.entries<any>(x)) {
    if (!v || typeof v !== "object" || !Array.isArray(v.lines) || typeof v.uuid !== "string") continue;
    const lines = v.lines.filter((l: any) => l && typeof l.key === "string" && l.product && Number.isInteger(l.product.id) && typeof l.unit === "string" && Number.isFinite(l.qty));
    const vat: Record<string, number> = {};
    if (v.vat && typeof v.vat === "object") for (const [a, b] of Object.entries(v.vat)) if (Number.isInteger(b)) vat[a] = b as number;
    out[k] = { lines, discount: Number(v.discount) || 0, note: typeof v.note === "string" ? v.note : "", reason: typeof v.reason === "string" ? v.reason : "", window: typeof v.window === "string" ? v.window : "", vat, uuid: v.uuid, ...(typeof v.branch === "string" ? { branch: v.branch } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Dòng của màn Đơn sỉ cũ (donsi: "Theo mẫu", báo giá, đơn cũ, sửa đơn) → dòng giỏ Bán hàng.
 * `keepPrice`: giữ đơn giá của dòng (báo giá, sửa đơn) bằng giá sửa tay của quầy; không thì giá lấy lại theo bảng giá khách.
 * Thuế của dòng đi kèm ở `vat` ([khoá dòng mới, bp]) khi `withVat`.
 */
export function gridToLine(l: { product: any; unit: string; qty: number; unitPrice?: number; vatRateBp?: number; note?: string }, o: { keepPrice?: boolean; withVat?: boolean } = {}): { line: Line; vat?: [string, number] } {
  const key = uuid();
  const line: Line = {
    key, product: l.product, unit: l.unit, qty: l.qty, discount: 0,
    ...(o.keepPrice && (l.unitPrice ?? 0) > 0 ? { priceOverride: l.unitPrice } : {}),
    ...(l.note?.trim() ? { note: l.note.trim().slice(0, 200) } : {}),
  };
  return { line, ...(o.withVat && l.vatRateBp != null ? { vat: [key, l.vatRateBp] as [string, number] } : {}) };
}

/**
 * Thêm tay một hàng vào giỏ (bấm hàng, quét mã, gợi ý tìm, chọn nhiều): LUÔN là dòng MỚI ở cuối giỏ, kể cả hàng đã có trong giỏ
 * (góp ý khách 12/12/2026: bắp cải 1 kg rồi gọi thêm 5 kg → hai dòng để khách biết gọi hai lần). `qty` trống = 1 (hàng cân: 1 kg).
 */
export function appendLine(lines: Line[], product: Line["product"], unit: string, qty?: number, key: string = uuid()): Line[] {
  return [...lines, { key, product, unit, qty: qty ?? 1, discount: 0 }];
}

/** Thêm dòng vào giỏ đang xem: trùng hàng + đơn vị thì thay số lượng (như nạp báo giá), không thì thêm cuối. */
export function mergeLines(cur: Line[], add: Line[]): Line[] {
  const out = [...cur];
  for (const l of add) {
    const i = out.findIndex((x) => x.product.id === l.product.id && x.unit === l.unit);
    if (i >= 0) out[i] = { ...out[i], qty: l.qty, ...(l.priceOverride != null ? { priceOverride: l.priceOverride } : {}) }; else out.push(l);
  }
  return out;
}
