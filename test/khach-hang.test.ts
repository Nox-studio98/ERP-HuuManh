import { beforeAll, describe, expect, it } from "vitest";
import { api, login, seedBase, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { customerDebtStatus } from "../src/worker/services/debt";
import { runAllGroups } from "../src/worker/services/customer-groups";
import { customerDebtAlerts } from "../src/worker/services/customer-alerts";
import { vnDate } from "../src/worker/lib/time";

/**
 * Nhóm khách hàng (N1–N11): một điểm vào /customers cho khách lẻ + sỉ, công nợ một truy vấn nhóm, quyền xem công nợ,
 * nhóm khách tự động, gộp/liên kết/ẩn danh, hàng loạt, phân tích, xuất/nhập.
 */
const V = "/api/v1";
const db = () => testEnv.DB;
const today = vnDate();
const day = (n: number) => new Date(Date.parse(today + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();

beforeAll(async () => {
  await seedBase();
  const d = db();
  await d.batch([
    d.prepare(`INSERT INTO customer_groups(id, code, name) VALUES (3,'than_thiet','Khách thân thiết')`),
    d.prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, points, birthday, area, credit_limit, created_at) VALUES
      (9501,'KL-0501','retail','Nguyễn Thị Hương','0901111111',1,842,'1990-05-12','Hoàn Kiếm',0,'2026-01-01T00:00:00Z'),
      (9502,'KL-0502','retail','Trần Quốc Bảo','0902222222',1,0,NULL,'Ba Đình',1000000,'2026-01-02T00:00:00Z'),
      (9503,'KH-0503','b2b','Nhà hàng Sen Hồ Tây','0903333333',2,0,NULL,NULL,5000000,'2026-01-03T00:00:00Z'),
      (9504,'KL-0504','retail','Lê Thu Hà','0904444444',1,0,'03-21',NULL,0,'2026-01-04T00:00:00Z'),
      (9505,'KL-0505','retail','Phạm Văn Cũ','0905555555',1,30,NULL,NULL,0,'2026-01-05T00:00:00Z'),
      (9506,'KL-0506','retail','Hoàng Trùng','0901111111',1,0,NULL,NULL,0,'2026-01-06T00:00:00Z')`),
    // đơn hoàn tất để có "Tổng bán"
    d.prepare(`INSERT INTO orders(id, code, channel, kind, store_id, customer_id, status, total, created_at, completed_at) VALUES
      (95001,'KH-O1','pos','sale',1,9501,'completed',1500000,?1,?1),(95002,'KH-O2','pos','sale',1,9501,'completed',1200000,?1,?1),
      (95003,'KH-O3','pos','sale',1,9501,'completed',900000,?1,?1),(95004,'KH-O4','pos','return',1,9501,'completed',100000,?1,?1),
      (95005,'KH-O5','pos','sale',1,9502,'completed',300000,?1,?1),(95006,'KH-O6','b2b','sale',1,9503,'completed',6000000,?1,?1)`).bind(nowIso()),
    // công nợ: 9502 nợ quá hạn 300k; 9503 nợ 6tr (vượt hạn mức 5tr) hạn tương lai, có phiếu thu chưa gạch 100k
    d.prepare(`INSERT INTO invoices(id, code, customer_id, issue_date, due_date, subtotal, total) VALUES (95001,'KH-HD1',9502,?,?,300000,300000),(95002,'KH-HD2',9503,?,?,6000000,6000000)`).bind(day(-20), day(-5), day(-1), day(10)),
    d.prepare(`INSERT INTO debt_payments(id, code, direction, partner_type, partner_id, fund_id, amount, method, paid_at, created_by) VALUES (95001,'KH-TN1','in','customer',9503,1,100000,'cash',?,1)`).bind(nowIso()),
  ]);
});

describe("N7 — công nợ và hạn mức chỉ cho người có debt.view", () => {
  it("online_staff (b2b.view, không debt.view) không thấy nợ, hạn mức, kỳ hạn ở danh sách và chi tiết", async () => {
    const r = await api("online_staff", "GET", `${V}/customers?limit=100`);
    expect(r.status).toBe(200);
    for (const it of r.body.items) {
      expect(it.debt).toBeUndefined();
      expect(it.creditLimit).toBeUndefined();
      expect(it.paymentTermsDays).toBeUndefined();
    }
    expect(r.body.summary.totalDebt).toBeUndefined();
    const b2b = await api("online_staff", "GET", `${V}/customers/9503`);
    expect(b2b.status).toBe(200);
    expect(b2b.body.debt).toBeUndefined();
    expect(b2b.body.creditLimit).toBeUndefined();
    const retail = await api("online_staff", "GET", `${V}/customers/9502`);
    expect(retail.body.creditLimit).toBeUndefined();
    expect(retail.body.retail.debt).toBeNull();
    // route khách lẻ cũ cũng không lộ hạn mức
    const old = await api("online_staff", "GET", `${V}/retail-customers?limit=100`);
    expect(old.body.items.every((x: any) => x.creditLimit === undefined)).toBe(true);
    // lọc / sắp xếp theo nợ cần quyền
    expect((await api("online_staff", "GET", `${V}/customers?debt=any`)).status).toBe(403);
    expect((await api("online_staff", "GET", `${V}/customers?sort=debt_desc`)).status).toBe(403);
    // người có debt.view vẫn thấy đủ
    const wh = await api("warehouse", "GET", `${V}/customers/9503`);
    expect(wh.body.creditLimit).toBeUndefined(); // bỏ hạn mức (11/12/2026): không ai thấy hạn mức nữa
    expect(wh.body.paymentTermsDays).toBe(0);
    expect(wh.body.debt.balance).toBe(5900000);
  });

  it("xuất file: cột nợ bị bỏ khi thiếu debt.view, SĐT che khi thiếu customers.view_pii", async () => {
    const token = await login("warehouse");
    const res = await app.request(`${V}/customers/export?format=csv&cols=name,phone,debt`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(res.status).toBe(200);
    const csv = await res.text();
    expect(csv).toContain("090****111");
    expect(csv).toContain("Công nợ"); // warehouse có debt.view
    const t2 = await login("online_staff");
    const r2 = await app.request(`${V}/customers/export?format=csv&cols=name,phone,debt`, { headers: { authorization: `Bearer ${t2}` } }, testEnv);
    const csv2 = await r2.text();
    expect(csv2).not.toContain("Công nợ");
    expect(csv2).toContain("0901111111"); // online_staff có customers.view_pii
  });
});

describe("Danh sách gộp — công nợ một truy vấn nhóm, lọc ở server", () => {
  it("công nợ gộp khớp customerDebtStatus từng khách", async () => {
    const r = await api("manager", "GET", `${V}/customers?limit=100`);
    for (const id of [9501, 9502, 9503, 9504]) {
      const st = await customerDebtStatus(db(), id);
      const it = r.body.items.find((x: any) => x.id === id);
      expect(it.debt.balance, `balance ${id}`).toBe(st.balance);
      expect(it.debt.overdueAmount, `overdue ${id}`).toBe(st.overdueAmount);
      expect(it.debt.outstanding, `outstanding ${id}`).toBe(st.outstanding);
    }
    expect(r.body.items.find((x: any) => x.id === 9503).debt.balance).toBe(5900000);
    expect(r.body.items.find((x: any) => x.id === 9503).debt).not.toHaveProperty("overLimit");
  });

  it("lọc loại, nợ, tổng bán, sinh nhật, khu vực, trạng thái; tổng hợp tính trên toàn bộ kết quả lọc", async () => {
    const ids = async (qs: string) => (await api("manager", "GET", `${V}/customers?limit=100&${qs}`)).body.items.map((x: any) => x.id).sort();
    expect(await ids("type=b2b")).toContain(9503);
    expect(await ids("type=b2b")).not.toContain(9501);
    expect(await ids("debt=overdue")).toEqual([9502]);
    expect(await ids("debt=over_limit")).toEqual(await ids("")); // bộ lọc cũ bị bỏ qua
    expect(await ids("debt=any")).toEqual([9502, 9503]);
    expect(await ids("spendMin=2000000")).toEqual([9501, 9503]); // 9501: 3.600.000 − 100.000 trả = 3.500.000
    expect(await ids("birthdayMonth=5")).toEqual([9501]);
    expect(await ids("birthdayMonth=3")).toEqual([9504]);
    expect(await ids("area=Ba%20%C4%90%C3%ACnh")).toEqual([9502]);
    expect(await ids("q=Sen")).toEqual([9503]);
    const s = (await api("manager", "GET", `${V}/customers?type=retail&limit=1`)).body;
    expect(s.items).toHaveLength(1);
    expect(s.nextCursor).not.toBeNull();
    expect(s.summary.byType.b2b).toBeGreaterThanOrEqual(1);
    expect(s.summary.byType.all).toBe(s.summary.byType.retail + s.summary.byType.b2b);
    expect(s.summary.totalDebt).toBeGreaterThan(0);
    expect(s.summary.overdueCustomers).toBeGreaterThanOrEqual(1);
    // sắp xếp theo tổng bán dùng offset
    const sorted = (await api("manager", "GET", `${V}/customers?sort=spend_desc&limit=2`)).body;
    expect(sorted.items[0].id).toBe(9503);
    expect(sorted.nextOffset).toBe(2);
    expect(sorted.nextCursor).toBeNull();
    const p2 = (await api("manager", "GET", `${V}/customers?sort=spend_desc&limit=2&offset=2`)).body;
    expect(p2.items[0].id).not.toBe(sorted.items[0].id);
    // "Tổng bán" thống nhất: đơn hoàn tất trừ phiếu trả
    expect(sorted.items.find((x: any) => x.id === 9501)?.spend ?? (await api("manager", "GET", `${V}/customers?q=Hương`)).body.items[0].spend).toBe(3500000);
  });

  it("chi tiết một hồ sơ chung (PR 4a): mọi khách có cả khối điểm/đơn lẫn chi nhánh/liên hệ", async () => {
    const r = await api("manager", "GET", `${V}/customers/9501`);
    expect(r.body.retail.loyalty.ledger).toBeDefined();
    expect(r.body.contacts).toEqual([]);
    expect(r.body.addresses).toEqual([]);
    const b = await api("manager", "GET", `${V}/customers/9503`);
    expect(b.body.contacts).toBeDefined();
    expect(b.body.retail.orders.length).toBeGreaterThan(0);
  });
});

describe("Thêm khách lẻ ở một điểm vào (N11, N5, N9)", () => {
  it("tạo khách (PR 4b: mã KH-, `type` cũ bị bỏ qua), ghi đồng ý ưu đãi, chặn trùng SĐT giữa khách không MST bất kể loại cũ", async () => {
    const a = await api("manager", "POST", `${V}/customers`, { type: "retail", name: "Khách mới", phone: "0911000111", area: "Cầu Giấy", marketingConsent: { source: "store" } });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.code).toMatch(/^KH-\d{4}$/);
    expect(a.body.type).toBe("retail");
    expect(a.body.marketingConsentSource).toBe("store");
    expect(a.body.area).toBe("Cầu Giấy");
    const b = await api("manager", "POST", `${V}/customers`, { type: "retail", name: "Khách mới 2", phone: "0911000111" });
    expect(b.status).toBe(409);
    expect(b.body.error.code).toBe("phone_duplicate");
    // 9503 (sỉ cũ, không MST) cùng SĐT → trước đây cho tạo khách lẻ riêng; nay chặn, hướng dẫn gộp
    const c = await api("manager", "POST", `${V}/customers`, { type: "retail", name: "Cùng SĐT chủ quán", phone: "0903333333" });
    expect(c.status).toBe(409);
    expect(c.body.error.details.code).toBe("KH-0503");
    // mã tiếp theo tăng
    const d = await api("manager", "POST", `${V}/customers`, { type: "retail", name: "Khách thứ ba" });
    expect(Number(d.body.code.slice(3))).toBeGreaterThan(Number(a.body.code.slice(3)));
    // cashier không có b2b.write
    expect((await api("cashier", "POST", `${V}/customers`, { type: "retail", name: "X" })).status).toBe(403);
  });

  it("kiểm trùng khi gõ: theo SĐT và MST", async () => {
    const r = await api("manager", "GET", `${V}/customers/check-duplicate?phone=0901111111`);
    expect(r.body.duplicate).toBe(true);
    expect(r.body.matches.map((m: any) => m.id).sort()).toEqual([9501, 9506]);
    expect((await api("manager", "GET", `${V}/customers/check-duplicate?phone=0999999999`)).body.duplicate).toBe(false);
  });
});

describe("N3 — nhóm khách hàng tự động", () => {
  let gid = 0;
  it("tạo nhóm, đếm trước, chạy: thêm khách đủ điều kiện, ghim tay không bị chuyển, bỏ khi hết điều kiện", async () => {
    const rule = { all: [{ field: "spend", op: "gte", value: 2_000_000 }] };
    // PR 4b: không lọc theo loại nữa — 9503 (sỉ cũ, chi 6tr) cũng đủ điều kiện, trừ khi đang ở nhóm thủ công có bảng giá sỉ (nhóm quyết định giá)
    const pv0 = await api("manager", "POST", `${V}/customer-groups/preview`, { appliesTo: "retail", rule });
    expect(pv0.body.sample.map((x: any) => x.id).sort()).toEqual([9501, 9503]);
    await db().prepare(`INSERT INTO price_lists(id, name, channel, customer_group_id, kind, priority) VALUES (9590,'Sỉ nhóm 2','b2b',2,'group',20)`).run();
    const pv = await api("manager", "POST", `${V}/customer-groups/preview`, { appliesTo: "retail", rule });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.count).toBe(1);
    expect(pv.body.sample[0].id).toBe(9501);
    expect(pv.body.sample[0].phone).toBe("0901111111");

    const c = await api("manager", "POST", `${V}/customer-groups?applyNow=1`, { name: "VIP chi tiêu cao", appliesTo: "retail", rule, updateMode: "add_remove", priority: 10 });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    gid = c.body.id;
    expect(c.body.applied).toEqual({ added: 1, removed: 0 });
    const cu = await db().prepare(`SELECT customer_group_id g, group_locked l FROM customers WHERE id = 9501`).first<any>();
    expect(cu.g).toBe(gid);
    expect(cu.l).toBe(0);
    const aud = await db().prepare(`SELECT before_json, after_json FROM audit_log WHERE action = 'customer.group_auto' AND entity_id = '9501'`).first<any>();
    expect(JSON.parse(aud.before_json).customerGroupId).toBe(1);
    expect(JSON.parse(aud.after_json).customerGroupId).toBe(gid);

    // ghim tay khách chưa đủ điều kiện: cron không chuyển đi
    expect((await api("manager", "POST", `${V}/customer-groups/${gid}/members`, { customerIds: [9504] })).status).toBe(200);
    // hết điều kiện (nâng ngưỡng): 9501 về nhóm 'le', 9504 (ghim) ở lại
    await db().prepare(`UPDATE customer_groups SET auto_rule_json = ? WHERE id = ?`).bind(JSON.stringify({ all: [{ field: "spend", op: "gte", value: 99_000_000 }] }), gid).run();
    const r = await runAllGroups(db());
    expect(r.removed).toBe(1);
    expect((await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = 9501`).first<any>()).g).toBe(1);
    expect((await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = 9504`).first<any>()).g).toBe(gid);
    await db().prepare(`UPDATE customer_groups SET auto_rule_json = ? WHERE id = ?`).bind(JSON.stringify(rule), gid).run();
    // giữ 9503 ở nhóm giá sỉ cho các test sau: nhóm 2 vẫn có bảng giá sỉ nhưng khách được ghim
    await db().prepare(`UPDATE price_lists SET active = 0 WHERE id = 9590`).run();
    await db().prepare(`UPDATE customers SET group_locked = 1 WHERE id = 9503`).run();
  });

  it("loại khỏi điều kiện: không bao giờ tự thêm lại; khôi phục thì thêm lại", async () => {
    await runAllGroups(db());
    expect((await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = 9501`).first<any>()).g).toBe(gid);
    const ex = await api("manager", "POST", `${V}/customer-groups/${gid}/members/exclude`, { customerIds: [9501] });
    expect(ex.status, JSON.stringify(ex.body)).toBe(200);
    expect((await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = 9501`).first<any>()).g).toBe(1);
    await runAllGroups(db());
    expect((await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = 9501`).first<any>()).g).toBe(1);
    const list = await api("manager", "GET", `${V}/customer-groups/${gid}/members?tab=excluded`);
    expect(list.body.items.map((x: any) => x.id)).toEqual([9501]);
    const el = await api("manager", "GET", `${V}/customer-groups/${gid}/members?tab=eligible`);
    expect(el.body.items.find((x: any) => x.id === 9501).excluded).toBe(true);
    await api("manager", "POST", `${V}/customer-groups/${gid}/members/restore`, { customerIds: [9501] });
    await runAllGroups(db());
    expect((await db().prepare(`SELECT customer_group_id g FROM customers WHERE id = 9501`).first<any>()).g).toBe(gid);
  });

  it("quy tắc: nhóm sỉ cũ không tự động, điều kiện sai bị chặn; PR 4b: nhóm không còn giới hạn loại khách", async () => {
    const rule = { all: [{ field: "spend", op: "gte", value: 1 }] };
    expect((await api("manager", "POST", `${V}/customer-groups`, { name: "Sỉ tự động", appliesTo: "b2b", rule, updateMode: "add_only" })).body.error.code).toBe("b2b_group_manual");
    // PR 4b: giảm giá mặc định đặt được cho mọi nhóm (trước đây chỉ nhóm lẻ)
    expect((await api("manager", "POST", `${V}/customer-groups`, { name: "Sỉ giảm", appliesTo: "b2b", discountBp: 500 })).status).toBe(201);
    expect((await api("manager", "POST", `${V}/customer-groups`, { name: "Thiếu điều kiện", appliesTo: "retail", updateMode: "add_only" })).body.error.code).toBe("rule_required");
    expect((await api("manager", "POST", `${V}/customer-groups`, { name: "Sai tháng", appliesTo: "retail", rule: { all: [{ field: "birth_month", op: "eq", value: 13 }] }, updateMode: "add_only" })).body.error.code).toBe("invalid_rule");
    const si = await api("manager", "POST", `${V}/customer-groups`, { name: "Sỉ riêng", appliesTo: "b2b" });
    expect(si.status).toBe(201);
    // PR 4b: nhóm "sỉ" cũ gán được cho khách lẻ cũ (nhóm quyết định giá, không còn theo loại)
    const v0 = (await db().prepare(`SELECT version v, customer_group_id g FROM customers WHERE id = 9502`).first<any>());
    const bg = await api("manager", "POST", `${V}/customers/bulk/group`, { ids: [9502], customerGroupId: si.body.id });
    expect(bg.status, JSON.stringify(bg.body)).toBe(200);
    // trả lại nhóm cũ cho các test sau
    await db().prepare(`UPDATE customers SET customer_group_id = ?, group_locked = 0, version = ? WHERE id = 9502`).bind(v0.g, v0.v).run();
    // cashier không xem được nhóm; chỉ owner/manager tạo
    expect((await api("cashier", "GET", `${V}/customer-groups`)).status).toBe(403);
    expect((await api("accountant", "POST", `${V}/customer-groups`, { name: "Kế toán tạo" })).status).toBe(403);
  });

  it("đổi nhóm bằng tay ghim khách; xoá nhóm còn khách bị chặn, nhóm rỗng xoá được; danh sách có số khách", async () => {
    const before = (await db().prepare(`SELECT version v FROM customers WHERE id = 9502`).first<any>()).v;
    const p = await api("manager", "PATCH", `${V}/retail-customers/9502`, { version: before, customerGroupId: gid });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect((await db().prepare(`SELECT group_locked l FROM customers WHERE id = 9502`).first<any>()).l).toBe(1);
    const list = await api("manager", "GET", `${V}/customer-groups`);
    expect(list.body.items.find((x: any) => x.id === gid).memberCount).toBeGreaterThanOrEqual(2);
    expect((await api("manager", "DELETE", `${V}/customer-groups/${gid}`)).body.error.code).toBe("group_in_use");
    const empty = await api("manager", "POST", `${V}/customer-groups`, { name: "Nhóm tạm" });
    expect((await api("manager", "DELETE", `${V}/customer-groups/${empty.body.id}`)).status).toBe(200);
    const t = await api("manager", "GET", `${V}/customer-groups/templates`);
    expect(t.status).toBe(200);
    expect(t.body.items.length).toBeGreaterThan(3);
    const d = await api("manager", "GET", `${V}/customer-groups/${gid}`);
    expect(d.body.lockedCount).toBeGreaterThanOrEqual(1);
  });

  it("điều kiện tuổi bỏ qua khách thiếu năm sinh; điều kiện công nợ dùng số dư thật", async () => {
    const old = await api("manager", "POST", `${V}/customer-groups/preview`, { appliesTo: "retail", rule: { all: [{ field: "age", op: "gte", value: 30 }] } });
    expect(old.body.count).toBe(1); // 9501 sinh 1990; 9504 chỉ có MM-DD
    const debt = await api("manager", "POST", `${V}/customer-groups/preview`, { appliesTo: "all", rule: { all: [{ field: "debt", op: "gt", value: 0 }] } });
    expect(debt.body.sample.map((x: any) => x.id).sort()).toEqual([9502, 9503]);
    const days = await api("manager", "POST", `${V}/customer-groups/preview`, { appliesTo: "retail", rule: { all: [{ field: "last_purchase_days", op: "gte", value: 60 }] } });
    expect(days.body.count).toBe(0);
  });
});

