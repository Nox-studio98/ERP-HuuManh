import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { requireAnyPerm } from "./shop-info";
import { LOGO_KEY, LOGO_MAX_BYTES, printProfile, sniffImage } from "../services/print-profile";

/**
 * Mẫu in (11/12/2026): thông tin đầu/chân phiếu + logo cửa hàng.
 * Đọc: mọi vai trò có in chứng từ (bán hàng, hoá đơn, đơn sỉ, công nợ, nhập hàng, thu chi, nhân viên xem phiếu lương).
 * Ghi logo: chỉ chủ (settings.manage). Các tham số khác sửa ở Cài đặt → In ấn (PUT /settings).
 */
export const printRoutes = new Hono<AppBindings>();

const canPrint = requireAnyPerm("pos.sell", "orders.view", "b2b.view", "debt.view", "purchasing.view", "finance.view", "inventory.view", "hr.self", "settings.view");

printRoutes.get("/print/profile", canPrint, async (c) => {
  z.object({}).passthrough().parse(c.req.query());
  return c.json(await printProfile(c.env));
});

printRoutes.get("/print/logo", canPrint, async (c) => {
  z.object({ v: z.string().max(40).optional() }).parse(c.req.query());
  const o = await c.env.FILES.get(LOGO_KEY);
  if (!o) throw new AppError(404, "logo_not_found", "Chưa tải logo");
  const bytes = new Uint8Array(await o.arrayBuffer());
  const type = sniffImage(bytes);
  return new Response(bytes, { headers: { "content-type": type === "jpg" ? "image/jpeg" : "image/png", "cache-control": "private, max-age=300" } });
});

printRoutes.put("/print/logo", requirePerm("settings.manage"), async (c) => {
  const len = Number(c.req.header("content-length") ?? 0);
  if (len > LOGO_MAX_BYTES + 16 * 1024) throw new AppError(422, "file_too_large", "Logo tối đa 300KB");
  let form: Record<string, string | File | (string | File)[]>;
  try { form = await c.req.parseBody(); } catch { throw new AppError(400, "invalid_form", "Hãy gửi file dạng multipart/form-data (trường \"file\")"); }
  const file = form.file;
  if (!file || typeof file === "string" || Array.isArray(file)) throw new AppError(422, "file_required", "Chưa chọn ảnh logo");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > LOGO_MAX_BYTES) throw new AppError(422, "file_too_large", "Logo tối đa 300KB");
  const type = sniffImage(bytes);
  if (!type) throw new AppError(422, "invalid_image", "Logo phải là ảnh PNG hoặc JPG");
  await c.env.FILES.put(LOGO_KEY, bytes, { httpMetadata: { contentType: type === "jpg" ? "image/jpeg" : "image/png" } });
  await auditStmt(c, { action: "print.logo_upload", entity: "settings", entityId: LOGO_KEY, after: { bytes: bytes.length, type } }).run();
  return c.json(await printProfile(c.env));
});

printRoutes.delete("/print/logo", requirePerm("settings.manage"), async (c) => {
  await c.env.FILES.delete(LOGO_KEY);
  await auditStmt(c, { action: "print.logo_delete", entity: "settings", entityId: LOGO_KEY }).run();
  return c.json(await printProfile(c.env));
});
