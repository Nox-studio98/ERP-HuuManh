/**
 * Bản in báo cáo / phiếu dùng chung (Báo cáo cuối ngày, Phiếu bàn giao ca, Phiếu thu/chi): khổ A4 hoặc giấy nhiệt 80/58mm.
 * Mẫu in 11/12/2026 ("Kiểu A: đen trắng kẻ ô"): đầu phiếu, chân phiếu theo Cài đặt → In ấn (components/print-kit.tsx).
 * `PrintDoc` luôn nằm trong DOM nhưng ẩn trên màn hình; chỉ hiện khi in (xem `.rpt-doc` trong app.css).
 * `usePrintDoc()` trả `{ paper, print }`: `print("a4" | "80" | "58")` đặt khổ giấy (@page) rồi gọi window.print().
 */
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";
import { A4Foot, A4Head, Party, Signatures, ThermalHead, Words, printElement, setPrintPage, thermalOf, usePrintProfile, type Paper } from "./print-kit";

export type { Paper } from "./print-kit";
export type DocSection = {
  heading?: string;
  /** cặp nhãn – giá trị; phần tử thứ 3 = true để in đậm */
  kv?: [string, ReactNode, boolean?][];
  table?: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[]; /** các cột căn phải (chỉ số) */ right?: number[] };
  note?: ReactNode;
};

export function usePrintDoc(defaultPaper: Paper = "a4") {
  const [paper, setPaper] = useState<Paper>(defaultPaper);
  useEffect(() => () => { document.getElementById("pk-page-style")?.remove(); }, []);
  const print = (p: Paper) => {
    setPaper(p);
    // chờ React vẽ lại bản in theo khổ mới (giấy nhiệt: đo chiều cao) rồi mới mở hộp thoại in
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-testid="print-doc"].paper-${p}`);
      if (el) printElement(el, p); else { setPrintPage(p); window.print(); }
    }, 60);
  };
  return { paper, print };
}

/** Hai nút in: A4 và giấy nhiệt theo khổ đã chọn ở Cài đặt → In ấn (80 hoặc 58mm). */
export function PrintButtons({ print, disabled }: { print: (p: Paper) => void; disabled?: boolean }) {
  const th = thermalOf(usePrintProfile());
  return (
    <>
      <Button size="sm" variant="soft" disabled={disabled} onClick={() => print("a4")}>In A4</Button>
      <Button size="sm" variant="ghost" disabled={disabled} onClick={() => print(th)}>In {th}mm</Button>
    </>
  );
}

export function PrintDoc({ paper, title, meta, docMeta, party, sections, footer, signatures, words, customer }: {
  paper: Paper; title: string;
  /** dòng nhỏ dưới tiêu đề (kỳ, giờ in...) */
  meta?: string;
  /** A4: cột phải đầu phiếu ("Số: PT-...", "Ngày: ..."); giấy nhiệt: in thành dòng dưới tiêu đề */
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
  const thermal = paper !== "a4";
  // Khổ giấy nhiệt: bỏ ký hiệu ₫ trong bảng cho vừa khổ giấy hẹp
  const cell = (c: ReactNode) => (thermal && typeof c === "string" ? c.replace(/\s*₫/g, "") : c);
  // Portal ra body: không bị lệch vị trí khi nằm trong khung chi tiết (position: sticky)
  return createPortal(
    <div className={"print-area rpt-doc paper-" + paper} aria-hidden="true" data-testid="print-doc">
      {thermal ? (
        <div className="receipt">
          <ThermalHead p={p} title={title} />
          {docMeta?.map((m, i) => <div key={i} className="rc-c">{m}</div>)}
          {meta && <div className="rc-c rc-sub">{meta}</div>}
        </div>
      ) : <A4Head p={p} title={title} meta={docMeta} sub={meta ? [meta] : undefined} />}
      {party && (thermal ? party.map((it, i) => <div key={i} className="rpt-kv"><span>{it.label}</span><span>{it.value}</span></div>) : <Party items={party} />)}
      {sections.map((s, i) => (
        <section key={i} className="rpt-sec">
          {s.heading && <div className="rpt-h">{s.heading}</div>}
          {s.kv?.map(([k, v, b], j) => <div key={j} className={"rpt-kv" + (b ? " b" : "")}><span>{k}</span><span>{v}</span></div>)}
          {s.table && (
            <table className="rpt-table">
              <thead><tr>{s.table.head.map((h, j) => <th key={j} className={s.table!.right?.includes(j) ? "r" : ""}>{h}</th>)}</tr></thead>
              <tbody>{s.table.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className={s.table!.right?.includes(k) ? "r" : ""}>{cell(c)}</td>)}</tr>)}</tbody>
              {s.table.foot && <tfoot><tr>{s.table.foot.map((c, k) => <td key={k} className={s.table!.right?.includes(k) ? "r" : ""}>{cell(c)}</td>)}</tr></tfoot>}
            </table>
          )}
          {s.note && <div className="rpt-note">{s.note}</div>}
        </section>
      ))}
      {words != null && <Words amount={words} thermal={thermal} />}
      {footer && <div className="rpt-foot">{footer}</div>}
      {signatures && <Signatures p={p} labels={signatures} />}
      {thermal ? (customer && p?.footer ? <div className="rpt-thfoot">{p.footer}</div> : null) : <A4Foot p={p} note={!!customer} />}
    </div>,
    document.body,
  );
}
