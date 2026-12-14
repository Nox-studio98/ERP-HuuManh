/**
 * Bộ component danh sách chuẩn (xem docs/UI-KIT.md): PageHeader, FilterBar (DateRangeFilter, SearchInput, FilterSelect),
 * KpiRow, ExportButton, DetailPanel + SplitLayout. DataTable / EmptyState nằm ở ui.tsx.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cachedPrintProfile, logoSrc, usePrintProfile } from "./print-kit";
import { createPortal } from "react-dom";
import { get, items as asItems } from "../api";
import { downloadCsv } from "../csv";
import { fmtDateTime, todayVN } from "../format";
import { Button, Sheet, type Col } from "./ui";
import { SkeletonDetail, SkeletonKpis } from "./skeleton";

/* ---------------- PageHeader ---------------- */
/** Tiêu đề màn hình nằm ở thanh trên cùng (tự lấy từ menu). PageHeader chỉ thêm phụ đề + nút thao tác bên phải. `title` chỉ dùng cho màn con (vd. "Đơn DS-001"). */
export function PageHeader({ title, subtitle, actions, compact }: { title?: string; subtitle?: ReactNode; actions?: ReactNode; compact?: boolean }) {
  if (!title && !subtitle && !actions) return null;
  return (
    <div className="page-header">
      <div className="ph-text">
        {title && <h2 className="ph-title">{title}</h2>}
        {subtitle && <div className="ph-sub muted">{subtitle}</div>}
      </div>
      {actions && <div className={"ph-actions" + (compact ? " compact" : "")}>{actions}</div>}
    </div>
  );
}

/* ---------------- Bộ lọc ngày ---------------- */
export type Preset = "today" | "yesterday" | "7d" | "month" | "lastMonth" | "custom";
export type DateRange = { preset: Preset; from: string; to: string };
const PRESETS: { v: Preset; label: string }[] = [
  { v: "today", label: "Hôm nay" }, { v: "yesterday", label: "Hôm qua" }, { v: "7d", label: "7 ngày" },
  { v: "month", label: "Tháng này" }, { v: "lastMonth", label: "Tháng trước" }, { v: "custom", label: "Tuỳ chọn" },
];
const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12
export function presetRange(p: Exclude<Preset, "custom">): { from: string; to: string } {
  const today = todayVN();
  if (p === "today") return { from: today, to: today };
  if (p === "yesterday") { const y = todayVN(-1); return { from: y, to: y }; }
  if (p === "7d") return { from: todayVN(-6), to: today };
  const [Y, M] = today.split("-").map(Number);
  if (p === "month") return { from: `${Y}-${String(M).padStart(2, "0")}-01`, to: today };
  const py = M === 1 ? Y - 1 : Y, pm = M === 1 ? 12 : M - 1;
  return { from: `${py}-${String(pm).padStart(2, "0")}-01`, to: `${py}-${String(pm).padStart(2, "0")}-${lastDayOfMonth(py, pm)}` };
}
export const rangeOf = (p: Exclude<Preset, "custom">): DateRange => ({ preset: p, ...presetRange(p) });

export function DateRangeFilter({ value, onChange, presets }: { value: DateRange; onChange: (v: DateRange) => void; presets?: Preset[] }) {
  const list = presets ? PRESETS.filter((p) => presets.includes(p.v)) : PRESETS;
  return (
    <div className="daterange">
      <div className="seg" role="group" aria-label="Khoảng thời gian">
        {list.map((p) => (
          <button key={p.v} type="button" aria-pressed={value.preset === p.v} onClick={() => onChange(p.v === "custom" ? { ...value, preset: "custom" } : rangeOf(p.v))}>{p.label}</button>
        ))}
      </div>
      {value.preset === "custom" && (
        <div className="row daterange-inputs">
          <input className="input" type="date" aria-label="Từ ngày" value={value.from} max={value.to || todayVN()} onChange={(e) => e.target.value && onChange({ preset: "custom", from: e.target.value, to: value.to < e.target.value ? e.target.value : value.to })} />
          <span className="muted">→</span>
          <input className="input" type="date" aria-label="Đến ngày" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ preset: "custom", from: value.from > e.target.value ? e.target.value : value.from, to: e.target.value })} />
        </div>
      )}
    </div>
  );
}

