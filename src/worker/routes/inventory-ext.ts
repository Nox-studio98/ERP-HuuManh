import { Hono } from "hono";
import { foldLike } from "../lib/fold";
import { z } from "zod";
import type { AppBindings } from "../env";
import { can, requirePerm } from "../lib/rbac";
import { auditStmt } from "../lib/audit";
import { AppError, conflict, notFound } from "../lib/errors";
import { nextCode, PREFIX } from "../lib/codes";
import { vnDate, vnDayRangeUtc } from "../lib/time";
import { getSettingInt } from "../services/settings";
import { assertStmt } from "../services/guard";
import { guarded, parseBody } from "../services/http";
import { uploadImage } from "../services/online-media";
import { groupIdsWithChildren } from "../services/product-meta";
import { docShape, loadDoc, loadLines, requireDraft } from "./inventory";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Kho — phần mở rộng theo đối chiếu KiotViet (HH-): Lô – HSD, gộp/sao chép phiếu kiểm kê, đếm theo nhóm,
 * ảnh chứng từ xuất huỷ, báo cáo hao hụt. Tồn kho chỉ đổi qua chứng từ (post) như cũ.
 */
export const inventoryExtRoutes = new Hono<AppBindings>();

const DAY = 86400_000;

// Ngưỡng huỷ hàng đang áp dụng (cài đặt thật) để giao diện nhắc trước; server vẫn là nơi quyết định khi ghi sổ.
inventoryExtRoutes.get("/stock/waste-thresholds", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  return c.json({
    photoRequiredVnd: await getSettingInt(db, "waste.photo_required_vnd", 500_000),
    wastePctBp: await getSettingInt(db, "approval.waste_pct_bp", 500),
  });
});

// ---------------------------------------------------------------- Lô – HSD (M14)
inventoryExtRoutes.get("/stock/expiry", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const seeCost = can(c.get("user").role, "prices.view_cost");
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const days = Math.min(Math.max(Number(c.req.query("days")) || 5, 1), 90);
  const locationId = Number(c.req.query("locationId")) || null;
  const q = c.req.query("q")?.trim();
  const where = [`l.qty_on_hand_milli > 0`, `l.status <> 'closed'`];
  const binds: unknown[] = [];
  const horizon = new Date(now + days * DAY).toISOString();
  // lô có hạn trong `days` ngày (kể cả đã quá hạn) hoặc đang cách ly
  where.push(`((l.expires_at IS NOT NULL AND l.expires_at <= ?) OR l.status = 'quarantine')`);
  binds.push(horizon);
  if (locationId) (where.push("l.location_id = ?"), binds.push(locationId));
  if (q) (where.push("(p.name_fold LIKE ? ESCAPE '\\' OR p.sku LIKE ? OR l.lot_code LIKE ?)"), binds.push(foldLike(q), `%${q}%`, `%${q}%`));
  const { results } = await db
    .prepare(
      `SELECT l.*, p.name AS product_name, p.sku, loc.name AS location_name,
              (SELECT COALESCE(-SUM(m.qty_delta_milli),0) FROM stock_moves m WHERE m.lot_id = l.id AND m.move_type = 'waste') AS wasted_milli
         FROM lots l JOIN products p ON p.id = l.product_id JOIN locations loc ON loc.id = l.location_id
        WHERE ${where.join(" AND ")} ORDER BY (l.expires_at IS NULL), l.expires_at, l.id LIMIT 500`,
    )
    .bind(...binds)
    .all<any>();
  const items = results.map((l) => {
    const daysLeft = l.expires_at ? Math.ceil((Date.parse(l.expires_at) - now) / DAY) : null;
    const expired = l.expires_at != null && l.expires_at <= nowIso;
    // gợi ý xử lý theo mức khẩn: quá hạn → huỷ; ≤ 2 ngày → xả (khuyến mãi cuối ngày); còn lại → bán trước (FEFO)
    const suggestion = l.status === "quarantine" ? "review" : expired ? "waste" : daysLeft != null && daysLeft <= 2 ? "clearance" : "sell_first";
    return {
      lotId: l.id, lotCode: l.lot_code, productId: l.product_id, productName: l.product_name, sku: l.sku, locationId: l.location_id, locationName: l.location_name,
      receivedAt: l.received_at, expiresAt: l.expires_at, daysLeft, expired, status: l.status, qtyInMilli: l.qty_in_milli, qtyOnHandMilli: l.qty_on_hand_milli, qtyReservedMilli: l.qty_reserved_milli,
      wastePctBp: l.qty_in_milli > 0 ? Math.round((l.wasted_milli * 10000) / l.qty_in_milli) : 0, suggestion,
      ...(seeCost ? { unitCost: l.unit_cost, valueAtCost: Math.round((l.unit_cost * l.qty_on_hand_milli) / 1000) } : {}),
    };
  });
  const kpi = {
    expired: items.filter((i) => i.expired && i.status !== "quarantine").length,
    le2: items.filter((i) => !i.expired && i.daysLeft != null && i.daysLeft <= 2 && i.status !== "quarantine").length,
    le5: items.filter((i) => !i.expired && i.daysLeft != null && i.daysLeft <= 5 && i.status !== "quarantine").length,
    quarantined: items.filter((i) => i.status === "quarantine").length,
  };
  return c.json({ days, kpi, items });
});

