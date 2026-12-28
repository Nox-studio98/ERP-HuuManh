import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { get, items, post } from "../../api";
import { Badge, Button, Input, MoneyInput, Sheet, useDebounced } from "../../components/ui";
import { money, parseDec, sanitizeDecInput, unitLabel } from "../../format";
import { q3, type ProductLite } from "./kit";
import { fallbackVatBp } from "./vat-default";
import { SkeletonRows } from "../../components/skeleton";
import { MoneyRawInput } from "../../components/money-box";

/** Thuế suất GTGT theo dòng (bp). -1 = Không chịu thuế (KCT); -2 = Không kê khai thuế (KKK): tiền thuế 0, gửi HĐĐT mã KKKNT. */
export const VAT_OPTIONS: { v: number; label: string }[] = [
  { v: 0, label: "0%" }, { v: 500, label: "5%" }, { v: 800, label: "8%" }, { v: 1000, label: "10%" }, { v: -1, label: "KCT" }, { v: -2, label: "KKK" },
];
export const vatLabel = (bp: number) => (bp === -2 ? "KKK" : bp < 0 ? "KCT" : `${bp / 100}%`);
const vatOf = (amount: number, bp: number) => (bp > 0 ? Math.round((amount * bp) / 10000) : 0);

export type PriceSource = "price_list" | "suggested" | "none";
/** Gợi ý giá (hàng chưa có bảng giá sỉ): `basis` "last" = giá bán lần trước cho khách; "cost" = giá nhập gần nhất × (1 + % lãi của nhóm khách / mức chung). */
export type Suggest = { suggested: number; basis?: "last" | "cost"; /** "Giá chung" mà giá gợi ý đã thay (đơn sỉ ưu tiên giá gợi ý) */ generalPrice?: number; lastPrice?: number; lastDate?: string; marginBp?: number; marginFrom?: "group" | "default"; groupName?: string | null; lastCost?: number | null; lot?: { code?: string | null; receivedAt?: string | null } | null; supplier?: string | null };
const sugOf = (r: any): Suggest => ({ suggested: r.suggested, basis: r.basis, generalPrice: r.generalPrice, lastPrice: r.lastPrice, lastDate: r.lastDate, marginBp: r.marginBp, marginFrom: r.marginFrom, groupName: r.groupName, lastCost: r.lastCost, lot: r.lot, supplier: r.supplier });
/** Dòng hàng của đơn sỉ. qty = 0: chưa nhập số lượng (dòng mới luôn trống). unitPrice > 0: giá theo đơn vị chính; unitPricePerUnit > 0: giá theo đúng đơn vị bán `unit`. */
export type GridLine = {
  key: string; product: ProductLite; unit: string; qty: number; unitPrice: number; unitPricePerUnit?: number;
  listPrice: number | null; source: PriceSource; sug?: Suggest; vatRateBp: number; /** thuế khoá theo loại khách (12/12/2026): chỉ hiển thị */ vatLocked?: boolean;
};

/** Nhãn nguồn của giá gợi ý: giá bán lần trước cho khách, hoặc giá nhập + % lãi (của nhóm khách nếu nhóm có đặt). */
export function sugLabel(s: Suggest | undefined): string {
  if (s?.basis === "last") return s.lastDate ? `Giá lần trước (${s.lastDate.slice(8, 10)}/${s.lastDate.slice(5, 7)})` : "Giá lần trước";
  if (s?.marginFrom === "group" && s.groupName && s.marginBp != null) return `Gợi ý từ giá nhập · lãi ${s.marginBp / 100}% nhóm ${s.groupName}`;
  return "Gợi ý từ giá nhập";
}

export const factorOfLine = (l: GridLine) => (l.unit === l.product.baseUnit ? 1000 : l.product.units?.find((u) => u.unit === l.unit)?.factorMilli ?? 1000);
export const gridPrice = (l: GridLine) => (l.unitPrice > 0 ? l.unitPrice : l.listPrice ?? 0);
/** Đơn giá hiển thị / nhập tay theo ĐÚNG đơn vị bán của dòng (`l.unit`, vd 3.000đ/Quả hoặc 220.000đ/thùng). */
export const gridPricePerUnit = (l: GridLine) => {
  if (l.unitPricePerUnit != null && l.unitPricePerUnit > 0) return l.unitPricePerUnit;
  const base = gridPrice(l);
  const f = factorOfLine(l);
  return f === 1000 ? base : Math.round((base * f) / 1000);
};
export const gridListPricePerUnit = (l: GridLine) => {
  if (l.listPrice == null) return null;
  const f = factorOfLine(l);
  return f === 1000 ? l.listPrice : Math.round((l.listPrice * f) / 1000);
};
export const gridAmount = (l: GridLine) => {
  const f = factorOfLine(l);
  if (f !== 1000) return Math.round(gridPricePerUnit(l) * l.qty);
  return Math.round((gridPrice(l) * Math.round(l.qty * 1000)) / 1000);
};
export const gridVat = (l: GridLine) => vatOf(gridAmount(l), l.vatRateBp);

