import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { AppError, badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { guarded, parseBody } from "../services/http";
import { normalizeVi } from "../services/online-orders";
import { resolvePrice } from "../services/pricing";
import { imageUrl, uniqueSlug, uploadImage } from "../services/online-media";
import { DEF_BY_KEY, validateSetting } from "../services/settings-registry";

export const cmsRoutes = new Hono<AppBindings>();
type Ctx = Context<AppBindings>;
const id = (c: Ctx, name = "id") => Number(c.req.param(name));
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/, "Thời điểm phải dạng ISO");

// ====================================================================== sản phẩm hiển thị online (M8-01, M8-10)

const imagesOf = (p: any): string[] => {
  try { return p.images_json ? (JSON.parse(p.images_json) as string[]) : []; } catch { return []; }
};

async function productOnline(c: Ctx, pid: number) {
  const db = c.env.DB;
  const p = await db.prepare(`SELECT id, name, active, slug, description, images_json, published_online, featured, allow_preorder, online_sort, online_step_milli FROM products WHERE id=?`).bind(pid).first<any>();
  if (!p) throw notFound("product_not_found", "Không tìm thấy sản phẩm");
  const hasPrice = await resolvePrice(db, pid, { channel: "online" }).then(() => true, () => false);
  return {
    id: p.id,
    name: p.name,
    active: !!p.active,
    slug: p.slug,
    description: p.description,
    publishedOnline: !!p.published_online,
    featured: !!p.featured,
    allowPreorder: !!p.allow_preorder,
    onlineSort: p.online_sort,
    onlineStepMilli: p.online_step_milli,
    hasOnlinePrice: hasPrice,
    images: imagesOf(p).map((key) => ({ key, url: imageUrl(key) })),
  };
}

cmsRoutes.get("/products/:id/online", requirePerm("products.write"), async (c) => c.json(await productOnline(c, id(c))));

const onlineBody = z.object({
  slug: z.string().trim().max(100).nullish(),
  description: z.string().max(20000).nullish(),
  publishedOnline: z.boolean().optional(),
  featured: z.boolean().optional(),
  allowPreorder: z.boolean().optional(),
  onlineSort: z.number().int().min(-100000).max(100000).optional(),
  onlineStepMilli: z.number().int().min(1).max(1_000_000).nullish(),
});

cmsRoutes.put("/products/:id/online", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const b = await parseBody(c, onlineBody);
  const db = c.env.DB;
  const p = await db.prepare(`SELECT * FROM products WHERE id=?`).bind(pid).first<any>();
  if (!p) throw notFound("product_not_found", "Không tìm thấy sản phẩm");
  let slug: string | null = p.slug;
  const wanted = b.slug === undefined ? p.slug : b.slug?.trim() || null;
  if (wanted) {
    if (!SLUG.test(wanted)) throw new AppError(422, "validation_error", "slug chỉ gồm chữ thường, số và dấu gạch ngang");
    if (await db.prepare(`SELECT 1 AS x FROM products WHERE slug=? AND id<>?`).bind(wanted, pid).first()) throw conflict("duplicate_slug", "Slug đã được dùng");
    slug = wanted;
  } else {
    // slug trống → tự sinh từ tên (bỏ dấu, kebab, thêm -2, -3 nếu trùng)
    slug = await uniqueSlug(p.name, async (s) => !!(await db.prepare(`SELECT 1 AS x FROM products WHERE slug=? AND id<>?`).bind(s, pid).first()), normalizeVi);
  }
  await guarded(() =>
    db.batch([
      db
        .prepare(
          `UPDATE products SET slug=?, description=?, published_online=?, featured=?, allow_preorder=?, online_sort=?, online_step_milli=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`,
        )
        .bind(
          slug,
          b.description === undefined ? p.description : b.description,
          b.publishedOnline === undefined ? p.published_online : b.publishedOnline ? 1 : 0,
          b.featured === undefined ? p.featured : b.featured ? 1 : 0,
          b.allowPreorder === undefined ? p.allow_preorder : b.allowPreorder ? 1 : 0,
          b.onlineSort ?? p.online_sort,
          b.onlineStepMilli === undefined ? p.online_step_milli : b.onlineStepMilli,
          pid,
        ),
      auditStmt(c, { action: "product.online_update", entity: "product", entityId: pid, before: { slug: p.slug, published: p.published_online }, after: { slug, ...b, description: undefined } }),
    ]),
  );
  return c.json(await productOnline(c, pid));
});

