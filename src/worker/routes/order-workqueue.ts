import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings, Role } from "../env";
import { can, maskPhone, requirePerm } from "../lib/rbac";
import { AppError, conflict } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { nextCode } from "../lib/codes";
import { vnDate } from "../lib/time";
import { IN_J, jarr } from "../lib/sql-in";
import { assertStmt } from "../services/guard";
import { confirmOrderFlow } from "../services/b2b-orders";
import { assertNotAwaitingStock, confirmOrder, deliverOrder, prepareOrder, shipOrder } from "../services/online-ops";
import { fillShortagesFromStock } from "../services/shortages";
import { requireAnyPerm } from "./shop-info";

/**
 * Công việc hôm nay & Tổng hợp sản phẩm cho màn Đơn hàng (/orders?view=today).
 *  - GET  /orders/work-queue          : danh sách đơn theo 4 tab công việc + bộ đếm trực tiếp + danh sách Khu vực + KPI.
 *  - POST /orders/aggregate-products  : gộp tổng mặt hàng cần chuẩn bị (kèm tồn kho hiện có & chia theo khách/khung giờ).
 *  - POST /orders/work-queue/advance  : chuyển nhanh trạng thái đơn (1 bấm từng dòng hoặc hàng loạt) qua đúng luồng nghiệp vụ.
 */
export const orderWorkQueueRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;

export type WorkTab = "pending" | "preparing" | "shipping" | "issues" | "all";
const TABS = new Set<WorkTab>(["pending", "preparing", "shipping", "issues", "all"]);

const foldVi = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().trim();

/** Trích quận/huyện từ chuỗi địa chỉ (phần kế cuối ngăn cách bởi dấu phẩy), tương tự online-orders.ts. */
export function extractArea(area: string | null | undefined, zoneName: string | null | undefined, address: string | null | undefined): string | null {
  const a = area?.trim();
  if (a) return a;
  const z = zoneName?.trim();
  if (z) return z;
  if (!address) return null;
  const parts = address.split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const candidate = parts[parts.length - 2];
    if (candidate.length >= 2 && candidate.length <= 50) return candidate;
  }
  return null;
}

/** Phân loại 1 đơn vào tab công việc tương ứng (hoặc null nếu là đơn hoàn tất bình thường). */
export function classifyWorkTab(o: {
  kind: string;
  status: string;
  weight_adjust_status?: string | null;
  refund_due?: number | null;
  created_at?: string | null;
}, sevenDaysAgoIso: string): Exclude<WorkTab, "all"> | null {
  if (o.status === "draft" || o.status === "cancelled") return null;
  const isIssue =
    o.status === "delivery_failed" ||
    o.weight_adjust_status === "pending_customer" ||
    o.weight_adjust_status === "rejected" ||
    (o.refund_due ?? 0) > 0 ||
    (o.kind === "return" && o.status === "completed" && (o.created_at ?? "") >= sevenDaysAgoIso);
  if (isIssue) return "issues";
  if (o.kind !== "sale") return null;
  if (o.status === "new" || o.status === "awaiting_payment") return "pending";
  if (o.status === "confirmed" || o.status === "preparing") return "preparing";
  if (o.status === "shipping") return "shipping";
  return null;
}

function issueReasonOf(o: { kind: string; status: string; weight_adjust_status?: string | null; refund_due?: number | null }): string | null {
  if (o.status === "delivery_failed") return "Giao thất bại";
  if (o.weight_adjust_status === "pending_customer") return "Chờ khách duyệt lệch cân";
  if (o.weight_adjust_status === "rejected") return "Khách từ chối lệch cân";
  if ((o.refund_due ?? 0) > 0) return "Chờ hoàn tiền";
  if (o.kind === "return") return "Phiếu trả hàng";
  return null;
}

