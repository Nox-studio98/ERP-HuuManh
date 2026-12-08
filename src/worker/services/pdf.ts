import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Env } from "../env";
import qrcode from "qrcode-generator";
import { AppError, notFound } from "../lib/errors";
import { buildVietQr } from "../../shop/worker/lib/vietqr";
import { IN_J, jarr } from "../lib/sql-in";
import { ensurePayCode, invoiceState, sepayConfig } from "./sepay";

/**
 * PDF A4 (báo giá / hoá đơn nội bộ). Font Unicode tiếng Việt lấy từ R2 (không commit font vào repo):
 *   fonts/BeVietnamPro-Regular.ttf, fonts/BeVietnamPro-Bold.ttf  (OFL — tải từ Google Fonts rồi `wrangler r2 object put`).
 * Thiếu font → 501 pdf_font_missing.
 */
export const FONT_KEYS = { regular: "fonts/BeVietnamPro-Regular.ttf", bold: "fonts/BeVietnamPro-Bold.ttf" } as const;

const missingFont = (key: string) =>
  new AppError(501, "pdf_font_missing", `Chưa tải font tiếng Việt lên R2 (${key}). Tải BeVietnamPro-Regular.ttf và BeVietnamPro-Bold.ttf vào thư mục fonts/ của bucket FILES.`);

export async function loadFonts(env: Env, doc: PDFDocument) {
  const [r, b] = await Promise.all([env.FILES.get(FONT_KEYS.regular), env.FILES.get(FONT_KEYS.bold)]);
  if (!r) throw missingFont(FONT_KEYS.regular);
  if (!b) throw missingFont(FONT_KEYS.bold);
  doc.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all([
    doc.embedFont(new Uint8Array(await r.arrayBuffer()), { subset: true }),
    doc.embedFont(new Uint8Array(await b.arrayBuffer()), { subset: true }),
  ]);
  return { regular, bold };
}

/** 1234567 → "1.234.567" */
export const fmtVnd = (n: number) => {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (n < 0 ? "-" : "") + s;
};
const fmtQty = (milli: number) => {
  const neg = milli < 0 ? "-" : "";
  const m = Math.abs(Math.round(milli));
  const frac = String(m % 1000).padStart(3, "0").replace(/0+$/, "");
  return neg + fmtVnd(Math.floor(m / 1000)) + (frac ? "," + frac : "");
};
export const fmtDate = (ymd: string) => (/^\d{4}-\d{2}-\d{2}/.test(ymd) ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : ymd);

interface DocLine {
  name: string;
  unit: string;
  qtyMilli: number | null;
  unitPrice: number;
  amount: number | null;
  /** Nhãn thuế suất của dòng ("5%", "KCT"); chỉ hoá đơn tính thuế theo dòng mới có → in thêm cột Thuế. */
  vat?: string;
  /** Tên nhóm hàng: các dòng cùng nhóm đứng liền nhau thì in dòng tiêu đề nhóm. */
  group?: string | null;
}
interface DocData {
  title: string;
  code: string;
  metaLines: string[]; // dòng thông tin phía dưới tiêu đề (ngày, khách...)
  partyLines: string[];
  lines: DocLine[];
  totals: [string, number][];
  note?: string | null;
  /** Mã VietQR (chuỗi EMVCo) in cuối hoá đơn kèm các dòng chú thích; chỉ khi còn nợ. */
  qr?: { payload: string; lines: string[] };
  /** Ghi chú in riêng của chi nhánh giao (in nổi bật dưới phần khách hàng). */
  printNote?: string | null;
  /** Phiếu giao không in giá: bảng chỉ có STT | Tên hàng | ĐVT | Số lượng, không có phần tổng tiền. */
  noPrice?: boolean;
  /** Hai ô ký tên cuối chứng từ (phiếu giao: người giao / người nhận). */
  signatures?: [string, string];
}

export async function shopHeader(env: Env) {
  const s = await env.DB.prepare(`SELECT name, address FROM stores WHERE active=1 ORDER BY id LIMIT 1`).first<{ name: string; address: string | null }>();
  return { name: s?.name ?? "Rau Huy Hùng - Rau củ quả", address: s?.address ?? "" };
}

