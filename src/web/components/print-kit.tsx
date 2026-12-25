/**
 * Khung in dùng chung trên trình duyệt ("Kiểu A: đen trắng kẻ ô").
 *  - Thông tin đầu/chân phiếu lấy từ GET /print/profile (Cài đặt → In ấn + nhóm Online/website), tải một lần mỗi phiên.
 *  - Mọi mẫu in đều khổ A4 (bỏ hẳn giấy nhiệt 80/58mm).
 *  - `printPaper(el?)` đặt @page A4 rồi mở hộp thoại in đúng một khối.
 * Bản in PDF phía máy chủ dùng cùng bố cục: src/worker/services/pdf-kit.ts.
 */
import type { ReactNode, Ref } from "react";
import "../styles/print-kit.css";
import { get } from "../api";
import { useAsync } from "./ui";
import { QrImage } from "./QrImage";
import { amountInWords } from "../../worker/lib/doc-so";

export type Paper = "a4";
export interface PrintProfile {
  name: string;
  legalName: string | null;
  taxCode: string | null;
  address: string | null;
  phone: string | null;
  tagline?: string | null;
  footer: string | null;
  showSignatures: boolean;
  bank: { bankName: string | null; bin: string; account: string; accountName: string | null } | null;
  hasLogo: boolean;
}

let cache: Promise<PrintProfile | null> | null = null;
let last: PrintProfile | null = null;
let logoVer = 0;
export const loadPrintProfile = () =>
  (cache ??= (get("/print/profile", undefined, { silent: true }) as Promise<PrintProfile>).then((p) => (last = p)).catch(() => { cache = null; return null; }));
/** Thông tin in đã tải (đồng bộ; null nếu chưa tải xong). */
export const cachedPrintProfile = () => last;
/** Gọi sau khi sửa Cài đặt in / đổi logo để bản in lấy thông tin mới. */
export function invalidatePrintProfile() { cache = null; logoVer++; }
export function usePrintProfile(): PrintProfile | null {
  return useAsync(loadPrintProfile, []).data ?? null;
}
export const logoSrc = (p: PrintProfile | null) => (p?.hasLogo ? `/api/v1/print/logo?v=${logoVer}` : null);

const PAGE_STYLE_ID = "pk-page-style";
/** Đặt khổ giấy A4 cho lần in tới (@page). */
export function setPrintPage() {
  let st = document.getElementById(PAGE_STYLE_ID) as HTMLStyleElement | null;
  if (!st) { st = document.createElement("style"); st.id = PAGE_STYLE_ID; document.head.appendChild(st); }
  st.textContent = "@page { size: A4; margin: 12mm 12mm 14mm; }";
}
/**
 * In đúng một khối: sao khối in ra thẳng <body> (#pk-print-root) và tắt mọi phần khác của ứng dụng khi in
 * (khối nằm trong khung chi tiết có định vị thì bị lệch khỏi trang; phần ứng dụng bị ẩn vẫn chiếm chỗ → thêm trang trắng).
 */
