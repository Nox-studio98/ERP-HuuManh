import { z } from "zod";
import { AppError } from "../lib/errors";
import { vnDate } from "../lib/time";
import { DEBT_CTE } from "./customer-query";
import { sysAuditStmt } from "./sysaudit";

import { IN_J, jarr } from "../lib/sql-in";
/**
 * Nhóm khách tự động (N3). Mỗi khách thuộc ĐÚNG MỘT nhóm (customers.customer_group_id); nhóm quyết định bảng giá.
 * Điều kiện = danh sách điều kiện AND, dạng JSON: {"all":[{"field":"spend","op":"gte","value":5000000}],"windowDays":90}.
 * Thành viên có ba trạng thái: đủ điều kiện (đang trong nhóm theo điều kiện), ghim tay (customers.group_locked = 1: không bị
 * cron chuyển đi), loại khỏi điều kiện (customer_group_exclusions: không bao giờ tự thêm lại).
 */
export const FIELDS = {
  spend: { label: "Tổng bán (trừ trả)", kind: "money" },
  orders_count: { label: "Số lần mua", kind: "int" },
  debt: { label: "Công nợ hiện tại", kind: "money" },
  points: { label: "Điểm tích luỹ", kind: "int" },
  age: { label: "Tuổi", kind: "int" },
  birth_month: { label: "Tháng sinh", kind: "month" },
  gender: { label: "Giới tính", kind: "enum" },
  area: { label: "Khu vực", kind: "text" },
  last_purchase_days: { label: "Số ngày kể từ lần mua gần nhất", kind: "int" },
} as const;
export type RuleField = keyof typeof FIELDS;
const OPS = { gte: ">=", lte: "<=", gt: ">", lt: "<", eq: "=", neq: "<>" } as const;

const cond = z.object({
  field: z.enum(Object.keys(FIELDS) as [RuleField, ...RuleField[]]),
  op: z.enum(Object.keys(OPS) as [keyof typeof OPS, ...(keyof typeof OPS)[]]),
  value: z.union([z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000), z.string().trim().min(1).max(60)]),
});
export const ruleSchema = z.object({ all: z.array(cond).min(1).max(8), windowDays: z.number().int().min(1).max(3650).optional() });
export type Rule = z.infer<typeof ruleSchema>;