/** Hiển thị số lượng/đơn giá theo đúng đơn vị đã bán (quy đổi từ đơn vị chính nếu cần). */
async function displayFactor(env: Env, productId: number | null, unit: string): Promise<number> {
  if (!productId) return 1000;
  const r = await env.DB.prepare(`SELECT factor_milli f FROM product_units WHERE product_id=? AND unit=?`).bind(productId, unit).first<{ f: number }>();
  return r?.f ?? 1000;
}

export function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let cur = "";
    for (const w of para.split(/\s+/)) {
      const t = cur ? cur + " " + w : w;
      if (font.widthOfTextAtSize(t, size) <= maxW) cur = t;
      else {
        if (cur) out.push(cur);
        cur = w;
      }
    }
    out.push(cur);
  }
  return out;
}

async function render(env: Env, d: DocData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await loadFonts(env, pdf);
  const shop = await shopHeader(env);
  pdf.setTitle(`${d.title} ${d.code}`);
  pdf.setProducer("Rau Huy Hùng ERP");
  drawDoc(pdf, fonts, shop, d);
  return pdf.save();
}

/** Gộp nhiều chứng từ vào MỘT file PDF; mỗi chứng từ bắt đầu ở trang mới, đánh số trang riêng. */
async function renderMany(env: Env, title: string, docs: DocData[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await loadFonts(env, pdf);
  const shop = await shopHeader(env);
  pdf.setTitle(title);
  pdf.setProducer("Rau Huy Hùng ERP");
  for (const d of docs) drawDoc(pdf, fonts, shop, d);
  return pdf.save();
}

/** Vẽ một chứng từ vào `pdf`, bắt đầu từ một trang mới. */
function drawDoc(pdf: PDFDocument, { regular, bold }: { regular: PDFFont; bold: PDFFont }, shop: { name: string; address: string }, d: DocData): void {
  const firstPage = pdf.getPageCount();
  const W = 595.28, H = 841.89, M = 40;
  const ink = rgb(0.1, 0.1, 0.12), muted = rgb(0.4, 0.42, 0.46), line = rgb(0.8, 0.82, 0.85);
  // Cột: STT | Tên hàng | ĐVT | SL | Đơn giá | Thành tiền
  const hasVat = d.lines.some((l) => l.vat != null);
  // có cột Thuế (hoá đơn tính thuế theo dòng): STT | Tên hàng | ĐVT | SL | Đơn giá | Thuế | Thành tiền
  const colW = d.noPrice ? [30, 335, 60, 90] : hasVat ? [26, 158, 40, 56, 80, 44, 111] : [28, 205, 45, 60, 80, 97];
  const amtCol = colW.length - 1;
  const colX: number[] = [];
  colW.reduce((x, w, i) => ((colX[i] = x), x + w), M);
  const right = (page: PDFPage, text: string, xRight: number, y: number, font: PDFFont, size: number) =>
    page.drawText(text, { x: xRight - font.widthOfTextAtSize(text, size), y, size, font, color: ink });

  let page = pdf.addPage([W, H]);
  let y = H - M;
  page.drawText(shop.name, { x: M, y: y - 12, size: 14, font: bold, color: ink });
  y -= 28;
  if (shop.address) {
    page.drawText(shop.address, { x: M, y, size: 9, font: regular, color: muted });
    y -= 14;
  }
  y -= 8;
  page.drawText(d.title.toUpperCase(), { x: M, y: y - 14, size: 17, font: bold, color: ink });
  y -= 32;
  for (const m of [`Số: ${d.code}`, ...d.metaLines, ...d.partyLines]) {
    for (const l of wrap(m, regular, 10, W - 2 * M)) {
      page.drawText(l, { x: M, y, size: 10, font: regular, color: ink });
      y -= 14;
    }
  }
  if (d.printNote) {
    for (const l of wrap(d.printNote, bold, 10, W - 2 * M)) {
      page.drawText(l, { x: M, y, size: 10, font: bold, color: ink });
      y -= 14;
    }
  }
  y -= 8;

  const header = (p: PDFPage, yy: number) => {
    p.drawRectangle({ x: M, y: yy - 4, width: W - 2 * M, height: 18, color: rgb(0.92, 0.94, 0.96) });
    const h = d.noPrice ? ["STT", "Tên hàng", "ĐVT", "Số lượng"] : hasVat ? ["STT", "Tên hàng", "ĐVT", "SL", "Đơn giá", "Thuế", "Thành tiền"] : ["STT", "Tên hàng", "ĐVT", "SL", "Đơn giá", "Thành tiền"];
    h.forEach((t, i) => {
      if (i >= 3) right(p, t, colX[i] + colW[i] - 4, yy, bold, 9.5);
      else p.drawText(t, { x: colX[i] + 4, y: yy, size: 9.5, font: bold, color: ink });
    });
    return yy - 20;
  };
  y = header(page, y);

  // Chỉ in tiêu đề nhóm khi có từ 2 nhóm trở lên và mỗi nhóm nằm liền nhau (không lặp tiêu đề)
  const grp = d.lines.map((l) => l.group ?? "");
  const runs = grp.filter((g, i) => i === 0 || g !== grp[i - 1]).length;
  const showGroups = new Set(grp).size >= 2 && runs === new Set(grp).size && !!d.lines.some((l) => l.group);
  d.lines.forEach((l, i) => {
    if (showGroups && (i === 0 || grp[i] !== grp[i - 1])) {
      if (y - 22 < M + 80) {
        page = pdf.addPage([W, H]);
        y = header(page, H - M);
      }
      page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 16, color: rgb(0.96, 0.97, 0.98) });
      page.drawText(grp[i] || "Khác", { x: colX[0] + 4, y, size: 9.5, font: bold, color: ink });
      y -= 20;
    }
    const nameLines = wrap(l.name, regular, 9.5, colW[1] - 8);
    const h = nameLines.length * 12 + 6;
    if (y - h < M + 80) {
      page = pdf.addPage([W, H]);
      y = header(page, H - M);
    }
    page.drawText(String(i + 1), { x: colX[0] + 4, y, size: 9.5, font: regular, color: ink });
    nameLines.forEach((t, k) => page.drawText(t, { x: colX[1] + 4, y: y - k * 12, size: 9.5, font: regular, color: ink }));
    page.drawText(l.unit, { x: colX[2] + 4, y, size: 9.5, font: regular, color: ink });
    right(page, l.qtyMilli == null ? "-" : fmtQty(l.qtyMilli), colX[3] + colW[3] - 4, y, regular, 9.5);
    if (!d.noPrice) {
      right(page, fmtVnd(l.unitPrice), colX[4] + colW[4] - 4, y, regular, 9.5);
      if (hasVat) right(page, l.vat ?? "", colX[5] + colW[5] - 4, y, regular, 9.5);
      right(page, l.amount == null ? "-" : fmtVnd(l.amount), colX[amtCol] + colW[amtCol] - 4, y, regular, 9.5);
    }
    y -= h;
    page.drawLine({ start: { x: M, y: y + 8 }, end: { x: W - M, y: y + 8 }, thickness: 0.5, color: line });
  });

  if (y < M + 20 + d.totals.length * 16) {
    page = pdf.addPage([W, H]);
    y = H - M;
  }
  y -= 8;
  d.totals.forEach(([label, v], i) => {
    const f = i === d.totals.length - 1 ? bold : regular;
    const size = i === d.totals.length - 1 ? 11 : 10;
    page.drawText(label, { x: colX[Math.min(4, amtCol)] - 40 - (hasVat ? 20 : 0), y, size, font: f, color: ink });
    right(page, `${fmtVnd(v)} đ`, W - M - 4, y, f, size);
    y -= 16;
  });
  if (d.note) {
    y -= 8;
    for (const l of wrap(`Ghi chú: ${d.note}`, regular, 9.5, W - 2 * M)) {
      if (y < M) {
        page = pdf.addPage([W, H]);
        y = H - M;
      }
      page.drawText(l, { x: M, y, size: 9.5, font: regular, color: muted });
      y -= 13;
    }
  }
  if (d.signatures) {
    if (y < M + 100) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
    y -= 18;
    const half = (W - 2 * M) / 2;
    d.signatures.forEach((label, k) => {
      const cx = M + half * k + half / 2;
      const t = label;
      page.drawText(t, { x: cx - bold.widthOfTextAtSize(t, 10.5) / 2, y, size: 10.5, font: bold, color: ink });
      const sub = "(Ký, ghi rõ họ tên)";
      page.drawText(sub, { x: cx - regular.widthOfTextAtSize(sub, 8.5) / 2, y: y - 13, size: 8.5, font: regular, color: muted });
    });
    y -= 80;
  }
  if (d.qr) {
    const q = qrcode(0, "M");
    q.addData(d.qr.payload);
    q.make();
    const n = q.getModuleCount(), quiet = 2, side = 104, cell = side / (n + quiet * 2);
    if (y < M + side + 20) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
    y -= 12;
    const top = y;
    page.drawRectangle({ x: M, y: top - side, width: side, height: side, color: rgb(1, 1, 1), borderColor: line, borderWidth: 0.5 });
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (q.isDark(r, c)) page.drawRectangle({ x: M + (c + quiet) * cell, y: top - (r + quiet + 1) * cell, width: cell + 0.05, height: cell + 0.05, color: rgb(0.07, 0.07, 0.07) });
    let ty = top - 12;
    d.qr.lines.forEach((t, k) => {
      for (const l of wrap(t, k === 0 ? bold : regular, 10, W - 2 * M - side - 16)) {
        page.drawText(l, { x: M + side + 14, y: ty, size: 10, font: k === 0 ? bold : regular, color: ink });
        ty -= 14;
      }
    });
    y = top - side - 8;
  }
  const pages = pdf.getPages().slice(firstPage);
  pages.forEach((p, i) => p.drawText(`Trang ${i + 1}/${pages.length}`, { x: W - M - 50, y: 22, size: 8, font: regular, color: muted }));
}

