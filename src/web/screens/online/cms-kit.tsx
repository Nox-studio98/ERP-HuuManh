import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button } from "../../components/ui";
import "./cms.css";

/** Thanh "Có N thay đổi chưa lưu · Hoàn tác · Lưu" (dùng lại kiểu .set-bar của màn Cài đặt). */
export function DirtyBar({ count, onUndo, onSave, saving, label = "Lưu thay đổi" }: { count: number; onUndo: () => void; onSave: () => void; saving?: boolean; label?: string }) {
  if (count <= 0) return null;
  return (
    <div className="set-bar" role="region" aria-label="Thay đổi chưa lưu" data-testid="cms-dirty">
      <span>Có <b>{count}</b> thay đổi chưa lưu</span>
      <Button variant="ghost" size="sm" onClick={onUndo} disabled={saving}>Hoàn tác</Button>
      <Button onClick={onSave} loading={saving} data-testid="cms-save">{label}</Button>
    </div>
  );
}

/** Công tắc bật/tắt dạng switch (vùng bấm ≥ 44px). */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="cms-sw" onClick={() => onChange(!checked)}>
      <span className="cms-sw-track"><span className="cms-sw-dot" /></span>
    </button>
  );
}

export const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
};

/**
 * Kéo thả đổi thứ tự bằng chuột (HTML5 drag): chỉ hàng đang cầm "tay nắm" mới kéo được, để ô nhập chữ trong hàng vẫn bôi chọn bình thường.
 * Trên cảm ứng dùng nút lên/xuống (MoveButtons).
 */
export function useDragSort(onMove: (from: number, to: number) => void) {
  const [armed, setArmed] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const from = useRef<number | null>(null);
  const reset = () => { from.current = null; setArmed(null); setOver(null); };
  return {
    over,
    rowProps: (i: number) => ({
      draggable: armed === i,
      onDragStart: (e: DragEvent) => { from.current = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); },
      onDragOver: (e: DragEvent) => { if (from.current != null) { e.preventDefault(); setOver(i); } },
      onDrop: (e: DragEvent) => { e.preventDefault(); const f = from.current; reset(); if (f != null && f !== i) onMove(f, i); },
      onDragEnd: reset,
    }),
    handleProps: (i: number) => ({ onMouseDown: () => setArmed(i), onMouseUp: () => setArmed(null) }),
  };
}

export function Handle({ label = "Kéo để đổi thứ tự", ...p }: { label?: string; onMouseDown?: () => void; onMouseUp?: () => void }) {
  return (
    <span className="cms-handle" title={label} aria-label={label} role="img" {...p}>
      <svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor" aria-hidden="true">{[3, 10, 17].map((y) => [3, 11].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" />))}</svg>
    </span>
  );
}

export function MoveButtons({ i, n, onMove, what }: { i: number; n: number; onMove: (from: number, to: number) => void; what: string }) {
  return (
    <span className="cms-move">
      <button type="button" className="cms-mv" aria-label={`Chuyển ${what} lên`} disabled={i === 0} onClick={() => onMove(i, i - 1)}>↑</button>
      <button type="button" className="cms-mv" aria-label={`Chuyển ${what} xuống`} disabled={i === n - 1} onClick={() => onMove(i, i + 1)}>↓</button>
    </span>
  );
}

export function Section({ title, hint, children, aside }: { title: string; hint?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="card cms-sec">
      <div className="row between wrap"><h2>{title}</h2>{aside}</div>
      {hint && <p className="hint cms-sec-hint">{hint}</p>}
      <div className="stack">{children}</div>
    </section>
  );
}

/** Đường dẫn xem trang trên website (chỉ khi ERP chạy ở app.<tên miền>; chạy thử nội bộ thì không biết địa chỉ website). */
export function siteUrl(path: string): string | null {
  const h = typeof location === "undefined" ? "" : location.hostname;
  return h.startsWith("app.") ? `https://${h.slice(4)}${path}` : null;
}
