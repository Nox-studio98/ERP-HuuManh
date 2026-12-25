import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import qrcode from "qrcode-generator";
import type { Env } from "../env";
import { amountInWords } from "../lib/doc-so";
import { loadLogo, printProfile, type PrintProfile } from "./print-profile";

/**
 * Khung PDF chung cho mọi chứng từ A4 ("Kiểu A: đen trắng kẻ ô").
 *  - Đầu phiếu: logo (nếu có) + thông tin cửa hàng (tên, hộ KD · MST, địa chỉ, điện thoại, khẩu hiệu); kẻ đậm dưới.
 *  - Tiêu đề in hoa giữa trang, dòng "Mã phiếu: ..." ngay dưới tiêu đề (hoá đơn / phiếu giao), dòng phụ nếu có.
 *  - Khung thông tin khách hàng (`partyBox`), thanh thông tin phiếu 4 ô (`docInfo`), bảng kẻ ô đủ viền (lặp tiêu đề cột khi sang trang + dòng TỔNG CỘNG gộp ô),
 *    khối QR + số tài khoản bên trái, bảng tổng tiền bên phải, dòng "Bằng chữ", ô ký tên.
 *  - Chân mỗi trang: dòng chân phiếu tuỳ chỉnh (Cài đặt → In ấn) + Trang x/y khi > 1 trang (ẩn thời gian in theo góp ý khách).
 * Chỉ dùng đen/xám để in máy laser đen trắng rõ nét.
 */

export interface Fonts { regular: PDFFont; bold: PDFFont }
export type Align = "left" | "right" | "center";
export interface Col { header: string; w: number; align?: Align }
/** Một dòng bảng: mảng ô, hoặc dòng tiêu đề nhóm trải hết bề ngang. */
export type Row = string[] | { group: string };
export interface QrBox { payload?: string; lines: string[] }
export interface PartyItem { label: string; value: string; wide?: boolean; bold?: boolean }
export interface DocInfoItem { label: string; value: string; center?: boolean; weight?: number }
export interface TableMergedTotal { mergeCols: number; label: string; cells: string[] }

