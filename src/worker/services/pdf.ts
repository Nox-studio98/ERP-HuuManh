import { PDFDocument } from "pdf-lib";
import { vatSummary } from "../lib/customer-vat";
import fontkit from "@pdf-lib/fontkit";
import type { Env } from "../env";
import { AppError, notFound } from "../lib/errors";
import { buildVietQr } from "../../shop/worker/lib/vietqr";
import { IN_J, jarr } from "../lib/sql-in";
import { ensurePayCode, invoiceState, sepayConfig } from "./sepay";
import { PdfWriter, bankLines, openKit, wrapText, type Col, type PdfKit, type Row } from "./pdf-kit";
import { printProfile, type PrintProfile } from "./print-profile";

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

/** 1234567 → "1,234,567" */
export const fmtVnd = (n: number) => {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (n < 0 ? "-" : "") + s;
};
const fmtQty = (milli: number) => {
  const neg = milli < 0 ? "-" : "";
  const m = Math.abs(Math.round(milli));
  const frac = String(m % 1000).padStart(3, "0").replace(/0+$/, "");
  return neg + fmtVnd(Math.floor(m / 1000)) + (frac ? "." + frac : "");
};
/**
 * Ghi chú dưới ô tổng: số tổng đã gồm thuế GTGT của cả đơn. Không có tiền thuế (> 0) thì không ghi.
 * Mẫu in theo dòng của đơn dùng `vatRows` (có thuế suất theo loại khách, 12/12/2026).
 */
export function totalVatNote(vatAmount: number, label = "Tổng cộng"): string | null {
  return vatAmount > 0 ? `(${label} đã bao gồm thuế GTGT)` : null;
}

/** Dòng thuế GTGT ở ô tổng + ghi chú, theo các dòng của chứng từ: "Thuế GTGT 5%" / "Thuế GTGT KKKNT" (cả đơn một mức theo loại khách). */
export function vatRows(lines: { vat_rate_bp: number | null; vat_amount: number | null }[], totalLabel = "Tổng cộng"): { rows: [string, number][]; note: string | null } {
  const v = vatSummary(lines.map((l) => ({ vatRateBp: l.vat_rate_bp, vatAmount: l.vat_amount })), totalLabel);
  return v ? { rows: [[v.label, v.amount]], note: v.note } : { rows: [], note: null };
}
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
  /** Cột phải đầu phiếu, dưới "Số: ..." (ngày lập, hạn thanh toán...). */
  meta: string[];
  /** Dòng nhỏ dưới tiêu đề. */
  subtitle?: string[];
  /** Thông tin khách / nơi giao, xếp 2 cột. */
  party: { label: string; value: string; wide?: boolean; bold?: boolean }[];
  lines: DocLine[];
  totals: [string, number][];
  /** Số tiền đọc thành chữ (mặc định: dòng tổng cuối). */
  words?: number | null;
  note?: string | null;
  /** Mã VietQR (chuỗi EMVCo) + các dòng chú thích; in cạnh bảng tổng khi còn nợ. */
  qr?: { payload?: string; lines: string[] } | null;
  /** Ghi chú in riêng của chi nhánh giao (in nổi bật dưới phần khách hàng). */
  printNote?: string | null;
  /** Phiếu giao không in giá: bảng chỉ có STT | Tên hàng | ĐVT | Số lượng, không có phần tổng tiền. */
  noPrice?: boolean;
  /** Ô ký tên cuối chứng từ. */
  signatures?: string[];
  /** Ghi chú dưới ô tổng (đã gồm thuế GTGT x%); null = không có thuế. */
  vatNote?: string | null;
  /** Mẫu in gọn (PR #118, 13/12/2026): không in cột phải "Số: ..." ở đầu phiếu — mã phiếu + ngày nằm ngay dưới tiêu đề. */
  compactHead?: boolean;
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

export const wrap = wrapText;

async function render(env: Env, d: DocData): Promise<Uint8Array> {
  return renderMany(env, `${d.title} ${d.code}`, [d]);
}

