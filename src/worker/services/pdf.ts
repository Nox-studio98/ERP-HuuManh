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
 * PDF A4 (báo giá / hoá đơn / phiếu giao hàng). Font Unicode tiếng Việt lấy từ R2 (không commit font vào repo):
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
export const fmtQty = (milli: number) => {
  const neg = milli < 0 ? "-" : "";
  const m = Math.abs(Math.round(milli));
  const frac = String(m % 1000).padStart(3, "0").replace(/0+$/, "");
  return neg + fmtVnd(Math.floor(m / 1000)) + (frac ? "." + frac : "");
};
/** Cộng tổng số lượng (theo đơn vị hiển thị của từng dòng, kể cả khi trộn kg / quả / mớ). */
export function sumQtyMilli(lines: { qtyMilli: number | null }[]): number | null {
  let sum = 0;
  let count = 0;
  for (const l of lines) {
    if (l.qtyMilli != null) { sum += l.qtyMilli; count++; }
  }
  return count > 0 ? sum : null;
}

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

const fmtDateVn = (iso: string | null | undefined) => {
  if (!iso) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fmtDate(iso);
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return fmtDate(iso);
  const d = new Date(ms + 7 * 3600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
};

interface DocLine {
  name: string;
  note?: string | null;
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
  /** Cột phải đầu phiếu (chỉ dùng cho báo giá; hoá đơn & phiếu giao để rỗng theo mẫu mới). */
  meta: string[];
  /** Dòng nhỏ dưới tiêu đề / mã phiếu. */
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
  /** Ghi chú in riêng của chi nhánh giao (in nổi bật cuối khung khách hàng). */
  printNote?: string | null;
  /** Phiếu giao không in giá: bảng chỉ có STT | Tên hàng | ĐVT | Số lượng | Ghi chú, không có phần tổng tiền. */
  noPrice?: boolean;
  /** Ô ký tên cuối chứng từ. */
  signatures?: string[];
  /** Ghi chú dưới ô tổng (đã gồm thuế GTGT x%); null = không có thuế. */
  vatNote?: string | null;
  /** Mẫu mới (23/12/2026): đầu phiếu chỉ thông tin cửa hàng, mã phiếu ngay dưới tiêu đề, khung khách hàng, thanh thông tin phiếu 4 ô, bảng có cột Ghi chú + dòng TỔNG CỘNG. */
  showDocInfo?: boolean;
  /** Ngày giao (hiển thị trong ô Ngày giao của thanh Thông tin phiếu). */
  deliveryDate?: string | null;
  /** Tổng tiền hàng hiển thị trên dòng TỔNG CỘNG cuối bảng. */
  subtotalAmount?: number | null;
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
  const qtyTotalMilli = sumQtyMilli(d.lines);
  const qtyTotalText = qtyTotalMilli != null ? fmtQty(qtyTotalMilli) : "";
  const w = new PdfWriter(kit, {
    title: d.title,
    ...(d.showDocInfo ? { codeLine: d.code } : {}),
    subtitle: d.subtitle,
    meta: d.showDocInfo ? [] : [`Số: ${d.code}`, ...d.meta],
    short: `${d.title} ${d.code}`,
  });

  if (d.showDocInfo) {
    w.partyBox(d.party, "Thông tin khách hàng", d.printNote);
    w.docInfo([
      { label: "Mã phiếu", value: d.code },
      { label: "Ngày giao", value: d.deliveryDate || "—" },
      { label: "Tổng số mặt hàng", value: String(d.lines.length), center: true },
      { label: "Tổng số lượng", value: qtyTotalText || "—", center: true },
    ]);
  } else {
    if (d.party.length) w.party(d.party);
    if (d.printNote) { w.para(d.printNote, { bold: true }); w.gap(2); }
    w.gap(2);
  }

  const hasVat = d.lines.some((l) => l.vat != null);
  const showNoteCol = !!d.showDocInfo;
  const cols: Col[] = d.noPrice
    ? [{ header: "STT", w: 28, align: "center" }, { header: "Tên hàng", w: 270, align: "left" }, { header: "ĐVT", w: 50, align: "center" }, { header: "Số lượng", w: 72, align: "right" }, { header: "Ghi chú", w: 103 }]
    : hasVat
      ? showNoteCol
        ? [{ header: "STT", w: 24, align: "center" }, { header: "Tên hàng", w: 155, align: "left" }, { header: "ĐVT", w: 36, align: "center" }, { header: "SL", w: 46, align: "right" }, { header: "Đơn giá", w: 66, align: "right" }, { header: "Thuế", w: 38, align: "center" }, { header: "Thành tiền", w: 78, align: "right" }, { header: "Ghi chú", w: 80 }]
        : [{ header: "STT", w: 28, align: "center" }, { header: "Tên hàng", w: 170, align: "left" }, { header: "ĐVT", w: 40, align: "center" }, { header: "SL", w: 52, align: "right" }, { header: "Đơn giá", w: 72, align: "right" }, { header: "Thuế", w: 40, align: "center" }, { header: "Thành tiền", w: 90, align: "right" }]
      : showNoteCol
        ? [{ header: "STT", w: 26, align: "center" }, { header: "Tên hàng", w: 185, align: "left" }, { header: "ĐVT", w: 42, align: "center" }, { header: "Số lượng", w: 54, align: "right" }, { header: "Đơn giá", w: 70, align: "right" }, { header: "Thành tiền", w: 82, align: "right" }, { header: "Ghi chú", w: 64 }]
        : [{ header: "STT", w: 28, align: "center" }, { header: "Tên hàng", w: 205, align: "left" }, { header: "ĐVT", w: 45, align: "center" }, { header: "SL", w: 58, align: "right" }, { header: "Đơn giá", w: 78, align: "right" }, { header: "Thành tiền", w: 96, align: "right" }];

  // Chỉ in tiêu đề nhóm khi có từ 2 nhóm trở lên và mỗi nhóm nằm liền nhau (không lặp tiêu đề)
  const grp = d.lines.map((l) => l.group ?? "");
  const runs = grp.filter((g, i) => i === 0 || g !== grp[i - 1]).length;
  const showGroups = new Set(grp).size >= 2 && runs === new Set(grp).size && d.lines.some((l) => l.group);
  const rows: Row[] = [];
  d.lines.forEach((l, i) => {
    if (showGroups && (i === 0 || grp[i] !== grp[i - 1])) rows.push({ group: grp[i] || "Khác" });
    const qty = l.qtyMilli == null ? "-" : fmtQty(l.qtyMilli);
    const note = l.note ?? "";
    if (d.noPrice) rows.push([String(i + 1), l.name, l.unit, qty, note]);
    else rows.push([
      String(i + 1),
      showNoteCol ? l.name : l.name + (note ? ` (${note})` : ""),
      l.unit,
      qty,
      fmtVnd(l.unitPrice),
      ...(hasVat ? [l.vat ?? ""] : []),
      l.amount == null ? "-" : fmtVnd(l.amount),
      ...(showNoteCol ? [note] : []),
    ]);
  });

  const subtotalVal = d.subtotalAmount ?? (d.lines.every((l) => l.amount != null) ? d.lines.reduce((a, l) => a + (l.amount ?? 0), 0) : null);
  const totalLabel = d.lines.length ? `TỔNG CỘNG (${d.lines.length} mặt hàng)` : "TỔNG CỘNG";
  const totalRow = d.showDocInfo || d.noPrice
    ? {
        mergeCols: 3,
        label: totalLabel,
        cells: d.noPrice
          ? [qtyTotalText, ""]
          : [qtyTotalText, "", ...(hasVat ? [""] : []), subtotalVal != null ? fmtVnd(subtotalVal) : "", ...(showNoteCol ? [""] : [])],
      }
    : undefined;

  w.table(cols, rows, { empty: "Không có dòng hàng (xem ghi chú).", ...(totalRow ? { totalRow } : {}) });
  if (!d.noPrice && d.totals.length) {
    w.payBlock(d.totals.map(([l, v]) => [l, fmtVnd(v)]), d.qr, d.vatNote ?? undefined);
    const grand = d.words !== undefined ? d.words : d.totals[d.totals.length - 1][1];
    if (grand != null) w.words(grand);
  } else if (d.qr) w.payBlock([], d.qr);
  if (d.note && !d.showDocInfo) w.para(d.note, { label: "Ghi chú:" });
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
    const unitPrice = f === 1000 ? l.unit_price : Math.round((l.unit_price * f) / 1000);
    const qtyMilli = l.qty_milli == null ? null : Math.round((l.qty_milli * 1000) / f);
    const amount = qtyMilli == null ? null : Math.round((unitPrice * qtyMilli) / 1000);
    lines.push({
      name: l.product_name, note: l.note ?? null, group: l.group_name ?? null, unit: l.unit, qtyMilli, unitPrice, amount,
      ...(q.vat_by_line ? { vat: l.vat_rate_bp === -2 ? "KKKNT" : l.vat_rate_bp < 0 ? "KCT" : `${l.vat_rate_bp / 100}%` } : {}),
    });
  }
  // một dòng thuế GTGT cho cả báo giá, ghi thuế suất theo loại khách ("Thuế GTGT 5%" / "Thuế GTGT KKKNT")
  const qv = q.vat_by_line ? vatRows(results, "Tổng thanh toán") : { rows: [] as [string, number][], note: null };
  return render(env, {
    title: "Báo giá",
    code: q.code,
    meta: [`Hiệu lực từ: ${fmtDate(q.valid_from)}`, `Hiệu lực đến: ${fmtDate(q.valid_until)}`],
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
      .prepare(
        `SELECT i.*, c.name AS customer_name, c.code AS customer_code, c.phone AS customer_phone,
                o.channel AS order_channel, o.delivery_date, o.delivery_window,
                ad.code AS branch_code, ad.label AS branch_label, ad.address AS branch_address
           FROM invoices i
           LEFT JOIN customers c ON c.id = i.customer_id
           LEFT JOIN orders o ON o.id = i.order_id
           LEFT JOIN customer_addresses ad ON ad.id = COALESCE(i.address_id, o.address_id)
          WHERE i.id ${IN_J}`,
      )
      .bind(jarr(ids))
      .all<any>()
  ).results;
  const byId = new Map(invs.map((r) => [r.id as number, r]));
  const allLines = (
    await env.DB
      .prepare(`SELECT il.*, ol.note AS line_note FROM invoice_lines il LEFT JOIN order_lines ol ON ol.id = il.order_line_id WHERE il.invoice_id ${IN_J} ORDER BY il.invoice_id, il.id`)
      .bind(jarr(ids))
      .all<any>()
  ).results;
  // Hoá đơn bán ghi nợ POS (hoặc hoá đơn đã xoá invoice_lines sau khi sửa đơn) chưa phát hành HĐĐT chưa có dòng ở invoice_lines
  // → fallback đọc trực tiếp order_lines của đơn gốc để PDF luôn đầy đủ chi tiết hàng hoá.
  const invIdsWithLines = new Set(allLines.map((l) => l.invoice_id as number));
  const fallbackOrderIds = [
    ...new Set(
      invs
        .filter((i) => i.kind !== "adjustment" && i.order_id != null && !invIdsWithLines.has(i.id as number))
        .map((i) => i.order_id as number),
    ),
  ];
  const fallbackOrderLines = fallbackOrderIds.length
    ? (
        await env.DB
          .prepare(
            `SELECT ol.order_id, ol.product_id, ol.unit, ol.qty_milli, ol.unit_price, ol.discount, ol.line_total, ol.vat_rate_bp, ol.vat_amount, ol.note, p.name AS product_name
               FROM order_lines ol JOIN products p ON p.id = ol.product_id
              WHERE ol.order_id ${IN_J} ORDER BY ol.order_id, ol.id`,
          )
          .bind(jarr(fallbackOrderIds))
          .all<any>()
      ).results
    : [];
  const factor = await loadFactors(env, [...allLines.map((l) => l.product_id), ...fallbackOrderLines.map((l) => l.product_id)]);
  const cfg = await sepayConfig(env.DB);
  const qrOn = cfg.enabled && cfg.flow.b2b && !!cfg.bank.account;
  const prof = await printProfile(env);
  const docs: DocData[] = [];
  for (const invoiceId of ids) {
    const i = byId.get(invoiceId);
    if (!i) continue;
    const results = allLines.filter((l) => l.invoice_id === invoiceId);
    let lines: DocLine[];
    let docSubtotal = i.subtotal;
    let iv: { rows: [string, number][]; note: string | null };
    if (results.length > 0) {
      lines = results.map((l) => {
        const f = factor(l.product_id, l.unit);
        return {
          name: l.description,
          note: l.line_note ?? null,
          unit: l.unit,
          qtyMilli: Math.round((l.qty_milli * 1000) / f),
          unitPrice: Math.round((l.unit_price * f) / 1000),
          amount: l.amount,
          ...(i.vat_by_line ? { vat: l.vat_rate_bp === -2 ? "KKKNT" : l.vat_rate_bp < 0 ? "KCT" : `${l.vat_rate_bp / 100}%` } : {}),
        };
      });
      // một dòng thuế GTGT cho cả hoá đơn, ghi thuế suất theo loại khách; hoá đơn cũ (thuế cấp hoá đơn) theo mức của hoá đơn
      iv = vatRows(i.vat_by_line ? results : [{ vat_rate_bp: i.vat_rate_bp ?? 0, vat_amount: i.vat_amount ?? 0 }], "Tổng thanh toán");
    } else if (i.kind !== "adjustment" && i.order_id != null) {
      const oLines = fallbackOrderLines.filter((l) => l.order_id === i.order_id);
      const hasVat = oLines.some((l) => (l.vat_amount ?? 0) > 0 && (l.vat_rate_bp ?? 0) > 0);
      lines = oLines.map((l) => {
        const f = factor(l.product_id, l.unit);
        const net = i.order_channel === "b2b" ? (l.line_total ?? 0) : (l.line_total ?? 0) - (l.vat_amount ?? 0);
        return {
          name: l.product_name,
          note: l.note ?? null,
          unit: l.unit,
          qtyMilli: Math.round((l.qty_milli * 1000) / f),
          unitPrice: Math.round((l.unit_price * f) / 1000),
          amount: net,
          ...(hasVat ? { vat: (l.vat_amount ?? 0) > 0 && (l.vat_rate_bp ?? 0) > 0 ? `${l.vat_rate_bp / 100}%` : "-" } : {}),
        };
      });
      const oLinesTotal = oLines.reduce((s, l) => s + Number(l.line_total ?? 0), 0);
      const oLinesVat = oLines.reduce((s, l) => s + Number(l.vat_amount ?? 0), 0);
      if ((i.vat_amount ?? 0) === 0 && hasVat && oLinesVat > 0 && oLinesTotal === i.total) {
        docSubtotal = i.total - oLinesVat;
        iv = vatRows(oLines, "Tổng thanh toán");
      } else {
        iv = vatRows([{ vat_rate_bp: i.vat_rate_bp ?? 0, vat_amount: i.vat_amount ?? 0 }], "Tổng thanh toán");
      }
    } else {
      lines = [];
      iv = vatRows([{ vat_rate_bp: i.vat_rate_bp ?? 0, vat_amount: i.vat_amount ?? 0 }], "Tổng thanh toán");
    }
    const buyer = i.buyer_name ?? i.customer_name;
    const qr = await invoiceQrBox(env, prof, i, qrOn);
    const kindLabel = i.kind === "adjustment" ? "Hoá đơn điều chỉnh" : i.kind === "replacement" ? "Hoá đơn thay thế" : "Hoá đơn bán hàng";
    const branch = i.branch_label ? `${i.print_title ? i.print_title + " — " : i.branch_code ? i.branch_code + " — " : ""}${i.branch_label}` : null;
    const addr = i.branch_address || i.buyer_address || null;
    const deliveryDate = i.delivery_date
      ? `${fmtDate(i.delivery_date)}${i.delivery_window ? ` · ${i.delivery_window}` : ""}`
      : fmtDate(i.issue_date);
    docs.push({
      title: kindLabel,
      code: i.code,
      showDocInfo: true,
      deliveryDate,
      subtotalAmount: docSubtotal,
      meta: [],
      subtitle: i.einvoice_no
        ? [`Hoá đơn điện tử: ${i.einvoice_series ?? ""} ${i.einvoice_no}${i.einvoice_lookup_code ? ` · Mã tra cứu: ${i.einvoice_lookup_code}` : ""}`]
        : ["(Bản thể hiện nội bộ, không thay thế hoá đơn điện tử)"],
      party: [
        { label: "Khách hàng", value: buyer ?? "Khách lẻ", bold: true, wide: !i.customer_phone && !i.buyer_tax_code },
        ...(i.customer_phone ? [{ label: "Điện thoại", value: i.customer_phone }] : []),
        ...(i.buyer_tax_code ? [{ label: "MST", value: i.buyer_tax_code }] : []),
        ...(branch ? [{ label: "Chi nhánh", value: branch, wide: !i.due_date }] : []),
        ...(i.due_date ? [{ label: "Hạn thanh toán", value: fmtDate(i.due_date) }] : []),
        ...(addr ? [{ label: "Địa chỉ", value: addr, wide: true }] : []),
        ...(i.note ? [{ label: "Ghi chú", value: i.note, wide: true }] : []),
      ],
      printNote: i.print_note ? `Lưu ý giao hàng: ${i.print_note}` : null,
      lines,
      totals: [["Cộng tiền hàng", docSubtotal], ...iv.rows, ["Tổng thanh toán", i.total]],
      vatNote: iv.note,
      note: null,
      qr,
      signatures: ["Người bán hàng", "Người giao hàng", "Người mua hàng"],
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
        return {
          name: l.product_name,
          note: l.note ?? null,
          unit: l.unit,
          qtyMilli: Math.round((l.qty_milli * 1000) / f),
          unitPrice: Math.round((l.unit_price * f) / 1000),
          amount: l.line_total,
        };
      });
    const totals: [string, number][] = [["Cộng tiền hàng", o.subtotal]];
    if (o.discount) totals.push(["Giảm giá", -o.discount]);
    // một dòng thuế GTGT cho cả đơn, ghi thuế suất theo loại khách (đơn sỉ lưu thuế cộng thêm theo dòng; tổng đơn = tiền hàng + thuế)
    const ov = vatRows(lines.filter((l) => l.order_id === o.id));
    totals.push(...ov.rows);
    if (o.shipping_fee) totals.push(["Phí giao hàng", o.shipping_fee]);
    totals.push(["TỔNG CỘNG", o.total]);
    const branch = [o.print_title || o.branch_code, o.branch_label].filter(Boolean).join(" — ");
    const combinedNote = [o.delivery_note, o.note].filter(Boolean).join(" · ");
    const deliveryDate = o.delivery_date
      ? `${fmtDate(o.delivery_date)}${o.delivery_window ? ` · ${o.delivery_window}` : ""}`
      : "—";
    return {
      title: "Phiếu giao hàng",
      code: o.code,
      showDocInfo: true,
      deliveryDate,
      subtotalAmount: o.subtotal,
      meta: [],
      subtitle: opt.withPrice ? [] : ["(Bản không in giá)"],
      party: [
        { label: "Khách hàng", value: `${o.customer_name ?? "Khách lẻ"}${o.customer_code ? ` (${o.customer_code})` : ""}`, bold: true, wide: !branch },
        ...(branch ? [{ label: "Chi nhánh", value: branch }] : []),
        ...(o.branch_address ? [{ label: "Địa chỉ giao", value: o.branch_address, wide: true }] : []),
        ...(o.receiver_name ? [{ label: "Người nhận", value: `${o.receiver_name}${o.receiver_phone ? ` · ${o.receiver_phone}` : ""}`, wide: true }] : o.customer_phone ? [{ label: "Điện thoại", value: o.customer_phone, wide: true }] : []),
        ...(combinedNote ? [{ label: "Ghi chú", value: combinedNote, wide: true }] : []),
      ],
      printNote: o.print_note ? `Lưu ý giao hàng: ${o.print_note}` : null,
      lines: dl,
      totals: opt.withPrice ? totals : [],
      vatNote: ov.note,
      note: null,
      noPrice: !opt.withPrice,
      signatures: ["Người nhận hàng", "Người giao hàng", "Người lập phiếu"],
    };
  });
  return { bytes: await renderMany(env, `Phiếu giao hàng (${docs.length})`, docs), count: docs.length, skipped: want.length - docs.length };
}