cmsRoutes.post("/products/:id/images", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const db = c.env.DB;
  const p = await db.prepare(`SELECT id, images_json FROM products WHERE id=?`).bind(pid).first<any>();
  if (!p) throw notFound("product_not_found", "Không tìm thấy sản phẩm");
  if (imagesOf(p).length >= 10) throw conflict("too_many_images", "Tối đa 10 ảnh cho mỗi sản phẩm");
  const up = await uploadImage(c, `products/${pid}`);
  // đọc lại ngay trước khi ghi để giảm xung đột khi hai người cùng tải ảnh
  const cur = imagesOf(await db.prepare(`SELECT images_json FROM products WHERE id=?`).bind(pid).first<any>());
  await db.batch([
    db.prepare(`UPDATE products SET images_json=? WHERE id=?`).bind(JSON.stringify([...cur, up.key]), pid),
    auditStmt(c, { action: "product.image_add", entity: "product", entityId: pid, after: { key: up.key, size: up.size } }),
  ]);
  return c.json(await productOnline(c, pid), 201);
});

cmsRoutes.put("/products/:id/images/order", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const b = await parseBody(c, z.object({ order: z.array(z.number().int().min(0)).max(10) }));
  const p = await c.env.DB.prepare(`SELECT id, images_json FROM products WHERE id=?`).bind(pid).first<any>();
  if (!p) throw notFound("product_not_found", "Không tìm thấy sản phẩm");
  const cur = imagesOf(p);
  const sorted = [...b.order].sort((x, y) => x - y);
  if (b.order.length !== cur.length || sorted.some((v, i) => v !== i)) throw new AppError(422, "validation_error", "order phải là hoán vị của các chỉ số ảnh hiện có");
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE products SET images_json=? WHERE id=?`).bind(JSON.stringify(b.order.map((i) => cur[i])), pid),
    auditStmt(c, { action: "product.image_reorder", entity: "product", entityId: pid, after: { order: b.order } }),
  ]);
  return c.json(await productOnline(c, pid));
});

cmsRoutes.delete("/products/:id/images/:idx", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const idx = id(c, "idx");
  const p = await c.env.DB.prepare(`SELECT id, images_json FROM products WHERE id=?`).bind(pid).first<any>();
  if (!p) throw notFound("product_not_found", "Không tìm thấy sản phẩm");
  const cur = imagesOf(p);
  if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) throw notFound("image_not_found", "Không tìm thấy ảnh");
  const [gone] = cur.splice(idx, 1);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE products SET images_json=? WHERE id=?`).bind(JSON.stringify(cur), pid),
    auditStmt(c, { action: "product.image_delete", entity: "product", entityId: pid, before: { key: gone } }),
  ]);
  if (gone.startsWith(`products/${pid}/`)) await c.env.FILES.delete(gone).catch(() => undefined);
  return c.json(await productOnline(c, pid));
});

// ====================================================================== CMS: ảnh, banner, bài viết (M8-10)

cmsRoutes.post("/cms/images", requirePerm("products.write"), async (c) => {
  const up = await uploadImage(c, "cms");
  await auditStmt(c, { action: "cms.image_upload", entity: "cms_image", entityId: up.key, after: { size: up.size } }).run();
  return c.json({ key: up.key, url: imageUrl(up.key) }, 201);
});

const cmsKey = z.string().regex(/^cms\/[0-9a-f-]{36}\.(jpg|png|webp)$/, "imageKey phải là khoá ảnh trong cms/ do /cms/images trả về");
/** Chỉ đường dẫn nội bộ: bắt đầu "/", không "//", không "\", không ký tự điều khiển (chống open redirect). */
const linkUrl = z
  .string()
  .max(300)
  .refine((u) => u.startsWith("/") && !u.startsWith("//") && !u.includes("\\") && !/[\u0000-\u001f\u007f]/.test(u), "link_url chỉ nhận đường dẫn nội bộ bắt đầu bằng /");

