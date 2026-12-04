import { Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError, notFound } from "../lib/errors";
import { auditStmt } from "../lib/audit";
import { parseBody, pageParams } from "../services/http";
import { DATE_RE } from "../services/b2b-orders";
import { mapColumns, normName, parseSheet, SheetError } from "../services/sheet-parse";
import { branchDuplicates, cancelBatch, confirmBatch, createBatch, creditPreview, loadBatch, BATCH_MAX_LINES, BATCH_MAX_ORDERS } from "../services/bulk-batch";
import { resolvePrice } from "../services/pricing";
import { unitFactor } from "../services/http";
import { convertQty, loadProducts } from "../services/bulk-lines";
import { chatUnitOf, UNIT_TEXT } from "../services/chat-parse";
import { toCsv } from "../services/debt-ledger";

/** Nhập đơn hàng loạt — phần nhiều chi nhánh (docs/ZALO-ORDER.md mục 9). */
export const bulkBatchRoutes = new Hono<AppBindings>();

async function activeAddresses(db: D1Database, customerId: number) {
  const cu = await db.prepare(`SELECT id, name, type FROM customers WHERE id = ? AND active = 1 AND merged_into IS NULL`).bind(customerId).first<{ id: number; name: string; type: string }>();
  if (!cu) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng đang hoạt động");
  const rows = (await db.prepare(`SELECT id, label, address, code FROM customer_addresses WHERE customer_id = ? AND active = 1 ORDER BY is_default DESC, id`).bind(customerId).all<{ id: number; label: string; address: string }>()).results;
  return { customer: cu, addresses: rows };
}

// ---------- đọc bảng dán ----------
bulkBatchRoutes.post("/bulk-import/parse-sheet", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive(), tsv: z.string().min(1).max(400_000) }));
  const db = c.env.DB;
  const { customer, addresses } = await activeAddresses(db, b.customerId);
  let sheet;
  try {
    sheet = parseSheet(b.tsv);
  } catch (e) {
    if (e instanceof SheetError) throw new AppError(422, e.code, e.message);
    throw e;
  }
  const saved = (await db.prepare(`SELECT column_norm, address_id FROM customer_column_map WHERE customer_id = ?`).bind(b.customerId).all<{ column_norm: string; address_id: number | null }>()).results;
  const match = mapColumns(sheet.columns, addresses, saved.map((s) => ({ columnNorm: s.column_norm, addressId: s.address_id })));
  return c.json({
    customer: { id: customer.id, name: customer.name },
    addresses: addresses.map((a) => ({ id: a.id, label: a.label })),
    nameCol: sheet.nameCol, unitCol: sheet.unitCol, totalCol: sheet.totalCol, hasHeader: sheet.hasHeader,
    columns: sheet.columns.map((col, i) => ({ ...col, ...match[i] })),
    droppedEmptyColumns: sheet.droppedEmptyColumns,
    rows: sheet.rows,
    warnings: sheet.warnings,
    needsAction: match.filter((m) => m.status === "unmapped").length,
    totalMismatchRows: sheet.rows.filter((r) => r.totalMismatch).length,
    credit: await creditPreview(db, b.customerId),
    limits: { maxOrders: BATCH_MAX_ORDERS, maxLines: BATCH_MAX_LINES },
  });
});

// Giá bán của khách cho các sản phẩm/đơn vị (xem trước tiền hàng theo cơ sở). Chỉ giá bán — không lộ giá vốn.
bulkBatchRoutes.post("/bulk-import/prices", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive(), items: z.array(z.object({ productId: z.number().int().positive(), unit: z.string().min(1).max(20) })).min(1).max(300) }));
  const db = c.env.DB;
  const cu = await db.prepare(`SELECT id, customer_group_id FROM customers WHERE id = ? AND merged_into IS NULL`).bind(b.customerId).first<{ id: number; customer_group_id: number | null }>();
  if (!cu) throw new AppError(422, "customer_not_found", "Không tìm thấy khách hàng");
  const out = [] as { productId: number; unit: string; unitPrice: number | null; factorMilli: number }[];
  for (const it of b.items) {
    const factor = await unitFactor(db, it.productId, it.unit);
    let price: number | null = null;
    try {
      price = (await resolvePrice(db, it.productId, { channel: "b2b", customerGroupId: cu.customer_group_id, customerId: cu.id })).unitPrice;
    } catch { price = null; }
    out.push({ productId: it.productId, unit: it.unit, factorMilli: factor, unitPrice: price });
  }
  return c.json({ items: out });
});

