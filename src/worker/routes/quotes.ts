import { Hono } from "hono";
import { foldLike } from "../lib/fold";
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { lineAmount } from "../lib/money";
import { vnDate } from "../lib/time";
import { addDays } from "../services/debt";
import { b2bUnitPrice, currentAvgCost } from "../services/pricing";
import { getSettingInt } from "../services/settings";
import { b2bVatContext } from "../services/customer-vat";
import { addVnRange, likeOf, pageParams, unitFactor } from "../services/http";
import { registerApprovalHandler } from "../services/approval-registry";
import { confirmOrderFlow, createB2bOrder, loadOrderDetail, DATE_RE, vatAmountOf, VAT_RATES_BP, type Ctx as C2 } from "../services/b2b-orders";

export const quoteRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;

const parse = async <T extends z.ZodTypeAny>(c: Ctx, s: T): Promise<z.infer<T>> => s.parse(await c.req.json().catch(() => ({})));

// Duyệt báo giá giảm sâu / dưới vốn: duyệt → draft (rồi gửi khách), từ chối → huỷ.
registerApprovalHandler("quote.approve", {
  perm: "b2b.approve",
  onApprove: async (c, a) => [
    c.env.DB.prepare(`UPDATE quotes SET status='draft', approved_by=? WHERE id=? AND status='pending_approval'`).bind(c.get("user").id, Number(a.ref_id)),
  ],
  onReject: async (c, a) => [c.env.DB.prepare(`UPDATE quotes SET status='cancelled' WHERE id=? AND status='pending_approval'`).bind(Number(a.ref_id))],
});

const effStatus = (status: string, validUntil: string) => (status === "sent" && validUntil < vnDate() ? "expired" : status);

const lineSchema = z.object({
  productId: z.number().int().positive(),
  unit: z.string().min(1).max(20),
  qty: z.number().positive().max(1_000_000).optional(),
  unitPrice: z.number().int().min(0).optional(),
  // Đơn giá tính theo ĐÚNG đơn vị bán của dòng (vd 3.000đ/Quả, 20.000đ/trái) — ưu tiên để tránh sai lệch hệ số quy đổi & làm tròn
  unitPricePerUnit: z.number().int().min(0).optional(),
  note: z.string().max(200).optional(),
  // thuế GTGT dòng (bp): 0/500/800/1000; null hoặc -1 = KCT; bỏ trống = theo mặt hàng rồi tham số mặc định
  vatRateBp: z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(500), z.literal(800), z.literal(1000)]).nullable().optional(),
});
const createSchema = z.object({
  customerId: z.number().int().positive(),
  validDays: z.number().int().min(1).max(365).optional(),
  validFrom: z.string().regex(DATE_RE).optional(),
  validUntil: z.string().regex(DATE_RE).optional(),
  note: z.string().trim().max(500).optional(),
  lines: z.array(lineSchema).min(1).max(200),
});

function resolveValidityRange(fromIn: string | undefined, untilIn: string | undefined, fallbackFrom: string, fallbackDays: number) {
  const from = fromIn ?? fallbackFrom;
  const until = untilIn ?? addDays(from, fallbackDays);
  if (until < from) throw new AppError(422, "invalid_validity", "Ngày hết hiệu lực phải từ ngày bắt đầu hiệu lực trở đi");
  const span = Math.round((Date.parse(until) - Date.parse(from)) / 86_400_000);
  if (span > 365) throw new AppError(422, "invalid_validity", "Thời gian hiệu lực báo giá tối đa 365 ngày");
  return { from, until };
}

interface BuiltLine {
  productId: number; unit: string; factor: number; qtyMilli: number | null; listPrice: number; unitPrice: number; lineSubtotal: number; cost: number | null; note: string | null; vatRateBp: number; vatAmount: number;
}