export async function renderQuotePdf(env: Env, quoteId: number): Promise<Uint8Array> {
  const q = await env.DB
    .prepare(
      `SELECT q.*, c.name AS customer_name, c.code AS customer_code, c.tax_code, c.phone, c.billing_address
         FROM quotes q JOIN customers c ON c.id = q.customer_id WHERE q.id = ?`,
    )
    .bind(quoteId)
    .first<any>();
  if (!q) throw notFound("quote_not_found", "Không tìm thấy báo giá");
  const { results } = await env.DB
    .prepare(`SELECT ql.*, p.name AS product_name, (SELECT g.name FROM product_groups g WHERE g.id = p.group_id) AS group_name FROM quote_lines ql JOIN products p ON p.id = ql.product_id WHERE ql.quote_id = ? ORDER BY ql.id`)
    .bind(quoteId)
    .all<any>();
  const lines: DocLine[] = [];
  for (const l of results) {
    const f = await displayFactor(env, l.product_id, l.unit);
    const unitPrice = Math.round((l.unit_price * f) / 1000);
    const qtyMilli = l.qty_milli == null ? null : Math.round((l.qty_milli * 1000) / f);
    lines.push({
      name: l.product_name + (l.note ? ` (${l.note})` : ""), group: l.group_name ?? null, unit: l.unit, qtyMilli, unitPrice, amount: l.qty_milli == null ? null : Math.round((l.unit_price * l.qty_milli) / 1000),
      ...(q.vat_by_line ? { vat: l.vat_rate_bp === -2 ? "KKK" : l.vat_rate_bp < 0 ? "KCT" : `${l.vat_rate_bp / 100}%` } : {}),
    });
  }
  const qVat: [string, number][] = [];
  if (q.vat_by_line) {
    const byRate = new Map<number, number>();
    for (const l of results) if (l.vat_rate_bp > 0) byRate.set(l.vat_rate_bp, (byRate.get(l.vat_rate_bp) ?? 0) + l.vat_amount);
    for (const [bp, v] of [...byRate].sort((a, b) => a[0] - b[0])) qVat.push([`Thuế GTGT ${bp / 100}%`, v]);
  }
  return render(env, {
    title: "Báo giá",
    code: q.code,
    metaLines: [`Ngày: ${fmtDate(q.valid_from)}   Hiệu lực đến: ${fmtDate(q.valid_until)}`],
    partyLines: [`Khách hàng: ${q.customer_name} (${q.customer_code})`, ...(q.tax_code ? [`MST: ${q.tax_code}`] : []), ...(q.billing_address ? [`Địa chỉ: ${q.billing_address}`] : [])],
    lines,
    totals: q.vat_by_line ? [["Cộng tiền hàng", q.subtotal], ...qVat, ["Tổng thanh toán", q.subtotal + q.vat_amount]] : [["Cộng tiền hàng", q.subtotal]],
    note: q.note,
  });
}

