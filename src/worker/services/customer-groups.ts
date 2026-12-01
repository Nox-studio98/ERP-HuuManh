import { z } from "zod";
import { AppError } from "../lib/errors";
import { vnDate } from "../lib/time";
import { DEBT_CTE } from "./customer-query";
import { sysAuditStmt } from "./sysaudit";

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
  { key: "than_thiet", name: "Khách thân thiết", appliesTo: "retail", updateMode: "add_remove", rule: { all: [{ field: "spend", op: "gte", value: 2_000_000 }, { field: "orders_count", op: "gte", value: 5 }], windowDays: 180 } },
  { key: "vip", name: "VIP chi tiêu cao", appliesTo: "retail", updateMode: "add_remove", rule: { all: [{ field: "spend", op: "gte", value: 10_000_000 }], windowDays: 365 } },
  { key: "sinh_nhat_thang", name: "Sinh nhật tháng này", appliesTo: "retail", updateMode: "add_remove", rule: { all: [{ field: "birth_month", op: "eq", value: Number(vnDate().slice(5, 7)) }] } },
  { key: "lau_khong_mua", name: "Lâu không mua (60 ngày)", appliesTo: "retail", updateMode: "add_remove", rule: { all: [{ field: "last_purchase_days", op: "gte", value: 60 }] } },
  { key: "no_qua_han", name: "Đang có nợ", appliesTo: "all", updateMode: "add_remove", rule: { all: [{ field: "debt", op: "gt", value: 0 }] } },
];

/**
 * Câu SQL chọn id khách đủ điều kiện (đang hoạt động, chưa gộp/ẩn danh, đúng loại áp dụng).
 * `extra` nối thêm điều kiện (vd. loại trừ), binds tương ứng theo thứ tự. Mọi bind dùng `?` ẩn danh sau `?1` của CTE công nợ.
 */
export function eligibleSql(rule: Rule, appliesTo: "all" | "retail" | "b2b", today = vnDate(), now = new Date()) {
  const needDebt = rule.all.some((c) => c.field === "debt");
  const since = rule.windowDays ? new Date(now.getTime() - rule.windowDays * 86400_000).toISOString() : null;
  const ctes: string[] = [];
  const binds: unknown[] = [];
  if (needDebt) binds.push(today);
  ctes.push(
    `spw AS (SELECT customer_id AS cid, SUM(CASE WHEN kind = 'sale' THEN total ELSE -total END) AS spend, SUM(CASE WHEN kind = 'sale' THEN 1 ELSE 0 END) AS n
               FROM orders WHERE status = 'completed' AND customer_id IS NOT NULL${since ? " AND created_at >= ?" : ""} GROUP BY customer_id)`,
  );
  if (since) binds.push(since);
  ctes.push(`lp AS (SELECT customer_id AS cid, MAX(created_at) AS last_at FROM orders WHERE status = 'completed' AND kind = 'sale' AND customer_id IS NOT NULL GROUP BY customer_id)`);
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
  if (appliesTo !== "all") {
    where.push("cu.type = ?");
    whereBinds.push(appliesTo);
  }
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
/** Nhóm "mặc định" để đưa khách về khi không còn đủ điều kiện (retail → code 'le'). Null nếu không có. */
export async function fallbackGroupId(db: D1Database, type: "retail" | "b2b"): Promise<number | null> {
  if (type !== "retail") return null;
  const g = await db.prepare(`SELECT id FROM customer_groups WHERE code = 'le' ORDER BY id LIMIT 1`).first<{ id: number }>();
  return g?.id ?? null;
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
      const ph = chunk.map(() => "?").join(",");
      const rows = (
        await db
          .prepare(
            `SELECT cu.id, cu.customer_group_id AS gid, cg.priority AS gprio, cg.update_mode AS gmode
               FROM customers cu LEFT JOIN customer_groups cg ON cg.id = cu.customer_group_id
              WHERE cu.id IN (${ph}) AND cu.group_locked = 0
                AND NOT EXISTS (SELECT 1 FROM customer_group_exclusions e WHERE e.group_id = ? AND e.customer_id = cu.id)`,
          )
          .bind(...chunk, g.id)
          .all<{ id: number; gid: number | null; gprio: number | null; gmode: string | null }>()
      ).results;
      for (const r of rows) {
        if (r.gid === g.id) continue;
        // đang ở nhóm tự động khác có ưu tiên cao hơn (hoặc bằng, khớp trước) → giữ
        if (r.gid && r.gmode && r.gmode !== "manual" && (r.gprio ?? 0) >= g.priority) continue;
        moves.push({ id: r.id, from: r.gid, to: g.id, why: `Đủ điều kiện nhóm "${g.name}"` });
      }
    }
  }
  // bỏ
  if (g.update_mode === "add_remove") {
    const members = (
      await db.prepare(`SELECT id, type FROM customers WHERE customer_group_id = ? AND group_locked = 0 AND active = 1 AND merged_into IS NULL`).bind(g.id).all<{ id: number; type: "retail" | "b2b" }>()
    ).results;
    for (const m of members) {
      if (ids.has(m.id)) continue;
      const fb = await fallbackGroupId(db, m.type);
      if (fb && fb !== g.id) moves.push({ id: m.id, from: g.id, to: fb, why: `Không còn đủ điều kiện nhóm "${g.name}"` });
    }
  }
  await applyMoves(db, moves);
  await db.prepare(`UPDATE customer_groups SET last_auto_run_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).bind(g.id).run();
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

/** Chạy mọi nhóm tự động theo thứ tự ưu tiên tăng dần (nhóm ưu tiên cao chạy sau cùng nên giữ khách). Gọi từ cron hằng ngày. */
export async function runAllGroups(db: D1Database) {
  const groups = (
    await db
      .prepare(`SELECT id, code, name, applies_to, auto_rule_json, update_mode, priority FROM customer_groups WHERE update_mode <> 'manual' AND auto_rule_json IS NOT NULL ORDER BY priority ASC, id ASC`)
      .all<GroupRow>()
  ).results;
  let added = 0, removed = 0;
  for (const g of groups) {
    const r = await runGroup(db, g);
    added += r.added;
    removed += r.removed;
  }
  return { groups: groups.length, added, removed };
}

export { applyMoves };

/** Nhóm phải tồn tại và áp dụng đúng loại khách (N3: nhóm có phạm vi Lẻ/Sỉ). */
export async function assertGroupFits(db: D1Database, groupId: number, type: "retail" | "b2b") {
  const g = await db.prepare(`SELECT id, applies_to FROM customer_groups WHERE id = ?`).bind(groupId).first<{ id: number; applies_to: string }>();
  if (!g) throw new AppError(422, "invalid_group", "Nhóm khách hàng không tồn tại");
  if (g.applies_to !== "all" && g.applies_to !== type) throw new AppError(422, "group_type_mismatch", `Nhóm này chỉ áp dụng cho khách ${g.applies_to === "retail" ? "lẻ" : "sỉ"}`);
}