/* ---------------- Ô tìm kiếm (debounce) & ô chọn ---------------- */
/** `onSearch` được gọi sau `delay` ms kể từ lần gõ cuối (hoặc ngay khi bấm Enter). */
export function SearchInput({ value, onSearch, placeholder, delay = 350, label = "Tìm kiếm" }: { value: string; onSearch: (v: string) => void; placeholder?: string; delay?: number; label?: string }) {
  const [txt, setTxt] = useState(value);
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { setTxt(value); last.current = value; } }, [value]);
  useEffect(() => {
    if (txt === last.current) return;
    const t = setTimeout(() => { last.current = txt; onSearch(txt); }, delay);
    return () => clearTimeout(t);
  }, [txt]); // eslint-disable-line
  return (
    <label className="searchbox">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.5-4.5" /></svg>
      <input type="search" className="input" aria-label={label} placeholder={placeholder} value={txt} onChange={(e) => setTxt(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { last.current = txt; onSearch(txt); } }} />
    </label>
  );
}

export function FilterSelect({ label, value, onChange, options, allLabel = "Tất cả" }: { label: string; value: string; onChange: (v: string) => void; options: { v: string; label: string }[]; allLabel?: string }) {
  return (
    <label className="field filter-select">
      <span className="lbl">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </select>
    </label>
  );
}

/**
 * Khung chứa các bộ lọc. Phần chính (`children`: ngày + tìm kiếm) luôn hiện; `advanced` (các ô chọn) hiện sẵn trên desktop
 * và gập sau nút "Bộ lọc" trên điện thoại. `dirty` + `onReset` hiện nút "Xoá lọc"; `activeCount` hiện số bộ lọc đang bật.
 */