const INK = rgb(0, 0, 0);
const GRAY = rgb(0.33, 0.33, 0.33);
const RULE = rgb(0.55, 0.55, 0.55);
const HEAD_BG = rgb(0.9, 0.9, 0.9);
const GROUP_BG = rgb(0.95, 0.95, 0.95);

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
  /** Mã phiếu căn giữa ngay dưới tiêu đề (vd. "HD-20261120-19110"). */
  codeLine?: string;
  /** Dòng nhỏ dưới tiêu đề (vd. "Bản thể hiện nội bộ..."). */
  subtitle?: string[];
  /** Cột phải của đầu phiếu (để rỗng [] với hoá đơn & phiếu giao theo mẫu mới). */
  meta: string[];
  /** Dòng đầu các trang sau (vd. "Hoá đơn bán hàng HD-0001"). */
  short: string;
  /** In dòng chân phiếu tuỳ chỉnh (chỉ chứng từ gửi khách: hoá đơn, báo giá, phiếu giao, bảng kê). Mặc định có. */
  footerNote?: boolean;
  /** Ẩn thời gian in "In lúc ..." ở chân trang (mặc định true theo góp ý khách hàng). */
  hidePrintTime?: boolean;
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
    const hasMeta = this.head.meta.length > 0;
    const rightW = hasMeta ? this.CW * 0.34 : 0;
    const leftW = hasMeta ? this.W - this.M - rightW - 12 - x : this.W - this.M - x;
    let ly = top - 12;
    for (const l of wrapText(p.name.toUpperCase(), bold, 13, leftW)) { this.text(l, x, ly, bold, 13); ly -= 15; }
    ly -= 1;
    const info: { text: string; prefix?: string; muted?: boolean }[] = [
      ...(p.legalName || p.taxCode ? [{ text: [p.legalName, p.taxCode ? `MST: ${p.taxCode}` : null].filter(Boolean).join(" · ") }] : []),
      ...(p.address ? [{ text: `Địa chỉ: ${p.address}` }] : []),
      ...(p.phone ? [{ prefix: "Số điện thoại: ", text: p.phone }] : []),
      ...(p.tagline ? [{ text: p.tagline, muted: true }] : []),
    ];
    for (const row of info) {
      if (row.prefix) {
        const pw = regular.widthOfTextAtSize(row.prefix, 8.5);
        const lines = wrapText(row.text, bold, 8.5, Math.max(40, leftW - pw));
        lines.forEach((l, idx) => {
          if (idx === 0) this.text(row.prefix!, x, ly, regular, 8.5, INK);
          this.text(l, x + pw, ly, bold, 8.5, INK);
          ly -= 11;
        });
      } else {
        for (const l of wrapText(row.text, regular, 8.5, leftW)) {
          this.text(l, x, ly, regular, 8.5, row.muted ? GRAY : INK);
          ly -= 11;
        }
      }
    }
    let ry = top - 11;
    if (hasMeta) {
      this.head.meta.forEach((t, i) => {
        for (const l of wrapText(t, i === 0 ? bold : regular, i === 0 ? 10 : 9, rightW)) {
          this.rtext(l, this.W - this.M, ry, i === 0 ? bold : regular, i === 0 ? 10 : 9);
          ry -= i === 0 ? 13 : 12;
        }
      });
    }
    const hb = Math.min(ly + 4, hasMeta ? ry + 4 : top, logoBottom - 4);
    this.hline(hb, this.M, this.W - this.M, 1.4);
    this.y = hb - 24;
    for (const l of wrapText(this.head.title.toUpperCase(), bold, 16, this.CW)) { this.ctext(l, this.W / 2, this.y, bold, 16); this.y -= 18; }
    if (this.head.codeLine) {
      const prefix = "Mã phiếu: ";
      const val = cleanText(this.head.codeLine);
      const pw = regular.widthOfTextAtSize(prefix, 10);
      const vw = bold.widthOfTextAtSize(val, 10);
      const sx = this.W / 2 - (pw + vw) / 2;
      this.text(prefix, sx, this.y, regular, 10, INK);
      this.text(val, sx + pw, this.y, bold, 10, INK);
      this.y -= 13;
    }
    for (const s of this.head.subtitle ?? []) for (const l of wrapText(s, regular, 8.5, this.CW)) { this.ctext(l, this.W / 2, this.y, regular, 8.5, GRAY); this.y -= 11.5; }
    this.y -= 6;
  }

  /** Trang tiếp theo: dòng đầu gọn (tên cửa hàng · tên chứng từ). */
  newPage() {
    const { regular, bold } = this.f;
    this.page = this.kit.pdf.addPage([this.W, this.H]);
    const top = this.H - this.M;
    this.text(this.kit.profile.name.toUpperCase(), this.M, top - 9, bold, 9);
    this.rtext(`${this.head.short} (tiếp theo)`, this.W - this.M, top - 9, regular, 9);
    this.hline(top - 14, this.M, this.W - this.M, 0.8);
    this.y = top - 28;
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

  /** Thông tin đối tác dạng "Nhãn: giá trị", xếp 2 cột; mục `wide` chiếm cả dòng. */
  party(items: PartyItem[]) {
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

  /** Khung thông tin khách hàng có viền rõ (mẫu mới: tiêu đề nhỏ, 2 cột thông tin, tuỳ chọn dòng lưu ý in đậm cuối khung). */
  partyBox(items: PartyItem[], heading = "Thông tin khách hàng", warn?: string | null) {
    if (!items.length && !warn) return;
    const padX = 8, padY = 6, size = 9, lh = 12.5;
    const innerW = this.CW - 2 * padX;
    const colW = innerW / 2;
    type CellLayout = { it: PartyItem; lead: string; lw: number; lines: string[] };
    const rows: { cells: CellLayout[]; maxLines: number }[] = [];
    let i = 0;
    while (i < items.length) {
      const a = items[i];
      const pair = !a.wide && items[i + 1] && !items[i + 1].wide ? [a, items[i + 1]] : [a];
      const w = pair.length === 2 ? colW - 8 : innerW;
      const cells = pair.map((it) => {
        const lead = it.label + ": ";
        const lw = this.f.regular.widthOfTextAtSize(lead, size);
        return { it, lead, lw, lines: wrapText(it.value, it.bold ? this.f.bold : this.f.regular, size, Math.max(40, w - lw)) };
      });
      rows.push({ cells, maxLines: Math.max(1, ...cells.map((c) => c.lines.length)) });
      i += pair.length;
    }
    const warnLines = warn ? wrapText(warn, this.f.bold, 8.5, innerW) : [];

    // Tính vị trí từ trên xuống để viền bao khít chính xác
    let relY = padY;
    const headBase = heading ? relY + 7 : 0;
    const headRule = heading ? headBase + 4 : 0;
    if (heading) relY = headRule + 3;
    const rowTops: number[] = [];
    for (const r of rows) {
      const base = relY + size;
      rowTops.push(base);
      relY = base + (r.maxLines - 1) * lh + 4;
    }
    const warnRule = warnLines.length ? relY + 1 : 0;
    const warnBase = warnLines.length ? warnRule + 11 : 0;
    if (warnLines.length) relY = warnBase + (warnLines.length - 1) * 11.5 + 3;
    const boxH = relY + padY - 1;

    this.ensure(boxH + 4);
    const top = this.y;
    this.page.drawRectangle({ x: this.M, y: top - boxH, width: this.CW, height: boxH, borderColor: INK, borderWidth: 0.6 });
    if (heading) {
      this.text(heading.toUpperCase(), this.M + padX, top - headBase, this.f.bold, 7.5, GRAY);
      this.page.drawLine({
        start: { x: this.M + padX, y: top - headRule },
        end: { x: this.W - this.M - padX, y: top - headRule },
        thickness: 0.4,
        color: RULE,
        dashArray: [2, 2],
      });
    }
    rows.forEach((r, idx) => {
      const baseY = top - rowTops[idx];
      r.cells.forEach((c, k) => {
        const x = this.M + padX + k * colW;
        this.text(c.lead, x, baseY, this.f.regular, size, GRAY);
        const f = c.it.bold ? this.f.bold : this.f.regular;
        c.lines.forEach((l, j) => this.text(l, x + c.lw, baseY - j * lh, f, size, INK));
      });
    });
    if (warnLines.length) {
      this.page.drawLine({
        start: { x: this.M + padX, y: top - warnRule },
        end: { x: this.W - this.M - padX, y: top - warnRule },
        thickness: 0.35,
        color: RULE,
        dashArray: [1.5, 2],
      });
      warnLines.forEach((l, j) => this.text(l, this.M + padX, top - warnBase - j * 11.5, this.f.bold, 8.5, INK));
    }
    this.y = top - boxH - 6;
  }

  /** Thanh thông tin phiếu nằm ngang (mẫu mới: Mã phiếu · Ngày giao · Tổng số mặt hàng · Tổng số lượng). */
  docInfo(items: DocInfoItem[]) {
    if (!items.length) return;
    const padX = 6, padY = 4.5, lbSize = 6.8, valSize = 9.2;
    const defaultWeights = items.length === 4 ? [1.35, 1.1, 0.85, 0.85] : items.map(() => 1);
    const weights = items.map((it, idx) => it.weight ?? defaultWeights[idx] ?? 1);
    const wSum = weights.reduce((a, b) => a + b, 0);
    const cw = weights.map((w) => (w / wSum) * this.CW);
    const cx: number[] = [];
    cw.reduce((x, w, i) => ((cx[i] = x), x + w), this.M);

    const layouts = items.map((it, i) => {
      const maxW = Math.max(20, cw[i] - 2 * padX);
      const lbLines = wrapText(it.label.toUpperCase(), this.f.regular, lbSize, maxW);
      const valLines = wrapText(it.value || "—", this.f.bold, valSize, maxW);
      const h = padY + lbLines.length * 8.5 + 3 + valLines.length * 11.5 + padY - 1;
      return { it, lbLines, valLines, h };
    });
    const boxH = Math.max(...layouts.map((l) => l.h));
    this.ensure(boxH + 4);
    const top = this.y;
    layouts.forEach((l, i) => {
      this.page.drawRectangle({ x: cx[i], y: top - boxH, width: cw[i], height: boxH, borderColor: INK, borderWidth: 0.6, color: GROUP_BG });
      let y = top - padY - lbSize + 1;
      for (const line of l.lbLines) {
        if (l.it.center) this.ctext(line, cx[i] + cw[i] / 2, y, this.f.regular, lbSize, GRAY);
        else this.text(line, cx[i] + padX, y, this.f.regular, lbSize, GRAY);
        y -= 8.5;
      }
      y -= 3.5;
      for (const line of l.valLines) {
        if (l.it.center) this.ctext(line, cx[i] + cw[i] / 2, y, this.f.bold, valSize, INK);
        else this.text(line, cx[i] + padX, y, this.f.bold, valSize, INK);
        y -= 11.5;
      }
    });
    this.y = top - boxH - 7;
  }

  /** Bảng kẻ ô đủ viền. Tiêu đề cột nền xám, lặp lại khi sang trang. `total` / `totalRow`: dòng tổng in đậm cuối bảng. */
  table(cols: Col[], rows: Row[], o: { total?: string[][]; totalRow?: TableMergedTotal; size?: number; empty?: string } = {}) {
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
    const drawRow = (r: Row, font: PDFFont, fill?: ReturnType<typeof rgb>) => {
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
      cols.forEach((_, i) => box(cx[i], top, cw[i], h, fill));
      cells.forEach((ls, i) => ls.forEach((l, k) => cellText(l, i, top - pad - size + 1 - k * lh, font, cols[i].align ?? "left")));
      this.y = top - h;
    };
    if (!rows.length) {
      // dòng trống: chữ nằm ở cột rộng nhất
      const wide = cw.indexOf(Math.max(...cw));
      drawRow(cols.map((_, i) => (i === wide ? o.empty ?? "Không có dữ liệu." : "")), this.f.regular);
    }
    for (const r of rows) drawRow(r, this.f.regular);
    for (const t of o.total ?? []) drawRow(t, this.f.bold, GROUP_BG);
    if (o.totalRow) {
      const m = Math.max(1, Math.min(o.totalRow.mergeCols, cols.length));
      const mergeW = cw.slice(0, m).reduce((a, b) => a + b, 0);
      const labelLines = wrapText(o.totalRow.label, this.f.bold, size, mergeW - 2 * pad);
      const restCells = cols.slice(m).map((_, idx) => wrapText(o.totalRow!.cells[idx] ?? "", this.f.bold, size, cw[m + idx] - 2 * pad));
      const h = Math.max(1, labelLines.length, ...restCells.map((x) => x.length)) * lh + 2 * pad - 1;
      if (this.ensure(h)) header();
      const top = this.y;
      box(cx[0], top, mergeW, h, GROUP_BG);
      labelLines.forEach((l, k) => this.ctext(l, cx[0] + mergeW / 2, top - pad - size + 1 - k * lh, this.f.bold, size));
      restCells.forEach((ls, idx) => {
        const colIdx = m + idx;
        box(cx[colIdx], top, cw[colIdx], h, GROUP_BG);
        ls.forEach((l, k) => cellText(l, colIdx, top - pad - size + 1 - k * lh, this.f.bold, cols[colIdx].align ?? "left"));
      });
      this.y = top - h;
    }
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

  /** Chân trang cho mọi trang của chứng từ này: dòng chân phiếu + Trang x/y (ẩn giờ in theo góp ý khách). */
  finish() {
    const pages = this.kit.pdf.getPages().slice(this.first);
    const showTime = this.head.hidePrintTime === false;
    const stamp = showTime ? `In lúc ${vnNow()}` : "";
    const note = this.head.footerNote === false ? "" : this.kit.profile.footer ?? "";
    pages.forEach((p, i) => {
      const pageLabel = pages.length > 1
        ? (i < pages.length - 1 ? `Còn tiếp trang sau · Trang ${i + 1}/${pages.length}` : `Trang ${i + 1}/${pages.length}`)
        : (showTime ? "Trang 1/1" : "");
      const right = [stamp, pageLabel].filter(Boolean).join(" · ");
      if (!note && !right) return;
      p.drawLine({ start: { x: this.M, y: 36 }, end: { x: this.W - this.M, y: 36 }, thickness: 0.4, color: RULE });
      const rw = right ? this.f.regular.widthOfTextAtSize(right, 7.5) : 0;
      if (right) p.drawText(right, { x: this.W - this.M - rw, y: 25, size: 7.5, font: this.f.regular, color: GRAY });
      if (note) {
        const [l] = wrapText(note, this.f.regular, 7.5, this.CW - rw - (rw ? 16 : 0));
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
