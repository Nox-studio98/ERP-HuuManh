// PR E — thao tác nhanh: duyệt hàng loạt (màn Duyệt, Duyệt chấm công) + phân trang số Sổ quỹ (id ≥ 900, không trùng seed)
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { call, seedStaff } from "./hr-helpers";
import { bulkBlockReason } from "../src/worker/services/approval-bulk";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const V = "/api/v1";
const CASHIER = 3; // seedBase: owner=1, manager=2, cashier=3, warehouse=4, accountant=5, online_staff=6

async function newApproval(id: number, type: string, reason: string | null, payload: unknown = { total: 100_000 }) {
  await db().prepare(`INSERT INTO approvals(id, type, ref_type, ref_id, payload_json, reason, requested_by) VALUES (?,?,?,?,?,?,?)`)
    .bind(id, type, "order", String(id), JSON.stringify(payload), reason, CASHIER).run();
}
const statusOf = async (id: number) => (await db().prepare(`SELECT status FROM approvals WHERE id = ?`).bind(id).first<any>())?.status;
const auditCount = async (entity: string, id: number, action: string) =>
  (await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE entity = ? AND entity_id = ? AND action = ?`).bind(entity, String(id), action).first<any>()).n as number;

beforeAll(async () => {
  await seedBase();
  await seedStaff({ userId: 950, username: "nv_nhanh", employeeId: 950 });
  await seedStaff({ userId: 951, username: "nv_nhanh2", employeeId: 951 });
});

describe("Luật chọn duyệt hàng loạt (bulkBlockReason)", () => {
  it("chỉ loại rủi ro thấp; dưới giá vốn và lương luôn phải duyệt từng mục", () => {
    expect(bulkBlockReason({ type: "order.discount", reason: "discount" })).toBeNull();
    expect(bulkBlockReason({ type: "price.activate", payload_json: JSON.stringify({ unitPrice: 1000 }) })).toBeNull();
    expect(bulkBlockReason({ type: "order.below_cost", reason: "below_cost" })).toMatch(/từng mục/);
    expect(bulkBlockReason({ type: "order.discount", reason: "discount,below_cost" })).toMatch(/giá vốn/);
    expect(bulkBlockReason({ type: "quote.approve", reason: "below_cost" })).toMatch(/giá vốn/);
    expect(bulkBlockReason({ type: "price.activate", payload_json: JSON.stringify({ belowCost: true }) })).toMatch(/giá vốn/);
    expect(bulkBlockReason({ type: "cash_voucher.post", reason: null, ref_type: "salary_advance" })).toMatch(/lương/);
    expect(bulkBlockReason({ type: "payroll.approve" })).toMatch(/lương/);
    expect(bulkBlockReason({ type: "cash_voucher.post" })).toMatch(/từng mục/);
    expect(bulkBlockReason({ type: "debt_adjustment.post" })).toMatch(/từng mục/);
  });
});

describe("POST /approvals/bulk-decide", () => {
  beforeAll(async () => {
    await newApproval(901, "order.discount", "discount");
    await newApproval(902, "order.discount", "discount");
    await newApproval(903, "order.below_cost", "below_cost");
    await newApproval(904, "quote.approve", "below_cost", { quoteCode: "BG-904", subtotal: 50_000 });
    await newApproval(905, "order.discount", "discount");
    await newApproval(906, "order.discount", "discount");
  });

  it("thiếu quyền → 403 (thu ngân, kế toán); dữ liệu sai → 422", async () => {
    expect((await api("cashier", "POST", `${V}/approvals/bulk-decide`, { ids: [901], decision: "approved" })).status).toBe(403);
    expect((await api("accountant", "POST", `${V}/approvals/bulk-decide`, { ids: [901], decision: "approved" })).status).toBe(403);
    expect((await api("manager", "POST", `${V}/approvals/bulk-decide`, { ids: [], decision: "approved" })).status).toBe(422);
    expect((await api("manager", "POST", `${V}/approvals/bulk-decide`, { ids: [901], decision: "ok" })).status).toBe(422);
    expect(await statusOf(901)).toBe("pending");
  });

  it("GET /approvals đánh dấu mục được chọn nhiều (bulkOk)", async () => {
    const r = await api("manager", "GET", `${V}/approvals?status=pending&limit=200`);
    const m = new Map<number, boolean>(r.body.items.map((x: any) => [x.id, x.bulkOk]));
    expect(m.get(901)).toBe(true);
    expect(m.get(903)).toBe(false);
    expect(m.get(904)).toBe(false);
  });

  it("duyệt đúng các mục rủi ro thấp, từ chối dưới giá vốn; trả kết quả từng mục; có audit", async () => {
    const r = await api("manager", "POST", `${V}/approvals/bulk-decide`, { ids: [901, 902, 903, 904], decision: "approved", note: "duyệt nhanh" });
    expect(r.status).toBe(200);
    const by = new Map<number, any>(r.body.results.map((x: any) => [x.id, x]));
    expect(by.get(901)).toMatchObject({ ok: true, status: "approved" });
    expect(by.get(902)).toMatchObject({ ok: true, status: "approved" });
    expect(by.get(903)).toMatchObject({ ok: false, code: "bulk_not_allowed" });
    expect(by.get(904)).toMatchObject({ ok: false, code: "bulk_not_allowed" });
    expect(r.body).toMatchObject({ done: 2, failed: 2 });
    expect(await statusOf(901)).toBe("approved");
    expect(await statusOf(903)).toBe("pending");
    expect(await statusOf(904)).toBe("pending");
    expect(await auditCount("approval", 901, "approval.approved")).toBe(1);
    expect(await auditCount("approval", 903, "approval.approved")).toBe(0);
    const a = await db().prepare(`SELECT decided_by, decision_note FROM approvals WHERE id = 902`).first<any>();
    expect(a).toMatchObject({ decided_by: 2, decision_note: "duyệt nhanh" });
  });

  it("mục đã xử lý không xử lý lại (already_decided), không ghi audit lần hai", async () => {
    const r = await api("manager", "POST", `${V}/approvals/bulk-decide`, { ids: [901, 905, 905], decision: "rejected" });
    expect(r.status).toBe(200);
    expect(r.body.results).toHaveLength(2); // id trùng chỉ xử lý một lần
    const by = new Map<number, any>(r.body.results.map((x: any) => [x.id, x]));
    expect(by.get(901)).toMatchObject({ ok: false, code: "already_decided" });
    expect(by.get(905)).toMatchObject({ ok: true, status: "rejected" });
    expect(await statusOf(901)).toBe("approved");
    expect(await auditCount("approval", 901, "approval.rejected")).toBe(0);
    expect(await auditCount("approval", 905, "approval.rejected")).toBe(1);
  });

  it("từ chối hàng loạt nhận cả loại rủi ro cao (không tác động tiền/kho)", async () => {
    const r = await api("owner", "POST", `${V}/approvals/bulk-decide`, { ids: [903], decision: "rejected", note: "không duyệt" });
    expect(r.body.results[0]).toMatchObject({ id: 903, ok: true, status: "rejected" });
  });

  it("duyệt lẻ vẫn chạy như cũ; yêu cầu đã xử lý → 409", async () => {
    expect((await api("manager", "POST", `${V}/approvals/906/decide`, { decision: "approved" })).body.status).toBe("approved");
    expect((await api("manager", "POST", `${V}/approvals/906/decide`, { decision: "approved" })).status).toBe(409);
  });
});

describe("POST /attendance/bulk-decide", () => {
  const today = vnDate();
  const ids: Record<string, number> = {};
  beforeAll(async () => {
    const at = new Date(Date.now() - 3 * 3600_000).toISOString();
    const workDate = vnDate(new Date(at));
    ids.corr = (await call("nv_nhanh", "POST", `${V}/me/attendance/corrections`, { workDate, type: "missing_in", requestedAt: at, reason: "Quên chấm vào" })).body.id;
    ids.ot = (await call("nv_nhanh", "POST", `${V}/me/overtime-requests`, { workDate, minutes: 60, reason: "Kiểm hàng" })).body.id;
    ids.leave = (await call("nv_nhanh2", "POST", `${V}/me/leave-requests`, { leaveTypeCode: "annual", fromDate: today, toDate: today })).body.id;
    ids.punch = (await db().prepare(`INSERT INTO attendance_punches(employee_id, kind, server_at, effective_at, method, status) VALUES (951,'in',?,?,'offline','pending') RETURNING id`).bind(at, at).first<any>()).id;
    ids.ot2 = (await call("nv_nhanh2", "POST", `${V}/me/overtime-requests`, { workDate, minutes: 30 })).body.id;
    for (const v of Object.values(ids)) expect(v).toBeGreaterThan(0);
  });

  it("thiếu quyền → 403 (nhân viên, kế toán, thu ngân); dữ liệu sai → 422", async () => {
    const body = { items: [{ kind: "overtime", id: ids.ot }], decision: "approved" };
    expect((await call("nv_nhanh2", "POST", `${V}/attendance/bulk-decide`, body)).status).toBe(403);
    expect((await call("accountant", "POST", `${V}/attendance/bulk-decide`, body)).status).toBe(403);
    expect((await call("cashier", "POST", `${V}/attendance/bulk-decide`, body)).status).toBe(403);
    expect((await call("manager", "POST", `${V}/attendance/bulk-decide`, { items: [{ kind: "device", id: 1 }], decision: "approved" })).status).toBe(422);
    expect((await db().prepare(`SELECT status FROM overtime_requests WHERE id=?`).bind(ids.ot).first<any>()).status).toBe("pending");
  });

  it("duyệt nhiều loại một lần, đúng logic duyệt lẻ; có audit; bổ sung công tạo lần chấm mới", async () => {
    const before = (await db().prepare(`SELECT COUNT(*) n FROM attendance_punches WHERE correction_id = ?`).bind(ids.corr).first<any>()).n;
    const r = await call("manager", "POST", `${V}/attendance/bulk-decide`, {
      items: [{ kind: "correction", id: ids.corr }, { kind: "overtime", id: ids.ot }, { kind: "leave", id: ids.leave }, { kind: "punch", id: ids.punch }],
      decision: "approved",
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ done: 4, failed: 0 });
    const st = async (t: string, id: number) => (await db().prepare(`SELECT status FROM ${t} WHERE id=?`).bind(id).first<any>()).status;
    expect(await st("attendance_corrections", ids.corr)).toBe("approved");
    expect(await st("overtime_requests", ids.ot)).toBe("approved");
    expect(await st("leave_requests", ids.leave)).toBe("approved");
    expect(await st("attendance_punches", ids.punch)).toBe("accepted");
    expect(before).toBe(0);
    expect((await db().prepare(`SELECT COUNT(*) n FROM attendance_punches WHERE correction_id = ?`).bind(ids.corr).first<any>()).n).toBe(1);
    expect(await auditCount("attendance_correction", ids.corr, "hr.correction.approved")).toBe(1);
    expect(await auditCount("overtime_request", ids.ot, "hr.overtime.approved")).toBe(1);
    expect(await auditCount("leave_request", ids.leave, "hr.leave.approved")).toBe(1);
    expect(await auditCount("attendance_punch", ids.punch, "hr.punch.accepted")).toBe(1);
  });

  it("mục đã xử lý không xử lý lại; mục khác trong cùng lượt vẫn chạy", async () => {
    const punches = (await db().prepare(`SELECT COUNT(*) n FROM attendance_punches WHERE correction_id = ?`).bind(ids.corr).first<any>()).n;
    const r = await call("manager", "POST", `${V}/attendance/bulk-decide`, {
      items: [{ kind: "correction", id: ids.corr }, { kind: "overtime", id: ids.ot }, { kind: "overtime", id: ids.ot2 }, { kind: "overtime", id: ids.ot2 }],
      decision: "rejected", note: "trùng",
    });
    expect(r.status).toBe(200);
    expect(r.body.results).toHaveLength(3);
    const by = new Map<string, any>(r.body.results.map((x: any) => [`${x.kind}:${x.id}`, x]));
    expect(by.get(`correction:${ids.corr}`)).toMatchObject({ ok: false, code: "already_decided" });
    expect(by.get(`overtime:${ids.ot}`)).toMatchObject({ ok: false, code: "already_decided" });
    expect(by.get(`overtime:${ids.ot2}`)).toMatchObject({ ok: true, status: "rejected" });
    expect((await db().prepare(`SELECT status FROM attendance_corrections WHERE id=?`).bind(ids.corr).first<any>()).status).toBe("approved");
    expect((await db().prepare(`SELECT COUNT(*) n FROM attendance_punches WHERE correction_id = ?`).bind(ids.corr).first<any>()).n).toBe(punches);
    expect(await auditCount("attendance_correction", ids.corr, "hr.correction.rejected")).toBe(0);
    expect(await auditCount("overtime_request", ids.ot2, "hr.overtime.rejected")).toBe(1);
  });

  it("đơn nghỉ vượt số dư phép không được duyệt hàng loạt (phải duyệt ngoại lệ riêng)", async () => {
    await db().prepare(`UPDATE employees SET annual_leave_days = 0 WHERE id = 950`).run();
    const big = (await call("nv_nhanh", "POST", `${V}/me/leave-requests`, { leaveTypeCode: "annual", fromDate: today, toDate: today })).body.id;
    const r = await call("manager", "POST", `${V}/attendance/bulk-decide`, { items: [{ kind: "leave", id: big }], decision: "approved" });
    expect(r.body.results[0]).toMatchObject({ ok: false, code: "over_balance" });
    expect((await db().prepare(`SELECT status FROM leave_requests WHERE id=?`).bind(big).first<any>()).status).toBe("pending");
  });
});

describe("Sổ quỹ: phân trang số (offset)", () => {
  it("offset trả đúng trang, tổng không đổi; quyền finance.view giữ nguyên", async () => {
    const s: D1PreparedStatement[] = [];
    const cat = (await db().prepare(`SELECT id FROM cash_categories WHERE code='DIEN_NUOC'`).first<any>()).id;
    for (let i = 0; i < 7; i++) s.push(db().prepare(`INSERT INTO cash_vouchers(id, code, direction, fund_id, category_id, amount, status, period, created_by) VALUES (?,?, 'out', 1, ?, ?, 'posted', ?, 1)`).bind(960 + i, `PC-NH-${i}`, cat, 1000 + i, vnDate().slice(0, 7)));
    await db().batch(s);
    const p1 = await api("accountant", "GET", `${V}/vouchers?q=PC-NH-&limit=3`);
    const p2 = await api("accountant", "GET", `${V}/vouchers?q=PC-NH-&limit=3&offset=3`);
    const p3 = await api("accountant", "GET", `${V}/vouchers?q=PC-NH-&limit=3&offset=6`);
    expect(p1.body.items.map((x: any) => x.id)).toEqual([966, 965, 964]);
    expect(p2.body.items.map((x: any) => x.id)).toEqual([963, 962, 961]);
    expect(p3.body.items.map((x: any) => x.id)).toEqual([960]);
    expect(p3.body.nextCursor).toBeNull();
    expect(p2.body.summary.count).toBe(7);
    expect(p2.body.items[0].created_by_name).toBe("Test owner");
    expect((await api("accountant", "GET", `${V}/vouchers?offset=-1`)).status).toBe(422);
    expect((await api("cashier", "GET", `${V}/vouchers?offset=3`)).status).toBe(403);
  });
});