/** QR VietQR đúng số còn nợ + mã thanh toán SePay đang khớp (cùng nguồn với /sepay/invoices/:id/pay-info); đã thu đủ/đóng/không bật SePay → undefined. */
export async function invoicePayQr(env: Env, invoiceId: number): Promise<DocData["qr"]> {
  const cfg = await sepayConfig(env.DB);
  if (!cfg.enabled || !cfg.flow.b2b || !cfg.bank.account) return undefined;
  const st = await invoiceState(env.DB, "i.id = ?", invoiceId);
  if (!st || !st.customer_id || st.status !== "open" || st.os <= 0) return undefined;
  const code = await ensurePayCode(env.DB, "b2b", invoiceId);
  return {
    payload: buildVietQr({ bankBin: cfg.bank.bin, accountNo: cfg.bank.account, amount: st.os, content: code }),
    lines: ["Quét mã để chuyển khoản", `Số tiền còn nợ: ${fmtVnd(st.os)} đ`, `Nội dung: ${code}`, `STK ${cfg.bank.account}${cfg.bank.name ? " — " + cfg.bank.name : ""}`],
  };
}

/** Hệ số quy đổi đơn vị cho nhiều hàng một lần (tránh truy vấn từng dòng). */
async function loadFactors(env: Env, productIds: number[]): Promise<(productId: number | null, unit: string) => number> {
  const ids = [...new Set(productIds.filter((x) => x))];
  const m = new Map<string, number>();
  if (ids.length) {
    const { results } = await env.DB.prepare(`SELECT product_id, unit, factor_milli FROM product_units WHERE product_id ${IN_J}`).bind(jarr(ids)).all<{ product_id: number; unit: string; factor_milli: number }>();
    for (const r of results) m.set(`${r.product_id}|${r.unit}`, r.factor_milli);
  }
  return (pid, unit) => (pid ? m.get(`${pid}|${unit}`) ?? 1000 : 1000);
}