export function parseRule(json: string | null | undefined): Rule | null {
  if (!json) return null;
  try {
    const r = ruleSchema.safeParse(JSON.parse(json));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Kiểm tra kiểu giá trị từng điều kiện (số cho field số, chuỗi cho gender/area, tháng 1-12, giới tính hợp lệ). */
export function validateRule(rule: Rule) {
  const seen = new Set<string>();
  for (const c of rule.all) {
    const kind = FIELDS[c.field].kind;
    const bad = (m: string) => { throw new AppError(422, "invalid_rule", `Điều kiện "${FIELDS[c.field].label}": ${m}`); };
    if (kind === "enum") {
      if (c.op !== "eq" && c.op !== "neq") bad("chỉ dùng = hoặc ≠");
      if (!["male", "female", "other"].includes(String(c.value))) bad("giá trị phải là male, female hoặc other");
    } else if (kind === "text") {
      if (c.op !== "eq" && c.op !== "neq") bad("chỉ dùng = hoặc ≠");
      if (typeof c.value !== "string") bad("giá trị phải là chữ");
    } else {
      if (typeof c.value !== "number") bad("giá trị phải là số");
      if (kind === "month" && ((c.value as number) < 1 || (c.value as number) > 12)) bad("tháng từ 1 đến 12");
      if (kind !== "money" && (c.value as number) < 0) bad("không được âm");
    }
    const key = `${c.field}:${c.op}`;
    if (seen.has(key)) bad("bị lặp");
    seen.add(key);
  }
  if (rule.windowDays && !rule.all.some((c) => c.field === "spend" || c.field === "orders_count")) throw new AppError(422, "invalid_rule", "Khung thời gian chỉ áp cho điều kiện Tổng bán hoặc Số lần mua");
}

/** Mẫu gợi ý nhanh (KiotViet: "gợi ý nhanh") — giao diện đếm số khách trước khi tạo. */
export const RULE_TEMPLATES: { key: string; name: string; appliesTo: "retail" | "b2b" | "all"; rule: Rule; updateMode: "add_only" | "add_remove" }[] = [
  { key: "than_thiet", name: "Khách thân thiết", appliesTo: "all", updateMode: "add_remove", rule: { all: [{ field: "spend", op: "gte", value: 2_000_000 }, { field: "orders_count", op: "gte", value: 5 }], windowDays: 180 } },
  { key: "vip", name: "VIP chi tiêu cao", appliesTo: "all", updateMode: "add_remove", rule: { all: [{ field: "spend", op: "gte", value: 10_000_000 }], windowDays: 365 } },
  { key: "sinh_nhat_thang", name: "Sinh nhật tháng này", appliesTo: "all", updateMode: "add_remove", rule: { all: [{ field: "birth_month", op: "eq", value: Number(vnDate().slice(5, 7)) }] } },
  { key: "lau_khong_mua", name: "Lâu không mua (60 ngày)", appliesTo: "all", updateMode: "add_remove", rule: { all: [{ field: "last_purchase_days", op: "gte", value: 60 }] } },
  { key: "no_qua_han", name: "Đang có nợ", appliesTo: "all", updateMode: "add_remove", rule: { all: [{ field: "debt", op: "gt", value: 0 }] } },
];

/**
 * Câu SQL chọn id khách đủ điều kiện (đang hoạt động, chưa gộp/ẩn danh, đúng loại áp dụng).
 * `extra` nối thêm điều kiện (vd. loại trừ), binds tương ứng theo thứ tự. Mọi bind dùng `?` ẩn danh sau `?1` của CTE công nợ.
 */
export function eligibleSql(rule: Rule, appliesTo: "all" | "retail" | "b2b", today = vnDate(), now = new Date(), onlyCustomerId?: number) {
  // Chỉ xét MỘT khách (xếp nhóm ngay sau đơn): giới hạn trong CTE (số nguyên đã kiểm, nhúng thẳng) để không quét cả sổ đơn.
  if (onlyCustomerId !== undefined && !Number.isInteger(onlyCustomerId)) throw new Error("onlyCustomerId phải là số nguyên");
  const only = onlyCustomerId !== undefined ? ` AND customer_id = ${onlyCustomerId}` : "";
  const needDebt = rule.all.some((c) => c.field === "debt");
  const since = rule.windowDays ? new Date(now.getTime() - rule.windowDays * 86400_000).toISOString() : null;
  const ctes: string[] = [];
  const binds: unknown[] = [];
  if (needDebt) binds.push(today);
  ctes.push(
    `spw AS (SELECT customer_id AS cid, SUM(CASE WHEN kind = 'sale' THEN total ELSE -total END) AS spend, SUM(CASE WHEN kind = 'sale' THEN 1 ELSE 0 END) AS n
               FROM orders WHERE status = 'completed' AND customer_id IS NOT NULL${only}${since ? " AND created_at >= ?" : ""} GROUP BY customer_id)`,
  );
  if (since) binds.push(since);
  ctes.push(`lp AS (SELECT customer_id AS cid, MAX(created_at) AS last_at FROM orders WHERE status = 'completed' AND kind = 'sale' AND customer_id IS NOT NULL${only} GROUP BY customer_id)`);
  const colOf: Record<RuleField, string> = {
    spend: "COALESCE(spw.spend, 0)",
    orders_count: "COALESCE(spw.n, 0)",
    debt: "COALESCE(d.balance, 0)",
    points: "cu.points",
    // tuổi: chỉ khi có đủ năm sinh (YYYY-MM-DD); thiếu năm → NULL → không khớp
    age: "(CASE WHEN length(cu.birthday) = 10 THEN CAST(substr(?, 1, 4) AS INTEGER) - CAST(substr(cu.birthday, 1, 4) AS INTEGER) END)",
    birth_month: "(CASE WHEN cu.birthday IS NOT NULL THEN CAST(substr(cu.birthday, length(cu.birthday) - 4, 2) AS INTEGER) END)",
    gender: "cu.gender",
    area: "cu.area",
    last_purchase_days: "(CASE WHEN lp.last_at IS NOT NULL THEN CAST(julianday(?) - julianday(substr(lp.last_at, 1, 10)) AS INTEGER) END)",
  };
  const where: string[] = ["cu.active = 1", "cu.merged_into IS NULL", "cu.anonymized_at IS NULL"];
  const whereBinds: unknown[] = [];
  if (onlyCustomerId !== undefined) where.push(`cu.id = ${onlyCustomerId}`);
  // PR 4b: không còn lọc theo loại lẻ/sỉ. Thay vào đó nhóm tự động KHÔNG kéo khách đang ở nhóm thủ công có bảng giá sỉ
  // (giá sỉ do nhóm quyết định — kéo đi sẽ đổi giá của khách). `appliesTo` chỉ còn là nhãn cũ; 'b2b' vẫn không chạy tự động.
  void appliesTo;
  where.push(`NOT EXISTS (SELECT 1 FROM customer_groups wg WHERE wg.id = cu.customer_group_id AND wg.update_mode = 'manual' AND ${WHOLESALE_GROUP_SQL("wg.id")})`);
  for (const c of rule.all) {
    if (c.field === "age") whereBinds.push(today);
    if (c.field === "last_purchase_days") whereBinds.push(today);
    where.push(`${colOf[c.field]} ${OPS[c.op]} ?`);
    whereBinds.push(c.value);
  }
  const head = needDebt ? `${DEBT_CTE}, ${ctes.join(", ")}` : `WITH ${ctes.join(", ")}`;
  const sql = `${head} SELECT cu.id AS id FROM customers cu LEFT JOIN spw ON spw.cid = cu.id LEFT JOIN lp ON lp.cid = cu.id${needDebt ? " LEFT JOIN dbt d ON d.cid = cu.id" : ""} WHERE ${where.join(" AND ")}`;
  // Thứ tự bind phải khớp thứ tự `?` trong SQL: CTE công nợ (?1) → mốc cửa sổ spw → các điều kiện WHERE (age/last_purchase_days thêm mốc ngày ngay trước giá trị)
  // Lưu ý: điều kiện age/last_purchase_days có hai dấu ? (mốc ngày rồi giá trị) — whereBinds đã xếp đúng thứ tự đó.
  return { sql, binds: [...binds, ...whereBinds] };
}

export async function countEligible(db: D1Database, rule: Rule, appliesTo: "all" | "retail" | "b2b") {
  const q = eligibleSql(rule, appliesTo);
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM (${q.sql})`).bind(...q.binds).first<{ n: number }>();
  return n?.n ?? 0;
}

export async function eligibleIds(db: D1Database, rule: Rule, appliesTo: "all" | "retail" | "b2b") {
  const q = eligibleSql(rule, appliesTo);
  return (await db.prepare(q.sql).bind(...q.binds).all<{ id: number }>()).results.map((r) => r.id);
}

// ---------------------------------------------------------------- chạy tự động
/** Nhóm "mặc định" để đưa khách về khi không còn đủ điều kiện (code 'le', mọi khách — PR 4b). Null nếu không có. */
export async function fallbackGroupId(db: D1Database): Promise<number | null> {
  const g = await db.prepare(`SELECT id FROM customer_groups WHERE code = 'le' ORDER BY id LIMIT 1`).first<{ id: number }>();
  return g?.id ?? null;
}

/** Khách đang ở nhóm tự động khác có ưu tiên cao hơn (hoặc bằng, khớp trước) thì giữ — dùng chung cho cron và xếp tức thì. */
function holdsAgainst(cur: { gid: number | null; gprio: number | null; gmode: string | null }, g: { priority: number }) {
  return !!(cur.gid && cur.gmode && cur.gmode !== "manual" && (cur.gprio ?? 0) >= g.priority);
}

interface GroupRow { id: number; code: string; name: string; applies_to: "all" | "retail" | "b2b"; auto_rule_json: string | null; update_mode: "manual" | "add_only" | "add_remove"; priority: number }

/**
 * Chạy MỘT nhóm: thêm khách đủ điều kiện (trừ ghim ở nhóm khác, loại khỏi điều kiện) và, với add_remove, đưa khách đã trong nhóm
 * (không ghim) mà không còn đủ điều kiện về nhóm mặc định. Khi nhiều nhóm tự động cùng khớp một khách, nhóm priority lớn hơn thắng
 * (khách đã ở nhóm ưu tiên cao hơn thì không bị kéo xuống). Mỗi lần chuyển: UPDATE (có guard group cũ) + audit (nhóm cũ → mới), chia lô 40 khách / batch.
 * Chỉ áp từ đơn mới (không đụng đơn đã tạo). Trả về số khách thêm / bỏ.
 */
export async function runGroup(db: D1Database, g: GroupRow): Promise<{ added: number; removed: number }> {
  const rule = parseRule(g.auto_rule_json);
  if (!rule || g.update_mode === "manual") return { added: 0, removed: 0 };
  if (g.applies_to === "b2b") return { added: 0, removed: 0 }; // sỉ chỉ dùng bảng giá, không tự động (KH3)
  const ids = new Set(await eligibleIds(db, rule, g.applies_to));
  const moves: { id: number; from: number | null; to: number; why: string }[] = [];

  // thêm
  if (ids.size) {
    const idList = [...ids];
    for (let i = 0; i < idList.length; i += 400) {
      const chunk = idList.slice(i, i + 400);
      const rows = (
        await db
          .prepare(
            `SELECT cu.id, cu.customer_group_id AS gid, cg.priority AS gprio, cg.update_mode AS gmode
               FROM customers cu LEFT JOIN customer_groups cg ON cg.id = cu.customer_group_id
              WHERE cu.id ${IN_J} AND cu.group_locked = 0
                AND NOT EXISTS (SELECT 1 FROM customer_group_exclusions e WHERE e.group_id = ? AND e.customer_id = cu.id)`,
          )
          .bind(jarr(chunk), g.id)
          .all<{ id: number; gid: number | null; gprio: number | null; gmode: string | null }>()
      ).results;
      for (const r of rows) {
        if (r.gid === g.id) continue;
        if (holdsAgainst(r, g)) continue; // đang ở nhóm tự động khác ưu tiên cao hơn (hoặc bằng, khớp trước) → giữ
        moves.push({ id: r.id, from: r.gid, to: g.id, why: `Đủ điều kiện nhóm "${g.name}"` });
      }
    }
  }
  // bỏ
  if (g.update_mode === "add_remove") {
    const members = (
      await db.prepare(`SELECT id FROM customers WHERE customer_group_id = ? AND group_locked = 0 AND active = 1 AND merged_into IS NULL`).bind(g.id).all<{ id: number }>()
    ).results;
    const fb = await fallbackGroupId(db);
    for (const m of members) {
      if (ids.has(m.id)) continue;
      if (fb && fb !== g.id) moves.push({ id: m.id, from: g.id, to: fb, why: `Không còn đủ điều kiện nhóm "${g.name}"` });
    }
  }
  await applyMoves(db, moves);
  await db.prepare(`UPDATE customer_groups SET last_auto_run_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), last_auto_reason = 'cron hằng đêm / chạy ngay' WHERE id = ?`).bind(g.id).run();
  return { added: moves.filter((m) => m.to === g.id).length, removed: moves.filter((m) => m.from === g.id).length };
}

async function applyMoves(db: D1Database, moves: { id: number; from: number | null; to: number; why: string }[]) {
  for (let i = 0; i < moves.length; i += 40) {
    const chunk = moves.slice(i, i + 40);
    await db.batch(
      chunk.flatMap((m) => [
        // guard: chỉ đổi khi nhóm hiện tại vẫn như lúc tính (tránh ghi đè khi người dùng vừa đổi tay)
        db.prepare(`UPDATE customers SET customer_group_id = ?, version = version + 1 WHERE id = ? AND group_locked = 0 AND COALESCE(customer_group_id, 0) = COALESCE(?, 0)`).bind(m.to, m.id, m.from),
        sysAuditStmt(db, { action: "customer.group_auto", entity: "customer", entityId: m.id, before: { customerGroupId: m.from }, after: { customerGroupId: m.to }, reason: m.why }),
      ]),
    );
  }
}

async function autoGroups(db: D1Database) {
  return (
    await db
      .prepare(`SELECT id, code, name, applies_to, auto_rule_json, update_mode, priority FROM customer_groups WHERE update_mode <> 'manual' AND auto_rule_json IS NOT NULL ORDER BY priority ASC, id ASC`)
      .all<GroupRow>()
  ).results;
}

/** Chạy mọi nhóm tự động theo thứ tự ưu tiên tăng dần (nhóm ưu tiên cao chạy sau cùng nên giữ khách). Gọi từ cron hằng ngày. */
export async function runAllGroups(db: D1Database) {
  const groups = await autoGroups(db);
  let added = 0, removed = 0;
  for (const g of groups) {
    const r = await runGroup(db, g);
    added += r.added;
    removed += r.removed;
  }
  return { groups: groups.length, added, removed };
}

export { applyMoves };

// ---------------------------------------------------------------- xếp lại NGAY cho một khách
/**
 * Xếp lại nhóm cho ĐÚNG MỘT khách, cùng luật với `runGroup` (cùng `eligibleSql`, `holdsAgainst`, `fallbackGroupId`): duyệt nhóm tự động theo
 * priority tăng dần như cron, tôn trọng update_mode / group_locked / loại trừ / applies_to / windowDays. Kết quả cuối giống cron cho cùng dữ liệu;
 * chỉ ghi MỘT lần chuyển (một audit, guard nhóm hiện tại). Chỉ áp cho đơn lập SAU đó. Trả về nhóm mới hoặc null nếu không đổi.
 */
export async function regroupCustomer(db: D1Database, customerId: number, reason: string, groups?: GroupRow[]): Promise<{ from: number | null; to: number } | null> {
  const cu = await db
    .prepare(`SELECT cu.id, cu.customer_group_id AS gid FROM customers cu WHERE cu.id = ? AND cu.group_locked = 0 AND cu.active = 1 AND cu.merged_into IS NULL AND cu.anonymized_at IS NULL`)
    .bind(customerId)
    .first<{ id: number; gid: number | null }>();
  if (!cu) return null;
  const list = (groups ?? (await autoGroups(db))).filter((g) => g.applies_to !== "b2b");
  if (!list.length) return null;
  const meta = new Map((await db.prepare(`SELECT id, priority, update_mode FROM customer_groups`).all<{ id: number; priority: number; update_mode: string }>()).results.map((r) => [r.id, r]));
  const excluded = new Set((await db.prepare(`SELECT group_id FROM customer_group_exclusions WHERE customer_id = ?`).bind(customerId).all<{ group_id: number }>()).results.map((r) => r.group_id));
  let cur = cu.gid;
  for (const g of list) {
    const rule = parseRule(g.auto_rule_json);
    if (!rule) continue;
    const q = eligibleSql(rule, g.applies_to, vnDate(), new Date(), customerId);
    const eligible = !!(await db.prepare(q.sql).bind(...q.binds).first());
    const curMeta = cur ? meta.get(cur) : undefined;
    if (eligible) {
      if (cur !== g.id && !excluded.has(g.id) && !holdsAgainst({ gid: cur, gprio: curMeta?.priority ?? null, gmode: curMeta?.update_mode ?? null }, g)) cur = g.id;
    } else if (g.update_mode === "add_remove" && cur === g.id) {
      const fb = await fallbackGroupId(db);
      if (fb && fb !== g.id) cur = fb;
    }
  }
  if (cur === cu.gid || cur === null) return null;
  const gname = list.find((g) => g.id === cur)?.name;
  const why = `${reason}${gname ? ` — vào nhóm "${gname}"` : ""}`;
  const r = await db.batch([
    db.prepare(`UPDATE customers SET customer_group_id = ?, version = version + 1 WHERE id = ? AND group_locked = 0 AND COALESCE(customer_group_id, 0) = COALESCE(?, 0)`).bind(cur, customerId, cu.gid),
    sysAuditStmt(db, { action: "customer.group_auto", entity: "customer", entityId: customerId, before: { customerGroupId: cu.gid }, after: { customerGroupId: cur }, reason: why, actor: "system" }),
    db.prepare(`UPDATE customer_groups SET last_auto_run_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), last_auto_reason = ? WHERE id IN (?, ?)`).bind(reason, cur, cu.gid ?? cur),
  ]);
  return r[0].meta.changes ? { from: cu.gid, to: cur } : null;
}

const MAX_ATTEMPTS = 5;
/**
 * Xử lý hàng đợi `customer_regroup_queue` (trigger ghi cùng giao dịch với đơn/nợ/điểm). Gọi SAU khi request ghi xong (waitUntil) và từ cron 5 phút.
 * Lỗi một khách chỉ được log + tăng attempts (tối đa 5), không bao giờ ném ra — không ảnh hưởng đơn đã ghi.
 */
export async function drainRegroupQueue(db: D1Database, limit = 50): Promise<{ done: number; moved: number; failed: number }> {
  const out = { done: 0, moved: 0, failed: 0 };
  try {
    const rows = (
      await db.prepare(`SELECT customer_id, reason, ver FROM customer_regroup_queue WHERE attempts < ? ORDER BY queued_at LIMIT ?`).bind(MAX_ATTEMPTS, limit).all<{ customer_id: number; reason: string; ver: number }>()
    ).results;
    if (!rows.length) return out;
    const groups = await autoGroups(db);
    for (const r of rows) {
      try {
        if (groups.length && (await regroupCustomer(db, r.customer_id, r.reason, groups))) out.moved++;
        // xoá chỉ khi chưa có sự kiện mới (ver không đổi) — sự kiện mới hơn sẽ được xử lý ở lượt sau
        await db.prepare(`DELETE FROM customer_regroup_queue WHERE customer_id = ? AND ver = ?`).bind(r.customer_id, r.ver).run();
        out.done++;
      } catch (e) {
        out.failed++;
        const msg = String((e as Error)?.message).slice(0, 200);
        console.error(JSON.stringify({ level: "error", msg: "customer_regroup", customerId: r.customer_id, err: msg }));
        await db.prepare(`UPDATE customer_regroup_queue SET attempts = attempts + 1, last_error = ? WHERE customer_id = ?`).bind(msg, r.customer_id).run().catch(() => {});
      }
    }
  } catch (e) {
    console.error(JSON.stringify({ level: "error", msg: "customer_regroup_queue", err: String((e as Error)?.message).slice(0, 200) }));
  }
  return out;
}

/** Nhóm phải tồn tại. PR 4b: nhóm KHÔNG còn giới hạn theo loại lẻ/sỉ — mọi khách vào được mọi nhóm (nhóm quyết định bảng giá). */
export async function assertGroupExists(db: D1Database, groupId: number) {
  const g = await db.prepare(`SELECT id FROM customer_groups WHERE id = ?`).bind(groupId).first<{ id: number }>();
  if (!g) throw new AppError(422, "invalid_group", "Nhóm khách hàng không tồn tại");
}

/**
 * Điều kiện SQL: nhóm `gid` là "nhóm giá sỉ" = có bảng giá nhóm đang bật cho kênh sỉ (channel 'b2b'). Đây là thứ quyết định khách
 * được đặt theo giá sỉ (thay cho cột `customers.type` cũ): website (`b2bStatus`), nhóm mặc định của khách mới có MST/chi nhánh…
 */
export const WHOLESALE_GROUP_SQL = (gid: string) =>
  `EXISTS (SELECT 1 FROM price_lists wpl WHERE wpl.customer_group_id = ${gid} AND wpl.customer_id IS NULL AND wpl.channel = 'b2b' AND wpl.active = 1)`;

export async function isWholesaleGroup(db: D1Database, groupId: number | null | undefined): Promise<boolean> {
  if (!groupId) return false;
  return !!(await db.prepare(`SELECT ${WHOLESALE_GROUP_SQL("?")} AS w`).bind(groupId).first<{ w: number }>())?.w;
}

/**
 * Đổi nhóm có làm đổi giá bán của khách không (PR 4b — một luật cho mọi khách): có, khi nhóm cũ hoặc nhóm mới có bảng giá nhóm
 * đang bật (bất kỳ kênh) hoặc giảm giá mặc định. Khi đó đổi nhóm cần quyền duyệt (b2b.approve); còn lại chỉ cần b2b.write.
 */
export async function groupChangeAffectsPrice(db: D1Database, from: number | null | undefined, to: number | null | undefined): Promise<boolean> {
  const ids = [from, to].filter((x): x is number => !!x);
  if (!ids.length || from === to) return false;
  const r = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM price_lists pl WHERE pl.customer_group_id IN (?1, ?2) AND pl.customer_id IS NULL AND pl.active = 1)
           OR EXISTS (SELECT 1 FROM customer_groups g WHERE g.id IN (?1, ?2) AND g.discount_bp > 0) AS x`,
    )
    .bind(ids[0], ids[1] ?? ids[0])
    .first<{ x: number }>();
  return !!r?.x;
}

