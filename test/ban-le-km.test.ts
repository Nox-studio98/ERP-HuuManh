import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";

const V = "/api/v1";
const db = () => testEnv.DB;
const line = (productId: number, qty: number) => ({ productId, unit: "kg", qty });
let n = 0;
const uuid = () => `bl-km-${Date.now()}-${++n}`;

async function activePromo(body: object) {
  const c = await api("manager", "POST", `${V}/promotions`, { startsAt: "2020-01-01", endsAt: "2099-12-31", ...body });
  expect(c.status).toBe(201);
  const s = await api("manager", "POST", `${V}/promotions/${c.body.id}/submit`);
  expect(s.body.status).toBe("active");
  return c.body.id as number;
}

let pAmount: number, pPercent: number, pBig: number, pNho: number, pCost: number;

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli=200000, qty_on_hand_milli=200000 WHERE id=1`).run();
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 });
  pAmount = await activePromo({ name: "Giảm 15k đơn từ 150k", kind: "amount", valueAmount: 15000, minOrder: 150000, channels: ["pos"] });
  pPercent = await activePromo({ name: "Giảm 10% đơn từ 150k", kind: "percent", valueBp: 1000, minOrder: 150000, channels: ["pos"] });
  pBig = await activePromo({ name: "Giảm 50k đơn từ 500k", kind: "amount", valueAmount: 50000, minOrder: 500000, channels: ["pos"] });
  pNho = await activePromo({ name: "Nho giảm 5%", kind: "percent", valueBp: 500, channels: ["pos"], items: [{ productId: 2 }] });
});

describe("gợi ý và chọn tay khuyến mãi tại quầy", () => {
  it("preview trả danh sách đủ điều kiện (tốt nhất trước) và gợi ý mua thêm", async () => {
    const r = await api("cashier", "POST", `${V}/promotions/preview`, { lines: [line(1, 2)] });
    expect(r.status).toBe(200);
    const ids = r.body.eligible.map((e: any) => e.promotionId);
    expect(ids).toEqual([pPercent, pAmount]);
    expect(r.body.eligible[0]).toMatchObject({ amount: 20000, applied: true });
    expect(r.body.eligible[1]).toMatchObject({ amount: 15000, applied: false });
    expect(r.body.discount).toBe(20000);
    const big = r.body.hints.find((h: any) => h.promotionId === pBig);
    expect(big).toMatchObject({ kind: "amount", missingAmount: 300000, benefit: expect.stringContaining("giảm 50") });
    const nho = r.body.hints.find((h: any) => h.promotionId === pNho);
    expect(nho).toMatchObject({ kind: "product", targets: ["Nho Mỹ"] });
    expect(r.body.hints.find((h: any) => h.promotionId === pAmount)).toBeUndefined();
  });

  it("chọn tay KM kém hơn: preview và đơn thật dùng đúng KM đã chọn", async () => {
    const pv = await api("cashier", "POST", `${V}/promotions/preview`, { lines: [line(1, 2)], promotionId: pAmount });
    expect(pv.body.discount).toBe(15000);
    expect(pv.body.discounts[0].promotionId).toBe(pAmount);
    expect(pv.body.eligible.find((e: any) => e.promotionId === pAmount).applied).toBe(true);
    const r = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: [line(1, 2)], promotionId: pAmount, payments: [{ method: "cash", amount: 185000 }] });
    expect(r.status).toBe(201);
    expect(r.body.discount).toBe(15000);
    const od = await db().prepare(`SELECT promotion_id p, amount a FROM order_discounts WHERE order_id=?`).bind(r.body.id).all<any>();
    expect(od.results).toEqual([{ p: pAmount, a: 15000 }]);
  });

  it("không chọn tay thì vẫn tự động lấy KM tốt nhất", async () => {
    const r = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: [line(1, 2)], payments: [{ method: "cash", amount: 180000 }] });
    expect(r.status).toBe(201);
    expect(r.body.discount).toBe(20000);
  });

  it("KM chưa đủ điều kiện hoặc không tồn tại: preview loại, đơn thật 422, không tạo đơn/trừ kho", async () => {
    const pv = await api("cashier", "POST", `${V}/promotions/preview`, { lines: [line(1, 2)], promotionId: pBig });
    expect(pv.body.rejected.some((x: any) => x.reason === "promotion_not_eligible")).toBe(true);
    expect(pv.body.discount).toBe(20000); // rơi về tự động
    const before = (await db().prepare(`SELECT COUNT(*) c FROM orders`).first<{ c: number }>())!.c;
    for (const id of [pBig, 999999]) {
      const r = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: [line(1, 2)], promotionId: id, payments: [{ method: "cash", amount: 200000 }] });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe("promotion_not_eligible");
    }
    expect((await db().prepare(`SELECT COUNT(*) c FROM orders`).first<{ c: number }>())!.c).toBe(before);
  });

  it("KM đã bị tạm dừng (hết hiệu lực) sau khi client xem trước → đơn thật bị từ chối", async () => {
    const id = await activePromo({ name: "Tạm dừng sau", kind: "amount", valueAmount: 1000, channels: ["pos"] });
    await db().prepare(`UPDATE promotions SET status='ended' WHERE id=?`).bind(id).run();
    const r = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: [line(1, 1)], promotionId: id, payments: [{ method: "cash", amount: 100000 }] });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("promotion_not_eligible");
  });

  it("KM chọn tay vẫn bị cắt để không thấp hơn giá vốn", async () => {
    pCost = await activePromo({ name: "Giảm sâu 90k", kind: "amount", valueAmount: 90000, channels: ["pos"], items: [{ productId: 1 }] });
    // 2kg táo: bán 200k, vốn 120k → giảm tối đa 80k
    const pv = await api("cashier", "POST", `${V}/promotions/preview`, { lines: [line(1, 2)], promotionId: pCost });
    expect(pv.body.discount).toBe(80000);
    const r = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: [line(1, 2)], promotionId: pCost, payments: [{ method: "cash", amount: 120000 }] });
    expect(r.status).toBe(201);
    expect(r.body.discount).toBe(80000);
  });

  it("gợi ý combo thiếu thành phần", async () => {
    const id = await activePromo({ name: "Combo táo + nho", kind: "combo", valueAmount: 250000, channels: ["pos"], items: [{ productId: 1, qtyMilli: 1000 }, { productId: 2, qtyMilli: 1000 }] });
    const r = await api("cashier", "POST", `${V}/promotions/preview`, { lines: [line(1, 1)] });
    const h = r.body.hints.find((x: any) => x.promotionId === id);
    expect(h).toMatchObject({ kind: "combo", missing: [{ name: "Nho Mỹ", qtyMilli: 1000 }] });
  });

  it("không lộ giá vốn trong phản hồi preview", async () => {
    const r = await api("cashier", "POST", `${V}/promotions/preview`, { lines: [line(1, 2)] });
    expect(JSON.stringify(r.body)).not.toMatch(/cost|unit_cost/i);
  });
});