/** Dựng dữ liệu chứng từ cho các hoá đơn (theo thứ tự `ids`; id không tồn tại bị bỏ qua). Số truy vấn không phụ thuộc số hoá đơn, trừ mã QR. */
async function invoiceDocs(env: Env, ids: number[]): Promise<DocData[]> {
  if (!ids.length) return [];
  const invs = (
    await env.DB
      .prepare(`SELECT i.*, c.name AS customer_name, c.code AS customer_code, ad.code AS branch_code, ad.label AS branch_label, ad.address AS branch_address FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN customer_addresses ad ON ad.id = COALESCE(i.address_id, o.address_id) WHERE i.id ${IN_J}`)
      .bind(jarr(ids))
      .all<any>()
  ).results;
  const byId = new Map(invs.map((r) => [r.id as number, r]));
  const allLines = (await env.DB.prepare(`SELECT * FROM invoice_lines WHERE invoice_id ${IN_J} ORDER BY invoice_id, id`).bind(jarr(ids)).all<any>()).results;
  const factor = await loadFactors(env, allLines.map((l) => l.product_id));
  const cfg = await sepayConfig(env.DB);
  const qrOn = cfg.enabled && cfg.flow.b2b && !!cfg.bank.account;
  const docs: DocData[] = [];
  for (const invoiceId of ids) {
    const i = byId.get(invoiceId);
    if (!i) continue;
    const results = allLines.filter((l) => l.invoice_id === invoiceId);
    const lines: DocLine[] = results.map((l) => {
      const f = factor(l.product_id, l.unit);
      return {
        name: l.description, unit: l.unit, qtyMilli: Math.round((l.qty_milli * 1000) / f), unitPrice: Math.round((l.unit_price * f) / 1000), amount: l.amount,
        ...(i.vat_by_line ? { vat: l.vat_rate_bp === -2 ? "KKK" : l.vat_rate_bp < 0 ? "KCT" : `${l.vat_rate_bp / 100}%` } : {}),
      };
    });
    // tính thuế theo dòng: gom tiền thuế theo từng mức; đơn cũ giữ một dòng thuế cấp hoá đơn
    const vatTotals: [string, number][] = [];
    if (i.vat_by_line) {
      const byRate = new Map<number, number>();
      for (const l of results) if (l.vat_rate_bp > 0) byRate.set(l.vat_rate_bp, (byRate.get(l.vat_rate_bp) ?? 0) + l.vat_amount);
      for (const [bp, v] of [...byRate].sort((a, b) => a[0] - b[0])) vatTotals.push([`Thuế GTGT ${bp / 100}%`, v]);
    } else if (i.vat_amount) vatTotals.push([`Thuế GTGT (${i.vat_rate_bp / 100}%)`, i.vat_amount]);
    const buyer = i.buyer_name ?? i.customer_name;
    // SePay tắt / hoá đơn điều chỉnh / đã đóng: bỏ qua các truy vấn QR
    const qr = qrOn && i.kind !== "adjustment" && i.status === "open" ? await invoicePayQr(env, invoiceId) : undefined;
    const kindLabel = i.kind === "adjustment" ? "Hoá đơn điều chỉnh" : i.kind === "replacement" ? "Hoá đơn thay thế" : "Hoá đơn bán hàng";
    docs.push({
      title: kindLabel,
      code: i.code,
      metaLines: [
        `Ngày lập: ${fmtDate(i.issue_date)}   Hạn thanh toán: ${fmtDate(i.due_date)}`,
        ...(i.einvoice_no ? [`HĐĐT: ${i.einvoice_series ?? ""} ${i.einvoice_no}${i.einvoice_lookup_code ? `   Mã tra cứu: ${i.einvoice_lookup_code}` : ""}`] : ["(Bản thể hiện nội bộ, không thay thế hoá đơn điện tử)"]),
      ],
      partyLines: [`Khách hàng: ${buyer ?? "Khách lẻ"}`, ...(i.buyer_tax_code ? [`MST: ${i.buyer_tax_code}`] : []), ...(i.buyer_address ? [`Địa chỉ: ${i.buyer_address}`] : []), ...(i.branch_label ? [`Giao tại: ${i.print_title ? i.print_title + " — " : i.branch_code ? i.branch_code + " — " : ""}${i.branch_label}${i.branch_address ? " — " + i.branch_address : ""}`] : [])],
      printNote: i.print_note ? `Lưu ý giao hàng: ${i.print_note}` : null,
      lines,
      totals: [["Cộng tiền hàng", i.subtotal], ...vatTotals, ["Tổng thanh toán", i.total]],
      note: i.note,
      qr,
    });
  }
  return docs;
}

