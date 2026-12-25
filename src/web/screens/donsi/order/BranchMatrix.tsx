import { memo, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { TextInput } from "@astryxdesign/core/TextInput";
import { sanitizeDecInput, unitLabel } from "../../../format";
import { fold } from "../../../components/sheet-tools";
import { n3 } from "./LinesGrid";
import { tong, linesToSave, type Tab } from "./model";
import { branchShort, matrixRows, parseQty, type MatrixRow } from "./templates";

type Props = {
  /** Các tab đặt theo mẫu (mỗi tab một chi nhánh = một cột). */
  tabs: Tab[];
  /** Mã chi nhánh theo addressId (để hiện "CN01" trên đầu cột). */
  codes: Record<string, string | null | undefined>;
  nho: boolean;
  onQty: (tabKey: string, row: MatrixRow, qty: number) => void;
  /** Bấm đầu cột → mở tab chi tiết của chi nhánh. */
  onOpen: (tabKey: string) => void;
};

const fmt = (q: number) => (q > 0 ? String(q) : "");

/** Di chuyển con trỏ như bảng tính: Enter / ↓ xuống, Shift+Enter / ↑ lên, ← → khi con trỏ ở đầu / cuối ô. Tab đi ngang (mặc định trình duyệt). */
function move(e: KeyboardEvent<HTMLInputElement>) {
  if (e.nativeEvent.isComposing) return;
  const el = e.currentTarget;
  const r = Number(el.dataset.r), c = Number(el.dataset.c);
  let to: [number, number] | null = null;
  if (e.key === "Enter") to = e.shiftKey ? [r - 1, c] : [r + 1, c];
  else if (e.key === "ArrowDown") to = [r + 1, c];
  else if (e.key === "ArrowUp") to = [r - 1, c];
  else if (e.key === "ArrowRight" && el.selectionStart === el.value.length && el.selectionEnd === el.value.length) to = [r, c + 1];
  else if (e.key === "ArrowLeft" && el.selectionStart === 0 && el.selectionEnd === 0) to = [r, c - 1];
  if (!to) return;
  const next = el.closest("table")?.querySelector<HTMLInputElement>(`input[data-r="${to[0]}"][data-c="${to[1]}"]`);
  if (e.key === "Enter" || next) e.preventDefault();
  if (next) { next.focus(); next.select(); }
}

/** Một ô số lượng: giữ chuỗi đang gõ ("1," chưa xong) và chỉ báo lên khi đọc được số. */
const Cell = memo(function Cell({ qty, r, c, label, onQty }: { qty: number; r: number; c: number; label: string; onQty: (q: number) => void }) {
  const [s, setS] = useState(fmt(qty));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setS(fmt(qty)); }, [qty, focus]);
  const bad = parseQty(s) == null;
  return (
    <input className={"ds-mx-in" + (qty > 0 ? " has" : "") + (bad ? " bad" : "")} inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={bad || undefined}
      data-r={r} data-c={c} value={s} placeholder="·"
      onFocus={(e) => { setFocus(true); e.currentTarget.select(); }} onBlur={() => { setFocus(false); }}
      onChange={(e) => { const clean = sanitizeDecInput(e.target.value, true); setS(clean); const q = parseQty(clean); if (q != null) onQty(q); }} onKeyDown={move} />
  );
});

/**
 * Lưới "hàng × chi nhánh" cho đặt theo mẫu: mỗi chi nhánh một cột số lượng, gõ như bảng tính (Tab sang ngang, Enter xuống).
 * Ô trống = không đặt; chi nhánh không có ô nào thì bỏ qua khi lưu. Tab từng chi nhánh vẫn giữ để xem / sửa giá, chiết khấu, ghi chú.
 */
