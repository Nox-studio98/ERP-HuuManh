import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { nextCode, PREFIX } from "../lib/codes";
import { assertStmt } from "../services/guard";
import { assertPeriodOpen } from "../services/period";
import { addVnRange, guarded, likeOf, pageParams, parseBody } from "../services/http";
import { matchNames } from "../services/name-match";

/**
 * Hoá đơn đầu vào (DX-11, GD5): nhập tay / tải XML (hoá đơn điện tử) / ảnh đã đọc; chưa nối cơ quan thuế.
 * Khớp NCC theo MST, khớp hàng theo tên (name-match, nhớ lần sau qua bí danh). Một hoá đơn chỉ gắn MỘT phiếu (chỉ mục duy nhất).
 * Trạng thái: new → receipt_created | service_created | ignored; trùng số (cùng NCC + ký hiệu + số) → duplicate.
 * Quyền: xem = reports.view; xử lý = purchasing.approve (chủ, quản lý) hoặc debt.write (kế toán).
 */
export const purchaseInvoiceRoutes = new Hono<AppBindings>();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idOf = (c: any) => {
  const n = Number(c.req.param("id"));
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
};
const canHandle = () =>
  (async (c: any, next: any) => {
    const r = c.get("user").role;
    if (!can(r, "purchasing.approve") && !can(r, "debt.write")) throw new AppError(403, "forbidden", "Không có quyền xử lý hoá đơn đầu vào");
    await next();
  }) as any;

const lineIn = z.object({
  nameRaw: z.string().trim().min(1).max(200),
  productId: z.number().int().positive().nullish(),
  unit: z.string().trim().max(20).nullish(),
  qty: z.number().min(0).max(1_000_000).default(0), // đơn vị chính
  unitPrice: z.number().int().min(0).max(10_000_000_000).default(0),
  amount: z.number().int().min(0).max(10_000_000_000).optional(),
  vatRateBp: z.number().int().min(0).max(3000).nullish(),
});
const createBody = z.object({
  supplierId: z.number().int().positive().nullish(),
  sellerName: z.string().trim().max(200).nullish(),
  sellerTaxCode: z.string().trim().max(30).nullish(),
  series: z.string().trim().max(20).nullish(),
  invoiceNo: z.string().trim().min(1).max(40),
  invoiceDate: dateStr,
  total: z.number().int().min(0).max(100_000_000_000).optional(),
  source: z.enum(["manual", "xml", "image"]).default("manual"),
  fileKey: z.string().max(300).nullish(),
  note: z.string().trim().max(300).nullish(),
  lines: z.array(lineIn).max(200).default([]),
});

/** Đọc XML hoá đơn điện tử (mẫu TT78: SHDon, KHHDon, NLap, NBan/Ten+MST, HHDVu...). Không dùng DOM (Workers): bóc bằng regex theo thẻ. */
export function parseInvoiceXml(xml: string) {
  const tag = (src: string, t: string) => src.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "i"))?.[1]?.trim() ?? null;
  const num = (v: string | null) => (v == null ? 0 : Math.round(Number(v.replace(/,/g, "")) || 0));
  const seller = tag(xml, "NBan") ?? "";
  const lines = [...xml.matchAll(/<HHDVu[^>]*>([\s\S]*?)<\/HHDVu>/gi)].map((m) => {
    const x = m[1];
    const rate = tag(x, "TSuat");
    const pct = rate && /^\d+(\.\d+)?%?$/.test(rate) ? Math.round(parseFloat(rate) * 100) : null;
    return { nameRaw: tag(x, "THHDVu") ?? "", unit: tag(x, "DVTinh"), qty: Number(tag(x, "SLuong") ?? 0) || 0, unitPrice: num(tag(x, "DGia")), amount: num(tag(x, "ThTien")), vatRateBp: pct };
  });
  const invoiceDate = (tag(xml, "NLap") ?? "").slice(0, 10);
  const out = {
    series: tag(xml, "KHHDon"), invoiceNo: tag(xml, "SHDon"), invoiceDate, sellerName: tag(seller, "Ten"), sellerTaxCode: tag(seller, "MST"),
    total: num(tag(xml, "TgTTTBSo")), vatAmount: num(tag(xml, "TgTThue")), lines: lines.filter((l) => l.nameRaw),
  };
  if (!out.invoiceNo || !/^\d{4}-\d{2}-\d{2}$/.test(out.invoiceDate)) throw new AppError(422, "xml_invalid", "Không đọc được số hoá đơn / ngày lập từ tệp XML");
  return out;
}

purchaseInvoiceRoutes.post("/purchase-invoices/parse-xml", canHandle(), async (c) => {
  const b = await parseBody(c, z.object({ xml: z.string().min(20).max(2_000_000) }));
  return c.json(parseInvoiceXml(b.xml));
});