export function printElement(el: HTMLElement) {
  document.getElementById("pk-print-root")?.remove();
  setPrintPage();
  const root = document.createElement("div");
  root.id = "pk-print-root";
  root.appendChild(el.cloneNode(true));
  document.body.appendChild(root);
  document.body.classList.add("pk-print-solo");
  const done = () => { root.remove(); document.body.classList.remove("pk-print-solo"); };
  window.addEventListener("afterprint", done, { once: true });
  window.print();
}
/** Khối in A4 đang hiển thị (khối cuối cùng trong trang). */
const findPrintArea = () => [...document.querySelectorAll<HTMLElement>(".print-area.rpt-doc, .print-area.slip, .print-area.pk-sheet")].pop();
/** Đặt khổ A4 rồi mở hộp thoại in khối `el` (mặc định khối in cuối cùng); chờ React vẽ lại bản in. */
export function printPaper(el?: HTMLElement | null) {
  setTimeout(() => {
    const t = el ?? findPrintArea();
    if (t) printElement(t);
    else { setPrintPage(); window.print(); }
  }, 60);
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Tờ A4 hiển thị trên màn hình như bản xem trước (nền trắng, bóng nhẹ, rộng tối đa 794px, co theo màn) và là khối in.
 * Bấm in: `printPaper(ref.current)`.
 */
export function A4Sheet({ elRef, label, testid, children }: { elRef?: Ref<HTMLDivElement>; label: string; testid?: string; children: ReactNode }) {
  return (
    <div className="pk-sheetwrap">
      <div ref={elRef} className="print-area pk-doc pk-sheet" aria-label={label} data-testid={testid}>{children}</div>
    </div>
  );
}

/** Đầu phiếu A4: logo + thông tin cửa hàng (tên, hộ KD · MST, địa chỉ, SĐT, khẩu hiệu); tiêu đề giữa trang + mã phiếu ngay dưới. */
export function A4Head({ p, meta, title, code, codeTestId, sub }: { p: PrintProfile | null; meta?: ReactNode[]; title: string; code?: ReactNode; codeTestId?: string; sub?: ReactNode[] }) {
  const logo = logoSrc(p);
  const legal = [p?.legalName, p?.taxCode ? `MST: ${p.taxCode}` : null].filter(Boolean).join(" · ");
  return (
    <>
      <div className="pk-head">
        {logo && <img className="pk-logo" src={logo} alt="" />}
        <div className="pk-shop">
          <div className="pk-name">{(p?.name ?? "Rau Huy Hùng").toUpperCase()}</div>
          {legal && <div>{legal}</div>}
          {p?.address && <div>Địa chỉ: {p.address}</div>}
          {p?.phone && <div className="pk-phone">Số điện thoại: <b>{p.phone}</b></div>}
          {p?.tagline && <div className="pk-tagline">{p.tagline}</div>}
        </div>
        {meta?.length ? <div className="pk-meta">{meta.map((m, i) => <div key={i} className={i === 0 ? "b" : ""}>{m}</div>)}</div> : null}
      </div>
      <div className="pk-title">{title}</div>
      {code != null && <div className="pk-code-sub">Mã phiếu: <b data-testid={codeTestId}>{code}</b></div>}
      {sub?.map((s, i) => <div key={i} className="pk-sub">{s}</div>)}
    </>
  );
}

/** Thông tin đối tác A4: "Nhãn: giá trị" xếp 2 cột; `wide` chiếm cả dòng. `boxed`: đóng khung có tiêu đề mục (mẫu mới). */
export function Party({ items, boxed, heading, warn }: { items: { label: string; value: ReactNode; wide?: boolean; bold?: boolean }[]; boxed?: boolean; heading?: string; warn?: ReactNode }) {
  const grid = (
    <div className="pk-party">
      {items.map((it, i) => <div key={i} className={it.wide ? "w" : ""}><span className="lb">{it.label}:</span> {it.bold ? <b>{it.value}</b> : it.value}</div>)}
    </div>
  );
  if (!boxed) return grid;
  return (
    <div className="pk-box">
      {heading ? <div className="pk-box-hd">{heading}</div> : null}
      {grid}
      {warn ? <div className="pk-box-warn">{warn}</div> : null}
    </div>
  );
}

export interface DocInfoItem { label: string; value: ReactNode; center?: boolean }
/** Thanh thông tin phiếu 4 ô ngang (Mã phiếu · Ngày giao · Tổng số mặt hàng · Tổng số lượng). */
export function DocInfoBar({ items }: { items: DocInfoItem[] }) {
  if (!items.length) return null;
  return (
    <div className="pk-docinfo" style={items.length === 4 ? undefined : { gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map((it, i) => (
        <div key={i} className={"pk-di-cell" + (it.center ? " c" : "")}>
          <span className="pk-di-lb">{it.label}</span>
          <span className="pk-di-val">{it.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Words({ amount, label = "Bằng chữ" }: { amount: number; label?: string }) {
  return <div className="pk-words"><b>{label}:</b> {amountInWords(amount)}.</div>;
}

/** Một dòng hàng của bảng hàng A4. `qty` là số theo đơn vị `unit` (đã chia 1000). */
export interface A4Line { name: ReactNode; note?: ReactNode; unit?: string; qty: ReactNode; price?: number | null; amount?: number | null; vat?: string | null }
/**
 * Bảng hàng A4 kẻ ô: STT | Tên hàng | ĐVT | Số lượng | Đơn giá | (Thuế) | Thành tiền | (Ghi chú).
 * `prices = false` (phiếu giao): chỉ STT | Tên hàng | ĐVT | Số lượng | (Ghi chú).
 * `totalRow`: dòng TỔNG CỘNG cuối bảng gộp 3 cột đầu + tổng số lượng + tổng thành tiền.
 */
export function A4Lines({ lines, prices = true, vat = false, showNoteCol = false, totalRow, rowTestId }: {
  lines: A4Line[];
  prices?: boolean;
  vat?: boolean;
  showNoteCol?: boolean;
  totalRow?: { label: ReactNode; qty?: ReactNode; amount?: number | null };
  rowTestId?: string;
}) {
  return (
    <div className="pk-tblwrap">
      <table className="pk-table pk-lines">
        <thead><tr>
          <th style={{ width: "6%" }}>STT</th>
          <th>Tên hàng</th>
          <th style={{ width: "8%" }}>ĐVT</th>
          <th style={{ width: "10%" }}>{vat ? "SL" : "Số lượng"}</th>
          {prices && <th style={{ width: "13%" }}>Đơn giá</th>}
          {prices && vat && <th style={{ width: "8%" }}>Thuế</th>}
          {prices && <th style={{ width: "15%" }}>Thành tiền</th>}
          {showNoteCol && <th style={{ width: "14%" }}>Ghi chú</th>}
        </tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i} data-testid={rowTestId}>
            <td className="c">{i + 1}</td>
            <td>{l.name}{!showNoteCol && l.note ? <div className="pk-lnote">{l.note}</div> : null}</td>
            <td className="c">{l.unit ?? ""}</td>
            <td className="r">{l.qty}</td>
            {prices && <td className="r">{l.price != null ? fmt(l.price) : ""}</td>}
            {prices && vat && <td className="c">{l.vat ?? ""}</td>}
            {prices && <td className="r">{l.amount != null ? fmt(l.amount) : ""}</td>}
            {showNoteCol && <td>{l.note ?? ""}</td>}
          </tr>
        ))}</tbody>
        {totalRow && (
          <tfoot>
            <tr>
              <td colSpan={3} className="c">{totalRow.label}</td>
              <td className="r">{totalRow.qty ?? ""}</td>
              {prices && <td />}
              {prices && vat && <td />}
              {prices && <td className="r">{totalRow.amount != null ? fmt(totalRow.amount) : ""}</td>}
              {showNoteCol && <td />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Một dòng ở bảng tổng: `sign` in "+"/"-" trước số; `strong` tô đậm nền xám; `sub` chữ nhỏ (dòng "trong đó"). */
export interface TotRow { label: ReactNode; amount: number; sign?: "+" | "-"; strong?: boolean; sub?: boolean; text?: string; testid?: string }
/** Bảng tổng tiền kẻ ô (cột phải của khối thanh toán). `text` thay số (vd ngày hạn trả). */
export function TotTable({ rows }: { rows: TotRow[] }) {
  return (
    <table className="pk-tot"><tbody>
      {rows.map((r, i) => (
        <tr key={i} className={r.strong ? "g" : r.sub ? "s" : ""} data-testid={r.testid}>
          <td>{r.label}</td><td className="r">{r.text ?? `${r.sign && r.amount ? r.sign : ""}${fmt(r.amount)}`}</td>
        </tr>
      ))}
    </tbody></table>
  );
}

/** Ô ký tên (ẩn khi tắt "In ô ký tên" ở Cài đặt → In ấn). */
export function Signatures({ p, labels }: { p: PrintProfile | null; labels: string[] }) {
  if (p && !p.showSignatures) return null;
  return (
    <div className="pk-sign" style={{ gridTemplateColumns: `repeat(${labels.length}, 1fr)` }}>
      {labels.map((l) => <div key={l}><b>{l}</b><span>(Ký, ghi rõ họ tên)</span></div>)}
    </div>
  );
}

/** Dòng ngân hàng / số tài khoản cạnh mã QR (chỉ khi bật "In số tài khoản"). */
export function BankLines({ p }: { p: PrintProfile | null }) {
  if (!p?.bank) return null;
  return (
    <>
      {p.bank.bankName && <div>Ngân hàng: {p.bank.bankName}</div>}
      <div>STK: <b>{p.bank.account}</b></div>
      {p.bank.accountName && <div>Chủ TK: {p.bank.accountName}</div>}
    </>
  );
}

/** Khối thanh toán A4: ô QR nét đứt bên trái + bảng tổng tiền bên phải (dòng cuối đậm). */
export function PayBlock({ p, totals, qr }: { p: PrintProfile | null; totals: [string, number][]; qr?: { payload: string; content?: string; amount?: number } | null }) {
  return (
    <div className="pk-pay">
      {qr ? (
        <div className="pk-qr">
          <QrImage value={qr.payload} size={96} label="Mã QR chuyển khoản" />
          <div>
            <b>Quét mã để chuyển khoản</b>
            <BankLines p={p} />
            {qr.content && <div>Nội dung: {qr.content}</div>}
            {qr.amount != null && <div>Số tiền: {fmt(qr.amount)} đ</div>}
          </div>
        </div>
      ) : <div />}
      <table className="pk-tot"><tbody>
        {totals.map(([l, v], i) => <tr key={i} className={i === totals.length - 1 && totals.length > 1 ? "g" : ""}><td>{l}</td><td className="r">{fmt(v)}</td></tr>)}
      </tbody></table>
    </div>
  );
}

/** Chân phiếu A4: dòng chân phiếu tuỳ chỉnh (đã ẩn thời gian in theo góp ý khách hàng). */
export function A4Foot({ p, note = true, right }: { p: PrintProfile | null; note?: boolean; right?: ReactNode }) {
  const left = note ? p?.footer ?? "" : "";
  if (!left && !right) return null;
  return <div className="pk-foot"><span>{left}</span><span>{right ?? ""}</span></div>;
}

// ------------------------------------------------------------------ in A4 ở cửa sổ riêng (phiếu soạn, phiếu giao từ màn Soạn & giao)
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
/** Ô bảng: chuỗi thường được thoát HTML; `{ html }` chèn nguyên (chỉ dùng cho nội dung tự dựng, đã thoát). */
export type Cell = string | number | null | undefined | { html: string };
const cellHtml = (c: Cell) => (c && typeof c === "object" ? c.html : esc(c));
export const htmlBreak = (parts: string[]) => ({ html: parts.map(esc).join("<br>") });

const A4_CSS = `@page{size:A4;margin:12mm 12mm 14mm}*{box-sizing:border-box}body{font:10pt/1.4 "Be Vietnam Pro",system-ui,sans-serif;color:#000;margin:0;font-variant-numeric:tabular-nums}
.pk-head{display:flex;align-items:flex-start;gap:10px;padding-bottom:6px;border-bottom:1.6px solid #000;font-size:8.5pt;line-height:1.35}.pk-logo{max-height:17mm;max-width:34mm;object-fit:contain;filter:grayscale(1)}
.pk-shop{flex:1;min-width:0}.pk-name{font-size:13pt;font-weight:700}.pk-phone{color:#000}.pk-phone b{font-weight:700}.pk-tagline{font-style:italic;color:#222}.pk-meta{text-align:right;font-size:9pt;white-space:nowrap}.pk-meta .b{font-weight:700;font-size:10pt}
.pk-title{text-align:center;font-size:16pt;font-weight:700;margin:12px 0 2px;text-transform:uppercase}.pk-code-sub{text-align:center;font-size:10pt;color:#111;margin-top:2px}.pk-sub{text-align:center;font-size:8.5pt;color:#444;margin-top:2px}
.pk-box{border:1px solid #000;padding:7px 10px;margin:10px 0 8px;break-inside:avoid}.pk-box-hd{font-size:7.8pt;font-weight:700;text-transform:uppercase;letter-spacing:.35px;color:#333;margin-bottom:4px;padding-bottom:3px;border-bottom:1px dashed #999}.pk-box-warn{margin-top:5px;padding-top:4px;border-top:1px dotted #999;font-weight:700;font-size:9pt}
.pk-party{display:grid;grid-template-columns:1fr 1fr;gap:2px 16px;margin:10px 0 8px}.pk-box .pk-party{margin:0;font-size:9.5pt}.pk-party .w{grid-column:1/-1}.pk-party .lb{color:#444}.pk-note{font-weight:700;margin:4px 0}
.pk-docinfo{display:grid;grid-template-columns:1.35fr 1.1fr 0.85fr 0.85fr;border:1px solid #000;margin:0 0 8px;background:#f5f5f5;break-inside:avoid}.pk-di-cell{padding:5px 8px;border-right:1px solid #000;display:flex;flex-direction:column;gap:1px}.pk-di-cell:last-child{border-right:0}.pk-di-lb{font-size:7.2pt;color:#444;text-transform:uppercase}.pk-di-val{font-size:9.5pt;font-weight:700;color:#000}.pk-di-cell.c{text-align:center}
table{width:100%;border-collapse:collapse;font-size:9.5pt;margin:4px 0 8px}th{border:1px solid #000;background:#e6e6e6;padding:4px 5px;text-align:center}td{border:1px solid #000;padding:4px 5px;vertical-align:top}
.r{text-align:right;white-space:nowrap}.c{text-align:center}tr.g td{background:#f3f3f3;font-weight:700}tfoot td{background:#efefef;font-weight:700}thead{display:table-header-group}tr{break-inside:avoid}
.pk-tot{width:44%;margin-left:auto;break-inside:avoid}.pk-tot td{padding:3px 6px}.pk-tot tr:last-child td{background:#e6e6e6;font-weight:700}
.pk-vatnote{text-align:right;font-size:8pt;color:#444;margin:-6px 0 6px}.pk-words{margin:6px 0}.pk-sign{display:grid;gap:8px;text-align:center;margin-top:14px;min-height:30mm;break-inside:avoid}.pk-sign div{display:flex;flex-direction:column;gap:2px}.pk-sign span{font-size:8pt;color:#444}
.pk-foot{display:flex;justify-content:space-between;gap:12px;margin-top:16px;padding-top:4px;border-top:1px solid #999;font-size:7.5pt;color:#444}`;

/**
 * Mở cửa sổ in một chứng từ A4 kiểu A (đầu phiếu theo Cài đặt in, ẩn thời gian in). Gọi ngay trong sự kiện bấm nút (tránh bị chặn cửa sổ).
 * Mọi chuỗi được thoát HTML; ô dạng `{ html }` chèn nguyên.
 */
export function printA4Window(o: {
  title: string;
  code?: string;
  meta?: string[];
  sub?: string[];
  party?: { label: string; value: string; wide?: boolean; bold?: boolean }[];
  partyBox?: { heading?: string; items: { label: string; value: string; wide?: boolean; bold?: boolean }[]; warn?: string | null };
  docInfo?: { label: string; value: string; center?: boolean }[];
  notes?: string[];
  cols: { h: string; align?: "r" | "c"; w?: string }[];
  rows: (Cell[] | { group: string })[];
  foot?: Cell[];
  footMerged?: { mergeCols: number; label: string; cells: Cell[] };
  totals?: [string, number][];
  /** Ghi chú nhỏ dưới ô tổng, vd "(Tổng cộng đã bao gồm thuế GTGT)". */
  vatNote?: string;
  words?: number;
  after?: string[];
  signatures?: string[];
  customer?: boolean;
}): boolean {
  const w = window.open("", "_blank", "width=860,height=960");
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(o.title)}</title></head><body>Đang chuẩn bị bản in…</body></html>`);
  void loadPrintProfile().then((p) => {
    const logo = p?.hasLogo ? `${location.origin}/api/v1/print/logo?v=${logoVer}` : null;
    const legal = [p?.legalName, p?.taxCode ? `MST: ${p.taxCode}` : null].filter(Boolean).join(" · ");
    const showSign = o.signatures?.length && (!p || p.showSignatures);
    const renderPartyItems = (items: { label: string; value: string; wide?: boolean; bold?: boolean }[]) =>
      `<div class="pk-party">${items.map((it) => `<div${it.wide ? ' class="w"' : ""}><span class="lb">${esc(it.label)}:</span> ${it.bold ? `<b>${esc(it.value)}</b>` : esc(it.value)}</div>`).join("")}</div>`;
    const partyHtml = o.partyBox
      ? `<div class="pk-box">${o.partyBox.heading ? `<div class="pk-box-hd">${esc(o.partyBox.heading)}</div>` : ""}${renderPartyItems(o.partyBox.items)}${o.partyBox.warn ? `<div class="pk-box-warn">${esc(o.partyBox.warn)}</div>` : ""}</div>`
      : o.party?.length
        ? renderPartyItems(o.party)
        : "";
    const docInfoHtml = o.docInfo?.length
      ? `<div class="pk-docinfo"${o.docInfo.length === 4 ? "" : ` style="grid-template-columns:repeat(${o.docInfo.length},1fr)"`}>${o.docInfo.map((it) => `<div class="pk-di-cell${it.center ? " c" : ""}"><span class="pk-di-lb">${esc(it.label)}</span><span class="pk-di-val">${esc(it.value)}</span></div>`).join("")}</div>`
      : "";
    const tfootHtml = o.footMerged
      ? `<tfoot><tr><td colspan="${o.footMerged.mergeCols}" class="c">${esc(o.footMerged.label)}</td>${o.footMerged.cells.map((c, idx) => {
          const al = o.cols[o.footMerged!.mergeCols + idx]?.align;
          return `<td${al ? ` class="${al}"` : ""}>${cellHtml(c)}</td>`;
        }).join("")}</tr></tfoot>`
      : o.foot
        ? `<tfoot><tr>${o.foot.map((c, i) => `<td${o.cols[i]?.align ? ` class="${o.cols[i].align}"` : ""}>${cellHtml(c)}</td>`).join("")}</tr></tfoot>`
        : "";
    const footNote = o.customer ? p?.footer ?? "" : "";
    const body = [
      `<div class="pk-head">${logo ? `<img class="pk-logo" src="${esc(logo)}" alt="">` : ""}<div class="pk-shop"><div class="pk-name">${esc((p?.name ?? "Rau Huy Hùng").toUpperCase())}</div>${legal ? `<div>${esc(legal)}</div>` : ""}${p?.address ? `<div>Địa chỉ: ${esc(p.address)}</div>` : ""}${p?.phone ? `<div class="pk-phone">Số điện thoại: <b>${esc(p.phone)}</b></div>` : ""}${p?.tagline ? `<div class="pk-tagline">${esc(p.tagline)}</div>` : ""}</div>`,
      o.meta?.length ? `<div class="pk-meta">${o.meta.map((m, i) => `<div${i === 0 ? ' class="b"' : ""}>${esc(m)}</div>`).join("")}</div>` : "",
      `</div><div class="pk-title">${esc(o.title)}</div>`,
      o.code ? `<div class="pk-code-sub">Mã phiếu: <b>${esc(o.code)}</b></div>` : "",
      (o.sub ?? []).map((s) => `<div class="pk-sub">${esc(s)}</div>`).join(""),
      partyHtml,
      docInfoHtml,
      (o.notes ?? []).map((n) => `<div class="pk-note">${esc(n)}</div>`).join(""),
      `<table><thead><tr>${o.cols.map((c) => `<th${c.w ? ` style="width:${esc(c.w)}"` : ""}>${esc(c.h)}</th>`).join("")}</tr></thead><tbody>`,
      o.rows.map((r) => (Array.isArray(r) ? `<tr>${r.map((c, i) => `<td${o.cols[i]?.align ? ` class="${o.cols[i].align}"` : ""}>${cellHtml(c)}</td>`).join("")}</tr>` : `<tr class="g"><td colspan="${o.cols.length}">${esc(r.group)}</td></tr>`)).join(""),
      `</tbody>${tfootHtml}</table>`,
      o.totals?.length ? `<table class="pk-tot"><tbody>${o.totals.map(([l, v]) => `<tr><td>${esc(l)}</td><td class="r">${fmt(v)}</td></tr>`).join("")}</tbody></table>` : "",
      o.totals?.length && o.vatNote ? `<div class="pk-vatnote">${esc(o.vatNote)}</div>` : "",
      o.words != null ? `<div class="pk-words"><b>Số tiền bằng chữ:</b> ${esc(amountInWords(o.words))}.</div>` : "",
      (o.after ?? []).map((n) => `<div>${esc(n)}</div>`).join(""),
      showSign ? `<div class="pk-sign" style="grid-template-columns:repeat(${o.signatures!.length},1fr)">${o.signatures!.map((l) => `<div><b>${esc(l)}</b><span>(Ký, ghi rõ họ tên)</span></div>`).join("")}</div>` : "",
      footNote ? `<div class="pk-foot"><span>${esc(footNote)}</span><span></span></div>` : "",
    ].join("");
    w.document.open();
    w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(o.title)}</title><style>${A4_CSS}</style></head><body>${body}</body></html>`);
    w.document.close();
    w.focus();
    const go = () => setTimeout(() => w.print(), 200);
    const img = w.document.querySelector("img");
    if (img && !img.complete) { img.onload = go; img.onerror = go; } else go();
  });
  return true;
}
