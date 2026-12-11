import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

/** Tổng hợp công nợ theo công ty (MST) / theo cơ sở + thẻ Tổng quan. */
const V = "/api/v1";
const db = () => testEnv.DB;
const today = vnDate();
const d = (n: number) => addDays(today, n);

beforeAll(async () => {
  await seedBase();
  const inv = (id: number, cid: number, due: number, total: number, aid: number | null) =>
    db().prepare(`INSERT INTO invoices(id, code, customer_id, issue_date, due_date, subtotal, total, address_id) VALUES (?,?,?,?,?,?,?,?)`).bind(id, `HDB-TH-${id}`, cid, d(due - 15), d(due), total, total, aid);
  await db().batch([
    // Công ty A: MST 0101234567, 2 cơ sở + 1 hoá đơn chưa gán cơ sở, hạn mức 2tr (vượt)
    db().prepare(`INSERT INTO customers(id, code, type, name, tax_code, credit_limit, payment_terms_days) VALUES (5001,'KH-5001','b2b','Công ty Sen Vàng','0101234567',2000000,15)`),
    db().prepare(`INSERT INTO customer_addresses(id, customer_id, code, label, address) VALUES (601,5001,'KH-5001-CN01','CN Quảng An','1 Quảng An'),(602,5001,'KH-5001-CN02','CN Lạc Long Quân','2 LLQ')`),
    inv(7001, 5001, -10, 1_000_000, 601), inv(7002, 5001, 5, 500_000, 601), inv(7003, 5001, -3, 800_000, 602), inv(7004, 5001, 2, 300_000, null),
    // Công ty B: cùng MST với A (đang hoạt động) → cờ trùng; 1 cơ sở, nợ chưa quá hạn
    db().prepare(`INSERT INTO customers(id, code, type, name, tax_code, credit_limit, payment_terms_days) VALUES (5002,'KH-5002','b2b','Sen Vàng chi nhánh 2','0101234567',10000000,15)`),
    db().prepare(`INSERT INTO customer_addresses(id, customer_id, code, label, address) VALUES (611,5002,'KH-5002-CN01','Cơ sở Tây Hồ','3 Tây Hồ')`),
    inv(7011, 5002, 10, 400_000, 611),
    // Công ty C: MST riêng, đã trả trước 100k chưa gạch → số dư ròng < còn nợ hoá đơn
    db().prepare(`INSERT INTO customers(id, code, type, name, tax_code, credit_limit, payment_terms_days) VALUES (5003,'KH-5003','b2b','Bếp Ăn Hoà Bình','0309998887',5000000,15)`),
    db().prepare(`INSERT INTO customer_addresses(id, customer_id, code, label, address) VALUES (621,5003,'KH-5003-CN01','Bếp trung tâm','9 Láng')`),
    inv(7021, 5003, 3, 600_000, 621),
    db().prepare(`INSERT INTO debt_payments(code, direction, partner_type, partner_id, fund_id, amount, method, status, paid_at, created_by) VALUES ('PT-TH-1','in','customer',5003,2,100000,'transfer','posted','2026-12-01T00:00:00Z',1)`),
  ]);
});

const sum = (xs: any[], k: string) => xs.reduce((s, x) => s + x[k], 0);