const bannerBody = z.object({
  title: z.string().trim().min(1).max(200),
  imageKey: cmsKey,
  linkUrl: linkUrl.nullish(),
  sort: z.number().int().min(-100000).max(100000).default(0),
  startsAt: ISO.nullish(),
  endsAt: ISO.nullish(),
  active: z.boolean().default(true),
});
const bannerView = (b: any) => ({ id: b.id, title: b.title, imageKey: b.image_key, imageUrl: imageUrl(b.image_key), linkUrl: b.link_url, sort: b.sort, startsAt: b.starts_at, endsAt: b.ends_at, active: !!b.active });

cmsRoutes.get("/cms/banners", requirePerm("products.write"), async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM cms_banners ORDER BY sort, id`).all<any>();
  return c.json({ items: results.map(bannerView) });
});
cmsRoutes.post("/cms/banners", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, bannerBody);
  const r = await c.env.DB.prepare(`INSERT INTO cms_banners(title, image_key, link_url, sort, starts_at, ends_at, active) VALUES (?,?,?,?,?,?,?) RETURNING *`)
    .bind(b.title, b.imageKey, b.linkUrl ?? null, b.sort, b.startsAt ?? null, b.endsAt ?? null, b.active ? 1 : 0).first<any>();
  await auditStmt(c, { action: "cms.banner_create", entity: "cms_banner", entityId: r.id, after: b }).run();
  return c.json(bannerView(r), 201);
});
cmsRoutes.put("/cms/banners/:id", requirePerm("products.write"), async (c) => {
  const bid = id(c);
  const b = await parseBody(c, bannerBody);
  const before = await c.env.DB.prepare(`SELECT * FROM cms_banners WHERE id=?`).bind(bid).first<any>();
  if (!before) throw notFound("banner_not_found", "Không tìm thấy banner");
  const r = await c.env.DB.prepare(`UPDATE cms_banners SET title=?, image_key=?, link_url=?, sort=?, starts_at=?, ends_at=?, active=? WHERE id=? RETURNING *`)
    .bind(b.title, b.imageKey, b.linkUrl ?? null, b.sort, b.startsAt ?? null, b.endsAt ?? null, b.active ? 1 : 0, bid).first<any>();
  await auditStmt(c, { action: "cms.banner_update", entity: "cms_banner", entityId: bid, before: bannerView(before), after: b }).run();
  if (before.image_key !== b.imageKey) await c.env.FILES.delete(before.image_key).catch(() => undefined);
  return c.json(bannerView(r));
});
cmsRoutes.delete("/cms/banners/:id", requirePerm("products.write"), async (c) => {
  const bid = id(c);
  const before = await c.env.DB.prepare(`SELECT * FROM cms_banners WHERE id=?`).bind(bid).first<any>();
  if (!before) throw notFound("banner_not_found", "Không tìm thấy banner");
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM cms_banners WHERE id=?`).bind(bid),
    auditStmt(c, { action: "cms.banner_delete", entity: "cms_banner", entityId: bid, before: bannerView(before) }),
  ]);
  if (before.image_key.startsWith("cms/")) await c.env.FILES.delete(before.image_key).catch(() => undefined);
  return c.json({ ok: true });
});

const postBody = z.object({
  slug: z.string().trim().max(120).nullish(),
  title: z.string().trim().min(1).max(200),
  excerpt: z.string().trim().max(500).nullish(),
  bodyMd: z.string().min(1).max(100_000),
  coverKey: cmsKey.nullish(),
  status: z.enum(["draft", "published"]).default("draft"),
});
const postView = (p: any, full = true) => ({
  id: p.id, slug: p.slug, title: p.title, excerpt: p.excerpt, coverKey: p.cover_key, coverUrl: imageUrl(p.cover_key), status: p.status,
  publishedAt: p.published_at, updatedAt: p.updated_at, ...(full ? { bodyMd: p.body_md } : {}),
});

async function postSlug(db: D1Database, wanted: string | null | undefined, title: string, selfId: number | null) {
  const exists = async (s: string) => !!(await db.prepare(`SELECT 1 AS x FROM cms_posts WHERE slug=? AND id<>?`).bind(s, selfId ?? 0).first());
  if (wanted) {
    if (!SLUG.test(wanted)) throw new AppError(422, "validation_error", "slug chỉ gồm chữ thường, số và dấu gạch ngang");
    if (await exists(wanted)) throw conflict("duplicate_slug", "Slug đã được dùng");
    return wanted;
  }
  return uniqueSlug(title, exists, normalizeVi);
}