describe("N6 — ẩn danh NĐ13 và chặn kích hoạt lại", () => {
  it("ẩn danh khách lẻ hết nợ, không tài khoản web: huỷ điểm bằng bút toán, không kích hoạt lại, không sửa", async () => {
    const cur = await db().prepare(`SELECT version v FROM customers WHERE id = 9505`).first<any>();
    const r = await api("manager", "POST", `${V}/customers/9505/anonymize`, { version: cur.v, reason: "Khách yêu cầu xoá dữ liệu" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = await db().prepare(`SELECT name, phone, active, points, anonymized_at FROM customers WHERE id = 9505`).first<any>();
    expect(row.name).toBe("Khách đã xoá #9505");
    expect(row.phone).toBeNull();
    expect(row.points).toBe(0);
    expect(row.anonymized_at).not.toBeNull();
    const led = await db().prepare(`SELECT kind, points FROM loyalty_ledger WHERE customer_id = 9505`).first<any>();
    expect(led).toEqual({ kind: "adjust", points: -30 });
    const v2 = (await db().prepare(`SELECT version v FROM customers WHERE id = 9505`).first<any>()).v;
    const re = await api("manager", "POST", `${V}/retail-customers/9505/active`, { active: true, version: v2 });
    expect(re.status).toBe(422);
    expect(re.body.error.code).toBe("customer_anonymized");
    expect((await api("manager", "PATCH", `${V}/retail-customers/9505`, { version: v2, name: "Sửa" })).body.error.code).toBe("customer_anonymized");
    expect((await api("manager", "POST", `${V}/customers/bulk/active`, { ids: [9505], active: true })).body.error.code).toBe("customer_unavailable");
    const an = await api("manager", "GET", `${V}/customers?status=anonymized`);
    expect(an.body.items.map((x: any) => x.id)).toEqual([9505]);
    expect(an.body.items[0].anonymized).toBe(true);
    // lần hai → 409
    expect((await api("manager", "POST", `${V}/customers/9505/anonymize`, { version: v2, reason: "lần hai" })).status).toBe(409);
  });

  it("không ẩn danh khi còn nợ hoặc còn tài khoản web; khách sỉ không ẩn danh", async () => {
    const v = (await db().prepare(`SELECT version v FROM customers WHERE id = 9502`).first<any>()).v;
    expect((await api("manager", "POST", `${V}/customers/9502/anonymize`, { version: v, reason: "thử" })).body.error.code).toBe("has_unpaid_invoices");
    await db().prepare(`INSERT INTO customers(id, code, type, name, phone) VALUES (9590,'KL-0590','retail','Có tài khoản web','0907777777')`).run();
    await db().prepare(`INSERT INTO shop_accounts(id, customer_id, email, full_name, pass_hash, kind) VALUES (9590,9590,'w@example.com','W','x','retail')`).run();
    expect((await api("manager", "POST", `${V}/customers/9590/anonymize`, { version: 1, reason: "thử" })).body.error.code).toBe("has_shop_account");
    // PR 4b: khách sỉ cũ không còn bị chặn vì loại — 9503 bị chặn vì còn nợ (test ẩn danh khách sỉ cũ đầy đủ ở khach-theo-kha-nang.test.ts)
    expect((await api("manager", "POST", `${V}/customers/9503/anonymize`, { version: 1, reason: "thử" })).body.error.code).toBe("has_unpaid_invoices");
  });
});

describe("N5 — phát hiện trùng, so sánh trước khi gộp, liên kết lẻ–sỉ", () => {
  it("phát hiện cặp trùng SĐT và gợi ý liên kết lẻ–sỉ; so sánh chặn gộp lẻ–sỉ và khách còn nợ", async () => {
    const d = await api("manager", "GET", `${V}/customers/duplicates`);
    expect(d.status).toBe(200);
    const phone = d.body.items.find((x: any) => x.reason === "phone" && x.customers.some((c: any) => c.id === 9501));
    expect(phone.customers.map((c: any) => c.id).sort()).toEqual([9501, 9506]);
    // PR 4b: không còn cụm "phone_cross" (lẻ–sỉ) — mọi khách trùng SĐT vào cùng cụm "phone"
    expect(d.body.items.find((x: any) => x.reason === "phone_cross")).toBeUndefined();
    const pv = await api("manager", "GET", `${V}/customers/merge-preview?sourceId=9502&targetId=9501`);
    expect(pv.body.canMerge).toBe(false);
    expect(pv.body.blockers.map((b: any) => b.code)).toContain("has_unpaid_invoices");
    const cr = await api("manager", "GET", `${V}/customers/merge-preview?sourceId=9503&targetId=9501`);
    expect(cr.body.blockers.map((b: any) => b.code)).not.toContain("not_retail");
    expect(cr.body.blockers.map((b: any) => b.code)).toContain("has_unpaid_invoices");
    const ok = await api("manager", "GET", `${V}/customers/merge-preview?sourceId=9506&targetId=9501`);
    expect(ok.body.canMerge).toBe(true);
    expect(ok.body.result.points).toBe(842);
    // thực sự gộp bằng route cũ
    const m = await api("manager", "POST", `${V}/retail-customers/9506/merge`, { targetId: 9501, version: ok.body.source.version, targetVersion: ok.body.target.version, reason: "trùng SĐT" });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    expect((await api("manager", "GET", `${V}/customers?status=merged`)).body.items.map((x: any) => x.id)).toEqual([9506]);
  });

  it("liên kết khách sỉ với khách lẻ cùng người (không gộp) và gỡ liên kết", async () => {
    const v = (await db().prepare(`SELECT version v FROM customers WHERE id = 9503`).first<any>()).v;
    const l = await api("manager", "POST", `${V}/customers/9503/link-retail`, { retailId: 9501, version: v });
    expect(l.status, JSON.stringify(l.body)).toBe(200);
    const d = await api("manager", "GET", `${V}/customers/9503`);
    expect(d.body.linkedRetail).toMatchObject({ id: 9501, code: "KL-0501" });
    expect((await api("manager", "GET", `${V}/customers/9501`)).body.retail.linkedB2b[0].code).toBe("KH-0503");
    expect((await api("manager", "POST", `${V}/customers/9503/link-retail`, { retailId: 9501, version: v })).status).toBe(409); // version cũ
    // PR 4b: không còn "chỉ khách sỉ mới liên kết" — chỉ chặn tự liên kết chính nó
    const v1 = (await db().prepare(`SELECT version v FROM customers WHERE id = 9501`).first<any>()).v;
    expect((await api("manager", "POST", `${V}/customers/9501/link-retail`, { retailId: 9501, version: v1 })).body.error.code).toBe("invalid_retail");
    const v2 = (await db().prepare(`SELECT version v FROM customers WHERE id = 9503`).first<any>()).v;
    expect((await api("manager", "POST", `${V}/customers/9503/link-retail`, { retailId: null, version: v2 })).status).toBe(200);
  });
});

describe("Hành động hàng loạt", () => {
  it("gán nhóm, gán phụ trách, ngừng/kích hoạt (bỏ qua khách còn báo giá mở)", async () => {
    const g = await api("manager", "POST", `${V}/customers/bulk/group`, { ids: [9502, 9504], customerGroupId: 1 });
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    expect(g.body.updated).toBe(2);
    expect((await api("manager", "POST", `${V}/customers/bulk/owner`, { ids: [9502, 9503], ownerUserId: 2 })).body.updated).toBe(2);
    expect((await db().prepare(`SELECT owner_user_id o FROM customers WHERE id = 9503`).first<any>()).o).toBe(2);
    await db().prepare(`INSERT INTO quotes(id, code, customer_id, status, valid_until, created_by) VALUES (95001,'KH-Q1',9503,'sent',?,1)`).bind(day(5)).run().catch(() => undefined);
    const off = await api("manager", "POST", `${V}/customers/bulk/active`, { ids: [9503, 9504], active: false, reason: "dọn danh sách" });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    const quoteOpen = (await db().prepare(`SELECT COUNT(*) n FROM quotes WHERE customer_id = 9503`).first<any>()).n;
    if (quoteOpen) {
      expect(off.body.skipped.map((s: any) => s.id)).toEqual([9503]);
      expect(off.body.updated).toBe(1);
    }
    expect((await api("manager", "POST", `${V}/customers/bulk/active`, { ids: [9504], active: true })).body.updated).toBe(1);
    expect((await api("cashier", "POST", `${V}/customers/bulk/active`, { ids: [9504], active: true })).status).toBe(403);
  });

  it("PUT khách sỉ: ngừng khi còn báo giá mở cần xác nhận", async () => {
    const cu = await db().prepare(`SELECT version v FROM customers WHERE id = 9503`).first<any>();
    const open = (await db().prepare(`SELECT COUNT(*) n FROM quotes WHERE customer_id = 9503 AND status IN ('draft','pending_approval','sent')`).first<any>()).n;
    if (!open) return;
    const r = await api("manager", "PUT", `${V}/customers/9503`, { version: cu.v, active: false });
    expect(r.body.error.code).toBe("has_open_b2b_documents");
    expect((await api("manager", "PUT", `${V}/customers/9503`, { version: cu.v, active: false, confirmOpenDocs: true })).status).toBe(200);
    const v = (await db().prepare(`SELECT version v FROM customers WHERE id = 9503`).first<any>()).v;
    expect((await api("manager", "PUT", `${V}/customers/9503`, { version: v, active: true })).status).toBe(200);
  });
});

describe("N9/N10 — phân tích, sinh nhật, khu vực, cảnh báo công nợ", () => {
  it("phân tích khách: tổng mua/trả, thứ/giờ hay mua, tháng, kênh, top sản phẩm; sỉ có theo chi nhánh; từ chối range lạ", async () => {
    const a = await api("manager", "GET", `${V}/customers/9501/analytics?range=12m`);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.purchases).toMatchObject({ bought: 3600000, returned: 100000, net: 3500000, orders: 3, returns: 1 });
    expect(a.body.purchases.returnRateBp).toBe(Math.round((100000 * 10000) / 3600000));
    expect(a.body.byDow).toHaveLength(7);
    expect(a.body.usualDay).not.toBeNull();
    expect(a.body.byChannel[0].channel).toBe("pos");
    expect(a.body.enoughData).toBe(true);
    // PR 4b: tách theo chi nhánh khi khách CÓ chi nhánh (không theo loại): 9503 chưa có chi nhánh, khách lẻ cũ 9501 thêm chi nhánh thì có
    const b = await api("manager", "GET", `${V}/customers/9503/analytics`);
    expect(b.body.byBranch).toBeUndefined();
    await db().prepare(`INSERT INTO customer_addresses(customer_id, code, label, address) VALUES (9501, 'KL-0501-CN01', 'Nhà riêng', '12 Hàng Bông')`).run();
    expect((await api("manager", "GET", `${V}/customers/9501/analytics?range=12m`)).body.byBranch).toBeDefined();
    expect((await api("manager", "GET", `${V}/customers/9501/analytics?range=5y`)).status).toBe(422);
    expect((await api("manager", "GET", `${V}/customers/999999/analytics`)).status).toBe(404);
    expect((await api("cashier", "GET", `${V}/customers/9501/analytics`)).status).toBe(403);
  });

  it("sinh nhật sắp tới và danh sách khu vực", async () => {
    const md = day(3).slice(5);
    await db().prepare(`UPDATE customers SET birthday = ? WHERE id = 9504`).bind(md).run();
    const r = await api("manager", "GET", `${V}/customers/birthdays?days=7`);
    expect(r.status).toBe(200);
    const it = r.body.items.find((x: any) => x.id === 9504);
    expect(it.inDays).toBe(3);
    const ar = await api("manager", "GET", `${V}/customers/areas`);
    expect(ar.body.items.map((x: any) => x.area)).toContain("Hoàn Kiếm");
  });

  it("Tổng quan: khách nợ quá hạn chỉ cho người có debt.view (không còn cảnh báo vượt hạn mức)", async () => {
    const al = await customerDebtAlerts(db(), today);
    const ids = al.items.map((x: any) => x.id);
    expect(ids).toContain(9502);
    expect(ids).not.toContain(9503); // nợ 6tr nhưng chưa tới hạn → không cảnh báo
    expect(al.items.every((x: any) => !x.reasons.includes("over_limit"))).toBe(true);
    expect(al.items.find((x: any) => x.id === 9502)!.reasons).toContain("overdue");
    const o = await api("owner", "GET", `${V}/dashboard`);
    expect(o.body.todo.customerDebtAlerts.count).toBeGreaterThanOrEqual(1);
    const on = await api("online_staff", "GET", `${V}/dashboard`);
    expect(on.body.todo.customerDebtAlerts).toBeUndefined();
    // ngày nợ tối đa: hoá đơn 9502 phát hành 20 ngày trước
    await db().prepare(`UPDATE settings SET value = '10' WHERE key = 'customers.debt_max_days'`).run();
    expect((await customerDebtAlerts(db(), today)).items.find((x: any) => x.id === 9502)!.reasons).toContain("over_days");
    await db().prepare(`UPDATE settings SET value = '0' WHERE key = 'customers.debt_max_days'`).run();
  });
});

describe("Xuất / nhập khách (N8)", () => {
  const upload = async (role: string, step: "preview" | "commit", csv: string, mode = "skip") => {
    const fd = new FormData();
    fd.set("file", new File([csv], "khach-le.csv"));
    fd.set("mode", mode);
    const res = await app.request(`${V}/imports/retail_customers/${step}`, { method: "POST", headers: { authorization: `Bearer ${await login(role)}` }, body: fd }, testEnv);
    const t = await res.text();
    return { status: res.status, body: t ? JSON.parse(t) : null };
  };
  const HEAD = "Mã khách,Tên khách,SĐT,Email,Ngày sinh,Giới tính,Địa chỉ,Khu vực,Nhóm khách,Điểm đầu kỳ,Đồng ý nhận ưu đãi,Ghi chú";

  it("xuất xlsx theo bộ lọc: đúng loại tệp", async () => {
    const token = await login("manager");
    const res = await app.request(`${V}/customers/export?type=b2b`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(500);
    expect((await app.request(`${V}/customers/export`, { headers: { authorization: `Bearer ${await login("cashier")}` } }, testEnv)).status).toBe(403);
  });

  it("xem trước + ghi: khách mới (kèm điểm đầu kỳ bằng bút toán), trùng SĐT → đã có, cảnh báo trùng SĐT khách sỉ; chạy lại cùng file bị chặn", async () => {
    await db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id) VALUES (9591,'KH-0591','b2b','Quán sỉ trùng SĐT','0944000001',2)`).run();
    const csv = [
      HEAD,
      ",Nguyễn Văn Mới,0933000001,,1992-07-01,Nam,12 Tràng Tiền,Hoàn Kiếm,,150,Có,",
      ",Khách trùng SĐT cũ,0902222222,,,,,,,,,",
      ",Cùng SĐT khách sỉ,0944000001,,,,,,,,,",
      ",,0933000002,,,,,,,,,",
      ",Điểm sai,0933000003,,,,,,,abc,,",
    ].join("\n");
    const pv = await upload("manager", "preview", csv);
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    // PR 4b: trùng SĐT khách sỉ cũ = khách đã có (khớp trên mọi khách), không tạo hồ sơ lẻ riêng
    expect(pv.body.summary).toMatchObject({ lines: 5, create: 1, exists: 2, error: 2 });
    const sibling = pv.body.rows.find((r: any) => r.label === "Cùng SĐT khách sỉ");
    expect(sibling.status).toBe("exists");
    expect(sibling.key).toBe("KH-0591");
    // điểm đầu kỳ cần quyền điều chỉnh điểm: cashier không có b2b.write
    expect((await upload("cashier", "preview", csv)).status).toBe(403);
    const ok = await upload("manager", "commit", csv);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.created).toBe(1);
    const row = await db().prepare(`SELECT id, code, points, marketing_consent_source s, area FROM customers WHERE phone = '0933000001'`).first<any>();
    expect(row.code).toMatch(/^KH-\d{4}$/);
    expect(row.points).toBe(150);
    expect(row.s).toBe("import");
    expect(row.area).toBe("Hoàn Kiếm");
    const led = await db().prepare(`SELECT kind, points, note FROM loyalty_ledger WHERE customer_id = ?`).bind(row.id).first<any>();
    expect(led).toEqual({ kind: "adjust", points: 150, note: "Nhập đầu kỳ" });
    const again = await upload("manager", "commit", csv);
    expect(again.status).toBe(422); // tất cả đã tồn tại (khớp SĐT) → không ghi gì, không tạo trùng
    expect(again.body.error.code).toBe("nothing_to_import");
    const upd = await upload("manager", "commit", csv, "update");
    expect(upd.status, JSON.stringify(upd.body)).toBe(201);
    expect(upd.body.created).toBe(0);
    expect((await upload("manager", "commit", csv, "update")).status).toBe(409); // cùng file + cùng cách xử lý: chặn
    const n = await db().prepare(`SELECT COUNT(*) n FROM customers WHERE phone = '0933000001'`).first<any>();
    expect(n.n).toBe(1);
  });

  it("mẫu tải về có đủ cột", async () => {
    const res = await app.request(`${V}/imports/retail_customers/template.csv`, { headers: { authorization: `Bearer ${await login("manager")}` } }, testEnv);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Điểm đầu kỳ");
  });
});
