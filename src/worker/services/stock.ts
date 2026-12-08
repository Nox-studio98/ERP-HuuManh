import { AppError } from "../lib/errors";
import { assertStmt } from "./guard";
import { getSettingInt } from "./settings";

import { NOT_IN_J, jarr } from "../lib/sql-in";
export interface LotAllocation {
  lotId: number;
  qtyMilli: number;
  unitCost: number;
  /** Phần xuất vượt tồn ghi vào lô âm (giá vốn tạm). moveStatements cập nhật giá tạm bình quân của lô âm. */
  deficit?: boolean;
}

interface LotRow {
  id: number;
  unit_cost: number;
  available: number;
  expires_at: string | null;
}

/**
 * EC-18: vị trí đang có phiếu kiểm kê bật "khoá lô" (nháp / chờ duyệt) thì các lô tại đó không được xuất bán / giữ tồn.
 * Dùng làm điều kiện SQL cho bảng lots đặt bí danh `l`.
 */
export const LOT_NOT_LOCKED_SQL = `NOT EXISTS (SELECT 1 FROM stock_docs cd WHERE cd.type = 'count' AND cd.lock_lots = 1
          AND cd.status IN ('draft','pending_approval') AND cd.location_id = l.location_id)`;

/** Số lượng "vô hạn" tượng trưng cho hàng Dịch vụ (không có tồn kho). */
export const SERVICE_AVAILABLE_MILLI = 1_000_000_000;

/** N5: mặt hàng loại Dịch vụ (kind='service') — không phân bổ lô, không tạo thẻ kho. */
export async function isService(db: D1Database, productId: number) {
  const r = await db.prepare(`SELECT 1 AS x FROM products WHERE id = ? AND kind = 'service'`).bind(productId).first();
  return !!r;
}

/**
 * Tồn khả dụng = tồn thực − đã giữ, chỉ tính lô active, chưa hết hạn, ở vị trí bán được (M1 quy tắc, M2-06).
 */