/** Tổng phiếu: tiền hàng, thuế gom theo mức (cộng theo dòng đã làm tròn — khớp server), tổng thanh toán. */
export function gridTotals(lines: GridLine[]) {
  const goods = lines.reduce((s, l) => s + gridAmount(l), 0);
  const byRate = new Map<number, number>();
  for (const l of lines) if (l.vatRateBp > 0) byRate.set(l.vatRateBp, (byRate.get(l.vatRateBp) ?? 0) + gridVat(l));
  const vat = [...byRate.values()].reduce((s, v) => s + v, 0);
  return { goods, vat, total: goods + vat, byRate: [...byRate].sort((a, b) => a[0] - b[0]) };
}
export const gridPayload = (lines: GridLine[], withPrice: boolean) =>
  lines.map((l) => ({
    productId: l.product.id, unit: l.unit, qty: l.qty, vatRateBp: l.vatRateBp === -1 ? null : l.vatRateBp,
    // giá nhập tay (người có quyền duyệt) hoặc giá gợi ý từ giá nhập (hàng chưa có bảng giá) mới gửi lên; còn lại server tự lấy bảng giá
    ...(withPrice && l.unitPricePerUnit && l.unitPricePerUnit > 0
      ? { unitPrice: gridPrice(l), unitPricePerUnit: l.unitPricePerUnit }
      : (withPrice && l.unitPrice > 0) || l.source === "suggested"
        ? { unitPrice: gridPrice(l) }
        : l.source === "none"
          ? { unitPrice: 0 }
          : {}),
  }));

let defaultVatCache: number | null = null;
/** Ghi nhớ product.default_vat_bp từ phản hồi GET /products (mọi nơi gọi danh sách hàng đều có thể cập nhật). */
export function noteDefaultVat(r: any) { if (typeof r?.defaultVatBp === "number") defaultVatCache = r.defaultVatBp; }
/** Mức thuế mặc định đã ghi nhớ (null = chưa biết). */
export const knownDefaultVat = () => defaultVatCache;

/** Báo giá + thuế suất cho một mặt hàng (giá bảng sỉ, hoặc gợi ý từ giá nhập khi chưa có giá). */
export async function lineFor(p: ProductLite, ctx: { groupId?: number | null; customerId?: number | null }, init?: { qty?: number; unit?: string; vat?: number }): Promise<GridLine> {
  let listPrice: number | null = null, source: PriceSource = "none", sug: Suggest | undefined;
  // A11-03: mặc định theo hàng (vatRateBp) ?? tham số product.default_vat_bp, không ghi cứng 5%; quote thành công thì lấy thuế quote trả về
  let vat = fallbackVatBp(p as { vatRateBp?: number | null }, defaultVatCache);
  let locked = false;
  try {
    const r = await get("/prices/quote", { productId: p.id, channel: "b2b", customerGroupId: ctx.groupId ?? undefined, customerId: ctx.customerId ?? undefined }, { silent: true });
    listPrice = r?.unitPrice ?? null;
    vat = r?.vatRateBp ?? vat;
    // có khách: thuế khoá theo loại khách (12/12/2026) — bỏ mức cũ chép từ đơn / mẫu
    if (r?.vatLocked) { locked = true; if (init) init = { ...init, vat: undefined }; }
    if (r?.source === "suggested") { source = "suggested"; sug = sugOf(r); } else if (listPrice != null) source = "price_list";
  } catch {
    // chưa có giá và chưa từng nhập hàng, hoặc không có quyền xem giá: thuế theo hàng; hàng chưa đặt thuế riêng mà chưa biết mặc định → hỏi một lần
    if (p.vatRateBp == null && defaultVatCache == null) {
      try { noteDefaultVat(await get("/products", { limit: 1 }, { silent: true })); } catch { /* giữ 5% */ }
      vat = fallbackVatBp(p as { vatRateBp?: number | null }, defaultVatCache);
    }
  }
  return { key: `${p.id}-${Math.random().toString(36).slice(2, 8)}`, product: p, unit: init?.unit ?? p.baseUnit, qty: init?.qty ?? 0, unitPrice: 0, listPrice, source, sug, vatRateBp: init?.vat ?? vat, ...(locked ? { vatLocked: true } : {}) };
}

