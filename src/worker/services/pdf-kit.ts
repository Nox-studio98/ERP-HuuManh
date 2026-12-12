import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import qrcode from "qrcode-generator";
import type { Env } from "../env";
import { amountInWords } from "../lib/doc-so";
import { loadLogo, printProfile, type PrintProfile } from "./print-profile";

/**
 * Khung PDF chung cho mọi chứng từ A4 (mẫu in 11/12/2026, "Kiểu A: đen trắng kẻ ô").
 *  - Đầu phiếu: logo (nếu có) + tên cửa hàng, tên hộ KD · MST, địa chỉ, điện thoại; bên phải số/ngày chứng từ; kẻ đậm dưới.
 *  - Tiêu đề in hoa giữa trang, dòng phụ dưới tiêu đề.
 *  - Khối thông tin đối tác 2 cột, bảng kẻ ô đủ viền (lặp tiêu đề cột khi sang trang), khối QR + số tài khoản bên trái,
 *    bảng tổng tiền bên phải, dòng "Bằng chữ", ô ký tên.
 *  - Chân mỗi trang: dòng chân phiếu tuỳ chỉnh (Cài đặt → In ấn) + giờ in + Trang x/y (đánh số riêng từng chứng từ).
 * Chỉ dùng đen/xám để in máy laser đen trắng rõ nét.
 */

export interface Fonts { regular: PDFFont; bold: PDFFont }
export type Align = "left" | "right" | "center";
export interface Col { header: string; w: number; align?: Align }
/** Một dòng bảng: mảng ô, hoặc dòng tiêu đề nhóm trải hết bề ngang. */
export type Row = string[] | { group: string };
export interface QrBox { payload?: string; lines: string[] }

const INK = rgb(0, 0, 0);
const GRAY = rgb(0.33, 0.33, 0.33);
const RULE = rgb(0.55, 0.55, 0.55);
const HEAD_BG = rgb(0.9, 0.9, 0.9);
const GROUP_BG = rgb(0.96, 0.96, 0.96);

/** Font BeVietnamPro thiếu vài ký hiệu (→, ≤, ≥, −...): đổi sang ký tự thường để không bị ô trống. */
export const cleanText = (s: string) => s.replaceAll("→", "-").replaceAll("≤", "<=").replaceAll("≥", ">=").replaceAll("−", "-").replaceAll("÷", "/").replaceAll("\t", " ");

export function wrapText(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of cleanText(text).split("\n")) {
    let cur = "";
    for (const w of para.split(/\s+/)) {
      const t = cur ? cur + " " + w : w;
      if (font.widthOfTextAtSize(t, size) <= maxW) cur = t;
      else if (!cur) {
        // một từ dài hơn cả ô (mã, số tài khoản...): cắt theo ký tự
        let piece = "";
        for (const ch of w) {
          if (font.widthOfTextAtSize(piece + ch, size) > maxW && piece) { out.push(piece); piece = ""; }
          piece += ch;
        }
        cur = piece;
      } else {
        out.push(cur);
        cur = w;
      }
    }
    out.push(cur);
  }
  return out;
}

const vnNow = () => {
  const d = new Date(Date.now() + 7 * 3600_000).toISOString();
  return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
};

export interface DocHead {
  title: string;
  /** Dòng nhỏ dưới tiêu đề (vd. "Bản thể hiện nội bộ..."). */
  subtitle?: string[];
  /** Cột phải của đầu phiếu: "Số: HD-...", "Ngày: ...". Dòng đầu in đậm. */
  meta: string[];
  /** Dòng đầu các trang sau (vd. "Hoá đơn bán hàng HD-0001"). */
  short: string;
  /** In dòng chân phiếu tuỳ chỉnh (chỉ chứng từ gửi khách: hoá đơn, báo giá, phiếu giao, bảng kê). Mặc định có. */
  footerNote?: boolean;
}

/** Tài nguyên dùng chung khi dựng nhiều chứng từ trong một file. */
export interface PdfKit { pdf: PDFDocument; fonts: Fonts; profile: PrintProfile; logo: PDFImage | null }

export async function openKit(env: Env, pdf: PDFDocument, fonts: Fonts): Promise<PdfKit> {
  const [profile, raw] = await Promise.all([printProfile(env), loadLogo(env)]);
  let logo: PDFImage | null = null;
  if (raw) {
    try { logo = raw.type === "png" ? await pdf.embedPng(raw.bytes) : await pdf.embedJpg(raw.bytes); } catch { logo = null; } // ảnh hỏng: in không logo
  }
  return { pdf, fonts, profile, logo };
}