function nextActionOf(
  o: { channel: string; status: string; kind: string; active_delivery_id?: number | null },
  tab: Exclude<WorkTab, "all">,
  role: Role,
): { action: "confirm" | "ready_to_ship" | "deliver" | "open_delivery" | "open_detail"; label: string } | null {
  if (tab === "issues") return { action: "open_detail", label: "Xử lý" };
  const isOnline = o.channel === "online" || o.channel === "fresco" || o.channel === "social";
  const isB2b = o.channel === "b2b";
  if (tab === "pending") {
    if (o.status === "awaiting_payment") return { action: "open_detail", label: "Xem thanh toán" };
    if ((isOnline && can(role, "orders.online.manage")) || (isB2b && can(role, "b2b.write")) || (!isOnline && !isB2b && can(role, "orders.edit"))) {
      return { action: "confirm", label: "Xác nhận đơn" };
    }
    return { action: "open_detail", label: "Xem đơn" };
  }
  if (tab === "preparing") {
    if ((isOnline && can(role, "orders.online.manage")) || (isB2b && can(role, "b2b.deliver")) || (!isOnline && !isB2b && can(role, "orders.edit"))) {
      return { action: "ready_to_ship", label: "Sẵn sàng giao hàng" };
    }
    return { action: "open_detail", label: "Xem đơn" };
  }
  if (tab === "shipping") {
    if (isB2b) {
      return o.active_delivery_id
        ? { action: "open_delivery", label: "Xác nhận giao hàng" }
        : { action: "open_detail", label: "Xem phiếu giao" };
    }
    if ((isOnline && can(role, "orders.online.manage")) || (!isOnline && can(role, "orders.edit"))) {
      return { action: "deliver", label: "Xác nhận giao hàng" };
    }
    return { action: "open_detail", label: "Xem đơn" };
  }
  return null;
}

const WORK_QUEUE_SQL = `
  SELECT o.id, o.code, o.channel, o.source, o.source_code, os.name AS source_name, o.kind, o.status,
         o.total, o.created_at, o.delivery_date, o.delivery_window, o.slot_date, ds.label AS slot_label,
         o.customer_id, o.address_id, o.receiver_name, o.receiver_phone, o.ship_address,
         o.payment_method, o.payment_status, o.weight_adjust_status, o.refund_due, o.note,
         cu.name AS customer_name, cu.phone AS customer_phone, cu.area AS customer_area,
         cu.address AS customer_address, cu.billing_address AS customer_billing_address,
         ad.label AS address_label, ad.address AS branch_address,
         z.name AS zone_name,
         (SELECT COUNT(*) FROM order_lines ol WHERE ol.order_id = o.id) AS line_count,
         (SELECT MAX(dl.id) FROM deliveries dl WHERE dl.order_id = o.id AND dl.status IN ('picking','ready','shipping')) AS active_delivery_id
    FROM orders o
    LEFT JOIN customers cu ON cu.id = o.customer_id
    LEFT JOIN customer_addresses ad ON ad.id = o.address_id
    LEFT JOIN delivery_slots ds ON ds.id = o.slot_id
    LEFT JOIN delivery_zones z ON z.id = o.zone_id
    LEFT JOIN order_sources os ON os.code = o.source_code
   WHERE o.status NOT IN ('draft', 'cancelled')
     AND (
       (o.kind = 'sale' AND o.status IN ('new', 'awaiting_payment', 'confirmed', 'preparing', 'shipping', 'delivery_failed'))
       OR o.weight_adjust_status IN ('pending_customer', 'rejected')
       OR (o.refund_due > 0)
       OR (o.kind = 'return' AND o.status = 'completed' AND o.created_at >= ?)
     )
   ORDER BY COALESCE(o.delivery_date, o.slot_date, '9999-12-31') ASC,
            COALESCE(o.delivery_window, ds.label, '99:99') ASC,
            o.id DESC
   LIMIT 500
`;

