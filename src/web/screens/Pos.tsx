import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { vatRateText, type TaxType } from "../../worker/lib/customer-vat";
import { ApiError, get, items, onMutate, post } from "../api";
import { PosSearchIndex } from "../lib/pos-search";
import { openPdf } from "../download";
import { Banner, Button, DecInput, EmptyState, Input, MoneyInput, Select, Sheet, TextArea, useAsync, useDebounced } from "../components/ui";
import { Scanner } from "../components/Scanner";
import { Receipt } from "../components/Receipt";
import { posVat } from "./ban-le/pos-vat";
import { toast } from "../components/toast";
import { fmtDate, fmtDateTime, fmtTime, money, qtyText, unitLabel, uuid, withShown, NUM_LOCALE } from "../format";
import { useQueue, syncQueue } from "../offline";
import { navigate, setQuery, useSearch, useSearchChange } from "../router";
import { createScanDetector, loadScannerSettings, saveScannerSettings, type ScannerSettings } from "../scanner";
import { CheckoutDialog, type Branch, type Charge, type Cust, type Preview } from "./ban-le/Checkout";
import { QuickAddDialog } from "./ban-le/QuickAdd";
import { CashMoveDialog } from "./ban-le/CashMoveDialog";
import { DenomCounter, denomsTotal, type Denoms } from "./ban-le/kit";
import { MobileCart } from "./ban-le/MobileCart";
import { MobileBar } from "./ban-le/MobileBar";
import { MobileCheckout } from "./ban-le/MobileCheckout";
import { PromoPanel } from "./ban-le/PromoPanel";
import { PosDesk, type BatchPayApi, type DeskApi, type MatrixApi, type PosMode, type VatLock } from "./ban-le/PosDesk";
import type { PriceHint } from "./ban-le/price-edit";
import { MobileOpenShift } from "./ban-le/MobileShift";
import { useMobile } from "./ban-le/mobile-kit";
import { QuickWeightSheet } from "./ban-le/MobileCart";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { WeighDialog } from "./ban-le/WeighDialog";
import { DiscountDialog } from "./ban-le/DiscountDialog";
import { PosDeliverySheet } from "../components/PosDeliverySheet";
import { PosDebtSheet } from "../components/PosDebtSheet";
import { PosQuickReturnSheet } from "../components/PosQuickReturnSheet";
import { allowNegativeNow, overStockText, useAuth, useCan } from "../store";
import { SkeletonCard, SkeletonRows, SkeletonTiles } from "../components/skeleton";
import { confirmDialog } from "../components/confirm";
import SiTools from "./ban-le/SiTools";
import BranchStrip, { type BranchStripItem } from "./ban-le/BranchStrip";
import {
  allProductIds, appendLine, branchCart, clearOtherBranches, copyToBranches,
  filledBranches, hasOtherBranchLines, loadBranches, overwriteTargets, protoLine,
  setBranchQty, switchBranch,
} from "./ban-le/si-branches";
import { noteDefaultVat, productsByIds, sugLabel, type Suggest } from "./b2b/OrderLines";
import { newTab, type FLine, type Tab as MatrixTab } from "./donsi/order/model";
import type { MatrixRow } from "./donsi/order/templates";
import { peekHandoff, setHandoff, type Handoff } from "./donsi/order/handoff";
import { cleanSi, newSi, siOf, type SiState } from "./ban-le/useSiOrder";

export type Unit = { unit: string; factorMilli: number; barcode?: string };
export type Product = { id: number; sku: string; name: string; baseUnit: string; sellByWeight: boolean | number; barcode?: string; units?: Unit[]; availableMilli?: number; price?: number | { unitPrice: number } | null; avgCost?: number; [k: string]: any };
export const priceOf = (p: Product) => (typeof p.price === "number" ? p.price : p.price?.unitPrice ?? 0);
const factor = (p: Product, unit: string) => (unit === p.baseUnit ? 1000 : p.units?.find((u) => u.unit === unit)?.factorMilli ?? 1000);
const unitPrice = (p: Product, unit: string) => Math.round((priceOf(p) * factor(p, unit)) / 1000);

export type Line = {
  key: string; product: Product; unit: string; qty: number; discount: number;
  note?: string; tareId?: number; discountReason?: string;
  /** Giá sửa tay (VND / đơn vị chính, quyền sales.price_edit) — gửi unitPriceOverride */ priceOverride?: number;
  /** Giá sửa tay theo đúng đơn vị bán của dòng (khi unit ≠ baseUnit, tránh lệch làm tròn thành tiền) */ pricePerUnitOverride?: { unit: string; price: number };
  /** Thuế suất dòng (bp) chọn tay — trống = theo mặt hàng / 0% */ vatRateBp?: number;
};
/** Đơn giá theo đơn vị của dòng, tính cả giá sửa tay (dùng cho tab không đang mở — tab đang mở dùng `shown`). */
const lineUnitPrice = (l: Line) =>
  l.pricePerUnitOverride && l.pricePerUnitOverride.unit === l.unit
    ? l.pricePerUnitOverride.price
    : Math.round(((l.priceOverride ?? priceOf(l.product)) * factor(l.product, l.unit)) / 1000);
/** Một hoá đơn đang lập (tab). `cartId` là clientUuid khi gửi đơn — mỗi tab một mã riêng nên hàng đợi offline đúng từng tab. */
export type Cart = {
  id: string; lines: Line[]; cartId: string; discount: number; note: string; customer: Cust | null; sellerId: number | null; charges: Charge[];
  /** Bảng giá chọn tay (null = tự động theo khách, nhóm khách, khung giờ) */ priceListId?: number | null;
  /** Khuyến mãi chọn tay (null = tự động lấy tốt nhất) */ promoPick?: number | null;
  /** Trạng thái chi nhánh của giỏ này (addressId, byBranch…) */ si?: SiState;
};
const MAX_TABS = 10;
const TABS_KEY = "hm_pos_tabs";
const newCart = (): Cart => ({ id: uuid(), lines: [], cartId: uuid(), discount: 0, note: "", customer: null, sellerId: null, charges: [] });
function loadTabs(): { tabs: Cart[]; active: string } {
  try {
    const j = JSON.parse(localStorage.getItem(TABS_KEY) ?? "null");
    const tabs: Cart[] = (Array.isArray(j?.tabs) ? j.tabs : []).filter((t: any) => t && typeof t.id === "string" && typeof t.cartId === "string" && Array.isArray(t.lines)).slice(0, MAX_TABS)
      .map((t: any) => ({
        id: t.id, cartId: t.cartId, lines: t.lines, discount: Number(t.discount) || 0, note: typeof t.note === "string" ? t.note : "", customer: t.customer ?? null,
        sellerId: typeof t.sellerId === "number" ? t.sellerId : null,
        charges: (Array.isArray(t.charges) ? t.charges : []).filter((x: any) => x && typeof x.key === "string" && typeof x.name === "string" && Number.isInteger(x.amount) && x.amount > 0),
        si: cleanSi(t.si),
      }));
    if (tabs.length) return { tabs, active: tabs.some((t) => t.id === j.active) ? j.active : tabs[0].id };
  } catch { /* hỏng hoặc bị chặn → chạy với 1 tab trống */ }
  const c = newCart();
  return { tabs: [c], active: c.id };
}
/** Có hộp thoại / BottomSheet (cả hai là <dialog open>) hoặc Sheet cũ đang mở: phím tắt và máy quét không được chen vào. */
const MODAL_OPEN = ".sheet-back, dialog[open]";
let saved = loadTabs();
const VIEW_KEY = "hm_pos_view";
const POS_CATALOG_PAGE = 1000;
const POS_CATALOG_MAX_PAGES = 3; // tối đa 3.000 mặt hàng nạp 1 lần vào RAM; vượt ngưỡng tự rơi về tìm kiếm máy chủ có stale-guard
async function loadPosCatalog(): Promise<{ items: Product[]; truncated: boolean }> {
  const out: Product[] = [];
  let cursor = 0;
  for (let page = 0; page < POS_CATALOG_MAX_PAGES; page++) {
    const r = await get("/products/pos-catalog", { active: 1, limit: POS_CATALOG_PAGE, ...(cursor ? { cursor } : {}) }, { silent: true });
    noteDefaultVat(r);
    const chunk = items<Product>(r);
    out.push(...chunk);
    if (!r?.nextCursor || chunk.length === 0) return { items: out, truncated: false };
    cursor = Number(r.nextCursor);
  }
  return { items: out, truncated: true };
}
/** Chưa mở ca: vẫn bán được ngay (ghi nợ, chuyển khoản, QR, 0đ chờ giá); chỉ bắt buộc mở ca khi thu tiền mặt vào két. */
const NO_SHIFT = { id: 0, openedAt: null };
const loadView = (): PosMode => { try { const v = localStorage.getItem(VIEW_KEY); return v === "grid" ? "grid" : "list"; } catch { return "list"; } };
let lastShift: any = null;

type QuoteMeta = { listLabel?: string; generalPrice?: number; source?: "price_list" | "suggested" | "none" };
type BatchResult = {
  paymentMode: "credit" | "transfer" | "cash";
  total: number;
  customerName: string;
  orders: { id: number; code: string; addressId: number; addressLabel: string; total: number; invoiceCode: string | null }[];
};
type BulkMeta = Pick<Handoff, "columnsToRemember" | "aliasesToRemember" | "unmatchedNames">;

/**
 * Màn Bán hàng 1 luồng (13/12/2026): gộp bán lẻ và đơn sỉ thành MỘT quy trình 1 bước duy nhất.
 * - Không cần mở ca để vào màn bán (chỉ mở ca khi thu tiền mặt).
 * - Không phân biệt sỉ/lẻ, không giữ hàng / xác nhận soạn: bấm hoàn tất là trừ kho, ghi thu/nợ và in hoá đơn A4 ngay.
 * - Hỗ trợ đầy đủ giá riêng + giá gợi ý theo khách, dòng chờ giá (0đ), Theo mẫu, Ảnh/Zalo/Excel và chốt nhiều chi nhánh 1 lượt.
 */
export default function Pos() {
  const [stored, setStored] = useState<PosMode>(loadView);
  const choose = useCallback((m: PosMode) => {
    setStored(m);
    try { localStorage.setItem(VIEW_KEY, m); } catch { /* bỏ qua */ }
    navigate("/pos", true);
  }, []);
  return <Retail mode={stored} onMode={choose} />;
}

function Retail({ mode, onMode }: { mode: PosMode; onMode: (m: PosMode) => void }) {
  const can = useCan();
  const shift = useAsync(async () => {
    try { const r = await get("/shifts/current", undefined, { silent: true }); return r?.shift ?? r?.id ? (r.shift ?? r) : null; }
    catch (e) { if (e instanceof ApiError && (e.status === 404 || e.code === "not_found")) return null; throw e; }
  }, []);
  useEffect(() => { if (!shift.loading) lastShift = shift.err ? null : shift.data ?? null; }, [shift.loading, shift.data, shift.err]);
  const s = shift.loading ? lastShift : shift.data;
  if (shift.loading && lastShift === null) return <SkeletonTiles count={12} label="Đang tải màn bán hàng" />;
  const openShift = s && s.status !== "closed" ? s : NO_SHIFT;
  return <Sell shift={openShift} onShiftChanged={shift.reload} canOpenShift={can("pos.shift")} pview={mode} chooseView={onMode} />;
}