// Quy đổi ĐVT khách ghi trong bảng (kg/lạng/gam/quả/bìa…) sang đơn vị có trong danh mục của sản phẩm — cùng quy tắc với đọc tin nhắn.
// `mult` = hệ số nhân số lượng ô trong bảng (lạng → kg: 0,1). Chỉ đọc.
bulkBatchRoutes.post("/bulk-import/sheet-units", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ items: z.array(z.object({ productId: z.number().int().positive(), unit: z.string().max(40).nullish(), prefUnit: z.string().max(20).nullish() })).min(1).max(300) }));
  const prods = await loadProducts(c.env.DB, [...new Set(b.items.map((i) => i.productId))]);
  const items = b.items.map((it) => {
    const p = prods.get(it.productId);
    if (!p) return { productId: it.productId, sheetUnit: it.unit ?? null, ok: false as const, unit: null, mult: 1, baseUnit: null, hint: "Không tìm thấy sản phẩm" };
    const cu = it.unit?.trim() ? chatUnitOf(it.unit) : null;
    if (it.unit?.trim() && !cu) return { productId: p.id, sheetUnit: it.unit, ok: false as const, unit: null, mult: 1, baseUnit: p.baseUnit, hint: `Chưa hiểu đơn vị “${it.unit}” — chọn sản phẩm/đơn vị khác hoặc thêm đơn vị cho ${p.name}` };
    const conv = convertQty(1, cu, p, it.prefUnit);
    const extra = { chatUnit: cu, unitText: cu ? UNIT_TEXT[cu] : null };
    return conv.ok
      ? { productId: p.id, sheetUnit: it.unit ?? null, ok: true as const, unit: conv.unit, mult: conv.qty, baseUnit: p.baseUnit, hint: null, ...extra }
      : { productId: p.id, sheetUnit: it.unit ?? null, ok: false as const, unit: null, mult: 1, baseUnit: p.baseUnit, hint: conv.hint, ...extra };
  });
  return c.json({ items });
});

// ---------- tạo lô ----------
const batchSchema = z.object({
  customerId: z.number().int().positive(),
  deliveryDate: z.string().regex(DATE_RE),
  source: z.enum(["sheet", "image", "chat"]),
  clientUuid: z.string().min(8).max(40),
  orders: z.array(z.object({
    addressId: z.number().int().positive(),
    // Màn tạo đơn sỉ (Lưu tất cả các tab chi nhánh) gửi thêm thuế / chiết khấu / ghi chú. Giá do server tính từ bảng giá;
    // unitPrice: giá gợi ý từ giá nhập (hàng CHƯA có giá bán sỉ) hoặc giá sửa tay của người có sales.price_edit, cùng luật như đơn lẻ.
    lines: z.array(z.object({
      productId: z.number().int().positive(), unit: z.string().min(1).max(20), qty: z.number().positive().max(1_000_000),
      vatRateBp: z.number().int().nullable().optional(), discountBp: z.number().int().min(0).max(10000).optional(), note: z.string().trim().max(200).nullish(),
      unitPrice: z.number().int().positive().max(1_000_000_000).optional(),
    })).min(1).max(200),
    deliveryWindow: z.string().trim().max(40).optional(),
    note: z.string().trim().max(500).optional(),
    orderDiscount: z.number().int().min(0).max(10_000_000_000).optional(),
    discountReason: z.string().trim().max(200).optional(),
  })).min(1).max(BATCH_MAX_ORDERS),
  columnsToRemember: z.array(z.object({ columnNorm: z.string().min(1).max(80), columnLabel: z.string().max(80).optional(), addressId: z.number().int().positive().nullable() })).max(60).optional(),
  allowDuplicate: z.boolean().optional(),
  aliasesToRemember: z.array(z.object({ alias: z.string().trim().min(1).max(100), productId: z.number().int().positive(), unit: z.string().max(20).nullish() })).max(200).optional(),
  unmatchedNames: z.array(z.string().trim().min(1).max(100)).max(200).optional(),
  branchDuplicate: z.enum(["new", "skip"]).optional(),
});

