// Sửa giá bán tay tại quầy (quyền sales.price_edit: chủ, quản lý) và dòng gợi ý giá dưới ô đơn giá:
// "Bảng giá 35,000 · Lần trước 33,000 · Gợi ý từ giá nhập 38,000". Gợi ý từ giá nhập chỉ có khi máy chủ trả (người có prices.view_cost).
// Dùng chung cho giỏ máy tính (PosDesk) và thẻ sửa dòng trên điện thoại (MobileCart). Giá ở đây theo ĐƠN VỊ ĐANG CHỌN của dòng.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { reformat } from "../../money-caret";
import { NUM_LOCALE } from "../../format";

/** Gợi ý từ POST /prices/quote-batch { hints: true } — giá theo đơn vị chính. */
export type PriceHint = { lastPrice?: number; lastDate?: string; costSuggested?: number };
export type HintItem = { key: "list" | "last" | "cost" | "general"; label: string; price: number };

const nf = new Intl.NumberFormat(NUM_LOCALE);
export const vnd0 = (n: number) => nf.format(Math.round(n) || 0);

/** Các mục gợi ý của một dòng, quy theo đơn vị đang chọn (factor = milli đơn vị chính / 1 đơn vị). */
export function hintItems(listPrice: number, hint: PriceHint | undefined, factorMilli: number, listLabel = "Bảng giá", generalPrice?: number): HintItem[] {
  const up = (base: number) => Math.round((base * factorMilli) / 1000);
  const out: HintItem[] = [];
  if (listPrice > 0) out.push({ key: "list", label: listLabel, price: up(listPrice) });
  // Đơn sỉ: giá gợi ý đang thay "Giá chung" → vẫn cho chọn lại giá chung
  if (generalPrice != null && generalPrice > 0 && generalPrice !== listPrice) out.push({ key: "general", label: "Giá chung", price: up(generalPrice) });
  // Đơn sỉ: giá gợi ý đã là "giá lần trước" thì không lặp lại mục "Lần trước" cùng giá
  if (hint?.lastPrice != null && !(listLabel.startsWith("Giá lần trước") && hint.lastPrice === listPrice)) out.push({ key: "last", label: "Lần trước", price: up(hint.lastPrice) });
  if (hint?.costSuggested != null) out.push({ key: "cost", label: "Gợi ý từ giá nhập", price: up(hint.costSuggested) });
  return out;
}

/**
 * Dòng gợi ý giá. Người sửa được giá: mỗi mục là nút "dùng giá này" (mục trùng giá đang bán thì đánh dấu, không bấm).
 * Người không sửa được giá: chỉ là chữ.
 */
export function PriceHintLine({ items, current, canEdit, onUse, className = "pk-hint", testId }: { items: HintItem[]; current: number; canEdit: boolean; onUse: (price: number) => void; className?: string; testId?: string }) {
  if (!items.length) return null;
  return (
    <span className={className} data-testid={testId}>
      {items.map((it, i) => {
        const on = it.price === current;
        const txt = <>{it.label} <b>{vnd0(it.price)}</b></>;
        return (
          <span key={it.key} className="ph-item">
            {i > 0 ? <span className="ph-dot" aria-hidden="true">·</span> : null}
            {canEdit && !on
              ? <button type="button" className="ph-use" title={`Dùng giá ${vnd0(it.price)}`} aria-label={`Dùng giá ${it.label.toLowerCase()} ${vnd0(it.price)}`} onClick={() => onUse(it.price)}>{txt}</button>
              : <span className={on ? "ph-on" : undefined}>{txt}</span>}
          </span>
        );
      })}
    </span>
  );
}

/** Ô đơn giá sửa tay (giỏ máy tính): gõ số, Enter/rời ô thì áp; Esc trả lại giá đang bán. Ô trống = về giá bảng giá. */
export function PriceInput({ value, edited, label, onCommit, className = "pk-pricein" }: { value: number; edited: boolean; label: string; onCommit: (n: number | null) => void; className?: string }) {
  const [txt, setTxt] = useState(vnd0(value));
  const focused = useRef(false);
  const cancel = useRef(false);
  const caretRef = useRef<{ el: HTMLInputElement; caret: number } | null>(null);
  useLayoutEffect(() => { const c = caretRef.current; if (c) { caretRef.current = null; try { c.el.setSelectionRange(c.caret, c.caret); } catch { /* bỏ qua */ } } });
  useEffect(() => { if (!focused.current) setTxt(vnd0(value)); }, [value]);
  const commit = () => {
    const digits = txt.replace(/\D/g, "");
    const n = digits ? Math.min(parseInt(digits.slice(0, 12), 10), 10_000_000_000) : null;
    if (n != null) setTxt(vnd0(n));
    onCommit(n);
  };
  return (
    <input className={className + (edited ? " edited" : "")} inputMode="numeric" autoComplete="off" aria-label={label} title={edited ? "Giá đã sửa tay — xoá trống để về giá bảng giá" : "Sửa đơn giá"}
      value={txt}
      onFocus={(e) => { focused.current = true; e.target.select(); }}
      onChange={(e) => { const el = e.target; const r = reformat(el.value, el.selectionStart ?? el.value.length); caretRef.current = { el, caret: r.caret }; setTxt(r.text); }}
      onBlur={() => { focused.current = false; if (cancel.current) { cancel.current = false; setTxt(vnd0(value)); } else commit(); }}
      onKeyDown={(e) => {
        const el = e.currentTarget, s = el.selectionStart;
        if (s != null && s === el.selectionEnd) {
          if (e.key === "Backspace" && s > 0 && el.value[s - 1] === ",") el.setSelectionRange(s - 1, s - 1);
          else if (e.key === "Delete" && el.value[s] === ",") el.setSelectionRange(s + 1, s + 1);
        }
        if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
        else if (e.key === "Escape") { e.preventDefault(); cancel.current = true; (e.target as HTMLInputElement).blur(); }
      }} />
  );
}