cmsRoutes.get("/cms/posts", requirePerm("products.write"), async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM cms_posts ORDER BY id DESC LIMIT 200`).all<any>();
  return c.json({ items: results.map((p) => postView(p, false)) });
});
cmsRoutes.get("/cms/posts/:id", requirePerm("products.write"), async (c) => {
  const p = await c.env.DB.prepare(`SELECT * FROM cms_posts WHERE id=?`).bind(id(c)).first<any>();
  if (!p) throw notFound("post_not_found", "Không tìm thấy bài viết");
  return c.json(postView(p));
});
cmsRoutes.post("/cms/posts", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, postBody);
  const db = c.env.DB;
  const slug = await postSlug(db, b.slug?.trim() || null, b.title, null);
  const now = new Date().toISOString();
  const r = await guarded(() =>
    db.prepare(`INSERT INTO cms_posts(slug, title, excerpt, body_md, cover_key, status, published_at, created_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING *`)
      .bind(slug, b.title, b.excerpt ?? null, b.bodyMd, b.coverKey ?? null, b.status, b.status === "published" ? now : null, c.get("user").id, now).first<any>(),
  );
  await auditStmt(c, { action: "cms.post_create", entity: "cms_post", entityId: r.id, after: { slug, status: b.status } }).run();
  return c.json(postView(r), 201);
});
cmsRoutes.put("/cms/posts/:id", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const b = await parseBody(c, postBody);
  const db = c.env.DB;
  const before = await db.prepare(`SELECT * FROM cms_posts WHERE id=?`).bind(pid).first<any>();
  if (!before) throw notFound("post_not_found", "Không tìm thấy bài viết");
  const slug = b.slug?.trim() ? await postSlug(db, b.slug.trim(), b.title, pid) : before.slug;
  const now = new Date().toISOString();
  const publishedAt = b.status === "published" ? before.published_at ?? now : before.published_at;
  const r = await guarded(() =>
    db.prepare(`UPDATE cms_posts SET slug=?, title=?, excerpt=?, body_md=?, cover_key=?, status=?, published_at=?, updated_at=? WHERE id=? RETURNING *`)
      .bind(slug, b.title, b.excerpt ?? null, b.bodyMd, b.coverKey ?? null, b.status, publishedAt, now, pid).first<any>(),
  );
  await auditStmt(c, { action: "cms.post_update", entity: "cms_post", entityId: pid, before: { slug: before.slug, status: before.status }, after: { slug, status: b.status } }).run();
  if (before.cover_key && before.cover_key !== (b.coverKey ?? null)) await c.env.FILES.delete(before.cover_key).catch(() => undefined);
  return c.json(postView(r));
});
cmsRoutes.delete("/cms/posts/:id", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const before = await c.env.DB.prepare(`SELECT * FROM cms_posts WHERE id=?`).bind(pid).first<any>();
  if (!before) throw notFound("post_not_found", "Không tìm thấy bài viết");
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM cms_posts WHERE id=?`).bind(pid),
    auditStmt(c, { action: "cms.post_delete", entity: "cms_post", entityId: pid, before: { slug: before.slug, title: before.title } }),
  ]);
  if (before.cover_key?.startsWith("cms/")) await c.env.FILES.delete(before.cover_key).catch(() => undefined);
  return c.json({ ok: true });
});

// ====================================================================== Thông tin cửa hàng (hiện ở đầu/chân trang website)

const SITE_KEYS = {
  name: "shop.name", hotline: "shop.hotline", tagline: "shop.tagline", zalo: "shop.zalo", email: "shop.email", address: "shop.address", hours: "shop.hours",
  legalName: "shop.legal_name", taxCode: "shop.tax_code", legalLine: "shop.legal_line", facebookUrl: "shop.facebook_url", zaloOaUrl: "shop.zalo_oa_url",
} as const;
type SiteField = keyof typeof SITE_KEYS;

async function siteInfo(db: D1Database) {
  const keys = Object.values(SITE_KEYS);
  const { results } = await db.prepare(`SELECT key, value FROM settings WHERE key IN (${keys.map(() => "?").join(",")})`).bind(...keys).all<{ key: string; value: string }>();
  const m = new Map(results.map((r) => [r.key, r.value ?? ""]));
  return Object.fromEntries((Object.keys(SITE_KEYS) as SiteField[]).map((f) => [f, m.get(SITE_KEYS[f]) ?? ""])) as Record<SiteField, string>;
}

