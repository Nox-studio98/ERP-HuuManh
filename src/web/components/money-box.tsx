import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { TextInput } from "@astryxdesign/core/TextInput";
import { moneyText, reformat } from "../money-caret";

type Opts = {
  value: number | null | undefined;
  /** Gọi mỗi lần gõ. Với `allowEmpty`, ô trống trả về null. */
  onValue: (n: any) => void;
  allowNegative?: boolean;
  allowEmpty?: boolean;
  min?: number;
  max?: number;
};

/**
 * Logic chung cho ô nhập tiền chia nhóm bằng dấu phẩy NGAY KHI GÕ và giữ vị trí con trỏ.
 * Dùng cho cả `MoneyBox` (Astryx TextInput) lẫn các `<input>` tự viết.
 */
export function useMoneyText({ value, onValue, allowNegative, allowEmpty, min, max }: Opts) {
  const [txt, setTxt] = useState(() => moneyText(value));
  const pending = useRef<{ el: HTMLInputElement; caret: number } | null>(null);
  const norm = value ?? (allowEmpty ? null : 0);
  const parse = (t: string): number | null => {
    const d = t.replace(/\D/g, "");
    if (!d) return allowEmpty && t === "" ? null : 0;
    const n = parseInt(d, 10);
    return t.startsWith("-") ? -n : n;
  };
  // Giá trị từ ngoài đổi (nạp lại, nút gợi ý…) thì lấy chữ theo giá trị; còn khớp thì giữ chữ đang gõ (vd "-").
  const text = parse(txt) === norm ? txt : moneyText(value);

  const apply = () => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    try { if (document.activeElement === p.el) p.el.setSelectionRange(p.caret, p.caret); } catch { /* input không hỗ trợ */ }
  };
  useLayoutEffect(apply);

  const change = (raw: string, el: HTMLInputElement | null) => {
    const caret = el?.selectionStart ?? raw.length;
    let r = reformat(raw, caret, { allowNegative });
    let n: number | null = r.digits ? (r.negative ? -parseInt(r.digits, 10) : parseInt(r.digits, 10)) : r.negative ? 0 : allowEmpty ? null : 0;
    if (n != null && max != null && n > max) { n = max; r = { ...r, text: moneyText(max), caret: moneyText(max).length }; }
    if (n != null && min != null && min < 0 && n < min) { n = min; r = { ...r, text: moneyText(min), caret: moneyText(min).length }; }
    setTxt(r.text);
    if (el) { pending.current = { el, caret: r.caret }; requestAnimationFrame(apply); }
    onValue(n);
  };

  /** Backspace/Delete đứng cạnh dấu phẩy thì bước qua dấu phẩy để xoá luôn chữ số, không kẹt con trỏ. */
  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const s = el.selectionStart, t = el.selectionEnd;
    if (s == null || s !== t) return;
    if (e.key === "Backspace" && s > 0 && el.value[s - 1] === ",") el.setSelectionRange(s - 1, s - 1);
    else if (e.key === "Delete" && el.value[s] === ",") el.setSelectionRange(s + 1, s + 1);
  };

  /** Rời ô: kẹp theo min (nếu ô đang có giá trị) và dọn chữ "-" lẻ. */
  const blur = () => {
    const n = parse(text);
    if (min != null && n != null && text !== "" && n < min) onValue(min);
    else if (text === "-") setTxt("");
  };
  return { text, change, keyDown, blur };
}

export type MoneyBoxProps = {
  label: string;
  value: number | null | undefined;
  onChange: (n: number) => void;
  description?: string;
  status?: { type: "error" | "warning" | "success"; message?: string };
  size?: "sm" | "md" | "lg";
  width?: number | string;
  isDisabled?: boolean;
  isLabelHidden?: boolean;
  hasClear?: boolean;
  onEnter?: () => void;
  placeholder?: string;
  min?: number;
  max?: number;
  allowNegative?: boolean;
  isRequired?: boolean;
  isOptional?: boolean;
  hasAutoFocus?: boolean;
  isReadOnly?: boolean;
  onFocus?: (e: FocusEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  containerClassName?: string;
};
export type MoneyBoxEmptyProps = Omit<MoneyBoxProps, "onChange"> & { allowEmpty: true; onChange: (n: number | null) => void };

/**
 * Ô nhập tiền VND: chia nhóm bằng dấu phẩy ngay khi gõ (1300000 → 1,300,000), giữ con trỏ đúng chỗ.
 * `allowEmpty`: ô trống ↔ null. `allowNegative`: cho gõ "-" đầu. Giá trị luôn là số nguyên.
 */
export function MoneyBox(props: MoneyBoxProps): React.JSX.Element;
export function MoneyBox(props: MoneyBoxEmptyProps): React.JSX.Element;
export function MoneyBox(props: MoneyBoxProps | MoneyBoxEmptyProps): React.JSX.Element {
  const { label, value, onChange, description, status, size, width, isDisabled, isLabelHidden, hasClear, onEnter, placeholder = "0", min, max, allowNegative, isRequired, isOptional, hasAutoFocus, onFocus, onBlur, isReadOnly, containerClassName } = props;
  const allowEmpty = "allowEmpty" in props && props.allowEmpty === true;
  const m = useMoneyText({ value, onValue: onChange, allowNegative, allowEmpty, min, max });
  return (
    <TextInput label={label} isLabelHidden={isLabelHidden} size={size} description={description} placeholder={placeholder} width={width}
      isDisabled={isDisabled} onEnter={onEnter} status={status} hasClear={hasClear} isRequired={isRequired} isOptional={isOptional} isReadOnly={isReadOnly} containerClassName={containerClassName} hasAutoFocus={hasAutoFocus}
      inputMode="numeric" autoComplete="off" value={m.text}
      onChange={(v, e) => m.change(v, e?.target ?? null)} onKeyDown={m.keyDown}
      {...({ onBlur: () => { m.blur(); onBlur?.(); }, onFocus } as object)} />
  );
}

/** `<input>` thường (lớp CSS tự chọn) cho ô tiền chia nhóm bằng dấu phẩy khi gõ — dùng trong các dòng lặp (hook không gọi được trong map). */
export function MoneyRawInput({ value, onValue, min, max, allowNegative, ...rest }: { value: number | null | undefined; onValue: (n: number) => void; min?: number; max?: number; allowNegative?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "inputMode">) {
  const m = useMoneyText({ value, onValue, min, max, allowNegative });
  return <input {...rest} inputMode="numeric" autoComplete="off" value={m.text} onChange={(e) => m.change(e.target.value, e.target)} onKeyDown={(e) => { m.keyDown(e); rest.onKeyDown?.(e); }} onBlur={(e) => { m.blur(); rest.onBlur?.(e); }} />;
}
