/**
 * Nhập nhanh cho form tạo mới: Enter để lưu, "Lưu và thêm tiếp" đưa con trỏ về ô đầu.
 *
 *   const [round, setRound] = useState(0);              // tăng sau mỗi lần "Lưu và thêm tiếp"
 *   <EnterToSave onEnter={() => save(false)} focusKey={round}>…các ô…</EnterToSave>
 *
 * Enter chỉ lưu khi con trỏ đứng trong một ô nhập một dòng: không áp cho ô nhiều dòng, nút, ô chọn,
 * ô đang mở danh sách gợi ý (combobox) hay khi bộ gõ tiếng Việt đang ghép chữ; Shift/Ctrl/Alt + Enter để nguyên.
 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

const SKIP_TYPES = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "color", "range"]);

export function isSaveEnter(e: KeyboardEvent): boolean {
  if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.nativeEvent.isComposing) return false;
  const t = e.target as HTMLElement;
  if (!(t instanceof HTMLInputElement) || SKIP_TYPES.has(t.type)) return false;
  if (t.getAttribute("role") === "combobox" || t.getAttribute("aria-expanded") === "true" || t.getAttribute("aria-autocomplete")) return false;
  return true;
}

/** Đưa con trỏ về ô nhập đầu tiên còn bật trong khung. */
export function focusFirstField(root: HTMLElement | null) {
  const el = root?.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])');
  if (!el) return;
  el.focus();
  if (el instanceof HTMLInputElement && el.type !== "checkbox") el.select?.();
}

export function EnterToSave({ onEnter, focusKey = 0, children, className = "stack" }: { onEnter: () => void; /** đổi giá trị (≠ 0) → con trỏ về ô đầu */ focusKey?: number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focusKey) requestAnimationFrame(() => focusFirstField(ref.current)); }, [focusKey]);
  return <div ref={ref} className={className} onKeyDown={(e) => { if (isSaveEnter(e)) { e.preventDefault(); onEnter(); } }}>{children}</div>;
}