bulkBatchRoutes.post("/b2b/orders/batch", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, batchSchema);
  const res = await createBatch(c, b);
  return c.json({ ...res, batch: await loadBatch(c.env.DB, res.batchId) }, res.replay ? 200 : 201);
});

// ---------- danh sách / chi tiết / huỷ ----------
bulkBatchRoutes.get("/bulk-import/batches", requirePerm("b2b.view"), async (c) => {
  const { limit, cursor } = pageParams(c);
  const q = c.req.query();
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q.customerId) (where.push("b.customer_id = ?"), binds.push(Number(q.customerId)));
  if (q.status) (where.push("b.status = ?"), binds.push(q.status));
  if (q.deliveryDate) (where.push("b.delivery_date = ?"), binds.push(q.deliveryDate));
  if (cursor) (where.push("b.rowid < ?"), binds.push(cursor));
  const rows = (
    await c.env.DB
      .prepare(
        `SELECT b.rowid AS rid, b.*, cu.name AS customer_name, u.full_name AS created_by_name,
                (SELECT COUNT(*) FROM orders o WHERE o.import_batch_id = b.id AND o.status = 'completed') AS done_count,
                (SELECT COUNT(*) FROM orders o WHERE o.import_batch_id = b.id AND o.status IN ('shipping','completed','delivery_failed')) AS shipped_count,
                (SELECT COUNT(*) FROM orders o WHERE o.import_batch_id = b.id AND o.status = 'cancelled') AS cancelled_count
           FROM import_batches b LEFT JOIN customers cu ON cu.id = b.customer_id LEFT JOIN users u ON u.id = b.created_by
          ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY b.rowid DESC LIMIT ?`,
      )
      .bind(...binds, limit + 1)
      .all<any>()
  ).results;
  const page = rows.slice(0, limit);
  return c.json({
    items: page.map((r) => ({
      id: r.id, customerId: r.customer_id, customerName: r.customer_name, deliveryDate: r.delivery_date, source: r.source, status: r.status,
      orderCount: r.order_count, total: r.total, doneCount: r.done_count, shippedCount: r.shipped_count, cancelledCount: r.cancelled_count,
      createdAt: r.created_at, createdByName: r.created_by_name,
    })),
    nextCursor: rows.length > limit ? page[page.length - 1].rid : null,
  });
});

bulkBatchRoutes.get("/bulk-import/batches/:id", requirePerm("b2b.view"), async (c) => c.json(await loadBatch(c.env.DB, c.req.param("id"))));

bulkBatchRoutes.post("/bulk-import/batches/:id/cancel", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  return c.json(await cancelBatch(c, c.req.param("id"), b.reason));
});

// Sau khi chủ duyệt vượt hạn mức: giữ hàng cho cả lô
bulkBatchRoutes.post("/bulk-import/batches/:id/confirm", requirePerm("b2b.write"), async (c) => c.json(await confirmBatch(c, c.req.param("id"))));

// ---------- bảng nhớ ghép cột ----------
bulkBatchRoutes.get("/bulk-import/column-map", requirePerm("b2b.view"), async (c) => {
  const customerId = Number(c.req.query("customerId"));
  if (!customerId) throw new AppError(422, "validation_error", "Thiếu customerId");
  const db = c.env.DB;
  const { addresses } = await activeAddresses(db, customerId);
  const rows = (
    await db
      .prepare(
        `SELECT m.column_norm, m.column_label, m.address_id, a.label AS address_label, m.updated_at
           FROM customer_column_map m LEFT JOIN customer_addresses a ON a.id = m.address_id WHERE m.customer_id = ? ORDER BY m.column_norm`,
      )
      .bind(customerId)
      .all<any>()
  ).results;
  return c.json({
    addresses: addresses.map((a) => ({ id: a.id, label: a.label })),
    items: rows.map((r) => ({ columnNorm: r.column_norm, columnLabel: r.column_label ?? r.column_norm, addressId: r.address_id, addressLabel: r.address_label, skipped: r.address_id == null, updatedAt: r.updated_at })),
  });
});