export async function availableQty(db: D1Database, productId: number, storeId: number, at = new Date().toISOString()) {
  // N5: hàng loại Dịch vụ không có tồn kho → luôn đủ để bán
  if (await isService(db, productId)) return SERVICE_AVAILABLE_MILLI;
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(l.qty_on_hand_milli - l.qty_reserved_milli), 0) AS q
         FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id = ? AND loc.store_id = ? AND loc.sellable = 1 AND l.status = 'active'
          AND (l.expires_at IS NULL OR l.expires_at > ?) AND ${LOT_NOT_LOCKED_SQL}`,
    )
    .bind(productId, storeId, at)
    .first<{ q: number }>();
  return r?.q ?? 0;
}

/**
 * Phân bổ FEFO (hết hạn trước xuất trước — M2-04). Lô hết hạn không bao giờ được chọn.
 * Chỉ ĐỌC; việc trừ kho thực hiện bằng deductStatements() trong một D1 batch.
 * Ràng buộc CHECK trên bảng lots là chốt chặn cuối cho bán đồng thời (EC-02):
 * nếu tồn đã đổi giữa lúc đọc và ghi, batch vi phạm CHECK và rollback toàn bộ.
 */
export async function allocateFefo(
  db: D1Database,
  productId: number,
  qtyMilli: number,
  storeId: number,
  at = new Date().toISOString(),
): Promise<LotAllocation[]> {
  if (qtyMilli <= 0) throw new AppError(422, "invalid_qty", "Số lượng phải lớn hơn 0");
  const { alloc, missingMilli } = await allocateFefoPartial(db, productId, qtyMilli, storeId, { at });
  if (missingMilli > 0) {
    throw new AppError(409, "insufficient_stock", "Không đủ tồn khả dụng", {
      productId,
      requestedMilli: qtyMilli,
      availableMilli: qtyMilli - missingMilli,
    });
  }
  return alloc;
}

/** Như allocateFefo nhưng không ném lỗi khi thiếu: trả phần phân bổ được + số còn thiếu. excludeLotIds: lô không được chọn. */
export async function allocateFefoPartial(
  db: D1Database,
  productId: number,
  qtyMilli: number,
  storeId: number,
  opts: { at?: string; excludeLotIds?: number[] } = {},
): Promise<{ alloc: LotAllocation[]; missingMilli: number }> {
  if (await isService(db, productId)) return { alloc: [], missingMilli: 0 };
  const at = opts.at ?? new Date().toISOString();
  const ex = opts.excludeLotIds ?? [];
  const { results } = await db
    .prepare(
      `SELECT l.id, l.unit_cost, (l.qty_on_hand_milli - l.qty_reserved_milli) AS available, l.expires_at
         FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id = ? AND loc.store_id = ? AND loc.sellable = 1 AND l.status = 'active'
          AND (l.expires_at IS NULL OR l.expires_at > ?)
          AND l.is_deficit = 0 AND l.qty_on_hand_milli - l.qty_reserved_milli > 0 AND ${LOT_NOT_LOCKED_SQL}
          ${ex.length ? `AND l.id ${NOT_IN_J}` : ""}
        ORDER BY (l.expires_at IS NULL), l.expires_at, l.received_at, l.id`,
    )
    .bind(productId, storeId, at, ...(ex.length ? [jarr(ex)] : []))
    .all<LotRow>();

  const alloc: LotAllocation[] = [];
  let remaining = qtyMilli;
  for (const lot of results) {
    if (remaining <= 0) break;
    const take = Math.min(lot.available, remaining);
    alloc.push({ lotId: lot.id, qtyMilli: take, unitCost: lot.unit_cost });
    remaining -= take;
  }
  return { alloc, missingMilli: Math.max(remaining, 0) };
}

export const allocationCost = (alloc: LotAllocation[]) =>
  alloc.reduce((s, a) => s + Math.round((a.unitCost * a.qtyMilli) / 1000), 0);

/**
 * Statement trừ kho + ghi thẻ kho cho một phân bổ. refId phải là id đã tồn tại (tạo chứng từ trước, rồi batch).
 * sign = -1 xuất (bán, hao hụt), +1 nhập lại (trả hàng).
 */
export function moveStatements(
  db: D1Database,
  productId: number,
  alloc: LotAllocation[],
  sign: 1 | -1,
  moveType: string,
  refType: string,
  refId: number,
  userId: number,
): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [];
  for (const a of alloc) {
    // Lô âm: giá tạm của lô = bình quân gia quyền của phần đang âm (tính lúc ghi, đúng cả khi bán đồng thời)
    if (a.deficit && sign === -1) stmts.push(deficitCostStmt(db, a.lotId, a.qtyMilli, a.unitCost));
    stmts.push(
      db.prepare(`UPDATE lots SET qty_on_hand_milli = qty_on_hand_milli + ? WHERE id = ?`).bind(sign * a.qtyMilli, a.lotId),
      db
        .prepare(
          `INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, user_id)
           VALUES (?,?,?,?,?,?,?,?)`,
        )
        .bind(a.lotId, productId, sign * a.qtyMilli, a.unitCost, moveType, refType, refId, userId),
    );
  }
  return stmts;
}

/** Giữ tồn cho đơn online/B2B chưa giao (M2-06). CHECK reserved<=on_hand chặn giữ vượt tồn. */
export function reserveStatements(db: D1Database, alloc: LotAllocation[], sign: 1 | -1) {
  return alloc.map((a) =>
    db.prepare(`UPDATE lots SET qty_reserved_milli = qty_reserved_milli + ? WHERE id = ?`).bind(sign * a.qtyMilli, a.lotId),
  );
}

// ============================================================================================
// Bán khi hết tồn (tồn âm) — docs/BAN-AM.md
// ============================================================================================

/** received_at cố định của lô âm: không bao giờ được coi là "lô nhập gần nhất" (giá nhập gần nhất, gợi ý giá...). */
export const DEFICIT_RECEIVED_AT = "2000-01-01T00:00:00.000Z";

/** Cài đặt stock.allow_negative: 1 (mặc định) = cho bán / giao khi hết tồn, phần thiếu ghi tồn âm. */
export const allowNegativeStock = async (db: D1Database) => (await getSettingInt(db, "stock.allow_negative", 1)) === 1;

interface DeficitLot {
  id: number;
  qty_on_hand_milli: number;
  unit_cost: number;
}

/**
 * Lô âm của mặt hàng tại cửa hàng (một lô cho mỗi cửa hàng, đặt ở vị trí bán được: vị trí mặc định của hàng nếu bán được,
 * không thì vị trí bán được đầu tiên). create = true: chưa có thì tạo lô rỗng (INSERT OR IGNORE theo mã lô cố định —
 * hai yêu cầu đồng thời không tạo trùng). Lô rỗng tạo ngoài batch là vô hại: tồn 0, không có thẻ kho.
 */
export async function deficitLotFor(db: D1Database, productId: number, storeId: number, create: boolean): Promise<DeficitLot | null> {
  const find = () =>
    db
      .prepare(
        `SELECT l.id, l.qty_on_hand_milli, l.unit_cost FROM lots l JOIN locations loc ON loc.id = l.location_id
          WHERE l.product_id = ? AND loc.store_id = ? AND l.is_deficit = 1 ORDER BY l.id LIMIT 1`,
      )
      .bind(productId, storeId)
      .first<DeficitLot>();
  const found = await find();
  if (found || !create) return found ?? null;
  const loc = await db
    .prepare(
      `SELECT loc.id FROM locations loc LEFT JOIN products p ON p.id = ?
        WHERE loc.store_id = ? AND loc.sellable = 1 ORDER BY (loc.id IS p.default_location_id) DESC, loc.id LIMIT 1`,
    )
    .bind(productId, storeId)
    .first<{ id: number }>();
  if (!loc) return null;
  await db
    .prepare(
      `INSERT OR IGNORE INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli, is_deficit)
       VALUES (?,?,?,?,0,0,0,1)`,
    )
    .bind(`AM-P${productId}-L${loc.id}`, productId, loc.id, DEFICIT_RECEIVED_AT)
    .run();
  return (await find()) ?? null;
}

/** Giá vốn tạm cho phần bán âm: bình quân gia quyền các lô bán được còn tồn; chưa có → giá nhập gần nhất (lô thường); không có gì → 0. */
export async function provisionalCost(db: D1Database, productId: number): Promise<number> {
  const avg = await db
    .prepare(
      `SELECT CASE WHEN SUM(l.qty_on_hand_milli) > 0
                   THEN CAST(ROUND(1.0 * SUM(l.unit_cost * l.qty_on_hand_milli) / SUM(l.qty_on_hand_milli)) AS INTEGER) END AS c
         FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id = ? AND l.is_deficit = 0 AND l.status = 'active' AND loc.sellable = 1 AND l.qty_on_hand_milli > 0`,
    )
    .bind(productId)
    .first<{ c: number | null }>();
  if (avg?.c != null) return avg.c;
  const last = await db
    .prepare(`SELECT unit_cost FROM lots WHERE product_id = ? AND is_deficit = 0 ORDER BY received_at DESC, id DESC LIMIT 1`)
    .bind(productId)
    .first<{ unit_cost: number }>();
  return last?.unit_cost ?? 0;
}

/**
 * Phân bổ cho XUẤT BÁN / GIAO HÀNG (POS, đổi hàng, giao đơn sỉ, giao đơn online, nhận hàng đặt trước):
 * FEFO các lô thật trước; thiếu thì lấy phần dương (hàng trả lại) của lô âm, rồi — nếu stock.allow_negative bật —
 * ghi phần còn thiếu vào lô âm với giá vốn tạm. Tắt (hoặc cửa hàng không có vị trí bán được) → 409 insufficient_stock như cũ.
 * KHÔNG dùng cho giữ hàng (lô âm không giữ hàng), kiểm kê, chuyển kho, trả NCC, đóng giỏ quà.
 * Có thể tạo lô âm rỗng (xem deficitLotFor); ngoài ra chỉ đọc như allocateFefo.
 */
export async function allocateForSale(
  db: D1Database,
  productId: number,
  qtyMilli: number,
  storeId: number,
  opts: { at?: string; allowDeficit?: boolean } = {},
): Promise<LotAllocation[]> {
  if (qtyMilli <= 0) throw new AppError(422, "invalid_qty", "Số lượng phải lớn hơn 0");
  const { alloc, missingMilli } = await allocateFefoPartial(db, productId, qtyMilli, storeId, { at: opts.at });
  let missing = missingMilli;
  if (missing > 0) {
    const allow = opts.allowDeficit ?? (await allowNegativeStock(db));
    const d = await deficitLotFor(db, productId, storeId, allow);
    if (d && d.qty_on_hand_milli > 0) {
      const take = Math.min(d.qty_on_hand_milli, missing);
      alloc.push({ lotId: d.id, qtyMilli: take, unitCost: d.unit_cost });
      missing -= take;
    }
    if (missing > 0 && allow && d) {
      alloc.push({ lotId: d.id, qtyMilli: missing, unitCost: await provisionalCost(db, productId), deficit: true });
      missing = 0;
    }
  }
  if (missing > 0) {
    const p = await db.prepare(`SELECT name FROM products WHERE id = ?`).bind(productId).first<{ name: string }>();
    throw new AppError(409, "insufficient_stock", "Không đủ tồn khả dụng", {
      productId,
      productName: p?.name ?? null,
      requestedMilli: qtyMilli,
      availableMilli: qtyMilli - missing,
    });
  }
  return alloc;
}

/** Cập nhật giá tạm bình quân của lô âm trước khi trừ thêm (đặt TRƯỚC câu trừ tồn trong batch). */
function deficitCostStmt(db: D1Database, lotId: number, qtyMilli: number, unitCost: number) {
  return db
    .prepare(
      `UPDATE lots SET unit_cost = CASE WHEN qty_on_hand_milli >= 0 THEN ?1
              ELSE CAST(ROUND((1.0 * (-qty_on_hand_milli) * unit_cost + 1.0 * ?2 * ?1) / ((-qty_on_hand_milli) + ?2)) AS INTEGER) END
        WHERE id = ?3 AND is_deficit = 1`,
    )
    .bind(unitCost, qtyMilli, lotId);
}

/** Tham chiếu lô nguồn trong batch: id đã biết, hoặc lô vừa INSERT trong cùng batch (tìm theo mã lô tạm). */
export type LotRef = { id: number } | { tmpCode: string };

/**
 * Bù lô âm khi có hàng vào một lô thường (nhập hàng, nhận đơn đặt NCC, nhận chuyển kho, trả hàng tạo lô mới, đóng giỏ quà,
 * kiểm kê / điều chỉnh tăng): chuyển min(qty vào, phần âm) từ lô vào sang (các) lô âm của mặt hàng tại cùng cửa hàng —
 * cặp thẻ kho 'deficit_settle' — và ghi deficit_settlements (chênh lệch giá thật − giá tạm vào giá vốn).
 * Chỉ khi lô vào ở vị trí BÁN ĐƯỢC. Đọc lô âm lúc lập kế hoạch; assertStmt chặn khi phần âm đã nhỏ đi hoặc giá tạm đã đổi
 * (trả hàng / bán âm đồng thời) → batch rollback 409 state_changed, làm lại là đúng. Trả stmts rỗng nếu không có gì để bù.
 * Đặt các câu này SAU câu tạo/cộng tồn lô nguồn và TRƯỚC câu đổi mã lô tạm (nếu dùng tmpCode).
 */
export async function settleDeficitStatements(
  db: D1Database,
  p: {
    productId: number; locationId: number; source: LotRef; qtyMilli: number; unitCost: number; refType: string; refId: number; userId: number | null;
    /** Phần đã lên kế hoạch bù trong CÙNG batch (lô âm id → milli), để nhiều dòng cùng mặt hàng không bù trùng. Hàm tự cộng thêm. */
    planned?: Map<number, number>;
  },
): Promise<{ stmts: D1PreparedStatement[]; settledMilli: number; cogsDiff: number }> {
  const none = { stmts: [] as D1PreparedStatement[], settledMilli: 0, cogsDiff: 0 };
  if (p.qtyMilli <= 0) return none;
  const loc = await db.prepare(`SELECT store_id, sellable FROM locations WHERE id = ?`).bind(p.locationId).first<{ store_id: number; sellable: number }>();
  if (!loc || !loc.sellable) return none;
  const { results: defs } = await db
    .prepare(
      `SELECT l.id, l.qty_on_hand_milli, l.unit_cost FROM lots l JOIN locations loc ON loc.id = l.location_id
        WHERE l.product_id = ? AND loc.store_id = ? AND l.is_deficit = 1 AND l.qty_on_hand_milli < 0 ORDER BY l.id`,
    )
    .bind(p.productId, loc.store_id)
    .all<DeficitLot>();
  if (!defs.length) return none;
  const src = "id" in p.source ? { sql: "?", bind: [p.source.id] as unknown[] } : { sql: "(SELECT id FROM lots WHERE lot_code = ?)", bind: [p.source.tmpCode] as unknown[] };
  const stmts: D1PreparedStatement[] = [];
  let left = p.qtyMilli;
  let settled = 0;
  let cogsDiff = 0;
  for (const d of defs) {
    if (left <= 0) break;
    const before = p.planned?.get(d.id) ?? 0;
    const s = Math.min(left, -d.qty_on_hand_milli - before);
    if (s <= 0) continue;
    p.planned?.set(d.id, before + s);
    const diff = Math.round(((p.unitCost - d.unit_cost) * s) / 1000);
    stmts.push(
      assertStmt(db, "stock.deficit_settle", `SELECT qty_on_hand_milli <= ? AND unit_cost = ? AND is_deficit = 1 FROM lots WHERE id = ?`, [-s, d.unit_cost, d.id]),
      db.prepare(`UPDATE lots SET qty_on_hand_milli = qty_on_hand_milli - ? WHERE id = ${src.sql}`).bind(s, ...src.bind),
      db
        .prepare(
          `INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, user_id)
           VALUES (${src.sql},?,?,?,'deficit_settle',?,?,?)`,
        )
        .bind(...src.bind, p.productId, -s, p.unitCost, p.refType, p.refId, p.userId),
      db.prepare(`UPDATE lots SET qty_on_hand_milli = qty_on_hand_milli + ? WHERE id = ?`).bind(s, d.id),
      db
        .prepare(
          `INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, user_id)
           VALUES (?,?,?,?,'deficit_settle',?,?,?)`,
        )
        .bind(d.id, p.productId, s, d.unit_cost, p.refType, p.refId, p.userId),
      db
        .prepare(
          `INSERT INTO deficit_settlements(product_id, deficit_lot_id, source_lot_id, qty_milli, provisional_cost, actual_cost, cogs_diff, ref_type, ref_id, created_by)
           VALUES (?,?,${src.sql},?,?,?,?,?,?,?)`,
        )
        .bind(p.productId, d.id, ...src.bind, s, d.unit_cost, p.unitCost, diff, p.refType, p.refId, p.userId),
    );
    left -= s;
    settled += s;
    cogsDiff += diff;
  }
  return { stmts, settledMilli: settled, cogsDiff };
}