// ---------------------------------------------------------------- gộp phiếu kiểm kê nháp (N15)
inventoryExtRoutes.post("/stock-docs/merge-count", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const b = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(2).max(10), note: z.string().trim().max(500).optional() }));
  const ids = [...new Set(b.ids)].sort((x, y) => x - y);
  if (ids.length < 2) throw new AppError(422, "validation_error", "Chọn ít nhất hai phiếu khác nhau");
  const ph = ids.map(() => "?").join(",");
  const { results: docs } = await db.prepare(`SELECT * FROM stock_docs WHERE id IN (${ph}) ORDER BY id`).bind(...ids).all<any>();
  if (docs.length !== ids.length) throw notFound("not_found", "Có phiếu không tồn tại");
  for (const d of docs) {
    if (d.type !== "count") throw new AppError(422, "not_count_doc", "Chỉ gộp được phiếu kiểm kê", { code: d.code });
    if (d.status !== "draft") throw conflict("doc_not_draft", `Phiếu ${d.code} không còn ở trạng thái nháp`, { code: d.code });
    if (d.merged_into != null) throw conflict("doc_merged", `Phiếu ${d.code} đã được gộp`, { code: d.code });
  }
  const { results: lines } = await db.prepare(`SELECT l.*, d.id AS did FROM stock_doc_lines l JOIN stock_docs d ON d.id = l.doc_id WHERE l.doc_id IN (${ph}) ORDER BY l.doc_id, l.id`).bind(...ids).all<any>();
  // cùng một lô được đếm ở nhiều phiếu → KHÔNG cộng dồn: lấy số của phiếu lập sau cùng, báo các lô xung đột
  const chosen = new Map<number, any>();
  const conflicts: { lotId: number; qtyMilli: number[]; keptDoc: number }[] = [];
  const seen = new Map<number, number[]>();
  for (const l of lines) {
    (seen.get(l.lot_id) ?? seen.set(l.lot_id, []).get(l.lot_id)!).push(l.qty_milli);
    chosen.set(l.lot_id, l); // lines đã sắp theo phiếu tăng dần → phiếu sau ghi đè
  }
  for (const [lotId, qtys] of seen) if (qtys.length > 1 && new Set(qtys).size > 1) conflicts.push({ lotId, qtyMilli: qtys, keptDoc: chosen.get(lotId).did });
  if (!chosen.size) throw new AppError(422, "empty_doc", "Các phiếu chưa có dòng đếm nào để gộp");
  const first = docs[0];
  const code = await nextCode(db, PREFIX.count);
  const note = [b.note, `Gộp từ ${docs.map((d) => d.code).join(", ")}`].filter(Boolean).join(" — ").slice(0, 500);
  const locs = new Set(docs.map((d) => d.location_id));
  await guarded(() =>
    db.batch([
      assertStmt(db, "stock_doc.merge_count", `SELECT COUNT(*) = ${ids.length} FROM stock_docs WHERE id IN (${ph}) AND type = 'count' AND status = 'draft' AND merged_into IS NULL`, ids),
      db.prepare(`INSERT INTO stock_docs(code, type, store_id, location_id, reason, note, created_by, lock_lots) VALUES (?, 'count', ?, ?, ?, ?, ?, ?)`)
        .bind(code, first.store_id, first.location_id, first.reason, note, u.id, docs.some((d) => d.lock_lots) ? 1 : 0),
      ...[...chosen.values()].map((l) =>
        db.prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, lot_id, unit, doc_qty_milli, qty_milli, unit_cost) SELECT id, ?, ?, ?, ?, ?, ? FROM stock_docs WHERE code = ?`)
          .bind(l.product_id, l.lot_id, l.unit, l.doc_qty_milli, l.qty_milli, l.unit_cost, code),
      ),
      db.prepare(`UPDATE stock_docs SET merged_into = (SELECT id FROM stock_docs WHERE code = ?), version = version + 1 WHERE id IN (${ph}) AND merged_into IS NULL`).bind(code, ...ids),
      auditStmt(c, { action: "stock_doc.merge_count", entity: "stock_doc", entityId: code, after: { sources: docs.map((d) => d.code), lines: chosen.size, conflicts, multiLocation: locs.size > 1 } }),
    ]),
  );
  const d = await db.prepare(`SELECT * FROM stock_docs WHERE code = ?`).bind(code).first<any>();
  return c.json({ ...docShape(d), lines: await loadLines(db, d.id, u.role), merged: docs.map((x) => x.code), conflicts }, 201);
});

// ---------------------------------------------------------------- sao chép phiếu (kiểm kê / huỷ / chuyển kho / điều chỉnh / xuất nội bộ)
inventoryExtRoutes.post("/stock-docs/:id/copy", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const u = c.get("user");
  const src = await loadDoc(db, Number(c.req.param("id")));
  if (src.type === "receipt") throw new AppError(422, "not_copyable", "Phiếu nhập hàng được tạo ở màn Nhập hàng");
  const { results: lines } = await db
    .prepare(`SELECT l.*, lot.qty_on_hand_milli AS lot_qty, lot.status AS lot_status, lot.location_id AS lot_loc, lot.expires_at AS lot_exp, lot.unit_cost AS lot_cost FROM stock_doc_lines l LEFT JOIN lots lot ON lot.id = l.lot_id WHERE l.doc_id = ? ORDER BY l.id`)
    .bind(src.id)
    .all<any>();
  const now = new Date().toISOString();
  const keep: any[] = [];
  const skipped: { lotId: number | null; reason: string }[] = [];
  for (const l of lines) {
    if (l.lot_id == null || l.lot_qty == null) { skipped.push({ lotId: l.lot_id, reason: "no_lot" }); continue; }
    if (l.lot_loc !== src.location_id) { skipped.push({ lotId: l.lot_id, reason: "moved" }); continue; }
    if (src.type !== "count" && src.type !== "waste" && l.lot_exp && l.lot_exp <= now) { skipped.push({ lotId: l.lot_id, reason: "expired" }); continue; }
    if (src.type !== "count" && l.lot_qty <= 0) { skipped.push({ lotId: l.lot_id, reason: "empty" }); continue; }
    keep.push(l);
  }
  const code = await nextCode(db, PREFIX[src.type as keyof typeof PREFIX] ?? PREFIX.count);
  await guarded(() =>
    db.batch([
      db.prepare(`INSERT INTO stock_docs(code, type, store_id, location_id, to_location_id, reason, note, created_by, lock_lots, copied_from) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .bind(code, src.type, src.store_id, src.location_id, src.to_location_id, src.reason, src.note, u.id, src.type === "count" ? src.lock_lots : 0, src.id),
      ...keep.map((l) =>
        src.type === "count"
          // kiểm kê: số hệ thống chụp lại LÚC SAO CHÉP; số đếm mặc định = số hệ thống (người dùng sửa dòng lệch)
          ? db.prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, lot_id, unit, doc_qty_milli, qty_milli, unit_cost) SELECT id, ?, ?, ?, ?, ?, ? FROM stock_docs WHERE code = ?`).bind(l.product_id, l.lot_id, l.unit, l.lot_qty, l.lot_qty, l.lot_cost, code)
          : db.prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, lot_id, unit, qty_milli, unit_cost, expires_at, reason) SELECT id, ?, ?, ?, ?, ?, ?, ? FROM stock_docs WHERE code = ?`).bind(l.product_id, l.lot_id, l.unit, Math.min(l.qty_milli, Math.max(l.lot_qty, 0)) || l.qty_milli, l.lot_cost, l.lot_exp, l.reason, code),
      ),
      auditStmt(c, { action: "stock_doc.copy", entity: "stock_doc", entityId: code, after: { from: src.code, lines: keep.length, skipped } }),
    ]),
  );
  const d = await db.prepare(`SELECT * FROM stock_docs WHERE code = ?`).bind(code).first<any>();
  return c.json({ ...docShape(d), lines: await loadLines(db, d.id, u.role), skipped }, 201);
});