function OpenShiftForm({ onOpened, allowed, onClose }: { onOpened: () => void; allowed: boolean; onClose?: () => void }) {
  const mobile = useMobile();
  const [cash, setCash] = useState(0), [busy, setBusy] = useState(false), [byDenom, setByDenom] = useState(mobile), [denoms, setDenoms] = useState<Denoms>({});
  const auth = useAuth();
  const last = useAsync(async () => { try { return (await get("/shifts/last", undefined, { silent: true }))?.shift ?? null; } catch { return null; } }, []);
  const l = last.data;
  const open = async () => {
    setBusy(true);
    try {
      await post("/shifts/open", { openingCash: cash, ...(byDenom ? { denoms: Object.fromEntries(Object.entries(denoms).filter(([, n]) => n > 0)) } : {}) });
      toast("Đã mở ca", "ok");
      window.dispatchEvent(new Event("hm:shift"));
      onOpened();
    } catch { /* api đã báo */ } finally { setBusy(false); }
  };
  if (mobile) {
    return <MobileOpenShift storeLine={`${auth.user?.storeName ? auth.user.storeName + " · " : ""}${auth.user?.fullName ?? ""}`} allowed={allowed} busy={busy} last={l ?? null} lastLoading={last.loading}
      byDenom={byDenom} onByDenom={(v) => { setByDenom(v); if (v) setCash(denomsTotal(denoms)); }} denoms={denoms} onDenoms={(d) => { setDenoms(d); setCash(denomsTotal(d)); }} cash={cash} onCash={setCash} onOpen={open} />;
  }
  return (
    <div className="stack">
      <div className="muted">{auth.user?.storeName ? `${auth.user.storeName} · ` : ""}{auth.user?.fullName ?? ""} · {fmtDate(new Date().toISOString())}</div>
      <div className="muted small">Đếm tiền mặt đầu ca trong két để mở ca bán tiền mặt. Bán chuyển khoản hoặc ghi nợ không cần mở ca.</div>
      <Switch label="Đếm theo mệnh giá" value={byDenom} onChange={(v) => { setByDenom(v); if (v) setCash(denomsTotal(denoms)); }} />
      {byDenom
        ? <DenomCounter value={denoms} onChange={(d) => { setDenoms(d); setCash(denomsTotal(d)); }} />
        : <MoneyInput label="Tiền đầu ca (₫)" value={cash} onChange={setCash} hint={l ? `Gợi ý: ca trước kiểm đếm ${money(l.countedCash)}` : undefined} />}
      {l && (l.keptCash ?? l.countedCash) > 0 && !byDenom && cash !== (l.keptCash ?? l.countedCash) && (
        <div><Button size="sm" variant="soft" onClick={() => setCash(l.keptCash ?? l.countedCash)}>Dùng {l.keptCash != null ? "số tiền giữ lại" : "số tiền"} ca trước ({money(l.keptCash ?? l.countedCash)})</Button></div>
      )}
      {last.loading ? <SkeletonCard bare lines={2} /> : l ? (
        <div className="small muted">Ca gần nhất #{l.id} · {fmtDateTime(l.openedAt)} → {fmtTime(l.closedAt)} · doanh thu {money(l.revenue)}</div>
      ) : null}
      {!allowed && <div className="err">Bạn không có quyền mở ca.</div>}
      <div className="row" style={{ gap: 8 }}>
        {onClose && <Button variant="ghost" onClick={onClose}>Để sau</Button>}
        <Button size="lg" className="grow" loading={busy} disabled={!allowed} onClick={open}>Mở ca</Button>
      </div>
    </div>
  );
}

