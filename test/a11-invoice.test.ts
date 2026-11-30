// A11-06 (thuế suất đầu hoá đơn khi lẫn mức) và A11-07 (báo cáo GTGT đếm hoá đơn không trùng).
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { loadInvoiceDoc } from "../src/worker/services/einvoice";
import { buildMisaPayload } from "../src/worker/services/einvoice/misa";

const db = () => testEnv.DB;
let seq = 0;

beforeAll(async () => {
  await seedBase();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (860,'I5','Táo 5%','kg',500),(861,'I10','Nho 10%','kg',1000),(862,'IK','Rau KCT','kg',-1)`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (860,'LOT-I5',860,1,?1,?2,1000,1000000,1000000),(861,'LOT-I10',861,1,?1,?2,1000,1000000,1000000),(862,'LOT-IK',862,1,?1,?2,1000,1000000,1000000)`).bind(now, later),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,860,10000,'2020-01-01T00:00:00Z','active',1),(1,861,10000,'2020-01-01T00:00:00Z','active',1),(1,862,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

/** Tạo đơn, giao đủ, trả về hoá đơn bán (id + code). */
async function deliver(products: { id: number; lot: string }[]) {
  const c = await api("owner", "POST", "/api/v1/customers", {
    name: `KH hđ ${++seq}`, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "N", phone: "0900000009", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
  });
  const o = await api("manager", "POST", "/api/v1/b2b/orders", {
    customerId: c.body.id, addressId: c.body.addresses[0].id, deliveryDate: addDays(vnDate(), 1), clientUuid: `a11-inv-${seq}`,
    lines: products.map((p) => ({ productId: p.id, unit: "kg", qty: 10 })),
  });
  expect(o.status).toBe(201);
  const pk = await api("warehouse", "POST", `/api/v1/b2b/orders/${o.body.id}/pick`);
  const did = pk.body.deliveryId;
  for (const p of products) await api("warehouse", "POST", `/api/v1/deliveries/${did}/scan`, { code: p.lot, qty: 10 });
  await api("warehouse", "POST", `/api/v1/deliveries/${did}/ready`, {});
  await api("warehouse", "POST", `/api/v1/deliveries/${did}/ship`, { shipper: "A" });
  const lines = (await api("manager", "GET", `/api/v1/b2b/orders/${o.body.id}`)).body.lines;
  const cf = await api("warehouse", "POST", `/api/v1/deliveries/${did}/confirm`, { receiverName: "B", lines: lines.map((l: any) => ({ orderLineId: l.id, deliveredQty: 10 })) });
  expect(cf.status).toBe(200);
  return cf.body.invoice as { id: number; code: string };
}
const headerRate = async (id: number) => (await db().prepare(`SELECT vat_rate_bp r FROM invoices WHERE id = ?`).bind(id).first<{ r: number }>())!.r;

describe("A11-06 thuế suất đầu hoá đơn", () => {
  it("lẫn 5% + KCT: đầu hoá đơn không ghi 5%; MISA ghi 'Nhiều mức', từng dòng đúng thuế", async () => {
    const inv = await deliver([{ id: 860, lot: "LOT-I5" }, { id: 862, lot: "LOT-IK" }]);
    expect(await headerRate(inv.id)).toBe(0);
    const doc = (await loadInvoiceDoc(db(), inv.id))!;
    const p = buildMisaPayload(doc);
    expect(p.VATRateName).toBe("Nhiều mức");
    expect(p.TotalVATAmount).toBe(5_000);
    expect(p.OriginalInvoiceDetails.map((l) => [l.VATRateName, l.VATAmount])).toEqual([["5%", 5_000], ["KCT", 0]]);
  });
  it("nhiều mức 5% + 10%: 'Nhiều mức'", async () => {
    const inv = await deliver([{ id: 860, lot: "LOT-I5" }, { id: 861, lot: "LOT-I10" }]);
    expect(await headerRate(inv.id)).toBe(0);
    expect(buildMisaPayload((await loadInvoiceDoc(db(), inv.id))!).VATRateName).toBe("Nhiều mức");
  });
  it("toàn KCT: ghi KCT (không phải 0%) dù tiền thuế 0", async () => {
    const inv = await deliver([{ id: 862, lot: "LOT-IK" }]);
    expect(await headerRate(inv.id)).toBe(-1);
    const p = buildMisaPayload((await loadInvoiceDoc(db(), inv.id))!);
    expect(p.VATRateName).toBe("KCT");
    expect(p.TotalVATAmount).toBe(0);
  });
  it("một mức duy nhất 10%: ghi 10%", async () => {
    const inv = await deliver([{ id: 861, lot: "LOT-I10" }]);
    expect(await headerRate(inv.id)).toBe(1000);
    expect(buildMisaPayload((await loadInvoiceDoc(db(), inv.id))!).VATRateName).toBe("10%");
  });
});

describe("A11-07 báo cáo GTGT đếm hoá đơn không trùng", () => {
  it("output.count = số hoá đơn thật, không cộng lặp theo mức thuế", async () => {
    // các hoá đơn đã tạo ở trên: 4 hoá đơn, hai trong đó nhiều mức
    const rep = await api("accountant", "GET", `/api/v1/reports/vat?period=${vnDate().slice(0, 7)}`);
    expect(rep.status).toBe(200);
    const real = (await db().prepare(`SELECT COUNT(*) n FROM invoices WHERE status <> 'cancelled' AND is_opening = 0 AND vat_by_line = 1`).first<{ n: number }>())!.n;
    expect(real).toBe(4);
    expect(rep.body.output.count).toBe(real);
    expect(rep.body.output.byRate.reduce((s: number, r: any) => s + r.count, 0)).toBeGreaterThan(real); // chứng tỏ tổng từng mức bị đếm lặp
  });
});
