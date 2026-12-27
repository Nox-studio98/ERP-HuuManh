// Màn Bán hàng trên máy tính, bố cục kiểu KiotViet (bản thiết kế đã duyệt): thanh xanh trên (tìm hàng, tab hoá đơn, ca),
// bảng giỏ giữa + panel thanh toán luôn hiện bên phải (Bán nhanh) hoặc giỏ + lưới ô hàng (Bán thường), thanh chế độ dưới.
// Nghiệp vụ (tiền, kho, KM, điểm, ghi nợ, QR, PIN) KHÔNG nằm ở đây: dùng lại useCheckout + dữ liệu của Sell (Pos.tsx).
// Co giãn theo bề rộng khung chứa (container query): sidebar mở/thu → màn tự gọn lại.
import { TAX_TYPE_LABEL, vatRateText, type TaxType } from "../../../worker/lib/customer-vat";
import { foldText } from "../../../worker/lib/fold";
import { highlightRanges, type ExactCodeMatch } from "../../lib/pos-search";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Button as AxButton } from "@astryxdesign/core/Button";
import { TextArea as AxTextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { focusNextField } from "../../components/ui";
import { fmtDateTime, money, parseDec, qtyText, sanitizeDecInput, unitLabel, NUM_LOCALE } from "../../format";
import { Dlg, MoneyField } from "./kit";
import { ROWS, QrLine, BranchPick, useCheckout, type Charge, type CheckoutProps, type Cust } from "./Checkout";
import { PinApprovalPanel } from "./PinApproval";
import { reasonText } from "../d4/voucher-text";
import { PromoPickDialog, hintText, type PromoEligible, type PromoHint } from "./PromoPanel";
import type { Product, Line, Unit } from "../Pos";
import { PriceHintLine, PriceInput, hintItems, type PriceHint } from "./price-edit";
import "../../styles/pos-desk.css";
import { SkeletonTiles } from "../../components/skeleton";
import { allowNegativeNow, overStockText } from "../../store";
import { MoneyRawInput } from "../../components/money-box";
import { VAT_OPTIONS } from "../b2b/OrderLines";
import BranchMatrix from "../donsi/order/BranchMatrix";
import type { Tab as MatrixTab } from "../donsi/order/model";
import type { MatrixRow } from "../donsi/order/templates";
import "../donsi/order/order.css";
import "../donsi/order/mau.css";
import "../../styles/pos-si-branch.css";

type Tab = { id: string; n: number; total: number };
type Seller = { id: number; name: string };
/** Chế độ hiển thị màn Bán hàng: "list" ⚡ Bán nhanh (giỏ + panel thanh toán), "grid" Bán thường (giỏ + lưới ảnh hàng). */
export type PosMode = "list" | "grid";
type PriceLists = { items: { id: number; name: string }[]; current: { id: number; name: string } | null } | null;

/** Thuế GTGT cả đơn theo loại khách (góp ý khách 12/12/2026). */
export type VatLock = { bp: number; taxType: TaxType; hasCustomer: boolean };
const vatLockWhy = (v: VatLock) => (v.hasCustomer ? `Theo loại khách: ${TAX_TYPE_LABEL[v.taxType]}` : "Khách lẻ: tính như Cá nhân");
const vatLockTitle = (v: VatLock) => `${vatLockWhy(v)} — đổi ở hồ sơ khách (Loại khách thuế)`;

export type BatchPayApi = {
  count: number; total: number; pendingPriceCount: number; busy: boolean; error: string;
  paymentMode: "credit" | "transfer" | "cash"; onPaymentMode: (m: "credit" | "transfer" | "cash") => void;
  needReason: boolean; overrideReason: string; onOverrideReason: (v: string) => void;
  onSubmit: () => void; creditEnabled: boolean;
};

export type MatrixApi = {
  tabs: MatrixTab[]; codes: Record<string, string | null | undefined>;
  onQty: (addr: string, row: MatrixRow, qty: number) => void; onOpen: (addr: string) => void;
};

export type DeskApi = {
  // đầu trang
  userName: string; shiftId: number; shiftOpenedAt?: string | null; canOpenShift?: boolean; onOpenShift?: () => void;
  tabs: Tab[]; tabId: string; maxTabs: number; onTab: (id: string) => void; onAddTab: () => void; onCloseTab: (id: string) => void;
  mode: PosMode; onMode: (m: PosMode) => void;
  /** Thanh nhập nhanh (Theo mẫu · Ảnh · Zalo · Excel · Báo giá / đơn cũ) */ tools?: ReactNode;
  /** Dải chi nhánh (hiện khi khách có ≥ 2 chi nhánh) */ branchStrip?: ReactNode;
  /** Lưới hàng × chi nhánh (khi bật "Dạng lưới" trên dải chi nhánh) */ branchMatrix?: MatrixApi | null;
  /** Chốt nhiều chi nhánh trong 1 thao tác (khi ≥ 2 chi nhánh có hàng) */ batch?: BatchPayApi | null;
  q: string; setQ: (v: string) => void; products: Product[]; productsLoading: boolean; onAddProduct: (p: Product, unit?: string, qty?: number) => void; onScanCode: (code: string) => void;
  /** Từ khoá thực tế sau khi tách số lượng gõ nhanh (dùng tô đậm phần khớp) */ searchQuery?: string;
  /** Số lượng gõ nhanh nếu phát hiện (vd "ca chua 5" → 5, "cc 2.5" → 2.5) */ searchQty?: number;
  /** Khớp chính xác O(1) theo mã vạch / SKU từ PosSearchIndex */ searchExact?: ExactCodeMatch<Product> | null;
  canNewProduct: boolean; onNewProduct: () => void; canReturn: boolean; onQuickReturn: () => void; onDebt: () => void; onSettings: () => void; onCashMove: () => void; onShiftClose: () => void; onOrders: () => void; onScan: () => void;
  queueCount: number; onSync: () => void;
  groups: { id: number; name: string }[]; groupId: number; setGroupId: (n: number) => void;
  // giỏ
  lines: Line[]; setLines: (u: Line[] | ((l: Line[]) => Line[])) => void; unitPrice: (p: Product, unit: string) => number; factor: (p: Product, unit: string) => number; priceOf: (p: Product) => number;
  tare: { enabled: boolean; items: { id: number; name: string; tareMilli: number }[] } | null; tareOf: (l: Line) => number;
  /** Sửa giá tay (sales.price_edit) + dòng gợi ý giá; onSet nhận giá theo đơn vị đang chọn của dòng (null = về giá bảng giá). */
  price: { canEdit: boolean; hints: Record<string, PriceHint>; meta?: Record<number, { listLabel?: string; generalPrice?: number }>; onSet: (key: string, perUnit: number | null) => void };
  onEnterWeight: () => void; onDiscountPct: (key: string) => void; onWeigh: (key: string) => void; onClear: () => void;
  note: string; onNote: (v: string) => void;
  // khách, người bán, bảng giá
  customer: Cust | null; onPickCustomer: () => void; onNewCustomer: () => void; onClearCustomer: () => void;
  sellers: Seller[] | null; sellerValue: string; onSeller: (id: number) => void; pls: PriceLists; priceListValue: number | null; onPriceList: (id: number | null) => void;
  // tiền
  subtotal: number; discount: number; onDiscount: (n: number) => void; /** thuế GTGT cộng thêm */ vat: { total: number; byRate: [number, number][] }; /** thuế khoá theo loại khách (12/12/2026) — null = chọn theo dòng */ vatLock: VatLock | null; charges: Charge[]; onOpenCharges: () => void; onRemoveCharge: (key: string) => void;
  promo: { applied: { description: string; amount: number }[]; eligible?: PromoEligible[]; hints?: PromoHint[]; pickedId: number | null; onPick: (id: number | null) => void };
  checkoutProps: CheckoutProps; onPayDialog: () => void; onDelivery: () => void;
};

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const IcSearch = () => <Svg size={16}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
const IcScan = () => <Svg size={20}><path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3M7 8v8M10 8v8M13 8v8M17 8v8" /></Svg>;
const IcTrash = () => <Svg size={16}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></Svg>;
const IcUser = () => <Svg size={16}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></Svg>;
const IcReturn = () => <Svg size={20}><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></Svg>;
const IcPrint = () => <Svg size={20}><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z" /></Svg>;
const IcCoins = () => <Svg size={20}><circle cx="9" cy="9" r="6" /><path d="M15 9.5A6 6 0 1 1 9.5 15" /></Svg>;
const IcGear = () => <Svg size={20}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></Svg>;
const IcGift = () => <Svg size={16}><path d="M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></Svg>;
const IcPencil = () => <Svg size={16}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></Svg>;

/** Bấm ra ngoài thì đóng (menu nhỏ, gợi ý thả xuống). */
function useOutside<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [open]); // eslint-disable-line
  return ref;
}

