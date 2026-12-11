import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import type { AppBindings } from "../env";
import { z } from "zod";
import { can, requirePerm } from "../lib/rbac";
import type { Permission } from "../lib/rbac";
import { forbidden } from "../lib/errors";
import { bankByBin } from "../lib/vn-banks";
import { shopHeader } from "../services/pdf";

/**
 * Thông tin cửa hàng dùng để dựng mẫu tin nhắn gửi Zalo (đơn đặt NCC, xác nhận đơn sỉ, báo giá, nhắc công nợ).
 * Chỉ đọc. Hotline/địa chỉ cho mọi người có quyền xem mua hàng/đơn sỉ/công nợ/bán hàng (đầu phiếu in bán lẻ); thông tin chuyển khoản chỉ cho người xem công nợ hoặc đơn sỉ.
 */
export const shopInfoRoutes = new Hono<AppBindings>();

/** requirePerm là AND; ở đây cần "một trong các quyền": thử lần lượt từng requirePerm, không quyền nào qua thì 403. */
export const requireAnyPerm = (...perms: Permission[]): MiddlewareHandler<AppBindings> => async (c, next) => {
  for (const p of perms) {
    let ok = false;
    try { await requirePerm(p)(c, async () => { ok = true; }); } catch { /* thử quyền kế */ }
    if (ok) return next();
  }
  throw forbidden();
};

shopInfoRoutes.get("/shop-info", requireAnyPerm("purchasing.view", "b2b.view", "debt.view", "pos.sell", "orders.view"), async (c) => {
  z.object({}).passthrough().parse(c.req.query()); // không nhận tham số nào
  const role = c.get("user")?.role;
  const { results } = await c.env.DB.prepare(`SELECT key, value FROM settings WHERE key IN ('shop.hotline','payment.bank_bin','payment.bank_account','payment.bank_account_name')`).all<{ key: string; value: string }>();
  const m = new Map(results.map((r) => [r.key, (r.value ?? "").trim()]));
  const head = await shopHeader(c.env);
  const showBank = !!role && (can(role, "debt.view") || can(role, "b2b.view"));
  const account = m.get("payment.bank_account") ?? "";
  return c.json({
    name: head.name,
    address: head.address || null,
    hotline: m.get("shop.hotline") || null,
    bank: showBank && account ? { bankName: bankByBin(m.get("payment.bank_bin"))?.shortName ?? null, account, accountName: m.get("payment.bank_account_name") || null } : null,
  });
});