export async function renderInvoicePdf(env: Env, invoiceId: number): Promise<Uint8Array> {
  const [d] = await invoiceDocs(env, [invoiceId]);
  if (!d) throw notFound("invoice_not_found", "Không tìm thấy hoá đơn");
  return render(env, d);
}

/** Nhiều hoá đơn → một PDF, sắp theo khách rồi chi nhánh. Bỏ qua hoá đơn đã huỷ / không tồn tại. */
export async function renderInvoicesPdf(env: Env, invoiceIds: number[]): Promise<{ bytes: Uint8Array; count: number; skipped: number }> {
  const want = [...new Set(invoiceIds)];
  const { results } = await env.DB
    .prepare(
      `SELECT i.id FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id LEFT JOIN orders o ON o.id = i.order_id
         LEFT JOIN customer_addresses ad ON ad.id = COALESCE(i.address_id, o.address_id)
        WHERE i.id ${IN_J} AND i.status = 'open'
        ORDER BY COALESCE(c.name, ''), COALESCE(ad.code, ''), COALESCE(ad.label, ''), i.code`,
    )
    .bind(jarr(want))
    .all<{ id: number }>();
  const ids = results.map((r) => r.id);
  if (!ids.length) throw notFound("invoice_not_found", "Không có hoá đơn hợp lệ để in (không tồn tại hoặc đã huỷ)");
  const docs = await invoiceDocs(env, ids);
  return { bytes: await renderMany(env, `Hoá đơn bán hàng (${docs.length})`, docs), count: docs.length, skipped: want.length - docs.length };
}

/**
 * Phiếu giao hàng đơn sỉ → một PDF, mỗi đơn một phiếu bắt đầu ở trang mới, sắp theo ngày giao, khách, chi nhánh.
 * `withPrice` false → không in đơn giá / thành tiền / tổng. Không bao giờ in giá vốn.
 */