/** Dòng lưới từ một kết quả báo giá (cùng dạng GET /prices/quote; null = chưa có giá và không có gợi ý). */
function lineFromQuote(p: ProductLite, r: any, fallbackVat: number, init?: { qty?: number; unit?: string; vat?: number }, locked = false): GridLine {
  let listPrice: number | null = null, source: PriceSource = "none", sug: Suggest | undefined;
  let vat = fallbackVat;
  if (r) {
    listPrice = r.unitPrice ?? null;
    vat = r.vatRateBp ?? vat;
    if (r.source === "suggested") { source = "suggested"; sug = sugOf(r); } else if (listPrice != null) source = "price_list";
  }
  return { key: `${p.id}-${Math.random().toString(36).slice(2, 8)}`, product: p, unit: init?.unit ?? p.baseUnit, qty: init?.qty ?? 0, unitPrice: 0, listPrice, source, sug, vatRateBp: init?.vat ?? vat, ...(locked ? { vatLocked: true } : {}) };
}

/**
 * Bản theo lô của lineFor: MỘT lệnh POST /prices/quote-batch cho cả danh sách (trước đây mỗi hàng một GET /prices/quote, chạy lần lượt).
 * `inits[i]` ứng với `ps[i]`. Không có quyền xem giá / lỗi mạng → thuế theo hàng, chưa có giá (như lineFor).
 */
export async function linesFor(ps: ProductLite[], ctx: { groupId?: number | null; customerId?: number | null }, inits: ({ qty?: number; unit?: string; vat?: number } | undefined)[] = []): Promise<GridLine[]> {
  if (!ps.length) return [];
  let res: { items: Record<string, any>; defaultVatBp?: number; vatLocked?: boolean } | null = null;
  try {
    res = await post("/prices/quote-batch", { productIds: [...new Set(ps.map((p) => p.id))], channel: "b2b", ...(ctx.groupId ? { customerGroupId: ctx.groupId } : {}), ...(ctx.customerId ? { customerId: Number(ctx.customerId) } : {}) }, { silent: true });
    if (typeof res?.defaultVatBp === "number" && !res.vatLocked) defaultVatCache = res.defaultVatBp;
  } catch { /* không có quyền xem giá: để trống giá */ }
  // có khách: thuế cả đơn khoá theo loại khách (12/12/2026) — mọi dòng một mức, bỏ mức cũ chép từ đơn / mẫu / báo giá
  const lock = res?.vatLocked && typeof res.defaultVatBp === "number" ? res.defaultVatBp : null;
  return ps.map((p, i) => lineFromQuote(p, res?.items?.[p.id] ?? null, lock ?? fallbackVatBp(p as { vatRateBp?: number | null }, defaultVatCache), lock != null ? { ...inits[i], vat: lock } : inits[i], lock != null));
}

/** Thông tin hàng (đơn vị, thuế, tồn khả dụng) cho nhiều mã: GET /products?ids= (100 mã/lần) thay cho mỗi hàng một GET /products/:id. */
export async function productsByIds(ids: number[]): Promise<Map<number, ProductLite>> {
  const out = new Map<number, ProductLite>();
  const uniq = [...new Set(ids)];
  for (let i = 0; i < uniq.length; i += 100) {
    const part = uniq.slice(i, i + 100);
    try {
      const r: any = await get("/products", { ids: part.join(","), limit: 100 }, { silent: true });
      noteDefaultVat(r);
      for (const pr of items<any>(r)) out.set(pr.id, { id: pr.id, name: pr.name, sku: pr.sku, baseUnit: pr.baseUnit, sellByWeight: pr.sellByWeight, units: pr.units, vatRateBp: pr.vatRateBp, availableMilli: pr.availableMilli, kind: pr.kind, groupId: pr.groupId ?? null, active: pr.active !== false });
    } catch { /* dùng thông tin tối thiểu ở nơi gọi */ }
  }
  return out;
}