describe("GET /debts/summary", () => {
  it("theo công ty: dư nợ, quá hạn, số cơ sở, MST, cờ trùng MST", async () => {
    const r = await api("accountant", "GET", `${V}/debts/summary?group=company`);
    expect(r.status).toBe(200);
    const a = r.body.items.find((x: any) => x.customerId === 5001);
    expect(a).toMatchObject({
      customerCode: "KH-5001", taxCode: "0101234567", outstanding: 2_600_000, balance: 2_600_000, overdueAmount: 1_800_000, oldestDue: d(-10), oldestOverdueDays: 10,
      branchCount: 2, dupTaxCode: true, dupWith: { id: 5002, code: "KH-5002" },
    });
    expect(a).not.toHaveProperty("creditLimit");
    expect(a).not.toHaveProperty("usedPct");
    expect(a).not.toHaveProperty("overLimit");
    expect(r.body.items.find((x: any) => x.customerId === 5002)).toMatchObject({ dupTaxCode: true, dupWith: { id: 5001 }, overdueAmount: 0 });
    expect(r.body.items.find((x: any) => x.customerId === 5003)).toMatchObject({ outstanding: 600_000, balance: 500_000, dupTaxCode: false, dupWith: null });
    // sắp theo dư nợ giảm dần
    expect(r.body.items[0].customerId).toBe(5001);
    expect(r.body.totals).toMatchObject({ outstanding: 3_600_000, balance: 3_500_000, overdueAmount: 1_800_000, count: 3 });
  });

  it("theo cơ sở: Σ dòng cơ sở của một công ty (kể cả Chưa gán cơ sở) = còn nợ của công ty", async () => {
    const [co, br] = await Promise.all([api("accountant", "GET", `${V}/debts/summary?group=company`), api("accountant", "GET", `${V}/debts/summary?group=branch`)]);
    expect(br.status).toBe(200);
    const rowsA = br.body.items.filter((x: any) => x.customerId === 5001);
    expect(rowsA.map((x: any) => [x.branchCode, x.branchLabel, x.outstanding, x.overdue, x.invoices])).toEqual([
      ["KH-5001-CN01", "CN Quảng An", 1_500_000, 1_000_000, 2],
      ["KH-5001-CN02", "CN Lạc Long Quân", 800_000, 800_000, 1],
      [null, "Chưa gán cơ sở", 300_000, 0, 1],
    ]);
    for (const c of co.body.items) {
      const rows = br.body.items.filter((x: any) => x.customerId === c.customerId);
      expect(sum(rows, "outstanding")).toBe(c.outstanding);
      expect(sum(rows, "overdue")).toBe(c.overdueAmount);
    }
    expect(br.body.totals.outstanding).toBe(co.body.totals.outstanding);
    expect(br.body.totals.overdueAmount).toBe(co.body.totals.overdueAmount);
    expect(br.body.totals.companies).toBe(3);
  });

  it("tìm theo MST (kể cả có khoảng trắng), mã cơ sở; lọc quá hạn; xuất Excel", async () => {
    const byTax = await api("accountant", "GET", `${V}/debts/summary?group=company&q=${encodeURIComponent("0309 998")}`);
    expect(byTax.body.items.map((x: any) => x.customerId)).toEqual([5003]);
    const byBranchCode = await api("accountant", "GET", `${V}/debts/summary?group=company&q=KH-5002-CN01`);
    expect(byBranchCode.body.items.map((x: any) => x.customerId)).toEqual([5002]);
    const br = await api("accountant", "GET", `${V}/debts/summary?group=branch&q=Quảng An`);
    expect(br.body.items.map((x: any) => x.branchCode)).toEqual(["KH-5001-CN01"]);
    const brTax = await api("accountant", "GET", `${V}/debts/summary?group=branch&q=0101234567`);
    expect(new Set(brTax.body.items.map((x: any) => x.customerId))).toEqual(new Set([5001, 5002]));
    const od = await api("accountant", "GET", `${V}/debts/summary?group=branch&overdueOnly=1`);
    expect(od.body.items.every((x: any) => x.overdue > 0)).toBe(true);
    expect(od.body.items).toHaveLength(2);
    const odc = await api("accountant", "GET", `${V}/debts/summary?group=company&overdueOnly=1`);
    expect(odc.body.items.map((x: any) => x.customerId)).toEqual([5001]);
    // /debts/receivables cũng tìm được theo MST
    const rec = await api("accountant", "GET", `${V}/debts/receivables?q=0309998887`);
    expect(rec.body.items.map((x: any) => x.customerId)).toEqual([5003]);
    expect(rec.body.items[0].taxCode).toBe("0309998887");
    const { login } = await import("./helpers");
    const { app } = await import("../src/worker/index");
    const tok = await login("accountant");
    const x = await app.request(`${V}/debts/summary?group=branch&format=xlsx`, { headers: { authorization: `Bearer ${tok}` } }, testEnv);
    expect(x.status).toBe(200);
    expect(x.headers.get("content-type")).toContain("spreadsheetml");
    expect(x.headers.get("content-disposition")).toContain("cong-no-theo-co-so_");
    expect((await x.arrayBuffer()).byteLength).toBeGreaterThan(500);
  });

  it("phân quyền: không có debt.view → 403; tham số sai → 422", async () => {
    expect((await api("cashier", "GET", `${V}/debts/summary`)).status).toBe(403);
    expect((await api("online_staff", "GET", `${V}/debts/summary?group=branch`)).status).toBe(403);
    expect((await api("warehouse", "GET", `${V}/debts/summary`)).status).toBe(200);
    expect((await api("accountant", "GET", `${V}/debts/summary?group=x`)).status).toBe(422);
  });
});

describe("Tổng quan: thẻ Công nợ phải thu", () => {
  it("có debt.view: tổng phải thu, quá hạn, top 5; không có quyền: không có khoá", async () => {
    const r = await api("owner", "GET", `${V}/dashboard`);
    expect(r.status).toBe(200);
    expect(r.body.receivables).toMatchObject({ total: 3_500_000, overdue: 1_800_000, debtors: 3, overdueCustomers: 1 });
    expect(r.body.receivables).not.toHaveProperty("overLimit");
    expect(r.body.receivables.top.map((x: any) => x.id)).toEqual([5001, 5003, 5002]);
    expect(r.body.receivables.top[0]).toMatchObject({ code: "KH-5001", balance: 2_600_000, overdueAmount: 1_800_000 });
    expect(r.body.todo.customerDebtAlerts.items.map((x: any) => x.id)).toContain(5001);
    const cs = await api("cashier", "GET", `${V}/dashboard`);
    expect(cs.status).toBe(200);
    expect(cs.body).not.toHaveProperty("receivables");
    expect(cs.body.todo).not.toHaveProperty("customerDebtAlerts");
  });
});