async function matchSupplier(db: D1Database, supplierId: number | null | undefined, taxCode: string | null | undefined) {
  if (supplierId) return (await db.prepare(`SELECT id, name, tax_code FROM suppliers WHERE id = ?`).bind(supplierId).first<any>()) ?? null;
  const t = (taxCode ?? "").replace(/\s/g, "");
  if (!t) return null;
  return (await db.prepare(`SELECT id, name, tax_code FROM suppliers WHERE REPLACE(tax_code,' ','') = ? ORDER BY active DESC, id LIMIT 1`).bind(t).first<any>()) ?? null;
}

const shape = (r: any) => ({
  id: r.id, code: r.code, supplierId: r.supplier_id, supplierName: r.supplier_name ?? null, sellerName: r.seller_name, sellerTaxCode: r.seller_tax_code,
  series: r.series, invoiceNo: r.invoice_no, invoiceDate: r.invoice_date, subtotal: r.subtotal, vatAmount: r.vat_amount, total: r.total, source: r.source,
  status: r.status, stockDocId: r.stock_doc_id, servicePurchaseId: r.service_purchase_id, note: r.note, createdAt: r.created_at, fileKey: r.file_key,
});
const SEL = `SELECT i.*, s.name AS supplier_name FROM purchase_invoices i LEFT JOIN suppliers s ON s.id = i.supplier_id`;