function useMedia(q: string) {
  const [m, setM] = useState(() => (typeof window === "undefined" ? true : window.matchMedia(q).matches));
  useEffect(() => { const mq = window.matchMedia(q); const f = () => setM(mq.matches); f(); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [q]);
  return m;
}

/* ---------------- Chọn nhiều hàng ---------------- */
export function MultiProductPicker({ open, onClose, onAdd, have, subtitle }: { open: boolean; onClose: () => void; onAdd: (ps: ProductLite[]) => void; have: Set<number>; subtitle?: string }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [rows, setRows] = useState<(ProductLite & { vatRateBp?: number | null })[] | null>(null);
  const [defVat, setDefVat] = useState(defaultVatCache ?? 500);
  const [sel, setSel] = useState<Map<number, ProductLite>>(new Map());
  useEffect(() => { if (open) { setSel(new Map()); setQ(""); } }, [open]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    get("/products", { sort: "relevance", q: dq, limit: 40, active: 1 }, { silent: true }).then((r) => { if (!live) return; setRows(items(r)); noteDefaultVat(r); if (r?.defaultVatBp != null) setDefVat(r.defaultVatBp); }).catch(() => live && setRows([]));
    return () => { live = false; };
  }, [dq, open]);
  const toggle = (p: ProductLite) => setSel((m) => { const n = new Map(m); n.has(p.id) ? n.delete(p.id) : n.set(p.id, p); return n; });
  const add = () => { onAdd([...sel.values()]); onClose(); };
  return (
    <Sheet open={open} onClose={onClose} title="Chọn hàng cho đơn" wide portal
      footer={<div className="og-pickfoot"><span><b>Đã chọn {sel.size} hàng</b><span className="muted small"> · Số lượng nhập sau, ngay trên đơn. Cửa sổ không đóng khi tick.</span></span>
        <span className="row"><Button variant="ghost" disabled={!sel.size} onClick={() => setSel(new Map())}>Bỏ chọn tất cả</Button><Button disabled={!sel.size} onClick={add}>Thêm {sel.size} hàng vào đơn</Button></span></div>}>
      <div className="stack">
        {subtitle && <div className="muted small">{subtitle}</div>}
        <Input label="Tìm hàng" placeholder="Tên hoặc mã hàng… (Enter: tick hàng đầu tiên)" value={q} autoFocus onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && rows?.[0]) { e.preventDefault(); toggle(rows[0]); } }} />
        {rows === null ? <SkeletonRows rows={4} height={48} label="Đang tìm hàng" /> : (
          <div className="og-picklist" role="listbox" aria-multiselectable="true" aria-label="Danh sách hàng">
            {rows.map((p) => {
              const on = sel.has(p.id);
              const bp = p.vatRateBp ?? defVat;
              return (
                <button key={p.id} type="button" role="option" aria-selected={on} className={"og-pick" + (on ? " on" : "")} onClick={() => toggle(p)}>
                  <span className="og-chk" aria-hidden="true">{on ? "✓" : ""}</span>
                  <span className="og-pick-main"><b>{p.name}</b><span className="muted small">{p.sku} · {unitLabel(p.baseUnit)}{p.availableMilli != null ? ` · tồn ${q3(p.availableMilli / 1000)}` : ""}</span></span>
                  <span className="og-pick-side">{have.has(p.id) && <Badge tone="info">Đã có trong đơn</Badge>}<span className="muted small">Thuế {vatLabel(bp)}</span></span>
                </button>
              );
            })}
            {!rows.length && <div className="hint">Không có hàng phù hợp.</div>}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/* ---------------- ô số lượng ---------------- */
function QtyCell({ value, onChange, idx, big, label, onEnter }: { value: number; onChange: (n: number) => void; idx: number; big?: boolean; label: string; onEnter: () => void }) {
  const [txt, setTxt] = useState(value ? String(value) : "");
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { setTxt(value ? String(value) : ""); last.current = value; } }, [value]);
  return (
    <input className={"input num og-qty" + (big ? " big" : "")} inputMode="decimal" autoComplete="off" data-og-qty={idx} aria-label={label} placeholder="Nhập SL" value={txt}
      onChange={(e) => { const clean = sanitizeDecInput(e.target.value, true); setTxt(clean); const n = parseDec(clean); last.current = n; onChange(n); }}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } }} />
  );
}

