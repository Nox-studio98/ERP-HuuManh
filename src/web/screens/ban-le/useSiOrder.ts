// Đơn sỉ ngay trong giỏ của màn Bán hàng (gom 2 luồng thành 1, góp ý khách 8/12 mục 6–7).
// Máy chủ vẫn hai cách ghi sổ: bán tại quầy POST /pos/orders (trừ kho ngay) và đơn sỉ POST /b2b/orders (giữ hàng → giao → hoá đơn).
// Hook này chỉ lo phần ĐƠN SỈ của một giỏ: định giá lại theo khách (bảng giá kênh b2b), tính tiền hàng / thuế / tổng, xem trước
// hạn mức, kiểm trùng, lưu (nháp / giữ hàng) và lưu nhiều tab. Hàm thuần (dựng thân yêu cầu, kiểm hợp lệ, tổng) dùng chung với
// màn Đơn sỉ cũ qua donsi/order/model.ts — không chép lại.
//
// Trạng thái riêng của từng tab giỏ nằm ở `Cart.si` (Pos.tsx, lưu cùng giỏ trong localStorage): mỗi tab = một đơn = một chi nhánh.
// Chiết khấu cả đơn + ghi chú đơn dùng chung `Cart.discount` / `Cart.note` của giỏ.
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, get, post } from "../../api";
import { openPdf } from "../../download";
import { todayVN, uuid } from "../../format";
import { toast } from "../../components/toast";
import { useAsync, useDebounced } from "../../components/ui";
import { gridAmount, linesFor, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import { batchItem, hopLeTab, newTab, orderBody, tong, totalKg, type FLine, type Tab } from "../donsi/order/model";
import type { Cart, Line } from "../Pos";
import type { Branch } from "./Checkout";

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
  };
}
export const siOf = (c: Cart): SiState => c.si ?? newSi();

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
  /** đã ghi đơn (nháp / giữ hàng / bị chặn hạn mức nhưng đơn đã lưu): xoá giỏ tab đó */ onSaved: (cartId: string) => void;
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
  const prodKey = cart.lines.map((l) => l.product.id).join(",");
  useEffect(() => {
    if (!enabled || !cid || cd.loading) return;
    let live = true;
    const have = tpl.for === tplKey ? tpl.m : new Map<number, GridLine>();
    const miss = [...new Map(cart.lines.filter((l) => !have.has(l.product.id)).map((l) => [l.product.id, l.product as unknown as ProductLite])).values()];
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

  // công nợ chung công ty mẹ: cộng cả các tab sỉ MỚI khác của cùng khách (tab đã từng mở ở phiên này; tab chưa mở tính 0 — máy chủ vẫn chặn đúng khi lưu)
  const totalsRef = useRef(new Map<string, number>());
  totalsRef.current.set(cart.id, so.total);
  const sameCust = tabs.filter((x) => x.id === cart.id || (siOf(x).on && x.customer?.id === cid && x.lines.length));
  const amount = sameCust.reduce((s, x) => s + (totalsRef.current.get(x.id) ?? 0), 0);
  const soDon = Math.max(1, sameCust.length);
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
      const o: any = await post("/b2b/orders", { ...orderBody(tab), clientUuid: cart.cartId, ...(opts.draft ? { draft: true } : {}) }, { silent: true });
      toast(opts.draft ? `Đã lưu nháp ${o.code}` : `Đã lưu đơn sỉ ${o.code}`, "ok", opts.draft ? undefined : printNote([Number(o.id)], "In phiếu giao"));
      onSaved(cart.id);
      return { id: Number(o.id), code: o.code, status: o.status };
    } catch (ex) {
      if (ex instanceof ApiError && ex.code === "credit_blocked") { setBlock({ ...(ex.details ?? {}), customerId: cid }); onSaved(cart.id); } // đơn đã lưu nhưng chưa giữ hàng, chờ chủ duyệt
      else { const m = (ex as Error).message || "Không lưu được đơn"; setErr(m); toast(m, "error"); }
      return null;
    } finally { setBusy(false); }
  };

  /** Dựng tab từ một giỏ BẤT KỲ (tab không đang mở): hỏi hồ sơ khách + báo giá rồi dựng như tab đang mở. */
  const resolveCart = async (c: Cart): Promise<{ tab: Tab; ready: boolean }> => {
    if (c.id === cart.id) return { tab, ready };
    const id = c.customer?.id ?? null;
    const cu: any = id ? await get(`/customers/${id}`, undefined, { silent: true }).catch(() => null) : null;
    const ps = [...new Map(c.lines.map((l) => [l.product.id, l.product as unknown as ProductLite])).values()];
    const gs = id ? await linesFor(ps, { groupId: cu?.customerGroupId ?? null, customerId: id }) : [];
    const m = new Map<number, GridLine>(); gs.forEach((g, i) => m.set(ps[i].id, g));
    const r = cartToTab(c, m);
    return { tab: r.tab, ready: r.ready };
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
      const rs = await Promise.all(carts.map(async (c) => ({ c, ...(await resolveCart(c)) })));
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
          for (const x of rs) { res.saved.push(x.c.id); onSaved(x.c.id); }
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
          res.saved.push(x.c.id); res.orderIds.push(Number(o.id)); onSaved(x.c.id);
        } catch (ex) {
          if (ex instanceof ApiError && ex.code === "credit_blocked") { res.saved.push(x.c.id); res.blocked = { ...(ex.details ?? {}), customerId: x.c.customer?.id ?? null }; onSaved(x.c.id); }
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
    tab, lines, ready, totals: so, totalOf: (id: string) => totalsRef.current.get(id), kg, rowNet, listByProduct,
    // hạn mức, trùng đơn
    credit: cp, over, soDon, dup: dup.data ?? [],
    // lưu
    problem, error: err, clearError: clearErr, busy, save, saveAll,
    block, clearBlock: () => setBlock(null),
  };
}
export type SiOrder = ReturnType<typeof useSiOrder>;