purchaseInvoiceRoutes.post("/purchase-invoices", canHandle(), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, createBody);
  const sup = await matchSupplier(db, b.supplierId, b.sellerTaxCode);
  const matches = b.lines.length ? await matchNames(db, null, b.lines.map((l) => l.nameRaw)) : [];
  const lines = b.lines.map((l, i) => {
    const m = matches[i];
    const productId = l.productId ?? (m && (m.status === "ok" || m.status === "guess") ? m.productId ?? null : null);
    const score = l.productId ? 100 : m?.candidates?.[0]?.score ?? null;
    const amount = l.amount ?? Math.round(l.qty * l.unitPrice);
    const vat = l.vatRateBp ? Math.round((amount * l.vatRateBp) / 10000) : 0;
    return { ...l, productId, score, amount, vat };
  });
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const vatAmount = lines.reduce((s, l) => s + l.vat, 0);
  const total = b.total ?? subtotal + vatAmount;
  let status: "new" | "duplicate" = "new";
  if (sup) {
    const dup = await db
      .prepare(`SELECT code FROM purchase_invoices WHERE supplier_id = ? AND COALESCE(series,'') = ? AND invoice_no = ? AND status NOT IN ('duplicate','ignored') LIMIT 1`)
      .bind(sup.id, b.series ?? "", b.invoiceNo)
      .first<{ code: string }>();
    if (dup) status = "duplicate";
  }
  const code = await nextCode(db, "HDV");
  await guarded(() =>
    db.batch([
      db
        .prepare(`INSERT INTO purchase_invoices(code, supplier_id, seller_name, seller_tax_code, series, invoice_no, invoice_date, subtotal, vat_amount, total, source, file_key, status, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(code, sup?.id ?? null, b.sellerName ?? null, b.sellerTaxCode ?? null, b.series ?? null, b.invoiceNo, b.invoiceDate, subtotal, vatAmount, total, b.source, b.fileKey ?? null, status, b.note ?? null, u.id),
      ...lines.map((l) =>
        db
          .prepare(`INSERT INTO purchase_invoice_lines(invoice_id, name_raw, product_id, match_score, unit, qty_milli, unit_price, amount, vat_rate_bp, vat_amount) VALUES ((SELECT id FROM purchase_invoices WHERE code = ?),?,?,?,?,?,?,?,?,?)`)
          .bind(code, l.nameRaw, l.productId, l.score, l.unit ?? null, Math.round(l.qty * 1000), l.unitPrice, l.amount, l.vatRateBp ?? null, l.vat),
      ),
      auditStmt(c, { action: "purchase_invoice.create", entity: "purchase_invoice", entityId: code, after: { source: b.source, supplierId: sup?.id ?? null, invoiceNo: b.invoiceNo, total, status } }),
    ]),
  );
  const row = await db.prepare(`${SEL} WHERE i.code = ?`).bind(code).first<any>();
  return c.json({ ...shape(row), supplierMatched: !!sup, unmatchedLines: lines.filter((l) => !l.productId).length }, 201);
});

purchaseInvoiceRoutes.get("/purchase-invoices", requirePerm("reports.view"), async (c) => {
  const db = c.env.DB;
  const q = c.req.query();
  const { limit, cursor } = pageParams(c);
  const where = ["1=1"];
  const binds: unknown[] = [];
  if (q.status) (where.push("i.status = ?"), binds.push(q.status));
  if (q.supplierId) (where.push("i.supplier_id = ?"), binds.push(Number(q.supplierId)));
  if (q.q?.trim()) (where.push(`(i.invoice_no LIKE ? ESCAPE '\\' OR i.seller_name LIKE ? ESCAPE '\\' OR i.seller_tax_code LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\')`), binds.push(likeOf(q.q), likeOf(q.q), likeOf(q.q), likeOf(q.q)));
  if (q.from) (where.push("i.invoice_date >= ?"), binds.push(q.from));
  if (q.to) (where.push("i.invoice_date <= ?"), binds.push(q.to));
  void addVnRange;
  if (cursor) (where.push("i.id < ?"), binds.push(cursor));
  const { results } = await db.prepare(`${SEL} WHERE ${where.join(" AND ")} ORDER BY i.id DESC LIMIT ?`).bind(...binds, limit + 1).all<any>();
  const k = await db
    .prepare(`SELECT SUM(status='new') AS n_new, SUM(status='duplicate') AS n_dup, COALESCE(SUM(CASE WHEN status NOT IN ('duplicate','ignored') AND substr(invoice_date,1,7) = ? THEN vat_amount END),0) AS vat FROM purchase_invoices`)
    .bind(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7))
    .first<any>();
  const prov = await db.prepare(`SELECT COUNT(*) n FROM supplier_bills WHERE status='open' AND is_provisional = 1`).first<{ n: number }>();
  return c.json({
    items: results.slice(0, limit).map(shape), nextCursor: results.length > limit ? results[limit - 1].id : null,
    kpi: { new: k?.n_new ?? 0, duplicates: k?.n_dup ?? 0, vatMonth: k?.vat ?? 0, provisionalBills: prov?.n ?? 0 },
    taxConnection: { supported: false, note: "Chưa nối cơ quan thuế: nhập tay, tải XML hoặc chụp ảnh hoá đơn." },
  });
});

purchaseInvoiceRoutes.get("/purchase-invoices/:id", requirePerm("reports.view"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const r = await db.prepare(`${SEL} WHERE i.id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  const lines = (await db.prepare(`SELECT l.*, p.name AS product_name FROM purchase_invoice_lines l LEFT JOIN products p ON p.id = l.product_id WHERE l.invoice_id = ? ORDER BY l.id`).bind(id).all<any>()).results;
  return c.json({
    ...shape(r),
    lines: lines.map((l) => ({ id: l.id, nameRaw: l.name_raw, productId: l.product_id, productName: l.product_name ?? null, matchScore: l.match_score, unit: l.unit, qtyMilli: l.qty_milli, unitPrice: l.unit_price, amount: l.amount, vatRateBp: l.vat_rate_bp, vatAmount: l.vat_amount })),
    readyForReceipt: !!r.supplier_id && lines.length > 0 && lines.every((l) => l.product_id),
  });
});

/** Chọn / sửa khớp NCC và khớp hàng từng dòng (chỉ khi hoá đơn còn "new"). */
purchaseInvoiceRoutes.patch("/purchase-invoices/:id", canHandle(), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const r = await db.prepare(`SELECT * FROM purchase_invoices WHERE id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "new") throw conflict("not_new", "Hoá đơn đã xử lý, không sửa khớp được");
  const b = await parseBody(c, z.object({ supplierId: z.number().int().positive().optional(), lines: z.array(z.object({ lineId: z.number().int().positive(), productId: z.number().int().positive() })).max(200).optional() }));
  const stmts: D1PreparedStatement[] = [assertStmt(db, "pinv.new", `SELECT status = 'new' FROM purchase_invoices WHERE id = ?`, [id])];
  if (b.supplierId) {
    if (!(await db.prepare(`SELECT id FROM suppliers WHERE id = ?`).bind(b.supplierId).first())) throw new AppError(422, "invalid_supplier", "Nhà cung cấp không tồn tại");
    stmts.push(db.prepare(`UPDATE purchase_invoices SET supplier_id = ? WHERE id = ?`).bind(b.supplierId, id));
  }
  for (const l of b.lines ?? []) {
    stmts.push(db.prepare(`UPDATE purchase_invoice_lines SET product_id = ?, match_score = 100 WHERE id = ? AND invoice_id = ?`).bind(l.productId, l.lineId, id));
  }
  stmts.push(auditStmt(c, { action: "purchase_invoice.match", entity: "purchase_invoice", entityId: id, after: b }));
  await guarded(() => db.batch(stmts));
  return c.json({ ok: true });
});

purchaseInvoiceRoutes.post("/purchase-invoices/:id/ignore", canHandle(), async (c) => {
  const db = c.env.DB;
  const id = idOf(c);
  const b = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const r = await db.prepare(`SELECT status FROM purchase_invoices WHERE id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "new" && r.status !== "duplicate") throw conflict("not_new", "Hoá đơn đã xử lý");
  await db.batch([
    db.prepare(`UPDATE purchase_invoices SET status = 'ignored', note = COALESCE(note || ' — ', '') || ? WHERE id = ? AND status IN ('new','duplicate')`).bind(b.reason, id),
    auditStmt(c, { action: "purchase_invoice.ignore", entity: "purchase_invoice", entityId: id, reason: b.reason }),
  ]);
  return c.json({ ok: true });
});

/** Lập phiếu nhập NHÁP từ hoá đơn: chỉ khi đã khớp NCC + mọi dòng; số HĐ + ngày HĐ điền sẵn; hoá đơn gắn đúng một phiếu. */
purchaseInvoiceRoutes.post("/purchase-invoices/:id/create-receipt", canHandle(), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const id = idOf(c);
  const b = await parseBody(c, z.object({ locationId: z.number().int().positive().optional() }));
  const r = await db.prepare(`SELECT * FROM purchase_invoices WHERE id = ?`).bind(id).first<any>();
  if (!r) throw notFound();
  if (r.status !== "new") throw conflict("not_new", r.status === "receipt_created" ? "Hoá đơn đã lập phiếu nhập" : "Hoá đơn không ở trạng thái Mới");
  if (!r.supplier_id) throw new AppError(422, "supplier_unmatched", "Chưa khớp nhà cung cấp cho hoá đơn");
  const sup = await db.prepare(`SELECT active FROM suppliers WHERE id = ?`).bind(r.supplier_id).first<any>();
  if (!sup?.active) throw new AppError(422, "supplier_inactive", "Nhà cung cấp đã ngừng giao dịch");
  const lines = (await db.prepare(`SELECT l.*, p.base_unit FROM purchase_invoice_lines l LEFT JOIN products p ON p.id = l.product_id WHERE l.invoice_id = ? ORDER BY l.id`).bind(id).all<any>()).results;
  if (!lines.length || lines.some((l) => !l.product_id)) throw new AppError(422, "lines_unmatched", "Còn dòng chưa khớp hàng — khớp hết rồi mới lập phiếu nhập", { unmatched: lines.filter((l) => !l.product_id).map((l) => l.id) });
  if (r.invoice_date) await assertPeriodOpen(db, r.invoice_date, "phiếu nhập (ngày hoá đơn)");
  const loc = b.locationId
    ? await db.prepare(`SELECT id, store_id FROM locations WHERE id = ?`).bind(b.locationId).first<any>()
    : await db.prepare(`SELECT id, store_id FROM locations WHERE store_id = ? AND sellable = 1 ORDER BY id LIMIT 1`).bind(u.storeId ?? 1).first<any>();
  if (!loc) throw new AppError(422, "invalid_location", "Vị trí kho không tồn tại");
  const code = await nextCode(db, PREFIX.receipt);
  const stmts: D1PreparedStatement[] = [
    assertStmt(db, "pinv.receipt", `SELECT status = 'new' AND stock_doc_id IS NULL FROM purchase_invoices WHERE id = ?`, [id]),
    db
      .prepare(`INSERT INTO stock_docs(code, type, store_id, location_id, supplier_id, supplier_ref, invoice_date, note, created_by) VALUES (?, 'receipt', ?, ?, ?, ?, ?, ?, ?)`)
      .bind(code, loc.store_id, loc.id, r.supplier_id, r.invoice_no, r.invoice_date, `Từ hoá đơn đầu vào ${r.code}`, u.id),
  ];
  for (const l of lines) {
    stmts.push(
      db
        .prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, unit, doc_qty_milli, qty_milli, unit_cost, amount, vat_rate_bp) VALUES ((SELECT id FROM stock_docs WHERE code = ?), ?, ?, ?, ?, ?, ?, ?)`)
        .bind(code, l.product_id, l.base_unit, l.qty_milli, l.qty_milli, l.unit_price, l.amount, l.vat_rate_bp ?? null),
    );
  }
  stmts.push(
    db.prepare(`UPDATE purchase_invoices SET status = 'receipt_created', stock_doc_id = (SELECT id FROM stock_docs WHERE code = ?) WHERE id = ? AND status = 'new'`).bind(code, id),
    auditStmt(c, { action: "purchase_invoice.create_receipt", entity: "purchase_invoice", entityId: id, after: { receipt: code } }),
  );
  await guarded(() => db.batch(stmts));
  const d = await db.prepare(`SELECT id, code, status FROM stock_docs WHERE code = ?`).bind(code).first<any>();
  return c.json({ stockDocId: d.id, code: d.code, status: d.status }, 201);
});