export class PdfWriter {
  page!: PDFPage;
  y = 0;
  readonly W: number;
  readonly H: number;
  readonly M = 36;
  readonly CW: number;
  readonly bottom = 52; // chừa chỗ chân trang
  private readonly first: number;
  private readonly f: Fonts;

  constructor(private kit: PdfKit, private head: DocHead, landscape = false) {
    [this.W, this.H] = landscape ? [841.89, 595.28] : [595.28, 841.89];
    this.CW = this.W - 2 * this.M;
    this.f = kit.fonts;
    this.first = kit.pdf.getPageCount();
    this.firstPage();
  }

  // ------------------------------------------------------------ vẽ chữ
  text(t: string, x: number, y: number, font: PDFFont, size: number, color = INK) {
    this.page.drawText(cleanText(t), { x, y, size, font, color });
  }
  rtext(t: string, xr: number, y: number, font: PDFFont, size: number, color = INK) {
    const s = cleanText(t);
    this.page.drawText(s, { x: xr - font.widthOfTextAtSize(s, size), y, size, font, color });
  }
  ctext(t: string, cx: number, y: number, font: PDFFont, size: number, color = INK) {
    const s = cleanText(t);
    this.page.drawText(s, { x: cx - font.widthOfTextAtSize(s, size) / 2, y, size, font, color });
  }
  private hline(y: number, x1 = this.M, x2 = this.W - this.M, thickness = 0.6, color = INK) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
  }

  // ------------------------------------------------------------ trang
  private firstPage() {
    const { regular, bold } = this.f;
    const p = this.kit.profile;
    this.page = this.kit.pdf.addPage([this.W, this.H]);
    const top = this.H - this.M;
    let x = this.M;
    let logoBottom = top;
    if (this.kit.logo) {
      const s = Math.min(54 / this.kit.logo.height, 110 / this.kit.logo.width);
      const w = this.kit.logo.width * s, h = this.kit.logo.height * s;
      this.page.drawImage(this.kit.logo, { x, y: top - h, width: w, height: h });
      x += w + 10;
      logoBottom = top - h;
    }
    const rightW = this.CW * 0.34;
    const leftW = this.W - this.M - rightW - 12 - x;
    let ly = top - 12;
    for (const l of wrapText(p.name.toUpperCase(), bold, 13, leftW)) { this.text(l, x, ly, bold, 13); ly -= 15; }
    ly -= 1;
    const info = [
      p.legalName || p.taxCode ? [p.legalName, p.taxCode ? `MST: ${p.taxCode}` : null].filter(Boolean).join(" · ") : null,
      p.address ? `Địa chỉ: ${p.address}` : null,
      p.phone ? `Điện thoại: ${p.phone}` : null,
    ].filter((v): v is string => !!v);
    for (const t of info) for (const l of wrapText(t, regular, 8.5, leftW)) { this.text(l, x, ly, regular, 8.5); ly -= 11; }
    let ry = top - 11;
    this.head.meta.forEach((t, i) => {
      for (const l of wrapText(t, i === 0 ? bold : regular, i === 0 ? 10 : 9, rightW)) {
        this.rtext(l, this.W - this.M, ry, i === 0 ? bold : regular, i === 0 ? 10 : 9);
        ry -= i === 0 ? 13 : 12;
      }
    });
    const hb = Math.min(ly + 4, ry + 4, logoBottom - 4);
    this.hline(hb, this.M, this.W - this.M, 1.4);
    this.y = hb - 26;
    for (const l of wrapText(this.head.title.toUpperCase(), bold, 16, this.CW)) { this.ctext(l, this.W / 2, this.y, bold, 16); this.y -= 19; }
    for (const s of this.head.subtitle ?? []) for (const l of wrapText(s, regular, 9, this.CW)) { this.ctext(l, this.W / 2, this.y, regular, 9, GRAY); this.y -= 12; }
    this.y -= 8;
  }

  /** Trang tiếp theo: dòng đầu gọn (tên cửa hàng · tên chứng từ). */
  newPage() {
    const { regular, bold } = this.f;
    this.page = this.kit.pdf.addPage([this.W, this.H]);
    const top = this.H - this.M;
    this.text(this.kit.profile.name.toUpperCase(), this.M, top - 9, bold, 9);
    this.rtext(`${this.head.short} (tiếp theo)`, this.W - this.M, top - 9, regular, 9);
    this.hline(top - 14, this.M, this.W - this.M, 0.8);
    this.y = top - 30;
  }

  /** Còn đủ `h` điểm phía trên chân trang không; không đủ thì sang trang. Trả true nếu đã sang trang. */
  ensure(h: number): boolean {
    if (this.y - h < this.bottom) { this.newPage(); return true; }
    return false;
  }
  gap(n: number) { this.y -= n; }

  // ------------------------------------------------------------ khối nội dung
  /** Đoạn chữ; `label` in đậm phía trước (vd. "Ghi chú:"). */
  para(t: string, o: { size?: number; bold?: boolean; muted?: boolean; label?: string; center?: boolean; indent?: number } = {}) {
    const size = o.size ?? 9.5;
    const font = o.bold ? this.f.bold : this.f.regular;
    const ind = o.indent ?? 0;
    const lead = o.label ? o.label + " " : "";
    const lw = lead ? this.f.bold.widthOfTextAtSize(lead, size) : 0;
    const lines = wrapText(t, font, size, this.CW - ind - lw);
    lines.forEach((l, i) => {
      this.ensure(size + 4);
      if (i === 0 && lead) this.text(lead, this.M + ind, this.y, this.f.bold, size);
      if (o.center) this.ctext(l, this.W / 2, this.y, font, size, o.muted ? GRAY : INK);
      else this.text(l, this.M + ind + lw, this.y, font, size, o.muted ? GRAY : INK);
      this.y -= size + 4;
    });
  }

  /** Tiêu đề mục: chữ đậm, kẻ dưới. */
  heading(t: string) {
    this.ensure(44);
    this.y -= 10;
    this.text(t.toUpperCase(), this.M, this.y, this.f.bold, 10);
    this.y -= 5;
    this.hline(this.y, this.M, this.W - this.M, 0.8);
    this.y -= 14;
  }

  /** Thông tin đối tác dạng "Nhãn: giá trị", xếp 2 cột; mục `wide` chiếm cả dòng. Giá trị mục đầu in đậm. */
  party(items: { label: string; value: string; wide?: boolean; bold?: boolean }[]) {
    const size = 9.5, lh = 13;
    const colW = this.CW / 2;
    let i = 0;
    while (i < items.length) {
      const a = items[i];
      const pair = !a.wide && items[i + 1] && !items[i + 1].wide ? [a, items[i + 1]] : [a];
      const w = pair.length === 2 ? colW - 10 : this.CW;
      const cells = pair.map((it) => {
        const lead = it.label + ": ";
        const lw = this.f.regular.widthOfTextAtSize(lead, size);
        return { it, lead, lw, lines: wrapText(it.value, it.bold ? this.f.bold : this.f.regular, size, w - lw) };
      });
      const h = Math.max(...cells.map((c) => c.lines.length)) * lh;
      this.ensure(h);
      cells.forEach((c, k) => {
        const x = this.M + k * colW;
        this.text(c.lead, x, this.y, this.f.regular, size, GRAY);
        c.lines.forEach((l, j) => this.text(l, x + c.lw, this.y - j * lh, c.it.bold ? this.f.bold : this.f.regular, size));
      });
      this.y -= h;
      i += pair.length;
    }
    this.y -= 4;
  }

  /** Bảng kẻ ô đủ viền. Tiêu đề cột nền xám, lặp lại khi sang trang. `total`: các dòng tổng in đậm cuối bảng. */
  table(cols: Col[], rows: Row[], o: { total?: string[][]; size?: number; empty?: string } = {}) {
    const size = o.size ?? 9;
    const lh = size + 3, pad = 4;
    const sum = cols.reduce((a, c) => a + c.w, 0);
    const cw = cols.map((c) => (c.w / sum) * this.CW);
    const cx: number[] = [];
    cw.reduce((x, w, i) => ((cx[i] = x), x + w), this.M);
    const cellText = (t: string, i: number, y: number, font: PDFFont, align: Align) => {
      if (align === "right") this.rtext(t, cx[i] + cw[i] - pad, y, font, size);
      else if (align === "center") this.ctext(t, cx[i] + cw[i] / 2, y, font, size);
      else this.text(t, cx[i] + pad, y, font, size);
    };
    const box = (x: number, top: number, w: number, h: number, fill?: ReturnType<typeof rgb>) =>
      this.page.drawRectangle({ x, y: top - h, width: w, height: h, borderColor: INK, borderWidth: 0.6, ...(fill ? { color: fill } : {}) });
    const header = () => {
      const hl = cols.map((c, i) => wrapText(c.header, this.f.bold, size, cw[i] - 2 * pad));
      const h = Math.max(...hl.map((x) => x.length)) * lh + 2 * pad - 1;
      this.ensure(h + lh + 2 * pad);
      const top = this.y;
      cols.forEach((_, i) => box(cx[i], top, cw[i], h, HEAD_BG));
      hl.forEach((ls, i) => ls.forEach((l, k) => cellText(l, i, top - pad - size + 1 - k * lh, this.f.bold, "center")));
      this.y = top - h;
    };
    header();
    const drawRow = (r: Row, font: PDFFont) => {
      if (!Array.isArray(r)) {
        const lines = wrapText(r.group, this.f.bold, size, this.CW - 2 * pad);
        const h = lines.length * lh + 2 * pad - 1;
        if (this.ensure(h)) header();
        box(this.M, this.y, this.CW, h, GROUP_BG);
        lines.forEach((l, k) => this.text(l, this.M + pad, this.y - pad - size + 1 - k * lh, this.f.bold, size));
        this.y -= h;
        return;
      }
      const cells = r.map((v, i) => wrapText(v ?? "", font, size, cw[i] - 2 * pad));
      const h = Math.max(1, ...cells.map((x) => x.length)) * lh + 2 * pad - 1;
      if (this.ensure(h)) header();
      const top = this.y;
      cols.forEach((_, i) => box(cx[i], top, cw[i], h));
      cells.forEach((ls, i) => ls.forEach((l, k) => cellText(l, i, top - pad - size + 1 - k * lh, font, cols[i].align ?? "left")));
      this.y = top - h;
    };
    if (!rows.length) {
      // dòng trống: chữ nằm ở cột rộng nhất
      const wide = cw.indexOf(Math.max(...cw));
      drawRow(cols.map((_, i) => (i === wide ? o.empty ?? "Không có dữ liệu." : "")), this.f.regular);
    }
    for (const r of rows) drawRow(r, this.f.regular);
    for (const t of o.total ?? []) drawRow(t, this.f.bold);
    this.y -= 8;
  }

  /** Cặp nhãn – giá trị căn hai mép (báo cáo, phiếu lương). */
  kv(rows: { label: string; value: string; bold?: boolean; indent?: number; muted?: boolean }[]) {
    const size = 9.5;
    for (const k of rows) {
      const f = k.bold ? this.f.bold : this.f.regular;
      const ind = (k.indent ?? 0) * 14;
      const lines = wrapText(k.label, f, size, this.CW - 140 - ind);
      this.ensure(lines.length * 13 + 4);
      lines.forEach((l, i) => this.text(l, this.M + ind, this.y - i * 13, f, size, k.muted ? GRAY : INK));
      this.rtext(k.value, this.W - this.M, this.y, f, size, k.muted ? GRAY : INK);
      this.y -= lines.length * 13;
      this.page.drawLine({ start: { x: this.M + ind, y: this.y + 9 }, end: { x: this.W - this.M, y: this.y + 9 }, thickness: k.bold ? 0.6 : 0.3, color: k.bold ? INK : RULE, dashArray: k.bold ? undefined : [1.5, 2] });
      this.y -= 4;
    }
    this.y -= 4;
  }

  /**
   * Khối thanh toán: bên trái ô nét đứt (mã QR + ngân hàng, số tài khoản, nội dung chuyển khoản), bên phải bảng tổng tiền.
   * Dòng tổng cuối cùng in đậm, nền xám.
   */
  payBlock(totals: [string, string][], qr?: QrBox | null, totalNote?: string) {
    const size = 9.5, rowH = 17;
    const totW = Math.min(250, this.CW * 0.46);
    const totH = totals.length * rowH;
    const qrSide = 86;
    const qrLines = qr ? qr.lines.flatMap((t, k) => wrapText(t, k === 0 ? this.f.bold : this.f.regular, 8.5, this.CW - totW - 24 - (qr.payload ? qrSide + 12 : 0))) : [];
    const qrH = qr ? Math.max(qr.payload ? qrSide + 12 : 0, qrLines.length * 11.5 + 14) : 0;
    const noteH = totalNote && totals.length > 1 ? 13 : 0; // dòng ghi chú nhỏ ngay dưới ô tổng
    const h = Math.max(totH + noteH, qrH);
    this.ensure(h + 6);
    const top = this.y;
    if (totals.length) {
      const x = this.W - this.M - totW;
      totals.forEach(([label, value], i) => {
        const last = i === totals.length - 1 && totals.length > 1;
        const yTop = top - i * rowH;
        this.page.drawRectangle({ x, y: yTop - rowH, width: totW, height: rowH, borderColor: INK, borderWidth: 0.6, ...(last ? { color: HEAD_BG } : {}) });
        const f = last ? this.f.bold : this.f.regular;
        const s = last ? 10.5 : size;
        this.text(label, x + 6, yTop - rowH + 5.5, f, s);
        this.rtext(value, x + totW - 6, yTop - rowH + 5.5, f, s);
      });
      if (noteH) this.rtext(totalNote!, x + totW, top - totH - 10, this.f.regular, 8, GRAY);
    }
    if (qr) {
      const w = this.CW - totW - 14;
      this.page.drawRectangle({ x: this.M, y: top - qrH, width: w, height: qrH, borderColor: INK, borderWidth: 0.7, borderDashArray: [3, 2] });
      let tx = this.M + 8;
      if (qr.payload) {
        this.drawQr(qr.payload, this.M + 6, top - 6, qrSide);
        tx = this.M + qrSide + 14;
      }
      let ty = top - 15;
      let k = 0;
      for (const t of qr.lines) {
        const f = k++ === 0 ? this.f.bold : this.f.regular;
        for (const l of wrapText(t, f, 8.5, this.M + w - tx - 6)) { this.text(l, tx, ty, f, 8.5); ty -= 11.5; }
      }
    }
    this.y = top - h - 18;
  }

  private drawQr(payload: string, x: number, top: number, side: number) {
    const q = qrcode(0, "M");
    q.addData(payload);
    q.make();
    const n = q.getModuleCount(), quiet = 1, cell = side / (n + quiet * 2);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (q.isDark(r, c)) this.page.drawRectangle({ x: x + (c + quiet) * cell, y: top - (r + quiet + 1) * cell, width: cell + 0.05, height: cell + 0.05, color: INK });
  }

  /** "Bằng chữ: Một triệu ba trăm nghìn đồng." */
  words(vnd: number) {
    this.y -= 10; // chữ in theo đường chân: chừa khoảng với khung bảng / ô tổng phía trên
    this.para(amountInWords(vnd) + ".", { label: "Số tiền bằng chữ:", size: 9.5 });
    this.y -= 2;
  }

  /** Ô ký tên ngang hàng; mỗi ô: chức danh đậm + "(Ký, ghi rõ họ tên)". */
  signatures(labels: string[], date?: string) {
    if (!labels.length || !this.kit.profile.showSignatures) return;
    this.ensure(date ? 104 : 92);
    this.y -= 14;
    const w = this.CW / labels.length;
    if (date) {
      this.ctext(date, this.M + w * (labels.length - 1) + w / 2, this.y, this.f.regular, 9, GRAY);
      this.y -= 13;
    }
    labels.forEach((l, i) => {
      const cx = this.M + w * i + w / 2;
      this.ctext(l, cx, this.y, this.f.bold, 10);
      this.ctext("(Ký, ghi rõ họ tên)", cx, this.y - 12, this.f.regular, 8, GRAY);
    });
    this.y -= 76;
  }

  /** Chân trang cho mọi trang của chứng từ này: dòng chân phiếu + giờ in + Trang x/y. */
  finish() {
    const pages = this.kit.pdf.getPages().slice(this.first);
    const stamp = `In lúc ${vnNow()}`;
    const note = this.head.footerNote === false ? "" : this.kit.profile.footer ?? "";
    pages.forEach((p, i) => {
      p.drawLine({ start: { x: this.M, y: 36 }, end: { x: this.W - this.M, y: 36 }, thickness: 0.4, color: RULE });
      const right = `${stamp} · Trang ${i + 1}/${pages.length}`;
      const rw = this.f.regular.widthOfTextAtSize(right, 7.5);
      p.drawText(right, { x: this.W - this.M - rw, y: 25, size: 7.5, font: this.f.regular, color: GRAY });
      if (note) {
        const [l] = wrapText(note, this.f.regular, 7.5, this.CW - rw - 16);
        p.drawText(l, { x: this.M, y: 25, size: 7.5, font: this.f.regular, color: GRAY });
      }
    });
  }
}

/** Dòng chữ cạnh mã QR: ngân hàng, số tài khoản, chủ tài khoản, nội dung, số tiền. */
export function bankLines(p: PrintProfile, o: { title: string; content?: string | null; amount?: string | null }): string[] {
  const out = [o.title];
  if (p.bank) {
    if (p.bank.bankName) out.push(`Ngân hàng: ${p.bank.bankName}`);
    out.push(`Số tài khoản: ${p.bank.account}`);
    if (p.bank.accountName) out.push(`Chủ tài khoản: ${p.bank.accountName}`);
  }
  if (o.content) out.push(`Nội dung: ${o.content}`);
  if (o.amount) out.push(`Số tiền: ${o.amount}`);
  return out;
}
