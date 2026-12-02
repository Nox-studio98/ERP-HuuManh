// Dữ liệu dùng chung cho test nhóm bán sỉ (id ≥ 900, không trùng seed)
import { expect } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

export const V = "/api/v1";
export const db = () => testEnv.DB;
let seq = 0;
export const uuid = () => `ds-fx-${Date.now()}-${++seq}`;
export const next = () => ++seq;

/** Hàng 940 (giá 5.000đ/bó, tồn 5.000 bó) và 941 (giá 8.000đ/kg, tồn 500 kg). */
export async function seedProducts() {
  await seedBase();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (940,'FX-BO','Bó hành FX','bo'),(941,'FX-RAU','Rau cải FX','kg')`),
    db().prepare(`INSERT OR IGNORE INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (940,'LOT-FX-BO',940,1,?1,?2,3000,5000000,5000000),(941,'LOT-FX-RAU',941,1,?1,?2,5000,500000,500000)`).bind(now, later),
    db().prepare(`INSERT OR IGNORE INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,940,5000,'2020-01-01T00:00:00Z','active',1),(1,941,8000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
}

export async function newCustomer(extra: Record<string, unknown> = {}, branches = 2) {
  const c = await api("owner", "POST", `${V}/customers`, {
    name: `KH sỉ ${next()}`, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "N", phone: "0900000003", isReceiver: true }],
    addresses: Array.from({ length: branches }, (_, i) => ({ label: `CN${i + 1}`, address: `${i + 1} Lê Lợi`, isDefault: i === 0 })),
    ...extra,
  });
  expect(c.status).toBe(201);
  return c.body as { id: number; addresses: { id: number }[] };
}

export const tomorrow = () => addDays(vnDate(), 1);

export async function newOrder(cid: number, addressId: number, lines: { productId: number; unit: string; qty: number; unitPrice?: number }[], deliveryDate = tomorrow(), role = "manager") {
  const o = await api(role, "POST", `${V}/b2b/orders`, { customerId: cid, addressId, deliveryDate, clientUuid: uuid(), lines });
  expect(o.status).toBe(201);
  return o.body as { id: number; code: string };
}

/** Giao đủ một đơn, trả hoá đơn; `paid` = số khách trả ngay. */
export async function deliver(oid: number, paid = 0) {
  const lines = (await api("manager", "GET", `${V}/b2b/orders/${oid}`)).body.lines as any[];
  const pick = await api("warehouse", "POST", `${V}/b2b/orders/${oid}/pick`);
  expect(pick.status).toBe(201);
  const did = pick.body.deliveryId;
  await api("warehouse", "POST", `${V}/deliveries/${did}/ready`, { reason: "soạn đủ" });
  await api("warehouse", "POST", `${V}/deliveries/${did}/ship`, { shipper: "Ba" });
  const cf = await api("warehouse", "POST", `${V}/deliveries/${did}/confirm`, { receiverName: "T", lines: lines.map((l) => ({ orderLineId: l.id, deliveredQty: l.qty ?? l.qtyMilli / 1000 })), ...(paid ? { paid: { method: "cash", amount: paid } } : {}) });
  expect(cf.status).toBe(200);
  return { invId: cf.body.invoice.id as number, deliveryId: did as number };
}