async function buildLines(db: D1Database, cu: { id: number; customer_group_id: number | null }, lines: z.infer<typeof lineSchema>[]) {
  const out: BuiltLine[] = [];
  // Thuế GTGT khoá theo loại khách cho cả báo giá (góp ý khách 12/12/2026)
  const { lockBp: orderVat, defaultVatBp: defVat } = await b2bVatContext(db, cu.id);
  for (const l of lines) {
    const p = await db.prepare(`SELECT id, active, vat_rate_bp FROM products WHERE id = ?`).bind(l.productId).first<any>();
    if (!p || !p.active) throw new AppError(422, "product_not_found", "Mặt hàng không tồn tại hoặc đã ngừng bán", { productId: l.productId });
    const factor = await unitFactor(db, l.productId, l.unit);
    // giá sỉ: bảng giá của khách / nhóm → giá gợi ý (lần trước → giá nhập × % lãi, không ghi bảng giá) → Giá chung; không có giá nào → 422 no_price
    let listPrice = 0;
    try {
      listPrice = await b2bUnitPrice(db, l.productId, cu);
    } catch (e) {
      // Hàng chưa có bảng giá nhưng người tạo truyền thẳng đơn giá báo → vẫn cho phép lập báo giá (listPrice = 0)
      if (e instanceof AppError && e.code === "no_price" && (l.unitPricePerUnit != null || l.unitPrice != null)) listPrice = 0;
      else throw e;
    }
    const vatRateBp = orderVat ?? (l.vatRateBp === undefined ? (p.vat_rate_bp ?? defVat) : l.vatRateBp === null ? -1 : l.vatRateBp);
    if (!(VAT_RATES_BP as readonly number[]).includes(vatRateBp)) throw new AppError(422, "invalid_vat_rate", "Thuế suất GTGT không hợp lệ", { productId: l.productId });
    let unitPrice: number;
    let pricePerUnit: number;
    if (l.unitPricePerUnit != null) {
      pricePerUnit = l.unitPricePerUnit;
      unitPrice = factor === 1000 ? l.unitPricePerUnit : Math.round((l.unitPricePerUnit * 1000) / factor);
    } else {
      unitPrice = l.unitPrice ?? listPrice;
      pricePerUnit = factor === 1000 ? unitPrice : Math.round((unitPrice * factor) / 1000);
    }
    const qtyMilli = l.qty != null ? Math.round(l.qty * factor) : null;
    const lineSubtotal = qtyMilli != null ? (factor === 1000 ? lineAmount(unitPrice, qtyMilli) : Math.round(pricePerUnit * l.qty!)) : 0;
    out.push({
      productId: l.productId, unit: l.unit, factor, qtyMilli, listPrice, unitPrice, lineSubtotal, cost: await currentAvgCost(db, l.productId), note: l.note ?? null,
      vatRateBp, vatAmount: qtyMilli != null ? vatAmountOf(lineSubtotal, vatRateBp) : 0,
    });
  }
  return out;
}

/** Giảm > approval.quote_discount_bp so với bảng giá, hoặc thấp hơn giá vốn → cần duyệt. */
async function needsApproval(db: D1Database, lines: BuiltLine[]) {
  const th = await getSettingInt(db, "approval.quote_discount_bp", 500);
  const reasons = new Set<string>();
  for (const l of lines) {
    if (l.listPrice > 0 && ((l.listPrice - l.unitPrice) * 10000) / l.listPrice > th) reasons.add("discount");
    if (l.cost != null && l.unitPrice < l.cost) reasons.add("below_cost");
  }
  return [...reasons];
}

const subtotalOf = (lines: BuiltLine[]) => lines.reduce((s, l) => s + l.lineSubtotal, 0);

const vatOfLines = (lines: BuiltLine[]) => lines.reduce((s, l) => s + l.vatAmount, 0);

const lineInsert = (db: D1Database, code: string, l: BuiltLine) =>
  db
    .prepare(`INSERT INTO quote_lines(quote_id, product_id, unit, qty_milli, list_price, unit_price, cost_at_quote, note, vat_rate_bp, vat_amount) VALUES ((SELECT id FROM quotes WHERE code = ?),?,?,?,?,?,?,?,?,?)`)
    .bind(code, l.productId, l.unit, l.qtyMilli, l.listPrice, l.unitPrice, l.cost, l.note, l.vatRateBp, l.vatAmount);

