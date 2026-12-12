import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { vatRateText, type TaxType } from "../../worker/lib/customer-vat";
import { ApiError, get, items, post } from "../api";
import { Badge, Banner, Button, Card, DecInput, EmptyState, Input, MoneyInput, NumberPad, QtyStepper, Segmented, Select, Sheet, TextArea, focusNextField, useAsync, useDebounced } from "../components/ui";
import { Scanner } from "../components/Scanner";
import { Receipt } from "../components/Receipt";
import { posVat } from "./ban-le/pos-vat";
import { toast } from "../components/toast";
import { METHODS, fmtDate, fmtDateTime, fmtTime, money, qtyText, unitLabel, uuid, withShown, NUM_LOCALE } from "../format";
import { enqueue, useQueue, syncQueue } from "../offline";
import { navigate, setQuery, useSearch, useSearchChange } from "../router";
import { createScanDetector, loadScannerSettings, saveScannerSettings, type ScannerSettings } from "../scanner";
import { CheckoutDialog, type Charge, type Cust, type Preview } from "./ban-le/Checkout";
import { QuickAddDialog } from "./ban-le/QuickAdd";
import { CashMoveDialog } from "./ban-le/CashMoveDialog";
import { DenomCounter, denomsTotal, type Denoms } from "./ban-le/kit";
import { MobileCart } from "./ban-le/MobileCart";
import { MobileBar } from "./ban-le/MobileBar";
import { MobileCheckout } from "./ban-le/MobileCheckout";
import { PromoPanel } from "./ban-le/PromoPanel";
import { PosDesk, type DeskApi, type PosMode, type VatLock } from "./ban-le/PosDesk";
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
import { reasonText } from "./d4/voucher-text";
import { SkeletonCard, SkeletonPage, SkeletonRows, SkeletonTiles } from "../components/skeleton";
import { confirmDialog } from "../components/confirm";
import { putPosCart } from "./donsi/order/from-pos";
import SiTools from "./ban-le/SiTools";
import BranchStrip from "./ban-le/BranchStrip";
import { useSiBranches } from "./ban-le/useSiBranches";
import { afterSaved as branchSaved, cartsToSave, hasOtherBranchLines, parseVid } from "./ban-le/si-branches";
import { noteDefaultVat, productsByIds } from "./b2b/OrderLines";
import { MoneyRawInput } from "../components/money-box";
import { cleanSi, isSiKey, newSi, siOf, useSiOrder, useWholesale, type SiState } from "./ban-le/useSiOrder";
import type { SiApi, SiSwitchApi } from "./ban-le/SiPanel";

export type Unit = { unit: string; factorMilli: number; barcode?: string };
export type Product = { id: number; sku: string; name: string; baseUnit: string; sellByWeight: boolean | number; barcode?: string; units?: Unit[]; availableMilli?: number; price?: number | { unitPrice: number } | null; avgCost?: number; [k: string]: any };
export const priceOf = (p: Product) => (typeof p.price === "number" ? p.price : p.price?.unitPrice ?? 0);
const factor = (p: Product, unit: string) => (unit === p.baseUnit ? 1000 : p.units?.find((u) => u.unit === unit)?.factorMilli ?? 1000);
const unitPrice = (p: Product, unit: string) => Math.round((priceOf(p) * factor(p, unit)) / 1000);

export type Line = { key: string; product: Product; unit: string; qty: number; discount: number; note?: string; tareId?: number; discountReason?: string; /** Giá sửa tay (VND / đơn vị chính, quyền sales.price_edit) — gửi unitPriceOverride */ priceOverride?: number; /** Thuế suất dòng (bp) chọn tay ở Thu tiền ngay — giá đã gồm thuế; trống = theo mặt hàng */ vatRateBp?: number };
/** Đơn giá theo đơn vị của dòng, tính cả giá sửa tay (dùng cho tab không đang mở — tab đang mở dùng `shown`). */
const lineUnitPrice = (l: Line) => Math.round(((l.priceOverride ?? priceOf(l.product)) * factor(l.product, l.unit)) / 1000);
/** Một hoá đơn đang lập (tab). `cartId` là clientUuid khi gửi đơn — mỗi tab một mã riêng nên hàng đợi offline đúng từng tab. */
/** POS-KV B2: khoản thu khác (phí đóng gói...) — cộng vào tổng đơn, không bị giảm giá / voucher / điểm. */
export type Cart = { id: string; lines: Line[]; cartId: string; discount: number; note: string; customer: Cust | null; sellerId: number | null; charges: Charge[]; /** Bảng giá thu ngân chọn tay (null = tự động theo nhóm khách, khung giờ) */ priceListId?: number | null; /** Khuyến mãi thu ngân chọn tay (null = tự động lấy tốt nhất) */ promoPick?: number | null;
  /** Đơn sỉ (giao sau) của giỏ này — công tắc "Thu tiền ngay | Đơn sỉ", chi nhánh, ngày giao… (ban-le/useSiOrder.ts). Mỗi tab giỏ một đơn. */ si?: SiState };
const MAX_TABS = 10;
const TABS_KEY = "hm_pos_tabs";
const newCart = (): Cart => ({ id: uuid(), lines: [], cartId: uuid(), discount: 0, note: "", customer: null, sellerId: null, charges: [] });
function loadTabs(): { tabs: Cart[]; active: string } {
  try {
    const j = JSON.parse(localStorage.getItem(TABS_KEY) ?? "null");
    const tabs: Cart[] = (Array.isArray(j?.tabs) ? j.tabs : []).filter((t: any) => t && typeof t.id === "string" && typeof t.cartId === "string" && Array.isArray(t.lines)).slice(0, MAX_TABS)
      .map((t: any) => ({ id: t.id, cartId: t.cartId, lines: t.lines, discount: Number(t.discount) || 0, note: typeof t.note === "string" ? t.note : "", customer: t.customer ?? null, sellerId: typeof t.sellerId === "number" ? t.sellerId : null,
        charges: (Array.isArray(t.charges) ? t.charges : []).filter((x: any) => x && typeof x.key === "string" && typeof x.name === "string" && Number.isInteger(x.amount) && x.amount > 0),
        si: cleanSi(t.si) }));
    if (tabs.length) return { tabs, active: tabs.some((t) => t.id === j.active) ? j.active : tabs[0].id };
  } catch { /* hỏng hoặc bị chặn → chạy với 1 tab trống */ }
  const c = newCart();
  return { tabs: [c], active: c.id };
}
/** Có hộp thoại / BottomSheet (cả hai là <dialog open>) hoặc Sheet cũ đang mở: phím tắt và máy quét không được chen vào. */
const MODAL_OPEN = ".sheet-back, dialog[open]";
let saved = loadTabs();
const VIEW_KEY = "hm_pos_view";
/** Người chỉ có quyền đơn sỉ không có ca bán lẻ: giỏ chạy với "ca 0" (chỉ dùng cho giao diện, đơn sỉ không gắn ca). */
const NO_SHIFT = { id: 0, openedAt: null };
// "table" (Nhập theo bảng) đã bỏ → giá trị cũ trong localStorage rơi về "list"
const loadView = (): PosMode => { try { const v = localStorage.getItem(VIEW_KEY); return v === "grid" || v === "si" ? v : "list"; } catch { return "list"; } };
/** Ca đang mở lần tải gần nhất: chuyển Đơn sỉ → bán lẻ hiện quầy ngay (không nháy khung chờ), vẫn tải lại ca ở nền. */
let lastShift: any = null;

/**
 * Màn Bán hàng (góp ý khách 8/12): bán lẻ tại quầy (⚡ Bán nhanh / Bán thường). Đơn sỉ trên máy tính = công tắc "Thu tiền ngay | Đơn sỉ (giao sau)"
 * trên CÙNG giỏ (ban-le/useSiOrder.ts + SiPanel.tsx); điện thoại cũng vậy: công tắc trong MobileCart + bottom sheet MobileSiSheet.
 * Chế độ lấy theo URL trước (`?mode=si` — gợi ý khách sỉ, "Chuyển thành đơn sỉ", Ctrl K; `?mode=le` hoặc `?copy=1` — ép bán lẻ),
 * rồi theo lựa chọn gần nhất trên thanh chế độ (localStorage `hm_pos_view`). Chỉ bấm thanh chế độ mới ghi nhớ.
 * Người chỉ có quyền sỉ (b2b.write, không pos.sell) luôn ở Đơn sỉ; không có b2b.write thì không có Đơn sỉ.
 */