/** A11-08: trường pháp lý (hiện ở chân trang theo quy định TMĐT) chỉ người có quyền như PUT /settings (settings.manage) mới đổi; products.write sửa phần còn lại. */
const LEGAL_FIELDS: SiteField[] = ["legalName", "taxCode", "legalLine"];

cmsRoutes.get("/cms/site", requirePerm("products.write"), async (c) => c.json({ ...(await siteInfo(c.env.DB)), canEditLegal: can(c.get("user").role, "settings.manage") }));

const siteBody = z.object(Object.fromEntries((Object.keys(SITE_KEYS) as SiteField[]).map((f) => [f, z.string().max(400).optional()]))).strict();

cmsRoutes.put("/cms/site", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, siteBody) as Partial<Record<SiteField, string>>;
  const db = c.env.DB;
  const before = await siteInfo(db);
  const next: Partial<Record<SiteField, string>> = {};
  const canLegal = can(c.get("user").role, "settings.manage");
  for (const f of Object.keys(b) as SiteField[]) {
    const def = DEF_BY_KEY.get(SITE_KEYS[f])!;
    const r = validateSetting(def, b[f]);
    if ("error" in r) throw badRequest("invalid_setting", `${def.label}: ${r.error}`);
    if (r.value !== before[f]) {
      if (LEGAL_FIELDS.includes(f) && !canLegal) throw forbidden("legal_fields_owner_only", "Chỉ chủ cửa hàng được đổi tên hộ kinh doanh, mã số thuế và dòng pháp lý");
      next[f] = r.value;
    }
  }
  const changed = Object.keys(next) as SiteField[];
  if (changed.length) {
    await guarded(() =>
      db.batch([
        ...changed.map((f) => db.prepare(`INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(SITE_KEYS[f], next[f]!)),
        auditStmt(c, { action: "cms.site_update", entity: "settings", before: Object.fromEntries(changed.map((f) => [SITE_KEYS[f], before[f]])), after: Object.fromEntries(changed.map((f) => [SITE_KEYS[f], next[f]])) }),
      ]),
    );
  }
  return c.json({ ...(await siteInfo(db)), canEditLegal: canLegal });
});

// ====================================================================== Trang tĩnh

/** Markdown của trang tĩnh: văn bản thuần + định dạng đơn giản, không HTML. */
const pageMd = z.string().max(20_000).refine((t) => !/<\/?[a-zA-Z!][^>]*>/.test(t), "Nội dung không được chứa mã HTML");
const pageBody = z.object({
  title: z.string().trim().min(1).max(150),
  slug: z.string().trim().max(100).nullish(),
  bodyMd: pageMd,
  status: z.enum(["draft", "published"]).default("draft"),
  inFooter: z.boolean().default(false),
  sort: z.number().int().min(-100000).max(100000).optional(),
});
const pageView = (p: any, full = true) => ({
  id: p.id, slug: p.slug, title: p.title, status: p.status, inFooter: !!p.in_footer, sort: p.sort, updatedAt: p.updated_at, updatedBy: p.updated_by_name ?? null,
  ...(full ? { bodyMd: p.body_md } : {}),
});
const PAGE_SELECT = `SELECT p.*, u.full_name AS updated_by_name FROM cms_pages p LEFT JOIN users u ON u.id = p.updated_by`;
const cleanSlug = (s: string) => normalizeVi(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

async function pageSlug(db: D1Database, wanted: string | null | undefined, title: string, selfId: number | null) {
  const exists = async (s: string) => !!(await db.prepare(`SELECT 1 AS x FROM cms_pages WHERE slug=? AND id<>?`).bind(s, selfId ?? 0).first());
  if (wanted?.trim()) {
    const slug = cleanSlug(wanted);
    if (!slug || !SLUG.test(slug)) throw new AppError(422, "validation_error", "Đường dẫn chỉ gồm chữ thường, số và dấu gạch ngang");
    if (await exists(slug)) throw conflict("duplicate_slug", "Đường dẫn này đã được trang khác dùng");
    return slug;
  }
  return uniqueSlug(title, exists, normalizeVi);
}

cmsRoutes.get("/cms/pages", requirePerm("products.write"), async (c) => {
  const { results } = await c.env.DB.prepare(`${PAGE_SELECT} ORDER BY p.sort, p.id`).all<any>();
  return c.json({ items: results.map((p) => pageView(p, false)) });
});
cmsRoutes.put("/cms/pages/order", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, z.object({ ids: z.array(z.number().int()).min(1).max(100) }));
  const db = c.env.DB;
  const all = (await db.prepare(`SELECT id FROM cms_pages ORDER BY sort, id`).all<{ id: number }>()).results.map((r) => r.id);
  if (b.ids.length !== all.length || new Set(b.ids).size !== all.length || b.ids.some((i) => !all.includes(i))) throw new AppError(422, "validation_error", "Danh sách thứ tự phải gồm đúng các trang hiện có, mỗi trang một lần");
  await db.batch([
    ...b.ids.map((pid, i) => db.prepare(`UPDATE cms_pages SET sort=? WHERE id=?`).bind((i + 1) * 10, pid)),
    auditStmt(c, { action: "cms.page_reorder", entity: "cms_page", before: all, after: b.ids }),
  ]);
  const { results } = await db.prepare(`${PAGE_SELECT} ORDER BY p.sort, p.id`).all<any>();
  return c.json({ items: results.map((p) => pageView(p, false)) });
});
cmsRoutes.get("/cms/pages/:id", requirePerm("products.write"), async (c) => {
  const p = await c.env.DB.prepare(`${PAGE_SELECT} WHERE p.id=?`).bind(id(c)).first<any>();
  if (!p) throw notFound("page_not_found", "Không tìm thấy trang");
  return c.json(pageView(p));
});
cmsRoutes.post("/cms/pages", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, pageBody);
  const db = c.env.DB;
  const slug = await pageSlug(db, b.slug, b.title, null);
  const sort = b.sort ?? ((await db.prepare(`SELECT COALESCE(MAX(sort),0) AS m FROM cms_pages`).first<{ m: number }>())!.m + 10);
  const now = new Date().toISOString();
  const [ins] = await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO cms_pages(slug, title, body_md, status, in_footer, sort, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?) RETURNING id`).bind(slug, b.title, b.bodyMd, b.status, b.inFooter ? 1 : 0, sort, now, c.get("user").id),
      auditStmt(c, { action: "cms.page_create", entity: "cms_page", entityId: slug, after: { slug, title: b.title, status: b.status, inFooter: b.inFooter } }),
    ]),
  );
  const pid = (ins.results[0] as any).id as number;
  return c.json(pageView((await db.prepare(`${PAGE_SELECT} WHERE p.id=?`).bind(pid).first<any>())!), 201);
});
cmsRoutes.put("/cms/pages/:id", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const b = await parseBody(c, pageBody);
  const db = c.env.DB;
  const before = await db.prepare(`SELECT * FROM cms_pages WHERE id=?`).bind(pid).first<any>();
  if (!before) throw notFound("page_not_found", "Không tìm thấy trang");
  const slug = b.slug?.trim() ? await pageSlug(db, b.slug, b.title, pid) : before.slug;
  await guarded(() =>
    db.batch([
      db.prepare(`UPDATE cms_pages SET slug=?, title=?, body_md=?, status=?, in_footer=?, sort=?, updated_at=?, updated_by=? WHERE id=?`)
        .bind(slug, b.title, b.bodyMd, b.status, b.inFooter ? 1 : 0, b.sort ?? before.sort, new Date().toISOString(), c.get("user").id, pid),
      auditStmt(c, { action: "cms.page_update", entity: "cms_page", entityId: pid, before: { slug: before.slug, title: before.title, status: before.status, inFooter: !!before.in_footer }, after: { slug, title: b.title, status: b.status, inFooter: b.inFooter } }),
    ]),
  );
  return c.json(pageView((await db.prepare(`${PAGE_SELECT} WHERE p.id=?`).bind(pid).first<any>())!));
});
cmsRoutes.delete("/cms/pages/:id", requirePerm("products.write"), async (c) => {
  const pid = id(c);
  const before = await c.env.DB.prepare(`SELECT slug, title, status FROM cms_pages WHERE id=?`).bind(pid).first<any>();
  if (!before) throw notFound("page_not_found", "Không tìm thấy trang");
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM cms_pages WHERE id=?`).bind(pid),
    auditStmt(c, { action: "cms.page_delete", entity: "cms_page", entityId: pid, before }),
  ]);
  return c.json({ ok: true });
});

// ====================================================================== Trang chủ: khối + menu danh mục

export const HOME_BLOCK_KEYS = ["banner", "categories", "deals", "featured", "reorder", "promises", "posts"] as const;
type BlockKey = (typeof HOME_BLOCK_KEYS)[number];
const blockTitle = z.object({ title: z.string().trim().max(60).optional() }).strict();
const dealsCfg = z.object({
  title: z.string().trim().min(1).max(60),
  buttonLabel: z.string().trim().max(30).default(""),
  productIds: z.array(z.number().int().positive()).max(100),
}).strict();
const promisesCfg = z.object({
  items: z.array(z.object({ title: z.string().trim().min(1).max(40), desc: z.string().trim().max(140).default("") }).strict()).length(4),
}).strict();
const blocksBody = z.object({
  blocks: z.array(z.object({ key: z.enum(HOME_BLOCK_KEYS), enabled: z.boolean(), config: z.record(z.string(), z.unknown()).default({}) })).length(HOME_BLOCK_KEYS.length),
});

const parseCfg = (j: string | null) => { try { return j ? (JSON.parse(j) as Record<string, any>) : {}; } catch { return {}; } };
const ONLINE_OK = `active = 1 AND published_online = 1 AND slug IS NOT NULL AND merged_into IS NULL`;

async function dealProducts(db: D1Database, ids: number[]) {
  if (!ids.length) return [];
  const { results } = await db.prepare(`SELECT id, name, sku, slug, images_json, active, published_online FROM products WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<any>();
  const by = new Map(results.map((r) => [r.id as number, r]));
  const out = [];
  for (const pid of ids) {
    const p = by.get(pid);
    if (!p) continue;
    const price = await resolvePrice(db, pid, { channel: "online" }).then((r: any) => (r.unitPrice ?? r.price ?? null) as number | null, () => null);
    out.push({ id: p.id, name: p.name, sku: p.sku, price, imageUrl: imageUrl(imagesOf(p)[0]), online: !!(p.active && p.published_online && p.slug) });
  }
  return out;
}

async function homeView(db: D1Database) {
  const [blocks, menu, groups, banners] = await Promise.all([
    db.prepare(`SELECT key, enabled, sort, config_json FROM cms_home_blocks ORDER BY sort, key`).all<any>(),
    db.prepare(`SELECT id, group_id, label, sort, active FROM cms_menu ORDER BY sort, id`).all<any>(),
    db.prepare(`SELECT id, name FROM product_groups ORDER BY name`).all<any>(),
    db.prepare(`SELECT COUNT(*) AS n FROM cms_banners WHERE active = 1`).first<{ n: number }>(),
  ]);
  const out = blocks.results.map((b) => ({ key: b.key as BlockKey, enabled: !!b.enabled, sort: b.sort, config: parseCfg(b.config_json) }));
  const deals = out.find((b) => b.key === "deals");
  const posts = await db.prepare(`SELECT COUNT(*) AS n FROM cms_posts WHERE status = 'published'`).first<{ n: number }>();
  const featured = await db.prepare(`SELECT COUNT(*) AS n FROM products WHERE featured = 1 AND ${ONLINE_OK}`).first<{ n: number }>();
  return {
    blocks: out,
    dealProducts: await dealProducts(db, (deals?.config.productIds as number[] | undefined) ?? []),
    menu: menu.results.map((m) => ({ id: m.id, groupId: m.group_id, label: m.label, sort: m.sort, active: !!m.active })),
    groups: groups.results.map((g) => ({ id: g.id, name: g.name })),
    stats: { activeBanners: banners?.n ?? 0, publishedPosts: posts?.n ?? 0, featuredProducts: featured?.n ?? 0 },
  };
}

cmsRoutes.get("/cms/home", requirePerm("products.write"), async (c) => c.json(await homeView(c.env.DB)));

/** Tìm sản phẩm đang bán online để chọn vào khối "Giá tốt hôm nay". */
cmsRoutes.get("/cms/online-products", requirePerm("products.write"), async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 60);
  const like = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
  const { results } = await c.env.DB.prepare(`SELECT id FROM products WHERE ${ONLINE_OK} AND (?1 = '' OR name LIKE ?2 ESCAPE '\\' OR sku LIKE ?2 ESCAPE '\\') ORDER BY featured DESC, online_sort, name LIMIT 40`).bind(q, like).all<{ id: number }>();
  return c.json({ items: await dealProducts(c.env.DB, results.map((r) => r.id)) });
});