// ---------------------------------------------------------------- thêm hàng loạt vào phiếu kiểm kê theo nhóm / danh sách hàng
inventoryExtRoutes.post("/stock-docs/:id/lines/bulk-count", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const doc = await requireDraft(db, Number(c.req.param("id")));
  if (doc.type !== "count") throw new AppError(422, "not_count_doc", "Chỉ áp dụng cho phiếu kiểm kê");
  const b = await parseBody(c, z.object({ groupId: z.number().int().positive().optional(), productIds: z.array(z.number().int().positive()).max(500).optional(), fill: z.enum(["system", "zero"]).default("system") }));
  if (!b.groupId && !b.productIds?.length) throw new AppError(422, "validation_error", "Chọn nhóm hàng hoặc danh sách hàng");
  const where = [`l.location_id = ?`, `l.qty_on_hand_milli > 0`, `l.is_deficit = 0`, `l.status <> 'closed'`, `p.kind = 'goods'`, `l.id NOT IN (SELECT lot_id FROM stock_doc_lines WHERE doc_id = ? AND lot_id IS NOT NULL)`];
  const binds: unknown[] = [doc.location_id, doc.id];
  if (b.groupId) { const g = await groupIdsWithChildren(db, b.groupId); where.push(`p.group_id ${IN_J}`); binds.push(jarr(g)); }
  if (b.productIds?.length) { where.push(`p.id ${IN_J}`); binds.push(jarr(b.productIds)); }
  const { results } = await db.prepare(`SELECT l.id, l.product_id, l.qty_on_hand_milli, l.unit_cost, p.base_unit FROM lots l JOIN products p ON p.id = l.product_id WHERE ${where.join(" AND ")} ORDER BY p.name, l.received_at, l.id LIMIT 501`).bind(...binds).all<any>();
  if (results.length > 500) throw new AppError(422, "too_many_rows", "Quá 500 lô — hãy chọn nhóm nhỏ hơn");
  if (!results.length) return c.json({ added: 0, ...docShape(doc), lines: await loadLines(db, doc.id, c.get("user").role) });
  await db.batch([
    assertStmt(db, "stock_doc.bulk_count", `SELECT status = 'draft' FROM stock_docs WHERE id = ?`, [doc.id]),
    ...results.map((l) => db.prepare(`INSERT INTO stock_doc_lines(doc_id, product_id, lot_id, unit, doc_qty_milli, qty_milli, unit_cost) VALUES (?,?,?,?,?,?,?)`).bind(doc.id, l.product_id, l.id, l.base_unit, l.qty_on_hand_milli, b.fill === "system" ? l.qty_on_hand_milli : 0, l.unit_cost)),
    auditStmt(c, { action: "stock_doc.bulk_count", entity: "stock_doc", entityId: doc.id, after: { groupId: b.groupId ?? null, products: b.productIds?.length ?? 0, lots: results.length, fill: b.fill } }),
  ]);
  return c.json({ added: results.length, ...docShape(doc), lines: await loadLines(db, doc.id, c.get("user").role) }, 201);
});