export default function Pos() {
  const can = useCan();
  const canPos = can("pos.sell"), canSi = can("b2b.write");
  const q = new URLSearchParams(useSearch());
  const [stored, setStored] = useState<PosMode>(loadView);
  const um = q.get("mode") === "si" || q.get("suaDon") ? "si" : q.get("mode"); // `?suaDon=:id` (sửa đơn sỉ có sẵn) cũng là Đơn sỉ
  let mode: PosMode = um === "si" ? "si" : um === "le" || q.get("copy") ? (stored === "si" ? "list" : stored) : stored;
  if (!canPos) mode = "si";
  else if (mode === "si" && !canSi) mode = "list";
  const choose = useCallback((m: PosMode) => {
    setStored(m);
    try { localStorage.setItem(VIEW_KEY, m); } catch { /* bỏ qua */ }
    navigate("/pos" + (m === "si" ? "?mode=si" : ""), true);
  }, []);
  if (mode === "si") {
    // Máy tính và điện thoại: Đơn sỉ là công tắc trên cùng giỏ bán hàng (`?mode=si` chỉ để mở sẵn công tắc, xem Sell). Người chỉ có quyền sỉ: công tắc khoá ở Đơn sỉ, KHÔNG cần mở ca.
    if (!canPos) return <Sell shift={NO_SHIFT} pview="list" chooseView={choose} canSi siLocked />;
    mode = stored === "si" ? "list" : stored;
  }
  return <Retail mode={mode} onMode={choose} canSi={canSi} wantSi={um === "si"} />;
}

function Retail({ mode, onMode, canSi, wantSi }: { mode: PosMode; onMode: (m: PosMode) => void; canSi: boolean; /** đang mở bằng ?mode=si */ wantSi: boolean }) {
  const can = useCan();
  const shift = useAsync(async () => {
    try { const r = await get("/shifts/current", undefined, { silent: true }); return r?.shift ?? r?.id ? (r.shift ?? r) : null; }
    catch (e) { if (e instanceof ApiError && (e.status === 404 || e.code === "not_found")) return null; throw e; }
  }, []);
  useEffect(() => { if (!shift.loading) lastShift = shift.err ? null : shift.data ?? null; }, [shift.loading, shift.data, shift.err]);
  const s = shift.loading ? lastShift : shift.data;
  if (shift.loading && !(s && s.status !== "closed")) return <SkeletonTiles count={12} label="Đang tải ca bán hàng" />;
  if (shift.err) return <Banner tone="danger">Không tải được thông tin ca. <Button size="sm" variant="ghost" onClick={shift.reload}>Thử lại</Button></Banner>;
  if (!s || s.status === "closed") {
    // Chưa mở ca: đơn sỉ không cần ca (không thu tiền, không đụng két) → vẫn lập được, công tắc khoá ở Đơn sỉ
    if (canSi && wantSi) return <Sell shift={NO_SHIFT} pview="list" chooseView={onMode} canSi siLocked />;
    return <OpenShift onOpened={shift.reload} allowed={can("pos.shift")} onSi={canSi ? () => navigate("/pos?mode=si") : undefined} />;
  }
  return <Sell shift={s} pview={mode} chooseView={onMode} canSi={canSi} />;
}

