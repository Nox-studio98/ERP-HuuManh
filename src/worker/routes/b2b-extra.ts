import { Hono } from "hono";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError } from "../lib/errors";
import { vnDate } from "../lib/time";
import { checkCredit, customerDebtStatus, INVOICE_OUTSTANDING_SQL } from "../services/debt";
import { z } from "zod";
import { ensurePayCode, sepayConfig } from "../services/sepay";
import { renderTemplate, TEMPLATE_DEFS, TEMPLATE_VARS, unknownVars } from "../services/message-templates";
import { debtByBranch } from "./debt-collect";
import { likeOf, parseBody } from "../services/http";

/** Phụ trợ cho màn tạo đơn / soạn hàng đơn sỉ: xem trước hạn mức, đơn trùng, hàng khách hay đặt, soạn gộp, khung giờ giao. */
export const b2bExtraRoutes = new Hono<AppBindings>();

const RANK = (w: string | null) => (w ? w : "99:99");

/** N3: hạn mức theo KHÁCH MẸ trước khi lưu — dư nợ mọi chi nhánh + đơn đang mở chưa lập hoá đơn + đơn này. */
b2bExtraRoutes.get("/b2b/credit-preview", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const customerId = Number(c.req.query("customerId"));
  const amount = Math.max(0, Math.round(Number(c.req.query("amount")) || 0));
  const exclude = Number(c.req.query("excludeOrderId")) || 0;
  if (!customerId) throw new AppError(422, "customer_required", "Thiếu customerId");
  const chk = await checkCredit(db, customerId, amount, exclude);
  const s = chk.status;
  const projected = s.balance + chk.openOrders + amount;
  const overBy = Math.max(0, projected - s.creditLimit);
  const branches = await debtByBranch(db, customerId);
  return c.json({
    customerId, creditLimit: s.creditLimit, balance: s.balance, outstanding: s.outstanding, overdueAmount: s.overdueAmount, overdueCount: s.overdueCount,
    openOrders: chk.openOrders, thisOrder: amount, projected, available: s.creditLimit - s.balance - chk.openOrders, overBy,
    usedBp: s.creditLimit > 0 ? Math.round((projected * 10000) / s.creditLimit) : 0,
    ok: chk.ok, reasons: chk.reasons,
    // 3 lối ra khi vượt (N3): thu bớt nợ bằng QR / gửi chủ duyệt / giảm đơn
    options: overBy > 0 || s.overdueCount > 0
      ? [
          { type: "collect_qr", amount: Math.min(Math.max(overBy, s.overdueAmount), s.outstanding) },
          { type: "request_approval" },
          ...(overBy > 0 ? [{ type: "reduce_order", maxOrderAmount: Math.max(0, amount - overBy) }] : []),
        ]
      : [],
    branches: branches.branches.filter((b) => b.outstanding > 0).concat(branches.unassigned.outstanding > 0 ? [branches.unassigned] : []),
  });
});

/** N11: cùng khách mẹ, cùng chi nhánh, cùng ngày giao đã có đơn mở → hỏi cộng thêm / tạo mới. */
b2bExtraRoutes.get("/b2b/duplicate-check", requirePerm("b2b.view"), async (c) => {
  const q = c.req.query();
  const customerId = Number(q.customerId);
  const addressId = Number(q.addressId);
  if (!customerId || !addressId || !/^\d{4}-\d{2}-\d{2}$/.test(q.deliveryDate ?? "")) throw new AppError(422, "validation_error", "Cần customerId, addressId, deliveryDate");
  const { results } = await c.env.DB
    .prepare(
      `SELECT o.id, o.code, o.status, o.total, o.created_at, o.delivery_window, u.full_name AS created_by_name,
              (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id) AS lines
         FROM orders o LEFT JOIN users u ON u.id = o.created_by
        WHERE o.channel = 'b2b' AND o.kind = 'sale' AND o.customer_id = ? AND o.address_id = ? AND o.delivery_date = ?
          AND o.status IN ('draft','new','confirmed','preparing') AND o.id <> ?
        ORDER BY o.id DESC LIMIT 10`,
    )
    .bind(customerId, addressId, q.deliveryDate, Number(q.excludeOrderId) || 0)
    .all<any>();
  const mins = (iso: string) => Math.round((Date.now() - Date.parse(iso)) / 60000);
  return c.json({
    duplicates: results.map((r) => ({
      id: r.id, code: r.code, status: r.status, total: r.total, lines: r.lines, deliveryWindow: r.delivery_window, createdAt: r.created_at, createdByName: r.created_by_name,
      minutesAgo: mins(r.created_at), editable: ["draft", "new", "confirmed"].includes(r.status), // cộng thêm vào đơn đó = PUT /b2b/orders/:id với dòng gộp
    })),
  });
});

