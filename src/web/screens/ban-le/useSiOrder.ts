// Đơn sỉ ngay trong giỏ của màn Bán hàng (gom 2 luồng thành 1, góp ý khách 8/12 mục 6–7).
// Máy chủ vẫn hai cách ghi sổ: bán tại quầy POST /pos/orders (trừ kho ngay) và đơn sỉ POST /b2b/orders (giữ hàng → giao → hoá đơn).
// Hook này chỉ lo phần ĐƠN SỈ của một giỏ: định giá lại theo khách (bảng giá kênh b2b), tính tiền hàng / thuế / tổng, xem trước
// hạn mức, kiểm trùng, lưu (nháp / giữ hàng) và lưu nhiều tab. Hàm thuần (dựng thân yêu cầu, kiểm hợp lệ, tổng) dùng chung với
// màn Đơn sỉ cũ qua donsi/order/model.ts — không chép lại.
//
// Trạng thái riêng của từng tab giỏ nằm ở `Cart.si` (Pos.tsx, lưu cùng giỏ trong localStorage): mỗi tab = một đơn = một chi nhánh.
// Chiết khấu cả đơn + ghi chú đơn dùng chung `Cart.discount` / `Cart.note` của giỏ.
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, get, post, put } from "../../api";
import { openPdf } from "../../download";
import { todayVN, uuid } from "../../format";
import { toast } from "../../components/toast";
import { useAsync, useDebounced } from "../../components/ui";
import { gridAmount, linesFor, sugLabel, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import { batchItem, hopLeTab, linesToSave, newTab, orderBody, tong, totalKg, type FLine, type Tab } from "../donsi/order/model";
import type { Cart, Line } from "../Pos";
import type { Branch } from "./Checkout";
import { allProductIds, branchCart, branchCount, cartsToSave, cleanByBranch, type ByBranch } from "./si-branches";

/** Trạng thái đơn sỉ của MỘT tab giỏ. `on` = công tắc "Đơn sỉ (giao sau)". */
export type SiState = {
  on: boolean;
  /** chi nhánh giao (id địa chỉ khách, chuỗi như màn Đơn sỉ cũ); "" = chưa chọn */
  addressId: string; branch?: string;
  /** ngày giao YYYY-MM-DD, mặc định ngày mai (giờ VN) */
  date: string; window: string;
  /** lý do chiết khấu (bắt buộc khi có chiết khấu dòng / cả đơn) */
  reason: string;
  /** thuế GTGT theo dòng (key dòng → bp; -1 KCT, -2 KKK); dòng chưa chọn lấy thuế mặc định của hàng */
  vat: Record<string, number>;
  /** mã khách đã tự bật công tắc (không tự bật lại sau khi người bán gạt về "Thu tiền ngay") */
  auto?: number;
  /** báo giá làm nguồn (gửi kèm quoteId khi lưu) — dành cho bước nạp từ báo giá */
  quoteId?: number;
  /** nhiều chi nhánh trong MỘT tab: giỏ của các chi nhánh KHÔNG đang xem (xem si-branches.ts) */
  byBranch?: ByBranch;
  /** đang SỬA đơn sỉ có sẵn (`/pos?suaDon=:id`): lưu bằng PUT /b2b/orders/:id */
  orderId?: number; orderCode?: string; orderStatus?: string;
};
export const newSi = (on = false, over: Partial<SiState> = {}): SiState => ({ on, addressId: "", date: todayVN(1), window: "", reason: "", vat: {}, ...over });

/** Đọc lại `si` từ localStorage: bỏ giá trị lạ, giữ kiểu. */
export function cleanSi(x: any): SiState | undefined {
  if (!x || typeof x !== "object") return undefined;
  const vat: Record<string, number> = {};
  if (x.vat && typeof x.vat === "object") for (const [k, v] of Object.entries(x.vat)) if (Number.isInteger(v)) vat[k] = v as number;
  return {
    on: x.on === true, addressId: typeof x.addressId === "string" ? x.addressId : "", ...(typeof x.branch === "string" ? { branch: x.branch } : {}),
    date: typeof x.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date >= todayVN(0) ? x.date : todayVN(1) /* ngày giao đã qua → mặc định lại ngày mai */, window: typeof x.window === "string" ? x.window : "",
    reason: typeof x.reason === "string" ? x.reason : "", vat, ...(Number.isInteger(x.auto) ? { auto: x.auto } : {}), ...(Number.isInteger(x.quoteId) ? { quoteId: x.quoteId } : {}),
    ...(cleanByBranch(x.byBranch) ? { byBranch: cleanByBranch(x.byBranch) } : {}),
    ...(Number.isInteger(x.orderId) ? { orderId: x.orderId, ...(typeof x.orderCode === "string" ? { orderCode: x.orderCode } : {}), ...(typeof x.orderStatus === "string" ? { orderStatus: x.orderStatus } : {}) } : {}),
  };
}
export const siOf = (c: Cart): SiState => c.si ?? newSi();

/** Alt+S: bật/tắt công tắc Đơn sỉ (F1–F10 đã dùng). Dùng e.code để đúng cả khi Alt đổi ký tự (macOS). */
export const isSiKey = (e: KeyboardEvent) => e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyS";

/**
 * Khách sỉ — tiêu chí tự bật công tắc Đơn sỉ: khách có TỪ 2 CHI NHÁNH đang dùng, HOẶC có HẠN MỨC NỢ > 0.
 * Lấy từ `/pos/customers/:id/debts` (quyền pos.sell, cùng nguồn với ô Ghi nợ / chọn chi nhánh của panel thanh toán).
 * Không dùng "bảng giá sỉ" vì bảng giá có thể áp cho cả khách lẻ theo nhóm / khung giờ — dễ báo nhầm.
 */
export function useWholesale(customerId: number | null | undefined, enabled: boolean) {
  const r = useAsync(() => (enabled && customerId ? get(`/pos/customers/${customerId}/debts`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [customerId, enabled]);
  const d: any = r.data;
  if (!enabled || !customerId || !d || d.customer?.id !== customerId) return null;
  const branches = Array.isArray(d.branches) ? d.branches.length : 0;
  const limit = Number(d.customer?.creditLimit) || 0;
  return branches >= 2 || limit > 0 ? { branches, limit } : null;
}

const factorOf = (p: ProductLite, unit: string) => (unit === p.baseUnit ? 1000 : p.units?.find((u) => u.unit === unit)?.factorMilli ?? 1000);

/** Giỏ → tab đơn sỉ (kiểu của màn Đơn sỉ cũ) để dùng lại `hopLeTab` / `tong` / `orderBody` / `batchItem`.
 *  `tpl` = dòng báo giá (kênh b2b) theo mã hàng; hàng chưa có báo giá dùng chỗ giữ tạm (giá 0) và `ready` = false. */
export function cartToTab(c: Cart, tpl: Map<number, GridLine>): { tab: Tab; lines: FLine[]; ready: boolean } {
  const si = siOf(c);
  let ready = true;
  const lines: FLine[] = c.lines.map((l: Line) => {
    const t = tpl.get(l.product.id);
    if (!t) ready = false;
    const base: GridLine = t ?? { key: l.key, product: l.product as unknown as ProductLite, unit: l.unit, qty: l.qty, unitPrice: 0, listPrice: null, source: "none", vatRateBp: Number(l.product.vatRateBp ?? 500) };
    const g: GridLine = {
      ...base, key: l.key, product: l.product as unknown as ProductLite, unit: l.unit, qty: l.qty,
      // giá sửa tay của quầy (VND / đơn vị chính) giữ nguyên; hàng chưa có bảng giá sỉ dùng giá gợi ý từ giá nhập (như thêm hàng ở màn Đơn sỉ)
      unitPrice: l.priceOverride ?? (base.source === "suggested" && base.sug ? base.sug.suggested : 0),
      vatRateBp: si.vat[l.key] ?? base.vatRateBp,
    };
    // giảm giá dòng của quầy là số tiền; đơn sỉ lưu theo phần vạn (discountBp)
    const gross = gridAmount(g);
    const disc = l.discount > 0 && gross > 0 ? Math.min(10000, Math.max(1, Math.round((l.discount * 10000) / gross))) : 0;
    return { ...g, disc, note: (l.note ?? "").trim().slice(0, 200) };
  });
  const lineReason = c.lines.find((l) => l.discount > 0 && l.discountReason?.trim())?.discountReason?.trim() ?? "";
  const tab = newTab({
    key: c.id, uuid: c.cartId, customerId: c.customer ? String(c.customer.id) : "", addressId: si.addressId, branch: si.branch, date: si.date, window: si.window,
    note: c.note.trim(), discount: c.discount, discountReason: si.reason.trim() || lineReason, lines, mode: "tim", modePicked: true, ...(si.quoteId ? { quoteId: si.quoteId } : {}),
    // dòng số lượng 0 (hàng của "Theo mẫu" chưa nhập) tự bỏ khi lưu; chi nhánh không có dòng nào có số lượng thì báo "chưa nhập số lượng"
    tplTab: true, ...(si.orderId ? { orderId: si.orderId, status: si.orderStatus } : {}),
  });
  return { tab, lines, ready };
}

/** Giá mặc định theo bảng giá khách của từng hàng (đơn vị chính) — để dòng giỏ biết giá "gốc" khi sửa tay / so sánh. */
export const listPriceOf = (t: GridLine) => (t.source === "suggested" && t.sug ? t.sug.suggested : t.listPrice ?? 0);

export type SiSaved = { id: number; code: string; status?: string };
export type SaveAllResult = { saved: string[]; failed: { cartId: string; message: string }[]; blocked: any | null; orderIds: number[] };

type Params = {
  cart: Cart; /** mọi tab giỏ — để cộng công nợ các tab cùng khách và "Lưu tất cả" */ tabs: Cart[];
  /** công tắc đang bật (và không phải điện thoại): chỉ khi đó mới gọi máy chủ */ enabled: boolean;
  patch: (p: Partial<SiState>) => void;
  /** đã ghi đơn (nháp / giữ hàng / bị chặn hạn mức nhưng đơn đã lưu): bỏ giỏ đó. `cartId` có thể là mã giỏ ảo của một chi nhánh (`tab::addressId`, xem si-branches.ts); `addressId` = chi nhánh vừa lưu. */ onSaved: (cartId: string, addressId?: string) => void;
};

export function useSiOrder({ cart, tabs, enabled, patch, onSaved }: Params) {
  const si = siOf(cart);
  const cid = cart.customer?.id ?? null;
  const [busy, setBusy] = useState(false);
  const [block, setBlock] = useState<any>(null);
  const [err, setErr] = useState("");

  // hồ sơ khách (nhóm khách + danh sách chi nhánh); cd.loading true lúc đầu → chờ xong mới định giá
  const cd = useAsync(() => (enabled && cid ? get(`/customers/${cid}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [enabled, cid]);
  const cust: any = (cd.data as any)?.id === cid ? cd.data : null;
  const groupId: number | null = cust?.customerGroupId ?? null;
  const branches: Branch[] = useMemo(() => ((cust?.addresses ?? []) as any[]).filter((a) => a.active !== false || String(a.id) === si.addressId)
    .map((a) => ({ id: a.id, code: a.code ?? null, label: a.label, address: a.address, isDefault: !!a.isDefault, printNote: a.printNote })), [cust, si.addressId]);
  // chọn khách → chi nhánh: chỉ tự chọn khi khách có ĐÚNG MỘT chi nhánh; nhiều chi nhánh thì người bán phải chọn (không giao nhầm chi nhánh)
  useEffect(() => {
    if (!enabled || !cust) return;
    const cur = branches.find((b) => String(b.id) === si.addressId);
    if (!cur && branches.length === 1) patch({ addressId: String(branches[0].id), branch: branches[0].label });
    else if (!cur && si.addressId) patch({ addressId: "", branch: undefined });
    else if (cur && cur.label !== si.branch) patch({ branch: cur.label });
  }, [enabled, cust, branches, si.addressId]); // eslint-disable-line

  const wins = useAsync(() => (enabled ? get("/b2b/delivery-windows", undefined, { silent: true }).then((r: any) => r.windows as string[]).catch(() => [] as string[]) : Promise.resolve([] as string[])), [enabled]);
  const pls = useAsync(() => (enabled && cid ? get("/price-lists/applicable", { channel: "b2b", customerId: cid }, { silent: true }).then((r: any) => (r?.current?.name as string) ?? null).catch(() => null) : Promise.resolve(null)), [enabled, cid]);

  // báo giá kênh b2b cho các hàng trong giỏ (một lệnh cho cả nhóm hàng chưa có); đổi khách → hỏi lại cả giỏ
  const [tpl, setTpl] = useState<{ for: string; m: Map<number, GridLine> }>({ for: "", m: new Map() });
  const tplKey = `${cid ?? 0}|${groupId ?? 0}`;
  const prodKey = allProductIds(cart).join(","); // giá lấy một lần cho cả tab (mọi chi nhánh)
  const allLines = [cart.lines, ...Object.values(si.byBranch ?? {}).map((b) => b.lines)].flat();
  useEffect(() => {
    if (!enabled || !cid || cd.loading) return;
    let live = true;
    const have = tpl.for === tplKey ? tpl.m : new Map<number, GridLine>();
    const miss = [...new Map(allLines.filter((l) => !have.has(l.product.id)).map((l) => [l.product.id, l.product as unknown as ProductLite])).values()];
    if (tpl.for === tplKey && !miss.length) return;
    (async () => {
      const gs = miss.length ? await linesFor(miss, { groupId, customerId: cid }) : [];
      if (!live) return;
      setTpl((cur) => { const m = new Map(cur.for === tplKey ? cur.m : []); gs.forEach((g, i) => m.set(miss[i].id, g)); return { for: tplKey, m }; });
    })().catch(() => { if (live) setTpl((cur) => ({ for: tplKey, m: cur.for === tplKey ? cur.m : new Map() })); });
    return () => { live = false; };
  }, [enabled, cid, cd.loading, tplKey, prodKey]); // eslint-disable-line
  const tplMap = tpl.for === tplKey ? tpl.m : new Map<number, GridLine>();

  const { tab, lines, ready } = useMemo(() => cartToTab(cart, tplMap), [cart, tpl, tplKey]); // eslint-disable-line
  const so = useMemo(() => tong(lines, cart.discount), [lines, cart.discount]);
  const kg = useMemo(() => totalKg(lines), [lines]);
  /** Thành tiền từng dòng (sau chiết khấu dòng, trước thuế) — bảng giỏ ở chế độ Đơn sỉ hiện số này cho khớp với tổng. */
  const rowNet = useMemo(() => new Map(lines.map((l) => [l.key, gridAmount(l) - Math.round((gridAmount(l) * l.disc) / 10000)])), [lines]);
  /** Giá theo bảng giá sỉ của khách (đơn vị chính) theo mã hàng — thay cho `/prices/quote` kênh quầy khi ở Đơn sỉ. */
  const listByProduct = useMemo(() => { const o: Record<number, number> = {}; tplMap.forEach((t, id) => { o[id] = listPriceOf(t); }); return o; }, [tpl, tplKey]); // eslint-disable-line
  /** Nhãn nguồn của giá trên (dòng gợi ý giá dưới ô đơn giá): "Bảng giá sỉ" / "Giá lần trước (dd/mm)" / "Gợi ý từ giá nhập …". */
  /** "Giá chung" của hàng đang dùng giá gợi ý — dòng gợi ý dưới ô giá cho chọn lại. */
  const generalByProduct = useMemo(() => { const o: Record<number, number> = {}; tplMap.forEach((t, id) => { if (t.sug?.generalPrice) o[id] = t.sug.generalPrice; }); return o; }, [tpl, tplKey]); // eslint-disable-line
  const listLabelByProduct = useMemo(() => { const o: Record<number, string> = {}; tplMap.forEach((t, id) => { o[id] = t.source === "suggested" ? sugLabel(t.sug) : "Bảng giá sỉ"; }); return o; }, [tpl, tplKey]); // eslint-disable-line

  // nhiều chi nhánh trong một tab: số dòng + tiền từng chi nhánh (đang xem lấy từ `so`), tổng cả tab
  const multi = !!si.byBranch && Object.keys(si.byBranch).length > 0;
  const perBranch = useMemo(() => {
    const o: Record<string, { n: number; total: number; ready: boolean }> = {};
    if (!multi) return o;
    for (const id of [si.addressId, ...Object.keys(si.byBranch ?? {})]) {
      const r = cartToTab(branchCart(cart, id), tplMap);
      o[id] = { n: r.lines.filter((l) => l.qty > 0).length, total: tong(linesToSave(r.tab), r.tab.discount).total, ready: r.ready };
    }
    return o;
  }, [cart, tpl, tplKey, multi]); // eslint-disable-line
  const grand = multi ? Object.values(perBranch).reduce((s, x) => s + x.total, 0) : so.total;
  /** Tab (kiểu màn Đơn sỉ cũ) của một chi nhánh bất kỳ của khách — cho lưới hàng × chi nhánh. */
  const branchTab = (addr: string): Tab => ({ ...cartToTab(branchCart(cart, addr), tplMap).tab, key: addr, addressId: addr });

  // công nợ chung công ty mẹ: cộng cả các tab sỉ MỚI khác của cùng khách (tab đã từng mở ở phiên này; tab chưa mở tính 0 — máy chủ vẫn chặn đúng khi lưu)
  const totalsRef = useRef(new Map<string, number>());
  totalsRef.current.set(cart.id, grand);
  const sameCust = tabs.filter((x) => x.id === cart.id || (siOf(x).on && x.customer?.id === cid && x.lines.length));
  const amount = sameCust.reduce((s, x) => s + (totalsRef.current.get(x.id) ?? 0), 0);
  const soDon = Math.max(1, sameCust.reduce((n, x) => n + Math.max(1, branchCount(x)), 0));
  const amountD = useDebounced(amount, 400);
  const prev = useAsync(() => (enabled && cid ? get("/b2b/credit-preview", { customerId: cid, amount: amountD }, { silent: true }).catch(() => null) : Promise.resolve(null)), [enabled, cid, amountD]);
  const cp: any = cid ? prev.data : null;
  const over = !!cp && (cp.overBy > 0 || cp.overdueCount > 0);
  const dup = useAsync(
    () => (enabled && cid && si.addressId && si.date ? get("/b2b/duplicate-check", { customerId: cid, addressId: si.addressId, deliveryDate: si.date }, { silent: true }).then((r: any) => r.duplicates as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])),
    [enabled, cid, si.addressId, si.date],
  );

  /** Lý do không lưu được lúc này ("" = lưu được) — nút lưu khoá + hiện câu này. */
  const problem = !cart.lines.length ? "Chưa có hàng trong giỏ" : !cart.customer ? "Chọn khách hàng" : !ready ? "Đang lấy giá theo khách…" : hopLeTab(tab);

  const clearErr = () => setErr("");
  const printNote = (ids: number[], label: string) => ids.length ? { label, onClick: () => { void openPdf("/b2b/print/delivery-notes", { orderIds: ids, withPrice: false }, "phieu-giao.pdf"); } } : undefined;

  /** Lưu MỘT giỏ: nháp hoặc giữ hàng. Thành công → xoá giỏ tab đó (ở lại màn Bán hàng) + thông báo kèm "In phiếu giao". */
  const save = async (opts: { draft?: boolean } = {}): Promise<SiSaved | null> => {
    if (busy) return null;
    if (problem) { setErr(problem); toast(problem, "error"); return null; }
    setBusy(true); setErr("");
    try {
      let o: any;
      if (si.orderId) { // sửa đơn có sẵn: PUT; đơn nháp mà bấm "Lưu & giữ hàng" thì xác nhận sau khi lưu (như màn Đơn sỉ cũ)
        o = await put(`/b2b/orders/${si.orderId}`, orderBody(tab), { silent: true });
        if (!opts.draft && si.orderStatus === "draft") o = await post(`/b2b/orders/${si.orderId}/confirm`, {}, { silent: true });
      } else o = await post("/b2b/orders", { ...orderBody(tab), clientUuid: cart.cartId, ...(opts.draft ? { draft: true } : {}) }, { silent: true });
      toast(opts.draft ? `Đã lưu nháp ${o.code}` : si.orderId ? `Đã lưu thay đổi ${o.code}` : `Đã lưu đơn sỉ ${o.code}`, "ok", opts.draft ? undefined : printNote([Number(o.id)], "In phiếu giao"));
      onSaved(cart.id, si.addressId);
      return { id: Number(o.id), code: o.code, status: o.status };
    } catch (ex) {
      if (ex instanceof ApiError && ex.code === "credit_blocked") { setBlock({ ...(ex.details ?? {}), customerId: cid }); onSaved(cart.id, si.addressId); } // đơn đã lưu nhưng chưa giữ hàng, chờ chủ duyệt
      else { const m = (ex as Error).message || "Không lưu được đơn"; setErr(m); toast(m, "error"); }
      return null;
    } finally { setBusy(false); }
  };

  /**
   * Dựng tab từ các giỏ BẤT KỲ (giỏ ảo của chi nhánh hoặc tab không đang mở): hồ sơ khách + báo giá hỏi MỘT lần cho mỗi khách
   * (hợp các hàng của mọi giỏ cùng khách), không hỏi lại theo từng chi nhánh.
   */
  const resolveMany = async (cs: Cart[]): Promise<{ tab: Tab; ready: boolean }[]> => {
    const groups = new Map<number | null, Cart[]>();
    for (const c of cs) { const k = c.customer?.id ?? null; groups.set(k, [...(groups.get(k) ?? []), c]); }
    const maps = new Map<number | null, Map<number, GridLine>>();
    for (const [id, list] of groups) {
      const m = new Map<number, GridLine>();
      if (id) {
        const cu: any = await get(`/customers/${id}`, undefined, { silent: true }).catch(() => null);
        const ps = [...new Map(list.flatMap((c) => c.lines).map((l) => [l.product.id, l.product as unknown as ProductLite])).values()];
        const gs = await linesFor(ps, { groupId: cu?.customerGroupId ?? null, customerId: id });
        gs.forEach((g, i) => m.set(ps[i].id, g));
      }
      maps.set(id, m);
    }
    return cs.map((c) => { if (c.id === cart.id) return { tab, ready }; const r = cartToTab(c, maps.get(c.customer?.id ?? null)!); return { tab: r.tab, ready: r.ready }; });
  };

  /**
   * Lưu nhiều tab giỏ một lượt ("Lưu tất cả"). Cùng khách + cùng ngày giao + khác chi nhánh → MỘT lô nguyên tử (`/b2b/orders/batch`,
   * hoặc có đơn nào lỗi thì không tạo đơn nào); còn lại lưu độc lập từng tab, tab lỗi giữ lại. Tab được lưu thì gọi `onSaved(cartId)`.
   */
  const saveAll = async (carts: Cart[]): Promise<SaveAllResult> => {
    const res: SaveAllResult = { saved: [], failed: [], blocked: null, orderIds: [] };
    if (busy || !carts.length) return res;
    setBusy(true); setErr("");
    try {
      const resolved = await resolveMany(carts);
      const rs = carts.map((c, i) => ({ c, ...resolved[i] }));
      for (const r of rs) {
        const e = !r.ready ? "Chưa lấy được giá" : hopLeTab(r.tab);
        if (e) { const m = `${r.tab.branch ?? "Giỏ"}: ${e}`; toast(m, "error"); res.failed.push({ cartId: r.c.id, message: m }); return res; } // chưa lưu gì: sửa rồi lưu lại
      }
      const first = rs[0].tab;
      const batchable = rs.length > 1 && rs.every((r) => r.tab.customerId === first.customerId && r.tab.date === first.date) && new Set(rs.map((r) => r.tab.addressId)).size === rs.length;
      if (batchable) {
        try {
          const r: any = await post("/b2b/orders/batch", { customerId: Number(first.customerId), deliveryDate: first.date, source: "sheet", clientUuid: uuid(), allowDuplicate: false, orders: rs.map((x) => batchItem(x.tab)), columnsToRemember: [] }, { silent: true });
          if (r.creditBlocked) { res.blocked = { approvalId: r.approvalId, batchId: r.batchId, customerId: Number(first.customerId) }; setBlock(res.blocked); toast("Lô vượt hạn mức — đã gửi chủ cửa hàng duyệt", "info"); }
          else {
            res.orderIds = (r.orders ?? []).map((o: any) => Number(o.id)).filter(Boolean);
            toast(`Đã lưu ${r.orders.length} đơn sỉ · lô ${r.batchId}`, "ok", printNote(res.orderIds, `In phiếu giao cho ${res.orderIds.length} chi nhánh`));
          }
          for (const x of rs) { res.saved.push(x.c.id); onSaved(x.c.id, x.tab.addressId); }
        } catch (ex) {
          const aid = (ex instanceof ApiError ? (ex.details as any)?.addressId : null) as number | null;
          const bad = aid != null ? rs.find((x) => Number(x.tab.addressId) === aid) : null;
          const m = `Chưa lưu đơn nào${bad ? ` — ${bad.tab.branch ?? "chi nhánh"}` : ""}: ${(ex as Error).message || "Không lưu được lô đơn"}`;
          toast(m, "error"); res.failed.push({ cartId: bad?.c.id ?? rs[0].c.id, message: m });
        }
        return res;
      }
      for (const x of rs) {
        try {
          const o: any = await post("/b2b/orders", { ...orderBody(x.tab), clientUuid: x.tab.uuid }, { silent: true });
          res.saved.push(x.c.id); res.orderIds.push(Number(o.id)); onSaved(x.c.id, x.tab.addressId);
        } catch (ex) {
          if (ex instanceof ApiError && ex.code === "credit_blocked") { res.saved.push(x.c.id); res.blocked = { ...(ex.details ?? {}), customerId: x.c.customer?.id ?? null }; onSaved(x.c.id, x.tab.addressId); }
          else res.failed.push({ cartId: x.c.id, message: `${x.tab.branch ?? "Đơn"}: ${(ex as Error).message || "Không lưu được"}` });
        }
      }
      if (res.blocked) setBlock(res.blocked);
      if (res.failed.length) toast(`Đã lưu ${res.saved.length}/${rs.length} đơn. Chưa lưu được: ${res.failed.map((f) => f.message).join("; ")}`, "error");
      else if (!res.blocked) toast(`Đã lưu ${res.saved.length} đơn sỉ`, "ok", printNote(res.orderIds, `In phiếu giao cho ${res.orderIds.length} đơn`));
      return res;
    } finally { setBusy(false); }
  };

  return {
    // dữ liệu khách
    cust, branches, branchesLoading: cd.loading, windows: wins.data ?? [], priceListName: pls.data ?? null,
    // dòng + tiền
    tab, lines, ready, totals: so, totalOf: (id: string) => totalsRef.current.get(id), kg, rowNet, listByProduct, listLabelByProduct, generalByProduct,
    // nhiều chi nhánh trong tab: số dòng + tiền từng chi nhánh, tổng cả tab, tab (kiểu Đơn sỉ cũ) của một chi nhánh, các giỏ cần lưu
    perBranch, grand, branchTab, cartsToSave,
    // hạn mức, trùng đơn
    credit: cp, over, soDon, dup: dup.data ?? [],
    // lưu
    problem, error: err, clearError: clearErr, busy, save, saveAll,
    block, clearBlock: () => setBlock(null),
  };
}
export type SiOrder = ReturnType<typeof useSiOrder>;