async function loadWorkQueueRows(db: D1Database, role: Role) {
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const pii = can(role, "customers.view_pii");
  const { results } = await db.prepare(WORK_QUEUE_SQL).bind(sevenDaysAgo).all<any>();
  return results
    .map((r) => {
      const tab = classifyWorkTab(r, sevenDaysAgo);
      if (!tab) return null;
      const rawAddress = r.branch_address || r.ship_address || r.customer_address || r.customer_billing_address || null;
      const deliveryAddress = pii || !rawAddress ? rawAddress : "***";
      const area = extractArea(r.customer_area, r.zone_name, rawAddress);
      const deliveryDate = r.delivery_date || r.slot_date || null;
      const deliveryWindow = r.delivery_window || r.slot_label || null;
      const customerName = r.customer_name || r.receiver_name || "Khách lẻ";
      const phone = maskPhone(r.customer_phone || r.receiver_phone || null, role);
      return {
        id: r.id as number,
        code: String(r.code),
        channel: String(r.channel),
        source: r.source ?? null,
        sourceName: r.source_name ?? null,
        kind: String(r.kind),
        status: String(r.status),
        tab,
        customerId: r.customer_id ?? null,
        customerName,
        customerPhone: phone,
        addressLabel: r.address_label ?? null,
        deliveryAddress,
        rawAddressForSearch: pii ? (rawAddress ?? "") : "",
        area,
        total: Number(r.total ?? 0),
        lineCount: Number(r.line_count ?? 0),
        createdAt: String(r.created_at),
        deliveryDate,
        deliveryWindow,
        paymentMethod: r.payment_method ?? null,
        paymentStatus: r.payment_status ?? null,
        activeDeliveryId: r.active_delivery_id ?? null,
        issueReason: tab === "issues" ? issueReasonOf(r) : null,
        note: r.note ?? null,
        nextAction: nextActionOf(r, tab, role),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

function filterWorkQueue<T extends {
  code: string;
  customerName: string;
  customerPhone: string | null;
  rawAddressForSearch: string;
  area: string | null;
  channel: string;
  deliveryDate: string | null;
  tab: Exclude<WorkTab, "all">;
}>(rows: T[], f: { q?: string; area?: string; channel?: string; day?: string; tab?: WorkTab }) {
  const today = vnDate();
  const tomorrow = vnDate(new Date(Date.now() + 86400_000));
  const needle = f.q?.trim() ? foldVi(f.q) : "";
  const areaNorm = f.area?.trim() ? foldVi(f.area) : "";
  const base = rows.filter((r) => {
    if (f.channel && f.channel !== "all" && r.channel !== f.channel) return false;
    if (f.day === "today" && r.deliveryDate && r.deliveryDate !== today) return false;
    if (f.day === "tomorrow" && r.deliveryDate !== tomorrow) return false;
    if (f.day === "today_tomorrow" && r.deliveryDate && r.deliveryDate !== today && r.deliveryDate !== tomorrow) return false;
    if (areaNorm && foldVi(r.area ?? "") !== areaNorm) return false;
    if (needle) {
      const hay = foldVi([r.code, r.customerName, r.customerPhone ?? "", r.rawAddressForSearch, r.area ?? ""].join(" "));
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  const counts = {
    pending: base.filter((r) => r.tab === "pending").length,
    preparing: base.filter((r) => r.tab === "preparing").length,
    shipping: base.filter((r) => r.tab === "shipping").length,
    issues: base.filter((r) => r.tab === "issues").length,
  };
  const items = !f.tab || f.tab === "all" ? base : base.filter((r) => r.tab === f.tab);
  return { items, counts };
}

orderWorkQueueRoutes.get("/orders/work-queue", requirePerm("orders.view"), async (c) => {
  const q = c.req.query();
  const role = c.get("user").role;
  const tab = (q.tab || "preparing") as WorkTab;
  if (!TABS.has(tab)) throw new AppError(422, "validation_error", "tab không hợp lệ");
  const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 200);
  const allRows = await loadWorkQueueRows(c.env.DB, role);

  // Danh sách Khu vực lấy từ toàn bộ đơn hàng đợi + bảng delivery_zones + customers.area
  const areaSet = new Set<string>();
  for (const r of allRows) if (r.area) areaSet.add(r.area);
  const [zones, custAreas] = await Promise.all([
    c.env.DB.prepare(`SELECT name FROM delivery_zones WHERE active = 1`).all<{ name: string }>(),
    c.env.DB.prepare(`SELECT DISTINCT TRIM(area) AS area FROM customers WHERE active = 1 AND area IS NOT NULL AND TRIM(area) <> '' LIMIT 100`).all<{ area: string }>(),
  ]);
  for (const z of zones.results) if (z.name?.trim()) areaSet.add(z.name.trim());
  for (const a of custAreas.results) if (a.area?.trim()) areaSet.add(a.area.trim());
  const areas = [...areaSet].sort((a, b) => a.localeCompare(b, "vi"));

  const { items, counts } = filterWorkQueue(allRows, {
    q: q.q,
    area: q.area,
    channel: q.channel,
    day: q.day || "all",
    tab,
  });

  const sliced = items.slice(0, limit).map(({ rawAddressForSearch: _omit, ...rest }) => rest);
  const today = vnDate();
  const morningCount = items.filter((r) => r.deliveryDate === today || (r.deliveryWindow && /^(0[4-8]|sáng)/i.test(r.deliveryWindow.trim()))).length;
  const uniqueCustomers = new Set(items.map((r) => r.customerId ?? r.customerName)).size;

  return c.json({
    items: sliced,
    totalCount: items.length,
    counts,
    areas,
    summary: {
      tabOrders: items.length,
      tabLines: items.reduce((s, r) => s + r.lineCount, 0),
      tabCustomers: uniqueCustomers,
      tabTotal: items.reduce((s, r) => s + r.total, 0),
      morningCount,
    },
  });
});

// ====================================================================== Tổng hợp sản phẩm

const aggregateSchema = z.object({
  orderIds: z.array(z.number().int().positive()).max(200).optional(),
  tab: z.enum(["pending", "preparing", "shipping", "issues", "all"]).optional(),
  area: z.string().max(80).optional(),
  channel: z.string().max(30).optional(),
  day: z.enum(["today", "tomorrow", "today_tomorrow", "all"]).optional(),
  q: z.string().max(120).optional(),
});

orderWorkQueueRoutes.post("/orders/aggregate-products", requirePerm("orders.view"), async (c) => {
  const body = aggregateSchema.parse(await c.req.json().catch(() => ({})));
  const db = c.env.DB;
  const role = c.get("user").role;
  const pii = can(role, "customers.view_pii");

  let orderIds: number[];
  if (body.orderIds && body.orderIds.length > 0) {
    orderIds = [...new Set(body.orderIds)];
  } else {
    const allRows = await loadWorkQueueRows(db, role);
    const { items } = filterWorkQueue(allRows, {
      tab: body.tab ?? "preparing",
      area: body.area,
      channel: body.channel,
      day: body.day ?? "all",
      q: body.q,
    });
    orderIds = items.slice(0, 200).map((r) => r.id);
  }

  if (!orderIds.length) {
    return c.json({ orderCount: 0, productCount: 0, totalQtyMilli: 0, shortageCount: 0, items: [] });
  }

  const lines = (
    await db
      .prepare(
        `SELECT ol.order_id, ol.product_id, ol.unit, ol.qty_milli, ol.note,
                o.code AS order_code, o.delivery_date, o.delivery_window, o.slot_date, ds.label AS slot_label,
                o.ship_address, COALESCE(cu.name, o.receiver_name, 'Khách lẻ') AS customer_name,
                cu.area AS customer_area, ad.address AS branch_address, z.name AS zone_name,
                p.sku, p.name AS product_name, p.base_unit, COALESCE(g.name, 'Khác') AS group_name,
                COALESCE((SELECT pu.factor_milli FROM product_units pu WHERE pu.product_id = ol.product_id AND pu.unit = ol.unit), 1000) AS factor_milli
           FROM order_lines ol
           JOIN orders o ON o.id = ol.order_id
           JOIN products p ON p.id = ol.product_id
           LEFT JOIN product_groups g ON g.id = p.group_id
           LEFT JOIN customers cu ON cu.id = o.customer_id
           LEFT JOIN customer_addresses ad ON ad.id = o.address_id
           LEFT JOIN delivery_slots ds ON ds.id = o.slot_id
           LEFT JOIN delivery_zones z ON z.id = o.zone_id
          WHERE ol.order_id ${IN_J} AND o.status NOT IN ('draft', 'cancelled')
          ORDER BY ol.order_id, ol.id`,
      )
      .bind(jarr(orderIds))
      .all<any>()
  ).results;

  const productIds = [...new Set(lines.map((l) => Number(l.product_id)))];
  const stockMap = new Map<number, number>();
  if (productIds.length) {
    const stocks = (
      await db
        .prepare(
          `SELECT product_id, COALESCE(SUM(CASE WHEN status = 'active' AND is_deficit = 0 THEN qty_on_hand_milli ELSE 0 END), 0) AS on_hand
             FROM lots
            WHERE product_id ${IN_J}
            GROUP BY product_id`,
        )
        .bind(jarr(productIds))
        .all<{ product_id: number; on_hand: number }>()
    ).results;
    for (const s of stocks) stockMap.set(s.product_id, Number(s.on_hand ?? 0));
  }

  type AggOrder = {
    orderId: number;
    orderCode: string;
    customerName: string;
    area: string | null;
    deliveryDate: string | null;
    deliveryWindow: string | null;
    qtyMilli: number;
    baseQtyMilli: number;
    unit: string;
    note: string | null;
  };
  type AggProd = {
    productId: number;
    sku: string | null;
    productName: string;
    groupName: string;
    baseUnit: string;
    totalBaseMilli: number;
    stockOnHandMilli: number;
    shortageMilli: number;
    unitTotals: Map<string, number>;
    orders: AggOrder[];
  };

  const byProd = new Map<number, AggProd>();
  const matchedOrderIds = new Set<number>();
  let totalDisplayQtyMilli = 0;

  for (const l of lines) {
    const pid = Number(l.product_id);
    const factor = Number(l.factor_milli) || 1000;
    const baseQty = Number(l.qty_milli ?? 0);
    const shownQty = Math.round((baseQty * 1000) / factor);
    totalDisplayQtyMilli += shownQty;
    matchedOrderIds.add(Number(l.order_id));

    let cur = byProd.get(pid);
    if (!cur) {
      cur = {
        productId: pid,
        sku: l.sku ?? null,
        productName: String(l.product_name),
        groupName: String(l.group_name ?? "Khác"),
        baseUnit: String(l.base_unit ?? l.unit),
        totalBaseMilli: 0,
        stockOnHandMilli: stockMap.get(pid) ?? 0,
        shortageMilli: 0,
        unitTotals: new Map(),
        orders: [],
      };
      byProd.set(pid, cur);
    }
    cur.totalBaseMilli += baseQty;
    cur.unitTotals.set(String(l.unit), (cur.unitTotals.get(String(l.unit)) ?? 0) + shownQty);
    const rawAddr = pii ? (l.branch_address || l.ship_address || null) : null;
    cur.orders.push({
      orderId: Number(l.order_id),
      orderCode: String(l.order_code),
      customerName: String(l.customer_name),
      area: extractArea(l.customer_area, l.zone_name, rawAddr),
      deliveryDate: l.delivery_date || l.slot_date || null,
      deliveryWindow: l.delivery_window || l.slot_label || null,
      qtyMilli: shownQty,
      baseQtyMilli: baseQty,
      unit: String(l.unit),
      note: l.note ?? null,
    });
  }

  const items = [...byProd.values()]
    .map((p) => {
      const shortageMilli = Math.max(0, p.totalBaseMilli - p.stockOnHandMilli);
      return {
        productId: p.productId,
        sku: p.sku,
        productName: p.productName,
        groupName: p.groupName,
        baseUnit: p.baseUnit,
        totalBaseMilli: p.totalBaseMilli,
        stockOnHandMilli: p.stockOnHandMilli,
        shortageMilli,
        unitSummary: [...p.unitTotals.entries()].map(([unit, qtyMilli]) => ({ unit, qtyMilli })),
        orders: p.orders,
      };
    })
    .sort((a, b) => {
      if ((b.shortageMilli > 0 ? 1 : 0) !== (a.shortageMilli > 0 ? 1 : 0)) return b.shortageMilli - a.shortageMilli;
      const g = a.groupName.localeCompare(b.groupName, "vi");
      return g !== 0 ? g : a.productName.localeCompare(b.productName, "vi");
    });

  return c.json({
    orderCount: matchedOrderIds.size,
    productCount: items.length,
    totalQtyMilli: totalDisplayQtyMilli,
    shortageCount: items.filter((i) => i.shortageMilli > 0).length,
    items,
  });
});

// ====================================================================== Chuyển bước nhanh (1 bấm / hàng loạt)

const advanceSchema = z.object({
  orderIds: z.array(z.number().int().positive()).min(1).max(50),
  action: z.enum(["confirm", "ready_to_ship", "deliver"]),
});

async function markB2bReadyToShip(c: Ctx, o: any): Promise<string> {
  const db = c.env.DB;
  const user = c.get("user");
  await fillShortagesFromStock(db, { orderId: o.id, actorUserId: user.id });
  await assertNotAwaitingStock(db, o.id);
  const open = await db
    .prepare(`SELECT id, code, status FROM deliveries WHERE order_id = ? AND status IN ('picking','ready','shipping') ORDER BY id DESC LIMIT 1`)
    .bind(o.id)
    .first<{ id: number; code: string; status: string }>();
  if (open?.status === "shipping") return "shipping";

  if (!open) {
    if (o.status !== "confirmed") throw conflict("invalid_status", "Đơn chưa ở trạng thái Đã xác nhận");
    const code = await nextCode(db, "GH");
    const lines = (await db.prepare(`SELECT id FROM order_lines WHERE order_id = ? ORDER BY id`).bind(o.id).all<{ id: number }>()).results;
    await db.batch([
      assertStmt(db, "wq.b2b_ship", `SELECT status = 'confirmed' FROM orders WHERE id = ?`, [o.id]),
      db.prepare(`INSERT INTO deliveries(code, order_id, address_id, status, picked_by) VALUES (?,?,?,'shipping',?)`).bind(code, o.id, o.address_id, user.id),
      ...lines.map((l) =>
        db.prepare(`INSERT INTO delivery_lines(delivery_id, order_line_id, picked_milli) VALUES ((SELECT id FROM deliveries WHERE code = ?), ?, (SELECT qty_milli FROM order_lines WHERE id = ?))`).bind(code, l.id, l.id),
      ),
      db.prepare(`UPDATE orders SET status = 'shipping' WHERE id = ? AND status = 'confirmed'`).bind(o.id),
      auditStmt(c, { action: "delivery.ship", entity: "delivery", entityId: code, after: { orderId: o.id, quickReady: true } }),
    ]);
    return "shipping";
  }

  await db.batch([
    assertStmt(db, "wq.b2b_ship_open", `SELECT status IN ('picking','ready') FROM deliveries WHERE id = ?`, [open.id]),
    db.prepare(`UPDATE delivery_lines SET picked_milli = (SELECT qty_milli FROM order_lines WHERE id = delivery_lines.order_line_id) WHERE delivery_id = ?`).bind(open.id),
    db.prepare(`UPDATE deliveries SET status = 'shipping' WHERE id = ? AND status IN ('picking','ready')`).bind(open.id),
    db.prepare(`UPDATE orders SET status = 'shipping' WHERE id = ? AND status IN ('confirmed','preparing')`).bind(o.id),
    auditStmt(c, { action: "delivery.ship", entity: "delivery", entityId: open.code, after: { orderId: o.id, quickReady: true } }),
  ]);
  return "shipping";
}

orderWorkQueueRoutes.post(
  "/orders/work-queue/advance",
  requireAnyPerm("orders.edit", "b2b.write", "b2b.deliver", "orders.online.manage"),
  async (c) => {
    const body = advanceSchema.parse(await c.req.json());
    const db = c.env.DB;
    const role = c.get("user").role;
    const ids = [...new Set(body.orderIds)];
    const orders = (
      await db.prepare(`SELECT * FROM orders WHERE id ${IN_J}`).bind(jarr(ids)).all<any>()
    ).results;
    const byId = new Map(orders.map((o) => [Number(o.id), o]));

    const updated: { orderId: number; code: string; status: string }[] = [];
    const failed: { orderId: number; code: string; message: string }[] = [];

    for (const oid of ids) {
      const o = byId.get(oid);
      if (!o) { failed.push({ orderId: oid, code: `#${oid}`, message: "Không tìm thấy đơn hàng" }); continue; }
      const isOnline = o.channel === "online" || o.channel === "fresco" || o.channel === "social";
      const isB2b = o.channel === "b2b";
      try {
        if (body.action === "confirm") {
          if (o.status !== "new") throw conflict("invalid_status", "Đơn không ở trạng thái Chờ xác nhận");
          if (isOnline) {
            if (!can(role, "orders.online.manage")) throw new AppError(403, "forbidden", "Thiếu quyền xử lý đơn online");
            await confirmOrder(c, oid);
          } else if (isB2b) {
            if (!can(role, "b2b.write")) throw new AppError(403, "forbidden", "Thiếu quyền xác nhận đơn sỉ");
            await confirmOrderFlow(c, oid);
          } else {
            if (!can(role, "orders.edit")) throw new AppError(403, "forbidden", "Thiếu quyền cập nhật đơn");
            await db.batch([
              db.prepare(`UPDATE orders SET status = 'confirmed' WHERE id = ? AND status = 'new'`).bind(oid),
              auditStmt(c, { action: "order.confirm", entity: "order", entityId: o.code, after: { status: "confirmed" } }),
            ]);
          }
          updated.push({ orderId: oid, code: o.code, status: "confirmed" });
        } else if (body.action === "ready_to_ship") {
          if (!["confirmed", "preparing"].includes(o.status)) throw conflict("invalid_status", "Đơn không ở bước Chuẩn bị hàng");
          if (isOnline) {
            if (!can(role, "orders.online.manage")) throw new AppError(403, "forbidden", "Thiếu quyền xử lý đơn online");
            if (o.status === "confirmed") await prepareOrder(c, oid);
            await shipOrder(c, oid, {});
          } else if (isB2b) {
            if (!can(role, "b2b.deliver")) throw new AppError(403, "forbidden", "Thiếu quyền soạn & giao đơn sỉ");
            await markB2bReadyToShip(c, o);
          } else {
            if (!can(role, "orders.edit")) throw new AppError(403, "forbidden", "Thiếu quyền cập nhật đơn");
            await db.batch([
              db.prepare(`UPDATE orders SET status = 'shipping' WHERE id = ? AND status IN ('confirmed','preparing')`).bind(oid),
              auditStmt(c, { action: "order.ship", entity: "order", entityId: o.code, after: { status: "shipping" } }),
            ]);
          }
          updated.push({ orderId: oid, code: o.code, status: "shipping" });
        } else {
          // deliver
          if (o.status !== "shipping") throw conflict("invalid_status", "Đơn chưa ở trạng thái Đang giao hàng");
          if (isOnline) {
            if (!can(role, "orders.online.manage")) throw new AppError(403, "forbidden", "Thiếu quyền xử lý đơn online");
            await deliverOrder(c, oid);
            updated.push({ orderId: oid, code: o.code, status: "completed" });
          } else if (isB2b) {
            throw new AppError(422, "b2b_confirm_required", "Đơn sỉ cần mở phiếu giao để xác nhận người nhận & lập hoá đơn");
          } else {
            if (!can(role, "orders.edit")) throw new AppError(403, "forbidden", "Thiếu quyền cập nhật đơn");
            await db.batch([
              db.prepare(`UPDATE orders SET status = 'completed', completed_at = COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id = ? AND status = 'shipping'`).bind(oid),
              auditStmt(c, { action: "order.deliver", entity: "order", entityId: o.code, after: { status: "completed" } }),
            ]);
            updated.push({ orderId: oid, code: o.code, status: "completed" });
          }
        }
      } catch (e) {
        const msg = e instanceof AppError ? e.message : (e as Error)?.message ?? "Không thể chuyển trạng thái";
        failed.push({ orderId: oid, code: o.code, message: msg });
      }
    }

    return c.json({ updated, failed });
  },
);