/** Gợi ý "khách hay đặt": các mặt hàng mua nhiều nhất trong N ngày + giá bán lần trước của chính khách. */
b2bExtraRoutes.get("/b2b/customers/:id/frequent-items", requirePerm("b2b.view"), async (c) => {
  const cid = Number(c.req.param("id"));
  const days = Math.min(Math.max(Number(c.req.query("days")) || 90, 1), 365);
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 8, 1), 30);
  const { results } = await c.env.DB
    .prepare(
      `SELECT ol.product_id, p.name, p.base_unit, COUNT(DISTINCT o.id) AS orders, SUM(ol.qty_milli) AS qty_milli, MAX(o.id) AS last_order_id
         FROM order_lines ol JOIN orders o ON o.id = ol.order_id JOIN products p ON p.id = ol.product_id
        WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status NOT IN ('draft','cancelled') AND o.created_at >= ? AND p.active = 1
        GROUP BY ol.product_id ORDER BY orders DESC, qty_milli DESC LIMIT ?`,
    )
    .bind(cid, since, limit)
    .all<any>();
  const items = [];
  for (const r of results) {
    const last = await c.env.DB
      .prepare(`SELECT ol.unit_price, ol.unit, o.code, COALESCE(o.delivery_date, substr(o.created_at,1,10)) AS day FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status NOT IN ('draft','cancelled') AND ol.product_id = ? ORDER BY o.id DESC LIMIT 1`)
      .bind(cid, r.product_id)
      .first<any>();
    items.push({ productId: r.product_id, name: r.name, baseUnit: r.base_unit, orders: r.orders, totalQtyMilli: r.qty_milli, lastPrice: last?.unit_price ?? null, lastUnit: last?.unit ?? null, lastOrderCode: last?.code ?? null, lastDate: last?.day ?? null });
  }
  return c.json({ days, items });
});

/** Giá bán lần trước của khách cho danh sách mặt hàng (màn tạo đơn: "Lần trước 128.000 (25/11)"). */
b2bExtraRoutes.get("/b2b/customers/:id/last-prices", requirePerm("b2b.view"), async (c) => {
  const cid = Number(c.req.param("id"));
  const ids = (c.req.query("productIds") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
  const out: Record<string, { unitPrice: number; unit: string; date: string; orderCode: string }> = {};
  for (const pid of ids) {
    const r = await c.env.DB
      .prepare(`SELECT ol.unit_price, ol.unit, o.code, COALESCE(o.delivery_date, substr(o.created_at,1,10)) AS day FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE o.customer_id = ? AND o.channel = 'b2b' AND o.kind = 'sale' AND o.status NOT IN ('draft','cancelled') AND ol.product_id = ? ORDER BY o.id DESC LIMIT 1`)
      .bind(cid, pid)
      .first<any>();
    if (r) out[pid] = { unitPrice: r.unit_price, unit: r.unit, date: r.day, orderCode: r.code };
  }
  return c.json({ prices: out });
});

/** Khung giờ giao cho phép (Cài đặt b2b.delivery_windows). */
b2bExtraRoutes.get("/b2b/delivery-windows", requirePerm("b2b.view"), async (c) => {
  const raw = (await c.env.DB.prepare(`SELECT value FROM settings WHERE key = 'b2b.delivery_windows'`).first<{ value: string }>())?.value ?? "";
  return c.json({ windows: raw.split(",").map((x) => x.trim()).filter(Boolean) });
});

/**
 * N12: danh sách soạn gộp theo mặt hàng cho một ngày giao — mỗi mặt hàng tổng cần lấy + chia theo đơn/chi nhánh, sắp theo khung giờ sớm nhất.
 * Chỉ đơn đã xác nhận / đang soạn (đã giữ hàng). Lô lấy theo phần đã giữ (FEFO).
 */
b2bExtraRoutes.get("/b2b/pick-list", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("date") ?? "") ? c.req.query("date")! : vnDate();
  const window = c.req.query("window") || null;
  const { results } = await db
    .prepare(
      `SELECT o.id AS order_id, o.code AS order_code, o.delivery_window, o.status, cu.name AS customer_name, a.id AS address_id, a.code AS branch_code, a.label AS branch_label,
              ol.id AS line_id, ol.product_id, ol.qty_milli, ol.note, p.name AS product_name, p.base_unit
         FROM orders o JOIN order_lines ol ON ol.order_id = o.id JOIN products p ON p.id = ol.product_id
         LEFT JOIN customers cu ON cu.id = o.customer_id LEFT JOIN customer_addresses a ON a.id = o.address_id
        WHERE o.channel = 'b2b' AND o.kind = 'sale' AND o.delivery_date = ? AND o.status IN ('confirmed','preparing') AND p.kind <> 'service' ${window ? "AND o.delivery_window = ?" : ""}
        ORDER BY p.name, o.delivery_window, o.id`,
    )
    .bind(date, ...(window ? [window] : []))
    .all<any>();
  const lots = (
    await db
      .prepare(
        `SELECT r.order_line_id, l.lot_code, l.expires_at, SUM(r.qty_milli) AS qty_milli FROM reservations r JOIN lots l ON l.id = r.lot_id
          WHERE r.status = 'active' AND r.order_id IN (SELECT id FROM orders WHERE channel = 'b2b' AND delivery_date = ? AND status IN ('confirmed','preparing')) GROUP BY r.order_line_id, r.lot_id`,
      )
      .bind(date)
      .all<any>()
  ).results;
  const byProduct = new Map<number, any>();
  for (const r of results) {
    const g = byProduct.get(r.product_id) ?? { productId: r.product_id, productName: r.product_name, unit: r.base_unit, totalMilli: 0, earliestWindow: null as string | null, orders: [] as any[] };
    g.totalMilli += r.qty_milli;
    if (r.delivery_window && (!g.earliestWindow || r.delivery_window < g.earliestWindow)) g.earliestWindow = r.delivery_window;
    g.orders.push({
      orderId: r.order_id, orderCode: r.order_code, status: r.status, customerName: r.customer_name, addressId: r.address_id, branchCode: r.branch_code, branchLabel: r.branch_label,
      deliveryWindow: r.delivery_window, qtyMilli: r.qty_milli, note: r.note ?? null,
      lots: lots.filter((x) => x.order_line_id === r.line_id).map((x) => ({ lotCode: x.lot_code, expiresAt: x.expires_at, qtyMilli: x.qty_milli })),
    });
    byProduct.set(r.product_id, g);
  }
  const items = [...byProduct.values()].sort((a, b) => RANK(a.earliestWindow).localeCompare(RANK(b.earliestWindow)) || a.productName.localeCompare(b.productName, "vi"));
  const orders = new Set(results.map((r) => r.order_id));
  return c.json({ date, window, orderCount: orders.size, items });
});

