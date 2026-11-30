import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { vnDate } from "../lib/time";
import { BILL_OUTSTANDING_SQL, supplierDebtStatus } from "../services/debt";
import { addVnRange, guarded, pageParams, parseBody } from "../services/http";
import { supplierCredits } from "../services/purchase-post";
import { VN_BANKS } from "../lib/vn-banks";
import { buildVietQr } from "../../shop/worker/lib/vietqr";

/**
 * Nhà cung cấp (nhóm Giao dịch): nhóm NCC, bảng tổng hợp (tổng mua kỳ, lần nhập cuối, nhóm, cổng), chi tiết nhiều tab
 * (thông tin, hàng cung cấp + giá nhập, lịch sử nhập/trả, chất lượng, chiết khấu trả sớm, VietQR trả NCC).
 * Chất lượng NCC chỉ chủ + quản lý xem (purchasing.approve, GD8) và KHÔNG có ở cổng NCC.
 */
export const supplierExtRoutes = new Hono<AppBindings>();

const sid = (c: any) => {
  const n = Number(c.req.param("id"));
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
};
async function loadSupplier(db: D1Database, id: number) {
  const s = await db.prepare(`SELECT s.*, g.name AS group_name FROM suppliers s LEFT JOIN supplier_groups g ON g.id = s.group_id WHERE s.id = ?`).bind(id).first<any>();
  if (!s) throw notFound("supplier_not_found", "Không tìm thấy nhà cung cấp");
  return s;
}

// ---------------------------------------------------------------- nhóm NCC
const groupBody = z.object({ name: z.string().trim().min(1).max(60), sortOrder: z.number().int().min(0).max(999).optional(), active: z.boolean().default(true) });
const groupShape = (g: any) => ({ id: g.id, name: g.name, sortOrder: g.sort_order, active: !!g.active, supplierCount: g.n ?? undefined });

