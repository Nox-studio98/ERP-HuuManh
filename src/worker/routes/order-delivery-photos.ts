// Ảnh giao hàng đính kèm cho đơn bán (lưu R2 bucket FILES, trả luồng riêng tư yêu cầu đăng nhập `orders.view`).
import { Hono } from "hono";
import type { AppBindings, Role } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { conflict, forbidden, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { uploadImage } from "../services/online-media";

export const MAX_DELIVERY_PHOTOS = 6;

export const orderDeliveryPhotoRoutes = new Hono<AppBindings>();

export type OrderDeliveryPhotoItem = {
  id: number;
  orderId: number;
  url: string;
  contentType: string;
  size: number;
  caption: string | null;
  createdBy: number | null;
  createdByName: string | null;
  createdAt: string;
};

/** Vai trò được phép chụp / tải lên ảnh giao hàng (chủ, quản lý, thu ngân, thủ kho giao hàng, NV online). */
export const canUploadDeliveryPhoto = (role: Role) =>
  can(role, "pos.sell") || can(role, "orders.edit") || can(role, "b2b.deliver") || can(role, "orders.online.manage");

const toIsoUtc = (s: string) => (s && !s.includes("T") ? s.replace(" ", "T") + "Z" : s);

export async function listOrderDeliveryPhotos(db: D1Database, orderId: number): Promise<OrderDeliveryPhotoItem[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.order_id AS orderId, p.content_type AS contentType, p.size, p.caption,
              p.created_by AS createdBy, u.full_name AS createdByName, p.created_at AS createdAt
         FROM order_delivery_photos p
         LEFT JOIN users u ON u.id = p.created_by
        WHERE p.order_id = ?
        ORDER BY p.id ASC`,
    )
    .bind(orderId)
    .all<any>();
  return results.map((r) => ({
    id: r.id,
    orderId: r.orderId,
    url: `/api/v1/orders/${orderId}/delivery-photos/${r.id}`,
    contentType: r.contentType,
    size: r.size,
    caption: r.caption ?? null,
    createdBy: r.createdBy ?? null,
    createdByName: r.createdByName ?? null,
    createdAt: toIsoUtc(String(r.createdAt ?? "")),
  }));
}

async function loadOrder(db: D1Database, orderId: number) {
  if (!Number.isInteger(orderId) || orderId <= 0) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  const o = await db.prepare(`SELECT id, code, kind, status FROM orders WHERE id = ?`).bind(orderId).first<{ id: number; code: string; kind: string; status: string }>();
  if (!o) throw notFound("order_not_found", "Không tìm thấy đơn hàng");
  return o;
}

orderDeliveryPhotoRoutes.get("/orders/:id/delivery-photos", requirePerm("orders.view"), async (c) => {
  const order = await loadOrder(c.env.DB, Number(c.req.param("id")));
  const items = await listOrderDeliveryPhotos(c.env.DB, order.id);
  return c.json({ items, max: MAX_DELIVERY_PHOTOS });
});

orderDeliveryPhotoRoutes.post("/orders/:id/delivery-photos", requirePerm("orders.view"), async (c) => {
  const user = c.get("user");
  if (!canUploadDeliveryPhoto(user.role)) throw forbidden("forbidden", "Bạn không có quyền tải ảnh giao hàng");
  const db = c.env.DB;
  const order = await loadOrder(db, Number(c.req.param("id")));
  if (order.kind !== "sale") throw conflict("not_sale_order", "Chỉ đính kèm ảnh giao hàng cho đơn bán");
  if (order.status === "cancelled") throw conflict("order_cancelled", "Đơn đã huỷ, không thêm ảnh giao hàng được");

  const cnt = await db.prepare(`SELECT COUNT(*) AS n FROM order_delivery_photos WHERE order_id = ?`).bind(order.id).first<{ n: number }>();
  if ((cnt?.n ?? 0) >= MAX_DELIVERY_PHOTOS) {
    throw conflict("too_many_photos", `Tối đa ${MAX_DELIVERY_PHOTOS} ảnh giao hàng cho mỗi đơn`);
  }

  const rawCaption = (c.req.query("caption") ?? "").trim();
  const caption = rawCaption ? rawCaption.slice(0, 200) : null;
  const up = await uploadImage(c, `order-delivery/${order.id}`);

  const nowIso = new Date().toISOString();
  try {
    await db.batch([
      db
        .prepare(`INSERT INTO order_delivery_photos(order_id, r2_key, content_type, size, caption, created_by, created_at) VALUES (?,?,?,?,?,?,?)`)
        .bind(order.id, up.key, up.type, up.size, caption, user.id, nowIso),
      auditStmt(c, {
        action: "order.delivery_photo_add",
        entity: "order",
        entityId: order.id,
        after: { key: up.key, size: up.size, ...(caption ? { caption } : {}) },
      }),
    ]);
  } catch (err) {
    await c.env.FILES.delete(up.key).catch(() => {});
    throw err;
  }

  const items = await listOrderDeliveryPhotos(db, order.id);
  const photo = items[items.length - 1] ?? null;
  return c.json({ photo, items, max: MAX_DELIVERY_PHOTOS }, 201);
});

orderDeliveryPhotoRoutes.get("/orders/:id/delivery-photos/:photoId", requirePerm("orders.view"), async (c) => {
  const orderId = Number(c.req.param("id"));
  const photoId = Number(c.req.param("photoId"));
  const row = await c.env.DB
    .prepare(`SELECT id, r2_key, content_type FROM order_delivery_photos WHERE id = ? AND order_id = ?`)
    .bind(photoId, orderId)
    .first<{ id: number; r2_key: string; content_type: string }>();
  if (!row) throw notFound("photo_not_found", "Không tìm thấy ảnh giao hàng");
  const obj = await c.env.FILES.get(row.r2_key);
  if (!obj) throw notFound("photo_not_found", "Không tìm thấy ảnh giao hàng");
  return new Response(obj.body, {
    headers: {
      "content-type": row.content_type,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
});

orderDeliveryPhotoRoutes.delete("/orders/:id/delivery-photos/:photoId", requirePerm("orders.view"), async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const order = await loadOrder(db, Number(c.req.param("id")));
  if (order.status === "cancelled") throw conflict("order_cancelled", "Đơn đã huỷ, không xoá ảnh giao hàng được");

  const photoId = Number(c.req.param("photoId"));
  const row = await db
    .prepare(`SELECT id, r2_key, size, created_by FROM order_delivery_photos WHERE id = ? AND order_id = ?`)
    .bind(photoId, order.id)
    .first<{ id: number; r2_key: string; size: number; created_by: number | null }>();
  if (!row) throw notFound("photo_not_found", "Không tìm thấy ảnh giao hàng");

  const canDel = can(user.role, "orders.edit") || (canUploadDeliveryPhoto(user.role) && row.created_by === user.id);
  if (!canDel) throw forbidden("forbidden", "Chỉ quản lý, chủ cửa hàng hoặc người tải lên mới xoá được ảnh này");

  await db.batch([
    db.prepare(`DELETE FROM order_delivery_photos WHERE id = ? AND order_id = ?`).bind(row.id, order.id),
    auditStmt(c, {
      action: "order.delivery_photo_delete",
      entity: "order",
      entityId: order.id,
      before: { id: row.id, key: row.r2_key, size: row.size },
    }),
  ]);
  await c.env.FILES.delete(row.r2_key).catch(() => {});
  const items = await listOrderDeliveryPhotos(db, order.id);
  return c.json({ ok: true, items, max: MAX_DELIVERY_PHOTOS });
});