export async function renderDeliveryNotesPdf(env: Env, orderIds: number[], opt: { withPrice: boolean }): Promise<{ bytes: Uint8Array; count: number; skipped: number }> {
  const want = [...new Set(orderIds)];
  const orders = (
    await env.DB
      .prepare(
        `SELECT o.id, o.code, o.subtotal, o.discount, o.shipping_fee, o.total, o.note, o.delivery_date, o.delivery_window,
                cu.name AS customer_name, cu.code AS customer_code, cu.phone AS customer_phone,
                ad.code AS branch_code, ad.label AS branch_label, ad.address AS branch_address, ad.print_title, ad.print_note, ad.delivery_note,
                ct.name AS receiver_name, ct.phone AS receiver_phone
           FROM orders o LEFT JOIN customers cu ON cu.id = o.customer_id LEFT JOIN customer_addresses ad ON ad.id = o.address_id
           LEFT JOIN customer_contacts ct ON ct.id = ad.receiver_contact_id
          WHERE o.id ${IN_J} AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status <> 'cancelled'
          ORDER BY COALESCE(o.delivery_date, ''), COALESCE(cu.name, ''), COALESCE(ad.code, ''), COALESCE(ad.label, ''), o.id`,
      )
      .bind(jarr(want))
      .all<any>()
  ).results;
  if (!orders.length) throw notFound("order_not_found", "Không có đơn sỉ hợp lệ để in (không tồn tại hoặc đã huỷ)");
  const lines = (
    await env.DB
      .prepare(`SELECT ol.order_id, ol.product_id, ol.unit, ol.qty_milli, ol.unit_price, ol.line_total, ol.note, p.name AS product_name FROM order_lines ol JOIN products p ON p.id = ol.product_id WHERE ol.order_id ${IN_J} ORDER BY ol.order_id, ol.id`)
      .bind(jarr(orders.map((o) => o.id as number)))
      .all<any>()
  ).results;
  const factor = await loadFactors(env, lines.map((l) => l.product_id));
  const docs: DocData[] = orders.map((o) => {
    const dl: DocLine[] = lines
      .filter((l) => l.order_id === o.id)
      .map((l) => {
        const f = factor(l.product_id, l.unit);
        return { name: l.product_name + (l.note ? ` (${l.note})` : ""), unit: l.unit, qtyMilli: Math.round((l.qty_milli * 1000) / f), unitPrice: Math.round((l.unit_price * f) / 1000), amount: l.line_total };
      });
    const totals: [string, number][] = [["Cộng tiền hàng", o.subtotal]];
    if (o.discount) totals.push(["Giảm giá", -o.discount]);
    if (o.shipping_fee) totals.push(["Phí giao hàng", o.shipping_fee]);
    totals.push(["Tổng cộng", o.total]);
    const branch = [o.print_title || o.branch_code, o.branch_label].filter(Boolean).join(" — ");
    return {
      title: "Phiếu giao hàng",
      code: o.code,
      metaLines: [`Ngày giao: ${o.delivery_date ? fmtDate(o.delivery_date) : "—"}${o.delivery_window ? `   Khung giờ: ${o.delivery_window}` : ""}`],
      partyLines: [
        `Khách hàng: ${o.customer_name ?? "Khách lẻ"}${o.customer_code ? ` (${o.customer_code})` : ""}`,
        ...(branch ? [`Chi nhánh: ${branch}`] : []),
        ...(o.branch_address ? [`Địa chỉ giao: ${o.branch_address}`] : []),
        ...(o.receiver_name ? [`Người nhận: ${o.receiver_name}${o.receiver_phone ? ` · ${o.receiver_phone}` : ""}`] : o.customer_phone ? [`Điện thoại: ${o.customer_phone}`] : []),
        ...(o.delivery_note ? [`Ghi chú giao: ${o.delivery_note}`] : []),
      ],
      printNote: o.print_note ? `Lưu ý giao hàng: ${o.print_note}` : null,
      lines: dl,
      totals: opt.withPrice ? totals : [],
      note: o.note,
      noPrice: !opt.withPrice,
      signatures: ["Người giao hàng", "Người nhận hàng"],
    };
  });
  return { bytes: await renderMany(env, `Phiếu giao hàng (${docs.length})`, docs), count: docs.length, skipped: want.length - docs.length };
}