export default function BranchMatrix({ tabs, codes, nho, onQty, onOpen }: Props) {
  const rows = useMemo(() => matrixRows(tabs), [tabs]);
  const [loc, setLoc] = useState("");
  const shown = useMemo(() => { const f = fold(loc.trim()); return f ? rows.filter((r) => fold(`${r.name} ${r.sku ?? ""}`).includes(f)) : rows; }, [rows, loc]);
  // một hàng có thể nằm ở nhiều dòng của cùng chi nhánh (mỗi lần thêm một dòng) → ô lưới hiện tổng
  const qtyOf = useMemo(() => tabs.map((t) => { const m = new Map<number, number>(); for (const l of t.lines) m.set(l.product.id, Math.round(((m.get(l.product.id) ?? 0) + l.qty) * 1000) / 1000); return m; }), [tabs]);
  const totals = useMemo(() => tabs.map((t) => tong(linesToSave(t), t.discount).total), [tabs]);
  const entered = tabs.map((t) => linesToSave(t).length);
  const blank = entered.filter((n) => n === 0).length;
  const all = totals.reduce((s, x) => s + x, 0);
  return (
    <div className="ds-mx">
      <div className="ds-sheet-tools">
        <span className="ds-sheet-filter"><TextInput label="Lọc hàng trong lưới" isLabelHidden startIcon="search" size="sm" value={loc} onChange={setLoc} placeholder="Lọc tên / mã hàng…" hasClear width="100%" /></span>
        <span className="ds-sheet-count" aria-live="polite">
          {rows.length} hàng × {tabs.length} chi nhánh{blank ? <> · <b>{blank}</b> chi nhánh chưa đặt (sẽ bỏ qua)</> : null}
        </span>
      </div>
      <div className="ds-mx-wrap">
        <table className="ds-mx-t" aria-label="Số lượng theo hàng và chi nhánh">
          <thead>
            <tr>
              <th scope="col" className="ds-mx-name">Hàng hoá</th>
              {tabs.map((t) => (
                <th key={t.key} scope="col" className="ds-mx-col">
                  <button type="button" className="ds-mx-head" title={`Mở tab ${t.branch ?? ""}`} onClick={() => onOpen(t.key)}>
                    <b>{branchShort(codes[t.addressId]) || t.branch}</b>
                    <span>{codes[t.addressId] ? t.branch : ""}</span>
                  </button>
                </th>
              ))}
              {nho ? null : <th scope="col" className="ds-mx-sum">Tổng</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const r = rows.indexOf(row);
              const sum = qtyOf.reduce((s, m) => s + (m.get(row.productId) ?? 0), 0);
              return (
                <tr key={row.productId}>
                  <th scope="row" className="ds-mx-name">
                    <span className="n">{row.name}</span>
                    <span className="u">{unitLabel(row.unit)}{row.sku && !nho ? ` · ${row.sku}` : ""}</span>
                  </th>
                  {tabs.map((t, c) => (
                    <td key={t.key} className="ds-mx-col">
                      <Cell qty={qtyOf[c].get(row.productId) ?? 0} r={r} c={c} label={`${row.name} — ${t.branch ?? ""}`} onQty={(q) => onQty(t.key, row, q)} />
                    </td>
                  ))}
                  {nho ? null : <td className="ds-mx-sum">{sum > 0 ? String(Math.round(sum * 1000) / 1000) : "—"}</td>}
                </tr>
              );
            })}
            {!shown.length ? <tr><td colSpan={tabs.length + 2} className="ds-empty">Không có hàng khớp “{loc}”.</td></tr> : null}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="ds-mx-name">Số dòng · tiền</th>
              {tabs.map((t, c) => (
                <td key={t.key} className={"ds-mx-col" + (entered[c] ? "" : " off")}>
                  <span className="k">{entered[c] ? `${entered[c]} dòng` : "bỏ qua"}</span>
                  <span className="v">{entered[c] ? n3(totals[c]) : ""}</span>
                </td>
              ))}
              {nho ? null : <td className="ds-mx-sum"><b>{n3(all)}</b></td>}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