/* ---------------- Khung gợi ý giá ---------------- */
function SuggestPop({ l, canCost, canPrice, anchor, onUse, onManual, onClose }: { l: GridLine; canCost: boolean; canPrice: boolean; anchor: HTMLElement | null; onUse: (n: number) => void; onManual: () => void; onClose: () => void }) {
  const s = l.sug!;
  const mbp = s.marginBp ?? 0;
  const pct = (mbp / 100).toString();
  // vẽ ra document.body (bảng có overflow nên không cắt được); đóng khi cuộn / đổi cỡ cửa sổ
  useEffect(() => { const f = () => onClose(); window.addEventListener("resize", f); document.addEventListener("scroll", f, true); return () => { window.removeEventListener("resize", f); document.removeEventListener("scroll", f, true); }; }, []); // eslint-disable-line
  const r = anchor?.getBoundingClientRect();
  const W = 320;
  const left = r ? Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8)) : 8;
  // đủ chỗ phía dưới thì mở xuống, không thì mở lên trên ô giá
  const style = r && window.innerWidth >= 768 ? (window.innerHeight - r.bottom > 380 ? { top: r.bottom + 6, left, width: W } : { bottom: window.innerHeight - r.top + 6, left, width: W }) : undefined;
  return createPortal(
    <div className="og-pop" role="group" aria-label={`Gợi ý giá cho ${l.product.name}`} style={style}>
      <div className="row between"><b>Gợi ý giá cho {l.product.name}</b><Button size="sm" variant="ghost" aria-label="Đóng" onClick={onClose}>✕</Button></div>
      <div className="small muted">Chưa có giá bán sỉ{canCost ? "" : ". Hệ thống gợi ý theo giá nhập gần đây."}</div>
      {canCost && s.lastCost != null && (
        <div className="og-pop-rows">
          <div><span className="muted">Giá nhập gần nhất</span><b>{money(s.lastCost)}/{unitLabel(l.product.baseUnit)}</b></div>
          <div><span className="muted">Lô · nhà cung cấp</span><span>{s.lot?.receivedAt ? s.lot.receivedAt.slice(8, 10) + "/" + s.lot.receivedAt.slice(5, 7) : "—"}{s.supplier ? ` · ${s.supplier}` : ""}</span></div>
          <div><span className="muted">Lãi gợi ý</span><span>{pct}% (đổi ở Cài đặt)</span></div>
          <div className="small muted">{money(s.lastCost)} × {(1 + mbp / 10000).toString()} = {money(Math.round(s.lastCost * (1 + mbp / 10000)))} → làm tròn lên nghìn</div>
        </div>
      )}
      <div className="og-pop-sug"><span className="muted">Gợi ý</span><b>{money(s.suggested)}</b><span className="muted small">/{unitLabel(l.product.baseUnit)}</span></div>
      <div className="row wrap"><Button size="sm" onClick={() => onUse(s.suggested)}>Dùng giá {money(s.suggested)}</Button>{canPrice && <Button size="sm" variant="soft" onClick={onManual}>Nhập giá khác</Button>}</div>
      <div className="small muted">Giá chỉ áp cho đơn này. Muốn lưu vào bảng giá sỉ, vào màn Giá.</div>
    </div>,
    document.body,
  );
}

function PriceCell({ l, upd, canPrice, canCost }: { l: GridLine; upd: (p: Partial<GridLine>) => void; canPrice: boolean; canCost: boolean }) {
  const [pop, setPop] = useState(false);
  const [manual, setManual] = useState(false);
  const srcRef = useRef<HTMLButtonElement>(null);
  const eff = gridPrice(l);
  const typed = l.unitPrice > 0 && l.unitPrice !== (l.source === "suggested" ? l.sug?.suggested : l.listPrice);
  const label = typed ? "Nhập tay" : l.source === "price_list" ? "Bảng giá sỉ" : l.source === "suggested" ? sugLabel(l.sug) : "Chưa có giá";
  return (
    <div className="og-price">
      {canPrice && (manual || l.source === "none") ? (
        <MoneyRawInput className="input num og-priceinp" aria-label={`Đơn giá ${l.product.name}`} placeholder="Nhập giá" value={l.unitPrice}
          onValue={(n) => upd({ unitPrice: n })} />
      ) : (
        <b className={"money" + (l.source === "none" ? " muted" : "")}>{eff ? money(eff) : "—"}</b>
      )}
      <button type="button" ref={srcRef} className={"og-src " + l.source} onClick={() => (l.source === "suggested" ? setPop((v) => !v) : canPrice && setManual((v) => !v))} aria-expanded={pop} title={l.source === "suggested" ? "Xem chi tiết gợi ý" : undefined}>
        {label}{l.source === "suggested" ? " ⓘ" : ""}
      </button>
      {pop && l.sug && <SuggestPop l={l} anchor={srcRef.current} canCost={canCost} canPrice={canPrice} onClose={() => setPop(false)} onUse={(n) => { upd({ unitPrice: n }); setPop(false); }} onManual={() => { setPop(false); setManual(true); }} />}
    </div>
  );
}