function Sell({ shift, onShiftChanged, canOpenShift, pview, chooseView }: { shift: any; onShiftChanged: () => void; canOpenShift: boolean; pview: PosMode; chooseView: (m: PosMode) => void }) {
  const mobile = useMobile();
  const [openShiftDlg, setOpenShiftDlg] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [weighKey, setWeighKey] = useState<string | null>(null), [discKey, setDiscKey] = useState<string | null>(null);
  const [multi, setMulti] = useState(false), [picked, setPicked] = useState<Map<number, Product>>(new Map());
  const tare = useAsync(async () => { try { return await get("/tare-types", undefined, { silent: true }); } catch { return { enabled: false, items: [] }; } }, []);
  const tareOf = (l: Line) => (tare.data?.enabled && l.tareId ? (tare.data.items.find((t: any) => t.id === l.tareId)?.tareMilli ?? 0) : 0);
  const auth = useAuth();
  const can = useCan();
  const [tabs, setTabs] = useState<Cart[]>(saved.tabs);
  const [activeId, setActiveId] = useState(saved.active);
  const tab = tabs.find((t) => t.id === activeId) ?? tabs[0];
  const { lines, cartId, discount, note, customer, sellerId, charges } = tab;
  const promoPick = tab.promoPick ?? null;
  const patch = (f: (t: Cart) => Partial<Cart>) => setTabs((ts) => ts.map((t) => (t.id === tab.id ? { ...t, ...f(t) } : t)));
  const setLines = (u: Line[] | ((l: Line[]) => Line[])) => patch((t) => ({ lines: typeof u === "function" ? u(t.lines) : u }));
  const setDiscount = (n: number) => patch(() => ({ discount: n }));
  const setPromoPick = (id: number | null) => patch(() => ({ promoPick: id }));
  const setNote = (v: string) => patch(() => ({ note: v }));
  const patchCart = (f: (c: Cart) => Cart) => setTabs((ts) => ts.map((t) => (t.id === tab.id ? f(t) : t)));
  const patchSi = (p: Partial<SiState>) => setTabs((ts) => ts.map((t) => (t.id === tab.id ? { ...t, si: { ...(t.si ?? newSi()), ...p } } : t)));
  const setCustomer = async (c: Cust | null) => {
    if (c?.id !== tab.customer?.id && hasOtherBranchLines(tab) && !(await confirmDialog({ title: "Đổi khách?", message: "Giỏ này đang có đơn của nhiều chi nhánh của khách cũ. Đổi khách sẽ bỏ các đơn chi nhánh đó (chi nhánh đang xem được giữ lại hàng).", confirmLabel: "Đổi khách", cancelLabel: "Giữ khách cũ", danger: true }))) return;
    patch((t) => ({ customer: c, ...(t.si ? { si: { ...t.si, addressId: "", branch: undefined, quoteId: undefined, byBranch: undefined } } : {}) }));
  };
  const priceListId = tab.priceListId ?? null;
  const setPriceListId = (id: number | null) => patch(() => ({ priceListId: id }));
  const setSellerId = (id: number | null) => patch(() => ({ sellerId: id }));
  const setCharges = (u: Charge[] | ((c: Charge[]) => Charge[])) => patch((t) => ({ charges: typeof u === "function" ? u(t.charges) : u }));
  useEffect(() => {
    saved = { tabs, active: tab.id };
    try { localStorage.setItem(TABS_KEY, JSON.stringify(saved)); } catch { /* đầy bộ nhớ / chế độ riêng tư */ }
  }, [tabs, tab.id]);

  const [pickCustomer, setPickCustomer] = useState(false);
  const [chargeSheet, setChargeSheet] = useState(false);
  const [debtSheet, setDebtSheet] = useState(false);
  const [quickReturn, setQuickReturn] = useState(false);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [groupId, setGroupId] = useState(0);
  const groups = useAsync(() => get("/product-groups", undefined, { silent: true }).then((r) => items<{ id: number; name: string; parentId?: number | null }>(r)).catch(() => [] as { id: number; name: string; parentId?: number | null }[]), []);
  // Tải danh mục gọn nhẹ 1 lần vào RAM (Map O(1) + Prefix Trie O(L)) → gõ tìm tức thì 0ms, không nháy kết quả cũ 1s
  const catalog = useAsync(loadPosCatalog, []);
  const reloadCatalogRef = useRef(catalog.reload);
  reloadCatalogRef.current = catalog.reload;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onMutate((path) => {
      if (!/^\/(products|prices|orders|pos\/orders|stock-docs|inventory|returns|imports)/.test(path)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; reloadCatalogRef.current(); }, 350);
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, []);
  const localReady = !!catalog.data && !catalog.data.truncated;
  const useServerFallback = !!catalog.data?.truncated || !!catalog.err;
  const serverQ = useServerFallback ? dq.trim() : "";
  const serverGroup = useServerFallback ? groupId : 0;
  const serverProds = useAsync(async () => {
    if (!useServerFallback) return null;
    const r = await get("/products", { sort: "relevance", q: serverQ, limit: 60, active: 1, ...(serverGroup ? { groupId: serverGroup } : {}) });
    noteDefaultVat(r);
    return { query: serverQ, groupId: serverGroup, items: items<Product>(r) };
  }, [useServerFallback, serverQ, serverGroup]);
  const allowedGroups = useMemo(() => {
    if (!groupId) return undefined;
    const set = new Set<number>([groupId]);
    for (const g of groups.data ?? []) if (g.parentId === groupId) set.add(g.id);
    return set;
  }, [groupId, groups.data]);
  const searchIndex = useMemo(() => new PosSearchIndex(catalog.data?.items ?? []), [catalog.data]);
  const localResult = useMemo(() => {
    if (!localReady) return null;
    return searchIndex.search(q, { groupIdSet: allowedGroups, limit: q.trim() ? 60 : 5000 });
  }, [localReady, searchIndex, q, allowedGroups]);
  const serverStale = useServerFallback && (serverProds.loading || serverProds.data?.query !== q.trim() || serverProds.data?.groupId !== groupId);
  const posProducts = localReady ? (localResult?.items ?? []) : serverStale ? [] : (serverProds.data?.items ?? []);
  const posProductsLoading = localReady ? false : (catalog.loading || serverStale);
  const [view, setView] = useState<"products" | "cart">("products");
  const [scan, setScan] = useState(false);
  const [quickKey, setQuickKey] = useState<string | null>(null);
  const [focusReq, setFocusReq] = useState<{ key: string; n: number } | null>(null);
  const [asking, setAsking] = useState<{ p: Product; unit?: string } | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false), [quickCust, setQuickCust] = useState(false), [cartPromo, setCartPromo] = useState<Preview | null>(null);
  const [delivery, setDelivery] = useState(false);
  const [receipt, setReceipt] = useState<{ order: any; names: Record<number, string> } | null>(null);
  const [settings, setSettings] = useState(false);
  const [scanCfg, setScanCfg] = useState<ScannerSettings>(loadScannerSettings);
  const queue = useQueue();
  const hasLinesRef = useRef(false);
  const multiBranchRef = useRef(false);
  const bulkMetaRef = useRef<Record<string, BulkMeta>>({});

  useEffect(() => {
    if (!mobile || checkout) return;
    document.body.classList.add("pos-m-on");
    return () => document.body.classList.remove("pos-m-on");
  }, [mobile, checkout]);

  const sellers = useAsync(() => get("/pos/sellers", undefined, { silent: true }).then((r) => items<{ id: number; name: string }>(r)).catch(() => null), []);
  const creditCfg = useAsync(() => get("/pos/credit-config", undefined, { silent: true }).catch(() => null), []);
  const creditEnabled = !!creditCfg.data?.enabled;
  const custDebts = useAsync(() => (customer ? get(`/pos/customers/${customer.id}/debts`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [customer?.id]);
  const custBranches: Branch[] = useMemo(() => (custDebts.data?.customer?.id === customer?.id ? (custDebts.data?.branches ?? []) : []), [custDebts.data, customer?.id]);

  // Đồng bộ chi nhánh đang chọn khi chọn khách có chi nhánh
  const si = siOf(tab);
  useEffect(() => {
    if (!customer || !custDebts.data || custDebts.data.customer?.id !== customer.id) return;
    if (!custBranches.length) {
      if (si.addressId) patchSi({ addressId: "", branch: undefined });
      return;
    }
    const cur = custBranches.find((b) => String(b.id) === si.addressId);
    if (!cur) {
      const def = custBranches.find((b) => b.isDefault) ?? custBranches[0];
      patchSi({ addressId: String(def.id), branch: def.label });
    } else if (cur.label !== si.branch) {
      patchSi({ branch: cur.label });
    }
  }, [customer?.id, custBranches, si.addressId]); // eslint-disable-line

  const activeAddrId = useMemo(() => {
    const n = Number(si.addressId);
    if (n > 0 && custBranches.some((b) => b.id === n)) return n;
    return custBranches.length ? (custBranches.find((b) => b.isDefault) ?? custBranches[0]).id : null;
  }, [si.addressId, custBranches]);

  const live = useRef({ tabs, tab }); live.current = { tabs, tab };
  const addTab = () => {
    if (live.current.tabs.length >= MAX_TABS) { toast(`Tối đa ${MAX_TABS} hoá đơn cùng lúc`, "info"); return; }
    const c = newCart(); setTabs((ts) => [...ts, c]); setActiveId(c.id); setView("products");
  };
  const gotoTab = (i: number) => { const t = live.current.tabs[i]; if (t) { setActiveId(t.id); setView("products"); } };
  const closeTab = async (id: string) => {
    const t = live.current.tabs.find((x) => x.id === id);
    if (!t) return;
    if ((t.lines.length || hasOtherBranchLines(t)) && !(await confirmDialog({ title: "Đóng hoá đơn còn hàng?", message: "Hoá đơn này còn hàng trong giỏ. Đóng tab sẽ bỏ giỏ hàng.", confirmLabel: "Đóng và bỏ giỏ", cancelLabel: "Giữ lại", danger: true }))) return;
    const ts = live.current.tabs;
    if (!ts.some((x) => x.id === id)) return;
    delete bulkMetaRef.current[id];
    if (ts.length <= 1) { const c = newCart(); setTabs([c]); setActiveId(c.id); return; }
    const i = ts.findIndex((x) => x.id === id), rest = ts.filter((x) => x.id !== id);
    setTabs(rest);
    if (id === live.current.tab.id) setActiveId(rest[Math.min(i, rest.length - 1)].id);
  };
  const finishTab = (id: string) => {
    delete bulkMetaRef.current[id];
    const ts = live.current.tabs;
    if (ts.length <= 1) { const c = newCart(); setTabs([c]); setActiveId(c.id); return; }
    const i = ts.findIndex((x) => x.id === id), rest = ts.filter((x) => x.id !== id);
    setTabs(rest);
    if (id === live.current.tab.id) setActiveId(rest[Math.min(i, rest.length - 1)].id);
  };
  const openCart = (f: (base: Cart) => Cart): boolean => {
    if (live.current.tabs.length >= MAX_TABS) return false;
    const n = f(newCart()); setTabs((ts) => [...ts, n]); setActiveId(n.id); setView("products"); return true;
  };
  useEffect(() => { if (!tabs.some((t) => t.id === activeId)) setActiveId(tabs[0].id); }, [tabs, activeId]);

  const keyApi = useRef({ addTab, gotoTab }); keyApi.current = { addTab, gotoTab };
  const mobileRef = useRef(mobile); mobileRef.current = mobile;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (document.querySelector(MODAL_OPEN)) return;
      const focusSearch = (sel: boolean) => { const el = document.querySelector("[data-pos-search]") as HTMLInputElement | null; el?.focus(); if (sel) el?.select(); };
      if (e.key === "F1" || (e.key === "F3" && mobileRef.current)) { e.preventDefault(); keyApi.current.addTab(); }
      else if (e.key === "F2" || (e.key === "F3" && !mobileRef.current)) { e.preventDefault(); focusSearch(false); }
      else if (e.key === "F4") { e.preventDefault(); setPickCustomer(true); }
      else if (e.key === "F7") { e.preventDefault(); setScan(true); }
      else if (e.key === "F6") { e.preventDefault(); focusSearch(true); }
      else if (e.key === "F8") { e.preventDefault(); (document.querySelector("[data-pos-discount]") as HTMLInputElement | null)?.focus(); }
      else if (e.key === "F10" && hasLinesRef.current && !multiBranchRef.current) { e.preventDefault(); (document.querySelector('[data-testid="pos-delivery"]') as HTMLButtonElement | null)?.click(); }
      else if (e.key === "F9" && (hasLinesRef.current || multiBranchRef.current)) {
        e.preventDefault();
        if (multiBranchRef.current) {
          (document.querySelector(mobileRef.current ? '[data-testid="m-batch-open"]:not(:disabled)' : '[data-testid="pos-batch-pay"]:not(:disabled)') as HTMLButtonElement | null)?.click();
        } else if (mobileRef.current) setCheckout(true);
        else (document.querySelector('[data-testid="pos-pay"]:not(:disabled)') as HTMLButtonElement | null)?.click();
      }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); keyApi.current.gotoTab(Number(e.key) - 1); }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  // Báo giá gộp 1 luồng (POST /prices/quote-batch unified=true): áp bảng giá pos+b2b+all + giá gợi ý theo khách + gợi ý sửa giá cho TẤT CẢ chi nhánh trong tab
  const [quotePrices, setQuotePrices] = useState<Record<number, number>>({});
  const [quoteMeta, setQuoteMeta] = useState<Record<number, QuoteMeta>>({});
  const [priceHints, setPriceHints] = useState<Record<string, PriceHint>>({});
  const allProdIds = useMemo(() => allProductIds(tab), [tab]);
  const allProdKey = allProdIds.join(",");
  useEffect(() => {
    if (!allProdIds.length || !can("prices.view_sell")) {
      setQuotePrices({}); setQuoteMeta({}); setPriceHints({}); return;
    }
    let liveReq = true;
    const t = setTimeout(() => {
      post("/prices/quote-batch", {
        productIds: allProdIds, channel: "pos", unified: true, hints: true,
        ...(customer ? { customerId: customer.id } : {}),
        ...(priceListId ? { priceListId } : {}),
      }, { silent: true })
        .then((r: any) => {
          if (!liveReq) return;
          const pr: Record<number, number> = {};
          const mt: Record<number, QuoteMeta> = {};
          const itMap = r?.items ?? {};
          for (const id of allProdIds) {
            const it = itMap[String(id)];
            if (!it) {
              pr[id] = 0;
              mt[id] = { source: "none" };
            } else {
              pr[id] = Number(it.unitPrice ?? 0);
              mt[id] = {
                source: it.source === "suggested" ? "suggested" : "price_list",
                listLabel: it.source === "suggested" ? sugLabel(it as Suggest) : "Bảng giá",
                generalPrice: it.generalPrice,
              };
            }
          }
          setQuotePrices(pr);
          setQuoteMeta(mt);
          setPriceHints(r?.hints ?? {});
        })
        .catch(() => { /* giữ giá hiện có khi mất mạng */ });
    }, 150);
    return () => { liveReq = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id, allProdKey, priceListId]);

  const [pls, setPls] = useState<{ items: { id: number; name: string }[]; current: { id: number; name: string } | null } | null>(null);
  useEffect(() => {
    let liveReq = true;
    get("/price-lists/applicable", { channel: "pos", customerId: customer?.id }, { silent: true }).then((r) => { if (liveReq) setPls(r); }).catch(() => { if (liveReq) setPls(null); });
    return () => { liveReq = false; };
  }, [customer?.id]);
  useEffect(() => { if (priceListId && pls && !pls.items.some((x) => x.id === priceListId)) setPriceListId(null); }, [pls]); // eslint-disable-line

  const listBaseOf = (p: Product) => (p.id in quotePrices ? quotePrices[p.id] : priceOf(p));
  const effBaseOf = (l: Line) => l.priceOverride ?? listBaseOf(l.product);
  const shown = useMemo(() => lines.map((l) => {
    const list = listBaseOf(l.product);
    const eff = l.priceOverride ?? list;
    return l.product.id in quotePrices || l.priceOverride != null ? { ...l, product: { ...l.product, price: eff, listPrice: list } } : l;
  }), [lines, quotePrices]); // eslint-disable-line react-hooks/exhaustive-deps

  const canEditPrice = can("sales.price_edit");
  const setLinePrice = (key: string, perUnit: number | null) => setLines((ls) => ls.map((l) => {
    if (l.key !== key) return l;
    const list = listBaseOf(l.product);
    const f = factor(l.product, l.unit);
    const base = perUnit == null ? null : Math.round((perUnit * 1000) / f);
    const { priceOverride: _old, pricePerUnitOverride: _oldPu, ...rest } = l;
    if (base == null || (base === list && list > 0 && (f === 1000 || perUnit === Math.round((list * f) / 1000)))) return rest;
    return { ...rest, priceOverride: base, ...(f !== 1000 && perUnit != null ? { pricePerUnitOverride: { unit: l.unit, price: perUnit } } : {}) };
  }));

  // Thuế GTGT theo loại khách (12/12/2026)
  const vatBpCache = useRef(new Map<number, { bp: number; taxType: TaxType }>());
  const vatMode = useAsync(async () => {
    try {
      const r = (await get("/pos-vat-mode", customer ? { customerId: customer.id } : undefined, { silent: true })) as { byCustomer: boolean; b2bByCustomer: boolean; bp: number; taxType: TaxType };
      vatBpCache.current.set(customer?.id ?? 0, { bp: r.bp, taxType: r.taxType });
      return r;
    } catch {
      const k = vatBpCache.current.get(customer?.id ?? 0);
      return { byCustomer: true, b2bByCustomer: true, bp: k?.bp ?? 500, taxType: k?.taxType ?? ("personal" as TaxType) };
    }
  }, [customer?.id]);
  const vatLock: VatLock | null = vatMode.data && vatMode.data.byCustomer ? { bp: vatMode.data.bp, taxType: vatMode.data.taxType, hasCustomer: !!customer } : null;

  const perUnitOf = (l: Line) =>
    l.pricePerUnitOverride && l.pricePerUnitOverride.unit === l.unit
      ? l.pricePerUnitOverride.price
      : Math.round((effBaseOf(l) * factor(l.product, l.unit)) / 1000);
  const activeLines = useMemo(() => shown.filter((l) => l.qty > 0), [shown]);
  const subtotal = useMemo(() => activeLines.reduce((s, l) => s + Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * perUnitOf(l)) - l.discount, 0), [activeLines, tare.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const chargesTotal = charges.reduce((s, c) => s + c.amount, 0);
  const vat = useMemo(() => posVat(activeLines.map((l) => Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * perUnitOf(l)) - l.discount), activeLines.map((l) => vatLock?.bp ?? l.vatRateBp ?? 0), discount), [activeLines, discount, tare.data, vatLock?.bp]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = Math.max(0, subtotal - discount) + vat.total + chargesTotal;
  const count = lines.length;

  // Nhiều chi nhánh trong 1 tab (khách ≥ 2 chi nhánh)
  const [gridFor, setGridFor] = useState<string | null>(null);
  const gridOn = gridFor === tab.id && custBranches.length > 1;
  const labelOfBranch = (id: string) => custBranches.find((b) => String(b.id) === id)?.label;
  const pickBranch = (id: string) => { if (id) patchCart((c) => switchBranch({ ...c, si: siOf(c) }, id, labelOfBranch(id))); };

  const calcCartTotal = (ls: Line[], disc: number, chs: Charge[]) => {
    const pos = ls.filter((l) => l.qty > 0);
    const nets = pos.map((l) => {
      const up = perUnitOf(l);
      return Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * up) - l.discount;
    });
    const sub = nets.reduce((s, n) => s + n, 0);
    const vt = posVat(nets, pos.map((l) => vatLock?.bp ?? l.vatRateBp ?? 0), disc).total;
    return Math.max(0, sub - disc) + vt + chs.reduce((s, ch) => s + ch.amount, 0);
  };

  const tabWithSi = useMemo(() => ({ ...tab, si }), [tab, si]);
  const filledAddrs = useMemo(() => filledBranches(tabWithSi), [tabWithSi]);
  const multiCount = filledAddrs.length;
  hasLinesRef.current = activeLines.length > 0;
  multiBranchRef.current = multiCount >= 2;

  const branchStripItems: BranchStripItem[] = useMemo(() => custBranches.map((b) => {
    const id = String(b.id);
    const bc = branchCart(tabWithSi, id);
    const n = bc.lines.filter((l) => l.qty > 0).length;
    return { id, code: b.code, label: b.label, lines: n, total: n > 0 ? calcCartTotal(bc.lines, bc.discount, id === si.addressId ? charges : []) : null };
  }), [custBranches, tabWithSi, quotePrices, vatLock?.bp, charges, si.addressId]); // eslint-disable-line react-hooks/exhaustive-deps

  const matrixTabs: MatrixTab[] = useMemo(() => {
    if (!gridOn) return [];
    return custBranches.map((b) => {
      const id = String(b.id);
      const bc = branchCart(tabWithSi, id);
      const flines: FLine[] = bc.lines.map((l) => {
        const up = effBaseOf(l);
        const gross = Math.round((up * Math.round(l.qty * factor(l.product, l.unit))) / 1000);
        const disc = l.discount > 0 && gross > 0 ? Math.min(10000, Math.max(1, Math.round((l.discount * 10000) / gross))) : 0;
        return { key: l.key, product: l.product as any, unit: l.unit, qty: l.qty, unitPrice: up, listPrice: up, source: up > 0 ? "price_list" : "none", vatRateBp: vatLock?.bp ?? l.vatRateBp ?? 0, disc, note: l.note ?? "" };
      });
      return newTab({ key: id, uuid: bc.cartId, customerId: customer ? String(customer.id) : "", addressId: id, branch: b.label, lines: flines, discount: bc.discount, tplTab: true });
    });
  }, [gridOn, custBranches, tabWithSi, quotePrices, vatLock?.bp, customer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const branchMatrix: MatrixApi | null = gridOn ? {
    tabs: matrixTabs,
    codes: Object.fromEntries(custBranches.map((b) => [String(b.id), b.code])),
    onQty: (addr: string, row: MatrixRow, qty: number) => patchCart((c) => setBranchQty({ ...c, si: siOf(c) }, addr, labelOfBranch(addr), row.productId, qty, protoLine({ ...c, si: siOf(c) }, row.productId))),
    onOpen: (addr: string) => { pickBranch(addr); setGridFor(null); },
  } : null;

  const branchStripEl = custBranches.length > 1 ? (
    <BranchStrip
      items={branchStripItems}
      activeId={si.addressId}
      onPick={pickBranch}
      overwrite={(ids) => overwriteTargets(tabWithSi, ids)}
      onCopy={(ids) => { patchCart((c) => copyToBranches({ ...c, si: siOf(c) }, ids.map((id) => ({ id, label: labelOfBranch(id) })))); toast(`Đã chép đơn sang ${ids.length} chi nhánh`, "ok"); }}
      gridOn={gridOn}
      onGrid={(on) => setGridFor(on ? tab.id : null)}
      compact={mobile}
    />
  ) : undefined;

  // Chốt nhiều chi nhánh 1 bước (POST /pos/orders/batch)
  const [batchMode, setBatchMode] = useState<"credit" | "transfer" | "cash">("credit");
  useEffect(() => { if (!creditEnabled && batchMode === "credit") setBatchMode("transfer"); }, [creditEnabled, batchMode]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchErr, setBatchErr] = useState("");
  const [batchNeedReason, setBatchNeedReason] = useState(false);
  const [batchReason, setBatchReason] = useState("");
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null);
  const [mBatchOpen, setMBatchOpen] = useState(false);
  const [printingBatch, setPrintingBatch] = useState(false);
  const batchUuidRef = useRef<{ sig: string; uuid: string }>({ sig: "", uuid: uuid() });

  const batchSummary = useMemo(() => {
    if (multiCount < 2) return { total: 0, pendingPriceCount: 0 };
    let sum = 0, pending = 0;
    for (const addr of filledAddrs) {
      const bc = branchCart(tabWithSi, addr);
      sum += calcCartTotal(bc.lines, bc.discount, addr === si.addressId ? charges : []);
      for (const l of bc.lines) if (l.qty > 0 && effBaseOf(l) === 0) pending++;
    }
    return { total: sum, pendingPriceCount: pending };
  }, [multiCount, filledAddrs, tabWithSi, quotePrices, vatLock?.bp, charges, si.addressId]); // eslint-disable-line react-hooks/exhaustive-deps

  const linePayload = (l: Line) => {
    const list = listBaseOf(l.product);
    const eff = l.priceOverride ?? list;
    const pu = l.pricePerUnitOverride && l.pricePerUnitOverride.unit === l.unit ? l.pricePerUnitOverride.price : null;
    return {
      productId: l.product.id, unit: l.unit,
      qty: tareOf(l) ? Math.max(0.001, Math.round((l.qty - tareOf(l) / 1000) * 1000) / 1000) : l.qty,
      ...(tareOf(l) ? { tareMilli: tareOf(l) } : {}),
      ...(l.discount ? { discount: l.discount, ...(l.discountReason ? { discountReason: l.discountReason } : {}) } : {}),
      ...(l.note?.trim() ? { note: l.note.trim().slice(0, 200) } : {}),
      ...(l.priceOverride != null
        ? { unitPriceOverride: l.priceOverride, ...(pu != null ? { unitPricePerUnit: pu } : {}), ...(l.priceOverride === 0 ? { pendingPrice: true } : {}) }
        : eff === 0 ? { unitPriceOverride: 0, pendingPrice: true } : {}),
      ...(l.vatRateBp != null ? { vatRateBp: l.vatRateBp } : {}),
    };
  };

  const submitBatch = async () => {
    if (batchBusy || !customer || multiCount < 2) return;
    if (batchMode === "cash" && shift.id === 0) { toast("Thu tiền mặt cần mở ca trước", "error"); setOpenShiftDlg(true); return; }
    const orders = filledAddrs.map((addr) => {
      const bc = branchCart(tabWithSi, addr);
      const chs = addr === si.addressId ? charges : [];
      return {
        addressId: Number(addr),
        ...(bc.note.trim() ? { note: bc.note.trim() } : {}),
        ...(bc.discount > 0 ? { discount: bc.discount } : {}),
        ...(chs.length ? { charges: chs.map((c) => ({ ...(c.chargeTypeId ? { chargeTypeId: c.chargeTypeId } : { name: c.name }), amount: c.amount })) } : {}),
        lines: bc.lines.filter((l) => l.qty > 0).map(linePayload),
      };
    });
    if (orders.some((o) => !Number.isInteger(o.addressId) || o.addressId <= 0)) {
      setBatchErr("Có chi nhánh chưa hợp lệ — hãy chọn lại chi nhánh."); return;
    }
    const sig = JSON.stringify([customer.id, batchMode, orders]);
    if (batchUuidRef.current.sig !== sig) batchUuidRef.current = { sig, uuid: uuid() };
    const bulkMeta = bulkMetaRef.current[tab.id];
    setBatchBusy(true); setBatchErr("");
    try {
      const r: any = await post("/pos/orders/batch", {
        clientUuid: batchUuidRef.current.uuid,
        customerId: customer.id,
        ...(priceListId ? { priceListId } : {}),
        paymentMode: batchMode,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(sellers.data && sellerId != null && sellerId !== auth.user?.id && sellers.data.some((x) => x.id === sellerId) ? { sellerId } : {}),
        ...(batchReason.trim().length >= 3 ? { overrideReason: batchReason.trim() } : {}),
        orders,
        ...(bulkMeta?.columnsToRemember?.length ? { columnsToRemember: bulkMeta.columnsToRemember } : {}),
        ...(bulkMeta?.aliasesToRemember?.length ? { aliasesToRemember: bulkMeta.aliasesToRemember } : {}),
        ...(bulkMeta?.unmatchedNames?.length ? { unmatchedNames: bulkMeta.unmatchedNames } : {}),
      }, { silent: true });
      const resOrders = (r.orders ?? []).map((o: any) => ({
        id: Number(o.id), code: String(o.code), addressId: Number(o.addressId),
        addressLabel: custBranches.find((b) => b.id === Number(o.addressId))?.label ?? `CN #${o.addressId}`,
        total: Number(o.total ?? 0), invoiceCode: o.invoiceCode ?? null,
      }));
      setBatchResult({ paymentMode: batchMode, total: Number(r.total ?? 0), customerName: customer.name, orders: resOrders });
      setBatchNeedReason(false); setBatchReason(""); setGridFor(null); setMBatchOpen(false);
      batchUuidRef.current = { sig: "", uuid: uuid() };
      finishTab(tab.id);
      setView("products");
      toast(`Đã hoàn tất ${resOrders.length} hoá đơn`, "ok");
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "no_open_shift") { toast(e.message, "error"); setOpenShiftDlg(true); }
        else if (e.code === "override_reason_required") { setBatchNeedReason(true); toast("Cần nhập lý do trước khi tự duyệt lô đơn này", "error"); }
        else { setBatchErr(e.message); toast(e.message, "error"); }
      } else {
        setBatchErr("Không chốt được lô đơn"); toast("Không chốt được lô đơn", "error");
      }
    } finally { setBatchBusy(false); }
  };

  const batchApi: BatchPayApi | null = multiCount >= 2 ? {
    count: multiCount, total: batchSummary.total, pendingPriceCount: batchSummary.pendingPriceCount,
    busy: batchBusy, error: batchErr, paymentMode: batchMode, onPaymentMode: setBatchMode,
    needReason: batchNeedReason, overrideReason: batchReason, onOverrideReason: setBatchReason,
    onSubmit: () => { void submitBatch(); }, creditEnabled,
  } : null;

  const add = (p: Product, unit?: string, qty?: number) => {
    const u = unit ?? p.baseUnit;
    const key = uuid();
    setLines((ls) => appendLine(ls, p, u, qty, key));
    if (p.sellByWeight && qty === undefined && u === p.baseUnit) setFocusReq((r) => ({ key, n: (r?.n ?? 0) + 1 }));
  };
  useEffect(() => {
    if (!focusReq) return;
    if (mobile) { setQuickKey(focusReq.key); return; }
    const el = document.querySelector<HTMLInputElement>(`[data-qty-key="${focusReq.key}"]`);
    el?.scrollIntoView?.({ block: "nearest" }); el?.focus(); el?.select();
  }, [focusReq]); // eslint-disable-line
  const backToSearch = () => { const el = document.querySelector<HTMLInputElement>("[data-pos-search]"); el?.focus(); el?.select(); };
  const onScan = async (code: string) => {
    try {
      const r = await get("/products/lookup", { code });
      const p = r.product as Product;
      if (r.lot?.status === "expired") toast("Lô này đã hết hạn — không bán", "error");
      else if (r.weight?.qtyMilli > 0) { add(p, p.baseUnit, r.weight.qtyMilli / 1000); toast(`Đã thêm: ${p.name} · ${(r.weight.qtyMilli / 1000).toLocaleString(NUM_LOCALE)} ${unitLabel(p.baseUnit)}`, "ok"); }
      else { add(p, r.unit?.unit ?? undefined); toast(`Đã thêm: ${p.name}`, "ok"); }
    } catch { /* toast từ api */ }
  };

  const onHardwareScan = async (code: string) => {
    let r: any;
    try { r = await get("/products/lookup", { code, context: "pos" }, { silent: true }); }
    catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.code === "unknown_code")) toast(/^2\d{12}$/.test(code) ? `Tem cân ${code} không khớp hàng cân nào` : `Không có hàng với mã ${code}`, "error");
      else toast(e instanceof ApiError && e.code === "network" ? "Mất mạng — chưa tra được mã" : e instanceof ApiError ? e.message : "Không tra được mã", "error");
      return;
    }
    if (r.lot?.expired || r.lot?.status === "expired") { toast("Lô này đã hết hạn — không bán", "error"); return; }
    let p = r.product as Product;
    if (!p.active) { toast(`${p.name} đã ngừng bán`, "error"); return; }
    try { const full = items<Product>(await get("/products", { ids: p.id }, { silent: true }))[0]; if (full) p = full; } catch { /* giữ bản rút gọn */ }
    if (r.weight && typeof r.weight.qtyMilli === "number" && r.weight.qtyMilli > 0) {
      add(p, p.baseUnit, r.weight.qtyMilli / 1000);
      toast(`Đã thêm: ${p.name} · ${(r.weight.qtyMilli / 1000).toLocaleString(NUM_LOCALE)} ${unitLabel(p.baseUnit)}`, "ok");
      return;
    }
    const unit: string | undefined = r.unit?.unit ?? undefined;
    const byWeight = !!p.sellByWeight && (unit === undefined || unit === p.baseUnit);
    if (byWeight) { add(p, unit); return; }
    if (scanCfg.mode === "ask") { setAsking({ p, unit }); return; }
    add(p, unit); toast(`Đã thêm: ${p.name}`, "ok");
  };
  const hw = useRef(onHardwareScan); hw.current = onHardwareScan;
  useEffect(() => {
    if (!scanCfg.on) return;
    const det = createScanDetector();
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (document.querySelector(MODAL_OPEN)) { det.reset(); return; }
      const sc = det.push({ key: e.key, t: e.timeStamp });
      if (!sc) return;
      const el = document.activeElement;
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value.endsWith(sc.code)) {
        const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, el.value.slice(0, el.value.length - sc.code.length));
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
      e.preventDefault(); e.stopPropagation();
      void hw.current(sc.code);
    };
    document.addEventListener("keydown", k, true);
    return () => document.removeEventListener("keydown", k, true);
  }, [scanCfg.on]);
  const changeScanCfg = (c: ScannerSettings) => { setScanCfg(c); saveScannerSettings(c); };

  // A5: sao chép hoá đơn từ màn Hoá đơn (?copy=1)
  const [copyTick, setCopyTick] = useState(0);
  useSearchChange((p, changed) => { if (changed("copy") && p.get("copy") === "1") setCopyTick((x) => x + 1); });
  useEffect(() => {
    if (new URLSearchParams(location.search).get("copy") !== "1") return;
    let req: any = null;
    try { const raw = sessionStorage.getItem("hm_pos_copy"); sessionStorage.removeItem("hm_pos_copy"); req = raw ? JSON.parse(raw) : null; } catch { req = null; }
    setQuery({ copy: undefined, mode: undefined });
    const src: { productId: number; unit: string; qtyMilli: number }[] = Array.isArray(req?.lines)
      ? req.lines.filter((l: any) => l && Number.isInteger(l.productId) && typeof l.unit === "string" && Number.isFinite(l.qtyMilli) && l.qtyMilli > 0) : [];
    if (!src.length) { toast("Không có dữ liệu hoá đơn để sao chép", "error"); return; }
    (async () => {
      let list: Product[] = [];
      try { list = items<Product>(await get("/products", { ids: [...new Set(src.map((l) => l.productId))].join(","), limit: 100 }, { silent: true })); }
      catch { toast("Không tải được hàng để sao chép — thử lại", "error"); return; }
      const byId = new Map(list.map((p) => [p.id, p]));
      const out: Line[] = [], skipped: string[] = [];
      for (const l of src) {
        const p = byId.get(l.productId);
        if (!p || !p.active) { skipped.push(p?.name ?? `mã #${l.productId}`); continue; }
        const f = l.unit === p.baseUnit ? 1000 : p.units?.find((u) => u.unit === l.unit)?.factorMilli;
        if (!f) { skipped.push(p.name); continue; }
        const raw = l.qtyMilli / f;
        const qty = p.sellByWeight ? Math.round(raw * 1000) / 1000 : Math.max(1, Math.round(raw));
        out.push({ key: uuid(), product: p, unit: l.unit, qty, discount: 0 });
      }
      if (!out.length) { toast("Không có hàng nào còn bán để sao chép", "error"); return; }
      const c: Cart = { ...newCart(), lines: out, customer: req.customerId ? { id: Number(req.customerId), name: String(req.customerName ?? `Khách #${req.customerId}`) } : null };
      if (live.current.tabs.length >= MAX_TABS) { toast(`Đã đủ ${MAX_TABS} hoá đơn — đóng bớt một hoá đơn rồi sao chép lại`, "error"); return; }
      setTabs((ts) => [...ts, c]); setActiveId(c.id); setView("cart");
      toast(skipped.length ? `Đã sao chép. Bỏ qua ${skipped.length} hàng không còn bán: ${skipped.join(", ")}` : "Đã sao chép hoá đơn sang hoá đơn mới", skipped.length ? "info" : "ok");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyTick]);

  // Đường dẫn cũ (?mode=si&customerId=…), ?suaDon=:id và bàn giao từ Nhập hàng loạt Excel/Ảnh (?from=bulk)
  const search = useSearch();
  useEffect(() => {
    const p = new URLSearchParams(search);
    const suaId = Number(p.get("suaDon")) || 0;
    if (suaId) { navigate(`/b2b-orders/${suaId}`, true); return; }
    if (p.get("from") === "bulk") {
      const h = peekHandoff();
      setHandoff(null);
      setQuery({ from: undefined });
      if (!h || !h.tabs.length) return;
      (async () => {
        const cu: any = await get(`/customers/${h.customerId}`, undefined, { silent: true }).catch(() => null);
        const cust: Cust = { id: h.customerId, name: cu?.name ?? `Khách #${h.customerId}`, phone: cu?.phone ?? null, code: cu?.code ?? null };
        const ids = [...new Set(h.tabs.flatMap((t) => t.lines.map((l) => l.productId)))];
        const pm = await productsByIds(ids);
        const brList = h.tabs.map((t) => ({
          id: String(t.addressId), label: t.addressLabel,
          lines: t.lines.map((l) => ({
            key: uuid(),
            product: (pm.get(l.productId) ?? { id: l.productId, name: `SP #${l.productId}`, sku: "", baseUnit: l.unit, sellByWeight: true }) as unknown as Product,
            unit: l.unit, qty: l.qty, discount: 0,
          })),
        }));
        const build = (base: Cart): Cart => loadBranches({ ...clearOtherBranches(base), customer: cust, si: { ...siOf(base), addressId: "", branch: undefined } }, brList);
        const cur = live.current.tab;
        let targetId = cur.id;
        if (!cur.lines.length && !hasOtherBranchLines(cur) && (!cur.customer || cur.customer.id === cust.id)) {
          setTabs((ts) => ts.map((t) => (t.id === cur.id ? build(t) : t)));
        } else if (live.current.tabs.length < MAX_TABS) {
          const n = build(newCart()); targetId = n.id; setTabs((ts) => [...ts, n]); setActiveId(n.id);
        } else {
          toast(`Đã đủ ${MAX_TABS} hoá đơn — đóng bớt một hoá đơn rồi nạp bảng`, "error"); return;
        }
        bulkMetaRef.current[targetId] = { columnsToRemember: h.columnsToRemember, aliasesToRemember: h.aliasesToRemember, unmatchedNames: h.unmatchedNames };
        if (brList.length > 1 && !mobileRef.current) setGridFor(targetId);
        setView("cart");
        toast(`Đã nạp ${brList.length} chi nhánh (${h.title}) — kiểm tra rồi bấm Hoàn tất`, "ok");
      })();
      return;
    }
    const cq = Number(p.get("customerId")) || 0;
    if (p.get("mode") || cq) {
      setQuery({ mode: undefined, customerId: undefined, date: undefined, from: undefined });
      if (!cq) return;
      (async () => {
        const r: any = await get(`/customers/${cq}`, undefined, { silent: true }).catch(() => null);
        if (!r?.id) return;
        const c: Cust = { id: r.id, name: r.name, phone: r.phone ?? null, code: r.code ?? null };
        const cur = live.current.tab;
        if (!cur.lines.length && !hasOtherBranchLines(cur) && (!cur.customer || cur.customer.id === c.id)) {
          setTabs((ts) => ts.map((t) => (t.id === cur.id ? { ...t, customer: c } : t)));
        } else if (live.current.tabs.length < MAX_TABS) {
          const n: Cart = { ...newCart(), customer: c }; setTabs((ts) => [...ts, n]); setActiveId(n.id);
        }
      })();
    }
  }, [search]); // eslint-disable-line

  const reset = () => {
    delete bulkMetaRef.current[tab.id];
    setGridFor(null);
    patch(() => ({ lines: [], discount: 0, note: "", customer: null, cartId: uuid(), sellerId: null, charges: [], priceListId: null, si: undefined }));
    setView("products");
  };

  const names = Object.fromEntries(lines.map((l) => [l.product.id, l.product.name]));
  const payloadBase = () => ({
    clientUuid: cartId,
    lines: lines.filter((l) => l.qty > 0).map(linePayload),
    ...(customer ? { customerId: customer.id } : {}),
    ...(activeAddrId ? { addressId: activeAddrId } : {}),
    ...(priceListId ? { priceListId } : {}),
    ...(discount ? { discount } : {}),
    ...(promoPick ? { promotionId: promoPick } : {}),
    ...(charges.length ? { charges: charges.map((c) => ({ ...(c.chargeTypeId ? { chargeTypeId: c.chargeTypeId } : { name: c.name }), amount: c.amount })) } : {}),
    ...(note ? { note } : {}),
    ...(sellers.data && sellerId != null && sellerId !== auth.user?.id && sellers.data.some((x) => x.id === sellerId) ? { sellerId } : {}),
    ...(shift.id > 0 ? { shiftId: shift.id } : {}),
    priceSnapshot: [...new Map(activeLines.map((l) => [l.product.id, { productId: l.product.id, unitPrice: (l.product.listPrice as number | undefined) ?? priceOf(l.product) }])).values()].filter((x) => x.unitPrice > 0),
  });

  // M4: khuyến mãi tự động hiện ngay trong giỏ (xem trước ở máy chủ, đơn thật tính lại khi thanh toán)
  const promoKey = JSON.stringify([activeLines.map((l) => [l.product.id, l.unit, l.qty, l.discount, l.priceOverride ?? 0]), customer?.id ?? 0, promoPick ?? 0]);
  useEffect(() => {
    if (!activeLines.length || multiCount >= 2) { setCartPromo(null); return; }
    let liveReq = true;
    const t = setTimeout(async () => {
      try {
        const r: Preview = await post("/promotions/preview", { channel: "pos", lines: payloadBase().lines.map((l: any) => ({ productId: l.productId, unit: l.unit, qty: l.qty })), ...(customer ? { customerId: customer.id } : {}), ...(promoPick ? { promotionId: promoPick } : {}) }, { silent: true });
        if (liveReq) { setCartPromo(r); if (promoPick && r.rejected.some((x) => x.reason === "promotion_not_eligible")) setPromoPick(null); }
      } catch { if (liveReq) setCartPromo(null); }
    }, 400);
    return () => { liveReq = false; clearTimeout(t); };
  }, [promoKey, multiCount]); // eslint-disable-line
  const promoRows = (cartPromo?.discounts ?? []).filter((d) => d.voucherId == null);
  const promoSum = promoRows.reduce((s, d) => s + d.amount, 0);
  const shownTotal = Math.max(0, total - promoSum);

  const checkoutProps = {
    total, vat: vat.byRate, charges, payloadBase, customer, onClose: () => setCheckout(false), noteValue: note, onNote: setNote, onPromoInvalid: () => setPromoPick(null),
    shiftId: shift.id, onOpenShift: () => setOpenShiftDlg(true), lineCount: activeLines.length,
    selectedAddressId: activeAddrId, onAddressChange: (id: number) => pickBranch(String(id)),
    onDone: (order: any, change: number) => { setCheckout(false); setReceipt({ order: { ...withShown(order, new Map(lines.map((l) => [l.product.id, l.product]))), change }, names }); finishTab(tab.id); setView("products"); },
    onQueued: () => { setCheckout(false); finishTab(tab.id); setView("products"); toast("Mất mạng — đã lưu đơn, sẽ đồng bộ sau", "info"); },
  };
  if (mobile && checkout) return <MobileCheckout {...checkoutProps} onDelivery={() => { setCheckout(false); setDelivery(true); }} />;

  const toolsEl = (can("pos.sell") || can("b2b.write")) ? <SiTools cart={tab} setCart={patchCart} openCart={openCart} onGrid={() => setGridFor(tab.id)} /> : undefined;

  const printBatchPdf = async (ids: number[]) => {
    setPrintingBatch(true);
    try { await openPdf("/orders/print", { orderIds: ids }, "hoa-don.pdf"); }
    finally { setPrintingBatch(false); }
  };

  const dialogs = (
    <>
      {openShiftDlg && (
        <Sheet open onClose={() => setOpenShiftDlg(false)} title="Mở ca bán hàng">
          <OpenShiftForm allowed={canOpenShift} onClose={() => setOpenShiftDlg(false)} onOpened={() => { setOpenShiftDlg(false); onShiftChanged(); }} />
        </Sheet>
      )}
      {shift.id > 0 && <CashMoveDialog shiftId={shift.id} isOpen={moveOpen} setOpen={setMoveOpen} />}
      {(() => {
        const dl = shown.find((x) => x.key === discKey);
        return dl ? <DiscountDialog name={dl.product.name} gross={Math.round(Math.max(0.001, dl.qty - tareOf(dl) / 1000) * unitPrice(dl.product, dl.unit))} discount={dl.discount} reason={dl.discountReason} isOpen onApply={(d, r) => setLines((ls) => ls.map((x) => (x.key === dl.key ? { ...x, discount: d, discountReason: r || undefined } : x)))} setOpen={(v) => { if (!v) setDiscKey(null); }} /> : null;
      })()}
      {(() => {
        const wl = shown.find((x) => x.key === weighKey);
        return wl ? <WeighDialog name={wl.product.name} unitPrice={unitPrice(wl.product, wl.unit)} initial={wl.qty} tareId={wl.tareId} tares={tare.data?.enabled ? tare.data.items : null} isOpen onApply={(g, t) => setLines((ls) => ls.map((x) => (x.key === wl.key ? { ...x, qty: g, tareId: t } : x)))} setOpen={(v) => { if (!v) setWeighKey(null); }} /> : null;
      })()}
      <Sheet open={scan} onClose={() => setScan(false)} title="Quét mã sản phẩm"><Scanner onCode={onScan} continuous /><div className="hint" style={{ marginTop: 8 }}>Đã có {count} dòng trong giỏ.</div></Sheet>
      <Sheet open={settings} onClose={() => setSettings(false)} title="Cài đặt quầy">
        <div className="stack">
          <label className="row" style={{ minHeight: 44, alignItems: "flex-start" }}>
            <input type="checkbox" data-testid="pos-scanner-on" checked={scanCfg.on} onChange={(e) => changeScanCfg({ ...scanCfg, on: e.target.checked })} style={{ width: 22, height: 22, flex: "none", marginTop: 2 }} />
            <span><b>Dùng máy quét mã vạch</b><span className="small muted"> USB / Bluetooth (loại gõ như bàn phím). Quét được ở mọi chỗ trên màn bán hàng, không cần bấm vào ô tìm.</span></span>
          </label>
          {scanCfg.on && <Select label="Sau khi quét" value={scanCfg.mode} onChange={(e) => changeScanCfg({ ...scanCfg, mode: e.target.value === "ask" ? "ask" : "add" })}><option value="add">Cộng 1 vào giỏ</option><option value="ask">Hỏi số lượng</option></Select>}
          <div className="hint">Cài đặt lưu theo thiết bị này. Không có máy quét thì vẫn gõ tìm hoặc quét bằng camera (F7) như cũ.</div>
        </div>
      </Sheet>
      {mobile && quickKey && (() => {
        const ql = shown.find((x) => x.key === quickKey);
        return ql ? <QuickWeightSheet l={ql} up={unitPrice(ql.product, ql.unit)} onQty={(n) => setLines((ls) => ls.map((x) => (x.key === quickKey ? { ...x, qty: n } : x)))} onRemove={() => { setLines((ls) => ls.filter((x) => x.key !== quickKey)); setQuickKey(null); }} onClose={() => setQuickKey(null)} /> : null;
      })()}
      {asking && <AskQtySheet p={asking.p} unit={asking.unit ?? asking.p.baseUnit} onClose={() => setAsking(null)} onAdd={(n) => { add(asking.p, asking.unit, n); toast(`Đã thêm: ${asking.p.name}`, "ok"); setAsking(null); }} />}
      {checkout && !mobile && pview === "grid" && <CheckoutDialog {...checkoutProps} />}
      {delivery && <PosDeliverySheet lines={activeLines.map((l) => ({ productId: l.product.id, name: l.product.name, unit: l.unit, qty: l.qty, discount: l.discount }))} customer={customer} orderDiscount={discount} onClose={() => setDelivery(false)} onDone={() => { setDelivery(false); reset(); }} />}
      {chargeSheet && <ChargesSheet charges={charges} onChange={setCharges} onClose={() => setChargeSheet(false)} />}
      <QuickAddDialog isOpen={quickAdd} setOpen={setQuickAdd} seed={localResult?.query ?? q} initialTab="hang" onCustomer={() => {}} onProduct={() => { catalog.reload(); if (useServerFallback) serverProds.reload(); setQ(""); }} />
      {debtSheet && <PosDebtSheet onClose={() => setDebtSheet(false)} />}
      {quickReturn && <PosQuickReturnSheet customer={customer ? { id: customer.id, name: customer.name } : null} onClose={() => setQuickReturn(false)} onDone={() => setQuickReturn(false)} />}
      <QuickAddDialog isOpen={quickCust} setOpen={setQuickCust} initialTab="khach" onCustomer={(c) => { setCustomer(c); setQuickCust(false); }} onProduct={() => {}} />
      {pickCustomer && <CustomerSheet onClose={() => setPickCustomer(false)} onPick={(c) => { setCustomer(c); setPickCustomer(false); }} />}
      <Sheet open={!!receipt} onClose={() => setReceipt(null)} title="Hoá đơn" wide="a4" footer={<Button block onClick={() => setReceipt(null)}>Đơn mới</Button>}>
        {receipt && <Receipt order={receipt.order} names={receipt.names} />}
      </Sheet>
      {batchResult && (
        <Sheet open onClose={() => setBatchResult(null)} title={`Đã hoàn tất ${batchResult.orders.length} hoá đơn`}
          footer={
            <div className="row wrap" style={{ gap: 8 }}>
              <Button variant="ghost" onClick={() => { setBatchResult(null); navigate("/orders"); }}>Xem Hoá đơn</Button>
              <Button variant="soft" onClick={() => setBatchResult(null)}>Đơn mới</Button>
              <Button className="grow" loading={printingBatch} data-testid="pos-batch-print" onClick={() => void printBatchPdf(batchResult.orders.map((o) => o.id))}>
                In tất cả {batchResult.orders.length} hoá đơn A4
              </Button>
            </div>
          }>
          <div className="stack" data-testid="pos-batch-result">
            <Banner tone="info">
              Khách <b>{batchResult.customerName}</b> · {batchResult.paymentMode === "credit" ? "Ghi nợ" : batchResult.paymentMode === "transfer" ? "Chuyển khoản" : "Tiền mặt"} · Tổng <b>{money(batchResult.total)}</b>
            </Banner>
            <div className="stack" style={{ gap: 6 }}>
              {batchResult.orders.map((o) => (
                <div key={o.id} className="row between card flat" style={{ padding: "8px 12px" }}>
                  <div><b>{o.code}</b> · {o.addressLabel}{o.invoiceCode ? <span className="small muted"> · {o.invoiceCode}</span> : null}</div>
                  <b className="money">{money(o.total)}</b>
                </div>
              ))}
            </div>
          </div>
        </Sheet>
      )}
      {mobile && mBatchOpen && batchApi && (
        <Sheet open onClose={() => setMBatchOpen(false)} title={`Chốt ${batchApi.count} chi nhánh`}
          footer={
            <Button block size="lg" loading={batchApi.busy}
              disabled={batchApi.busy || (batchApi.paymentMode === "cash" && shift.id === 0) || (batchApi.needReason && batchApi.overrideReason.trim().length < 3)}
              data-testid="pos-batch-pay" onClick={batchApi.onSubmit}>
              {batchApi.paymentMode === "credit" ? `Hoàn tất & ghi nợ tất cả (${batchApi.count} CN)` : `Hoàn tất tất cả (${batchApi.count} CN)`} · {money(batchApi.total)}
            </Button>
          }>
          <div className="stack">
            <div className="row between"><span>Tổng cộng ({batchApi.count} chi nhánh)</span><b className="money">{money(batchApi.total)}</b></div>
            <Select label="Hình thức thanh toán" value={batchApi.paymentMode} onChange={(e) => batchApi.onPaymentMode(e.target.value as any)}>
              {batchApi.creditEnabled && <option value="credit">Ghi nợ</option>}
              <option value="transfer">Chuyển khoản</option>
              <option value="cash">Tiền mặt</option>
            </Select>
            {batchApi.paymentMode === "cash" && shift.id === 0 && (
              <Banner>Chưa mở ca — mở ca trước khi thu tiền mặt. {canOpenShift && <Button size="sm" variant="soft" onClick={() => setOpenShiftDlg(true)}>Mở ca</Button>}</Banner>
            )}
            {batchApi.error && <Banner tone="danger">{batchApi.error}</Banner>}
            {batchApi.needReason && <TextArea label="Lý do tự duyệt (bắt buộc)" value={batchApi.overrideReason} onChange={(e) => batchApi.onOverrideReason(e.target.value)} />}
          </div>
        </Sheet>
      )}
    </>
  );

  if (!mobile) {
    const sellerList = sellers.data && sellers.data.length ? [...(!sellers.data.some((x) => x.id === auth.user?.id) && auth.user ? [{ id: auth.user.id, name: auth.user.fullName }] : []), ...sellers.data.map((x) => ({ id: x.id, name: x.id === auth.user?.id ? `${x.name} (bạn)` : x.name }))] : null;
    const cartTotal = (t: Cart) => {
      const pos = t.lines.filter((l) => l.qty > 0);
      const nets = pos.map((l) => Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * lineUnitPrice(l)) - l.discount);
      return Math.max(0, nets.reduce((sum, n) => sum + n, 0) - t.discount) + posVat(nets, pos.map((l) => (vatMode.data?.byCustomer ? vatBpCache.current.get(t.customer?.id ?? 0)?.bp ?? 500 : l.vatRateBp ?? 0)), t.discount).total + t.charges.reduce((sum, c) => sum + c.amount, 0);
    };
    const api: DeskApi = {
      userName: auth.user?.fullName ?? "", shiftId: shift.id, shiftOpenedAt: shift.openedAt, canOpenShift, onOpenShift: () => setOpenShiftDlg(true),
      tabs: tabs.map((t) => ({ id: t.id, n: t.lines.length + Object.values(t.si?.byBranch ?? {}).reduce((x, b) => x + b.lines.length, 0), total: t.id === tab.id ? (multiCount >= 2 ? batchSummary.total : shownTotal) : cartTotal(t) })),
      tabId: tab.id, maxTabs: MAX_TABS,
      onTab: (id) => setActiveId(id), onAddTab: addTab, onCloseTab: closeTab,
      mode: pview, onMode: chooseView,
      tools: toolsEl, branchStrip: branchStripEl, branchMatrix, batch: batchApi,
      q, setQ, products: posProducts, productsLoading: posProductsLoading,
      searchQuery: localResult?.query ?? q.trim(), searchQty: localResult?.qty, searchExact: localResult?.exact ?? null,
      onAddProduct: (p, unit, qty) => add(p, unit, qty), onScanCode: (code) => { void hw.current(code); },
      canNewProduct: can("products.write"), onNewProduct: () => setQuickAdd(true), canReturn: can("pos.return"), onQuickReturn: () => setQuickReturn(true), onDebt: () => setDebtSheet(true), onSettings: () => setSettings(true),
      onCashMove: () => setMoveOpen(true), onShiftClose: () => navigate("/shift-close"), onOrders: () => navigate("/orders"), onScan: () => setScan(true),
      queueCount: queue.length, onSync: () => syncQueue(true),
      groups: groups.data ?? [], groupId, setGroupId,
      lines: shown, setLines, unitPrice, factor, priceOf, tare: tare.data ?? null, tareOf,
      price: { canEdit: canEditPrice, hints: priceHints, meta: quoteMeta, onSet: setLinePrice },
      onEnterWeight: backToSearch, onDiscountPct: setDiscKey, onWeigh: setWeighKey, onClear: reset,
      note, onNote: setNote,
      customer, onPickCustomer: () => setPickCustomer(true), onNewCustomer: () => setQuickCust(true), onClearCustomer: () => setCustomer(null),
      sellers: sellerList, sellerValue: String(sellerId ?? auth.user?.id ?? ""), onSeller: (id) => setSellerId(id === auth.user?.id ? null : id),
      pls, priceListValue: priceListId, onPriceList: setPriceListId,
      subtotal, discount, onDiscount: setDiscount, vat, vatLock, charges, onOpenCharges: () => setChargeSheet(true), onRemoveCharge: (k) => setCharges((cs) => cs.filter((x) => x.key !== k)),
      promo: { applied: promoRows, eligible: cartPromo?.eligible, hints: cartPromo?.hints, pickedId: promoPick, onPick: setPromoPick },
      checkoutProps, onPayDialog: () => setCheckout(true),
      onDelivery: () => { if (vat.total > 0) toast("Đơn giao hàng chưa tính thuế GTGT theo dòng — thuế đã chọn ở giỏ sẽ không cộng vào đơn giao", "info"); setDelivery(true); },
    };
    return <><PosDesk a={api} />{dialogs}</>;
  }

  return (
    <div className={"pos pm" + (view === "cart" ? " show-cart" : "")}>
      <MobileBar tabs={tabs.map((t) => ({ id: t.id, n: t.lines.length + Object.values(t.si?.byBranch ?? {}).reduce((x, b) => x + b.lines.length, 0) }))} tabId={tab.id} maxTabs={MAX_TABS}
        onTab={(id) => { setActiveId(id); setView("products"); }} onAddTab={addTab} onCloseTab={closeTab}
        q={q} setQ={setQ} onScan={() => setScan(true)}
        onSearchKey={(e) => {
          const v = q.trim();
          if (e.key !== "Enter" || !v) return;
          e.preventDefault();
          if (/^2\d{12}$/.test(v)) { setQ(""); void hw.current(v); return; }
          if (localResult?.exact) { add(localResult.exact.product, localResult.exact.unit, localResult.qty); setQ(""); return; }
          if (posProductsLoading && !posProducts.length) {
            if (/^\d{8,14}$/.test(v)) { setQ(""); void hw.current(v); }
            return;
          }
          if (/^\d{8,14}$/.test(v)) { setQ(""); void hw.current(v); return; }
          if (posProducts.length > 0) { add(posProducts[0], undefined, localResult?.qty); setQ(""); }
        }}
        suggest={view === "cart" && q.trim() ? { loading: posProductsLoading, items: posProducts, query: localResult?.query ?? q.trim(), qty: localResult?.qty, priceOf, onPick: (p) => { add(p, undefined, localResult?.qty); setQ(""); } } : null} />
      <div className="pos-products stack">
        <div className="pm-acts" role="group" aria-label="Thao tác quầy">
          {can("products.write") && <Button variant="soft" size="sm" data-testid="pos-quick-product" title="Thêm hàng mới ngay tại quầy" onClick={() => setQuickAdd(true)}>Hàng mới</Button>}
          <Button variant="soft" size="sm" data-testid="pos-debt-btn" title="Thu nợ khách" onClick={() => setDebtSheet(true)}>Thu nợ</Button>
          {can("pos.return") && <Button variant="soft" size="sm" data-testid="pos-quick-return-btn" title="Khách trả hàng không có hoá đơn" onClick={() => setQuickReturn(true)}>Trả hàng nhanh</Button>}
          {shift.id > 0 ? (
            <>
              <Button variant="soft" size="sm" data-testid="pos-cash-move" onClick={() => setMoveOpen(true)}>Thu/chi két</Button>
              <Button variant="soft" size="sm" onClick={() => navigate("/shift-close")}>Chốt ca</Button>
            </>
          ) : canOpenShift ? (
            <Button variant="soft" size="sm" data-testid="pos-shift-chip" onClick={() => setOpenShiftDlg(true)}>Mở ca</Button>
          ) : null}
          <Button variant="ghost" size="sm" aria-label="Cài đặt quầy" title="Cài đặt quầy" data-testid="pos-settings" onClick={() => setSettings(true)}>⚙</Button>
        </div>
        <div className="pos-filter">
          {!!groups.data?.length && (
            <div className="chips scroll" role="group" aria-label="Nhóm hàng">
              <button className="chip" aria-pressed={groupId === 0} onClick={() => setGroupId(0)}>Tất cả</button>
              {groups.data.map((g) => <button key={g.id} className="chip" aria-pressed={groupId === g.id} onClick={() => setGroupId(g.id)}>{g.name}</button>)}
            </div>
          )}
          <div className="pos-filter-end">
            <label className="row small" style={{ gap: 6, whiteSpace: "nowrap" }}><input type="checkbox" role="switch" checked={multi} onChange={(e) => { setMulti(e.target.checked); setPicked(new Map()); }} data-testid="pos-multi" />Chọn nhiều</label>
            <SegmentedControl label="Chế độ bán" size="sm" layout="hug" value={pview} onChange={(v) => chooseView(v as PosMode)}>
              <SegmentedControlItem value="list" label="Bán nhanh" />
              <SegmentedControlItem value="grid" label="Bán thường" />
            </SegmentedControl>
          </div>
        </div>
        {queue.length > 0 && <div className="banner">Có {queue.length} đơn chờ đồng bộ. <Button size="sm" variant="ghost" onClick={() => syncQueue(true)}>Đồng bộ ngay</Button></div>}
        {posProductsLoading ? <SkeletonTiles count={12} className={"pgrid" + (pview === "grid" ? " photos" : "")} height={pview === "grid" ? 160 : 64} label="Đang tải sản phẩm" /> : !posProducts.length ? <EmptyState title="Không có sản phẩm" hint="Thử từ khoá khác hoặc quét mã." /> : (
          <>
            <div className={"pgrid" + (pview === "grid" ? " photos" : "")} data-testid={pview === "grid" ? "pos-photo-grid" : undefined}>
              {posProducts.map((p) => (
                <button key={p.id} className={"ptile" + (pview === "grid" ? " photo" : "") + (multi && picked.has(p.id) ? " picked" : "")} aria-pressed={multi ? picked.has(p.id) : undefined}
                  onClick={() => {
                    if (multi) setPicked((m) => { const n = new Map(m); if (n.has(p.id)) n.delete(p.id); else n.set(p.id, p); return n; });
                    else { add(p, undefined, localResult?.qty); if (localResult?.qty != null) setQ(""); }
                  }} aria-label={`${multi ? (picked.has(p.id) ? "Bỏ chọn" : "Chọn") : "Thêm"} ${p.name}`}>
                  {pview === "grid" && <ProductThumb p={p} />}
                  <span className="n">{p.name}</span>
                  <span className="small muted">{p.sellByWeight ? "Bán theo cân" : "Bán theo " + unitLabel(p.baseUnit)}{p.kind === "service" ? " · dịch vụ" : p.availableMilli != null ? ` · tồn ${qtyText(p.availableMilli, p.baseUnit)}` : ""}</span>
                  <span className="p">{priceOf(p) ? `${money(priceOf(p))}/${unitLabel(p.baseUnit)}` : "Chưa có giá"}</span>
                </button>
              ))}
            </div>
            {multi && picked.size > 0 && (
              <div className="multi-bar" role="region" aria-label="Hàng đã chọn">
                <span>Đã chọn <b>{picked.size}</b> mặt hàng</span>
                <span className="row"><Button size="sm" variant="ghost" onClick={() => setPicked(new Map())}>Bỏ chọn</Button>
                  <Button size="sm" data-testid="pos-multi-done" onClick={() => { for (const p of picked.values()) add(p, undefined, 1); setPicked(new Map()); setMulti(false); setView("cart"); }}>Xong ({picked.size})</Button></span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="pos-cart">
        <MobileCart
          vat={{ total: vat.total, label: vatLock ? `Thuế GTGT ${vatRateText(vatLock.bp)}` : "Thuế GTGT" }}
          lines={shown} activeKey={quickKey ?? focusReq?.key ?? null} priceListName={pls?.current?.name ?? null}
          unitPrice={(l) => perUnitOf(l as Line)}
          gross={(l) => Math.max(0.001, l.qty - tareOf(l as Line) / 1000) * perUnitOf(l as Line)}
          overStock={(l) => l.product.availableMilli != null && l.qty * factor(l.product, l.unit) > l.product.availableMilli}
          tare={tare.data} customer={customer} onPickCustomer={() => setPickCustomer(true)} onClearCustomer={() => setCustomer(null)}
          sellers={sellers.data && sellers.data.length ? [...(!sellers.data.some((x) => x.id === auth.user?.id) && auth.user ? [{ id: auth.user.id, name: auth.user.fullName }] : []), ...sellers.data.map((x) => ({ id: x.id, name: x.id === auth.user?.id ? `${x.name} (bạn)` : x.name }))] : null}
          sellerValue={String(sellerId ?? auth.user?.id ?? "")} onSeller={(id) => setSellerId(id === auth.user?.id ? null : id)}
          priceLists={pls && pls.items.length > 1 ? { items: pls.items, current: pls.current, value: priceListId } : null} onPriceList={setPriceListId}
          discount={discount} onDiscount={setDiscount} charges={charges} onAddCharge={() => setChargeSheet(true)} onRemoveCharge={(k) => setCharges((cs) => cs.filter((x) => x.key !== k))}
          subtotal={subtotal} promoRows={promoRows} total={shownTotal} promo={{ eligible: cartPromo?.eligible, hints: cartPromo?.hints, pickedId: promoPick, onPick: setPromoPick }}
          price={{ canEdit: canEditPrice, hints: priceHints, meta: quoteMeta, onSet: setLinePrice, factor: (l) => factor(l.product, l.unit) }}
          patchLine={(k, x) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...x } : l)))} removeLine={(k) => setLines((ls) => ls.filter((l) => l.key !== k))} onWeigh={setWeighKey}
          branchStrip={branchStripEl}
          batch={batchApi ? { count: batchApi.count, total: batchApi.total, busy: batchApi.busy, onOpen: () => setMBatchOpen(true) } : null}
          onBack={() => setView("products")} onClear={reset} onPay={() => setCheckout(true)} onDelivery={() => setDelivery(true)}
        />
      </div>

      {view === "products" && (count > 0 || multiCount >= 1) && (
        <div className="floatbar only-mobile"><Button size="lg" block onClick={() => setView("cart")}>Xem giỏ ({count}) · {money(multiCount >= 2 ? batchSummary.total : shownTotal)}</Button></div>
      )}
      {dialogs}
    </div>
  );
}