async function loadQuote(db: D1Database, id: number) {
  const q = await db
    .prepare(`SELECT q.*, cu.name AS customer_name, (SELECT o.id || ':' || o.code FROM orders o WHERE o.quote_id = q.id AND o.status <> 'cancelled' ORDER BY o.id DESC LIMIT 1) AS order_ref FROM quotes q JOIN customers cu ON cu.id = q.customer_id WHERE q.id = ?`)
    .bind(id)
    .first<any>();
  if (!q) throw notFound("quote_not_found", "Không tìm thấy báo giá");
  return q;
}

const head = (q: any) => ({
  id: q.id, code: q.code, customerId: q.customer_id, customerName: q.customer_name, status: effStatus(q.status, q.valid_until),
  validFrom: q.valid_from, validUntil: q.valid_until, subtotal: q.subtotal, vatAmount: q.vat_amount ?? 0, total: q.subtotal + (q.vat_amount ?? 0), vatByLine: !!q.vat_by_line, createdAt: q.created_at,
  orderId: q.order_ref ? Number(String(q.order_ref).split(":")[0]) : null, orderCode: q.order_ref ? String(q.order_ref).split(":").slice(1).join(":") : null,
});

async function quoteDetail(c: Ctx, id: number) {
  const db = c.env.DB;
  const q = await loadQuote(db, id);
  const cost = can(c.get("user").role, "prices.view_cost");
  const lines = (
    await db
      .prepare(
        `SELECT l.*, p.name AS product_name, p.sell_by_weight AS by_weight, p.group_id AS group_id, (SELECT g.name FROM product_groups g WHERE g.id = p.group_id) AS group_name, COALESCE((SELECT pu.factor_milli FROM product_units pu WHERE pu.product_id = l.product_id AND pu.unit = l.unit), 1000) AS factor
           FROM quote_lines l JOIN products p ON p.id = l.product_id WHERE l.quote_id = ? ORDER BY l.id`,
      )
      .bind(id)
      .all<any>()
  ).results;
  const ap = await db.prepare(`SELECT id, status FROM approvals WHERE type='quote.approve' AND ref_type='quote' AND ref_id = ? ORDER BY id DESC LIMIT 1`).bind(String(id)).first<any>();
  return {
    ...head(q), note: q.note, pdfKey: q.pdf_key, version: q.version, extendedReason: q.extended_reason,
    approvalId: ap?.id ?? null,
    lines: lines.map((l) => {
      const f = Number(l.factor ?? 1000);
      const qty = l.qty_milli != null ? l.qty_milli / f : null;
      const priceShown = f === 1000 ? l.unit_price : Math.round((l.unit_price * f) / 1000);
      const listPriceShown = f === 1000 ? l.list_price : Math.round((l.list_price * f) / 1000);
      return {
        id: l.id, productId: l.product_id, productName: l.product_name, groupId: l.group_id ?? null, groupName: l.group_name ?? null, unit: l.unit, factor: f,
        qty, qtyMilli: l.qty_milli,
        listPrice: l.list_price, listPriceShown, unitPrice: l.unit_price, priceShown,
        lineTotal: qty != null ? Math.round(priceShown * qty) : null,
        vatRateBp: l.vat_rate_bp, vatAmount: l.vat_amount, sellByWeight: !!l.by_weight,
        ...(cost ? { costAtQuote: l.cost_at_quote, marginBp: l.cost_at_quote != null && l.unit_price > 0 ? Math.round(((l.unit_price - l.cost_at_quote) * 10000) / l.unit_price) : null } : {}),
      };
    }),
  };
}