/** Gộp nhiều chứng từ vào MỘT file PDF; mỗi chứng từ bắt đầu ở trang mới, đánh số trang riêng. */
async function renderMany(env: Env, title: string, docs: DocData[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await loadFonts(env, pdf);
  const kit = await openKit(env, pdf, fonts);
  pdf.setTitle(title);
  pdf.setProducer("Rau Huy Hùng ERP");
  for (const d of docs) drawDoc(kit, d);
  return pdf.save();
}

/** Vẽ một chứng từ (hoá đơn, báo giá, phiếu giao) theo khung kiểu A, bắt đầu từ một trang mới. */
function drawDoc(kit: PdfKit, d: DocData): void {
  const w = new PdfWriter(kit, { title: d.title, subtitle: d.subtitle, meta: d.compactHead ? d.meta : [`Số: ${d.code}`, ...d.meta], short: `${d.title} ${d.code}` });
  if (d.party.length) w.party(d.party);
  if (d.printNote) { w.para(d.printNote, { bold: true }); w.gap(2); }
  w.gap(2);
  const hasVat = d.lines.some((l) => l.vat != null);
  const cols: Col[] = d.noPrice
    ? [{ header: "STT", w: 30, align: "center" }, { header: "Tên hàng", w: 300, align: "left" }, { header: "ĐVT", w: 60, align: "center" }, { header: "Số lượng", w: 80, align: "right" }, { header: "Ghi chú", w: 90 }]
    : hasVat
      ? [{ header: "STT", w: 28, align: "center" }, { header: "Tên hàng", w: 170, align: "left" }, { header: "ĐVT", w: 40, align: "center" }, { header: "SL", w: 52, align: "right" }, { header: "Đơn giá", w: 72, align: "right" }, { header: "Thuế", w: 40, align: "center" }, { header: "Thành tiền", w: 90, align: "right" }]
      : [{ header: "STT", w: 28, align: "center" }, { header: "Tên hàng", w: 205, align: "left" }, { header: "ĐVT", w: 45, align: "center" }, { header: "SL", w: 58, align: "right" }, { header: "Đơn giá", w: 78, align: "right" }, { header: "Thành tiền", w: 96, align: "right" }];
  // Chỉ in tiêu đề nhóm khi có từ 2 nhóm trở lên và mỗi nhóm nằm liền nhau (không lặp tiêu đề)
  const grp = d.lines.map((l) => l.group ?? "");
  const runs = grp.filter((g, i) => i === 0 || g !== grp[i - 1]).length;
  const showGroups = new Set(grp).size >= 2 && runs === new Set(grp).size && d.lines.some((l) => l.group);
  const rows: Row[] = [];
  d.lines.forEach((l, i) => {
    if (showGroups && (i === 0 || grp[i] !== grp[i - 1])) rows.push({ group: grp[i] || "Khác" });
    const qty = l.qtyMilli == null ? "-" : fmtQty(l.qtyMilli);
    if (d.noPrice) rows.push([String(i + 1), l.name, l.unit, qty, ""]);
    else rows.push([String(i + 1), l.name, l.unit, qty, fmtVnd(l.unitPrice), ...(hasVat ? [l.vat ?? ""] : []), l.amount == null ? "-" : fmtVnd(l.amount)]);
  });
  const qtyTotal = d.lines.every((l) => l.qtyMilli != null) && new Set(d.lines.map((l) => l.unit)).size === 1 && d.lines.length > 1
    ? fmtQty(d.lines.reduce((a, l) => a + (l.qtyMilli ?? 0), 0)) : "";
  w.table(cols, rows, { empty: "Không có dòng hàng (xem ghi chú).", ...(d.noPrice ? { total: [["", `Cộng: ${d.lines.length} mặt hàng`, "", qtyTotal, ""]] } : {}) });
  if (!d.noPrice && d.totals.length) {
    w.payBlock(d.totals.map(([l, v]) => [l, fmtVnd(v)]), d.qr, d.vatNote ?? undefined);
    const grand = d.words !== undefined ? d.words : d.totals[d.totals.length - 1][1];
    if (grand != null) w.words(grand);
  } else if (d.qr) w.payBlock([], d.qr);
  if (d.note) w.para(d.note, { label: "Ghi chú:" });
  if (d.signatures?.length) w.signatures(d.signatures);
  w.finish();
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
      ...(q.vat_by_line ? { vat: l.vat_rate_bp === -2 ? "KKKNT" : l.vat_rate_bp < 0 ? "KCT" : `${l.vat_rate_bp / 100}%` } : {}),
    });
  }
  // một dòng thuế GTGT cho cả báo giá, ghi thuế suất theo loại khách ("Thuế GTGT 5%" / "Thuế GTGT KKKNT")
  const qv = q.vat_by_line ? vatRows(results, "Tổng thanh toán") : { rows: [] as [string, number][], note: null };
  return render(env, {
    title: "Báo giá",
    code: q.code,
    meta: [`Ngày: ${fmtDate(q.valid_from)}`, `Hiệu lực đến: ${fmtDate(q.valid_until)}`],
    subtitle: ["Đơn vị tính: đồng (VND)"],
    party: [
      { label: "Kính gửi", value: `${q.customer_name} (${q.customer_code})`, bold: true, wide: true },
      ...(q.tax_code ? [{ label: "MST", value: q.tax_code }] : []),
      ...(q.phone ? [{ label: "Điện thoại", value: q.phone }] : []),
      ...(q.billing_address ? [{ label: "Địa chỉ", value: q.billing_address, wide: true }] : []),
    ],
    lines,
    totals: q.vat_by_line ? [["Cộng tiền hàng", q.subtotal], ...qv.rows, ["Tổng thanh toán", q.subtotal + q.vat_amount]] : [["Cộng tiền hàng", q.subtotal]],
    vatNote: qv.note,
    // báo giá theo bảng giá (không có số lượng) → không đọc số tiền
    words: results.some((l) => l.qty_milli == null) ? null : undefined,
    note: q.note,
    signatures: ["Khách hàng xác nhận", "Người lập báo giá"],
  });
}