const nowLabel = () => fmtDateTime(new Date().toISOString());
function useClock() {
  const [t, setT] = useState(nowLabel);
  useEffect(() => { const i = setInterval(() => setT(nowLabel()), 20000); return () => clearInterval(i); }, []);
  return t;
}

const weightOf = (l: Line, f: (p: Product, u: string) => number) => (f(l.product, l.unit) * l.qty) / 1000; // khối lượng quy ra đơn vị chính

function Hl({ text, query }: { text: string; query: string }) {
  const parts = useMemo(() => highlightRanges(text, query), [text, query]);
  return <>{parts.map((p, i) => (p.hit ? <mark key={i} className="pk-hl">{p.text}</mark> : p.text))}</>;
}

/* ============================================================== thanh trên */
function SearchBox({ a }: { a: DeskApi }) {
  const [open, setOpen] = useState(false), [hi, setHi] = useState(0);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const v = a.q.trim();
  const hlQuery = a.searchQuery ?? v;
  const list = useMemo(() => a.products.slice(0, 8), [a.products]);
  useEffect(() => setHi(0), [a.q, list.length]);
  const pick = (p: Product, unit?: string, qty?: number) => { a.onAddProduct(p, unit, qty); a.setQ(""); setOpen(false); };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { setOpen(false); return; }
    // ↓/↑ chọn hàng trong gợi ý (quay vòng); lần ↓ đầu khi gợi ý đang đóng chỉ mở lại danh sách
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) { setOpen(true); return; } if (list.length) setHi((h) => (h + 1) % list.length); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); if (list.length) setHi((h) => (h - 1 + list.length) % list.length); return; }
    if (e.key !== "Enter" || !v) return;
    e.preventDefault();
    if (/^2\d{12}$/.test(v)) { a.setQ(""); a.onScanCode(v); return; } // tem cân EAN-13
    if (a.searchExact) { pick(a.searchExact.product, a.searchExact.unit, a.searchQty); return; }
    // Stale-guard: khi đang tải lần đầu hoặc fallback máy chủ chưa về đúng từ khoá, không chọn nhầm dòng cũ
    if (a.productsLoading && !list.length) {
      if (/^\d{8,14}$/.test(v)) { a.setQ(""); a.onScanCode(v); }
      return;
    }
    const exact = a.products.find((p) => p.sku?.toLowerCase() === v.toLowerCase() || p.barcode === v || p.units?.some((u: Unit) => u.barcode === v));
    // Gõ/quét mã vạch vào ô tìm rồi Enter mà danh sách chưa có hàng khớp đúng mã (mã vạch đơn vị quy đổi, mã lô…):
    // tra mã ở máy chủ như máy quét, không chọn nhầm dòng gợi ý đầu tiên
    if (!exact && /^\d{8,14}$/.test(v)) { a.setQ(""); a.onScanCode(v); return; }
    const p = exact ?? (a.products.length === 1 ? a.products[0] : list[Math.min(hi, list.length - 1)]);
    if (p) pick(p, undefined, a.searchQty);
  };
  return (
    <div className="pk-search" ref={ref}>
      <label className="pk-searchbox"><IcSearch />
        <input data-pos-search aria-label="Tìm sản phẩm" autoComplete="off" placeholder="Tìm hàng (F3) – tên, viết tắt, mã · “tên 5” nhập SL" value={a.q}
          onChange={(e) => { a.setQ(e.target.value); setOpen(true); }} onFocus={() => v && setOpen(true)} onKeyDown={onKey} />
      </label>
      {open && v && (
        <div className="pk-suggest" aria-label="Gợi ý hàng hoá" onMouseDown={(e) => e.preventDefault()}>
          {a.productsLoading && !list.length ? <div className="pk-suggest-empty">Đang tìm…</div> : null}
          {!a.productsLoading && !list.length ? <div className="pk-suggest-empty">Không thấy hàng “{v}”.</div> : null}
          {a.searchQty != null && list.length > 0 && (
            <div className="pk-sug-tip" data-testid="pos-quick-qty-hint">
              <span>Nhập nhanh: <b>Enter</b> thêm <b>× {a.searchQty.toLocaleString(NUM_LOCALE)}</b></span>
              <span>Giữ con trỏ ô tìm</span>
            </div>
          )}
          {list.map((p, i) => {
            const dupSku = !p.sku || foldText(p.sku) === foldText(p.name);
            return (
              <button key={p.id} type="button" aria-current={i === hi} className={"pk-sug" + (i === hi ? " on" : "") + (dupSku ? " no-sku" : "")} aria-label={`Thêm ${p.name}`} onMouseEnter={() => setHi(i)} onClick={() => pick(p, undefined, a.searchQty)}>
                {!dupSku && <span className="pk-sug-sku"><Hl text={p.sku} query={hlQuery} /></span>}
                <span className="pk-sug-name">
                  <Hl text={p.name} query={hlQuery} />
                  {a.searchQty != null ? <span className="pk-sug-qty">× {a.searchQty.toLocaleString(NUM_LOCALE)} {unitLabel(p.baseUnit)}</span> : null}
                </span>
                <StockMeta p={p} className="pk-sug-meta" />
                <b className="pk-sug-price">{a.priceOf(p) ? `${money(a.priceOf(p))}/${unitLabel(p.baseUnit)}` : "Chưa có giá"}</b>
              </button>
            );
          })}
          {a.canNewProduct && (
            <button type="button" className="pk-sug add" data-testid="pos-quick-product" onClick={() => { setOpen(false); a.onNewProduct(); }}>+ Thêm mới hàng hoá{hlQuery ? ` “${hlQuery}”` : ""}</button>
          )}
        </div>
      )}
    </div>
  );
}

function ShiftChip({ a }: { a: DeskApi }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  if (a.shiftId <= 0) {
    return (
      <button type="button" className="pk-chip pk-chip-idle" data-testid="pos-shift-chip" disabled={!a.canOpenShift}
        title={a.canOpenShift ? "Chưa mở ca — bấm để mở ca khi cần thu tiền mặt" : "Chưa mở ca (không có quyền mở ca)"} onClick={a.onOpenShift}>
        Chưa mở ca{a.canOpenShift ? " · Mở ca ▾" : ""}
      </button>
    );
  }
  const t = a.shiftOpenedAt ? new Date(a.shiftOpenedAt).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <div className="pk-menu-wrap" ref={ref}>
      <button type="button" className="pk-chip" aria-haspopup="menu" aria-expanded={open} data-testid="pos-shift-chip" onClick={() => setOpen((o) => !o)}>Ca #{a.shiftId}{t ? <span className="pk-chip-t"> · mở {t}</span> : null} ▾</button>
      {open && (
        <div className="pk-menu" role="menu">
          <button role="menuitem" type="button" data-testid="pos-cash-move" onClick={() => { setOpen(false); a.onCashMove(); }}>Thu/chi két</button>
          <button role="menuitem" type="button" onClick={() => { setOpen(false); a.onShiftClose(); }}>Chốt ca</button>
        </div>
      )}
    </div>
  );
}