// ---------------------------------------------------------------- ảnh chứng từ (N17)
const MAX_ATTACH = 10;

inventoryExtRoutes.post("/stock-docs/:id/attachments", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const doc = await loadDoc(db, Number(c.req.param("id")));
  if (doc.status !== "draft" && doc.status !== "pending_approval") throw conflict("doc_not_editable", "Chứng từ đã ghi sổ hoặc đã huỷ, không thêm ảnh được");
  const n = await db.prepare(`SELECT COUNT(*) n FROM stock_doc_attachments WHERE doc_id = ?`).bind(doc.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_ATTACH) throw conflict("too_many_attachments", `Tối đa ${MAX_ATTACH} ảnh cho mỗi chứng từ`);
  const up = await uploadImage(c, `stock-docs/${doc.id}`);
  await db.batch([
    db.prepare(`INSERT INTO stock_doc_attachments(doc_id, r2_key, content_type, size, created_by) VALUES (?,?,?,?,?)`).bind(doc.id, up.key, up.type, up.size, c.get("user").id),
    auditStmt(c, { action: "stock_doc.attachment_add", entity: "stock_doc", entityId: doc.id, after: { key: up.key, size: up.size } }),
  ]);
  const { results } = await db.prepare(`SELECT id, content_type AS contentType, size, created_by AS createdBy, created_at AS createdAt FROM stock_doc_attachments WHERE doc_id = ? ORDER BY id`).bind(doc.id).all();
  return c.json({ items: results }, 201);
});

