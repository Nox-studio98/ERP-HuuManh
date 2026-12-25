import { Fragment, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { fmtDateTime, parseDec, sanitizeDecInput } from "../format";
import { LoadingBar, SkeletonTable } from "./skeleton";
import { useMoneyText } from "./money-box";

export function Button({ variant = "primary", size, block, loading, className = "", children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "soft" | "ghost" | "danger"; size?: "sm" | "lg"; block?: boolean; loading?: boolean }) {
  const v = variant === "primary" ? "" : variant;
  return (
    <button type="button" {...p} disabled={p.disabled || loading} className={`btn ${v} ${size ?? ""} ${block ? "block" : ""} ${className}`}>
      {loading ? "Đang xử lý…" : children}
    </button>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
      {error && <span className="err" role="alert">{error}</span>}
    </label>
  );
}
export function Input({ label, hint, error, className = "", ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  return <Field label={label} hint={hint} error={error}><input {...p} className={"input " + className} /></Field>;
}
export function Select({ label, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return <Field label={label}><select {...p} className="input">{children}</select></Field>;
}
export function TextArea({ label, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return <Field label={label}><textarea {...p} className="input" /></Field>;
}
/** Ô nhập tiền: hiển thị phân cách nghìn, giá trị số nguyên */
export function MoneyInput({ label, value, onChange, hint, allowEmpty }: { label: string; value: number | null; onChange: (n: any) => void; hint?: string; allowEmpty?: boolean }) {
  const m = useMoneyText({ value, onValue: onChange, allowEmpty });
  return (
    <Field label={label} hint={hint}>
      <input className="input num" inputMode="numeric" autoComplete="off" value={m.text} placeholder="0"
        onChange={(e) => m.change(e.target.value, e.target)} onKeyDown={m.keyDown} />
    </Field>
  );
}
/** Ô nhập số thập phân (kg): chỉ cho nhập chữ số và một dấu thập phân (. hoặc ,). */
export function DecInput({ label, value, onChange, ...p }: { label: string; value: number | ""; onChange: (n: number) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [txt, setTxt] = useState(value === "" ? "" : String(value));
  const last = useRef(value);
  useEffect(() => { if (value !== last.current && parseDec(txt) !== value) setTxt(value === "" ? "" : String(value)); last.current = value; }, [value]); // eslint-disable-line
  return (
    <Field label={label}>
      <input {...p} className="input num" inputMode="decimal" autoComplete="off" value={txt} onChange={(e) => { const clean = sanitizeDecInput(e.target.value, true); setTxt(clean); const n = parseDec(clean); last.current = n; onChange(n); }} />
    </Field>
  );
}

/**
 * Enter ở ô số lượng: chuyển con trỏ xuống ô cùng loại ở dòng dưới (chọn sẵn số để gõ đè).
 * `fields` là danh sách ô theo thứ tự dòng; không còn dòng dưới thì gọi `onLast` (thường là quay về ô tìm hàng).
 */
export function focusNextField(cur: HTMLElement, fields: HTMLInputElement[], onLast?: () => void) {
  const shown = fields.filter((el) => el.getClientRects().length > 0 && !el.disabled);
  const nx = shown[shown.indexOf(cur as HTMLInputElement) + 1];
  if (shown.includes(cur as HTMLInputElement) && nx) { nx.scrollIntoView?.({ block: "nearest" }); nx.focus(); nx.select(); }
  else onLast?.();
}

/**
 * Phím di chuyển trong danh sách gợi ý của ô tìm: ↓/↑ chọn dòng (quay vòng), Enter thêm dòng đang chọn, Esc đóng.
 * Trả về `hi` (dòng đang sáng), `setHi` (đổi khi rê chuột) và `onKeyDown` gắn vào ô tìm. Gõ chữ mới thì về dòng đầu.
 */
export function useListNav<T>(list: T[], q: string, onPick: (x: T) => void, onEscape?: () => void) {
  const [hi, setHi] = useState(0);
  useEffect(() => setHi(0), [q, list.length]);
  const onKeyDown = (e: import("react").KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { onEscape?.(); return; }
    if (!list.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => (h + 1) % list.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h - 1 + list.length) % list.length); }
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onPick(list[Math.min(hi, list.length - 1)]); }
  };
  return { hi: Math.min(hi, Math.max(0, list.length - 1)), setHi, onKeyDown };
}

export function QtyStepper({ value, onChange, step = 1, min = 0, decimal, label, qtyKey, onEnter }: { value: number; onChange: (n: number) => void; step?: number; min?: number; decimal?: boolean; label: string; /** gắn data-qty-key để nơi khác tìm và focus ô */ qtyKey?: string; /** Enter trong ô số lượng */ onEnter?: () => void }) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => { if (parseDec(txt) !== value) setTxt(String(value)); }, [value]); // eslint-disable-line
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return (
    <div className="qty" role="group" aria-label={label}>
      <button type="button" aria-label="Giảm" onClick={() => onChange(Math.max(min, round(value - step)))}>−</button>
      <input aria-label={label} data-qty-key={qtyKey} inputMode={decimal ? "decimal" : "numeric"} autoComplete="off" value={txt}
        onKeyDown={onEnter ? (e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } } : undefined}
        onChange={(e) => { const clean = sanitizeDecInput(e.target.value, !!decimal); setTxt(clean); const v = parseDec(clean); onChange(decimal ? Math.max(min, v) : Math.max(min, Math.floor(v))); }}
        onFocus={(e) => e.target.select()} />
      <button type="button" aria-label="Tăng" onClick={() => onChange(round(value + step))}>+</button>
    </div>
  );
}