/** Tìm đơn theo mã hàng/tên hàng, số HĐ… được gom ở GET /b2b/orders (xem routes/b2b.ts); đây chỉ giữ helper chung. */
export const orderSearchSql = (q: string, withPhone: boolean) => ({
  sql: `(o.code LIKE ? ESCAPE '\\' OR cu.name LIKE ? ESCAPE '\\' OR cu.code LIKE ? ESCAPE '\\' OR ${withPhone ? "cu.phone" : "''"} LIKE ? ESCAPE '\\' OR o.note LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM customer_addresses ad WHERE ad.id = o.address_id AND (ad.code LIKE ? ESCAPE '\\' OR ad.label LIKE ? ESCAPE '\\'))
        OR EXISTS (SELECT 1 FROM order_lines l2 JOIN products p2 ON p2.id = l2.product_id WHERE l2.order_id = o.id AND (p2.name LIKE ? ESCAPE '\\' OR p2.sku LIKE ? ESCAPE '\\' OR p2.barcode LIKE ? ESCAPE '\\'))
        OR EXISTS (SELECT 1 FROM invoices iv WHERE iv.order_id = o.id AND iv.code LIKE ? ESCAPE '\\'))`,
  binds: Array.from({ length: 11 }, () => likeOf(q)),
});

// ---------------------------------------------------------------- mẫu tin Zalo (N14)

const vnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")}đ`;
const dmy = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");

async function templateText(db: D1Database, key: string, fallback: string) {
  const v = (await db.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first<{ value: string }>())?.value;
  return v && v.trim() ? v : fallback;
}

b2bExtraRoutes.get("/b2b/message-templates", requirePerm("b2b.view"), async (c) => {
  const items = [];
  for (const t of TEMPLATE_DEFS) items.push({ id: t.id, key: t.key, label: t.label, text: await templateText(c.env.DB, t.key, t.text), default: t.text });
  return c.json({ templates: items, variables: TEMPLATE_VARS });
});