/** QR VietQR đúng số còn nợ + mã thanh toán SePay đang khớp (cùng nguồn với /sepay/invoices/:id/pay-info); đã thu đủ/đóng/không bật SePay → undefined. */
export async function invoicePayQr(env: Env, invoiceId: number): Promise<{ payload: string; lines: string[]; code: string; os: number } | undefined> {
  const cfg = await sepayConfig(env.DB);
  if (!cfg.enabled || !cfg.flow.b2b || !cfg.bank.account) return undefined;
  const st = await invoiceState(env.DB, "i.id = ?", invoiceId);
  if (!st || !st.customer_id || st.status !== "open" || st.os <= 0) return undefined;
  const code = await ensurePayCode(env.DB, "b2b", invoiceId);
  return {
    payload: buildVietQr({ bankBin: cfg.bank.bin, accountNo: cfg.bank.account, amount: st.os, content: code }),
    lines: ["Quét mã để chuyển khoản", `Số tiền còn nợ: ${fmtVnd(st.os)} đ`, `Nội dung: ${code}`, `STK ${cfg.bank.account}${cfg.bank.name ? " — " + cfg.bank.name : ""}`],
    code,
    os: st.os,
  };
}

/**
 * Ô thanh toán in cạnh bảng tổng của hoá đơn còn nợ:
 *  - Bật SePay: QR đúng số còn nợ + mã thanh toán tự khớp.
 *  - Chưa bật SePay nhưng có số tài khoản (Cài đặt): QR VietQR thường, nội dung = số hoá đơn (thu ngân tự đối soát).
 *  - Tắt "In số tài khoản" ở Cài đặt → In ấn: chỉ in QR, không in dòng ngân hàng / số tài khoản.
 */