function TopBar({ a }: { a: DeskApi }) {
  return (
    <header className="pk-top">
      <SearchBox a={a} />
      <button type="button" className="pk-ibtn lite pk-scanbtn" aria-label="Quét mã" title="Quét mã bằng camera (F7)" onClick={a.onScan}><IcScan /></button>
      <div className="pk-tabs" role="tablist" aria-label="Hoá đơn đang lập" data-testid="pos-tabs">
        {a.tabs.map((t, i) => {
          const on = t.id === a.tabId;
          return (
            <div key={t.id} className={"pk-tab" + (on ? " on" : "")}>
              <button role="tab" type="button" aria-selected={on} className="pk-tab-main" data-testid={`pos-tab-${i + 1}`} title={`Ctrl+${i + 1}`} onClick={() => a.onTab(t.id)}>
                <span className="pk-tab-name"><span className="long">Hoá đơn {i + 1}</span><span className="short">HĐ {i + 1}</span></span>
                {t.n > 0 && <span className="pos-tab-n pk-tab-n">{t.n}</span>}
                {t.total > 0 && <span className="pk-tab-total">{money(t.total).replace(/\s?₫$/, "")}</span>}
              </button>
              {(a.tabs.length > 1 || t.n > 0) && <button type="button" className="pk-tab-x" aria-label={`Đóng hoá đơn ${i + 1}`} onClick={() => a.onCloseTab(t.id)}>×</button>}
            </div>
          );
        })}
        <button type="button" className="pk-tab-add" aria-label="Thêm hoá đơn" title="Thêm hoá đơn (F1)" disabled={a.tabs.length >= a.maxTabs} data-testid="pos-tab-add" onClick={a.onAddTab}>+</button>
      </div>
      <span className="pk-grow" />
      <div className="pk-top-end">
        {a.canReturn && <button type="button" className="pk-ibtn lite" aria-label="Trả hàng nhanh" title="Trả hàng nhanh (khách trả hàng không có hoá đơn)" data-testid="pos-quick-return-btn" onClick={a.onQuickReturn}><IcReturn /></button>}
        <button type="button" className="pk-ibtn lite" aria-label="Xem hoá đơn, in lại" title="Xem hoá đơn / in lại" onClick={a.onOrders}><IcPrint /></button>
        <button type="button" className="pk-ibtn lite" aria-label="Thu nợ khách lẻ" title="Thu nợ khách" data-testid="pos-debt-btn" onClick={a.onDebt}><IcCoins /></button>
        <button type="button" className="pk-ibtn lite" aria-label="Cài đặt quầy" title="Cài đặt quầy" data-testid="pos-settings" onClick={a.onSettings}><IcGear /></button>
        <ShiftChip a={a} />
        <span className="pk-user" title="Thu ngân">{a.userName}</span>
      </div>
    </header>
  );
}

/* ============================================================== bảng giỏ */
/** Ô số lượng: gõ số (cân: thập phân), ↑/↓ chỉnh theo bước, Enter xuống ô số lượng dòng dưới (dòng cuối: quay về ô tìm). */
function QtyCell({ l, label, step, decimal, onChange, onEnter }: { l: Line; label: string; step: number; decimal: boolean; onChange: (n: number) => void; onEnter?: () => void }) {
  const [txt, setTxt] = useState(String(l.qty));
  useEffect(() => { if (parseDec(txt) !== l.qty) setTxt(String(l.qty)); }, [l.qty]); // eslint-disable-line
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return (
    <input className="pk-qty" aria-label={label} data-qty-key={l.key} inputMode={decimal ? "decimal" : "numeric"} value={txt}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); focusNextField(e.currentTarget, [...document.querySelectorAll<HTMLInputElement>(".pk-rows input[data-qty-key]")], onEnter); }
        else if (e.key === "ArrowUp") { e.preventDefault(); onChange(round(l.qty + step)); }
        else if (e.key === "ArrowDown") { e.preventDefault(); onChange(Math.max(0, round(l.qty - step))); }
      }}
      onChange={(e) => { const clean = sanitizeDecInput(e.target.value, decimal); setTxt(clean); const v = parseDec(clean); onChange(decimal ? Math.max(0, v) : Math.max(0, Math.floor(v))); }} />
  );
}

const isDecimalLine = (l: Line) => !!l.product.sellByWeight || ["kg", "g", "l", "ml"].includes(l.unit) || ["kg", "g", "l", "ml"].includes(l.product.baseUnit);

