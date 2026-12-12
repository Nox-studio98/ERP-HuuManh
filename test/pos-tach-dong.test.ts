import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { lotQty, seedSales } from "./seed-sales";

// Góp ý khách 12/12/2026: thêm hàng đã có trong giỏ → dòng MỚI. Máy chủ phải nhận hai dòng cùng hàng, giữ riêng từng dòng
// (order_lines, xuất kho, hoá đơn in, trả hàng theo dòng) — không gộp, không từ chối.
beforeAll(async () => { await seedBase(); await seedSales(); });

describe("POS: hai dòng cùng một hàng", () => {
  let order: any;
  it("bán 1 kg rồi 5 kg cùng hàng → hai dòng riêng, xuất kho đủ 6 kg", async () => {
    expect((await api("cashier", "POST", "/api/v1/shifts/open", { openingCash: 0 })).status).toBe(201);
    const before = await lotQty(1);
    const r = await api("cashier", "POST", "/api/v1/pos/orders", {
      clientUuid: "uuid-tach-dong-1",
      lines: [{ productId: 1, unit: "kg", qty: 1 }, { productId: 2, unit: "kg", qty: 1 }, { productId: 1, unit: "kg", qty: 5, discount: 1000 }],
      payments: [{ method: "cash", amount: 5_000_000 }],
    });
    expect(r.status).toBe(201);
    order = r.body;
    const p1 = order.lines.filter((l: any) => l.product_id === 1);
    expect(p1.map((l: any) => l.qty_milli)).toEqual([1000, 5000]);
    expect(p1.map((l: any) => l.discount)).toEqual([0, 1000]);
    expect(p1[0].id).not.toBe(p1[1].id);
    expect(await lotQty(1)).toBe(before - 6000);
    const rows = await testEnv.DB.prepare(`SELECT COUNT(*) n FROM order_lines WHERE order_id = ? AND product_id = 1`).bind(order.id).first<{ n: number }>();
    expect(rows!.n).toBe(2);
  });

  it("hoá đơn in giữ hai dòng", async () => {
    const rc = await api("cashier", "GET", `/api/v1/pos/receipt/${order.id}`);
    expect(rc.status).toBe(200);
    const name = order.lines.find((x: any) => x.product_id === 1).product_name;
    expect(rc.body.lines).toHaveLength(3);
    expect(rc.body.lines.filter((l: any) => l.name === name).map((l: any) => l.qtyMilli)).toEqual([1000, 5000]);
  });

  it("trả hàng theo từng dòng: trả hết dòng 5 kg, dòng 1 kg không bị ảnh hưởng", async () => {
    const [l1, l5] = order.lines.filter((l: any) => l.product_id === 1);
    const r = await api("cashier", "POST", `/api/v1/orders/${order.id}/return`, {
      lines: [{ orderLineId: l5.id, qty: 5, unit: "kg", restock: true, reason: "Khách đổi ý" }], refundMethod: "cash",
    });
    expect(r.status).toBe(201);
    const over = await api("cashier", "POST", `/api/v1/orders/${order.id}/return`, {
      lines: [{ orderLineId: l5.id, qty: 1, unit: "kg", restock: true, reason: "Khách đổi ý" }], refundMethod: "cash",
    });
    expect(over.status).toBe(409);
    const ok = await api("cashier", "POST", `/api/v1/orders/${order.id}/return`, {
      lines: [{ orderLineId: l1.id, qty: 1, unit: "kg", restock: true, reason: "Khách đổi ý" }], refundMethod: "cash",
    });
    expect(ok.status).toBe(201);
  });
});

describe("Đơn sỉ: hai dòng cùng một hàng", () => {
  it("lưu đơn sỉ giữ hai dòng riêng, giữ hàng đủ tổng", async () => {
    const { newCustomer, newOrder, seedProducts, db, V } = await import("./don-si-fixtures");
    await seedProducts();
    const c = await newCustomer();
    const o = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 1 }, { productId: 940, unit: "bo", qty: 5 }]);
    const d = (await api("manager", "GET", `${V}/b2b/orders/${o.id}`)).body;
    expect(d.lines.filter((l: any) => l.productId === 940).map((l: any) => l.qty)).toEqual([1, 5]);
    const r = await db().prepare(`SELECT SUM(qty_milli) q FROM reservations WHERE order_id = ? AND status = 'active'`).bind(o.id).first<{ q: number }>();
    expect(r!.q).toBe(d.lines.reduce((s: number, l: any) => s + l.qtyMilli, 0));
  });
});