supplierExtRoutes.get("/supplier-groups", requirePerm("inventory.view"), async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT g.*, (SELECT COUNT(*) FROM suppliers s WHERE s.group_id = g.id) AS n FROM supplier_groups g ORDER BY g.sort_order, g.id`).all<any>();
  return c.json({ items: results.map(groupShape), nextCursor: null });
});
supplierExtRoutes.post("/supplier-groups", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, groupBody);
  await guarded(
    () => db.batch([db.prepare(`INSERT INTO supplier_groups(name, sort_order, active) VALUES (?, COALESCE(?, (SELECT COALESCE(MAX(sort_order),0)+1 FROM supplier_groups)), ?)`).bind(b.name, b.sortOrder ?? null, b.active ? 1 : 0), auditStmt(c, { action: "supplier_group.create", entity: "supplier_group", entityId: b.name, after: b })]),
    "Tên nhóm nhà cung cấp đã tồn tại",
  );
  return c.json(groupShape((await db.prepare(`SELECT * FROM supplier_groups WHERE name = ?`).bind(b.name).first<any>())!), 201);
});
supplierExtRoutes.put("/supplier-groups/:id", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  const cur = await db.prepare(`SELECT * FROM supplier_groups WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound();
  const b = await parseBody(c, groupBody);
  await guarded(
    () => db.batch([db.prepare(`UPDATE supplier_groups SET name = ?, sort_order = COALESCE(?, sort_order), active = ? WHERE id = ?`).bind(b.name, b.sortOrder ?? null, b.active ? 1 : 0, id), auditStmt(c, { action: "supplier_group.update", entity: "supplier_group", entityId: id, before: cur, after: b })]),
    "Tên nhóm nhà cung cấp đã tồn tại",
  );
  return c.json(groupShape((await db.prepare(`SELECT * FROM supplier_groups WHERE id = ?`).bind(id).first<any>())!));
});
supplierExtRoutes.delete("/supplier-groups/:id", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  const cur = await db.prepare(`SELECT * FROM supplier_groups WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound();
  const n = await db.prepare(`SELECT COUNT(*) n FROM suppliers WHERE group_id = ?`).bind(id).first<{ n: number }>();
  if ((n?.n ?? 0) > 0) throw conflict("group_in_use", "Nhóm còn nhà cung cấp, hãy chuyển sang nhóm khác hoặc ngừng dùng");
  await db.batch([db.prepare(`DELETE FROM supplier_groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM suppliers WHERE group_id = ?)`).bind(id, id), auditStmt(c, { action: "supplier_group.delete", entity: "supplier_group", entityId: id, before: cur })]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- bảng tổng hợp NCC (M10)
supplierExtRoutes.get("/suppliers-board", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const q = c.req.query();
  const { limit, cursor } = pageParams(c);
  const debtView = can(role, "debt.view");
  const where = ["s.id > ?"];
  const binds: unknown[] = [cursor];
  if (q.q?.trim()) {
    where.push("(s.name LIKE ? OR s.code LIKE ? OR s.phone LIKE ? OR s.tax_code LIKE ?)");
    const l = `%${q.q.trim()}%`;
    binds.push(l, l, l, l);
  }
  if (q.status === "active") where.push("s.active = 1");
  if (q.status === "inactive") where.push("s.active = 0");
  if (q.groupId) (where.push("s.group_id = ?"), binds.push(Number(q.groupId)));
  if (q.kind === "goods" || q.kind === "service") (where.push("s.kind = ?"), binds.push(q.kind));
  if (q.portal === "none") where.push("NOT EXISTS (SELECT 1 FROM supplier_accounts a WHERE a.supplier_id = s.id)");
  if (q.portal === "invited") where.push("EXISTS (SELECT 1 FROM supplier_accounts a WHERE a.supplier_id = s.id AND a.status = 'invited') AND NOT EXISTS (SELECT 1 FROM supplier_accounts a WHERE a.supplier_id = s.id AND a.status = 'active')");
  if (q.portal === "active") where.push("EXISTS (SELECT 1 FROM supplier_accounts a WHERE a.supplier_id = s.id AND a.status = 'active')");
  const range: string[] = [];
  const rb: unknown[] = [];
  addVnRange(q, "d.created_at", range, rb);
  const rangeSql = range.length ? ` AND ${range.join(" AND ")}` : "";
  const sql = `SELECT s.*, g.name AS group_name,
      (SELECT COALESCE(SUM(d.total_amount),0) FROM stock_docs d WHERE d.supplier_id = s.id AND d.type = 'receipt' AND d.status = 'posted'${rangeSql}) AS purchased,
      (SELECT MAX(d.posted_at) FROM stock_docs d WHERE d.supplier_id = s.id AND d.type = 'receipt' AND d.status = 'posted') AS last_receipt_at,
      (SELECT COUNT(*) FROM supplier_accounts a WHERE a.supplier_id = s.id AND a.status = 'active') AS portal_active,
      (SELECT COUNT(*) FROM supplier_accounts a WHERE a.supplier_id = s.id) AS portal_total
    FROM suppliers s LEFT JOIN supplier_groups g ON g.id = s.group_id WHERE ${where.join(" AND ")} ORDER BY s.id LIMIT ?`;
  const { results } = await db.prepare(sql).bind(...rb, ...binds, limit + 1).all<any>();
  const today = vnDate();
  const weekEnd = new Date(Date.parse(today + "T00:00:00Z") + 7 * 86400_000).toISOString().slice(0, 10);
  const items = [];
  for (const s of results.slice(0, limit)) {
    const row: any = {
      id: s.id, code: s.code, name: s.name, phone: s.phone, taxCode: s.tax_code, groupId: s.group_id, groupName: s.group_name ?? null, kind: s.kind,
      paymentTermsDays: s.payment_terms_days, active: !!s.active, zalo: s.zalo, contactName: s.contact_name,
      purchased: s.purchased, lastReceiptAt: s.last_receipt_at ?? null,
      portal: s.portal_active > 0 ? "active" : s.portal_total > 0 ? "invited" : "none",
    };
    if (debtView) {
      const st = await supplierDebtStatus(db, s.id, today);
      const due = await db
        .prepare(`SELECT COALESCE(SUM(os),0) AS s FROM (SELECT ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.supplier_id = ? AND b.status='open' AND b.due_date <= ?) WHERE os > 0`)
        .bind(s.id, weekEnd)
        .first<{ s: number }>();
      Object.assign(row, { outstanding: st.outstanding, overdueAmount: st.overdueAmount, balance: st.balance, dueThisWeek: due?.s ?? 0 });
    }
    items.push(row);
  }
  let kpi: any = null;
  if (debtView) {
    const k = await db
      .prepare(
        `SELECT COALESCE(SUM(os),0) AS debt, COALESCE(SUM(CASE WHEN due_date < ?1 THEN os ELSE 0 END),0) AS overdue, COALESCE(SUM(CASE WHEN due_date <= ?2 THEN os ELSE 0 END),0) AS due_week
           FROM (SELECT b.due_date, ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.status='open') WHERE os > 0`,
      )
      .bind(today, weekEnd)
      .first<any>();
    kpi = { debt: k?.debt ?? 0, overdue: k?.overdue ?? 0, dueThisWeek: k?.due_week ?? 0 };
  }
  return c.json({ items, nextCursor: results.length > limit ? results[limit - 1].id : null, kpi });
});

// ---------------------------------------------------------------- chi tiết: thông tin + tổng quan
supplierExtRoutes.get("/suppliers/:id/overview", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const id = sid(c);
  const s = await loadSupplier(db, id);
  const out: any = {
    id: s.id, code: s.code, name: s.name, phone: s.phone, address: s.address, taxCode: s.tax_code, paymentTermsDays: s.payment_terms_days, active: !!s.active,
    groupId: s.group_id, groupName: s.group_name ?? null, kind: s.kind, contactName: s.contact_name, zalo: s.zalo, email: s.email, note: s.note,
    earlyPayDays: s.early_pay_days, earlyPayDiscountBp: s.early_pay_discount_bp,
  };
  if (can(role, "debt.view")) {
    Object.assign(out, { bankCode: s.bank_code, bankAccount: s.bank_account, bankHolder: s.bank_holder });
    const st = await supplierDebtStatus(db, id);
    const credits = await supplierCredits(db, id);
    out.debt = { ...st, credit: credits.reduce((a, x) => a + x.remaining, 0) };
  }
  const agg = await db
    .prepare(
      `SELECT COUNT(*) AS receipts, COALESCE(SUM(total_amount),0) AS purchased, MAX(posted_at) AS last_at FROM stock_docs WHERE supplier_id = ? AND type = 'receipt' AND status = 'posted'`,
    )
    .bind(id)
    .first<any>();
  out.stats = { receipts: agg?.receipts ?? 0, purchased: agg?.purchased ?? 0, lastReceiptAt: agg?.last_at ?? null };
  const acc = await db.prepare(`SELECT status, COUNT(*) n FROM supplier_accounts WHERE supplier_id = ? GROUP BY status`).bind(id).all<any>();
  out.portal = { accounts: acc.results.reduce((a, r) => a + r.n, 0), active: acc.results.find((r) => r.status === "active")?.n ?? 0 };
  return c.json(out);
});

// ---------------------------------------------------------------- hàng cung cấp + giá nhập (so sánh giữa NCC)
supplierExtRoutes.get("/suppliers/:id/products", requirePerm("inventory.view", "prices.view_cost"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  await loadSupplier(db, id);
  const since30 = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { results: prods } = await db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.base_unit,
              ps.lead_time_days, ps.preferred, ps.agreed_price,
              (SELECT l.unit_cost FROM lots l WHERE l.product_id = p.id AND l.supplier_id = ?1 ORDER BY l.received_at DESC, l.id DESC LIMIT 1) AS last_cost,
              (SELECT l.received_at FROM lots l WHERE l.product_id = p.id AND l.supplier_id = ?1 ORDER BY l.received_at DESC, l.id DESC LIMIT 1) AS last_at,
              (SELECT MIN(l.unit_cost) FROM lots l WHERE l.product_id = p.id AND l.supplier_id = ?1) AS min_cost,
              (SELECT CAST(ROUND(AVG(l.unit_cost)) AS INTEGER) FROM lots l WHERE l.product_id = p.id AND l.supplier_id = ?1 AND l.received_at >= ?2) AS avg30,
              (SELECT l.unit_cost FROM lots l WHERE l.product_id = p.id AND l.supplier_id <> ?1 ORDER BY l.received_at DESC, l.id DESC LIMIT 1) AS other_last_cost,
              (SELECT s2.name FROM lots l JOIN suppliers s2 ON s2.id = l.supplier_id WHERE l.product_id = p.id AND l.supplier_id <> ?1 ORDER BY l.received_at DESC, l.id DESC LIMIT 1) AS other_supplier,
              (SELECT q.price FROM supplier_quotes q WHERE q.supplier_id = ?1 AND q.product_id = p.id ORDER BY q.quote_date DESC LIMIT 1) AS quote_price,
              (SELECT q.quote_date FROM supplier_quotes q WHERE q.supplier_id = ?1 AND q.product_id = p.id ORDER BY q.quote_date DESC LIMIT 1) AS quote_date
         FROM products p LEFT JOIN product_suppliers ps ON ps.product_id = p.id AND ps.supplier_id = ?1
        WHERE p.id IN (SELECT product_id FROM product_suppliers WHERE supplier_id = ?1 UNION SELECT product_id FROM lots WHERE supplier_id = ?1) AND p.merged_into IS NULL
        ORDER BY p.name`,
    )
    .bind(id, since30)
    .all<any>();
  return c.json({
    items: prods.map((p) => ({
      productId: p.id, sku: p.sku, name: p.name, baseUnit: p.base_unit, leadTimeDays: p.lead_time_days ?? null, preferred: !!p.preferred, agreedPrice: p.agreed_price ?? null,
      lastCost: p.last_cost ?? null, lastAt: p.last_at ?? null, minCost: p.min_cost ?? null, avg30: p.avg30 ?? null,
      quotePrice: p.quote_price ?? null, quoteDate: p.quote_date ?? null,
      otherLastCost: p.other_last_cost ?? null, otherSupplier: p.other_supplier ?? null,
      // so sánh với NCC khác (lần nhập gần nhất): % chênh, dương = NCC này đắt hơn
      vsOtherPct: p.last_cost && p.other_last_cost ? Math.round(((p.last_cost - p.other_last_cost) / p.other_last_cost) * 1000) / 10 : null,
    })),
    nextCursor: null,
  });
});