inventoryExtRoutes.get("/stock-docs/:id/attachments/:attId", requirePerm("inventory.view"), async (c) => {
  const a = await c.env.DB.prepare(`SELECT * FROM stock_doc_attachments WHERE id = ? AND doc_id = ?`).bind(Number(c.req.param("attId")), Number(c.req.param("id"))).first<any>();
  if (!a) throw notFound("not_found", "Không tìm thấy ảnh");
  const obj = await c.env.FILES.get(a.r2_key);
  if (!obj) throw notFound("not_found", "Không tìm thấy ảnh");
  return new Response(obj.body, { headers: { "content-type": a.content_type, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
});

inventoryExtRoutes.delete("/stock-docs/:id/attachments/:attId", requirePerm("inventory.write"), async (c) => {
  const db = c.env.DB;
  const doc = await loadDoc(db, Number(c.req.param("id")));
  if (doc.status !== "draft" && doc.status !== "pending_approval") throw conflict("doc_not_editable", "Chứng từ đã ghi sổ hoặc đã huỷ, không xoá ảnh được");
  const a = await db.prepare(`SELECT * FROM stock_doc_attachments WHERE id = ? AND doc_id = ?`).bind(Number(c.req.param("attId")), doc.id).first<any>();
  if (!a) throw notFound("not_found", "Không tìm thấy ảnh");
  await db.batch([
    db.prepare(`DELETE FROM stock_doc_attachments WHERE id = ?`).bind(a.id),
    auditStmt(c, { action: "stock_doc.attachment_delete", entity: "stock_doc", entityId: doc.id, before: { key: a.r2_key } }),
  ]);
  await c.env.FILES.delete(a.r2_key);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- báo cáo hao hụt (N17)
inventoryExtRoutes.get("/stock/waste-report", requirePerm("inventory.view"), async (c) => {
  const db = c.env.DB;
  const seeCost = can(c.get("user").role, "prices.view_cost");
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const to = day.test(c.req.query("to") ?? "") ? c.req.query("to")! : vnDate();
  const from = day.test(c.req.query("from") ?? "") ? c.req.query("from")! : vnDate(new Date(Date.parse(to) - 29 * DAY));
  if (to < from) throw new AppError(422, "validation_error", "to phải sau hoặc bằng from");
  if ((Date.parse(to) - Date.parse(from)) / DAY > 366) throw new AppError(422, "validation_error", "Khoảng thời gian tối đa 366 ngày");
  const f = vnDayRangeUtc(from).from, t = vnDayRangeUtc(to).to;
  const val = `CAST(ROUND(-1.0 * m.qty_delta_milli * m.unit_cost / 1000) AS INTEGER)`;
  // lý do: dòng phiếu huỷ (reason) hoặc lý do nhận thiếu khi chuyển kho (lost_reason); hao hụt khác (trả hàng không nhập kho…) → "khac"
  const reasonExpr = `COALESCE((SELECT COALESCE(sl.lost_reason, sl.reason) FROM stock_doc_lines sl WHERE m.ref_type = 'stock_doc' AND sl.doc_id = m.ref_id AND (sl.lot_id = m.lot_id OR sl.received_lot_id = m.lot_id) LIMIT 1), 'khac')`;
  const base = `FROM stock_moves m JOIN products p ON p.id = m.product_id WHERE m.move_type = 'waste' AND m.at >= ?1 AND m.at < ?2`;
  const sel = (x: string) => `SELECT ${x}, SUM(-m.qty_delta_milli) AS qtyMilli${seeCost ? `, SUM(${val}) AS value` : ""}, COUNT(*) AS moves`;
  const tot = await db.prepare(`SELECT SUM(-m.qty_delta_milli) AS qtyMilli${seeCost ? `, SUM(${val}) AS value` : ""} ${base}`).bind(f, t).first<any>();
  const { results: byReason } = await db.prepare(`${sel(`${reasonExpr} AS reason`)} ${base} GROUP BY reason ORDER BY qtyMilli DESC`).bind(f, t).all<any>();
  const { results: byDay } = await db.prepare(`${sel(`substr(datetime(m.at, '+7 hours'), 1, 10) AS day`)} ${base} GROUP BY day ORDER BY day`).bind(f, t).all<any>();
  const { results: byProduct } = await db
    .prepare(
      `SELECT m.product_id AS productId, p.name, p.sku, SUM(-m.qty_delta_milli) AS qtyMilli${seeCost ? `, SUM(${val}) AS value` : ""},
              (SELECT COALESCE(SUM(l.qty_in_milli),0) FROM lots l WHERE l.product_id = m.product_id AND l.received_at >= ?1 AND l.received_at < ?2) AS receivedMilli
         ${base} GROUP BY m.product_id ORDER BY qtyMilli DESC LIMIT 20`,
    )
    .bind(f, t)
    .all<any>();
  return c.json({
    from, to, totalQtyMilli: tot?.qtyMilli ?? 0, ...(seeCost ? { totalValue: tot?.value ?? 0 } : {}),
    byReason, byDay,
    // % hao hụt so với lượng nhập trong kỳ (basis point); null khi kỳ không nhập
    byProduct: byProduct.map((r) => ({ ...r, wastePctBp: r.receivedMilli > 0 ? Math.round((r.qtyMilli * 10000) / r.receivedMilli) : null })),
  });
});