// ---------------------------------------------------------------- danh sách / chi tiết
quoteRoutes.get("/quotes", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const { limit, cursor } = pageParams(c);
  const q = c.req.query();
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q.customerId) (where.push("q.customer_id = ?"), binds.push(Number(q.customerId)));
  if (q.status === "expired") where.push(`(q.status = 'expired' OR (q.status = 'sent' AND q.valid_until < '${vnDate()}'))`);
  else if (q.status === "sent") (where.push(`q.status = 'sent' AND q.valid_until >= '${vnDate()}'`));
  else if (q.status) (where.push("q.status = ?"), binds.push(q.status));
  if (q.q?.trim()) (where.push(`(q.code LIKE ? ESCAPE '\\' OR cu.name_fold LIKE ? ESCAPE '\\')`), binds.push(likeOf(q.q), foldLike(q.q)));
  addVnRange(q, "q.created_at", where, binds);
  const sumRows = (
    await db
      .prepare(`SELECT CASE WHEN q.status = 'sent' AND q.valid_until < '${vnDate()}' THEN 'expired' ELSE q.status END AS st, COUNT(*) AS n, COALESCE(SUM(q.subtotal),0) AS s
                  FROM quotes q JOIN customers cu ON cu.id = q.customer_id ${where.length ? "WHERE " + where.join(" AND ") : ""} GROUP BY st`)
      .bind(...binds)
      .all<{ st: string; n: number; s: number }>()
  ).results;
  const byStatus: Record<string, { count: number; total: number }> = {};
  for (const r of sumRows) byStatus[r.st] = { count: r.n, total: r.s };
  const summary = { count: sumRows.reduce((a, r) => a + r.n, 0), total: sumRows.reduce((a, r) => a + r.s, 0), byStatus };
  if (cursor) (where.push("q.id < ?"), binds.push(cursor));
  const rows = (
    await db
      .prepare(`SELECT q.*, cu.name AS customer_name, (SELECT o.id || ':' || o.code FROM orders o WHERE o.quote_id = q.id AND o.status <> 'cancelled' ORDER BY o.id DESC LIMIT 1) AS order_ref FROM quotes q JOIN customers cu ON cu.id = q.customer_id ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY q.id DESC LIMIT ?`)
      .bind(...binds, limit + 1)
      .all<any>()
  ).results;
  const page = rows.slice(0, limit);
  return c.json({ items: page.map(head), nextCursor: rows.length > limit ? page[page.length - 1].id : null, summary });
});

quoteRoutes.get("/quotes/:id", requirePerm("b2b.view"), async (c) => c.json(await quoteDetail(c, Number(c.req.param("id")))));

// ---------------------------------------------------------------- tạo / sửa
async function loadB2bCustomer(db: D1Database, id: number) {
  const cu = await db.prepare(`SELECT id, type, active, customer_group_id FROM customers WHERE id = ? AND merged_into IS NULL`).bind(id).first<any>();
  if (!cu || !cu.active) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng đang hoạt động");
  return cu;
}