/** Mã nhóm giá sỉ mặc định (seed/prod-base.sql: 3 = 'si_1' "Sỉ cấp 1"). */
export const DEFAULT_WHOLESALE_GROUP_CODE = "si_1";

/**
 * Nhóm mặc định cho khách mới khi người tạo KHÔNG chọn nhóm (PR 4b, sửa rủi ro PR 4a): khách có dấu hiệu mua sỉ (MST, chi nhánh,
 * hạn mức nợ nhập tay > 0) → nhóm 'si_1' nếu còn tồn tại; còn lại (hoặc không có 'si_1') → nhóm 'le'. Null nếu không có nhóm nào.
 */
export async function defaultGroupFor(db: D1Database, b: { taxCode?: string | null; creditLimit?: number; addresses?: unknown[] }): Promise<number | null> {
  const wholesale = !!b.taxCode?.trim() || (b.creditLimit ?? 0) > 0 || (b.addresses?.length ?? 0) > 0;
  const codes = wholesale ? [DEFAULT_WHOLESALE_GROUP_CODE, "le"] : ["le"];
  for (const code of codes) {
    const g = await db.prepare(`SELECT id FROM customer_groups WHERE code = ?`).bind(code).first<{ id: number }>();
    if (g) return g.id;
  }
  return null;
}

