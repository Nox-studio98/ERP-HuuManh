// PR D — giảm tải backend: công nợ NCC gộp một câu lệnh, tổng quỹ một câu lệnh, soạn nhiều đơn một lần (id ≥ 900, không trùng seed)
import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { api, login, testEnv } from "./helpers";
import { addDays, supplierDebtStatus, supplierDebtStatusMany } from "../src/worker/services/debt";
import { vnDate, vnDayRangeUtc } from "../src/worker/lib/time";
import { db, newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const today = vnDate();
const d = (n: number) => addDays(today, n);
const S0 = 9300; // NCC 9300..9359
const N = 60;

/** Đếm số câu lệnh D1 (prepare) một request chạy — dùng để đo trước/sau. */
async function countQueries(role: string, path: string) {
  const token = await login(role);
  let n = 0;
  const real = testEnv.DB;
  const DB = new Proxy(real, {
    get(t, k) {
      if (k === "prepare") return (sql: string) => { n++; return t.prepare(sql); };
      const v = (t as any)[k];
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  const res = await app.request(path, { headers: { authorization: `Bearer ${token}` } }, { ...testEnv, DB } as any);
  expect(res.status).toBe(200);
  return { n, body: (await res.json()) as any };
}

beforeAll(async () => {
  await seedProducts();
  const s: D1PreparedStatement[] = [];
  let bill = 9300, pay = 9300, adj = 9300;
  for (let i = 0; i < N; i++) {
    const sid = S0 + i;
    s.push(db().prepare(`INSERT INTO suppliers(id, code, name) VALUES (?,?,?)`).bind(sid, `NCC-LM-${i}`, `NCC làm mới ${String(i).padStart(2, "0")}`));
    if (i % 6 === 5) continue; // NCC không có giao dịch → số 0
    // 3 hoá đơn: quá hạn, đến hạn trong tuần, chưa đến hạn; một hoá đơn huỷ (không tính)
    const b1 = bill++, b2 = bill++, b3 = bill++, b4 = bill++;
    s.push(db().prepare(`INSERT INTO supplier_bills(id, code, supplier_id, issue_date, due_date, total) VALUES (?,?,?,?,?,?),(?,?,?,?,?,?),(?,?,?,?,?,?)`)
      .bind(b1, `CNP-LM-${b1}`, sid, d(-30), d(-5 - (i % 4)), 100_000 + i * 1000, b2, `CNP-LM-${b2}`, sid, d(-3), d(i % 7), 200_000, b3, `CNP-LM-${b3}`, sid, d(-1), d(20 + i), 50_000));
    s.push(db().prepare(`INSERT INTO supplier_bills(id, code, supplier_id, issue_date, due_date, total, status) VALUES (?,?,?,?,?,?, 'cancelled')`).bind(b4, `CNP-LM-${b4}`, sid, d(-2), d(-1), 999_000));
    // trả một phần hoá đơn 1 + tiền trả trước chưa gạch
    if (i % 2 === 0) {
      const p = pay++;
      s.push(db().prepare(`INSERT INTO debt_payments(id, code, direction, partner_type, partner_id, fund_id, amount, method, paid_at, created_by) VALUES (?,?,'out','supplier',?,1,?,'cash',?,1)`)
        .bind(p, `PC-LM-${p}`, sid, 60_000 + i * 500, new Date().toISOString()));
      s.push(db().prepare(`INSERT INTO debt_allocations(payment_id, bill_id, amount) VALUES (?,?,?)`).bind(p, b1, 40_000));
    }
    // phiếu đã đảo: không tính
    if (i % 3 === 0) {
      const p = pay++;
      s.push(db().prepare(`INSERT INTO debt_payments(id, code, direction, partner_type, partner_id, fund_id, amount, method, paid_at, status, created_by) VALUES (?,?,'out','supplier',?,1,?,'cash',?,'reversed',1)`)
        .bind(p, `PC-LM-${p}`, sid, 30_000, new Date().toISOString()));
      s.push(db().prepare(`INSERT INTO debt_allocations(payment_id, bill_id, amount) VALUES (?,?,?)`).bind(p, b2, 30_000));
    }
    // dư có do trả hàng (một phần đã cấn vào hoá đơn 3)
    if (i % 4 === 1) {
      const a = adj++;
      s.push(db().prepare(`INSERT INTO debt_adjustments(id, code, type, partner_type, partner_id, amount, reason, created_by) VALUES (?,?,'return_credit','supplier',?,?,'trả hàng',1)`).bind(a, `DC-LM-${a}`, sid, 25_000));
      s.push(db().prepare(`INSERT INTO debt_allocations(adjustment_id, bill_id, amount) VALUES (?,?,?)`).bind(a, b3, 10_000));
    }
    // hoá đơn trả đủ → còn nợ 0 (không tính vào quá hạn)
    if (i % 5 === 0) {
      const p = pay++;
      s.push(db().prepare(`INSERT INTO debt_payments(id, code, direction, partner_type, partner_id, fund_id, amount, method, paid_at, created_by) VALUES (?,?,'out','supplier',?,1,?,'cash',?,1)`)
        .bind(p, `PC-LM-${p}`, sid, 200_000, new Date().toISOString()));
      s.push(db().prepare(`INSERT INTO debt_allocations(payment_id, bill_id, amount) VALUES (?,?,?)`).bind(p, b2, 200_000));
    }
  }
  await db().batch(s);
});

describe("Công nợ NCC: một câu lệnh GROUP BY khớp cách tính từng NCC", () => {
  it("supplierDebtStatusMany = supplierDebtStatus cho từng NCC (60 NCC, có NCC không giao dịch)", async () => {
    const ids = Array.from({ length: N }, (_, i) => S0 + i);
    const weekEnd = d(7);
    const many = await supplierDebtStatusMany(db(), ids, today, weekEnd);
    expect(many.size).toBe(N);
    let nonZero = 0;
    for (const sid of ids) {
      const old = await supplierDebtStatus(db(), sid, today);
      const due = await db().prepare(`SELECT COALESCE(SUM(os),0) AS s FROM (SELECT (b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x LEFT JOIN debt_payments xp ON xp.id = x.payment_id LEFT JOIN debt_adjustments xd ON xd.id = x.adjustment_id WHERE x.bill_id = b.id AND (xp.status = 'posted' OR xd.status = 'posted')), 0)) AS os FROM supplier_bills b WHERE b.supplier_id = ? AND b.status='open' AND b.due_date <= ?) WHERE os > 0`).bind(sid, weekEnd).first<{ s: number }>();
      const m = many.get(sid)!;
      expect({ ...m }).toEqual({ ...old, dueBy: due!.s });
      if (old.balance) nonZero++;
    }
    expect(nonZero).toBeGreaterThan(40);
    expect((await supplierDebtStatusMany(db(), [])).size).toBe(0);
  });

  it("GET /suppliers-board (50 NCC): số liệu công nợ khớp, số câu lệnh không tăng theo số NCC", async () => {
    const { n, body } = await countQueries("owner", `${V}/suppliers-board?limit=50&q=NCC-LM`);
    expect(body.items).toHaveLength(50);
    const weekEnd = d(7);
    for (const it of body.items) {
      const old = await supplierDebtStatus(db(), it.id, today);
      expect({ outstanding: it.outstanding, overdueAmount: it.overdueAmount, balance: it.balance }).toEqual({ outstanding: old.outstanding, overdueAmount: old.overdueAmount, balance: old.balance });
      expect(it.dueThisWeek).toBe((await supplierDebtStatusMany(db(), [it.id], today, weekEnd)).get(it.id)!.dueBy);
    }
    console.log(`[đo] GET /suppliers-board 50 NCC: ${n} câu lệnh D1`);
    expect(n).toBeLessThan(15);
    // vai trò không có debt.view: không có cột công nợ
    const w = await api("cashier", "GET", `${V}/suppliers-board?limit=5&q=NCC-LM`);
    if (w.status === 200) expect(w.body.items[0].balance).toBeUndefined();
  });

  it("báo cáo theo NCC: cột công nợ khớp cách tính cũ", async () => {
    const { n, body } = await countQueries("owner", `${V}/reports/sales/suppliers?from=${today}&to=${today}`);
    const mine = body.items.filter((x: any) => x.supplierId >= S0 && x.supplierId < S0 + N);
    expect(mine.length).toBeGreaterThan(40);
    for (const it of mine) expect(it.debt).toBe((await supplierDebtStatus(db(), it.supplierId)).balance);
    console.log(`[đo] GET /reports/sales/suppliers (${N}+ NCC): ${n} câu lệnh D1`);
    expect(n).toBeLessThan(15);
  });
});

describe("GET /funds/totals: 4 số khớp cách cộng sổ quỹ từng quỹ", () => {
  beforeAll(async () => {
    const at = (day: string, h = 3) => new Date(Date.parse(vnDayRangeUtc(day).from) + h * 3600_000).toISOString();
    const per = today.slice(0, 7);
    await db().batch([
      db().prepare(`INSERT INTO funds(id, store_id, code, name, type) VALUES (930,1,'COD-LM','COD','cod_clearing'),(931,1,'NH-LM2','Ngân hàng 2','bank')`),
      db().prepare(`INSERT INTO funds(id, store_id, code, name, type, active) VALUES (932,1,'TM-OFF','Quỹ ngừng','cash',0)`),
      db().prepare(`INSERT INTO orders(id, code, channel, kind, store_id, status, subtotal, total) VALUES (9390,'HD-LM-1','pos','sale',1,'completed',500000,500000),(9391,'HD-LM-2','pos','sale',1,'cancelled',70000,70000)`),
      db().prepare(`INSERT INTO payments(order_id, method, amount, fund_id, created_at) VALUES (9390,'cash',300000,1,?),(9390,'transfer',200000,2,?),(9390,'cash',-50000,1,?),(9390,'cod',400000,930,?),(9391,'cash',70000,1,?),(9390,'cash',90000,932,?)`)
        .bind(at(d(-10)), at(d(-1)), at(today, 1), at(d(-1)), at(d(-1)), at(d(-1))),
      ...[
        ["PT-LM-1", "in", 1, "BAN_HANG", 120000, d(-12)], ["PC-LM-1", "out", 1, "MAT_BANG", 80000, d(-2)], ["PC-LM-2", "out", 2, "TIEN_HANG", 45000, today],
        ["PC-LM-3", "out", 1, "LUONG", 30000, d(-1)], ["PT-LM-2", "in", 931, "BAN_HANG", 64000, d(-3)], ["PC-LM-4", "out", 931, "DIEN_NUOC", 9000, d(1)],
        ["PT-LM-3", "in", 930, "BAN_HANG", 5000, d(-1)],
      ].map(([code, dir, fund, cat, amt, day]) =>
        db().prepare(`INSERT INTO cash_vouchers(code, direction, fund_id, category_id, amount, status, period, created_by, created_at) VALUES (?,?,?,(SELECT id FROM cash_categories WHERE code = ?),?, 'posted', ?, 1, ?)`)
          .bind(code, dir, fund, cat, amt, per, at(day as string))),
      db().prepare(`INSERT INTO cash_vouchers(code, direction, fund_id, category_id, amount, status, period, created_by, created_at) VALUES ('PC-LM-X','out',1,(SELECT id FROM cash_categories WHERE code='MAT_BANG'),777000,'cancelled',?,1,?)`).bind(per, at(d(-1))),
    ]);
  });

  /** Cách cũ của màn Tài chính: tải sổ chi tiết từng quỹ rồi cộng. */
  async function oldWay(role: string, from: string, to: string, fundId?: number) {
    const funds = (await api(role, "GET", `${V}/funds`)).body.items as any[];
    const ids = fundId ? [fundId] : funds.filter((f) => f.active !== 0 && !["cod_clearing", "marketplace_clearing", "card_clearing"].includes(f.type)).map((f) => f.id);
    const t = { opening: 0, totalIn: 0, totalOut: 0, closing: 0 };
    for (const id of ids) {
      const l = (await api(role, "GET", `${V}/funds/${id}/ledger?from=${from}&to=${to}`)).body;
      t.opening += l.opening; t.totalIn += l.totalIn; t.totalOut += l.totalOut; t.closing += l.closing;
    }
    return { t, requests: 1 + ids.length };
  }

  it.each([
    ["owner", d(-5), today], ["owner", d(-30), d(-1)], ["owner", today, today], ["manager", d(-5), today], ["accountant", d(-2), d(2)],
  ])("%s %s → %s: khớp", async (role, from, to) => {
    const old = await oldWay(role, from, to);
    const r = await api(role, "GET", `${V}/funds/totals?from=${from}&to=${to}`);
    expect(r.status).toBe(200);
    expect({ opening: r.body.opening, totalIn: r.body.totalIn, totalOut: r.body.totalOut, closing: r.body.closing }).toEqual(old.t);
    expect(r.body.closing).toBe(r.body.opening + r.body.totalIn - r.body.totalOut);
  });

  it("lọc một quỹ (kể cả quỹ trung gian) khớp sổ quỹ đó; đo số request màn Tài chính", async () => {
    for (const fid of [1, 2, 930, 931]) {
      const old = await oldWay("owner", d(-5), today, fid);
      const r = await api("owner", "GET", `${V}/funds/totals?from=${d(-5)}&to=${today}&fundId=${fid}`);
      expect({ opening: r.body.opening, totalIn: r.body.totalIn, totalOut: r.body.totalOut, closing: r.body.closing }).toEqual(old.t);
    }
    const old = await oldWay("owner", d(-5), today);
    console.log(`[đo] Thẻ tổng quỹ màn Thu chi: trước ${old.requests - 1} request sổ quỹ (1/quỹ, tải toàn bộ dòng) → sau 1 request /funds/totals`);
    const { n } = await countQueries("owner", `${V}/funds/totals?from=${d(-5)}&to=${today}`);
    console.log(`[đo] GET /funds/totals: ${n} câu lệnh D1`);
  });

  it("phân quyền và kiểm tra tham số", async () => {
    expect((await api("cashier", "GET", `${V}/funds/totals?from=${today}&to=${today}`)).status).toBe(403);
    expect((await api("owner", "GET", `${V}/funds/totals?from=2026-1-1&to=${today}`)).status).toBe(422);
    expect((await api("owner", "GET", `${V}/funds/totals?to=${today}`)).status).toBe(422);
    expect((await api("owner", "GET", `${V}/funds/totals?from=${today}&to=${today}&fundId=abc`)).status).toBe(422);
    expect((await api("owner", "GET", `${V}/funds/totals?from=${today}&to=${today}&fundId=99999`)).status).toBe(404);
  });
});

describe("Soạn & giao: activeDeliveryId + soạn nhiều đơn một lần", () => {
  let cust: { id: number; addresses: { id: number }[] };
  beforeAll(async () => { cust = await newCustomer(); });
  const mk = () => newOrder(cust.id, cust.addresses[0].id, [{ productId: 940, unit: "bo", qty: 10 }, { productId: 941, unit: "kg", qty: 2 }]);

  it("danh sách đơn sỉ trả activeDeliveryId; lọc theo ngày giao + phân trang", async () => {
    const a = await mk(), b = await mk();
    const pk = await api("warehouse", "POST", `${V}/b2b/orders/${a.id}/pick`);
    expect(pk.status).toBe(201);
    const l = await api("warehouse", "GET", `${V}/b2b/orders?statuses=confirmed,preparing&customerId=${cust.id}&deliveryDate=${addDays(today, 1)}&limit=1`);
    expect(l.status).toBe(200);
    expect(l.body.items).toHaveLength(1);
    expect(l.body.nextCursor).toBeTruthy();
    const l2 = await api("warehouse", "GET", `${V}/b2b/orders?statuses=confirmed,preparing&customerId=${cust.id}&deliveryDate=${addDays(today, 1)}&limit=1&cursor=${l.body.nextCursor}`);
    const all = [...l.body.items, ...l2.body.items];
    expect(all.find((x: any) => x.id === a.id).activeDeliveryId).toBe(pk.body.deliveryId);
    expect(all.find((x: any) => x.id === b.id).activeDeliveryId).toBeNull();
    expect((await api("warehouse", "GET", `${V}/b2b/orders?customerId=${cust.id}&deliveryDate=${addDays(today, 9)}`)).body.items).toHaveLength(0);
  });

  it("POST /b2b/orders/pick-batch: một lô tạo phiếu cho mọi đơn, có audit; gửi lại cùng requestId bị chặn", async () => {
    const o1 = await mk(), o2 = await mk(), o3 = await mk();
    const body = { orderIds: [o1.id, o2.id, o3.id], requestId: `lm-req-${Date.now()}` };
    const r = await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, body);
    expect(r.status).toBe(201);
    expect(r.body.items).toHaveLength(3);
    for (const it of r.body.items) {
      const dl = await api("warehouse", "GET", `${V}/deliveries/${it.deliveryId}`);
      expect(dl.status).toBe(200);
      expect(dl.body.status).toBe("picking");
      expect(dl.body.orderId).toBe(it.orderId);
      expect(dl.body.lines).toHaveLength(2);
      expect((await api("warehouse", "GET", `${V}/b2b/orders/${it.orderId}`)).body.status).toBe("preparing");
    }
    const audits = await db().prepare(`SELECT action FROM audit_log WHERE action IN ('delivery.pick','delivery.pick_batch') AND (entity_id IN (SELECT value FROM json_each(?)) OR entity_id = ?)`)
      .bind(JSON.stringify(r.body.items.map((x: any) => x.code)), r.body.items.map((x: any) => x.code).join(",")).all<any>();
    expect(audits.results.filter((x) => x.action === "delivery.pick")).toHaveLength(3);
    expect(audits.results.filter((x) => x.action === "delivery.pick_batch")).toHaveLength(1);
    // gửi lại: đơn đã có phiếu → 409, không tạo thêm
    const again = await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, body);
    expect(again.status).toBe(409);
    const n = await db().prepare(`SELECT COUNT(*) n FROM deliveries WHERE order_id IN (?,?,?)`).bind(o1.id, o2.id, o3.id).first<{ n: number }>();
    expect(n!.n).toBe(3);
  });

  it("requestId trùng (bấm hai lần) → 409 already_done, không tạo phiếu", async () => {
    const o1 = await mk();
    const requestId = `lm-dup-${Date.now()}`;
    await db().prepare(`INSERT INTO once_keys(scope, key) VALUES ('b2b.pick_batch', ?)`).bind(requestId).run();
    const r = await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [o1.id], requestId });
    expect(r.status).toBe(409);
    expect((await db().prepare(`SELECT COUNT(*) n FROM deliveries WHERE order_id = ?`).bind(o1.id).first<{ n: number }>())!.n).toBe(0);
    expect((await api("warehouse", "GET", `${V}/b2b/orders/${o1.id}`)).body.status).toBe("confirmed");
  });

  it("có một đơn không hợp lệ → không tạo phiếu nào (cả lô)", async () => {
    const ok = await mk(), done = await mk();
    expect((await api("warehouse", "POST", `${V}/b2b/orders/${done.id}/pick`)).status).toBe(201);
    const r = await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [ok.id, done.id], requestId: `lm-bad-${Date.now()}` });
    expect(r.status).toBe(409);
    expect(r.body.error?.details?.orders?.[0]?.id ?? r.body.details?.orders?.[0]?.id).toBe(done.id);
    expect((await db().prepare(`SELECT COUNT(*) n FROM deliveries WHERE order_id = ?`).bind(ok.id).first<{ n: number }>())!.n).toBe(0);
  });

  it("phân quyền + zod", async () => {
    const o = await mk();
    expect((await api("cashier", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [o.id], requestId: "lm-perm-000001" })).status).toBe(403);
    expect((await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [], requestId: "lm-zod-000001" })).status).toBe(422);
    expect((await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [o.id, o.id], requestId: "lm-zod-000002" })).status).toBe(422);
    expect((await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [o.id] })).status).toBe(422);
    expect((await api("warehouse", "POST", `${V}/b2b/orders/pick-batch`, { orderIds: [987654], requestId: "lm-zod-000003" })).status).toBe(404);
  });
});