function LineMenu({ a, l }: { a: DeskApi; l: Line }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const w = isDecimalLine(l);
  const patch = (x: Partial<Line>) => a.setLines((ls) => ls.map((y) => (y.key === l.key ? { ...y, ...x } : y)));
  return (
    <div className="pk-menu-wrap" ref={ref}>
      <button type="button" className="pk-icon" aria-label={`Tuỳ chọn ${l.product.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>⋮</button>
      {open && (
        <div className="pk-menu right" role="menu">
          <button role="menuitem" type="button" data-testid="pos-disc-pct" onClick={() => { setOpen(false); a.onDiscountPct(l.key); }}>Giảm giá theo % + lý do</button>
          {w && <button role="menuitem" type="button" data-testid="pos-weigh" onClick={() => { setOpen(false); a.onWeigh(l.key); }}>Cân (nhập khối lượng)</button>}
          {w && a.tare?.enabled && (
            <label className="pk-menu-field">Trừ bì
              <select aria-label={`Trừ bì ${l.product.name}`} value={l.tareId ?? ""} onChange={(e) => patch({ tareId: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">Không trừ bì</option>{a.tare.items.map((t) => <option key={t.id} value={t.id}>{t.name} −{t.tareMilli}g</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** Tồn ở gợi ý / ô hàng. Hết tồn (≤ 0) mà Cài đặt cho bán âm → ghi rõ "vẫn bán được" (góp ý khách: xuất âm), tắt thì "hết hàng". */
function StockMeta({ p, className }: { p: Product; className: string }) {
  if (p.kind === "service") return <span className={className}>dịch vụ</span>;
  if (p.availableMilli == null) return <span className={className}>{p.sellByWeight && className === "pk-tile-meta" ? "bán theo cân" : ""}</span>;
  const out = p.availableMilli <= 0;
  const neg = allowNegativeNow();
  return (
    <span className={className + (out ? " pk-out" : "")} title={out ? (neg ? "Hết tồn nhưng vẫn bán được: phần thiếu ghi tồn âm, tự bù khi nhập hàng" : "Hết tồn — Cài đặt đang chặn bán âm") : undefined}>
      tồn {qtyText(p.availableMilli, p.baseUnit)}{out ? (neg ? " · bán âm được" : " · hết hàng") : ""}
    </span>
  );
}

/** Đầu cột Thuế GTGT: chọn một mức để áp cho TẤT CẢ dòng trong giỏ (góp ý khách: nhiều mặt hàng bấm từng dòng mất thời gian). */
function VatAll({ a }: { a: DeskApi }) {
  if (a.vatLock) return <span className="pk-vatlock-h" data-testid="pos-vat-all-locked" title={vatLockTitle(a.vatLock)}>Thuế {vatRateText(a.vatLock.bp)}</span>;
  const apply = (bp: number) => {
    a.setLines((ls) => ls.map((l) => { const { vatRateBp: _old, ...rest } = l; return bp === 0 ? rest : { ...rest, vatRateBp: bp }; }));
  };
  return (
    <select className="pk-vatall" data-testid="pos-vat-all" aria-label="Áp thuế GTGT cho tất cả dòng" title="Áp một mức thuế cho tất cả hàng trong giỏ"
      value="" disabled={!a.lines.length} onChange={(e) => { if (e.target.value !== "") apply(Number(e.target.value)); }}>
      <option value="" hidden>Thuế GTGT</option>
      <optgroup label="Áp cho tất cả dòng">
        {VAT_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </optgroup>
    </select>
  );
}

function CartTable({ a, children }: { a: DeskApi; children?: ReactNode }) {
  const count = a.lines.length;
  const kg = a.lines.reduce((s, l) => (l.product.sellByWeight ? s + weightOf(l, a.factor) : s), 0);
  return (
    <section className="pk-cartbox" aria-label="Giỏ hàng">
      <div className="pk-thead" role="row">
        <span>#</span><span /><span className="c-sku">Mã hàng</span><span>Tên hàng</span><span className="c-qty">Số lượng</span><span className="r">Đơn giá</span><span className="r c-vat"><VatAll a={a} /></span><span className="r c-disc">Giảm giá</span><span className="r">Thành tiền</span><span />
      </div>
      <div className="pk-rows">
        {!count && <div className="pk-empty"><b>Giỏ hàng trống</b><span>Gõ tên hoặc mã vào ô tìm (F3), hoặc quét mã vạch để thêm hàng.</span></div>}
        {a.lines.map((l, i) => {
          const up = l.pricePerUnitOverride && l.pricePerUnitOverride.unit === l.unit ? l.pricePerUnitOverride.price : a.unitPrice(l.product, l.unit);
          const net = Math.round(Math.max(0.001, l.qty - a.tareOf(l) / 1000) * up);
          const opts = [l.product.baseUnit, ...(l.product.units ?? []).map((u: Unit) => u.unit).filter((u: string) => u !== l.product.baseUnit)];
          const over = l.product.availableMilli != null && l.qty * a.factor(l.product, l.unit) > l.product.availableMilli;
          const w = isDecimalLine(l);
          const patch = (x: Partial<Line>) => a.setLines((ls) => ls.map((y) => (y.key === l.key ? { ...y, ...x } : y)));
          const edited = l.priceOverride != null;
          const meta = a.price.meta?.[l.product.id];
          const hints = hintItems((l.product.listPrice as number | undefined) ?? a.priceOf(l.product), a.price.hints[String(l.product.id)], a.factor(l.product, l.unit), meta?.listLabel, meta?.generalPrice);
          return (
            <div className="pk-row" key={l.key}>
              <span className="pk-no">{i + 1}</span>
              <button type="button" className="pk-icon danger" aria-label={`Xoá ${l.product.name}`} onClick={() => a.setLines((ls) => ls.filter((x) => x.key !== l.key))}><IcTrash /></button>
              <span className="pk-sku c-sku">{l.product.sku}</span>
              <div className="pk-name">
                <b>{l.product.name}</b>
                <span className="pk-sub">
                  <span className="c-sku-in">{l.product.sku}</span>
                  <span className="pk-subprice">{money(up).replace(/\s?₫$/, "")}/{unitLabel(l.unit)}</span>
                  {over && <span className="pk-warn">{overStockText(allowNegativeNow())}</span>}
                  {w && a.tareOf(l) > 0 && <span className="pk-warn soft">trừ bì {a.tareOf(l)}g</span>}
                  <input className="pk-note" maxLength={200} aria-label={`Ghi chú dòng ${l.product.name}`} placeholder="+ ghi chú" value={l.note ?? ""} onChange={(e) => patch({ note: e.target.value })} />
                </span>
              </div>
              <div className="pk-qtycell c-qty">
                <QtyCell l={l} label={`Số lượng ${l.product.name}`} step={w ? 0.1 : 1} decimal={w} onEnter={a.onEnterWeight} onChange={(n) => patch({ qty: n })} />
                {opts.length > 1
                  ? <select className="pk-unit" aria-label="Đơn vị" value={l.unit} onChange={(e) => patch({ unit: e.target.value })}>{opts.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}</select>
                  : <span className="pk-unit-t">{unitLabel(l.unit)}</span>}
              </div>
              <span className="pk-price num">
                {a.price.canEdit
                  ? <PriceInput value={up} edited={edited} label={`Đơn giá ${l.product.name}`} onCommit={(n) => a.price.onSet(l.key, n)} />
                  : money(up).replace(/\s?₫$/, "")}
                {up === 0 ? <small className="pk-zero" data-testid="pos-zero-price">chờ giá 0đ</small> : edited ? <small className="pk-edited">sửa tay</small> : null}
              </span>
              {a.vatLock ? (
                // thuế khoá theo loại khách: không đổi trên đơn, muốn khác thì sửa "Loại khách (thuế)" trong hồ sơ khách
                <span className="pk-vat c-vat pk-vatlock" data-testid="pos-vat-locked" title={vatLockTitle(a.vatLock)}>{vatRateText(a.vatLock.bp)}</span>
              ) : (
                // mặc định 0%; chọn thuế thì tiền thuế CỘNG THÊM vào tổng (dòng "Thuế GTGT" ở panel phải)
                <select className="pk-vat c-vat" aria-label={`Thuế GTGT ${l.product.name}`} data-testid="pos-vat-select" title="Thuế cộng thêm vào tổng tiền"
                  value={l.vatRateBp ?? 0} onChange={(e) => { const v = Number(e.target.value); patch({ vatRateBp: v === 0 ? undefined : v }); }}>
                  {VAT_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                </select>
              )}
              <span className="pk-disc c-disc">
                <MoneyRawInput className={"pk-discin" + (l.discount ? " has" : "")} aria-label={`Giảm giá dòng ${l.product.name}`} placeholder="—" title={l.discountReason ? `Lý do: ${l.discountReason}` : "Giảm giá dòng (₫)"}
                  value={l.discount} onValue={(n) => patch({ discount: n })} />
                <button type="button" className="pk-pct" aria-label={`Giảm % ${l.product.name}`} title="Giảm theo % + lý do" onClick={() => a.onDiscountPct(l.key)}>%</button>
              </span>
              <b className="pk-total money">{money(net - l.discount).replace(/\s?₫$/, "")}</b>
              <LineMenu a={a} l={l} />
              {/* dòng gợi ý giá: hàng riêng dưới dòng, từ cột tên hàng tới cột thành tiền */}
              {edited || hints.length > 1 || (hints.length === 1 && a.price.canEdit && hints[0].price !== up)
                ? <PriceHintLine items={hints} current={up} canEdit={a.price.canEdit} onUse={(n) => a.price.onSet(l.key, n)} testId="pos-price-hint" />
                : null}
            </div>
          );
        })}
        {children}
      </div>
      <div className="pk-cartfoot">
        <label className="pk-notebox"><IcPencil />
          <input aria-label="Ghi chú đơn hàng" placeholder="Ghi chú đơn hàng" maxLength={300} value={a.note} onChange={(e) => a.onNote(e.target.value)} />
        </label>
        <span className="pk-count">{count} dòng{kg > 0 ? ` · ${kg.toLocaleString(NUM_LOCALE, { maximumFractionDigits: 3 })} kg` : ""}</span>
        {count > 0 && <button type="button" className="pk-link" onClick={a.onClear}>Xoá giỏ</button>}
      </div>
    </section>
  );
}

/** Dải khuyến mãi hoá đơn + gợi ý "mua thêm…" (số liệu từ xem trước ở máy chủ). */
function PromoStrip({ a }: { a: DeskApi }) {
  const [pick, setPick] = useState(false);
  const { applied, eligible, hints, pickedId, onPick } = a.promo;
  const hs = (hints ?? []).slice(0, 2);
  const canPick = (eligible?.length ?? 0) > 1 || pickedId != null;
  if (!applied.length && !hs.length && !canPick) return null;
  return (
    <div className="pk-promo" data-testid="pos-promo-panel">
      {applied.map((d, i) => <div key={i} className="pk-promo-row" data-testid="pos-cart-promo"><IcGift /><span>Khuyến mãi hoá đơn: <b>{d.description}</b> (−{money(d.amount)})</span></div>)}
      {hs.map((h) => <div key={h.promotionId} className="pk-promo-row hint" data-testid="pos-promo-hint"><IcGift /><span>{hintText(h)}</span></div>)}
      {canPick && (
        <div className="pk-promo-row"><span>{pickedId != null ? "Đang chọn khuyến mãi tay" : `${eligible!.length} khuyến mãi đủ điều kiện`}</span>
          <button type="button" className="pk-link" data-testid="pos-promo-pick" onClick={() => setPick(true)}>{pickedId != null ? "Đổi" : "Chọn khuyến mãi"}</button></div>
      )}
      {pick && <PromoPickDialog eligible={eligible ?? []} pickedId={pickedId} onPick={onPick} onClose={() => setPick(false)} />}
    </div>
  );
}

/* ============================================================== panel phải */
const METHOD_OPTS = [
  { k: "cash", label: "Tiền mặt" }, { k: "qr", label: "Chuyển khoản / QR" }, { k: "card", label: "Thẻ" }, { k: "ewallet", label: "Ví" }, { k: "credit", label: "Ghi nợ" },
] as const;
type MethodKey = (typeof METHOD_OPTS)[number]["k"];

export function PosPanel({ a }: { a: DeskApi }) {
  const c = useCheckout(a.checkoutProps);
  const { busy, approval, setApproval, stockErr, needReason, overrideReason, setOverrideReason, promoErr, voucherIn, setVoucherIn, voucher, setVoucher, redeem, setRedeem, prev, loy, voucherDiscount, voucherApplied, voucherRejected, promoOnly, total, chargesTotal, debts, creditCard, credit, setCredit, branches, addressId, setAddressPick, sepayPos, amt, setAmt, setTouched, qr, setQr, creditAmt, set, paid, cash, need, over, remaining, qrAmt, qrPending, creditOk, hasLines, cashNeedsShift, valid, quick, pointVal, maxByBalance, submit, localTotal } = c;
  const clock = useClock();
  const [method, setMethod] = useState<MethodKey>(() => (a.shiftId === 0 ? "qr" : "cash"));
  const [split, setSplit] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const { customer } = a;
  const rowOf = (m: MethodKey) => (m === "qr" ? (sepayPos ? "qr" : "transfer") : m === "credit" ? "cash" : m);
  const mainRow = rowOf(method);
  const mainLabel = ROWS.find((r) => r.m === mainRow)?.label ?? "Tiền mặt";
  // Ghi nợ không còn khả dụng (đổi khách, tắt cài đặt) → về phương thức mặc định theo ca
  useEffect(() => { if (method === "credit" && !creditCard) pickMethod(a.shiftId === 0 ? "qr" : "cash"); }, [creditCard]); // eslint-disable-line
  // Tổng đổi (thêm hàng, giảm giá…) khi đang chọn phương thức không phải tiền mặt: số tiền theo kịp
  useEffect(() => { if (!split && (method === "qr" || method === "card" || method === "ewallet")) setAmt({ [mainRow]: Math.max(0, need) }); }, [need, method, split, mainRow]); // eslint-disable-line
  function pickMethod(m: MethodKey) {
    setMethod(m); setQr(undefined);
    if (m === "cash") { setCredit(0); setTouched(true); setAmt({ cash: Math.max(0, total) }); return; }
    if (m === "credit") { setTouched(true); setAmt({}); setCredit(total); return; }
    setCredit(0); setTouched(true); setAmt({ [rowOf(m)]: Math.max(0, total) });
  }
  const resetTo = (m: MethodKey) => { setSplit(false); pickMethod(m); };
  const payBlocked = !(valid || (qrPending && paid >= need && (over === 0 || cash >= over) && creditOk && !cashNeedsShift)) || !hasLines || busy;
  const payLabel = total === 0 && hasLines ? "Hoàn tất (0₫)" : creditAmt > 0 ? "Ghi nợ" : "Thanh toán";
  const pay = () => { if (qrPending) setQrOpen(true); else void submit(); };
  const redeemOn = redeem > 0;
  const maxRedeem = Math.min(maxByBalance, Math.floor((Math.max(0, localTotal - chargesTotal - (promoOnly.reduce((s, d) => s + d.amount, 0) + (voucherDiscount?.amount ?? 0))) * 0.5) / (pointVal || 1)));
  const vnd = (n: number) => money(n).replace(/\s?₫$/, "");
  const cust = customer;
  const batch = a.batch && a.batch.count >= 2 ? a.batch : null;
  const batchCashNoShift = !!batch && batch.paymentMode === "cash" && a.shiftId === 0;
  const batchBlocked = !batch || batch.busy || batchCashNoShift || (batch.needReason && batch.overrideReason.trim().length < 3);
  return (
    <aside className="pk-panel" data-testid="pos-panel" aria-label="Thanh toán">
      <div className="pk-who">
        {a.sellers && a.sellers.length > 0 ? (
          <label>Người bán: <select data-testid="pos-seller" aria-label="Người bán" value={a.sellerValue} onChange={(e) => a.onSeller(Number(e.target.value))}>
            {a.sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        ) : <span>Người bán: <b>{a.userName}</b></span>}
        {a.pls && a.pls.items.length > 1 ? (
          <label>Bảng giá: <select data-testid="pos-pricelist" aria-label="Bảng giá" value={String(a.priceListValue ?? "")} onChange={(e) => a.onPriceList(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{`Tự động${a.pls.current ? ` (${a.pls.current.name})` : ""}`}</option>
            {a.pls.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        ) : a.pls?.current ? <span>Bảng giá: <b>{a.pls.current.name}</b></span> : null}
        <span className="pk-clock">{clock}</span>
      </div>

      <div className="pk-cust" data-testid="pos-customer">
        <button type="button" className={"pk-custbtn" + (cust ? " has" : "")} aria-label={cust ? "Đổi khách" : "Gắn khách hàng"} onClick={a.onPickCustomer}>
          <IcUser />{cust ? <><b>{cust.name}</b>{cust.phone ? <span className="pk-cust-ph">{cust.phone}</span> : null}</> : <span className="ph">Tìm khách hàng (F4)</span>}
        </button>
        {cust && <button type="button" className="pk-ibtn dark" aria-label="Bỏ khách" onClick={a.onClearCustomer}>×</button>}
        <button type="button" className="pk-ibtn box" aria-label="Thêm khách mới" title="Thêm khách mới" onClick={a.onNewCustomer}>+</button>
      </div>
      {cust && (
        <div className="pk-chips">
          {cust.code ? <span className="pk-pill ok">{cust.code}{cust.groupName ? ` · ${cust.groupName}` : ""}</span> : cust.groupName ? <span className="pk-pill ok">{cust.groupName}</span> : null}
          {loy.data?.enabled && <span className="pk-pill warn" data-testid="pos-points-chip">{(loy.data.points ?? 0).toLocaleString(NUM_LOCALE)} điểm</span>}
          {debts.data && <span className="pk-pill">Nợ {money(debts.data.outstanding ?? 0)}</span>}
        </div>
      )}

      {promoErr ? <Banner status="error" title={promoErr} /> : null}
      {stockErr ? <Banner status="error" title={`${stockErr}. Hãy giảm số lượng hoặc bỏ mặt hàng.`} /> : null}
      {needReason ? (
        <VStack gap={2}>
          <Banner status="warning" title="Đơn bán dưới giá vốn hoặc giảm giá vượt ngưỡng" description="Bạn có quyền tự duyệt nhưng phải ghi lý do (lưu vào nhật ký)." />
          <AxTextArea label="Lý do (bắt buộc)" value={overrideReason} onChange={setOverrideReason} rows={2} />
        </VStack>
      ) : null}

      <div className="pk-sums">
        <div className="pk-line"><span>Tổng tiền hàng <span className="pk-dim">({a.lines.length})</span></span><b className="num" data-testid="pos-subtotal">{vnd(a.subtotal)}</b></div>
        <div className="pk-line"><label htmlFor="pk-disc">Giảm giá (F8)</label>
          <MoneyRawInput id="pk-disc" data-pos-discount className="pk-uline" aria-label="Giảm giá cả đơn (₫)" placeholder="0" value={a.discount} onValue={a.onDiscount} /></div>
        {promoOnly.map((d, i) => <div key={i} className="pk-line sub" data-testid="pos-discount"><span><span className="pk-km">KM</span> {d.description}</span><span className="num acc">−{vnd(d.amount)}</span></div>)}
        {voucherDiscount && <div className="pk-line sub" data-testid="pos-discount"><span>{voucherDiscount.description || `Voucher ${voucher}`}</span><span className="num acc">−{vnd(voucherDiscount.amount)}</span></div>}
        {(prev?.pointsAmount ?? 0) > 0 && <div className="pk-line sub" data-testid="pos-discount"><span>Đổi {prev!.pointsRedeemed} điểm</span><span className="num acc">−{vnd(prev!.pointsAmount)}</span></div>}
        <div className="pk-line" data-testid="pos-vat"><span>Thuế GTGT{a.vatLock ? ` ${vatRateText(a.vatLock.bp)}` : ""}</span><b className="num">{a.vat.total ? vnd(a.vat.total) : "0"}</b></div>
        {a.vatLock ? <div className="pk-line sub" data-testid="pos-vat-why"><span className="pk-dim">{vatLockWhy(a.vatLock)}</span></div> : null}
        {a.vat.byRate.length > 1 && a.vat.byRate.map(([bp, v]) => <div key={bp} className="pk-line sub" data-testid="pos-vat-row"><span>Thuế {bp / 100}%</span><span className="num">+{vnd(v)}</span></div>)}
        <div className="pk-line" data-testid="pos-charges"><span>Thu khác</span>
          <button type="button" className="pk-uline btn" data-testid="pos-add-charge" onClick={a.onOpenCharges}>{chargesTotal ? vnd(chargesTotal) : "0"}</button></div>
        {a.charges.map((ch) => <div key={ch.key} className="pk-line sub" data-testid="pos-charge-row"><span>{ch.name} <button type="button" className="pk-x" aria-label={`Bỏ ${ch.name}`} onClick={() => a.onRemoveCharge(ch.key)}>×</button></span><span className="num">+{vnd(ch.amount)}</span></div>)}
        <div className="pk-line"><label htmlFor="pk-voucher">Mã voucher</label>
          <span className="pk-voucher">
            <input id="pk-voucher" className="pk-uline" aria-label="Mã voucher" autoCapitalize="characters" placeholder="Nhập mã" value={voucherIn} onChange={(e) => setVoucherIn(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === "Enter" && voucherIn.trim()) setVoucher(voucherIn.trim()); }} />
            {voucher ? <button type="button" className="pk-link" onClick={() => { setVoucher(""); setVoucherIn(""); }}>Bỏ</button> : voucherIn.trim() ? <button type="button" className="pk-link" onClick={() => setVoucher(voucherIn.trim())}>Áp mã</button> : null}
          </span></div>
        {voucherApplied && <div className="pk-hint acc">Đã áp dụng voucher {voucher}.</div>}
        {voucherRejected && <div className="pk-hint err">{`Voucher ${voucher} không áp dụng: ${reasonText(voucherRejected.reason)}.`}</div>}
        <div className="pk-line big"><b>Khách cần trả</b><b className="grand num" data-testid="pos-total">{vnd(total)}</b></div>
        {cust && loy.data?.enabled && maxRedeem > 0 && (
          <div className="pk-line" data-testid="pos-points"><span>Điểm <span className="acc">({maxRedeem.toLocaleString(NUM_LOCALE)} = {vnd(maxRedeem * pointVal)} ₫)</span></span>
            <Switch label="Dùng điểm" isLabelHidden size="sm" value={redeemOn} onChange={(on) => setRedeem(on ? maxRedeem : 0)} /></div>
        )}
        {cust && loy.data && !loy.data.enabled && <div className="pk-hint">Chương trình tích điểm đang tắt.</div>}
      </div>

      {batch ? (
        <div className="pk-batch" data-testid="pos-batch-box">
          <div className="pk-line">
            <b>Chốt {batch.count} chi nhánh cùng lúc</b>
            <b className="grand num" data-testid="pos-batch-total">{vnd(batch.total)}</b>
          </div>
          {batch.pendingPriceCount > 0 && <div className="pk-hint">Có {batch.pendingPriceCount} dòng chờ giá (0₫) — điền giá sau ở màn Hoá đơn.</div>}
          <div className="pk-methods" role="radiogroup" aria-label="Thanh toán cho tất cả chi nhánh">
            {([["credit", "Ghi nợ"], ["transfer", "Chuyển khoản"], ["cash", "Tiền mặt"]] as const)
              .filter(([k]) => k !== "credit" || batch.creditEnabled)
              .map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={batch.paymentMode === k} className={"pk-radio" + (batch.paymentMode === k ? " on" : "")} data-testid={`pos-batch-mode-${k}`} onClick={() => batch.onPaymentMode(k)}><i />{label}</button>
              ))}
          </div>
          {batchCashNoShift && (
            <div className="pk-shift-warn" data-testid="pos-shift-warn">
              <span>Chưa mở ca — mở ca trước khi thu tiền mặt, hoặc chọn Ghi nợ / Chuyển khoản.</span>
              {a.canOpenShift && a.onOpenShift && <button type="button" className="pk-mini" onClick={a.onOpenShift}>Mở ca</button>}
            </div>
          )}
          {batch.error ? <Banner status="error" title={batch.error} /> : null}
          {batch.needReason ? (
            <VStack gap={2}>
              <Banner status="warning" title="Có đơn giảm giá vượt ngưỡng hoặc dưới giá vốn" description="Nhập lý do để tự duyệt lô đơn này." />
              <AxTextArea label="Lý do (bắt buộc)" value={batch.overrideReason} onChange={batch.onOverrideReason} rows={2} />
            </VStack>
          ) : null}
        </div>
      ) : (
      <div className="pk-pay-box">
        <div className="pk-line"><b>Khách thanh toán</b>
          <MoneyField label={`Số tiền (${mainLabel})`} isLabelHidden value={amt[mainRow] ?? 0} onChange={(n) => { set(mainRow, n); if (method === "credit") setCredit(Math.max(0, total - (paid - (amt[mainRow] ?? 0) + n))); }} width={148} onEnter={() => { if (!payBlocked) pay(); }} /></div>
        <div className="pk-methods" role="radiogroup" aria-label="Phương thức thanh toán">
          {METHOD_OPTS.filter((m) => m.k !== "credit" || creditCard).map((m) => (
            <button key={m.k} type="button" role="radio" aria-checked={method === m.k && !split} className={"pk-radio" + (method === m.k ? " on" : "")} data-testid={`pos-method-${m.k}`} onClick={() => resetTo(m.k)}><i />{m.label}</button>
          ))}
        </div>
        {cashNeedsShift && (
          <div className="pk-shift-warn" data-testid="pos-shift-warn">
            <span>Chưa mở ca — mở ca trước khi thu tiền mặt, hoặc chọn Chuyển khoản / Ghi nợ.</span>
            {a.canOpenShift && a.onOpenShift && <button type="button" className="pk-mini" onClick={a.onOpenShift}>Mở ca</button>}
          </div>
        )}
        {method === "cash" && quick.length > 0 && (
          <div className="pk-denoms">
            {quick.map((v, i) => <button key={v} type="button" className={"pk-denom" + (cash === v ? " on" : "")} onClick={() => set("cash", v)}>{i === 0 ? "Vừa đủ" : vnd(v)}</button>)}
          </div>
        )}
        {method === "qr" && sepayPos && <div className="pk-hint">{qr?.status === "paid" && qr.amount === qrAmt ? "Đã nhận tiền qua mã QR." : "Bấm Thanh toán để hiện mã VietQR cho khách quét."}</div>}
        {creditCard && method === "credit" && (
          <div className="pk-credit" data-testid="pos-credit">
            {debts.data.outstanding > 0 && <div className="pk-hint">Khách đang nợ {money(debts.data.outstanding)}{debts.data.overdueAmount > 0 ? ` · quá hạn ${money(debts.data.overdueAmount)}` : ""}</div>}
            <div className="pk-line"><span>Ghi nợ (₫)</span>
              <MoneyRawInput className="pk-uline" aria-label="Ghi nợ (₫)" placeholder="0" value={credit} max={total} onValue={setCredit} /></div>
            <div className="pk-btnrow">
              <span data-testid="pos-credit-all"><button type="button" className="pk-mini" onClick={() => setCredit(total)}>Nợ toàn bộ</button></span>
              <button type="button" className="pk-mini" onClick={() => setCredit(Math.max(0, total - paid))}>Nợ phần còn thiếu</button>
              {credit > 0 && <button type="button" className="pk-mini ghost" onClick={() => setCredit(0)}>Bỏ ghi nợ</button>}
            </div>
            <BranchPick branches={branches} value={addressId} onChange={setAddressPick} plain />
          </div>
        )}
        {creditAmt > 0 && <div className="pk-line sub" data-testid="pos-credit-row"><span>Ghi nợ</span><span className="num">{vnd(creditAmt)}</span></div>}
        <button type="button" className="pk-link split" aria-expanded={split} onClick={() => setSplit((s) => !s)}>{split ? "Thu gọn" : "Chia nhiều phương thức"}</button>
        {split && (
          <div className="pk-split">
            {ROWS.filter((r) => r.m !== mainRow).map((r) => (
              <div key={r.m} className="pk-line"><span>{r.label}</span>
                <span className="pk-splitin">
                  {remaining > 0 && <button type="button" className="pk-link" aria-label={`Điền phần còn thiếu vào ${r.label}`} onClick={() => set(r.m, (amt[r.m] ?? 0) + remaining)}>Điền thiếu</button>}
                  <MoneyField label={`Số tiền (${r.label})`} isLabelHidden value={amt[r.m] ?? 0} onChange={(n) => set(r.m, n)} width={118} /></span></div>
            ))}
          </div>
        )}
        <div className="pk-line"><span>Đã nhận</span><b className="num">{vnd(paid)}</b></div>
        {remaining > 0 && total > 0 && <div className="pk-line"><span>Còn thiếu</span><b className="num err">{vnd(remaining)}</b></div>}
        {over > 0 && <div className="pk-line"><span>Tiền thừa trả khách</span><b className={"num " + (valid ? "acc" : "err")} data-testid="pos-change">{vnd(over)}</b></div>}
        {over > 0 && cash < over && <div className="pk-hint err">Chỉ tiền mặt mới được thừa.</div>}
        {qrPending && <div className="pk-hint" data-testid="pos-qr-needed">Chờ báo “Đã nhận tiền” của mã QR trước khi hoàn tất.</div>}
      </div>
      )}

      <span className="pk-grow" />
      {batch ? (
        <div className="pk-actions-col">
          <button type="button" className="pk-btn solid full" data-testid="pos-batch-pay" disabled={batchBlocked} onClick={batch.onSubmit}>
            {batch.busy ? "Đang xử lý…" : `${batch.paymentMode === "credit" ? "Hoàn tất & ghi nợ tất cả" : "Hoàn tất tất cả"} (${batch.count} CN) (F9)`}
          </button>
        </div>
      ) : (
        <div className="pk-actions">
          <button type="button" className="pk-btn ghost" data-testid="pos-delivery" disabled={a.lines.length <= 0} onClick={a.onDelivery}>Giao hàng (F10)</button>
          <button type="button" className="pk-btn solid" data-testid="pos-pay" disabled={payBlocked} onClick={pay}>{busy ? "Đang xử lý…" : `${payLabel} (F9)`}</button>
        </div>
      )}

      {approval && (
        <Dlg isOpen setOpen={(v) => { if (!v) setApproval(null); }} title="Cần quản lý duyệt" width={520}
          footer={<><AxButton label="Đóng" onClick={() => setApproval(null)} /><AxButton label="Thử lại" variant="primary" isLoading={busy} onClick={() => void submit()} /></>}>
          <span data-testid="pos-approval"><Banner status="warning" title="Cần quản lý duyệt" description={`${approval.message.replace(/[.\s]+$/, "")}. Mã yêu cầu duyệt: #${approval.id ?? "?"}. Báo quản lý duyệt trong mục “Duyệt”, sau đó bấm “Thử lại”.`} /></span>
          {approval.id ? <PinApprovalPanel approvalId={approval.id} onApproved={() => void submit()} /> : null}
        </Dlg>
      )}
      {qrOpen && (
        <Dlg isOpen setOpen={(v) => { if (!v) setQrOpen(false); }} title="Thanh toán chuyển khoản / QR" subtitle={`Cần thu ${money(qrAmt)}`} width={460}
          footer={<><AxButton label="Quay lại" onClick={() => setQrOpen(false)} /><AxButton label={`Hoàn tất · ${money(total)}`} variant="primary" isDisabled={qrPending || busy} isLoading={busy} onClick={() => { setQrOpen(false); void submit(); }} /></>}>
          <QrLine amount={qrAmt} qr={qr} onChange={setQr} onSettled={(rec, short) => { setTouched(true); setAmt((x) => ({ ...x, qr: rec, cash: (x.cash ?? 0) + short })); setQr((q) => (q ? { ...q, status: "paid", amount: rec } : q)); }} />
          {qrPending ? <Text type="supporting" color="secondary">Chờ tiền về để hoàn tất.</Text> : null}
        </Dlg>
      )}
    </aside>
  );
}