quoteRoutes.post("/quotes", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const b = await parse(c, createSchema);
  const cu = await loadB2bCustomer(db, b.customerId);
  const lines = await buildLines(db, cu, b.lines);
  const reasons = await needsApproval(db, lines);
  const pending = reasons.length > 0 && !can(user.role, "b2b.approve");
  const validDays = b.validDays ?? (await getSettingInt(db, "quote.valid_days", 7));
  const { from, until } = resolveValidityRange(b.validFrom, b.validUntil, vnDate(), validDays);
  const code = await nextCode(db, "BG");
  const subtotal = subtotalOf(lines);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`INSERT INTO quotes(code, customer_id, status, valid_from, valid_until, subtotal, vat_amount, vat_by_line, note, created_by, approved_by) VALUES (?,?,?,?,?,?,?,1,?,?,?)`)
      .bind(code, b.customerId, pending ? "pending_approval" : "draft", from, until, subtotal, vatOfLines(lines), b.note ?? null, user.id, reasons.length && !pending ? user.id : null),
    ...lines.map((l) => lineInsert(db, code, l)),
  ];
  if (pending)
    stmts.push(
      db
        .prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('quote.approve','quote',(SELECT CAST(id AS TEXT) FROM quotes WHERE code = ?),?,?,?)`)
        .bind(code, JSON.stringify({ quoteCode: code, reasons, customerId: b.customerId, subtotal }), reasons.join(","), user.id),
    );
  stmts.push(auditStmt(c, { action: "quote.create", entity: "quote", entityId: code, after: { customerId: b.customerId, subtotal, status: pending ? "pending_approval" : "draft", reasons } }));
  await db.batch(stmts);
  const row = await db.prepare(`SELECT id FROM quotes WHERE code = ?`).bind(code).first<{ id: number }>();
  return c.json(await quoteDetail(c, row!.id), 201);
});

quoteRoutes.put("/quotes/:id", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const id = Number(c.req.param("id"));
  const q = await loadQuote(db, id);
  if (q.status !== "draft") throw conflict("quote_not_draft", "Chỉ sửa được báo giá nháp");
  const b = await parse(c, z.object({ version: z.number().int().positive().optional(), validDays: z.number().int().min(1).max(365).optional(), validFrom: z.string().regex(DATE_RE).optional(), validUntil: z.string().regex(DATE_RE).optional(), note: z.string().trim().max(500).optional(), lines: z.array(lineSchema).min(1).max(200).optional() }));
  if (b.version != null && b.version !== q.version) throw conflict("version_conflict", "Báo giá đã được cập nhật", { currentVersion: q.version });
  const stmts: D1PreparedStatement[] = [];
  let status = "draft";
  let subtotal = q.subtotal;
  let vatAmount = q.vat_amount ?? 0;
  let vatByLine = q.vat_by_line ?? 0;
  if (b.lines) {
    const cu = await loadB2bCustomer(db, q.customer_id);
    const lines = await buildLines(db, cu, b.lines);
    const reasons = await needsApproval(db, lines);
    subtotal = subtotalOf(lines);
    vatAmount = vatOfLines(lines);
    vatByLine = 1;
    if (reasons.length && !can(user.role, "b2b.approve")) {
      status = "pending_approval";
      stmts.push(
        db.prepare(`INSERT INTO approvals(type, ref_type, ref_id, payload_json, reason, requested_by) VALUES ('quote.approve','quote',?,?,?,?)`)
          .bind(String(id), JSON.stringify({ quoteCode: q.code, reasons, customerId: q.customer_id, subtotal }), reasons.join(","), user.id),
      );
    }
    stmts.unshift(db.prepare(`DELETE FROM quote_lines WHERE quote_id = ?`).bind(id), ...lines.map((l) => lineInsert(db, q.code, l)));
  }
  const nextFrom = b.validFrom ?? q.valid_from;
  const until = b.validUntil
    ? resolveValidityRange(nextFrom, b.validUntil, nextFrom, 7).until
    : b.validDays
      ? addDays(nextFrom, b.validDays)
      : resolveValidityRange(nextFrom, q.valid_until, nextFrom, 7).until;
  stmts.push(
    db.prepare(`UPDATE quotes SET status=?, subtotal=?, vat_amount=?, vat_by_line=?, note=COALESCE(?, note), valid_from=?, valid_until=?, version=version+1, pdf_key=NULL WHERE id=? AND status='draft'`).bind(status, subtotal, vatAmount, vatByLine, b.note ?? null, nextFrom, until, id),
    auditStmt(c, { action: "quote.update", entity: "quote", entityId: q.code, before: { subtotal: q.subtotal, validFrom: q.valid_from, validUntil: q.valid_until }, after: { subtotal, validFrom: nextFrom, validUntil: until, status } }),
  );
  await db.batch(stmts);
  return c.json(await quoteDetail(c, id));
});

// ---------------------------------------------------------------- PDF
/** Đổi khi đổi mẫu in: bản PDF đã lưu theo mẫu cũ sẽ được dựng lại (m3 = hiệu lực từ/đến + thành tiền theo đơn vị bán). */
const PDF_TEMPLATE = "m3";
async function ensurePdf(c: Ctx, q: any): Promise<R2ObjectBody | null> {
  const key = `quotes/${q.code}-${PDF_TEMPLATE}.pdf`;
  if (q.pdf_key === key) {
    const o = await c.env.FILES.get(q.pdf_key);
    if (o) return o;
  }
  // @ts-ignore — services/pdf do Agent C cung cấp
  const mod: any = await import("../services/pdf").catch(() => null);
  if (!mod?.renderQuotePdf) throw new AppError(501 as any, "pdf_unavailable", "Chức năng xuất PDF chưa sẵn sàng");
  const bytes: Uint8Array = await mod.renderQuotePdf(c.env, q.id);
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
  await c.env.DB.prepare(`UPDATE quotes SET pdf_key = ? WHERE id = ?`).bind(key, q.id).run();
  return c.env.FILES.get(key);
}

quoteRoutes.get("/quotes/:id/pdf", requirePerm("b2b.view"), async (c) => {
  const q = await loadQuote(c.env.DB, Number(c.req.param("id")));
  const o = await ensurePdf(c, q);
  if (!o) throw new AppError(501 as any, "pdf_unavailable", "Không đọc được tệp PDF");
  return new Response(o.body, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${q.code}.pdf"` } });
});