/** Dựng nội dung tin từ mẫu + dữ liệu thật. `text` = nội dung nhân viên đã sửa cho riêng lần gửi này (không đổi mẫu gốc). */
b2bExtraRoutes.post("/b2b/message-templates/render", requirePerm("b2b.view"), async (c) => {
  const b = await parseBody(c, z.object({
    template: z.enum(TEMPLATE_DEFS.map((t) => t.id) as [string, ...string[]]),
    text: z.string().max(2000).optional(),
    orderId: z.number().int().positive().optional(),
    invoiceId: z.number().int().positive().optional(),
    customerId: z.number().int().positive().optional(),
    amount: z.number().int().positive().max(10_000_000_000).optional(),
    collectCode: z.string().max(40).optional(),
  }));
  const db = c.env.DB;
  const def = TEMPLATE_DEFS.find((t) => t.id === b.template)!;
  const text = b.text ?? (await templateText(db, def.key, def.text));
  const bad = unknownVars(text);
  if (bad.length) throw new AppError(422, "unknown_template_var", `Biến không hợp lệ: ${bad.map((x) => `{${x}}`).join(", ")}`, { vars: bad });
  const vars: Record<string, string | number | null> = { xung_ho: "anh/chị" };
  const st = (k: string) => db.prepare(`SELECT value FROM settings WHERE key = ?`).bind(k).first<{ value: string }>().then((r) => r?.value ?? "");
  vars.cua_hang = (await st("shop.name")) || "Rau Huy Hùng";
  vars.hotline = await st("shop.hotline");
  let customerId = b.customerId ?? null;
  let orderId = b.orderId ?? null;
  if (b.invoiceId) {
    const i = await db.prepare(`SELECT i.id, i.code, i.customer_id, i.order_id, i.total, i.due_date, ${INVOICE_OUTSTANDING_SQL} AS os FROM invoices i WHERE i.id = ?`).bind(b.invoiceId).first<any>();
    if (!i) throw new AppError(404, "invoice_not_found", "Không tìm thấy hoá đơn");
    customerId = i.customer_id; orderId = orderId ?? i.order_id;
    Object.assign(vars, { so_hoa_don: i.code, han_thanh_toan: dmy(i.due_date), tong: vnd(i.total), so_tien: vnd(Math.max(0, i.os)) });
    const cfg = await sepayConfig(db);
    if (cfg.enabled && cfg.flow.b2b && i.os > 0) vars.ma_thanh_toan = await ensurePayCode(db, "b2b", i.id);
  }
  if (orderId) {
    const o = await db.prepare(`SELECT o.code, o.customer_id, o.delivery_date, o.delivery_window, o.total, a.label, a.code AS acode FROM orders o LEFT JOIN customer_addresses a ON a.id = o.address_id WHERE o.id = ? AND o.channel = 'b2b'`).bind(orderId).first<any>();
    if (!o) throw new AppError(404, "order_not_found", "Không tìm thấy đơn sỉ");
    customerId = customerId ?? o.customer_id;
    Object.assign(vars, { ma_don: o.code, ngay_giao: dmy(o.delivery_date), khung_gio: o.delivery_window ?? "", chi_nhanh: o.label ?? "", ...(vars.tong ? {} : { tong: vnd(o.total) }) });
  }
  if (customerId) {
    const cu = await db.prepare(`SELECT name FROM customers WHERE id = ?`).bind(customerId).first<{ name: string }>();
    const s = await customerDebtStatus(db, customerId);
    Object.assign(vars, { ten_khach: cu?.name ?? "", no_con_lai: vnd(Math.max(0, s.balance)), han_muc: vnd(s.creditLimit) });
    if (!vars.so_tien) vars.so_tien = vnd(Math.max(0, s.overdueAmount || s.outstanding));
  }
  if (b.amount) vars.so_tien = vnd(b.amount);
  if (b.collectCode) vars.ma_thanh_toan = b.collectCode;
  return c.json({ template: b.template, text: renderTemplate(text, vars) });
});

/** Lịch sử thao tác trên một đơn sỉ (tạo, sửa, duyệt hạn mức, soạn, giao, huỷ, trả hàng): ai, lúc nào, đổi gì. */
b2bExtraRoutes.get("/b2b/orders/:id/history", requirePerm("b2b.view"), async (c) => {
  const db = c.env.DB;
  const o = await db.prepare(`SELECT id, code FROM orders WHERE id = ? AND channel = 'b2b' AND kind = 'sale'`).bind(Number(c.req.param("id"))).first<{ id: number; code: string }>();
  if (!o) throw new AppError(404, "order_not_found", "Không tìm thấy đơn sỉ");
  const dels = (await db.prepare(`SELECT code FROM deliveries WHERE order_id = ?`).bind(o.id).all<{ code: string }>()).results.map((d) => d.code);
  const keys = [o.code, ...dels];
  const { results } = await db
    .prepare(
      `SELECT a.id, a.at, a.action, a.entity, a.entity_id, a.reason, a.before_json, a.after_json, u.full_name AS user_name
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
        WHERE (a.entity IN ('b2b_order','delivery') AND a.entity_id IN (${keys.map(() => "?").join(",")})) OR (a.action = 'b2b_order.return' AND a.entity_id = ?)
        ORDER BY a.id DESC LIMIT 200`,
    )
    .bind(...keys, o.code)
    .all<any>();
  const j = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
  return c.json({ items: results.map((r) => ({ id: r.id, at: r.at, action: r.action, userName: r.user_name, reason: r.reason, before: j(r.before_json), after: j(r.after_json) })) });
});
