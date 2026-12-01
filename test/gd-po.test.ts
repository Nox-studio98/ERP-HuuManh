import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";

// Nhóm Giao dịch — đợt 5: PO đặt cọc + sao chép + gợi ý đặt hàng trừ hàng đã đặt chưa về (DX-13)
const V = "/api/v1";
const db = () => testEnv.DB;

beforeAll(async () => {
  await seedBase();
  await db().batch([
    db().prepare(`INSERT INTO suppliers(id, code, name, payment_terms_days) VALUES (9441,'GP-NCC','NCC PO',7)`),
    db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9441,'GP-A','Cam GP','kg')`),
    db().prepare(`INSERT INTO product_suppliers(product_id, supplier_id, lead_time_days) VALUES (9441, 9441, 1)`),
  ]);
});

async function confirmedPo(qty = 100, cost = 20_000) {
  const c = await api("manager", "POST", `${V}/purchase-orders`, { supplierId: 9441, lines: [{ productId: 9441, qty, unitCost: cost }] });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const sent = await api("owner", "POST", `${V}/purchase-orders/${c.body.id}/approve`, {});
  const conf = await api("manager", "POST", `${V}/purchase-orders/${c.body.id}/supplier-response`, { action: "confirm", version: sent.body.version });
  expect(conf.status, JSON.stringify(conf.body)).toBe(200);
  return conf.body;
}

describe("DX-13: đặt cọc PO", () => {
  it("cọc ghi phiếu chi chưa gạch; nhận hàng tự gạch vào hoá đơn mua; cọc vượt PO / PO nháp bị chặn", async () => {
    const po = await confirmedPo(100, 20_000); // 2.000.000
    expect((await api("accountant", "POST", `${V}/purchase-orders/${po.id}/deposit`, { amount: 500_000, method: "cash", fundId: 1 })).status).toBe(403); // cần cả purchasing.approve
    const dep = await api("owner", "POST", `${V}/purchase-orders/${po.id}/deposit`, { amount: 500_000, method: "cash", fundId: 1 });
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    expect((await api("owner", "POST", `${V}/purchase-orders/${po.id}/deposit`, { amount: 1_600_000, method: "cash", fundId: 1 })).status).toBe(422);
    const list = await api("owner", "GET", `${V}/purchase-orders/${po.id}/deposits`);
    expect(list.body.items[0].remaining).toBe(500_000);
    // công nợ NCC: trả trước 500.000 chưa gạch
    expect((await api("owner", "GET", `${V}/debts/payables`)).body.items.find((x: any) => x.supplierId === 9441).unapplied).toBe(500_000);
    const r = await api("warehouse", "POST", `${V}/purchase-orders/${po.id}/receive`, { version: po.version, supplierRef: "HD-PO-1", lines: [{ poLineId: po.lines[0].id, qtyMilli: 50_000 }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const bill = (await db().prepare(`SELECT b.id, b.total FROM supplier_bills b JOIN stock_docs d ON d.id = b.stock_doc_id WHERE d.po_id = ?`).bind(po.id).first<any>())!;
    expect(bill.total).toBe(1_000_000);
    const alloc = (await db().prepare(`SELECT COALESCE(SUM(amount),0) s FROM debt_allocations WHERE bill_id = ?`).bind(bill.id).first<any>())!.s;
    expect(alloc).toBe(500_000); // cọc tự gạch
    expect((await api("owner", "GET", `${V}/purchase-orders/${po.id}/deposits`)).body.items[0].remaining).toBe(0);
    // PO nháp không đặt cọc
    const draft = await api("manager", "POST", `${V}/purchase-orders`, { supplierId: 9441, lines: [{ productId: 9441, qty: 1, unitCost: 1000 }] });
    expect((await api("owner", "POST", `${V}/purchase-orders/${draft.body.id}/deposit`, { amount: 100, method: "cash", fundId: 1 })).status).toBe(409);
  });
  it("sao chép PO: tạo nháp mới cùng NCC, dòng và số lượng như lần trước", async () => {
    const po = await confirmedPo(30, 15_000);
    const cp = await api("manager", "POST", `${V}/purchase-orders/${po.id}/copy`, {});
    expect(cp.status, JSON.stringify(cp.body)).toBe(201);
    const d = await api("manager", "GET", `${V}/purchase-orders/${cp.body.id}`);
    expect([d.body.status, d.body.supplierId, d.body.lines.length]).toEqual(["draft", 9441, 1]);
    expect(d.body.lines[0].qtyMilli).toBe(30_000);
    expect((await db().prepare(`SELECT copied_from_id c FROM purchase_orders WHERE id = ?`).bind(cp.body.id).first<any>())!.c).toBe(po.id);
  });
});

describe("DX-13: gợi ý đặt hàng trừ hàng đã đặt chưa về", () => {
  it("PO đã gửi làm giảm đề xuất và hiện cột 'đang chờ về'", async () => {
    await db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, supplier_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES ('GP-L1', 9441, 1, 9441, ?, 20000, 10000, 10000)`).bind(new Date().toISOString()).run();
    await db().prepare(`INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, user_id) SELECT id, 9441, -10000, 20000, 'sale', 'order', 1, 1 FROM lots WHERE lot_code='GP-L1'`).run();
    const before = await api("manager", "GET", `${V}/purchasing/suggestions?supplierId=9441`);
    const row0 = before.body.items.find((x: any) => x.productId === 9441);
    expect(row0.incomingMilli).toBeGreaterThan(0); // các PO ở test trước đang chờ về
    const need = await api("manager", "GET", `${V}/purchasing/suggestions?supplierId=9441&onlyNeeded=1`);
    expect(need.body.items.find((x: any) => x.productId === 9441)).toBeUndefined(); // đã đặt đủ → không đề xuất đặt lại
  });
});