const mapSchema = z.object({ customerId: z.number().int().positive(), column: z.string().trim().min(1).max(80), addressId: z.number().int().positive().nullable() });
bulkBatchRoutes.put("/bulk-import/column-map", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, mapSchema);
  const db = c.env.DB;
  const { addresses } = await activeAddresses(db, b.customerId);
  if (b.addressId != null && !addresses.some((a) => a.id === b.addressId)) throw new AppError(422, "address_not_found", "Địa chỉ giao không thuộc khách hàng");
  const norm = normName(b.column);
  if (!norm) throw new AppError(422, "validation_error", "Tên cột không hợp lệ");
  await db.batch([
    db
      .prepare(
        `INSERT INTO customer_column_map(customer_id, column_norm, address_id, column_label, updated_by) VALUES (?,?,?,?,?)
         ON CONFLICT(customer_id, column_norm) DO UPDATE SET address_id = excluded.address_id, column_label = excluded.column_label, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
      .bind(b.customerId, norm, b.addressId, b.column, c.get("user").id),
    auditStmt(c, { action: "column_map.set", entity: "customer", entityId: b.customerId, after: { column: norm, addressId: b.addressId } }),
  ]);
  return c.json({ ok: true, columnNorm: norm });
});

bulkBatchRoutes.delete("/bulk-import/column-map", requirePerm("b2b.write"), async (c) => {
  const b = z.object({ customerId: z.coerce.number().int().positive(), columnNorm: z.string().min(1).max(80) }).parse(c.req.query());
  const db = c.env.DB;
  const r = await db.prepare(`SELECT 1 FROM customer_column_map WHERE customer_id = ? AND column_norm = ?`).bind(b.customerId, b.columnNorm).first();
  if (!r) throw notFound("column_map_not_found", "Không có ghép cột này");
  await db.batch([
    db.prepare(`DELETE FROM customer_column_map WHERE customer_id = ? AND column_norm = ?`).bind(b.customerId, b.columnNorm),
    auditStmt(c, { action: "column_map.delete", entity: "customer", entityId: b.customerId, before: { column: b.columnNorm } }),
  ]);
  return c.json({ ok: true });
});

// ---------- N15: trùng đơn theo chi nhánh, file mẫu Excel, tải danh sách dòng lỗi ----------
bulkBatchRoutes.post("/bulk-import/duplicates", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ customerId: z.number().int().positive(), deliveryDate: z.string().regex(DATE_RE), addressIds: z.array(z.number().int().positive()).min(1).max(100) }));
  return c.json({ duplicates: await branchDuplicates(c.env.DB, b.customerId, b.deliveryDate, b.addressIds) });
});

const csvResponse = (name: string, rows: unknown[][]) =>
  new Response(toCsv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });

/** File mẫu: mỗi dòng một mặt hàng, mỗi chi nhánh một cột số lượng (tên cột = mã chi nhánh). */
bulkBatchRoutes.get("/bulk-import/template.csv", requirePerm("b2b.write"), async (c) => {
  const cid = Number(c.req.query("customerId")) || 0;
  const branches = cid ? (await activeAddresses(c.env.DB, cid)).addresses : [];
  const cols = branches.length ? branches.map((a: any) => a.code ?? a.label) : ["CN01", "CN02"];
  return csvResponse("mau-nhap-don-si.csv", [
    ["Tên hàng", "Đơn vị", ...cols, "Ghi chú"],
    ["Cà chua", "kg", ...cols.map((_: string, i: number) => (i === 0 ? 5 : 3)), "chín vừa"],
    ["Rau muống", "bó", ...cols.map(() => 10), ""],
  ]);
});

/** Danh sách dòng lỗi (số dòng + nội dung) để khách sửa rồi nhập lại. */
bulkBatchRoutes.post("/bulk-import/errors.csv", requirePerm("b2b.write"), async (c) => {
  const b = await parseBody(c, z.object({ errors: z.array(z.object({ row: z.number().int().min(1).max(100000), name: z.string().max(200).optional(), message: z.string().max(300) })).min(1).max(2000) }));
  return csvResponse("dong-loi-nhap-don.csv", [["Dòng", "Tên hàng", "Lỗi"], ...b.errors.map((e) => [e.row, e.name ?? "", e.message])]);
});