async function invoiceQrBox(env: Env, prof: PrintProfile, inv: { id: number; code: string; status: string; kind: string }, sepayOn: boolean): Promise<DocData["qr"]> {
  if (inv.kind === "adjustment" || inv.status !== "open") return undefined;
  if (sepayOn) {
    const q = await invoicePayQr(env, inv.id);
    if (q) return { payload: q.payload, lines: bankLines(prof, { title: "Quét mã để chuyển khoản", content: q.code, amount: `${fmtVnd(q.os)} đ (còn nợ)` }) };
  }
  if (!prof.bank) return undefined;
  const st = await invoiceState(env.DB, "i.id = ?", inv.id);
  if (!st || st.os <= 0) return undefined;
  return {
    payload: buildVietQr({ bankBin: prof.bank.bin, accountNo: prof.bank.account, amount: st.os, content: inv.code.replace(/[^0-9A-Za-z]/g, "") }),
    lines: bankLines(prof, { title: "Chuyển khoản thanh toán", content: inv.code.replace(/[^0-9A-Za-z]/g, ""), amount: `${fmtVnd(st.os)} đ (còn nợ)` }),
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
  const prof = await printProfile(env);
  const docs: DocData[] = [];
  for (const invoiceId of ids) {
    const i = byId.get(invoiceId);
    if (!i) continue;
    const results = allLines.filter((l) => l.invoice_id === invoiceId);
    const lines: DocLine[] = results.map((l) => {
      const f = factor(l.product_id, l.unit);
      return {
        name: l.description, unit: l.unit, qtyMilli: Math.round((l.qty_milli * 1000) / f), unitPrice: Math.round((l.unit_price * f) / 1000), amount: l.amount,
        ...(i.vat_by_line ? { vat: l.vat_rate_bp === -2 ? "KKKNT" : l.vat_rate_bp < 0 ? "KCT" : `${l.vat_rate_bp / 100}%` } : {}),
      };
    });
    // một dòng thuế GTGT cho cả hoá đơn, ghi thuế suất theo loại khách; hoá đơn cũ (thuế cấp hoá đơn) theo mức của hoá đơn
    const iv = vatRows(i.vat_by_line ? results : [{ vat_rate_bp: i.vat_rate_bp ?? 0, vat_amount: i.vat_amount ?? 0 }], "Tổng thanh toán");
    const buyer = i.buyer_name ?? i.customer_name;
    const qr = await invoiceQrBox(env, prof, i, qrOn);
    const kindLabel = i.kind === "adjustment" ? "Hoá đơn điều chỉnh" : i.kind === "replacement" ? "Hoá đơn thay thế" : "Hoá đơn bán hàng";
    const branch = i.branch_label ? `${i.print_title ? i.print_title + " — " : i.branch_code ? i.branch_code + " — " : ""}${i.branch_label}${i.branch_address ? " — " + i.branch_address : ""}` : null;
    docs.push({
      title: kindLabel,
      code: i.code,
      meta: [`Ngày lập: ${fmtDate(i.issue_date)}`, ...(i.due_date ? [`Hạn thanh toán: ${fmtDate(i.due_date)}`] : [])],
      subtitle: i.einvoice_no
        ? [`Hoá đơn điện tử: ${i.einvoice_series ?? ""} ${i.einvoice_no}${i.einvoice_lookup_code ? ` · Mã tra cứu: ${i.einvoice_lookup_code}` : ""}`]
        : ["(Bản thể hiện nội bộ, không thay thế hoá đơn điện tử)"],
      party: [
        { label: "Khách hàng", value: buyer ?? "Khách lẻ", bold: true, wide: !i.buyer_tax_code },
        ...(i.buyer_tax_code ? [{ label: "MST", value: i.buyer_tax_code }] : []),
        ...(i.buyer_address ? [{ label: "Địa chỉ", value: i.buyer_address, wide: true }] : []),
        ...(branch ? [{ label: "Giao tại", value: branch, wide: true }] : []),
      ],
      printNote: i.print_note ? `Lưu ý giao hàng: ${i.print_note}` : null,
      lines,
      totals: [["Cộng tiền hàng", i.subtotal], ...iv.rows, ["Tổng thanh toán", i.total]],
      vatNote: iv.note,
      note: i.note,
      qr,
      signatures: ["Người mua hàng", "Người giao hàng", "Người bán hàng"],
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
      .prepare(`SELECT ol.order_id, ol.product_id, ol.unit, ol.qty_milli, ol.unit_price, ol.line_total, ol.vat_rate_bp, ol.vat_amount, ol.note, p.name AS product_name FROM order_lines ol JOIN products p ON p.id = ol.product_id WHERE ol.order_id ${IN_J} ORDER BY ol.order_id, ol.id`)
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
    // một dòng thuế GTGT cho cả đơn, ghi thuế suất theo loại khách (đơn sỉ lưu thuế cộng thêm theo dòng; tổng đơn = tiền hàng + thuế)
    const ov = vatRows(lines.filter((l) => l.order_id === o.id));
    totals.push(...ov.rows);
    if (o.shipping_fee) totals.push(["Phí giao hàng", o.shipping_fee]);
    totals.push(["Tổng cộng", o.total]);
    const branch = [o.print_title || o.branch_code, o.branch_label].filter(Boolean).join(" — ");
    return {
      title: "Phiếu giao hàng",
      code: o.code,
      meta: [`Ngày giao: ${o.delivery_date ? fmtDate(o.delivery_date) : "—"}`, ...(o.delivery_window ? [`Khung giờ: ${o.delivery_window}`] : [])],
      subtitle: opt.withPrice ? [] : ["(Bản không in giá)"],
      party: [
        { label: "Khách hàng", value: `${o.customer_name ?? "Khách lẻ"}${o.customer_code ? ` (${o.customer_code})` : ""}`, bold: true, wide: !branch },
        ...(branch ? [{ label: "Chi nhánh", value: branch }] : []),
        ...(o.branch_address ? [{ label: "Địa chỉ giao", value: o.branch_address, wide: true }] : []),
        ...(o.receiver_name ? [{ label: "Người nhận", value: `${o.receiver_name}${o.receiver_phone ? ` · ${o.receiver_phone}` : ""}`, wide: true }] : o.customer_phone ? [{ label: "Điện thoại", value: o.customer_phone, wide: true }] : []),
        ...(o.delivery_note ? [{ label: "Ghi chú giao", value: o.delivery_note, wide: true }] : []),
      ],
      printNote: o.print_note ? `Lưu ý giao hàng: ${o.print_note}` : null,
      lines: dl,
      totals: opt.withPrice ? totals : [],
      vatNote: ov.note,
      note: o.note,
      noPrice: !opt.withPrice,
      signatures: ["Người nhận hàng", "Người giao hàng", "Người lập phiếu"],
    };
  });
  return { bytes: await renderMany(env, `Phiếu giao hàng (${docs.length})`, docs), count: docs.length, skipped: want.length - docs.length };
}

const fmtDateTimeVn = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return fmtDate(iso);
  const d = new Date(ms + 7 * 3600_000).toISOString();
  return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
};

/**
 * In hàng loạt hoá đơn bán hàng / phiếu trả hàng từ danh sách đơn (luồng 1 bước, mẫu in gọn PR #118):
 * một PDF, mỗi đơn bắt đầu ở trang mới, sắp theo khách rồi chi nhánh. Không bao giờ in giá vốn.
 */
export async function renderOrdersPdf(env: Env, orderIds: number[]): Promise<{ bytes: Uint8Array; count: number; skipped: number }> {
  const want = [...new Set(orderIds)];
  const orders = (
    await env.DB
      .prepare(
        `SELECT o.id, o.code, o.channel, o.kind, o.status, o.subtotal, o.discount, o.total, o.note, o.created_at, o.completed_at,
                COALESCE(cu.name, o.receiver_name) AS customer_name,
                ad.code AS branch_code, ad.label AS branch_label, ad.address AS branch_address, ad.print_note
           FROM orders o LEFT JOIN customers cu ON cu.id = o.customer_id LEFT JOIN customer_addresses ad ON ad.id = o.address_id
          WHERE o.id ${IN_J} AND o.status NOT IN ('draft','cancelled')
          ORDER BY COALESCE(cu.name, o.receiver_name, ''), COALESCE(ad.code, ''), COALESCE(ad.label, ''), o.id`,
      )
      .bind(jarr(want))
      .all<any>()
  ).results;
  if (!orders.length) throw notFound("order_not_found", "Không có đơn hợp lệ để in (không tồn tại hoặc đã huỷ)");
  const oids = orders.map((o) => o.id as number);
  const lines = (
    await env.DB
      .prepare(
        `SELECT ol.order_id, ol.product_id, ol.unit, ol.qty_milli, ol.unit_price, ol.discount, ol.line_total, ol.vat_rate_bp, ol.vat_amount, ol.note, p.name AS product_name
           FROM order_lines ol JOIN products p ON p.id = ol.product_id
          WHERE ol.order_id ${IN_J} ORDER BY ol.order_id, ol.id`,
      )
      .bind(jarr(oids))
      .all<any>()
  ).results;
  const charges = (
    await env.DB
      .prepare(`SELECT order_id, name, amount FROM order_charges WHERE order_id ${IN_J} ORDER BY order_id, id`)
      .bind(jarr(oids))
      .all<{ order_id: number; name: string; amount: number }>()
  ).results;
  const factor = await loadFactors(env, lines.map((l) => l.product_id));
  const docs: DocData[] = orders.map((o) => {
    const isReturn = o.kind === "return";
    const oLines = lines.filter((l) => l.order_id === o.id);
    const oCharges = charges.filter((ch) => ch.order_id === o.id);
    const hasVat = oLines.some((l) => (l.vat_amount ?? 0) > 0 && (l.vat_rate_bp ?? 0) > 0);
    const dl: DocLine[] = oLines.map((l) => {
      const f = factor(l.product_id, l.unit);
      // POS lưu line_total đã gồm thuế cộng thêm và sau giảm giá; B2B lưu line_total trước thuế
      const gross = o.channel === "b2b" ? (l.line_total ?? 0) + (l.discount ?? 0) : (l.line_total ?? 0) - (l.vat_amount ?? 0) + (l.discount ?? 0);
      return {
        name: l.product_name + (l.note ? ` (${l.note})` : ""),
        unit: l.unit,
        qtyMilli: Math.round((l.qty_milli * 1000) / f),
        unitPrice: Math.round((l.unit_price * f) / 1000),
        amount: gross,
        ...(hasVat ? { vat: (l.vat_amount ?? 0) > 0 && (l.vat_rate_bp ?? 0) > 0 ? `${l.vat_rate_bp / 100}%` : "-" } : {}),
      };
    });
    const ov = vatRows(oLines, isReturn ? "Tổng tiền trả" : "Tổng cộng");
    const totals: [string, number][] = [["Tiền hàng", o.subtotal ?? 0]];
    if (o.discount) totals.push(["Giảm giá", -o.discount]);
    totals.push(...ov.rows);
    for (const ch of oCharges) totals.push([ch.name, ch.amount]);
    totals.push([isReturn ? "TỔNG TIỀN TRẢ" : "TỔNG CỘNG", o.total ?? 0]);
    const branch = [o.branch_label, o.branch_address].filter(Boolean).join(" - ");
    const customer = o.customer_name || "Khách lẻ";
    return {
      title: isReturn ? "Phiếu trả hàng" : "Hoá đơn bán hàng",
      code: o.code,
      compactHead: true,
      meta: [],
      subtitle: [`Mã phiếu: ${o.code} · Ngày: ${fmtDateTimeVn(o.completed_at ?? o.created_at)}`],
      party: [{ label: "Khách hàng", value: branch ? `${customer} — ${branch}` : customer, bold: true, wide: true }],
      printNote: o.print_note ? `Lưu ý giao hàng: ${o.print_note}` : null,
      lines: dl,
      totals,
      vatNote: ov.note,
      words: o.total ? Math.abs(o.total) : null,
      note: o.note,
      qr: null,
      signatures: isReturn ? ["Khách hàng", "Người lập phiếu"] : ["Người mua hàng", "Người bán hàng"],
    };
  });
  return { bytes: await renderMany(env, `Hoá đơn bán hàng (${docs.length})`, docs), count: docs.length, skipped: want.length - docs.length };
}