/* ---------------- Lưới dòng hàng ---------------- */
export function OrderLinesGrid({ lines, setLines, groupId, customerId, canPrice, canCost, subtitle }: {
  lines: GridLine[]; setLines: (f: (prev: GridLine[]) => GridLine[]) => void; groupId?: number | null; customerId?: number | null; canPrice: boolean; canCost: boolean; subtitle?: string;
}) {
  const wide = useMedia("(min-width: 768px)");
  const [pick, setPick] = useState(false);
  const [code, setCode] = useState("");
  const [codeErr, setCodeErr] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const focusQty = (i: number) => setTimeout(() => (document.querySelector(`[data-og-qty="${i}"]`) as HTMLInputElement | null)?.focus(), 30);
  const addProducts = async (ps: ProductLite[]) => {
    const fresh = await Promise.all(ps.map((p) => lineFor(p, { groupId, customerId })));
    const firstNew = lines.length;
    setLines((prev) => [...prev, ...fresh]);
    focusQty(firstNew);
  };
  const addByCode = async () => {
    const t = code.trim();
    if (!t) return;
    setCodeErr("");
    try {
      const rows = items<ProductLite>(await get("/products", { sort: "relevance", q: t, limit: 10, active: 1 }, { silent: true }));
      const exact = rows.find((p) => p.sku?.toLowerCase() === t.toLowerCase()) ?? (rows.length === 1 ? rows[0] : null);
      if (!exact) { setCodeErr(rows.length ? "Có nhiều hàng khớp, hãy gõ đúng mã hoặc bấm Chọn nhiều hàng." : `Không tìm thấy mã “${t}”.`); return; }
      setCode("");
      await addProducts([exact]);
    } catch { setCodeErr("Không tra được mã hàng, thử lại."); }
  };
  const upd = (k: string, patch: Partial<GridLine>) => setLines((prev) => prev.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const del = (k: string) => setLines((prev) => prev.filter((l) => l.key !== k));
  const next = (i: number) => () => { if (i + 1 < lines.length) focusQty(i + 1); else codeRef.current?.focus(); };
  const t = useMemo(() => gridTotals(lines), [lines]);
  const unitSel = (l: GridLine) => (l.product.units && l.product.units.length > 1
    ? <select className="input og-unit" aria-label={`Đơn vị ${l.product.name}`} value={l.unit} onChange={(e) => upd(l.key, { unit: e.target.value })}>{l.product.units.map((u) => <option key={u.unit} value={u.unit}>{unitLabel(u.unit)}</option>)}</select>
    : <span>{unitLabel(l.unit)}</span>);
  const vatSel = (l: GridLine) => (
    <select className="input og-vat" aria-label={`Thuế suất ${l.product.name}`} value={l.vatRateBp} onChange={(e) => upd(l.key, { vatRateBp: Number(e.target.value) })}>
      {VAT_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
    </select>
  );
  const missing = lines.filter((l) => !(l.qty > 0)).length;
  return (
    <div className="stack og">
      <div className="og-bar">
        <div>
          <b>Hàng trong đơn</b><span className="muted"> · {lines.length} hàng</span>
          <div className="muted small">Chọn hết hàng trước, rồi điền số lượng. Nhấn Enter để xuống dòng dưới.</div>
        </div>
        <div className="og-tools">
          <div className="og-code">
            <input ref={codeRef} className="input" placeholder="Gõ mã hàng rồi Enter" aria-label="Gõ mã hàng" value={code} onChange={(e) => { setCode(e.target.value); setCodeErr(""); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addByCode(); } }} />
          </div>
          <Button variant="soft" onClick={() => setPick(true)}>Chọn nhiều hàng</Button>
        </div>
      </div>
      {codeErr && <div className="err" role="alert">{codeErr}</div>}
      {!lines.length ? (
        <div className="og-empty">Chưa có hàng. Gõ mã hàng rồi Enter, hoặc bấm <b>Chọn nhiều hàng</b> để tick một lúc nhiều mặt hàng.</div>
      ) : wide ? (
        <div className="og-wrap">
          <table className="og-table">
            <thead><tr><th>#</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th className="r">Số lượng</th><th className="r">Đơn giá (₫)</th><th>Thuế suất</th><th className="r">Thành tiền</th><th className="r">Tiền thuế</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} className={l.qty > 0 ? "" : "og-missing"} data-testid="edit-line">
                  <td className="muted">{i + 1}</td>
                  <td className="nw small">{l.product.sku}</td>
                  <td><b>{l.product.name}</b></td>
                  <td>{unitSel(l)}</td>
                  <td className="r"><QtyCell value={l.qty} idx={i} label={`Số lượng ${l.product.name}`} onChange={(n) => upd(l.key, { qty: n })} onEnter={next(i)} /></td>
                  <td className="r"><PriceCell l={l} upd={(p) => upd(l.key, p)} canPrice={canPrice} canCost={canCost} /></td>
                  <td>{vatSel(l)}</td>
                  <td className="r money">{l.qty > 0 ? money(gridAmount(l)) : "—"}</td>
                  <td className="r money muted">{l.qty > 0 ? money(gridVat(l)) : "—"}</td>
                  <td><Button size="sm" variant="ghost" aria-label={`Bỏ ${l.product.name}`} onClick={() => del(l.key)}>✕</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {lines.map((l, i) => (
            <div key={l.key} className={"og-card" + (l.qty > 0 ? "" : " og-missing")} data-testid="edit-line">
              <div className="row between"><div style={{ minWidth: 0 }}><b>{l.product.name}</b><div className="muted small">{l.product.sku} · thuế {vatLabel(l.vatRateBp)}</div></div><Button size="sm" variant="ghost" aria-label={`Bỏ ${l.product.name}`} onClick={() => del(l.key)}>✕</Button></div>
              <div className="og-card-row">
                <label className="field"><span className="lbl">Số lượng ({unitLabel(l.unit)})</span><QtyCell big value={l.qty} idx={i} label={`Số lượng ${l.product.name}`} onChange={(n) => upd(l.key, { qty: n })} onEnter={next(i)} /></label>
                <div className="field"><span className="lbl">Đơn giá (₫/{unitLabel(l.product.baseUnit)})</span><PriceCell l={l} upd={(p) => upd(l.key, p)} canPrice={canPrice} canCost={canCost} /></div>
              </div>
              <div className="row between small" style={{ marginTop: 6 }}>
                <span className="row" style={{ gap: 8 }}>{unitSel(l)}{vatSel(l)}</span>
                <span className="og-card-amt">{l.qty > 0 ? <b className="money">{money(gridAmount(l))}</b> : <span className="muted">Chưa có số lượng</span>}{l.qty > 0 && l.vatRateBp > 0 && <span className="muted">thuế {money(gridVat(l))}</span>}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {missing > 0 && lines.length > 0 && <div className="banner" data-testid="missing-qty">Còn {missing} dòng chưa có số lượng. Điền số lượng để lưu đơn.</div>}
      {lines.length > 0 && (
        <div className="og-foot">
          <div className="muted small og-foot-note"><b>Về thuế suất và giá</b><br />Thuế suất lấy theo từng hàng (hộ kinh doanh mặc định 5%); hàng khác thì đổi ở cột Thuế suất. Hàng chưa có giá bán sỉ được gợi ý từ giá nhập gần nhất cộng % lãi, làm tròn nghìn.</div>
          <div className="og-sum">
            <div><span>Tổng tiền hàng</span><b className="money">{money(t.goods)}</b></div>
            {t.byRate.map(([bp, v]) => <div key={bp}><span>Thuế GTGT {bp / 100}%</span><span className="money">{money(v)}</span></div>)}
            {!t.byRate.length && <div><span>Thuế GTGT</span><span className="money">{money(0)}</span></div>}
            <div className="og-sum-total"><span>Tổng thanh toán</span><b className="money">{money(t.total)}</b></div>
          </div>
        </div>
      )}
      <MultiProductPicker open={pick} onClose={() => setPick(false)} onAdd={(ps) => void addProducts(ps)} have={new Set(lines.map((l) => l.product.id))} subtitle={subtitle} />
    </div>
  );
}

export { MoneyInput };