cmsRoutes.put("/cms/home/blocks", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, blocksBody);
  const db = c.env.DB;
  const keys = b.blocks.map((x) => x.key);
  if (new Set(keys).size !== keys.length) throw new AppError(422, "validation_error", "Mỗi khối chỉ xuất hiện một lần");
  const cfgs = new Map<string, Record<string, unknown>>();
  for (const blk of b.blocks) {
    let cfg: Record<string, unknown>;
    if (blk.key === "deals") {
      const d = dealsCfg.parse(blk.config);
      if (d.productIds.length > 10) throw badRequest("too_many_products", "Khối Giá tốt hôm nay tối đa 10 sản phẩm");
      if (new Set(d.productIds).size !== d.productIds.length) throw badRequest("duplicate_products", "Một sản phẩm chỉ được chọn một lần");
      if (d.productIds.length) {
        const { results } = await db.prepare(`SELECT id FROM products WHERE id IN (${d.productIds.map(() => "?").join(",")}) AND ${ONLINE_OK}`).bind(...d.productIds).all<{ id: number }>();
        const ok = new Set(results.map((r) => r.id));
        const bad = d.productIds.filter((i) => !ok.has(i));
        if (bad.length) throw badRequest("product_not_online", "Có sản phẩm không còn bán online (hoặc không tồn tại)", { productIds: bad });
      }
      cfg = d;
    } else if (blk.key === "promises") cfg = promisesCfg.parse(blk.config);
    else cfg = blockTitle.parse(blk.config);
    cfgs.set(blk.key, cfg);
  }
  const before = (await db.prepare(`SELECT key, enabled, sort FROM cms_home_blocks ORDER BY sort`).all<any>()).results;
  await db.batch([
    ...b.blocks.map((blk, i) => db.prepare(`INSERT INTO cms_home_blocks(key, enabled, sort, config_json) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled, sort=excluded.sort, config_json=excluded.config_json`).bind(blk.key, blk.enabled ? 1 : 0, (i + 1) * 10, JSON.stringify(cfgs.get(blk.key)))),
    auditStmt(c, { action: "cms.home_blocks_update", entity: "cms_home_blocks", before: before.map((x) => `${x.key}:${x.enabled}`), after: b.blocks.map((x) => `${x.key}:${x.enabled ? 1 : 0}`) }),
  ]);
  return c.json(await homeView(db));
});

