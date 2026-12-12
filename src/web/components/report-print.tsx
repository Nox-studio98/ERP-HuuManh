/**
 * Bản in báo cáo / phiếu dùng chung (Báo cáo cuối ngày, Phiếu bàn giao ca, Phiếu thu/chi): khổ A4 (12/12/2026: bỏ giấy nhiệt 80/58mm).
 * Mẫu in 11/12/2026 ("Kiểu A: đen trắng kẻ ô"): đầu phiếu, chân phiếu theo Cài đặt → In ấn (components/print-kit.tsx).
 * `PrintDoc` luôn nằm trong DOM nhưng ẩn trên màn hình; chỉ hiện khi in (xem `.rpt-doc` trong app.css).
 * `usePrintDoc()` trả `{ print }`: `print()` đặt khổ A4 (@page) rồi gọi window.print().
 */
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";
import { A4Foot, A4Head, Party, Signatures, Words, printElement, setPrintPage, usePrintProfile } from "./print-kit";

export type DocSection = {
  heading?: string;
  /** cặp nhãn – giá trị; phần tử thứ 3 = true để in đậm */
  kv?: [string, ReactNode, boolean?][];
  table?: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[]; /** các cột căn phải (chỉ số) */ right?: number[] };
  note?: ReactNode;
};

export function usePrintDoc() {
  useEffect(() => () => { document.getElementById("pk-page-style")?.remove(); }, []);
  const print = () => {
    // chờ React vẽ xong bản in rồi mới mở hộp thoại in
    setTimeout(() => {
      const el = [...document.querySelectorAll<HTMLElement>('[data-testid="print-doc"]')].pop();
      if (el) printElement(el); else { setPrintPage(); window.print(); }
    }, 60);
  };
  return { print };
}

/** Nút in (khổ A4). */
export function PrintButtons({ print, disabled }: { print: () => void; disabled?: boolean }) {
  return <Button size="sm" variant="soft" disabled={disabled} onClick={() => print()}>In</Button>;
}

export function PrintDoc({ title, meta, docMeta, party, sections, footer, signatures, words, customer }: {
  title: string;
  /** dòng nhỏ dưới tiêu đề (kỳ, giờ in...) */
  meta?: string;
  /** cột phải đầu phiếu ("Số: PT-...", "Ngày: ...") */
  docMeta?: string[];
  party?: { label: string; value: ReactNode; wide?: boolean; bold?: boolean }[];
  sections: DocSection[];
  footer?: ReactNode;
  signatures?: string[];
  /** số tiền đọc thành chữ */
  words?: number;
  /** chứng từ gửi khách: in dòng chân phiếu tuỳ chỉnh */
  customer?: boolean;
}) {
  const p = usePrintProfile();
  // Portal ra body: không bị lệch vị trí khi nằm trong khung chi tiết (position: sticky)
  return createPortal(
    <div className="print-area rpt-doc paper-a4" aria-hidden="true" data-testid="print-doc">
      <A4Head p={p} title={title} meta={docMeta} sub={meta ? [meta] : undefined} />
      {party && <Party items={party} />}
      {sections.map((s, i) => (
        <section key={i} className="rpt-sec">
          {s.heading && <div className="rpt-h">{s.heading}</div>}
          {s.kv?.map(([k, v, b], j) => <div key={j} className={"rpt-kv" + (b ? " b" : "")}><span>{k}</span><span>{v}</span></div>)}
          {s.table && (
            <table className="rpt-table">
              <thead><tr>{s.table.head.map((h, j) => <th key={j} className={s.table!.right?.includes(j) ? "r" : ""}>{h}</th>)}</tr></thead>
              <tbody>{s.table.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className={s.table!.right?.includes(k) ? "r" : ""}>{c}</td>)}</tr>)}</tbody>
              {s.table.foot && <tfoot><tr>{s.table.foot.map((c, k) => <td key={k} className={s.table!.right?.includes(k) ? "r" : ""}>{c}</td>)}</tr></tfoot>}
            </table>
          )}
          {s.note && <div className="rpt-note">{s.note}</div>}
        </section>
      ))}
      {words != null && <Words amount={words} />}
      {footer && <div className="rpt-foot">{footer}</div>}
      {signatures && <Signatures p={p} labels={signatures} />}
      <A4Foot p={p} note={!!customer} />
    </div>,
    document.body,
  );
}