// ---------------------------------------------------------------- vòng đời
quoteRoutes.post("/quotes/:id/send", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const q = await loadQuote(db, id);
  if (q.status !== "draft") throw conflict("quote_not_draft", q.status === "pending_approval" ? "Báo giá đang chờ duyệt" : "Chỉ gửi được báo giá nháp", { status: q.status });
  if (q.valid_until < vnDate()) throw conflict("quote_expired", "Báo giá đã hết hiệu lực, hãy gia hạn hoặc tạo mới");
  await db.batch([
    db.prepare(`UPDATE quotes SET status='sent', version=version+1 WHERE id=? AND status='draft'`).bind(id),
    auditStmt(c, { action: "quote.send", entity: "quote", entityId: q.code, before: { status: "draft" }, after: { status: "sent" } }),
  ]);
  let pdf = false;
  try {
    pdf = !!(await ensurePdf(c, { ...q, pdf_key: null }));
  } catch {
    pdf = false; // PDF chưa sẵn sàng: vẫn gửi được, tải lại sau qua GET /quotes/:id/pdf
  }
  return c.json({ ...(await quoteDetail(c, id)), pdf });
});

quoteRoutes.post("/quotes/:id/extend", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const b = await parse(
    c,
    z
      .object({
        days: z.number().int().min(1).max(90).optional(),
        validFrom: z.string().regex(DATE_RE).optional(),
        validUntil: z.string().regex(DATE_RE).optional(),
        reason: z.string().trim().min(3).max(300),
      })
      .refine((v) => v.days != null || v.validUntil != null || v.validFrom != null, { message: "Cần nhập số ngày gia hạn hoặc khoảng hiệu lực từ ngày / đến ngày" }),
  );
  const q = await loadQuote(db, id);
  if (!["draft", "sent", "expired"].includes(q.status)) throw conflict("quote_not_extendable", `Không sửa hiệu lực được báo giá ${q.status}`);
  const nextFrom = b.validFrom ?? q.valid_from;
  let until: string;
  if (b.validUntil) {
    until = resolveValidityRange(nextFrom, b.validUntil, nextFrom, 7).until;
  } else if (b.days != null) {
    const base = q.valid_until > vnDate() ? q.valid_until : vnDate();
    until = addDays(base, b.days);
    if (until < nextFrom) throw new AppError(422, "invalid_validity", "Ngày hết hiệu lực phải từ ngày bắt đầu hiệu lực trở đi");
  } else {
    until = resolveValidityRange(nextFrom, q.valid_until, nextFrom, 7).until;
  }
  const nextStatus = q.status === "expired" && until >= vnDate() ? "sent" : q.status;
  await db.batch([
    db
      .prepare(`UPDATE quotes SET valid_from=?, valid_until=?, status=?, extended_by=?, extended_reason=?, version=version+1, pdf_key=NULL WHERE id=?`)
      .bind(nextFrom, until, nextStatus, c.get("user").id, b.reason, id),
    auditStmt(c, {
      action: "quote.extend",
      entity: "quote",
      entityId: q.code,
      before: { validFrom: q.valid_from, validUntil: q.valid_until },
      after: { validFrom: nextFrom, validUntil: until },
      reason: b.reason,
    }),
  ]);
  return c.json(await quoteDetail(c, id));
});