const menuBody = z.object({
  items: z.array(z.object({ groupId: z.number().int().positive(), label: z.string().trim().min(1).max(40), active: z.boolean().default(true) })).max(30),
});
cmsRoutes.put("/cms/menu", requirePerm("products.write"), async (c) => {
  const b = await parseBody(c, menuBody);
  const db = c.env.DB;
  const gids = b.items.map((i) => i.groupId);
  if (new Set(gids).size !== gids.length) throw new AppError(422, "validation_error", "Mỗi nhóm hàng chỉ xuất hiện một lần trong menu");
  if (gids.length) {
    const { results } = await db.prepare(`SELECT id FROM product_groups WHERE id IN (${gids.map(() => "?").join(",")})`).bind(...gids).all<{ id: number }>();
    const ok = new Set(results.map((r) => r.id));
    if (gids.some((g) => !ok.has(g))) throw notFound("group_not_found", "Có nhóm hàng không tồn tại");
  }
  const before = (await db.prepare(`SELECT group_id, label, active FROM cms_menu ORDER BY sort, id`).all<any>()).results;
  await db.batch([
    db.prepare(`DELETE FROM cms_menu`),
    ...b.items.map((i, n) => db.prepare(`INSERT INTO cms_menu(group_id, label, sort, active) VALUES (?,?,?,?)`).bind(i.groupId, i.label, (n + 1) * 10, i.active ? 1 : 0)),
    auditStmt(c, { action: "cms.menu_update", entity: "cms_menu", before, after: b.items }),
  ]);
  return c.json(await homeView(db));
});