/** POS-KV B2: chọn loại thu khác có sẵn (chủ cấu hình ở Cài đặt) hoặc nhập tay (cần quyền quản lý). */
function ChargesSheet({ charges, onChange, onClose }: { charges: Charge[]; onChange: (u: (c: Charge[]) => Charge[]) => void; onClose: () => void }) {
  const can = useCan();
  const types = useAsync(() => get("/charge-types", undefined, { silent: true }).then((r) => items<{ id: number; name: string; defaultAmount: number }>(r)).catch(() => [] as { id: number; name: string; defaultAmount: number }[]), []);
  const [name, setName] = useState(""), [amount, setAmount] = useState(0);
  const [typeId, setTypeId] = useState<number | null>(null);
  const [typeAmount, setTypeAmount] = useState(0);
  const manual = can("pos.other_charge");
  const pickType = (t: { id: number; name: string; defaultAmount: number }) => { setTypeId(t.id); setTypeAmount(t.defaultAmount); };
  const chosen = types.data?.find((t) => t.id === typeId);
  const addType = () => {
    if (!chosen || typeAmount <= 0) return;
    onChange((cs) => [...cs, { key: uuid(), chargeTypeId: chosen.id, name: chosen.name, amount: typeAmount }]);
    toast(`Đã thêm ${chosen.name}`, "ok"); setTypeId(null);
  };
  const addManual = () => {
    if (!name.trim() || amount <= 0) return;
    onChange((cs) => [...cs, { key: uuid(), name: name.trim(), amount }]);
    toast(`Đã thêm ${name.trim()}`, "ok"); setName(""); setAmount(0);
  };
  const editable = !!chosen && manual;
  return (
    <Sheet open onClose={onClose} title="Thu khác" footer={<Button block onClick={onClose}>Xong</Button>}>
      <div className="stack" data-testid="pos-charges-sheet">
        <div className="hint">Khoản thu thêm trên hoá đơn. Không áp khuyến mãi, voucher, điểm và không tích điểm.</div>
        {charges.length > 0 && (
          <div className="stack" style={{ gap: 4 }}>
            {charges.map((ch) => (
              <div key={ch.key} className="row between"><span>{ch.name}</span><span className="row"><b className="money">{money(ch.amount)}</b><Button size="sm" variant="ghost" aria-label={`Bỏ ${ch.name}`} onClick={() => onChange((cs) => cs.filter((x) => x.key !== ch.key))}>✕</Button></span></div>
            ))}
          </div>
        )}
        {types.loading ? <SkeletonRows rows={1} height={32} /> : !!types.data?.some((t) => manual || t.defaultAmount > 0) && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="chips" role="group" aria-label="Loại thu khác">
              {types.data.filter((t) => manual || t.defaultAmount > 0).map((t) => <button key={t.id} className="chip" data-testid="pos-charge-type" aria-pressed={typeId === t.id} onClick={() => pickType(t)}>{t.name}{t.defaultAmount > 0 ? ` · ${money(t.defaultAmount)}` : ""}</button>)}
            </div>
            {chosen && (
              <div className="row" style={{ alignItems: "flex-end" }}>
                <div className="grow">{editable ? <MoneyInput label={`${chosen.name} (₫)`} value={typeAmount} onChange={setTypeAmount} /> : <div><div className="small muted">{chosen.name}</div><b className="money">{money(typeAmount)}</b></div>}</div>
                <Button variant="soft" disabled={typeAmount <= 0} data-testid="pos-charge-add" onClick={addType}>Thêm</Button>
              </div>
            )}
          </div>
        )}
        {manual ? (
          <div className="card flat stack" style={{ padding: 12 }}>
            <b className="small">Nhập tay</b>
            <Input label="Tên khoản thu" value={name} onChange={(e) => setName(e.target.value)} data-testid="pos-charge-name" />
            <MoneyInput label="Số tiền (₫)" value={amount} onChange={setAmount} />
            <Button variant="soft" disabled={!name.trim() || amount <= 0} data-testid="pos-charge-add-manual" onClick={addManual}>Thêm khoản thu</Button>
          </div>
        ) : <div className="hint">Nhập tay khoản thu khác cần quyền quản lý. Loại có sẵn do chủ cấu hình ở Cài đặt.</div>}
      </div>
    </Sheet>
  );
}