function OpenShift({ onOpened, allowed, onSi }: { onOpened: () => void; allowed: boolean; /** có quyền đơn sỉ: lập đơn sỉ không cần mở ca */ onSi?: () => void }) {
  const mobile = useMobile(); // ≤ 768px: màn mở ca riêng (P6), mặc định đếm theo mệnh giá bằng nút −/+
  const [cash, setCash] = useState(0), [busy, setBusy] = useState(false), [byDenom, setByDenom] = useState(mobile), [denoms, setDenoms] = useState<Denoms>({});
  const auth = useAuth();
  const last = useAsync(async () => { try { return (await get("/shifts/last", undefined, { silent: true }))?.shift ?? null; } catch { return null; } }, []);
  const l = last.data;
  const open = async () => { setBusy(true); try { await post("/shifts/open", { openingCash: cash, ...(byDenom ? { denoms: Object.fromEntries(Object.entries(denoms).filter(([, n]) => n > 0)) } : {}) }); toast("Đã mở ca", "ok"); window.dispatchEvent(new Event("hm:shift")); onOpened(); } catch {} finally { setBusy(false); } };
  if (mobile) {
    return <MobileOpenShift storeLine={`${auth.user?.storeName ? auth.user.storeName + " · " : ""}${auth.user?.fullName ?? ""}`} allowed={allowed} busy={busy} last={l ?? null} lastLoading={last.loading}
      byDenom={byDenom} onByDenom={(v) => { setByDenom(v); if (v) setCash(denomsTotal(denoms)); }} denoms={denoms} onDenoms={(d) => { setDenoms(d); setCash(denomsTotal(d)); }} cash={cash} onCash={setCash} onOpen={open} />;
  }
  return (
    <div className="hero-panel">
      <div className="hero-grid">
        <Card className="hero-main">
          <div className="stack">
            <div>
              <h2 style={{ margin: 0, fontSize: "1.35rem" }}>Mở ca bán hàng</h2>
              <div className="muted">{auth.user?.storeName ? `${auth.user.storeName} · ` : ""}{auth.user?.fullName ?? ""} · {fmtDate(new Date().toISOString())}</div>
            </div>
            <div className="muted">Chưa có ca đang mở. Đếm tiền mặt đầu ca trong két và nhập vào để bắt đầu bán hàng.</div>
            <Switch label="Đếm theo mệnh giá" value={byDenom} onChange={(v) => { setByDenom(v); if (v) setCash(denomsTotal(denoms)); }} />
            {byDenom ? <DenomCounter value={denoms} onChange={(d) => { setDenoms(d); setCash(denomsTotal(d)); }} /> : <MoneyInput label="Tiền đầu ca (₫)" value={cash} onChange={setCash} hint={l ? `Gợi ý: ca trước kiểm đếm ${money(l.countedCash)}` : undefined} />}
            {l && (l.keptCash ?? l.countedCash) > 0 && !byDenom && cash !== (l.keptCash ?? l.countedCash) && <div><Button size="sm" variant="soft" onClick={() => setCash(l.keptCash ?? l.countedCash)}>Dùng {l.keptCash != null ? "số tiền giữ lại" : "số tiền"} ca trước ({money(l.keptCash ?? l.countedCash)})</Button></div>}
            <Button size="lg" block loading={busy} disabled={!allowed} onClick={open}>Mở ca</Button>
            {!allowed && <div className="err">Bạn không có quyền mở ca.</div>}
            {onSi && <Button block variant="ghost" data-testid="pos-open-si" onClick={onSi}>Lập đơn sỉ (giao sau, không cần mở ca)</Button>}
          </div>
        </Card>
        <div className="stack">
          <Card title="Ca gần nhất của bạn">
            {last.loading ? <SkeletonCard bare lines={3} /> : !l ? <div className="muted">Chưa có ca nào đã chốt. Ca đầu tiên sẽ hiện tổng kết ở đây.</div> : (
              <div className="stack">
                <div className="muted small">Ca #{l.id} · {fmtDateTime(l.openedAt)} → {fmtTime(l.closedAt)}</div>
                <div className="grid2">
                  <div className="kpi"><div className="l">Doanh thu</div><div className="v">{money(l.revenue)}</div><div className="s small muted">{l.orderCount} đơn</div></div>
                  <div className="kpi"><div className="l">Tiền kiểm đếm</div><div className="v">{money(l.countedCash)}</div><div className="s small muted">đầu ca {money(l.openingCash)}</div></div>
                </div>
                <div className={"banner " + (l.diffCash ? "" : "info")}>{l.diffCash ? `Chênh lệch ${l.diffCash > 0 ? "thừa" : "thiếu"} ${money(Math.abs(l.diffCash))}` : "Khớp tiền, không chênh lệch."}</div>
              </div>
            )}
          </Card>
          <Card title="Phím tắt khi bán hàng" className="kbd-card">
            <div className="kbd-list"><span><kbd>F2</kbd> Tìm sản phẩm</span><span><kbd>F3</kbd> Hoá đơn mới</span><span><kbd>Ctrl</kbd>+<kbd>1…9</kbd> Chuyển hoá đơn</span><span><kbd>F4</kbd> Quét mã</span><span><kbd>F6</kbd> Nhập nhanh</span><span><kbd>F8</kbd> Giảm giá đơn</span><span><kbd>F9</kbd> Thanh toán</span><span><kbd>F10</kbd> Giao hàng</span><span><kbd>Esc</kbd> Đóng hộp thoại</span></div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Sell({ shift, pview, chooseView, canSi, siLocked }: { shift: any; pview: PosMode; chooseView: (m: PosMode) => void; canSi: boolean; /** chỉ có quyền đơn sỉ: công tắc khoá ở Đơn sỉ */ siLocked?: boolean }) {
  const mobile = useMobile(); // ≤ 768px: giỏ là màn riêng (P2), cùng dữ liệu/hành động với giỏ máy tính
  const [moveOpen, setMoveOpen] = useState(false);
  const [weighKey, setWeighKey] = useState<string | null>(null), [discKey, setDiscKey] = useState<string | null>(null);
  // P1: chọn nhiều hàng rồi thêm một lần (điện thoại): bấm ô để chọn / bỏ chọn, thanh dưới "Xong (N)" đưa cả loạt vào giỏ
  const [multi, setMulti] = useState(false), [picked, setPicked] = useState<Map<number, Product>>(new Map());
  // N4: bì cân — chỉ hiện khi bật cài đặt; qty trên giao diện là khối lượng CẢ bì, gửi lên là khối lượng tịnh + bì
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
  const setCustomer = async (c: Cust | null) => {
    // đổi khách → chi nhánh giao chọn lại; chi nhánh cất sẵn của khách cũ không dùng được nữa → hỏi trước khi bỏ
    if (c?.id !== tab.customer?.id && hasOtherBranchLines(tab) && !(await confirmDialog({ title: "Đổi khách?", message: "Giỏ này đang có đơn của nhiều chi nhánh của khách cũ. Đổi khách sẽ bỏ các đơn chi nhánh đó (chi nhánh đang xem được giữ lại hàng).", confirmLabel: "Đổi khách", cancelLabel: "Giữ khách cũ", danger: true }))) return;
    patch((t) => ({ customer: c, ...(t.si ? { si: { ...t.si, addressId: "", branch: undefined, quoteId: undefined, byBranch: undefined } } : {}) }));
  };
  const patchCart = (f: (c: Cart) => Cart) => setTabs((ts) => ts.map((t) => (t.id === tab.id ? f(t) : t)));
  const patchTabSi = (id: string, p: Partial<SiState>) => setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, si: { ...(t.si ?? newSi()), ...p } } : t)));
  const patchSi = (p: Partial<SiState>) => patchTabSi(tab.id, p);
  // Đơn sỉ là công tắc của giỏ (cả máy tính lẫn điện thoại). Người chỉ có quyền sỉ: luôn ở Đơn sỉ.
  const siAvail = canSi;
  const siOn = siAvail && (!!siLocked || !!tab.si?.on);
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
  const groups = useAsync(() => get("/product-groups", undefined, { silent: true }).then((r) => items<{ id: number; name: string }>(r)).catch(() => [] as { id: number; name: string }[]), []);
  const prods = useAsync(() => get("/products", { sort: "relevance", q: dq, limit: 60, active: 1, ...(groupId ? { groupId } : {}) }).then((r) => { noteDefaultVat(r); return items<Product>(r); }), [dq, groupId]);
  const [view, setView] = useState<"products" | "cart">("products");
  const [scan, setScan] = useState(false);
  const [quickKey, setQuickKey] = useState<string | null>(null); // điện thoại: dòng hàng cân đang mở bảng gõ khối lượng
  const [focusReq, setFocusReq] = useState<{ key: string; n: number } | null>(null); // hàng cân vừa chọn: focus ô khối lượng của dòng trong giỏ
  const [asking, setAsking] = useState<{ p: Product; unit?: string } | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false), [quickCust, setQuickCust] = useState(false), [cartPromo, setCartPromo] = useState<Preview | null>(null);
  const [delivery, setDelivery] = useState(false); // B3: bán giao hàng tại quầy
  const [receipt, setReceipt] = useState<{ order: any; names: Record<number, string> } | null>(null);
  const [settings, setSettings] = useState(false);
  const [scanCfg, setScanCfg] = useState<ScannerSettings>(loadScannerSettings);
  const queue = useQueue();
  const totalRef = useRef(0);
  // Điện thoại: thanh xanh của màn bán hàng thay thanh tiêu đề chung (như máy tính); màn thanh toán P3 vẫn dùng khung chung
  useEffect(() => {
    if (!mobile || checkout) return;
    document.body.classList.add("pos-m-on");
    return () => document.body.classList.remove("pos-m-on");
  }, [mobile, checkout]);

  // A4: danh sách người bán; endpoint chưa có (404) hoặc lỗi → ẩn ô chọn, không gửi sellerId
  const sellers = useAsync(() => get("/pos/sellers", undefined, { silent: true }).then((r) => items<{ id: number; name: string }>(r)).catch(() => null), []);

  // A1: thao tác trên tab
  const live = useRef({ tabs, tab }); live.current = { tabs, tab };
  const addTab = () => {
    if (live.current.tabs.length >= MAX_TABS) { toast(`Tối đa ${MAX_TABS} hoá đơn cùng lúc`, "info"); return; }
    const c = newCart(); setTabs((ts) => [...ts, c]); setActiveId(c.id); setView("products");
  };
  const gotoTab = (i: number) => { const t = live.current.tabs[i]; if (t) { setActiveId(t.id); setView("products"); } };
  const closeTab = async (id: string) => {
    const t = live.current.tabs.find((x) => x.id === id);
    if (!t) return;
    if (t.lines.length && !(await confirmDialog({ title: "Đóng hoá đơn còn hàng?", message: "Hoá đơn này còn hàng trong giỏ. Đóng tab sẽ bỏ giỏ hàng.", confirmLabel: "Đóng và bỏ giỏ", cancelLabel: "Giữ lại", danger: true }))) return;
    const ts = live.current.tabs; // đọc lại sau khi hỏi: giỏ có thể đã đổi trong lúc hộp xác nhận mở
    if (!ts.some((x) => x.id === id)) return;
    if (ts.length <= 1) { const c = newCart(); setTabs([c]); setActiveId(c.id); return; }
    const i = ts.findIndex((x) => x.id === id), rest = ts.filter((x) => x.id !== id);
    setTabs(rest);
    if (id === live.current.tab.id) setActiveId(rest[Math.min(i, rest.length - 1)].id);
  };
  /** Sau khi thanh toán: tab trống lại nếu là tab duy nhất, còn nhiều tab thì đóng tab vừa bán. */
  const finishTab = (id: string) => {
    const ts = live.current.tabs;
    if (ts.length <= 1) { const c = newCart(); setTabs([c]); setActiveId(c.id); return; }
    const i = ts.findIndex((x) => x.id === id), rest = ts.filter((x) => x.id !== id);
    setTabs(rest);
    if (id === live.current.tab.id) setActiveId(rest[Math.min(i, rest.length - 1)].id);
  };
  /**
   * Sau khi ghi đơn sỉ (kể cả nhiều giỏ một lượt), ở lại màn Bán hàng: bỏ chi nhánh vừa lưu; hết chi nhánh có hàng thì đóng tab.
   * `id` là mã tab hoặc mã giỏ ảo của một chi nhánh (`tab::addressId`, xem si-branches.ts).
   */
  const dropTab = (id: string, addr?: string) => {
    const v = parseVid(id), tabId = v?.tabId ?? id, a = v?.addr ?? addr ?? "";
    setTabs((ts) => { const rest = ts.flatMap((x) => { if (x.id !== tabId) return [x]; const n = x.si ? branchSaved(x, a) : null; return n ? [n] : []; }); return rest.length ? rest : [newCart()]; });
  };
  /** Mở một giỏ MỚI dựng từ giỏ trống `f(base)` rồi chuyển tới đó (false nếu đã đủ số tab). */
  const openCart = (f: (base: Cart) => Cart): boolean => {
    if (live.current.tabs.length >= MAX_TABS) return false;
    const n = f(newCart()); setTabs((ts) => [...ts, n]); setActiveId(n.id); setView("products"); return true;
  };
  useEffect(() => { if (!tabs.some((t) => t.id === activeId)) setActiveId(tabs[0].id); }, [tabs, activeId]);
  const order = useSiOrder({ cart: tab, tabs, enabled: siOn, patch: patchSi, onSaved: (id, addr) => { dropTab(id, addr); setView("products"); } });
  const br = useSiBranches({ cart: tab, order, setCart: patchCart });
  const toggleSi = (on: boolean) => patchSi(on ? { on: true } : { on: false, auto: customer?.id });
  const siOnRef = useRef(siOn); siOnRef.current = siOn;
  const keyApi = useRef({ addTab, gotoTab, canSi, chooseView, toggleSi, siAvail, siLocked: !!siLocked, siOn }); keyApi.current = { addTab, gotoTab, canSi, chooseView, toggleSi, siAvail, siLocked: !!siLocked, siOn };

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
      else if (e.key === "F10" && totalRef.current > 0) { e.preventDefault(); (document.querySelector('[data-testid="pos-delivery"]') as HTMLButtonElement | null)?.click(); }
      else if (e.key === "F9" && totalRef.current > 0) {
        e.preventDefault();
        if (mobileRef.current && !siOnRef.current) setCheckout(true);
        else (document.querySelector(siOnRef.current ? (mobileRef.current ? '[data-si-primary]:not(:disabled), [data-testid="m-si-open"]:not(:disabled)' : '[data-si-primary]:not(:disabled)') : '[data-testid="pos-pay"]:not(:disabled)') as HTMLButtonElement | null)?.click(); // nút Thanh toán / Lưu & giữ hàng / Lưu tất cả (bị khoá khi chưa đủ điều kiện)
      }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); keyApi.current.gotoTab(Number(e.key) - 1); }
      else if (isSiKey(e) && keyApi.current.canSi) {
        e.preventDefault();
        if (keyApi.current.siAvail && !keyApi.current.siLocked) keyApi.current.toggleSi(!keyApi.current.siOn); // máy tính: bật/tắt công tắc Đơn sỉ của giỏ
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  // A-22: có khách → lấy giá riêng của khách (bảng giá kind=customer, kênh pos/all) từ máy chủ; không lấy được thì giữ giá hiển thị
  const [custPrices, setCustPrices] = useState<Record<number, number>>({});
  const prodKey = lines.map((l) => l.product.id).join(",");
  useEffect(() => {
    if (siOn || (!customer && !priceListId)) { setCustPrices({}); return; } // Đơn sỉ: giá theo bảng giá khách của kênh sỉ (useSiOrder)
    let live = true;
    (async () => {
      const out: Record<number, number> = {};
      await Promise.all([...new Set(lines.map((l) => l.product.id))].map(async (id) => {
        try { const r = await get("/prices/quote", { productId: id, channel: "pos", customerId: customer?.id, priceListId: priceListId ?? undefined }, { silent: true }); if (typeof r?.unitPrice === "number") out[id] = r.unitPrice; } catch { /* giữ giá hiển thị */ }
      }));
      if (live) setCustPrices(out);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id, prodKey, priceListId, siOn]);
  // Bảng giá áp dụng được lúc này (hợp lệ theo kênh, nhóm khách, hiệu lực và khung giờ) — hiện ở ô "Bảng giá"
  const [pls, setPls] = useState<{ items: { id: number; name: string }[]; current: { id: number; name: string } | null } | null>(null);
  useEffect(() => {
    let live = true;
    get("/price-lists/applicable", { channel: "pos", customerId: customer?.id }, { silent: true }).then((r) => { if (live) setPls(r); }).catch(() => { if (live) setPls(null); });
    return () => { live = false; };
  }, [customer?.id]);
  useEffect(() => { if (priceListId && pls && !pls.items.some((x) => x.id === priceListId)) setPriceListId(null); }, [pls]); // eslint-disable-line
  // Dòng hiển thị: giá riêng của khách / bảng giá chọn tay, rồi giá sửa tay (nếu có). `listPrice` = giá bảng giá trước khi sửa tay.
  const effPrices = siOn ? order.listByProduct : custPrices;
  const shown = useMemo(() => lines.map((l) => {
    const list = effPrices[l.product.id] ?? priceOf(l.product);
    return effPrices[l.product.id] != null || l.priceOverride != null ? { ...l, product: { ...l.product, price: l.priceOverride ?? list, listPrice: list } } : l;
  }), [lines, effPrices]);
  // Sửa giá tay: chủ + quản lý (sales.price_edit). Dòng gợi ý giá: lần trước của khách, gợi ý từ giá nhập (máy chủ chỉ trả khi xem được giá vốn).
  const canEditPrice = can("sales.price_edit");
  const [priceHints, setPriceHints] = useState<Record<string, PriceHint>>({});
  useEffect(() => {
    const ids = [...new Set(lines.map((l) => l.product.id))];
    if (!ids.length || !can("prices.view_sell")) { setPriceHints({}); return; }
    let live = true;
    const t = setTimeout(() => {
      post("/prices/quote-batch", { productIds: ids, channel: "pos", hints: true, ...(customer ? { customerId: customer.id } : {}) }, { silent: true })
        .then((r: any) => { if (live) setPriceHints(r?.hints ?? {}); }).catch(() => { if (live) setPriceHints({}); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id, prodKey]);
  /** Áp giá sửa tay theo đơn vị đang chọn của dòng; null hoặc bằng giá bảng giá = bỏ sửa tay. */
  const setLinePrice = (key: string, perUnit: number | null) => setLines((ls) => ls.map((l) => {
    if (l.key !== key) return l;
    const list = effPrices[l.product.id] ?? priceOf(l.product);
    const base = perUnit == null ? null : Math.round((perUnit * 1000) / factor(l.product, l.unit));
    const { priceOverride: _old, ...rest } = l;
    return base == null || base === list ? rest : { ...rest, priceOverride: base };
  }));
  // Thuế GTGT theo loại khách (góp ý khách 12/12/2026): đơn sỉ luôn khoá; Thu tiền ngay khoá khi bật Cài đặt → "Bán lẻ: thuế GTGT theo loại khách".
  // Máy chủ tính lại khi lưu; mất mạng thì dùng mức đã biết của khách (khách lẻ = Cá nhân 5%).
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
  const vatLock: VatLock | null = vatMode.data && (siOn ? vatMode.data.b2bByCustomer : vatMode.data.byCustomer) ? { bp: vatMode.data.bp, taxType: vatMode.data.taxType, hasCustomer: !!customer } : null;
  const subtotal = useMemo(() => shown.reduce((s, l) => s + Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * unitPrice(l.product, l.unit)) - l.discount, 0), [shown, tare.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const chargesTotal = charges.reduce((s, c) => s + c.amount, 0);
  // Thuế GTGT cộng thêm (Thu tiền ngay, mặc định 0%) — tính y hệt máy chủ
  const vat = useMemo(() => posVat(shown.map((l) => Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * unitPrice(l.product, l.unit)) - l.discount), shown.map((l) => vatLock?.bp ?? l.vatRateBp ?? 0), discount), [shown, discount, tare.data, vatLock?.bp]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = Math.max(0, subtotal - discount) + vat.total + chargesTotal;
  totalRef.current = siOn ? order.totals.total : total;
  const count = lines.length;

  const add = (p: Product, unit?: string, qty?: number) => {
    const u = unit ?? p.baseUnit;
    if (p.sellByWeight && qty === undefined && u === p.baseUnit) {
      // Hàng cân: vào giỏ ngay (mặc định 1 kg), thu ngân gõ khối lượng ngay trong dòng giỏ — đã có dòng thì chỉ focus dòng đó
      const ex = lines.find((l) => l.product.id === p.id && l.unit === u);
      const key = ex?.key ?? uuid();
      if (!ex) setLines((ls) => (ls.some((l) => l.product.id === p.id && l.unit === u) ? ls : [...ls, { key, product: p, unit: u, qty: 1, discount: 0 }]));
      setFocusReq((r) => ({ key, n: (r?.n ?? 0) + 1 }));
      return;
    }
    setLines((ls) => {
      const ex = ls.find((l) => l.product.id === p.id && l.unit === u);
      if (ex && !p.sellByWeight) return ls.map((l) => (l === ex ? { ...l, qty: l.qty + (qty ?? 1) } : l));
      if (ex) return ls.map((l) => (l === ex ? { ...l, qty: Math.round((l.qty + (qty ?? 1)) * 1000) / 1000 } : l));
      return [...ls, { key: uuid(), product: p, unit: u, qty: qty ?? 1, discount: 0 }];
    });
  };
  useEffect(() => {
    if (!focusReq) return;
    if (mobile) { setQuickKey(focusReq.key); return; }
    const el = document.querySelector<HTMLInputElement>(`[data-qty-key="${focusReq.key}"]`);
    el?.scrollIntoView?.({ block: "nearest" }); el?.focus(); el?.select();
  }, [focusReq]); // eslint-disable-line
  const backToSearch = () => { const el = document.querySelector<HTMLInputElement>("[data-pos-search]"); el?.focus(); el?.select(); };
  /** Enter ở ô số lượng trong giỏ: xuống ô số lượng dòng dưới; dòng cuối thì quay về ô tìm. */
  const enterXuong = () => { const cur = document.activeElement as HTMLElement | null; if (!cur) return backToSearch(); focusNextField(cur, [...document.querySelectorAll<HTMLInputElement>(".pos-cart input[data-qty-key]")], backToSearch); };
  const onScan = async (code: string) => {
    try {
      const r = await get("/products/lookup", { code });
      const p = r.product as Product;
      if (r.lot?.status === "expired") toast("Lô này đã hết hạn — không bán", "error");
      else if (r.weight?.qtyMilli > 0) { add(p, p.baseUnit, r.weight.qtyMilli / 1000); toast(`Đã thêm: ${p.name} · ${(r.weight.qtyMilli / 1000).toLocaleString(NUM_LOCALE)} ${unitLabel(p.baseUnit)}`, "ok"); } // tem cân: khối lượng tịnh, không trừ bì
      else { add(p, r.unit?.unit ?? undefined); toast(`Đã thêm: ${p.name}`, "ok"); }
    } catch { /* toast từ api */ }
  };

  // A3: tra mã từ máy quét USB/Bluetooth — barcode hàng hoặc barcode đơn vị quy đổi (thêm đúng đơn vị)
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
    // Tem cân EAN-13 (2 + mã hàng + gram + số kiểm): thêm đúng hàng với đúng khối lượng trên tem, giá hiện hành tính ở máy chủ.
    // Khối lượng trên tem đã là KHỐI LƯỢNG TỊNH → dòng không gắn loại bì (tareId trống), không trừ bì lần nữa dù "pos.tare_enabled" đang bật.
    if (r.weight && typeof r.weight.qtyMilli === "number" && r.weight.qtyMilli > 0) {
      add(p, p.baseUnit, r.weight.qtyMilli / 1000);
      toast(`Đã thêm: ${p.name} · ${(r.weight.qtyMilli / 1000).toLocaleString(NUM_LOCALE)} ${unitLabel(p.baseUnit)}`, "ok");
      return;
    }
    const unit: string | undefined = r.unit?.unit ?? undefined;
    const byWeight = !!p.sellByWeight && (unit === undefined || unit === p.baseUnit);
    if (byWeight) { add(p, unit); return; } // vào giỏ ngay, focus ô khối lượng của dòng
    if (scanCfg.mode === "ask") { setAsking({ p, unit }); return; }
    add(p, unit); toast(`Đã thêm: ${p.name}`, "ok");
  };
  const hw = useRef(onHardwareScan); hw.current = onHardwareScan;
  useEffect(() => {
    if (!scanCfg.on) return;
    const det = createScanDetector();
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (document.querySelector(MODAL_OPEN)) { det.reset(); return; } // đang mở hộp thoại: không chen vào
      const sc = det.push({ key: e.key, t: e.timeStamp });
      if (!sc) return;
      // Máy quét gõ vào ô đang focus → xoá phần vừa bị gõ vào ô rồi xử lý như quét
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

  // A5: sao chép hoá đơn — màn Đơn hàng ghi sessionStorage["hm_pos_copy"] rồi mở /pos?copy=1 → mở TAB MỚI với đúng hàng đó.
  // Đang ở /pos mà có ?copy=1 mới (màn không còn dựng lại khi chỉ đổi query) → chạy lại.
  const [copyTick, setCopyTick] = useState(0);
  useSearchChange((p, changed) => { if (changed("copy") && p.get("copy") === "1") setCopyTick((x) => x + 1); });
  useEffect(() => {
    if (new URLSearchParams(location.search).get("copy") !== "1") return;
    let req: any = null;
    try { const raw = sessionStorage.getItem("hm_pos_copy"); sessionStorage.removeItem("hm_pos_copy"); req = raw ? JSON.parse(raw) : null; } catch { req = null; }
    setQuery({ copy: undefined, mode: "le" }); // giữ chế độ bán lẻ trên URL (dù chế độ nhớ gần nhất là Đơn sỉ)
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
        const raw = l.qtyMilli / f; // qtyMilli tính theo đơn vị chính (như cột order_lines.qty_milli) → quy ra số lượng theo đơn vị của dòng
        const qty = p.sellByWeight ? Math.round(raw * 1000) / 1000 : Math.max(1, Math.round(raw));
        const ex = out.find((o) => o.product.id === p.id && o.unit === l.unit);
        if (ex) ex.qty = Math.round((ex.qty + qty) * 1000) / 1000; else out.push({ key: uuid(), product: p, unit: l.unit, qty, discount: 0 });
      }
      if (!out.length) { toast("Không có hàng nào còn bán để sao chép", "error"); return; }
      const c: Cart = { ...newCart(), lines: out, customer: req.customerId ? { id: Number(req.customerId), name: String(req.customerName ?? `Khách #${req.customerId}`) } : null };
      if (live.current.tabs.length >= MAX_TABS) { toast(`Đã đủ ${MAX_TABS} hoá đơn — đóng bớt một hoá đơn rồi sao chép lại`, "error"); return; }
      setTabs((ts) => [...ts, c]); setActiveId(c.id); setView("cart");
      toast(skipped.length ? `Đã sao chép. Bỏ qua ${skipped.length} hàng không còn bán: ${skipped.join(", ")}` : "Đã sao chép hoá đơn sang hoá đơn mới", skipped.length ? "info" : "ok");
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyTick]);

  const reset = () => { patch((t) => ({ lines: [], discount: 0, note: "", customer: null, cartId: uuid(), sellerId: null, charges: [], priceListId: null, si: t.si ? newSi(t.si.on) : undefined })); setView("products"); };
  /** Chuyển giỏ hiện tại sang màn Tạo đơn sỉ (khách, dòng hàng, giá sửa tay) rồi xoá giỏ quầy — hỏi xác nhận vì giỏ bị bỏ. */
  const toB2b = async () => {
    if (!lines.length) return;
    if (!(await confirmDialog({ title: "Chuyển thành đơn sỉ?", message: "Giỏ hàng này sẽ được mang sang màn Tạo đơn sỉ và xoá khỏi quầy.", confirmLabel: "Chuyển sang đơn sỉ", cancelLabel: "Giữ ở quầy" }))) return;
    putPosCart({
      customerId: customer?.id ?? null, addressId: null,
      lines: lines.map((l) => ({ productId: l.product.id, unit: l.unit, qty: l.qty, ...(l.priceOverride != null ? { priceOverride: Math.round((l.priceOverride * factor(l.product, l.unit)) / 1000) } : {}), ...(l.note?.trim() ? { note: l.note.trim().slice(0, 200) } : {}) })),
    });
    reset();
    await new Promise((r) => setTimeout(r, 60)); // để giỏ rỗng kịp ghi vào localStorage trước khi rời màn (effect lưu tab chạy sau render)
    // Chế độ Đơn sỉ ngay trong màn Bán hàng (không ghi nhớ chế độ: lần sau mở Bán hàng vẫn là bán lẻ như đã chọn)
    navigate("/pos?mode=si&from=pos", true);
  };
  const canToB2b = canSi;
  // Khách sỉ (≥ 2 chi nhánh hoặc có mã số thuế — xem useWholesale) → công tắc Đơn sỉ tự bật (effect bên dưới)
  const ws = useWholesale(customer?.id, canSi);
  // Chọn khách sỉ → công tắc TỰ BẬT sang "Đơn sỉ (giao sau)" (một lần cho mỗi khách; gạt về "Thu tiền ngay" thì không tự bật lại)
  useEffect(() => {
    if (!siAvail || siLocked || siOn || !customer || !ws || tab.si?.auto === customer.id) return;
    const id = tab.id;
    patchSi({ on: true, auto: customer.id });
    toast(`Đã chuyển sang đơn sỉ cho ${customer.name} (giữ hàng, giao sau)`, "info", { label: "Thu tiền ngay", onClick: () => patchTabSi(id, { on: false }) });
  }, [!!ws, customer?.id, siOn, siAvail]); // eslint-disable-line
  // Đường dẫn cũ `/pos?mode=si[&customerId=&date=]` (Ctrl K, gợi ý khách sỉ, liên kết): mở /pos với công tắc Đơn sỉ bật, giữ khách + ngày giao
  const search = useSearch();
  useEffect(() => {
    const p = new URLSearchParams(search);
    if (p.get("mode") !== "si" || !canSi) return;
    const cq = Number(p.get("customerId")) || 0, date = /^\d{4}-\d{2}-\d{2}$/.test(p.get("date") ?? "") ? p.get("date")! : null;
    if (shift.id !== 0) setQuery({ mode: undefined, customerId: undefined, date: undefined, from: undefined });
    (async () => {
      let c: Cust | null = null;
      if (cq) { const r: any = await get(`/customers/${cq}`, undefined, { silent: true }).catch(() => null); if (r?.id) c = { id: r.id, name: r.name, phone: r.phone ?? null, code: r.code ?? null }; }
      const cur = live.current.tab, si = newSi(true, { ...(date ? { date } : {}), ...(c ? { auto: c.id } : {}) });
      if (!cur.lines.length && (!cur.customer || cur.customer.id === c?.id)) setTabs((ts) => ts.map((t) => (t.id === cur.id ? { ...t, si: { ...(t.si ?? newSi()), ...si }, ...(c ? { customer: c } : {}) } : t)));
      else if (live.current.tabs.length < MAX_TABS) { const n: Cart = { ...newCart(), si, customer: c }; setTabs((ts) => [...ts, n]); setActiveId(n.id); }
      else toast(`Đã đủ ${MAX_TABS} hoá đơn — đóng bớt một hoá đơn rồi lập đơn sỉ`, "error");
    })();
  }, [search]); // eslint-disable-line
  // `/pos?suaDon=:id` (thay cho /b2b-orders/:id/sua): nạp đơn sỉ có sẵn vào một tab ở Đơn sỉ, lưu bằng PUT /b2b/orders/:id (chỉ đơn nháp / mới / đã xác nhận)
  const suaId = Number(new URLSearchParams(search).get("suaDon")) || 0;
  useEffect(() => {
    if (!suaId || mobileRef.current || !canSi) return;
    if (shift.id !== 0) setQuery({ suaDon: undefined });
    (async () => {
      const had = live.current.tabs.find((t) => t.si?.orderId === suaId);
      if (had) { setActiveId(had.id); setView("products"); return; }
      try {
        const o: any = await get(`/b2b/orders/${suaId}`);
        if (!["draft", "new", "confirmed"].includes(o.status)) { toast(`Đơn ${o.code} đang ở trạng thái “${o.status}”, không sửa được ở đây — mở chi tiết đơn để xem`, "error"); return; }
        const cu: any = await get(`/customers/${o.customerId}`, undefined, { silent: true }).catch(() => null);
        const pm = await productsByIds(o.lines.map((l: any) => l.productId));
        const vat: Record<string, number> = {};
        const ls: Line[] = o.lines.map((l: any) => {
          const key = uuid(); vat[key] = l.vatRateBp;
          return { key, product: (pm.get(l.productId) ?? { id: l.productId, name: l.productName, sku: "", baseUnit: l.unit }) as unknown as Product, unit: l.unit, qty: l.qty, discount: l.discount ?? 0, priceOverride: l.unitPrice, ...(l.note ? { note: l.note } : {}) };
        });
        const c: Cart = {
          ...newCart(), lines: ls, note: o.note ?? "", customer: { id: o.customerId, name: o.customerName, phone: cu?.phone ?? null, code: cu?.code ?? null },
          si: newSi(true, { addressId: String(o.addressId), branch: o.addressLabel ?? undefined, date: o.deliveryDate, window: o.deliveryWindow ?? "", reason: o.discountReason ?? "", vat, auto: o.customerId, orderId: o.id, orderCode: o.code, orderStatus: o.status, ...(o.quoteId ? { quoteId: o.quoteId } : {}) }),
        };
        const cur = live.current.tab;
        if (!cur.lines.length && !cur.customer && !hasOtherBranchLines(cur)) setTabs((ts) => ts.map((t) => (t.id === cur.id ? { ...c, id: t.id } : t)));
        else if (!openCart(() => c)) { toast(`Đã đủ ${MAX_TABS} hoá đơn — đóng bớt một hoá đơn rồi sửa đơn`, "error"); return; }
        setView("products");
      } catch { toast("Không tải được đơn để sửa", "error"); }
    })();
  }, [suaId]); // eslint-disable-line
  const names = Object.fromEntries(lines.map((l) => [l.product.id, l.product.name]));
  const payloadBase = () => ({
    clientUuid: cartId,
    lines: lines.map((l) => ({ productId: l.product.id, unit: l.unit, qty: tareOf(l) ? Math.max(0.001, Math.round((l.qty - tareOf(l) / 1000) * 1000) / 1000) : l.qty, ...(tareOf(l) ? { tareMilli: tareOf(l) } : {}), ...(l.discount ? { discount: l.discount, ...(l.discountReason ? { discountReason: l.discountReason } : {}) } : {}), ...(l.note?.trim() ? { note: l.note.trim().slice(0, 200) } : {}), ...(l.priceOverride != null ? { unitPriceOverride: l.priceOverride } : {}), ...(l.vatRateBp != null ? { vatRateBp: l.vatRateBp } : {}) })),
    ...(customer ? { customerId: customer.id } : {}),
    ...(priceListId ? { priceListId } : {}),
    ...(discount ? { discount } : {}),
    ...(promoPick ? { promotionId: promoPick } : {}),
    ...(charges.length ? { charges: charges.map((c) => ({ ...(c.chargeTypeId ? { chargeTypeId: c.chargeTypeId } : { name: c.name }), amount: c.amount })) } : {}),
    ...(note ? { note } : {}),
    // A4: chỉ gửi sellerId khi máy chủ có danh sách người bán và người chọn khác người đăng nhập
    ...(sellers.data && sellerId != null && sellerId !== auth.user?.id && sellers.data.some((x) => x.id === sellerId) ? { sellerId } : {}),
    // A-09: ca đang bán và giá khách đã thấy — để đơn lập offline đồng bộ lại đúng ca / đúng giá
    shiftId: shift.id,
    priceSnapshot: [...new Map(shown.map((l) => [l.product.id, { productId: l.product.id, unitPrice: (l.product.listPrice as number | undefined) ?? priceOf(l.product) }])).values()].filter((x) => x.unitPrice > 0),
  });

  // M4: khuyến mãi tự động hiện ngay trong giỏ (xem trước ở máy chủ, đơn thật tính lại khi thanh toán). Lỗi/mất mạng → không hiện, không chặn bán.
  const promoKey = JSON.stringify([siOn, lines.map((l) => [l.product.id, l.unit, l.qty, l.discount, l.priceOverride ?? 0]), customer?.id ?? 0, promoPick ?? 0]);
  useEffect(() => {
    if (!lines.length || siOn) { setCartPromo(null); return; } // Đơn sỉ: không áp khuyến mãi quầy
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r: Preview = await post("/promotions/preview", { channel: "pos", lines: payloadBase().lines.map((l: any) => ({ productId: l.productId, unit: l.unit, qty: l.qty })), ...(customer ? { customerId: customer.id } : {}), ...(promoPick ? { promotionId: promoPick } : {}) }, { silent: true });
        if (live) { setCartPromo(r); if (promoPick && r.rejected.some((x) => x.reason === "promotion_not_eligible")) setPromoPick(null); }
      } catch { if (live) setCartPromo(null); }
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [promoKey]); // eslint-disable-line
  const promoRows = (cartPromo?.discounts ?? []).filter((d) => d.voucherId == null);
  const promoSum = promoRows.reduce((s, d) => s + d.amount, 0);
  const shownTotal = Math.max(0, total - promoSum);

  const checkoutProps = {
    total, vat: vat.byRate, charges, payloadBase, customer, onClose: () => setCheckout(false), noteValue: note, onNote: setNote, onPromoInvalid: () => setPromoPick(null),
    onDone: (order: any, change: number) => { setCheckout(false); setReceipt({ order: { ...withShown(order, new Map(lines.map((l) => [l.product.id, l.product]))), change }, names }); finishTab(tab.id); setView("products"); },
    onQueued: () => { setCheckout(false); finishTab(tab.id); setView("products"); toast("Mất mạng — đã lưu đơn, sẽ đồng bộ sau", "info"); },
  };
  // Điện thoại: thanh toán là màn P3 riêng (cùng useCheckout với hộp thoại máy tính); "Giao hàng" đóng màn này rồi mở form giao hàng
  if (mobile && checkout) return <MobileCheckout {...checkoutProps} onDelivery={() => { setCheckout(false); setDelivery(true); }} />;

  const dialogs = (
    <>
      <CashMoveDialog shiftId={shift.id} isOpen={moveOpen} setOpen={setMoveOpen} />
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
          <div className="hint">Cài đặt lưu theo thiết bị này. Không có máy quét thì vẫn gõ tìm hoặc quét bằng camera (F4) như cũ.</div>
        </div>
      </Sheet>
      {mobile && quickKey && (() => {
        const ql = shown.find((x) => x.key === quickKey);
        return ql ? <QuickWeightSheet l={ql} up={unitPrice(ql.product, ql.unit)} onQty={(n) => setLines((ls) => ls.map((x) => (x.key === quickKey ? { ...x, qty: n } : x)))} onRemove={() => { setLines((ls) => ls.filter((x) => x.key !== quickKey)); setQuickKey(null); }} onClose={() => setQuickKey(null)} /> : null;
      })()}
      {asking && <AskQtySheet p={asking.p} unit={asking.unit ?? asking.p.baseUnit} onClose={() => setAsking(null)} onAdd={(n) => { add(asking.p, asking.unit, n); toast(`Đã thêm: ${asking.p.name}`, "ok"); setAsking(null); }} />}
      {checkout && !mobile && pview === "grid" && <CheckoutDialog {...checkoutProps} />}
      {delivery && <PosDeliverySheet lines={lines.map((l) => ({ productId: l.product.id, name: l.product.name, unit: l.unit, qty: l.qty, discount: l.discount }))} customer={customer} orderDiscount={discount} onClose={() => setDelivery(false)} onDone={() => { setDelivery(false); reset(); }} />}
      {chargeSheet && <ChargesSheet charges={charges} onChange={setCharges} onClose={() => setChargeSheet(false)} />}
      <QuickAddDialog isOpen={quickAdd} setOpen={setQuickAdd} seed={q} initialTab="hang" onCustomer={() => {}} onProduct={() => { prods.reload(); setQ(""); }} />
      {debtSheet && <PosDebtSheet onClose={() => setDebtSheet(false)} />}
      {quickReturn && <PosQuickReturnSheet customer={customer ? { id: customer.id, name: customer.name } : null} onClose={() => setQuickReturn(false)} onDone={() => setQuickReturn(false)} />}
      <QuickAddDialog isOpen={quickCust} setOpen={setQuickCust} initialTab="khach" onCustomer={(c) => { setCustomer(c); setQuickCust(false); }} onProduct={() => {}} />
      {pickCustomer && <CustomerSheet onClose={() => setPickCustomer(false)} onPick={(c) => { setCustomer(c); setPickCustomer(false); }} />}
      <Sheet open={!!receipt} onClose={() => setReceipt(null)} title="Hoá đơn" footer={<Button block onClick={() => setReceipt(null)}>Đơn mới</Button>}>
        {receipt && <Receipt order={receipt.order} names={receipt.names} />}
      </Sheet>
    </>
  );

  const isSiTab = (t: Cart) => !!siLocked || siOf(t).on;
  const others = tabs.filter((t) => t.id !== tab.id && isSiTab(t) && cartsToSave(t).length > 0);
  const toSave = [...cartsToSave(tab), ...others.flatMap(cartsToSave)]; // mỗi chi nhánh có hàng (của tab này + các tab sỉ khác) là một đơn
  const siSwitch: SiSwitchApi | undefined = siAvail ? { on: siOn, locked: !!siLocked, lockedWhy: shift.id === 0 && can("pos.sell") ? "Chưa mở ca — chỉ lập được đơn sỉ" : "Tài khoản này chỉ có quyền đơn sỉ", onChange: toggleSi } : undefined;
  const siApi: SiApi | undefined = siOn ? {
    si: siOf(tab), patch: patchSi, order, others, allCount: toSave.length, br,
    tools: <SiTools cart={tab} setCart={patchCart} openCart={openCart} onGrid={() => br.setGrid(true)} />,
    onSave: (draft) => { void order.save({ draft }); }, onSaveAll: () => { void order.saveAll(toSave); },
    setVat: (key, bp) => patchSi({ vat: { ...siOf(tab).vat, [key]: bp } }),
    setVatAll: (bp) => patchSi({ vat: { ...siOf(tab).vat, ...Object.fromEntries(lines.map((l) => [l.key, bp])) } }),
  } : undefined;
  if (!mobile) {
    const sellerList = sellers.data && sellers.data.length ? [...(!sellers.data.some((x) => x.id === auth.user?.id) && auth.user ? [{ id: auth.user.id, name: auth.user.fullName }] : []), ...sellers.data.map((x) => ({ id: x.id, name: x.id === auth.user?.id ? `${x.name} (bạn)` : x.name }))] : null;
    const cartTotal = (t: Cart) => {
      const nets = t.lines.map((l) => Math.round(Math.max(0.001, l.qty - tareOf(l) / 1000) * lineUnitPrice(l)) - l.discount);
      return Math.max(0, nets.reduce((sum, n) => sum + n, 0) - t.discount) + posVat(nets, t.lines.map((l) => (vatMode.data?.byCustomer ? vatBpCache.current.get(t.customer?.id ?? 0)?.bp ?? 500 : l.vatRateBp ?? 0)), t.discount).total + t.charges.reduce((sum, c) => sum + c.amount, 0);
    };
    const api: DeskApi = {
      userName: auth.user?.fullName ?? "", shiftId: shift.id, shiftOpenedAt: shift.openedAt,
      tabs: tabs.map((t) => ({ id: t.id, n: t.lines.length + Object.values(t.si?.byBranch ?? {}).reduce((x, b) => x + b.lines.length, 0), total: t.id === tab.id ? (siOn ? order.totals.total : shownTotal) : (siAvail && (siLocked || siOf(t).on) ? order.totalOf(t.id) : undefined) ?? cartTotal(t) })), tabId: tab.id, maxTabs: MAX_TABS,
      onTab: (id) => setActiveId(id), onAddTab: addTab, onCloseTab: closeTab,
      mode: pview, onMode: chooseView, canSi: siAvail && !siLocked, siSwitch, si: siApi,
      q, setQ, products: prods.data ?? [], productsLoading: prods.loading, onAddProduct: (p) => add(p), onScanCode: (code) => { void hw.current(code); },
      canNewProduct: can("products.write"), onNewProduct: () => setQuickAdd(true), canReturn: can("pos.return"), onQuickReturn: () => setQuickReturn(true), onDebt: () => setDebtSheet(true), onSettings: () => setSettings(true),
      onCashMove: () => setMoveOpen(true), onShiftClose: () => navigate("/shift-close"), onOrders: () => navigate("/orders"), onScan: () => setScan(true),
      queueCount: queue.length, onSync: () => syncQueue(true),
      groups: groups.data ?? [], groupId, setGroupId,
      lines: shown, setLines, unitPrice, factor, priceOf, tare: tare.data ?? null, tareOf,
      price: { canEdit: canEditPrice, hints: priceHints, onSet: setLinePrice },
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
      <MobileBar tabs={tabs.map((t) => ({ id: t.id, n: t.lines.length }))} tabId={tab.id} maxTabs={MAX_TABS}
        onTab={(id) => { setActiveId(id); setView("products"); }} onAddTab={addTab} onCloseTab={closeTab}
        q={q} setQ={setQ} onScan={() => setScan(true)}
        onSearchKey={(e) => { const v = q.trim(); if (e.key === "Enter" && /^2\d{12}$/.test(v)) { e.preventDefault(); setQ(""); void hw.current(v); } }}
        suggest={view === "cart" && dq.trim() && q.trim() ? { loading: prods.loading, items: prods.data ?? [], priceOf, onPick: (p) => { add(p); setQ(""); } } : null} />
      <div className="pos-products stack">
        {!siLocked && <div className="pm-acts" role="group" aria-label="Thao tác quầy">
            {can("products.write") && <Button variant="soft" size="sm" data-testid="pos-quick-product" title="Thêm hàng mới ngay tại quầy" onClick={() => setQuickAdd(true)}>Hàng mới</Button>}
            <Button variant="soft" size="sm" data-testid="pos-debt-btn" title="Thu nợ khách lẻ" onClick={() => setDebtSheet(true)}>Thu nợ</Button>
            {can("pos.return") && <Button variant="soft" size="sm" data-testid="pos-quick-return-btn" title="Khách trả hàng không có hoá đơn" onClick={() => setQuickReturn(true)}>Trả hàng nhanh</Button>}
            <Button variant="soft" size="sm" data-testid="pos-cash-move" onClick={() => setMoveOpen(true)}>Thu/chi két</Button>
            <Button variant="soft" size="sm" onClick={() => navigate("/shift-close")}>Chốt ca</Button>
            <Button variant="ghost" size="sm" aria-label="Cài đặt quầy" title="Cài đặt quầy" data-testid="pos-settings" onClick={() => setSettings(true)}>⚙</Button>
        </div>}
        <div className="pos-filter">
          {!!groups.data?.length && (
            <div className="chips scroll" role="group" aria-label="Nhóm hàng">
              <button className="chip" aria-pressed={groupId === 0} onClick={() => setGroupId(0)}>Tất cả</button>
              {groups.data.map((g) => <button key={g.id} className="chip" aria-pressed={groupId === g.id} onClick={() => setGroupId(g.id)}>{g.name}</button>)}
            </div>
          )}
          <div className="pos-filter-end">
            <label className="row small" style={{ gap: 6, whiteSpace: "nowrap" }}><input type="checkbox" role="switch" checked={multi} onChange={(e) => { setMulti(e.target.checked); setPicked(new Map()); }} data-testid="pos-multi" />Chọn nhiều</label>
            {!siLocked && (
              <SegmentedControl label="Chế độ bán" size="sm" layout="hug" value={pview} onChange={(v) => chooseView(v as PosMode)}>
                <SegmentedControlItem value="list" label="Bán nhanh" />
                <SegmentedControlItem value="grid" label="Bán thường" />
              </SegmentedControl>
            )}
          </div>
        </div>
        {queue.length > 0 && <div className="banner">Có {queue.length} đơn chờ đồng bộ. <Button size="sm" variant="ghost" onClick={() => syncQueue(true)}>Đồng bộ ngay</Button></div>}
        {prods.loading ? <SkeletonTiles count={12} className={"pgrid" + (pview === "grid" ? " photos" : "")} height={pview === "grid" ? 160 : 64} label="Đang tải sản phẩm" /> : !prods.data?.length ? <EmptyState title="Không có sản phẩm" hint="Thử từ khoá khác hoặc quét mã." /> : (
          <>
          <div className={"pgrid" + (pview === "grid" ? " photos" : "")} data-testid={pview === "grid" ? "pos-photo-grid" : undefined}>
            {prods.data.map((p) => (
              <button key={p.id} className={"ptile" + (pview === "grid" ? " photo" : "") + (multi && picked.has(p.id) ? " picked" : "")} aria-pressed={multi ? picked.has(p.id) : undefined}
                onClick={() => (multi ? setPicked((m) => { const n = new Map(m); if (n.has(p.id)) n.delete(p.id); else n.set(p.id, p); return n; }) : add(p))} aria-label={`${multi ? (picked.has(p.id) ? "Bỏ chọn" : "Chọn") : "Thêm"} ${p.name}`}>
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
        {mobile ? (
          <MobileCart vat={{ total: vat.total, label: vatLock ? `Thuế GTGT ${vatRateText(vatLock.bp)}` : "Thuế GTGT" }} lines={shown} activeKey={quickKey ?? focusReq?.key ?? null} priceListName={pls?.current?.name ?? null} unitPrice={(l) => unitPrice(l.product, l.unit)}
            gross={(l) => Math.max(0.001, l.qty - tareOf(l as Line) / 1000) * unitPrice(l.product, l.unit)}
            overStock={(l) => l.product.availableMilli != null && l.qty * factor(l.product, l.unit) > l.product.availableMilli}
            tare={tare.data} customer={customer} onPickCustomer={() => setPickCustomer(true)} onClearCustomer={() => setCustomer(null)}
            sellers={sellers.data && sellers.data.length ? [...(!sellers.data.some((x) => x.id === auth.user?.id) && auth.user ? [{ id: auth.user.id, name: auth.user.fullName }] : []), ...sellers.data.map((x) => ({ id: x.id, name: x.id === auth.user?.id ? `${x.name} (bạn)` : x.name }))] : null}
            sellerValue={String(sellerId ?? auth.user?.id ?? "")} onSeller={(id) => setSellerId(id === auth.user?.id ? null : id)}
            priceLists={pls && pls.items.length > 1 ? { items: pls.items, current: pls.current, value: priceListId } : null} onPriceList={setPriceListId}
            discount={discount} onDiscount={setDiscount} charges={charges} onAddCharge={() => setChargeSheet(true)} onRemoveCharge={(k) => setCharges((cs) => cs.filter((x) => x.key !== k))}
            subtotal={subtotal} promoRows={promoRows} total={shownTotal} promo={{ eligible: cartPromo?.eligible, hints: cartPromo?.hints, pickedId: promoPick, onPick: setPromoPick }}
            price={{ canEdit: canEditPrice, hints: priceHints, onSet: setLinePrice, factor: (l) => factor(l.product, l.unit) }}
            patchLine={(k, x) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...x } : l)))} removeLine={(k) => setLines((ls) => ls.filter((l) => l.key !== k))} onWeigh={setWeighKey}
            branchStrip={siOn && br.show ? <BranchStrip {...br.strip} compact /> : undefined} onBack={() => setView("products")} onClear={reset} si={siSwitch || siApi ? { sw: siSwitch, api: siApi, note, onNote: setNote } : undefined} onPay={() => setCheckout(true)} onDelivery={() => setDelivery(true)} />
        ) : (
        <Card title={`Giỏ hàng${count ? ` (${count})` : ""}`} actions={<div className="row"><Button size="sm" variant="ghost" className="only-mobile" onClick={() => setView("products")}>← Thêm hàng</Button>{count > 0 && canToB2b && <Button size="sm" variant="ghost" data-testid="pos-to-b2b" onClick={toB2b}>Chuyển thành đơn sỉ</Button>}{count > 0 && <Button size="sm" variant="ghost" onClick={reset}>Xoá giỏ</Button>}</div>}>
          {!count ? <EmptyState title="Giỏ hàng trống" hint="Chọn sản phẩm hoặc quét mã để thêm." /> : (
            <>
              <div>
                {shown.map((l) => {
                  const up = unitPrice(l.product, l.unit);
                  const opts = [l.product.baseUnit, ...(l.product.units ?? []).map((u) => u.unit).filter((u) => u !== l.product.baseUnit)];
                  return (
                    <div className="cartline" key={l.key}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{l.product.name}</div>
                        <div className="small muted num">{money(up)}/{unitLabel(l.unit)}{l.product.availableMilli != null && l.qty * factor(l.product, l.unit) > l.product.availableMilli ? " · " : ""}{l.product.availableMilli != null && l.qty * factor(l.product, l.unit) > l.product.availableMilli && <span style={{ color: "var(--warn)" }}>{overStockText(allowNegativeNow())}</span>}</div>
                      </div>
                      <div className="right money" style={{ fontWeight: 700 }}>{money(Math.round(l.qty * up) - l.discount)}</div>
                      <div className="row wrap">
                        <QtyStepper label={`Số lượng ${l.product.name}`} qtyKey={l.key} onEnter={enterXuong} value={l.qty} step={l.product.sellByWeight ? 0.1 : 1} decimal={!!l.product.sellByWeight} onChange={(n) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: n } : x)))} />
                        {opts.length > 1 ? (
                          <select className="input" style={{ width: 90 }} aria-label="Đơn vị" value={l.unit} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, unit: e.target.value } : x)))}>{opts.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}</select>
                        ) : <span className="muted">{unitLabel(l.unit)}</span>}
                      </div>
                      <div className="row cart-ctl">
                        <MoneyRawInput className="input num" style={{ width: 96, minHeight: 36, textAlign: "right" }} aria-label={`Giảm giá dòng ${l.product.name}`} placeholder="Giảm ₫" value={l.discount} onValue={(n) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, discount: n } : x)))} />
                        <Button size="sm" variant="ghost" aria-label={`Giảm % ${l.product.name}`} data-testid="pos-disc-pct" onClick={() => setDiscKey(l.key)}>%</Button>
                        {l.product.sellByWeight && <Button size="sm" variant="ghost" aria-label={`Cân ${l.product.name}`} data-testid="pos-weigh" onClick={() => setWeighKey(l.key)}>Cân</Button>}
                        <Button size="sm" variant="ghost" aria-label={`Xoá ${l.product.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</Button>
                        {tare.data?.enabled && l.product.sellByWeight && (
                          <select className="input" style={{ width: 120 }} aria-label={`Trừ bì ${l.product.name}`} value={l.tareId ?? ""} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, tareId: e.target.value ? Number(e.target.value) : undefined } : x)))}>
                            <option value="">Không trừ bì</option>{tare.data.items.map((t: any) => <option key={t.id} value={t.id}>{t.name} −{t.tareMilli}g</option>)}
                          </select>)}
                        <input className="input" style={{ width: 130, minHeight: 36 }} maxLength={200} aria-label={`Ghi chú dòng ${l.product.name}`} placeholder="Ghi chú (chọn quả to…)" value={l.note ?? ""} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, note: e.target.value } : x)))} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="stack" style={{ marginTop: 12 }}>
                <div className="row between" data-testid="pos-customer">
                  {customer ? <span><b>{customer.name}</b>{customer.phone ? <span className="small muted"> · {customer.phone}</span> : null}</span> : <span className="muted">Khách lẻ</span>}
                  <div className="row"><Button size="sm" variant="soft" onClick={() => setPickCustomer(true)}>{customer ? "Đổi khách" : "Gắn khách"}</Button>{customer && <Button size="sm" variant="ghost" aria-label="Bỏ khách" onClick={() => setCustomer(null)}>✕</Button>}</div>
                </div>
                {pls && pls.items.length > 1 && (
                  <Select label="Bảng giá" data-testid="pos-pricelist" value={String(priceListId ?? "")} onChange={(e) => setPriceListId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">{`Tự động${pls.current ? ` (${pls.current.name})` : ""}`}</option>
                    {pls.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                )}
                {sellers.data && sellers.data.length > 0 && (
                  <Select label="Người bán" data-testid="pos-seller" value={String(sellerId ?? auth.user?.id ?? "")} onChange={(e) => setSellerId(Number(e.target.value) === auth.user?.id ? null : Number(e.target.value))}>
                    {!sellers.data.some((x) => x.id === auth.user?.id) && auth.user && <option value={auth.user.id}>{auth.user.fullName}</option>}
                    {sellers.data.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === auth.user?.id ? " (bạn)" : ""}</option>)}
                  </Select>
                )}
                <MoneyInput label="Giảm giá cả đơn (₫)" value={discount} onChange={setDiscount} />
                <div className="row between" data-testid="pos-charges">
                  <span className="small muted">Thu khác (phí đóng gói…)</span>
                  <Button size="sm" variant="soft" data-testid="pos-add-charge" style={{ whiteSpace: "nowrap" }} onClick={() => setChargeSheet(true)}>+ Thu khác</Button>
                </div>
                <PromoPanel eligible={cartPromo?.eligible} hints={cartPromo?.hints} pickedId={promoPick} onPick={setPromoPick} />
                <div className="totals">
                  <div><span className="muted">Tạm tính</span><span className="money">{money(subtotal)}</span></div>
                  {discount > 0 && <div><span className="muted">Giảm giá</span><span className="money">-{money(discount)}</span></div>}
                  {vat.byRate.map(([bp, v]) => <div key={`vat${bp}`} data-testid="pos-vat-row"><span className="muted">Thuế GTGT {bp / 100}%</span><span className="money">+{money(v)}</span></div>)}
                  {charges.map((ch) => (
                    <div key={ch.key} data-testid="pos-charge-row"><span className="muted">{ch.name} <button className="link-btn" aria-label={`Bỏ ${ch.name}`} onClick={() => setCharges((cs) => cs.filter((x) => x.key !== ch.key))} style={{ background: "none", border: 0, cursor: "pointer", color: "var(--muted)", padding: "0 4px" }}>✕</button></span><span className="money">+{money(ch.amount)}</span></div>
                  ))}
                  {promoRows.map((d, i) => <div key={i} data-testid="pos-cart-promo" style={{ color: "var(--accent)" }}><span>🎁 {d.description}</span><span className="money">-{money(d.amount)}</span></div>)}
                  <div className="grand"><span>Tổng</span><span className="money">{money(shownTotal)}</span></div>
                </div>
                <div className="pos-paybar stack">
                  <Button size="lg" block disabled={total <= 0} onClick={() => setCheckout(true)}>Thanh toán {money(shownTotal)}<span className="kbd-hint"> F9</span></Button>
                  <Button block variant="soft" data-testid="pos-delivery" disabled={count <= 0} onClick={() => setDelivery(true)}>Giao hàng</Button>
                </div>
              </div>
            </>
          )}
        </Card>
        )}
      </div>

      {view === "products" && count > 0 && (
        <div className="floatbar only-mobile"><Button size="lg" block onClick={() => setView("cart")}>Xem giỏ ({count}) · {money(siOn ? order.totals.total : total)}</Button></div>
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
  const editable = !!chosen && manual; // số tiền khác mặc định (kể cả loại mặc định 0) cần quyền pos.other_charge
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

/** Ô ảnh hàng: ảnh đầu tiên; chưa có ảnh (hoặc ảnh lỗi) → chữ cái đầu tên trên nền màu theo mã hàng. */
function ProductThumb({ p }: { p: Product }) {
  const [bad, setBad] = useState(false);
  const hue = (p.id * 47) % 360;
  if (p.imageUrl && !bad) return <img className="pimg" src={p.imageUrl} alt="" loading="lazy" onError={() => setBad(true)} />;
  return <span className="pimg ph" aria-hidden style={{ background: `hsl(${hue} 55% 88%)`, color: `hsl(${hue} 45% 28%)` }}><b>{(p.name.trim()[0] ?? "?").toUpperCase()}</b><i>Ảnh minh hoạ</i></span>;
}

/** Hỏi số lượng sau khi quét (chế độ “Hỏi số lượng”). */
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
        // Chỉ có quyền đơn sỉ (không pos.sell): tra khách bằng danh sách khách hàng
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