/**
 * In hàng loạt hoá đơn bán hàng / phiếu trả hàng từ danh sách đơn:
 * một PDF, mỗi đơn bắt đầu ở trang mới, sắp theo khách rồi chi nhánh. Không bao giờ in giá vốn.
 */
export async function renderOrdersPdf(env: Env, orderIds: number[]): Promise<{ bytes: Uint8Array; count: number; skipped: number }> {
  const want = [...new Set(orderIds)];
  const orders = (
    await env.DB
      .prepare(
        `SELECT o.id, o.code, o.channel, o.kind, o.status, o.subtotal, o.discount, o.total, o.note,
                o.created_at, o.completed_at, o.delivery_date, o.delivery_window, o.ship_address, o.receiver_phone,
                COALESCE(cu.name, o.receiver_name) AS customer_name,
                cu.phone AS customer_phone, cu.billing_address, cu.tax_code AS customer_tax_code,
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
        name: l.product_name,
        note: l.note ?? null,
        unit: l.unit,
        qtyMilli: Math.round((l.qty_milli * 1000) / f),
        unitPrice: Math.round((l.unit_price * f) / 1000),
        amount: gross,
        ...(hasVat ? { vat: (l.vat_amount ?? 0) > 0 && (l.vat_rate_bp ?? 0) > 0 ? `${l.vat_rate_bp / 100}%` : "-" } : {}),
      };
    });
    const ov = vatRows(oLines, isReturn ? "Tổng tiền trả" : "Tổng cộng");
    const totals: [string, number][] = [["Cộng tiền hàng", o.subtotal ?? 0]];
    if (o.discount) totals.push(["Giảm giá", -o.discount]);
    totals.push(...ov.rows);
    for (const ch of oCharges) totals.push([ch.name, ch.amount]);
    totals.push([isReturn ? "TỔNG TIỀN TRẢ" : "TỔNG CỘNG", o.total ?? 0]);
    const customer = o.customer_name || "Khách lẻ";
    const phone = o.customer_phone || o.receiver_phone || null;
    const addr = o.branch_address || o.ship_address || o.billing_address || null;
    const deliveryDate = o.delivery_date
      ? `${fmtDate(o.delivery_date)}${o.delivery_window ? ` · ${o.delivery_window}` : ""}`
      : fmtDateVn(o.completed_at ?? o.created_at);
    return {
      title: isReturn ? "Phiếu trả hàng" : "Hoá đơn bán hàng",
      code: o.code,
      showDocInfo: true,
      deliveryDate,
      subtotalAmount: o.subtotal ?? 0,
      meta: [],
      subtitle: [],
      party: [
        { label: "Khách hàng", value: customer, bold: true, wide: !phone && !o.branch_label },
        ...(phone ? [{ label: "Điện thoại", value: phone }] : []),
        ...(o.branch_label ? [{ label: "Chi nhánh", value: o.branch_label }] : []),
        ...(o.customer_tax_code ? [{ label: "MST", value: o.customer_tax_code }] : []),
        ...(addr ? [{ label: "Địa chỉ", value: addr, wide: true }] : []),
        ...(o.note ? [{ label: "Ghi chú", value: o.note, wide: true }] : []),
      ],
      printNote: o.print_note ? `Lưu ý giao hàng: ${o.print_note}` : null,
      lines: dl,
      totals,
      vatNote: ov.note,
      words: o.total ? Math.abs(o.total) : null,
      note: null,
      qr: null,
      signatures: isReturn ? ["Người lập phiếu", "Khách hàng"] : ["Người bán hàng", "Người mua hàng"],
    };
  });
  return { bytes: await renderMany(env, `Hoá đơn bán hàng (${docs.length})`, docs), count: docs.length, skipped: want.length - docs.length };
}