/* ============================================================== Bán thường */
const PAGE = 12;
function GridPick({ a, onPay }: { a: DeskApi; onPay: () => void }) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [a.q, a.groupId, a.products.length]);
  const pages = Math.max(1, Math.ceil(a.products.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const slice = a.products.slice(cur * PAGE, cur * PAGE + PAGE);
  const cust = a.customer;
  const grandTotal = a.checkoutProps.total;
  return (
    <section className="pk-pick" aria-label="Chọn hàng">
      <div className="pk-cust">
        <button type="button" className={"pk-custbtn" + (cust ? " has" : "")} data-testid="pos-customer-grid" aria-label={cust ? "Đổi khách" : "Gắn khách hàng"} onClick={a.onPickCustomer}>
          <IcUser />{cust ? <><b>{cust.name}</b>{cust.phone ? <span className="pk-cust-ph">{cust.phone}</span> : null}</> : <span className="ph">Tìm khách hàng (F4)</span>}
        </button>
        {cust && <button type="button" className="pk-ibtn dark" aria-label="Bỏ khách" onClick={a.onClearCustomer}>×</button>}
        <button type="button" className="pk-ibtn box" aria-label="Thêm khách mới" onClick={a.onNewCustomer}>+</button>
      </div>
      {!!a.groups.length && (
        <div className="pk-groups" role="group" aria-label="Nhóm hàng">
          <button type="button" className="pk-gchip" aria-pressed={a.groupId === 0} onClick={() => a.setGroupId(0)}>Tất cả</button>
          {a.groups.map((g) => <button key={g.id} type="button" className="pk-gchip" aria-pressed={a.groupId === g.id} onClick={() => a.setGroupId(g.id)}>{g.name}</button>)}
        </div>
      )}
      <div className="pk-grid" data-testid="pos-photo-grid">
        {a.productsLoading && !slice.length ? <SkeletonTiles inline count={12} height="100%" label="Đang tải sản phẩm" /> : !slice.length ? <div className="pk-empty wide"><b>Không có sản phẩm</b><span>Thử từ khoá khác hoặc quét mã.</span></div> : null}
        {slice.map((p) => (
          <button key={p.id} type="button" className="pk-tile" aria-label={`Thêm ${p.name}`} onClick={() => a.onAddProduct(p)}>
            <Thumb p={p} />
            <span className="pk-tile-body">
              <span className="n">{p.name}</span>
              <StockMeta p={p} className="pk-tile-meta" />
              <span className="p">{a.priceOf(p) ? `${money(a.priceOf(p))}/${unitLabel(p.baseUnit)}` : "Chưa có giá"}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="pk-pagebar">
        <button type="button" className="pk-mini" aria-label="Trang trước" disabled={cur <= 0} onClick={() => setPage(cur - 1)}>‹</button>
        <span className="pk-page" data-testid="pos-page">Trang {cur + 1}/{pages}</span>
        <button type="button" className="pk-mini" aria-label="Trang sau" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>›</button>
        <span className="pk-grow" />
        <button type="button" className="pk-btn solid wide" data-testid="pos-pay" disabled={a.lines.length <= 0} onClick={onPay}>{grandTotal === 0 && a.lines.length > 0 ? "Hoàn tất (0₫)" : `Thanh toán${grandTotal > 0 ? " " + money(grandTotal).replace(/\s?₫$/, "") : ""}`} (F9)</button>
      </div>
    </section>
  );
}

function Thumb({ p }: { p: Product }) {
  const [bad, setBad] = useState(false);
  const hue = (p.id * 47) % 360;
  if (p.imageUrl && !bad) return <img className="pk-img" src={p.imageUrl} alt="" loading="lazy" onError={() => setBad(true)} />;
  return <span className="pk-img ph" aria-hidden style={{ background: `hsl(${hue} 55% 88%)`, color: `hsl(${hue} 45% 28%)` }}><b>{(p.name.trim()[0] ?? "?").toUpperCase()}</b><i>Ảnh minh hoạ</i></span>;
}

/* ============================================================== thanh chế độ */
/** Nút chế độ bán lẻ ở thanh dưới. Đơn sỉ không còn là một chế độ: nó là công tắc "Thu tiền ngay | Đơn sỉ (giao sau)" trên panel phải (SiPanel). */
export function ModeButtons({ mode, onMode, onDelivery, deliveryOff }: { mode: PosMode; onMode: (m: PosMode) => void; onDelivery?: () => void; deliveryOff?: boolean }) {
  const r = (m: PosMode, label: string) => (
    <button type="button" role="radio" aria-checked={mode === m} className={"pk-mode" + (mode === m ? " on" : "")} onClick={() => onMode(m)}>{label}</button>
  );
  return (
    <div className="pk-modes" role="radiogroup" aria-label="Chế độ bán">
      {r("list", "⚡ Bán nhanh")}
      {r("grid", "Bán thường")}
      <button type="button" className="pk-mode" disabled={!onDelivery || deliveryOff} title={onDelivery ? "Bán giao hàng (F10)" : "Chỉ dùng khi bán lẻ có hàng trong giỏ"} onClick={onDelivery}>Bán giao hàng</button>
    </div>
  );
}

/** Lưới hàng × chi nhánh thay cho bảng hàng: gõ số lượng từng ô, sửa thẳng giỏ của từng chi nhánh trong tab. */
function UnifiedMatrix({ m }: { m: MatrixApi }) {
  return (
    <section className="pk-cartbox" aria-label="Lưới hàng theo chi nhánh" data-testid="pos-si-matrix">
      <div className="pk-mx">
        <BranchMatrix tabs={m.tabs} codes={m.codes} nho={false} onQty={(k, row, qty) => m.onQty(k, row, qty)} onOpen={(k) => m.onOpen(k)} />
        <div className="pk-mx-foot">Gõ số lượng vào ô: Tab sang ngang, Enter xuống dòng. Ô trống = không đặt. Bấm tên chi nhánh để mở đơn của chi nhánh đó.</div>
      </div>
    </section>
  );
}

/* ============================================================== khung chính */
export function PosDesk({ a }: { a: DeskApi }) {
  useEffect(() => {
    document.body.classList.add("pos-desk-on");
    return () => document.body.classList.remove("pos-desk-on");
  }, []);
  const grid = a.mode === "grid";
  return (
    <div className="pk" data-testid="pos-desk"><div className={"pk-in vat-on" + (grid ? " is-grid" : "")}>
      <TopBar a={a} />
      {a.queueCount > 0 && <div className="pk-banner">Có {a.queueCount} đơn chờ đồng bộ. <button type="button" className="pk-link" onClick={a.onSync}>Đồng bộ ngay</button></div>}
      <div className="pk-body">
        {grid ? (
          <>
            <div className="pk-left"><CartTable a={a}><PromoStrip a={a} /></CartTable></div>
            <GridPick a={a} onPay={a.onPayDialog} />
          </>
        ) : (
          <>
            <div className="pk-main">
              {a.tools}
              {a.branchStrip}
              {a.branchMatrix ? <UnifiedMatrix m={a.branchMatrix} /> : <CartTable a={a}><PromoStrip a={a} /></CartTable>}
            </div>
            <PosPanel key={a.tabId} a={a} />
          </>
        )}
      </div>
      <footer className="pk-bottom">
        <ModeButtons mode={a.mode} onMode={a.onMode} onDelivery={a.onDelivery} deliveryOff={a.lines.length <= 0} />
        <span className="pk-grow" />
        <span className="pk-keys"><span><b>F1</b> Hoá đơn mới</span><span><b>F3</b> Tìm hàng</span><span><b>F4</b> Khách</span><span><b>F7</b> Quét</span><span><b>F8</b> Giảm giá</span><span><b>F9</b> {a.batch && a.batch.count >= 2 ? "Hoàn tất tất cả" : "Thanh toán"}</span><span><b>F10</b> Giao hàng</span></span>
      </footer>
    </div></div>
  );
}
