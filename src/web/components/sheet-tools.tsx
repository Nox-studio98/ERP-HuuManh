/**
 * Thành phần dùng chung cho các bảng "Nhập theo bảng" (đơn sỉ, POS bán lẻ): toàn bộ hàng đang bán trong một bảng, gõ số lượng từng dòng.
 * Xem docs/UI-KIT.md mục "Bảng nhập số lượng".
 * - `OnlyEnteredToggle`: nút bật/tắt "Chỉ hiện hàng đã nhập (n)" (Astryx ToggleButton, có aria-pressed).
 * - `GroupFilter`: ô chọn nhóm hàng, lọc tại chỗ (không gọi máy chủ).
 * - `useProgressive`: hiển thị dần (100 dòng đầu, cuộn gần cuối thì thêm) — lọc/tìm vẫn chạy trên toàn bộ dữ liệu.
 * - `fold` / `foldOf`: bỏ dấu tiếng Việt để lọc "rau cai" khớp "Rau cải" (có bộ nhớ đệm theo chuỗi).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { Selector } from "@astryxdesign/core/Selector";

/** Bỏ dấu tiếng Việt, chữ thường. */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
const foldCache = new Map<string, string>();
/** `fold` có bộ nhớ đệm: lọc 3000 dòng mỗi lần gõ không phải chuẩn hoá lại tên. */
export function foldOf(s: string): string {
  let v = foldCache.get(s);
  if (v === undefined) {
    if (foldCache.size > 20000) foldCache.clear();
    v = fold(s);
    foldCache.set(s, v);
  }
  return v;
}

/** Nút lọc "Chỉ hiện hàng đã nhập (n)": bấm để chỉ còn các dòng số lượng > 0, bấm lần nữa để hiện lại tất cả. */
export function OnlyEnteredToggle({ count, isPressed, onChange, size = "sm" }: { count: number; isPressed: boolean; onChange: (v: boolean) => void; size?: "sm" | "md" }) {
  return (
    <span className="only-entered">
    <ToggleButton label={`Chỉ hiện hàng đã nhập (${count})`} size={size} isPressed={isPressed} onPressedChange={(v) => onChange(v)}
      tooltip={isPressed ? "Bấm để hiện lại tất cả hàng" : "Ẩn các dòng số lượng 0"} data-testid="only-entered">
      {`Chỉ hiện hàng đã nhập (${count})`}
    </ToggleButton>
    </span>
  );
}

export type SheetGroup = { id: number; name: string };
/** Danh sách nhóm hàng (giữ thứ tự xuất hiện) từ các dòng bảng; dòng chưa có nhóm gom vào "Chưa phân nhóm" (id 0). */
export function groupsOf<T>(rows: T[], get: (r: T) => { groupId: number | null | undefined; groupName: string | null | undefined }): SheetGroup[] {
  const m = new Map<number, string>();
  for (const r of rows) { const g = get(r); const id = g.groupId ?? 0; if (!m.has(id)) m.set(id, id ? g.groupName ?? `Nhóm ${id}` : "Chưa phân nhóm"); }
  return [...m].map(([id, name]) => ({ id, name }));
}

/** Ô chọn nhóm hàng ("" = tất cả nhóm). Ẩn khi chỉ có một nhóm. */
export function GroupFilter({ groups, value, onChange, width = 200 }: { groups: SheetGroup[]; value: string; onChange: (v: string) => void; width?: number | string }) {
  const opts = useMemo(() => [{ value: "", label: "Tất cả nhóm hàng" }, ...groups.map((g) => ({ value: String(g.id), label: g.name }))], [groups]);
  if (groups.length < 2) return null;
  return <Selector label="Nhóm hàng" isLabelHidden size="sm" value={value} onChange={(v) => onChange(v ?? "")} options={opts} width={width} hasSearch={groups.length > 8} searchPlaceholder="Tìm nhóm…" />;
}

/** Phần tử cuộn gần nhất (overflow-y auto/scroll) — gốc quan sát cho IntersectionObserver; không có thì là khung nhìn. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

export const SHEET_PAGE = 100;
/**
 * Hiển thị dần một danh sách dài: trả `count` (số dòng nên vẽ) và `more(tag)` (ô "Hiện thêm" đặt cuối danh sách — tự bấm khi cuộn tới gần).
 * `resetKey` đổi (lọc, đổi khách…) → về lại trang đầu. `atLeast`: vẽ tối thiểu tới dòng này (đưa con trỏ tới dòng nằm xa).
 */
export function useProgressive(total: number, resetKey: unknown, atLeast = 0) {
  const [limit, setLimit] = useState(SHEET_PAGE);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setLimit(SHEET_PAGE); }, [resetKey]);
  const count = Math.min(total, Math.max(limit, atLeast));
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || count >= total || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setLimit((l) => Math.max(l, count) + SHEET_PAGE); }, { root: scrollParent(el), rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [count, total]);
  const left = total - count;
  const more = (tag: "li" | "div" = "div"): ReactNode => {
    if (left <= 0) return null;
    const btn = <button type="button" className="sheet-more" onClick={() => setLimit(Math.max(limit, count) + SHEET_PAGE)}>Hiện thêm {Math.min(SHEET_PAGE, left)} dòng (còn {left})</button>;
    return tag === "li"
      ? <li className="sheet-more-row" ref={(e) => { ref.current = e; }}>{btn}</li>
      : <div className="sheet-more-row" ref={(e) => { ref.current = e; }}>{btn}</div>;
  };
  return { count, more };
}