function ProductThumb({ p }: { p: Product }) {
  const [bad, setBad] = useState(false);
  const hue = (p.id * 47) % 360;
  if (p.imageUrl && !bad) return <img className="pimg" src={p.imageUrl} alt="" loading="lazy" onError={() => setBad(true)} />;
  return <span className="pimg ph" aria-hidden style={{ background: `hsl(${hue} 55% 88%)`, color: `hsl(${hue} 45% 28%)` }}><b>{(p.name.trim()[0] ?? "?").toUpperCase()}</b><i>Ảnh minh hoạ</i></span>;
}

function AskQtySheet({ p, unit, onAdd, onClose }: { p: Product; unit: string; onAdd: (n: number) => void; onClose: () => void }) {
  const [n, setN] = useState<number | "">(1);
  const v = typeof n === "number" ? n : 0;
  return (
    <Sheet open onClose={onClose} title={p.name} footer={<Button block size="lg" disabled={v <= 0} onClick={() => onAdd(p.sellByWeight ? v : Math.round(v))}>Thêm {v > 0 ? `${v} ${unitLabel(unit)}` : ""}</Button>}>
      <div className="stack">
        <DecInput label={`Số lượng (${unitLabel(unit)})`} value={n} onChange={setN} autoFocus />
        <div className="chips">{[1, 2, 5, 10].map((x) => <button key={x} className="chip" onClick={() => setN(x)}>{x}</button>)}</div>
      </div>
    </Sheet>
  );
}