/** Giá thoả thuận theo mặt hàng của một NCC (chủ / quản lý). */
supplierExtRoutes.put("/suppliers/:id/products/:productId/agreed-price", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  const productId = Number(c.req.param("productId"));
  const b = await parseBody(c, z.object({ agreedPrice: z.number().int().min(0).max(10_000_000_000).nullable() }));
  await loadSupplier(db, id);
  const link = await db.prepare(`SELECT * FROM product_suppliers WHERE product_id = ? AND supplier_id = ?`).bind(productId, id).first<any>();
  await db.batch([
    link
      ? db.prepare(`UPDATE product_suppliers SET agreed_price = ? WHERE product_id = ? AND supplier_id = ?`).bind(b.agreedPrice, productId, id)
      : db.prepare(`INSERT INTO product_suppliers(product_id, supplier_id, agreed_price) SELECT id, ?, ? FROM products WHERE id = ?`).bind(id, b.agreedPrice, productId),
    auditStmt(c, { action: "supplier.agreed_price", entity: "supplier", entityId: id, before: { productId, agreedPrice: link?.agreed_price ?? null }, after: { productId, agreedPrice: b.agreedPrice } }),
  ]);
  return c.json({ productId, supplierId: id, agreedPrice: b.agreedPrice });
});

// ---------------------------------------------------------------- lịch sử nhập / trả (gộp theo thời gian)
supplierExtRoutes.get("/suppliers/:id/history", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const id = sid(c);
  await loadSupplier(db, id);
  const q = c.req.query();
  const rangeA: string[] = [];
  const ba: unknown[] = [];
  addVnRange(q, "d.created_at", rangeA, ba);
  const rangeB: string[] = [];
  const bb: unknown[] = [];
  addVnRange(q, "r.created_at", rangeB, bb);
  const costView = can(role, "prices.view_cost");
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT 'receipt' AS kind, d.id, d.code, d.status, d.created_at AS at, d.total_amount AS amount, d.supplier_ref AS ref, NULL AS settle_mode
           FROM stock_docs d WHERE d.supplier_id = ? AND d.type = 'receipt' AND d.status <> 'cancelled' ${rangeA.length ? "AND " + rangeA.join(" AND ") : ""}
         UNION ALL
         SELECT 'return', r.id, r.code, r.status, r.created_at, r.total, NULL, r.settle_mode
           FROM purchase_returns r WHERE r.supplier_id = ? AND r.status <> 'cancelled' ${rangeB.length ? "AND " + rangeB.join(" AND ") : ""}
       ) ORDER BY at DESC LIMIT 200`,
    )
    .bind(id, ...ba, id, ...bb)
    .all<any>();
  return c.json({
    items: results.map((r) => ({ kind: r.kind, id: r.id, code: r.code, status: r.status, at: r.at, ref: r.ref ?? null, settleMode: r.settle_mode ?? null, ...(costView ? { amount: r.amount } : {}) })),
    nextCursor: null,
  });
});

// ---------------------------------------------------------------- chất lượng NCC (chủ / quản lý; không hiện ở cổng NCC)
supplierExtRoutes.get("/suppliers/:id/quality", requirePerm("purchasing.approve"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  await loadSupplier(db, id);
  const days = Math.min(Math.max(Number(c.req.query("days")) || 90, 7), 365);
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  // giao đúng hẹn: PO đã nhận (một phần/đủ) có ngày dự kiến; trễ = ngày nhận đầu tiên (phiếu nhập) sau ngày dự kiến
  const po = await db
    .prepare(
      `SELECT po.id, po.expected_date,
              (SELECT MIN(substr(datetime(d.posted_at,'+7 hours'),1,10)) FROM stock_docs d WHERE d.po_id = po.id AND d.status = 'posted') AS first_in
         FROM purchase_orders po WHERE po.supplier_id = ? AND po.expected_date IS NOT NULL AND po.status IN ('partially_received','received','closed') AND po.created_at >= ?`,
    )
    .bind(id, since)
    .all<any>();
  const measured = po.results.filter((r) => r.first_in);
  const onTime = measured.filter((r) => r.first_in <= r.expected_date).length;
  const purchased = (await db.prepare(`SELECT COALESCE(SUM(total_amount),0) AS s FROM stock_docs WHERE supplier_id = ? AND type='receipt' AND status='posted' AND posted_at >= ?`).bind(id, since).first<any>())!.s as number;
  const returned = (await db.prepare(`SELECT COALESCE(SUM(total),0) AS s, COUNT(*) AS n FROM purchase_returns WHERE supplier_id = ? AND status='posted' AND created_at >= ?`).bind(id, since).first<any>())!;
  const byReason = (await db.prepare(`SELECT COALESCE(reason_code,'khac') AS code, COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM purchase_returns WHERE supplier_id = ? AND status='posted' AND created_at >= ? GROUP BY COALESCE(reason_code,'khac')`).bind(id, since).all<any>()).results;
  // hao cân: (số trên chứng từ NCC − thực nhận) / số trên chứng từ
  const w = (await db
    .prepare(`SELECT COALESCE(SUM(l.doc_qty_milli),0) AS doc, COALESCE(SUM(l.qty_milli),0) AS got FROM stock_doc_lines l JOIN stock_docs d ON d.id = l.doc_id WHERE d.supplier_id = ? AND d.type='receipt' AND d.status='posted' AND d.posted_at >= ? AND l.doc_qty_milli IS NOT NULL`)
    .bind(id, since)
    .first<any>())!;
  // biến động giá: trung bình |% chênh| giữa hai lần nhập liên tiếp của cùng mặt hàng
  const lots = (await db.prepare(`SELECT product_id, unit_cost FROM lots WHERE supplier_id = ? AND received_at >= ? ORDER BY product_id, received_at, id`).bind(id, since).all<any>()).results;
  const moves: number[] = [];
  for (let i = 1; i < lots.length; i++) {
    if (lots[i].product_id === lots[i - 1].product_id && lots[i - 1].unit_cost > 0) moves.push(Math.abs((lots[i].unit_cost - lots[i - 1].unit_cost) / lots[i - 1].unit_cost));
  }
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
  return c.json({
    days,
    onTime: { measured: measured.length, onTime, ratePct: pct(onTime, measured.length) },
    returns: { count: returned.n, total: returned.s, ratePct: pct(returned.s, purchased), byReason },
    shrink: { docMilli: w.doc, receivedMilli: w.got, lossPct: w.doc > 0 ? Math.max(0, Math.round(((w.doc - w.got) / w.doc) * 1000) / 10) : null },
    priceVolatilityPct: moves.length ? Math.round((moves.reduce((s, v) => s + v, 0) / moves.length) * 1000) / 10 : null,
    purchased,
  });
});

// ---------------------------------------------------------------- chiết khấu trả sớm (xem trước) + VietQR trả NCC
supplierExtRoutes.get("/suppliers/:id/early-pay-offer", requirePerm("debt.view"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  const s = await loadSupplier(db, id);
  if (!s.early_pay_days || !s.early_pay_discount_bp) return c.json({ enabled: false, items: [], totalDiscount: 0 });
  const today = vnDate();
  const { results } = await db
    .prepare(`SELECT b.id, b.code, b.total, b.issue_date, b.due_date, COALESCE(b.invoice_date, b.issue_date) AS base, ${BILL_OUTSTANDING_SQL} AS os FROM supplier_bills b WHERE b.supplier_id = ? AND b.status = 'open' AND b.kind = 'goods'`)
    .bind(id)
    .all<any>();
  const items = results
    .filter((b) => b.os > 0 && (Date.parse(today) - Date.parse(b.base)) / 86400_000 <= s.early_pay_days)
    .map((b) => ({ billId: b.id, code: b.code, outstanding: b.os, deadline: new Date(Date.parse(b.base) + s.early_pay_days * 86400_000).toISOString().slice(0, 10), discount: Math.round((b.os * s.early_pay_discount_bp) / 10000) }));
  return c.json({ enabled: true, earlyPayDays: s.early_pay_days, discountBp: s.early_pay_discount_bp, items, totalDiscount: items.reduce((a, x) => a + x.discount, 0) });
});

supplierExtRoutes.get("/suppliers/:id/vietqr", requirePerm("debt.view"), async (c) => {
  const db = c.env.DB;
  const id = sid(c);
  const s = await loadSupplier(db, id);
  const q = z.object({ amount: z.coerce.number().int().min(0).max(10_000_000_000), content: z.string().trim().max(25).optional() }).parse(c.req.query());
  if (!s.bank_code || !s.bank_account) throw new AppError(422, "supplier_no_bank", "Nhà cung cấp chưa có tài khoản ngân hàng");
  const bin = /^\d{6}$/.test(s.bank_code) ? s.bank_code : VN_BANKS.find((b) => b.shortName.toLowerCase() === s.bank_code.toLowerCase())?.bin;
  if (!bin) throw new AppError(422, "bank_unknown", "Chưa nhận ra ngân hàng của NCC — nhập mã BIN 6 số hoặc tên ngắn ngân hàng");
  return c.json({ bankBin: bin, accountNo: s.bank_account, accountHolder: s.bank_holder ?? null, amount: q.amount, content: q.content ?? "", payload: buildVietQr({ bankBin: bin, accountNo: s.bank_account, amount: q.amount, content: q.content ?? "" }) });
});