export function FilterBar({ children, advanced, dirty, onReset, activeCount, side }: { side?: boolean; children: ReactNode; advanced?: ReactNode; dirty?: boolean; onReset?: () => void; activeCount?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={"filterbar card flat" + (side ? " filterbar-side" : "")}>
      {children}
      {advanced && <Button variant="ghost" size="sm" className="fb-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>Bộ lọc{activeCount ? ` (${activeCount})` : ""} {open ? "▴" : "▾"}</Button>}
      {advanced && <div className={"fb-adv" + (open ? " open" : "")}>{advanced}</div>}
      {dirty && onReset && <Button variant="ghost" size="sm" className="filter-reset" onClick={onReset}>Xoá lọc</Button>}
    </div>
  );
}

/* ---------------- KpiRow ---------------- */
export type Kpi = { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "warn" | "danger" | "info"; onClick?: () => void; delta?: { pct: number | null; label?: string } };
export function KpiRow({ items, cols, loading }: { items: Kpi[]; cols?: number; /** đang tải lần đầu: giữ nhãn, con số thành khung xương */ loading?: boolean }) {
  if (loading) return <SkeletonKpis cols={cols} count={items.length || 4} labels={items.length ? items.map((k) => k.label) : undefined} sub={items.some((k) => k.sub || k.delta)} />;
  return (
    <div className="kpis kpi-row" style={cols ? ({ ["--kpi-cols" as any]: cols } as any) : undefined}>
      {items.map((k) => {
        const inner = (
          <>
            <div className="l">{k.label}</div>
            <div className={"v" + (k.tone ? " " + k.tone : "")}>{k.value}</div>
            {(k.sub || k.delta) && (
              <div className="s small muted">
                {k.delta && k.delta.pct != null && <span className={"delta " + (k.delta.pct > 0 ? "up" : k.delta.pct < 0 ? "down" : "")}>{k.delta.pct > 0 ? "▲" : k.delta.pct < 0 ? "▼" : "●"} {Math.abs(k.delta.pct).toFixed(0)}%{k.delta.label ? " " + k.delta.label : ""}</span>}
                {k.sub && <span> {k.sub}</span>}
              </div>
            )}
          </>
        );
        return k.onClick
          ? <button key={k.label} type="button" className="kpi click" onClick={k.onClick}>{inner}</button>
          : <div key={k.label} className="kpi">{inner}</div>;
      })}
    </div>
  );
}
export const deltaPct = (cur: number, prev: number): number | null => (prev === 0 ? (cur === 0 ? 0 : null) : ((cur - prev) / Math.abs(prev)) * 100);

/* ---------------- Xuất CSV ---------------- */
export type ExportCol<T> = { label: string; value: (r: T) => string | number | null | undefined };
/** Xuất các dòng ĐANG HIỂN THỊ ra CSV (UTF-8 BOM, mở bằng Excel). Số xuất dạng số thật, không kèm "₫". */
export function ExportButton<T>({ filename, rows, columns, disabled, label = "Xuất CSV", className }: { filename: string; rows: T[]; columns: ExportCol<T>[]; disabled?: boolean; label?: string; className?: string }) {
  return (
    <Button variant="ghost" size="sm" className={className} disabled={disabled || !rows.length} onClick={() => downloadCsv(filename, columns.map((c) => c.label), rows.map((r) => columns.map((c) => c.value(r) ?? "")))}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style={{ stroke: "currentColor", fill: "none", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
      {label}
    </Button>
  );
}


/* ---------------- Chọn cột hiển thị (nhớ theo thiết bị) ---------------- */
const colsStoreKey = (k: string) => "hm.cols." + k;
function loadHidden(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(colsStoreKey(key)) ?? "null"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}
/**
 * Cột bật/tắt được cho DataTable. `columnsKey` định danh bảng (lưu localStorage theo thiết bị, lỗi lưu thì bỏ qua).
 * Cột `title` luôn hiện. `defaultHidden`: cột tắt sẵn ở bản "Mặc định". Dùng: `const cp = useColumnPrefs("orders", cols); <DataTable cols={cp.cols} />` + `{cp.menu}` ở thanh công cụ.
 */
export function useColumnPrefs<T>(columnsKey: string, cols: Col<T>[], defaultHidden: string[] = []) {
  const [hidden, setHidden] = useState<string[]>(() => { try { return localStorage.getItem(colsStoreKey(columnsKey)) == null ? defaultHidden : loadHidden(columnsKey); } catch { return defaultHidden; } });
  const save = (h: string[]) => { setHidden(h); try { localStorage.setItem(colsStoreKey(columnsKey), JSON.stringify(h)); } catch { /* bỏ qua */ } };
  const fixed = (c: Col<T>) => !!c.title;
  const visible = useMemo(() => cols.filter((c) => fixed(c) || !hidden.includes(c.key)), [cols, hidden]); // eslint-disable-line
  const menu = <ColumnsMenu cols={cols.map((c) => ({ key: c.key, label: c.label, fixed: fixed(c) }))} hidden={hidden}
    onToggle={(k) => save(hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k])} onReset={() => { setHidden(defaultHidden); try { localStorage.removeItem(colsStoreKey(columnsKey)); } catch { /* bỏ qua */ } }} />;
  return { cols: visible, hidden, menu };
}

export function ColumnsMenu({ cols, hidden, onToggle, onReset }: { cols: { key: string; label: string; fixed?: boolean }[]; hidden: string[]; onToggle: (key: string) => void; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="pop-wrap" ref={ref}>
      <Button variant="ghost" size="sm" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style={{ stroke: "currentColor", fill: "none", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }}><path d="M4 5h16v14H4zM9 5v14M15 5v14" /></svg>
        Cột{hidden.length ? ` (${cols.length - hidden.length}/${cols.length})` : ""}
      </Button>
      {open && (
        <div className="pop" role="group" aria-label="Chọn cột hiển thị">
          {cols.map((c) => (
            <label key={c.key} className="pop-item" style={{ cursor: c.fixed ? "default" : "pointer" }}>
              <input type="checkbox" checked={c.fixed || !hidden.includes(c.key)} disabled={c.fixed} onChange={() => onToggle(c.key)} />
              <span>{c.label}</span>
            </label>
          ))}
          <hr />
          <button type="button" className="pop-item" onClick={onReset}>Mặc định</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Panel chi tiết (≥1280px) / Sheet (nhỏ hơn) ---------------- */
const WIDE = "(min-width: 1280px)";
const subWide = (f: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
export const useWide = () => useSyncExternalStore(subWide, () => window.matchMedia(WIDE).matches, () => false);

/** Bố cục chia đôi: danh sách bên trái, panel chi tiết bên phải khi `open` (≥1280px). Nhỏ hơn: chỉ render danh sách, DetailPanel tự mở Sheet. */
export function SplitLayout({ open, panel, children }: { open: boolean; panel: ReactNode; children: ReactNode }) {
  const wide = useWide();
  if (wide && open) return <div className="split open"><div className="split-main">{children}</div><div className="split-side">{panel}</div></div>;
  return <>{children}{open && panel}</>;
}
export function DetailPanel({ title, onClose, children: kids, footer, inline, loading }: { title: string; onClose: () => void; children?: ReactNode; footer?: ReactNode; /** mở rộng dưới dòng của bảng (BL3) thay vì khung bên phải */ inline?: boolean; /** đang tải chi tiết: thân panel là các cặp nhãn/giá trị giả */ loading?: boolean }) {
  const wide = useWide();
  const children = loading ? <SkeletonDetail title /> : kids;
  useEffect(() => {
    if (!wide) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".sheet-back, dialog[open]") && !(e.target instanceof Element && e.target.closest("dialog"))) onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [wide]); // eslint-disable-line
  if (!wide) return <Sheet open onClose={onClose} wide title={title} footer={footer}>{children}</Sheet>;
  if (inline) {
    return (
      <section className="detail-inline" aria-label={title}>
        <header><h2>{title}</h2><Button variant="ghost" className="icon-btn" aria-label="Đóng" onClick={onClose}>✕</Button></header>
        <div className="dp-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </section>
    );
  }
  return (
    <aside className="detail-panel card" aria-label={title}>
      <header><h2>{title}</h2><Button variant="ghost" className="icon-btn" aria-label="Đóng" onClick={onClose}>✕</Button></header>
      <div className="dp-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </aside>
  );
}

/* ---------------- Tải danh sách theo con trỏ ---------------- */
type Q = Record<string, string | number | boolean | undefined | null>;
/**
 * Tải trang đầu khi `deps` đổi, `loadMore()` nối trang kế (API trả `{ items, nextCursor, ...extra }`).
 * `extra` là phần còn lại của phản hồi trang đầu (vd. `summary`).
 */
export function usePagedList<T = any>(path: string, query: Q, deps: unknown[]) {
  const [rows, setRows] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [extra, setExtra] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const qRef = useRef(query); qRef.current = query;
  useEffect(() => {
    const my = ++seq.current;
    setLoading(true); setError(false);
    get(path, qRef.current)
      .then((r: any) => { if (my !== seq.current) return; setRows(asItems<T>(r)); setNext(r?.nextCursor != null ? String(r.nextCursor) : null); const { items: _i, rows: _r, nextCursor: _n, ...rest } = r ?? {}; setExtra(rest); })
      .catch(() => { if (my === seq.current) { setError(true); setRows([]); setNext(null); } })
      .finally(() => { if (my === seq.current) setLoading(false); });
  }, [path, tick, ...deps]); // eslint-disable-line
  const loadMore = async () => {
    if (!next || loadingMore) return;
    const my = seq.current;
    setLoadingMore(true);
    try {
      const r: any = await get(path, { ...qRef.current, cursor: next });
      if (my !== seq.current) return;
      setRows((x) => [...x, ...asItems<T>(r)]); setNext(r?.nextCursor != null ? String(r.nextCursor) : null);
    } catch { /* toast */ } finally { setLoadingMore(false); }
  };
  const rowsRef = useRef(rows); rowsRef.current = rows;
  /**
   * Làm mới tại chỗ (tự làm mới định kỳ / khi tab hiện lại): tải lại đủ số dòng đang hiện (kể cả phần "Tải thêm", tối đa 200)
   * và GIỮ dữ liệu cũ trong lúc tải — không về khung xương, không mất dòng đang chọn. Lỗi mạng thì im lặng giữ dữ liệu cũ.
   */
  const refresh = () => {
    if (loadingMore) return;
    const my = ++seq.current;
    const q = qRef.current;
    const limit = Math.min(200, Math.max(Number(q.limit) || 50, rowsRef.current.length));
    setLoading(true);
    get(path, { ...q, limit }, { silent: true })
      .then((r: any) => { if (my !== seq.current) return; setRows(asItems<T>(r)); setNext(r?.nextCursor != null ? String(r.nextCursor) : null); const { items: _i, rows: _r, nextCursor: _n, ...rest } = r ?? {}; setExtra(rest); setError(false); })
      .catch(() => { /* giữ dữ liệu cũ */ })
      .finally(() => { if (my === seq.current) setLoading(false); });
  };
  return { rows, loading, loadingMore, hasMore: !!next, nextCursor: next, loadMore, reload: () => setTick((x) => x + 1), refresh, extra, error };
}

/** Theo dõi một media query (vd. "(min-width: 1024px)"). */
export function useMedia(query: string) {
  const sub = (f: () => void) => { const m = window.matchMedia(query); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
  return useSyncExternalStore(sub, () => window.matchMedia(query).matches, () => false);
}

/* ---------------- Khung báo cáo: bộ lọc bên trái (máy tính), dải lọc phía trên (điện thoại) ---------------- */
/** Kiểu hiển thị báo cáo (concept BaoCao): "chart" = biểu đồ + bảng, "table" = chỉ bảng số (gọn để đọc / in). Nhớ theo trình duyệt. */
export type ReportView = "chart" | "table";
const RV_KEY = "hm_rpt_view";
const ReportViewCtx = createContext<ReportView>("chart");
const readView = (): ReportView => { try { return localStorage.getItem(RV_KEY) === "table" ? "table" : "chart"; } catch { return "chart"; } };
/**
 * `views`: hiện công tắc "Kiểu hiển thị: Biểu đồ / Báo cáo" ở đầu cột lọc (chỉ máy tính; điện thoại luôn xem biểu đồ).
 * Biểu đồ trong khung bọc bằng `ReportChart` để ẩn ở kiểu "Báo cáo".
 */
export function ReportShell({ side, children, views }: { side: ReactNode; children: ReactNode; views?: boolean }) {
  const desk = useMedia("(min-width: 1024px)");
  const [view, setViewState] = useState<ReportView>(readView);
  const setView = (v: ReportView) => { setViewState(v); try { localStorage.setItem(RV_KEY, v); } catch { /* bộ nhớ bị chặn */ } };
  const mode: ReportView = views && desk ? view : "chart";
  return (
    <ReportViewCtx.Provider value={mode}>
      <div className={"rpt-shell rpt-view-" + mode}>
        <aside className="rpt-side card flat" aria-label="Bộ lọc báo cáo">
          {views && desk && (
            <ReportSec title="Kiểu hiển thị">
              <div className="seg rpt-viewsw" role="group" aria-label="Kiểu hiển thị">
                <button type="button" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Biểu đồ</button>
                <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Báo cáo</button>
              </div>
            </ReportSec>
          )}
          {side}
        </aside>
        <div className="rpt-main stack">{children}</div>
      </div>
    </ReportViewCtx.Provider>
  );
}
/** Biểu đồ trong ReportShell: ẩn khi người dùng chọn kiểu "Báo cáo"; `table` (nếu có) là bản bảng số thay thế. */
export function ReportChart({ children, table }: { children: ReactNode; table?: ReactNode }) {
  return <>{useContext(ReportViewCtx) === "table" ? table ?? null : children}</>;
}
/** Tiêu đề bản in báo cáo: tên cửa hàng, tên báo cáo (+ mục đang xem), kỳ báo cáo, giờ in (giờ VN). */
export type PrintHead = { title: string; period?: string };
function buildPrintHead({ title, period }: PrintHead): HTMLElement {
  // Đầu trang kiểu A (mẫu in 11/12/2026): logo + tên cửa hàng, tên hộ KD · MST, địa chỉ; tiêu đề giữa trang; kỳ + giờ in
  const p = cachedPrintProfile();
  const el = document.createElement("div");
  el.className = "rpt-printhead";
  const mk = (cls: string, text?: string, parent: HTMLElement = el) => { const d = document.createElement("div"); d.className = cls; if (text != null) d.textContent = text; parent.appendChild(d); return d; };
  const head = mk("pk-head");
  const logo = logoSrc(p);
  if (logo) { const img = document.createElement("img"); img.className = "pk-logo"; img.src = logo; img.alt = ""; head.appendChild(img); }
  const shop = mk("pk-shop", undefined, head);
  const store = p?.name || document.querySelector(".tb-store")?.textContent?.trim() || "Rau Huy Hùng";
  mk("pk-name rph-store", store.toUpperCase(), shop);
  const legal = [p?.legalName, p?.taxCode ? `MST: ${p.taxCode}` : null].filter(Boolean).join(" · ");
  if (legal) mk("", legal, shop);
  if (p?.address) mk("", `Địa chỉ: ${p.address}`, shop);
  const meta = mk("pk-meta", undefined, head);
  mk("rph-time", "In lúc " + fmtDateTime(new Date().toISOString()), meta);
  // mục đang chọn ở cột bộ lọc (vd. "Lãi lỗ", "Theo người bán") nối vào sau tên báo cáo
  const sel = document.querySelector(".rpt-side .rpt-tabs [aria-selected='true']")?.textContent?.trim();
  mk("pk-title rph-title", sel ? `${title} — ${sel}` : title);
  if (period) mk("pk-sub rph-period", period);
  return el;
}
/** In trang báo cáo đang xem bằng hộp in của trình duyệt: CSS @media print ẩn sidebar, thanh trên, cột lọc và các nút; thêm đầu trang (cửa hàng, tên báo cáo, kỳ, giờ in). */
export function printReport(head?: PrintHead) {
  const b = document.body;
  document.querySelectorAll(".rpt-printhead").forEach((e) => e.remove());
  const el = buildPrintHead(head ?? { title: document.title.split(" · ")[0] });
  const main = document.getElementById("main"); main?.insertBefore(el, main.firstChild);
  // lề trang A4 (khổ giấy để người dùng chọn A4 dọc/ngang; không đặt trong app.css để khỏi ảnh hưởng bản in tem cuộn)
  document.getElementById("rpt-printing-page")?.remove();
  const pg = document.createElement("style");
  pg.id = "rpt-printing-page";
  pg.textContent = "@page { margin: 14mm; }";
  document.head.appendChild(pg);
  // ẩn (display:none khi in) mọi khối anh em dọc đường từ #main lên body: thanh bên, thanh trên… để #main chảy tự nhiên và ngắt trang đúng
  const hidden: Element[] = [];
  const anc: Element[] = [];
  for (let n: HTMLElement | null = main; n && n !== b; n = n.parentElement) {
    if (n !== main) { n.classList.add("rpt-print-anc"); anc.push(n); }
    n.parentElement && Array.from(n.parentElement.children).forEach((c) => { if (c !== n && !(c instanceof HTMLStyleElement)) { c.classList.add("rpt-print-hide"); hidden.push(c); } });
  }
  const done = () => { b.classList.remove("rpt-printing"); el.remove(); pg.remove(); hidden.forEach((c) => c.classList.remove("rpt-print-hide")); anc.forEach((c) => c.classList.remove("rpt-print-anc")); };
  b.classList.add("rpt-printing");
  window.addEventListener("afterprint", done, { once: true });
  window.print(); // lớp rpt-printing chỉ có tác dụng trong @media print nên để lại cũng không ảnh hưởng màn hình nếu afterprint không tới
}
export function PrintReportButton({ disabled, title, period }: { disabled?: boolean; title?: string; period?: string }) {
  usePrintProfile(); // tải sẵn đầu trang in
  return <Button size="sm" variant="ghost" disabled={disabled} onClick={() => printReport(title ? { title, period } : undefined)} data-testid="rpt-print">In</Button>;
}
/** Đưa nội dung lên thanh tab của trang (bên phải các tab, vd. ô tìm của Cài đặt). Trang không có thanh tab thì hiện tại chỗ. */
export function TabBarSlot({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setSlot(document.getElementById("tabbar-slot")); setReady(true); }, []);
  if (!ready) return null;
  return slot ? createPortal(children, slot) : <>{children}</>;
}
export function ReportSec({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return <div className={"rpt-sec" + (className ? " " + className : "")} role="group" aria-label={title}><div className="rpt-sec-t" aria-hidden="true">{title}</div>{children}</div>;
}
/** Chọn "mối quan tâm" của báo cáo: danh sách dọc kiểu radio (máy tính), chip cuộn ngang (điện thoại). Vẫn là role=tab. */
export function ReportTabs<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="rpt-tabs" role="tablist" aria-label={label}>
      {options.map((o) => <button key={o.v} type="button" role="tab" aria-selected={value === o.v} onClick={() => onChange(o.v)}><span className="rpt-dot" aria-hidden="true" />{o.label}</button>)}
    </div>
  );
}