export function NumberPad({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const press = (k: string) => {
    if (k === "⌫") return onChange(Math.floor(value / 10));
    onChange(parseInt(String(value || "") + k, 10) || 0);
  };
  return (
    <div className="numpad" role="group" aria-label="Bàn phím số">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0", "⌫"].map((k) => (
        <button key={k} type="button" onClick={() => press(k)} aria-label={k === "⌫" ? "Xoá" : k}>{k}</button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, title, children, footer, wide, portal }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean | "xl" | "a4"; /** render ra document.body (dùng khi mở từ trong khung chi tiết sticky) */ portal?: boolean }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    ref.current?.focus();
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = o; prev?.focus?.(); };
  }, [open]); // eslint-disable-line
  if (!open) return null;
  const node = (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"sheet" + (wide ? " wide" : "") + (wide === "xl" ? " xl" : "") + (wide === "a4" ? " a4" : "")} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
        <header><h2 id={id}>{title}</h2><Button variant="ghost" className="icon-btn" aria-label="Đóng" onClick={onClose}>✕</Button></header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
  return portal && typeof document !== "undefined" ? createPortal(node, document.body) : node;
}

export const Card = ({ title, children, className = "", actions }: { title?: string; children: ReactNode; className?: string; actions?: ReactNode }) => (
  <section className={"card " + className}>
    {(title || actions) && <div className="row between" style={{ marginBottom: 12 }}><h2 style={{ margin: 0 }}>{title}</h2>{actions}</div>}
    {children}
  </section>
);
export const Badge = ({ tone, children }: { tone?: "ok" | "warn" | "danger" | "info"; children: ReactNode }) => <span className={"badge " + (tone ?? "")}>{children}</span>;
export const EmptyState = ({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) => (
  <div className="empty">
    <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 18l16-10 16 10v18l-16 8-16-8z" /><path d="M8 18l16 10 16-10M24 28v16" /></svg>
    <div style={{ fontWeight: 600, color: "var(--text)" }}>{title}</div>
    {hint && <div className="small">{hint}</div>}
    {action && <div style={{ marginTop: 12 }}>{action}</div>}
  </div>
);
export const Spinner = () => <div className="spinner" role="status" aria-label="Đang tải" />;
export const Banner = ({ tone, children }: { tone?: "danger" | "info"; children: ReactNode }) => <div className={"banner " + (tone ?? "")} role="alert">{children}</div>;

export function Segmented<T extends string>({ value, onChange, options, wrap, fit, className }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[]; wrap?: boolean; /** desktop: chỉ rộng vừa nội dung (không kéo giãn hết trang) */ fit?: boolean; className?: string }) {
  return (
    <div className={"seg" + (wrap ? " wrap" : "") + (fit ? " fit" : "") + (className ? " " + className : "")} role="tablist">
      {options.map((o) => <button key={o.v} role="tab" aria-selected={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

export type Col<T> = {
  key: string; label: string; render: (r: T) => ReactNode;
  /** căn phải (số tiền, số lượng) */ right?: boolean; num?: boolean;
  hideMobile?: boolean; hideDesktop?: boolean; title?: boolean;
  /** giá trị dùng để sắp xếp phía client; có thì tiêu đề cột bấm để sắp xếp */ sort?: (r: T) => string | number | null | undefined;
  /** ẩn cột khi màn hình hẹp hơn (px): 1024 | 1280 | 1440 */ hideBelow?: 1024 | 1280 | 1440 | 1600;
};
export type SortState = { key: string; dir: "asc" | "desc" } | null;
const cmp = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "vi", { numeric: true }));

export function DataTable<T>({ cols, rows, rowKey, onRowClick, empty, rowClass, emptyState, defaultSort, selectedKey, hasMore, loadingMore, onLoadMore, pageSize, footer, totalRow, expandedKey, renderExpanded, loading, skeletonRows }: {
  /**
   * đang tải: chưa có dòng nào → bảng khung xương (đúng số cột đang hiện, không chớp "Chưa có dữ liệu");
   * đã có dòng (tải lại / đổi bộ lọc) → giữ dòng cũ + thanh tiến trình mảnh trên mép bảng.
   */
  loading?: boolean; /** số dòng giả khi tải lần đầu (mặc định 6) */ skeletonRows?: number;
  /** dòng đang mở rộng ngay dưới nó (bảng máy tính) */ expandedKey?: string | number | null; renderExpanded?: (r: T) => ReactNode;
  cols: Col<T>[]; rows: T[]; rowKey: (r: T) => string | number; onRowClick?: (r: T) => void; empty?: string; rowClass?: (r: T) => string;
  /** thay cho EmptyState mặc định (vd. có nút hành động) */ emptyState?: ReactNode;
  defaultSort?: SortState;
  /** dòng đang mở ở panel chi tiết (tô nền) */ selectedKey?: string | number | null;
  /** phân trang theo con trỏ: có thêm dữ liệu trên máy chủ → hiện nút "Tải thêm" */ hasMore?: boolean; loadingMore?: boolean; onLoadMore?: () => void;
  /** phân trang phía client: hiện từng đợt N dòng */ pageSize?: number;
  footer?: ReactNode;
  /** hàng tổng cuối bảng (theo key cột); điện thoại hiện thành thẻ "Tổng" cuối danh sách */ totalRow?: Record<string, ReactNode>;
}) {
  const [sort, setSort] = useState<SortState>(defaultSort ?? null);
  const [shown, setShown] = useState(pageSize ?? Infinity);
  useEffect(() => { setShown(pageSize ?? Infinity); }, [pageSize, rows.length === 0]); // eslint-disable-line
  const sorted = useMemo(() => {
    const c = sort ? cols.find((x) => x.key === sort.key) : undefined;
    if (!c?.sort) return rows;
    const f = c.sort, m = sort!.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => m * cmp(f(a), f(b)));
  }, [rows, sort, cols]);
  if (!rows.length) {
    if (loading) return <SkeletonTable cols={cols.filter((c) => !c.hideDesktop).map((c) => ({ key: c.key, label: c.label, right: c.right, num: c.num, hideBelow: c.hideBelow }))} rows={skeletonRows ?? 6} />;
    return <>{emptyState ?? <EmptyState title={empty ?? "Chưa có dữ liệu"} />}</>;
  }
  const view = sorted.slice(0, shown);
  const title = cols.find((c) => c.title) ?? cols[0];
  const toggle = (c: Col<T>) => setSort((s) => (s?.key !== c.key ? { key: c.key, dir: c.right || c.num ? "desc" : "asc" } : s.dir === "asc" ? { key: c.key, dir: "desc" } : s.dir === "desc" && !defaultSort ? null : { key: c.key, dir: "asc" }));
  const rest = sorted.length - view.length;
  const more = rest > 0 || hasMore;
  const cls = (c: Col<T>) => (c.right || c.num ? "right" : "") + (c.num ? " num" : "") + (c.hideBelow ? " hb-" + c.hideBelow : "");
  return (
    <>
      <div className="dt-wrap" aria-busy={loading || undefined}>
        {loading && <LoadingBar />}
        <table className="dt-table">
          <thead>
            <tr>
              {cols.filter((c) => !c.hideDesktop).map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} className={cls(c)} aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}>
                    {c.sort ? <button type="button" className="th-sort" onClick={() => toggle(c)}>{c.label}<span aria-hidden="true" className={"arrow" + (active ? " on" : "")}>{active ? (sort!.dir === "asc" ? "▲" : "▼") : "↕"}</span></button> : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {view.map((r) => (
              <Fragment key={rowKey(r)}>
              <tr className={(onRowClick ? "click " : "") + (selectedKey != null && selectedKey === rowKey(r) ? "sel " : "") + (rowClass?.(r) ?? "")} onClick={() => onRowClick?.(r)} tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={(e) => { if (onRowClick && e.key === "Enter") onRowClick(r); }}>
                {cols.filter((c) => !c.hideDesktop).map((c) => <td key={c.key} className={cls(c)}>{c.render(r)}</td>)}
              </tr>
              {renderExpanded && expandedKey != null && expandedKey === rowKey(r) && <tr className="dt-expand"><td colSpan={cols.filter((c) => !c.hideDesktop).length}>{renderExpanded(r)}</td></tr>}
              </Fragment>
            ))}
          </tbody>
          {totalRow && <tfoot><tr className="dt-total">{cols.filter((c) => !c.hideDesktop).map((c) => <td key={c.key} className={cls(c)}>{totalRow[c.key]}</td>)}</tr></tfoot>}
        </table>
      </div>
      <div className="dt-cards" aria-busy={loading || undefined}>
        {loading && <LoadingBar />}
        {view.map((r) => {
          const inner = (
            <>
              <div className="ttl">{title.render(r)}</div>
              {cols.filter((c) => c !== title && !c.hideMobile).map((c) => <div className="kv" key={c.key}><span>{c.label}</span><span className="num">{c.render(r)}</span></div>)}
            </>
          );
          return onRowClick
            ? <button key={rowKey(r)} className={"dt-card " + (rowClass?.(r) === "bad" ? "warn-card" : rowClass?.(r) === "sel" || rowClass?.(r) === "dim" ? rowClass(r) : "")} aria-pressed={rowClass?.(r) === "sel" ? true : undefined} onClick={() => onRowClick(r)} style={rowClass?.(r) === "bad" ? { background: "var(--warn-soft)" } : undefined}>{inner}</button>
            : <div key={rowKey(r)} className="dt-card" style={rowClass?.(r) === "bad" ? { background: "var(--warn-soft)" } : undefined}>{inner}</div>;
        })}
        {totalRow && !more && (
          <div className="dt-card dt-card-total">
            <div className="ttl">{totalRow[title.key]}</div>
            {cols.filter((c) => c !== title && !c.hideMobile && totalRow[c.key] != null && totalRow[c.key] !== "").map((c) => <div className="kv" key={c.key}><span>{c.label}</span><span className="num">{totalRow[c.key]}</span></div>)}
          </div>
        )}
      </div>
      {(more || footer) && (
        <div className="dt-foot">
          <span className="muted small">{footer}</span>
          {more && <Button variant="ghost" size="sm" loading={loadingMore} onClick={() => (rest > 0 ? setShown((n) => n + (pageSize ?? 50)) : onLoadMore?.())}>Tải thêm</Button>}
        </div>
      )}
    </>
  );
}

export const when = (iso?: string | null) => fmtDateTime(iso);

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>();
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<unknown>();
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then((d) => { if (live) { setData(d); setErr(undefined); } }).catch((e) => { if (live) setErr(e); }).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [...deps, n]); // eslint-disable-line
  return { data, loading, err, reload: () => setN((x) => x + 1), setData };
}
/**
 * Tự làm mới: gọi `fn` mỗi khi tab trình duyệt hiện lại (`visibilitychange`); `everyMs` > 0 thì gọi thêm định kỳ
 * trong lúc tab đang hiện, dừng hẳn khi tab ẩn (không tốn request khi không ai nhìn).
 */
export function useAutoRefresh(fn: () => void, everyMs = 0) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (everyMs > 0 && !t) t = setInterval(() => ref.current(), everyMs); };
    const stop = () => { if (t) { clearInterval(t); t = null; } };
    const onVis = () => { if (document.visibilityState === "visible") { ref.current(); start(); } else stop(); };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVis);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
  }, [everyMs]);
}
export function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/**
 * Bấm/Tab vào ô số của Astryx (NumberInput) → chọn hết nội dung NGAY, gõ là thay thế.
 * NumberInput đổi chữ hiển thị "25.000" → "25000" khi focus (dựng lại nội dung, mất vùng chọn), nên chọn trong
 * microtask: chạy sau khi React vẽ lại xong lượt focus nhưng trước mọi thao tác gõ kế tiếp (kể cả Playwright fill()/type()).
 * Không dùng setTimeout/rAF: chúng có thể chạy SAU khi người dùng đã gõ và chọn lại làm ký tự kế tiếp ghi đè.
 */
export function selectAllOnFocus(e: { currentTarget: HTMLInputElement }) {
  const t = e.currentTarget;
  t.select();
  queueMicrotask(() => { if (document.activeElement === t) t.select(); });
}