function CustomerSheet({ onClose, onPick }: { onClose: () => void; onPick: (c: Cust) => void }) {
  const [q, setQ] = useState(""), [quick, setQuick] = useState(false);
  const dq = useDebounced(q);
  const res = useAsync(async () => {
    if (dq.trim().length < 2) return { list: [] as any[], denied: false };
    try { return { list: items<any>(await get("/pos/customers", { q: dq.trim() }, { silent: true })), denied: false }; }
    catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        try { return { list: items<any>(await get("/customers", { q: dq.trim(), status: "active", sort: "name", limit: 10 }, { silent: true })), denied: false }; } catch { return { list: [], denied: true }; }
      }
      throw e;
    }
  }, [dq]);
  return (
    <Sheet open onClose={onClose} title="Gắn khách hàng">
      <div className="stack">
        <Input label="Tên, mã hoặc số điện thoại" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        {res.data?.denied && <div className="banner">Tài khoản này không có quyền tra cứu khách — nhờ quản lý gắn khách.</div>}
        {res.loading ? <SkeletonRows rows={3} height={52} label="Đang tìm khách" /> : res.data?.list.map((c) => <button key={c.id} className="dt-card" onClick={() => onPick({ id: c.id, name: c.name, phone: c.phone })}><div className="ttl">{c.name}</div><div className="small muted">{c.code}{c.phone ? " · " + c.phone : ""}</div></button>)}
        {!res.loading && dq.trim().length >= 2 && !res.data?.denied && !res.data?.list.length && <div className="muted">Không tìm thấy khách.</div>}
        <Button variant="ghost" data-testid="pos-quick-customer" onClick={() => setQuick(true)}>+ Khách mới</Button>
        <QuickAddDialog isOpen={quick} setOpen={setQuick} seed={q} initialTab="khach" onCustomer={onPick} onProduct={() => {}} />
      </div>
    </Sheet>
  );
}
