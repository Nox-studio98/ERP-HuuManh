// A11-01 — doanh thu/lãi gộp/dashboard dùng tiền hàng CHƯA thuế cho đơn sỉ thuế theo dòng; trả hàng sỉ khớp hoá đơn điều chỉnh.
// Test này TỰ đặt thuế 5% và 10% (test/helpers.ts đặt mặc định 0 nên không đủ để bắt lỗi).
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const today = () => vnDate();
const q = () => `from=${today()}&to=${today()}`;

beforeAll(async () => {
  await seedBase();
  const d = db();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await d.batch([
    d.prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (850,'R5','Táo 5%','kg',500),(851,'R10','Nho 10%','kg',1000)`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (850,'LOT-R5',850,1,?1,?2,1000,1000000,1000000),(851,'LOT-R10',851,1,?1,?2,2000,1000000,1000000)`).bind(now, later),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,850,10000,'2020-01-01T00:00:00Z','active',1),(1,851,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

describe("A11-01 doanh thu đơn sỉ có thuế", () => {
  it("báo cáo dùng tiền hàng chưa thuế; trả hết → doanh thu 0, lãi gộp 0", async () => {
    const c = await api("owner", "POST", "/api/v1/customers", {
      name: "KH doanh thu", type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
      contacts: [{ name: "N", phone: "0900000009", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
    });
    const o = await api("manager", "POST", "/api/v1/b2b/orders", {
      customerId: c.body.id, addressId: c.body.addresses[0].id, deliveryDate: addDays(today(), 1), clientUuid: "a11-rev-1",
      lines: [{ productId: 850, unit: "kg", qty: 10 }, { productId: 851, unit: "kg", qty: 10 }],
    });
    expect(o.status).toBe(201);
    // 100.000 (thuế 5% = 5.000) + 100.000 (thuế 10% = 10.000)
    expect(o.body).toMatchObject({ subtotal: 200_000, vatAmount: 15_000, total: 215_000 });
    const oid = o.body.id;
    const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${oid}/pick`);
    const did = pk.body.deliveryId;
    await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code: "LOT-R5", qty: 10 });
    await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code: "LOT-R10", qty: 10 });
    await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {});
    await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "A" });
    const lines = (await api("manager", "GET", `/api/v1/b2b/orders/${oid}`)).body.lines;
    const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, {
      receiverName: "B", lines: lines.map((l: any) => ({ orderLineId: l.id, deliveredQty: 10 })),
    });
    expect(cf.status).toBe(200);
    expect(cf.body.invoice.total).toBe(215_000);

    const sums = async () => {
      const pnl = (await api("owner", "GET", `/api/v1/reports/pnl?${q()}`)).body;
      const pnlCh = (await api("owner", "GET", `/api/v1/reports/pnl?${q()}&groupBy=channel`)).body;
      const dash = (await api("owner", "GET", `/api/v1/dashboard`)).body;
      const byCh = (await api("owner", "GET", `/api/v1/reports/pnl-by-channel?${q()}`)).body;
      const sellers = (await api("owner", "GET", `/api/v1/reports/sales/sellers?${q()}&channel=b2b`)).body;
      const customers = (await api("owner", "GET", `/api/v1/reports/sales/customers?${q()}&channel=b2b`)).body;
      return { pnl, pnlCh, dash, byCh, sellers, customers };
    };
    const a = await sums();
    expect(a.pnl.salesTotal).toBe(200_000);
    expect(a.pnl.revenue).toBe(200_000);
    expect(a.pnl.grossProfit).toBe(200_000 - 30_000);
    expect(a.dash.sales.today.revenue).toBe(200_000);
    const b2bRow = a.byCh.channels.find((r: any) => r.channel === "b2b");
    expect(b2bRow.revenue).toBe(200_000);
    expect(a.sellers.totals?.sales ?? a.sellers.items.reduce((s: number, i: any) => s + i.sales, 0)).toBe(200_000);
    expect(a.customers.items.reduce((s: number, i: any) => s + i.sales, 0)).toBe(200_000);

    // trả hết hai dòng
    const ret = await api("manager", "POST", `/api/v1/b2b/orders/${oid}/returns`, {
      lines: lines.map((l: any) => ({ orderLineId: l.id, qty: 10, unit: "kg", restock: true, reason: "Hỏng" })),
    });
    expect(ret.status).toBe(201);
    expect(ret.body.invoice.total).toBe(-215_000); // hoá đơn điều chỉnh trừ cả thuế
    const z = await sums();
    expect(z.pnl.salesTotal).toBe(200_000);
    expect(z.pnl.returnsTotal).toBe(200_000);
    expect(z.pnl.revenue).toBe(0);
    expect(z.pnl.grossProfit).toBe(0);
    expect(z.dash.sales.today.revenue).toBe(0);
    expect(z.byCh.channels.find((r: any) => r.channel === "b2b").revenue).toBe(0);
  });
});
