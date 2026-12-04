import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm, can, maskPhone } from "../lib/rbac";
import { AppError, conflict, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { vnDate } from "../lib/time";
import { assertStmt } from "../services/guard";
import { guarded, parseBody } from "../services/http";
import { WITH, FROM, SORTS, listQuery, customerFilter } from "../services/customer-query";
import { assertGroupExists } from "../services/customer-groups";
import { INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { pointsStmts } from "../services/loyalty-points";
import { buildXlsx, XLSX_MIME, type XlsxColumn } from "../services/xlsx";
import { toCsv } from "../services/debt-ledger";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Công cụ khách hàng dùng chung (lẻ + sỉ): xuất file theo bộ lọc, kiểm trùng khi gõ, phát hiện khách trùng, so sánh trước khi gộp,
 * hành động hàng loạt, liên kết lẻ–sỉ, ẩn danh NĐ13, phân tích hành vi mua, sinh nhật, khu vực.
 * Đăng ký TRƯỚC customerRoutes để /customers/export… không bị /customers/:id bắt.
 */
export const customerToolRoutes = new Hono<AppBindings>();

const idOf = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(422, "validation_error", "Mã khách không hợp lệ");
  return n;
};
const phoneNorm = (p: string) => p.replace(/[^\d+]/g, "");

// ---------------------------------------------------------------- xuất file theo bộ lọc (toàn bộ kết quả, không chỉ trang đã tải)
const EXPORT_COLS: Record<string, { header: string; type?: XlsxColumn["type"]; width: number; debt?: boolean; get: (r: any, pii: boolean) => unknown }> = {
  code: { header: "Mã khách", width: 16, get: (r) => r.code },
  // PR 4b: bỏ cột "Loại" lẻ/sỉ — phân loại khách bằng "Nhóm khách". `cols=type` (client cũ) vẫn nhận, ra cột Nhóm khách.
  type: { header: "Nhóm khách", width: 18, get: (r) => r.group_name },
  name: { header: "Tên khách", width: 30, get: (r) => r.name },
  phone: { header: "SĐT", width: 14, get: (r, pii) => (pii ? r.phone : maskPhone(r.phone, "warehouse")) },
  email: { header: "Email", width: 24, get: (r, pii) => (r.email && !pii ? "***" : r.email) },
  taxCode: { header: "Mã số thuế", width: 14, get: (r) => r.tax_code },
  group: { header: "Nhóm khách", width: 18, get: (r) => r.group_name },
  owner: { header: "Phụ trách", width: 16, get: (r) => r.owner_name },
  area: { header: "Khu vực", width: 14, get: (r) => r.area },
  points: { header: "Điểm", type: "int", width: 8, get: (r) => r.points },
  spend: { header: "Tổng bán", type: "money", width: 14, get: (r) => r.spend },
  orders: { header: "Số lần mua", type: "int", width: 10, get: (r) => r.orders_count },
  lastPurchase: { header: "Mua gần nhất", type: "date", width: 12, get: (r) => (r.last_purchase_at ? String(r.last_purchase_at).slice(0, 10) : null) },
  debt: { header: "Công nợ", type: "money", width: 14, debt: true, get: (r) => r.balance },
  overdue: { header: "Nợ quá hạn", type: "money", width: 14, debt: true, get: (r) => r.overdue_amount },
  creditLimit: { header: "Hạn mức nợ", type: "money", width: 14, debt: true, get: (r) => r.credit_limit },
  terms: { header: "Hạn thanh toán (ngày)", type: "int", width: 12, debt: true, get: (r) => r.payment_terms_days },
  active: { header: "Trạng thái", width: 12, get: (r) => (r.anonymized_at ? "Đã ẩn danh" : r.active ? "Đang hoạt động" : "Ngừng") },
};
const EXPORT_MAX = 20000;

customerToolRoutes.get("/customers/export", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const role = c.get("user").role;
  const pii = can(role, "customers.view_pii");
  const dv = can(role, "debt.view");
  const q = listQuery.parse(c.req.query());
  const f = customerFilter(q, dv, pii);
  const format = c.req.query("format") === "csv" ? "csv" : "xlsx";
  const ids = (c.req.query("ids") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5000);
  const where = [...f.where];
  const binds = [...f.binds];
  if (ids.length) (where.push(`cu.id ${IN_J}`), binds.push(jarr(ids))); // chỉ các dòng đã chọn
  const wanted = [...new Set((c.req.query("cols") ?? "").split(",").filter((k) => EXPORT_COLS[k]).map((k) => (k === "type" ? "group" : k)))];
  const keys = (wanted.length ? wanted : ["code", "name", "phone", "group", "spend", "orders", "lastPurchase", "debt", "overdue", "active"]).filter((k) => dv || !EXPORT_COLS[k].debt);
  const rows = (
    await db
      .prepare(
        `${WITH} SELECT cu.*, g.name AS group_name, u.full_name AS owner_name, COALESCE(sp.spend, 0) AS spend, sp.last_at AS last_purchase_at, COALESCE(sp.n, 0) AS orders_count,
                d.balance, d.overdue_amount ${FROM} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${SORTS[q.sort]} LIMIT ?`,
      )
      .bind(vnDate(), ...binds, EXPORT_MAX + 1)
      .all<any>()
  ).results;
  if (rows.length > EXPORT_MAX) throw new AppError(422, "too_many_rows", `Kết quả quá ${EXPORT_MAX} dòng — hãy lọc hẹp hơn`);
  const cols = keys.map((k) => EXPORT_COLS[k]);
  const day = vnDate();
  await auditStmt(c, { action: "customer.export", entity: "customer", entityId: "export", after: { rows: rows.length, pii, cols: keys, format } }).run();
  if (format === "csv") {
    const csv = toCsv([cols.map((x) => x.header), ...rows.map((r) => cols.map((x) => x.get(r, pii)))]);
    return new Response(csv, { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="khach-hang_${day}.csv"`, "cache-control": "no-store" } });
  }
  const bytes = buildXlsx([{ name: "Khách hàng", columns: cols.map((x) => ({ header: x.header, type: x.type, width: x.width })), rows: rows.map((r) => cols.map((x) => x.get(r, pii))) }]);
  return new Response(bytes as BodyInit, { status: 200, headers: { "content-type": XLSX_MIME, "content-disposition": `attachment; filename="khach-hang_${day}.xlsx"`, "cache-control": "no-store" } });
});

// ---------------------------------------------------------------- kiểm trùng khi gõ (SĐT / MST) trên MỌI khách — chỉ cảnh báo (PR 4a)
customerToolRoutes.get("/customers/check-duplicate", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const pii = can(c.get("user").role, "customers.view_pii");
  const phone = phoneNorm(c.req.query("phone") ?? "");
  const taxCode = (c.req.query("taxCode") ?? "").trim();
  const excludeId = Number(c.req.query("excludeId") ?? 0) || 0;
  const matches: any[] = [];
  // hasTaxCode: PR 4b chặn trùng SĐT chỉ giữa hai khách cùng KHÔNG có MST (xem assertPhoneFree) — giao diện khoá Lưu sớm theo đúng quy tắc đó
  const view = (r: any, why: string) => ({ id: r.id, code: r.code, name: r.name, type: r.type, active: !!r.active, hasTaxCode: !!String(r.tax_code ?? "").trim(), reason: why, phone: pii ? r.phone : maskPhone(r.phone, "warehouse") });
  if (phone.length >= 8) {
    const rows = (await db.prepare(`SELECT id, code, name, type, phone, active, tax_code FROM customers WHERE phone = ? AND merged_into IS NULL AND id <> ? ORDER BY id LIMIT 10`).bind(phone, excludeId).all<any>()).results;
    matches.push(...rows.map((r) => view(r, "phone")));
  }
  if (taxCode.length >= 8) {
    const rows = (await db.prepare(`SELECT id, code, name, type, phone, active, tax_code FROM customers WHERE tax_code = ? AND merged_into IS NULL AND id <> ? ORDER BY id LIMIT 10`).bind(taxCode, excludeId).all<any>()).results;
    matches.push(...rows.map((r) => view(r, "tax_code")));
  }
  return c.json({ duplicate: matches.length > 0, matches });
});

// ---------------------------------------------------------------- phát hiện khách trùng trên MỌI khách (PR 4b): cùng SĐT, cùng MST, cùng tên
customerToolRoutes.get("/customers/duplicates", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const pii = can(c.get("user").role, "customers.view_pii");
  const rows = (
    await db
      .prepare(
        `WITH sp AS (SELECT customer_id AS cid, SUM(CASE WHEN kind = 'sale' THEN total ELSE -total END) AS spend, SUM(CASE WHEN kind = 'sale' THEN 1 ELSE 0 END) AS n
                       FROM orders WHERE status = 'completed' AND customer_id IS NOT NULL GROUP BY customer_id)
         SELECT cu.id, cu.code, cu.type, cu.name, cu.phone, cu.tax_code, cu.points, cu.version, COALESCE(sp.spend, 0) AS spend, COALESCE(sp.n, 0) AS orders_count, cu.linked_retail_id
           FROM customers cu LEFT JOIN sp ON sp.cid = cu.id
          WHERE cu.merged_into IS NULL AND cu.active = 1 AND cu.anonymized_at IS NULL`,
      )
      .all<any>()
  ).results;
  const mk = (r: any) => ({ id: r.id, code: r.code, type: r.type, name: r.name, phone: pii ? r.phone : maskPhone(r.phone, "warehouse"), points: r.points, version: r.version, spend: r.spend, ordersCount: r.orders_count });
  const clusters: { reason: string; key: string; customers: ReturnType<typeof mk>[] }[] = [];
  const byPhone = new Map<string, any[]>();
  for (const r of rows) if (r.phone) (byPhone.get(phoneNorm(r.phone)) ?? byPhone.set(phoneNorm(r.phone), []).get(phoneNorm(r.phone))!).push(r);
  const inPhoneCluster = new Set<number>();
  for (const [k, list] of byPhone) {
    // bỏ cặp đã liên kết với nhau (hồ sơ "cũng là" nhau, không cần gộp)
    const linked = (x: any) => list.some((y) => y.id !== x.id && (y.linked_retail_id === x.id || x.linked_retail_id === y.id));
    const cand = list.length === 2 && linked(list[0]) ? [] : list;
    if (cand.length < 2) continue;
    clusters.push({ reason: "phone", key: pii ? k : maskPhone(k, "warehouse") ?? "", customers: cand.map(mk) });
    cand.forEach((x) => inPhoneCluster.add(x.id));
  }
  const byTax = new Map<string, any[]>();
  for (const r of rows) if (r.tax_code && String(r.tax_code).trim()) (byTax.get(String(r.tax_code).trim()) ?? byTax.set(String(r.tax_code).trim(), []).get(String(r.tax_code).trim())!).push(r);
  for (const [k, list] of byTax) if (list.length >= 2 && !list.every((x) => inPhoneCluster.has(x.id))) clusters.push({ reason: "tax_code", key: k, customers: list.map(mk) });
  const byName = new Map<string, any[]>();
  for (const r of rows) {
    const k = String(r.name).normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k)!.push(r);
  }
  for (const [k, list] of byName) if (list.length >= 2 && !list.every((x) => inPhoneCluster.has(x.id))) clusters.push({ reason: "name", key: k, customers: list.map(mk) });
  return c.json({ items: clusters.slice(0, 100), total: clusters.length });
});

// ---------------------------------------------------------------- so sánh hai hồ sơ trước khi gộp
customerToolRoutes.get("/customers/merge-preview", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const pii = can(c.get("user").role, "customers.view_pii");
  const sid = idOf(c.req.query("sourceId") ?? "");
  const tid = idOf(c.req.query("targetId") ?? "");
  if (sid === tid) throw new AppError(422, "merge_same", "Không thể gộp khách vào chính nó");
  const load = async (id: number) => {
    const r = await db.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first<any>();
    if (!r) throw notFound("customer_not_found", "Không tìm thấy khách");
    const n = await db
      .prepare(`SELECT (SELECT COUNT(*) FROM orders WHERE customer_id = ?1) AS orders, (SELECT COUNT(*) FROM shop_accounts WHERE customer_id = ?1 AND deleted_at IS NULL) AS accounts,
                       (SELECT COUNT(*) FROM vouchers WHERE customer_id = ?1) AS vouchers, (SELECT COUNT(*) FROM quotes WHERE customer_id = ?1) + (SELECT COUNT(*) FROM recurring_orders WHERE customer_id = ?1) AS b2b_docs,
                       EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = ?1 AND i.status = 'open' AND i.kind IN ('sale','replacement') AND ${INVOICE_OUTSTANDING_SQL} > 0) AS unpaid`)
      .bind(id)
      .first<any>();
    return {
      id: r.id, code: r.code, type: r.type, name: r.name, phone: pii ? r.phone : maskPhone(r.phone, "warehouse"), email: r.email && !pii ? "***" : r.email,
      birthday: pii ? r.birthday : null, address: pii ? r.address : r.address ? "***" : null, points: r.points, active: !!r.active, version: r.version, mergedInto: r.merged_into, anonymized: !!r.anonymized_at,
      orders: n.orders, shopAccounts: n.accounts, vouchers: n.vouchers, b2bDocs: n.b2b_docs, hasUnpaidInvoices: !!n.unpaid,
    };
  };
  const source = await load(sid);
  const target = await load(tid);
  const blockers: { code: string; message: string }[] = [];
  if (source.mergedInto || target.mergedInto) blockers.push({ code: "customer_merged", message: "Một trong hai hồ sơ đã được gộp" });
  if (!target.active) blockers.push({ code: "target_inactive", message: "Khách đích đang ngừng hoạt động" });
  if (source.hasUnpaidInvoices) blockers.push({ code: "has_unpaid_invoices", message: "Khách nguồn còn hoá đơn chưa trả hết — thu nợ rồi mới gộp" });
  return c.json({
    source, target, blockers, canMerge: blockers.length === 0,
    result: { orders: source.orders + target.orders, points: source.points + target.points, shopAccounts: source.shopAccounts + target.shopAccounts, vouchers: source.vouchers + target.vouchers, b2bDocs: source.b2bDocs + target.b2bDocs },
  });
});

// ---------------------------------------------------------------- hành động hàng loạt
const bulkIds = z.array(z.number().int().positive()).min(1).max(200);

async function loadBulk(db: D1Database, ids: number[]) {
  const uniq = [...new Set(ids)];
  const rows = (await db.prepare(`SELECT id, code, type, active, version, customer_group_id AS gid, owner_user_id AS oid, merged_into, anonymized_at FROM customers WHERE id ${IN_J}`).bind(jarr(uniq)).all<any>()).results;
  if (rows.length !== uniq.length) throw new AppError(422, "customer_not_found", "Có khách không tồn tại");
  if (rows.some((r) => r.merged_into || r.anonymized_at)) throw new AppError(422, "customer_unavailable", "Có khách đã gộp hoặc đã ẩn danh");
  return rows;
}

/** Gán nhóm hàng loạt cho mọi khách (PR 4b: nhóm không giới hạn loại). Ghim tay để cron không chuyển đi. */
customerToolRoutes.post("/customers/bulk/group", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ ids: bulkIds, customerGroupId: z.number().int().positive(), lock: z.boolean().default(true) }));
  const rows = await loadBulk(db, b.ids);
  await assertGroupExists(db, b.customerGroupId);
  await db.batch([
    db.prepare(`UPDATE customers SET customer_group_id = ?, group_locked = ?, version = version + 1 WHERE id ${IN_J}`).bind(b.customerGroupId, b.lock ? 1 : 0, jarr(rows.map((r) => r.id))),
    ...rows.map((r) => auditStmt(c, { action: "customer.group_change", entity: "customer", entityId: r.id, before: { customerGroupId: r.gid }, after: { customerGroupId: b.customerGroupId, locked: b.lock }, reason: "Gán nhóm hàng loạt" })),
  ]);
  return c.json({ updated: rows.length });
});

customerToolRoutes.post("/customers/bulk/owner", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ ids: bulkIds, ownerUserId: z.number().int().positive().nullable() }));
  if (b.ownerUserId && !(await db.prepare(`SELECT 1 FROM users WHERE id = ? AND active = 1`).bind(b.ownerUserId).first())) throw new AppError(422, "invalid_owner", "Người phụ trách không tồn tại hoặc đã nghỉ");
  const rows = await loadBulk(db, b.ids);
  await db.batch([
    db.prepare(`UPDATE customers SET owner_user_id = ?, version = version + 1 WHERE id ${IN_J}`).bind(b.ownerUserId, jarr(rows.map((r) => r.id))),
    ...rows.map((r) => auditStmt(c, { action: "customer.owner_change", entity: "customer", entityId: r.id, before: { ownerUserId: r.oid }, after: { ownerUserId: b.ownerUserId }, reason: "Gán người phụ trách hàng loạt" })),
  ]);
  return c.json({ updated: rows.length });
});

/** Ngừng / kích hoạt hàng loạt (mọi khách, PR 4b). Khách còn báo giá mở / đơn lặp đang chạy (khi ngừng) hoặc trùng SĐT với khách đang hoạt động (khi kích hoạt) bị bỏ qua — trả về trong `skipped` kèm lý do. */
customerToolRoutes.post("/customers/bulk/active", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const b = await parseBody(c, z.object({ ids: bulkIds, active: z.boolean(), reason: z.string().trim().max(300).optional() }));
  const rows = await loadBulk(db, b.ids);
  const ok: any[] = [];
  const skipped: { id: number; code: string; reason: string }[] = [];
  for (const r of rows) {
    if (!!r.active === b.active) { skipped.push({ id: r.id, code: r.code, reason: "Đã ở trạng thái này" }); continue; }
    if (!b.active) {
      const open = await db
        .prepare(`SELECT (SELECT COUNT(*) FROM quotes WHERE customer_id = ?1 AND status IN ('draft','pending_approval','sent')) + (SELECT COUNT(*) FROM recurring_orders WHERE customer_id = ?1 AND active = 1) AS n`)
        .bind(r.id)
        .first<{ n: number }>();
      if (open?.n) { skipped.push({ id: r.id, code: r.code, reason: "Còn báo giá mở hoặc đơn lặp đang chạy" }); continue; }
    }
    if (b.active) {
      // cùng luật assertPhoneFree (routes/customers.ts): chỉ hai khách cá nhân (không MST) không được trùng SĐT
      const dup = await db
        .prepare(
          `SELECT 1 FROM customers o JOIN customers me ON me.id = ? WHERE o.active = 1 AND o.merged_into IS NULL AND o.id <> me.id AND o.phone = me.phone AND me.phone IS NOT NULL
              AND COALESCE(TRIM(me.tax_code), '') = '' AND COALESCE(TRIM(o.tax_code), '') = ''`,
        )
        .bind(r.id)
        .first();
      if (dup) { skipped.push({ id: r.id, code: r.code, reason: "Trùng số điện thoại với khách đang hoạt động" }); continue; }
    }
    ok.push(r);
  }
  if (ok.length)
    await db.batch([
      db.prepare(`UPDATE customers SET active = ?, version = version + 1 WHERE id ${IN_J}`).bind(b.active ? 1 : 0, jarr(ok.map((r) => r.id))),
      ...ok.map((r) => auditStmt(c, { action: b.active ? "customer.activate" : "customer.deactivate", entity: "customer", entityId: r.id, before: { active: !!r.active }, after: { active: b.active }, reason: b.reason ?? "Hàng loạt" })),
    ]);
  return c.json({ updated: ok.length, skipped });
});

// ---------------------------------------------------------------- liên kết hai hồ sơ cùng người (N5) — không gộp hồ sơ. PR 4b: mọi khách (không còn chỉ sỉ → lẻ)
customerToolRoutes.post("/customers/:id/link-retail", requirePerm("b2b.write"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const b = await parseBody(c, z.object({ retailId: z.number().int().positive().nullable(), version: z.number().int().positive() }));
  const cur = await db.prepare(`SELECT id, type, version, linked_retail_id FROM customers WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("customer_not_found", "Không tìm thấy khách");
  if (b.retailId === id) throw new AppError(422, "invalid_retail", "Không liên kết khách với chính nó");
  if (cur.version !== b.version) throw conflict("version_conflict", "Hồ sơ vừa được người khác sửa — hãy tải lại", { version: cur.version });
  if (b.retailId) {
    const r = await db.prepare(`SELECT id, type, merged_into, anonymized_at FROM customers WHERE id = ?`).bind(b.retailId).first<any>();
    if (!r || r.merged_into || r.anonymized_at) throw new AppError(422, "invalid_retail", "Khách không hợp lệ để liên kết");
  }
  await guarded(() =>
    db.batch([
      assertStmt(db, "customer.link_retail", `SELECT version = ? AND merged_into IS NULL FROM customers WHERE id = ?`, [b.version, id]),
      db.prepare(`UPDATE customers SET linked_retail_id = ?, version = version + 1 WHERE id = ?`).bind(b.retailId, id),
      auditStmt(c, { action: b.retailId ? "customer.link_retail" : "customer.unlink_retail", entity: "customer", entityId: id, before: { linkedRetailId: cur.linked_retail_id }, after: { linkedRetailId: b.retailId } }),
    ]),
  );
  return c.json({ id, linkedRetailId: b.retailId });
});

// ---------------------------------------------------------------- ẩn danh theo yêu cầu NĐ13 (PR 4b: mọi khách không có tài khoản web, hết nợ, chưa có hoá đơn GTGT điện tử đã phát hành)
/** Khách đã có hoá đơn GTGT điện tử ĐÃ PHÁT HÀNH: giữ hồ sơ người mua (hoá đơn đã phát hành bất biến, phải đối chiếu được). */
const ISSUED_VAT_SQL = `EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = ? AND i.einvoice_status = 'issued')`;
customerToolRoutes.post("/customers/:id/anonymize", requirePerm("b2b.approve"), async (c) => {
  const db = c.env.DB;
  const user = c.get("user");
  const id = idOf(c.req.param("id"));
  const b = await parseBody(c, z.object({ version: z.number().int().positive(), reason: z.string().trim().min(3).max(300) }));
  const cur = await db.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first<any>();
  if (!cur) throw notFound("customer_not_found", "Không tìm thấy khách");
  if (cur.anonymized_at) throw conflict("already_anonymized", "Hồ sơ đã ẩn danh");
  if (cur.merged_into) throw conflict("customer_merged", "Khách này đã được gộp vào hồ sơ khác");
  if (cur.version !== b.version) throw conflict("version_conflict", "Hồ sơ vừa được người khác sửa — hãy tải lại", { version: cur.version });
  const acc = await db.prepare(`SELECT COUNT(*) n FROM shop_accounts WHERE customer_id = ? AND deleted_at IS NULL`).bind(id).first<{ n: number }>();
  if (acc!.n) throw new AppError(422, "has_shop_account", "Khách còn tài khoản website — để khách tự xoá tài khoản hoặc xử lý tài khoản trước");
  const unpaid = await db.prepare(`SELECT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = ? AND i.status = 'open' AND i.kind IN ('sale','replacement') AND ${INVOICE_OUTSTANDING_SQL} > 0) AS bad`).bind(id).first<{ bad: number }>();
  if (unpaid!.bad) throw new AppError(422, "has_unpaid_invoices", "Khách còn hoá đơn chưa trả hết — thu nợ rồi mới ẩn danh");
  const vat = await db.prepare(`SELECT ${ISSUED_VAT_SQL} AS bad`).bind(id).first<{ bad: number }>();
  if (vat!.bad) throw new AppError(422, "has_issued_vat_invoice", "Khách đã có hoá đơn GTGT điện tử đã phát hành — phải giữ hồ sơ người mua, chỉ ngừng hoạt động được");
  const name = `Khách đã xoá #${id}`;
  await guarded(() =>
    db.batch([
      assertStmt(db, "customer.anonymize", `SELECT version = ? AND anonymized_at IS NULL AND merged_into IS NULL AND NOT ${ISSUED_VAT_SQL} FROM customers WHERE id = ?`, [b.version, id, id]),
      // sổ điểm bất biến: đưa điểm về 0 bằng bút toán điều chỉnh
      ...pointsStmts(db, null, id, "adjust", -cur.points, "Ẩn danh theo yêu cầu NĐ13: huỷ điểm", user.id),
      db
        .prepare(
          `UPDATE customers SET name = ?, phone = NULL, email = NULL, birthday = NULL, gender = NULL, address = NULL, area = NULL, note = NULL, active = 0,
                  tax_code = NULL, billing_address = NULL,
                  marketing_consent_at = NULL, marketing_consent_source = NULL, owner_user_id = NULL, anonymized_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), version = version + 1 WHERE id = ?`,
        )
        .bind(name, id),
      auditStmt(c, { action: "customer.anonymize", entity: "customer", entityId: id, before: { code: cur.code, points: cur.points }, after: { name }, reason: b.reason }),
    ]),
  );
  return c.json({ id, name, anonymized: true });
});

// ---------------------------------------------------------------- phân tích hành vi mua (lẻ + sỉ)
const DOW = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
customerToolRoutes.get("/customers/:id/analytics", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const id = idOf(c.req.param("id"));
  const cu = await db.prepare(`SELECT id, type, created_at FROM customers WHERE id = ?`).bind(id).first<any>();
  if (!cu) throw notFound("customer_not_found", "Không tìm thấy khách hàng");
  const range = c.req.query("range") ?? "3m";
  const days = ({ "30d": 30, "3m": 92, "12m": 366 } as Record<string, number>)[range];
  if (!days) throw new AppError(422, "validation_error", "range phải là 30d, 3m hoặc 12m");
  const addressId = c.req.query("addressId") ? Number(c.req.query("addressId")) : null;
  if (addressId !== null && (!Number.isInteger(addressId) || addressId <= 0)) throw new AppError(422, "validation_error", "addressId không hợp lệ");
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const cost = can(c.get("user").role, "prices.view_cost");
  const af = addressId ? " AND o.address_id = ?" : "";
  const base = [id, since, ...(addressId ? [addressId] : [])];
  const W = `o.customer_id = ? AND o.status = 'completed' AND o.created_at >= ?${af}`;
  const tot = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN o.kind = 'sale' THEN o.total END), 0) AS bought, COALESCE(SUM(CASE WHEN o.kind = 'return' THEN o.total END), 0) AS returned,
              SUM(CASE WHEN o.kind = 'sale' THEN 1 ELSE 0 END) AS orders, SUM(CASE WHEN o.kind = 'return' THEN 1 ELSE 0 END) AS returns FROM orders o WHERE ${W}`,
    )
    .bind(...base)
    .first<any>();
  const life = await db
    .prepare(`SELECT MIN(created_at) AS first_at, MAX(CASE WHEN kind = 'sale' THEN created_at END) AS last_at FROM orders WHERE customer_id = ? AND status = 'completed'`)
    .bind(id)
    .first<any>();
  const byMonth = (await db.prepare(`SELECT substr(datetime(o.created_at, '+7 hours'), 1, 7) AS month, SUM(CASE WHEN o.kind = 'sale' THEN o.total ELSE -o.total END) AS revenue, SUM(CASE WHEN o.kind = 'sale' THEN 1 ELSE 0 END) AS orders FROM orders o WHERE ${W} GROUP BY 1 ORDER BY 1`).bind(...base).all<any>()).results;
  const byDow = (await db.prepare(`SELECT CAST(strftime('%w', datetime(o.created_at, '+7 hours')) AS INTEGER) AS dow, COUNT(*) AS n FROM orders o WHERE ${W} AND o.kind = 'sale' GROUP BY 1`).bind(...base).all<any>()).results;
  const byHour = (await db.prepare(`SELECT CAST(strftime('%H', datetime(o.created_at, '+7 hours')) AS INTEGER) AS h, COUNT(*) AS n FROM orders o WHERE ${W} AND o.kind = 'sale' GROUP BY 1`).bind(...base).all<any>()).results;
  const byChannel = (await db.prepare(`SELECT o.channel, COUNT(*) AS n, SUM(o.total) AS revenue FROM orders o WHERE ${W} AND o.kind = 'sale' GROUP BY o.channel ORDER BY revenue DESC`).bind(...base).all<any>()).results;
  const top = (
    await db
      .prepare(
        `SELECT p.id, p.sku, p.name, SUM(ol.qty_milli) AS qty_milli, SUM(ol.line_total) AS amount${cost ? ", SUM(ol.cost_amount) AS cost" : ""}
           FROM order_lines ol JOIN orders o ON o.id = ol.order_id JOIN products p ON p.id = ol.product_id
          WHERE ${W} AND o.kind = 'sale' GROUP BY p.id ORDER BY amount DESC LIMIT 20`,
      )
      .bind(...base)
      .all<any>()
  ).results;
  let byBranch: unknown = undefined;
  // PR 4b: tách theo chi nhánh cho mọi khách có chi nhánh (không còn theo loại)
  const hasBranch = await db.prepare(`SELECT 1 FROM customer_addresses WHERE customer_id = ? LIMIT 1`).bind(id).first();
  if (hasBranch)
    byBranch = (
      await db
        .prepare(
          `SELECT a.id AS address_id, a.code, a.label, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS revenue
             FROM orders o LEFT JOIN customer_addresses a ON a.id = o.address_id
            WHERE o.customer_id = ? AND o.status = 'completed' AND o.kind = 'sale' AND o.created_at >= ? GROUP BY a.id ORDER BY revenue DESC`,
        )
        .bind(id, since)
        .all<any>()
    ).results.map((r) => ({ addressId: r.address_id, code: r.code, label: r.label ?? "Chưa gán chi nhánh", orders: r.orders, revenue: r.revenue }));
  const orders = tot?.orders ?? 0;
  const peakDow = [...byDow].sort((a, b) => b.n - a.n)[0];
  const peakHour = [...byHour].sort((a, b) => b.n - a.n)[0];
  return c.json({
    range, since,
    customerSince: (life?.first_at ?? cu.created_at ?? null) as string | null,
    lastPurchaseAt: life?.last_at ?? null,
    purchases: { bought: tot?.bought ?? 0, returned: tot?.returned ?? 0, net: (tot?.bought ?? 0) - (tot?.returned ?? 0), orders, returns: tot?.returns ?? 0, returnRateBp: tot?.bought ? Math.round(((tot.returned ?? 0) * 10000) / tot.bought) : 0, avgOrder: orders ? Math.round((tot.bought ?? 0) / orders) : 0 },
    usualDay: peakDow ? { dow: peakDow.dow, label: DOW[peakDow.dow], orders: peakDow.n } : null,
    usualHour: peakHour ? { hour: peakHour.h, orders: peakHour.n } : null,
    byDow: DOW.map((label, dow) => ({ dow, label, orders: byDow.find((x) => x.dow === dow)?.n ?? 0 })),
    byHour: byHour.map((x) => ({ hour: x.h, orders: x.n })),
    byMonth: byMonth.map((x) => ({ month: x.month, revenue: x.revenue, orders: x.orders })),
    byChannel: byChannel.map((x) => ({ channel: x.channel, orders: x.n, revenue: x.revenue })),
    topProducts: top.map((x) => ({ productId: x.id, sku: x.sku, name: x.name, qtyMilli: x.qty_milli, amount: x.amount, ...(cost ? { profit: x.amount - x.cost } : {}) })),
    ...(byBranch ? { byBranch } : {}),
    enoughData: orders >= 3,
  });
});

// ---------------------------------------------------------------- sinh nhật + khu vực (N9)
customerToolRoutes.get("/customers/birthdays", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const pii = can(c.get("user").role, "customers.view_pii");
  const days = Math.min(Math.max(Number(c.req.query("days") ?? 7) || 7, 1), 60);
  const today = vnDate();
  const out: any[] = [];
  const rows = (
    await db.prepare(`SELECT id, code, name, phone, birthday, marketing_consent_at FROM customers cu WHERE active = 1 AND merged_into IS NULL AND anonymized_at IS NULL AND birthday IS NOT NULL`).all<any>()
  ).results;
  const t0 = Date.parse(today + "T00:00:00Z");
  const year = Number(today.slice(0, 4));
  for (const r of rows) {
    const md = String(r.birthday).slice(-5);
    let d = Date.parse(`${year}-${md}T00:00:00Z`);
    if (Number.isNaN(d)) continue; // 02-29 năm không nhuận
    if (d < t0) d = Date.parse(`${year + 1}-${md}T00:00:00Z`);
    const left = Math.round((d - t0) / 86400_000);
    if (left <= days) out.push({ id: r.id, code: r.code, name: r.name, phone: pii ? r.phone : maskPhone(r.phone, "warehouse"), birthday: md, inDays: left, consent: !!r.marketing_consent_at });
  }
  out.sort((a, b) => a.inDays - b.inDays);
  return c.json({ items: out.slice(0, 200), total: out.length });
});

customerToolRoutes.get("/customers/areas", requirePerm("b2b.view"), async (c) => {
  const rows = (await c.env.DB.prepare(`SELECT area, COUNT(*) AS n FROM customers WHERE area IS NOT NULL AND area <> '' AND merged_into IS NULL GROUP BY area ORDER BY n DESC, area`).all<{ area: string; n: number }>()).results;
  return c.json({ items: rows });
});

