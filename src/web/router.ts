import { useEffect, useRef, useSyncExternalStore } from "react";
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
window.addEventListener("popstate", notify);
export const usePath = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => location.pathname);
export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  history[replace ? "replaceState" : "pushState"]({}, "", to);
  notify();
  window.scrollTo(0, 0);
}
export const onLink = (e: React.MouseEvent<HTMLAnchorElement>, to: string) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault(); navigate(to);
};
export const useSearch = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => location.search);
/** Đổi query string mà không thêm lịch sử (dùng cho bộ lọc có thể chia sẻ). */
export function setQuery(params: Record<string, string | undefined>) {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(params)) { if (v) q.set(k, v); else q.delete(k); }
  const s = q.toString();
  history.replaceState({}, "", location.pathname + (s ? "?" + s : ""));
}

/**
 * Màn KHÔNG còn bị dựng lại khi chỉ đổi query string (App.tsx đặt key theo path). Màn nào đọc query lúc mở thì dùng hook này
 * để cập nhật state khi query đổi trong lúc màn vẫn mở (link sâu, thông báo, Ctrl+K, nút Back).
 * `apply(q, changed)` chạy khi query khác lần trước (không chạy lần đầu); `changed(k)` = tham số k đổi giá trị —
 * chỉ cập nhật phần đổi để không đè lựa chọn người dùng vừa làm (vd. dòng đang mở) bằng giá trị cũ còn trên URL.
 */
export function useSearchChange(apply: (q: URLSearchParams, changed: (k: string) => boolean) => void) {
  const search = useSearch();
  const prev = useRef(search);
  const fn = useRef(apply);
  fn.current = apply;
  useEffect(() => {
    if (prev.current === search) return;
    const a = new URLSearchParams(prev.current), b = new URLSearchParams(search);
    prev.current = search;
    fn.current(b, (k) => a.get(k) !== b.get(k));
  }, [search]);
}