quoteRoutes.post("/quotes/:id/cancel", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const q = await loadQuote(db, id);
  if (!["draft", "pending_approval", "sent"].includes(q.status)) throw conflict("quote_not_cancellable", `Không huỷ được báo giá ${q.status}`);
  const b = await parse(c, z.object({ reason: z.string().trim().max(300).optional() }));
  await db.batch([
    db.prepare(`UPDATE quotes SET status='cancelled', version=version+1 WHERE id=?`).bind(id),
    db.prepare(`UPDATE approvals SET status='rejected', decision_note='Báo giá bị huỷ' WHERE type='quote.approve' AND ref_id=? AND status='pending'`).bind(String(id)),
    auditStmt(c, { action: "quote.cancel", entity: "quote", entityId: q.code, before: { status: q.status }, after: { status: "cancelled" }, reason: b.reason }),
  ]);
  return c.json(await quoteDetail(c, id));
});

// ---------------------------------------------------------------- chuyển thành đơn sỉ
const convertSchema = z.object({
  addressId: z.number().int().positive(),
  deliveryDate: z.string().regex(DATE_RE),
  note: z.string().trim().max(500).optional(),
  clientUuid: z.string().min(8).max(64).optional(),
  lines: z.array(z.object({ productId: z.number().int().positive(), qty: z.number().positive() })).optional(), // số lượng cho dòng báo giá chưa có qty
});

quoteRoutes.post("/quotes/:id/convert", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const q = await loadQuote(db, id);
  const b = await parse(c, convertSchema);
  const qlines = (
    await db
      .prepare(
        `SELECT l.*, COALESCE((SELECT pu.factor_milli FROM product_units pu WHERE pu.product_id = l.product_id AND pu.unit = l.unit), 1000) AS factor FROM quote_lines l WHERE l.quote_id = ? ORDER BY l.id`,
      )
      .bind(id)
      .all<any>()
  ).results;
  const lines = qlines.map((l) => {
    const override = b.lines?.find((x) => x.productId === l.product_id)?.qty;
    const qty = override ?? (l.qty_milli != null ? l.qty_milli / l.factor : undefined);
    if (qty == null) throw new AppError(422, "qty_required", "Dòng báo giá chưa có số lượng, cần nhập khi chuyển đơn", { productId: l.product_id });
    // báo giá có thuế theo dòng → đơn giữ đúng thuế suất của dòng; báo giá cũ → theo hàng / mặc định
    return { productId: l.product_id, unit: l.unit, qty, ...(q.vat_by_line ? { vatRateBp: l.vat_rate_bp } : {}) };
  });
  const cc = c as unknown as C2;
  const res = await createB2bOrder(cc, {
    customerId: q.customer_id, quoteId: id, addressId: b.addressId, deliveryDate: b.deliveryDate, note: b.note,
    lines, clientUuid: b.clientUuid ?? `quote:${id}`,
  });
  // Giữ tồn (ném 409 insufficient_stock, đơn vẫn `new`)
  try {
    if (!res.replay || (await db.prepare(`SELECT status FROM orders WHERE id = ?`).bind(res.orderId).first<{ status: string }>())?.status === "new")
      await confirmOrderFlow(cc, res.orderId);
  } catch (e) {
    if (e instanceof AppError && e.details && typeof e.details === "object") (e.details as any).warnings = res.warnings;
    throw e;
  }
  return c.json({ ...(await loadOrderDetail(db, res.orderId)), warnings: res.warnings }, res.replay ? 200 : 201);
});
