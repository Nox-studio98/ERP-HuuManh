import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { ROLE_PERMS } from "../src/worker/lib/rbac";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const day = (n = 1) => addDays(vnDate(), n);
let seq = 0;
const uuid = () => `bulk-test-${Date.now()}-${++seq}`;
const lotRes = async (id: number) => (await db().prepare(`SELECT qty_reserved_milli r FROM lots WHERE id=?`).bind(id).first<{ r: number }>())!.r;

async function chain(name: string, branches: string[], over: Record<string, unknown> = {}) {
  const r = await api("owner", "POST", "/api/v1/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Người nhận", phone: "0900000002", isReceiver: true }],
    addresses: branches.map((b, i) => ({ label: b, address: `${i + 1} Phố Chi nhánh`, isDefault: i === 0 })), ...over,
  });
  expect(r.status).toBe(201);
  return { id: r.body.id as number, addr: Object.fromEntries(r.body.addresses.map((a: any) => [a.label, a.id as number])) as Record<string, number> };
}

beforeAll(async () => {
  await seedBase();
  const d = db();
  const now = new Date().toISOString();
  const soon = new Date(Date.now() + 10 * 86400_000).toISOString();
  await d.batch([
    d.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (910,'BC-TIM','Bắp cải tím','kg'),(911,'CAI-TR','Củ cải trắng','kg')`),
    d.prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (910,'LOT-BC-1',910,1,?1,?2,20000,500000,500000),(911,'LOT-CC-1',911,1,?1,?2,8000,500000,500000)`).bind(now, soon),
    d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1,910,50000,'2020-01-01T00:00:00Z','active',1),(1,911,10000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
});

const body = (c: { id: number; addr: Record<string, number> }, over: Record<string, unknown> = {}) => ({
  customerId: c.id, deliveryDate: day(), source: "sheet", clientUuid: uuid(),
  orders: [
    { addressId: c.addr["Xã Đàn"], lines: [{ productId: 910, unit: "kg", qty: 2 }, { productId: 911, unit: "kg", qty: 10 }] }, // 100k + 100k
    { addressId: c.addr["Láng Hạ"], lines: [{ productId: 910, unit: "kg", qty: 0.5 }] },                                       // 25k
    { addressId: c.addr["Kho Đức Thượng"], lines: [{ productId: 911, unit: "kg", qty: 140 }] },                                // 1,4tr
  ],
  ...over,
});
const post = (b: any, role = "manager") => api(role, "POST", "/api/v1/b2b/orders/batch", b);

describe("POST /b2b/orders/batch", () => {
  it("một lô 3 chi nhánh → 3 đơn sỉ cùng import_batch_id, giá tính ở server, giữ hàng FEFO", async () => {
    const c = await chain("Chuỗi A", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const before = await lotRes(910);
    // giá do server tính từ bảng giá (giá sửa tay: xem test "sales.price_edit" bên dưới)
    const b = body(c);
    const r = await post(b);
    expect(r.status).toBe(201);
    expect(r.body.batchId).toMatch(/^LO-\d{8}-\d{4}$/);
    expect(r.body.creditBlocked).toBe(false);
    expect(r.body.orders).toHaveLength(3);
    expect(r.body.orders.every((o: any) => o.status === "confirmed")).toBe(true);
    expect(r.body.total).toBe(200_000 + 25_000 + 1_400_000);
    const rows = (await db().prepare(`SELECT code, address_id, customer_id, delivery_date, total, import_batch_id, channel, kind FROM orders WHERE import_batch_id = ? ORDER BY id`).bind(r.body.batchId).all<any>()).results;
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((x) => x.import_batch_id))).toEqual(new Set([r.body.batchId]));
    expect(rows.map((x) => x.address_id)).toEqual([c.addr["Xã Đàn"], c.addr["Láng Hạ"], c.addr["Kho Đức Thượng"]]);
    expect(rows.every((x) => x.customer_id === c.id && x.delivery_date === day() && x.channel === "b2b" && x.kind === "sale")).toBe(true);
    expect(rows[0].code).toMatch(/^DS-\d{8}-\d{4}$/);
    expect(await lotRes(910)).toBe(before + 2500);
    expect(r.body.batch.orderCount).toBe(3);
    expect(r.body.batch.orders[0]).toMatchObject({ addressLabel: "Xã Đàn", lineCount: 2 });
    // audit
    expect(await db().prepare(`SELECT 1 FROM audit_log WHERE action='bulk_batch.create' AND entity_id=?`).bind(r.body.batchId).first()).toBeTruthy();
  });

  it("chi nhánh trùng / sản phẩm lạ / địa chỉ của khách khác → 422 và KHÔNG tạo gì (nguyên tử)", async () => {
    const c = await chain("Chuỗi B", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const other = await chain("Khách khác", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const count = async () => (await db().prepare(`SELECT COUNT(*) n FROM orders WHERE customer_id = ?`).bind(c.id).first<{ n: number }>())!.n;
    const b1 = body(c); b1.orders[1].addressId = c.addr["Xã Đàn"];
    expect((await post(b1)).body.error.code).toBe("duplicate_address");
    const b2 = body(c); b2.orders[2].lines[0].productId = 99999;
    expect((await post(b2)).status).toBe(422);
    const b3 = body(c); b3.orders[2].addressId = other.addr["Xã Đàn"];
    expect((await post(b3)).body.error.code).toBe("address_not_found");
    expect((await post(body(c, { deliveryDate: "2020-01-01" }))).body.error.code).toBe("invalid_delivery_date");
    expect((await post(body(c, { orders: [] }))).status).toBe(422);
    expect(await count()).toBe(0);
    expect((await db().prepare(`SELECT COUNT(*) n FROM import_batches WHERE customer_id = ?`).bind(c.id).first<any>()).n).toBe(0);
  });

  it("clientUuid lặp → trả lại lô cũ, không tạo trùng, không giữ hàng lần hai", async () => {
    const c = await chain("Chuỗi C", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const b = body(c);
    const first = await post(b);
    expect(first.status).toBe(201);
    const r910 = await lotRes(910);
    const again = await post(b);
    expect(again.status).toBe(200);
    expect(again.body.replay).toBe(true);
    expect(again.body.batchId).toBe(first.body.batchId);
    expect((await db().prepare(`SELECT COUNT(*) n FROM orders WHERE customer_id = ?`).bind(c.id).first<any>()).n).toBe(3);
    expect(await lotRes(910)).toBe(r910);
  });

  it("cùng khách + ngày giao đã có lô → 409 duplicate_batch; allowDuplicate cho tạo lô mới", async () => {
    const c = await chain("Chuỗi D", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const first = await post(body(c));
    expect(first.status).toBe(201);
    const second = await post(body(c));
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("duplicate_batch");
    expect(second.body.error.details.batches[0].id).toBe(first.body.batchId);
    const forced = await post(body(c, { allowDuplicate: true }));
    expect(forced.status).toBe(201);
    expect(forced.body.batchId).not.toBe(first.body.batchId);
    // ngày khác thì không cảnh báo
    expect((await post(body(c, { deliveryDate: day(3) }))).status).toBe(201);
    // lô đã huỷ không tính là trùng
    await api("manager", "POST", `/api/v1/bulk-import/batches/${first.body.batchId}/cancel`, { reason: "Nhập nhầm" });
    await api("manager", "POST", `/api/v1/bulk-import/batches/${forced.body.batchId}/cancel`, { reason: "Nhập nhầm" });
    expect((await post(body(c))).status).toBe(201);
  });

  it("hạn mức công nợ kiểm trên TỔNG lô: từng đơn dưới hạn mức nhưng tổng vượt → cả lô chờ duyệt, chưa giữ hàng", async () => {
    // 3 đơn 400k; hạn mức 1.000.000: mỗi đơn lẻ lọt, tổng 1.2tr vượt
    const c = await chain("Chuỗi E", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"], { creditLimit: 1_000_000 });
    const mk = (a: string) => ({ addressId: c.addr[a], lines: [{ productId: 910, unit: "kg", qty: 8 }] });
    const before = await lotRes(910);
    const r = await post({ customerId: c.id, deliveryDate: day(), source: "sheet", clientUuid: uuid(), orders: [mk("Xã Đàn"), mk("Láng Hạ"), mk("Kho Đức Thượng")] });
    expect(r.status).toBe(201);
    expect(r.body.creditBlocked).toBe(true);
    expect(r.body.total).toBe(1_200_000);
    expect(r.body.approvalId).toBeGreaterThan(0);
    expect(r.body.orders.map((o: any) => o.status)).toEqual(["new", "new", "new"]);
    expect(r.body.batch.status).toBe("pending_approval");
    expect(await lotRes(910)).toBe(before); // chưa giữ hàng
    const ap = await db().prepare(`SELECT type, ref_type, ref_id, status, payload_json FROM approvals WHERE id = ?`).bind(r.body.approvalId).first<any>();
    expect(ap).toMatchObject({ type: "order.credit_override", ref_type: "import_batch", ref_id: r.body.batchId, status: "pending" });
    expect(JSON.parse(ap.payload_json)).toMatchObject({ customerId: c.id, total: 1_200_000, batchId: r.body.batchId });
    // chưa duyệt: không xác nhận được cả lô
    const early = await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/confirm`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("approval_pending");
    // quản lý không duyệt được, chủ duyệt được
    expect((await api("manager", "POST", `/api/v1/approvals/${r.body.approvalId}/decide`, { decision: "approved" })).status).toBe(403);
    expect((await api("owner", "POST", `/api/v1/approvals/${r.body.approvalId}/decide`, { decision: "approved" })).status).toBe(200);
    expect(await lotRes(910)).toBe(before); // duyệt không tự giữ hàng
    const done = await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/confirm`);
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("created");
    expect(done.body.orders.map((o: any) => o.status)).toEqual(["confirmed", "confirmed", "confirmed"]);
    expect(await lotRes(910)).toBe(before + 24000);
  });

  it("lô trong hạn mức (tổng vừa đủ) → xác nhận hết; hạn mức tính cả đơn đang mở trước đó", async () => {
    const c = await chain("Chuỗi F", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"], { creditLimit: 1_500_000 });
    const ok = await post({ customerId: c.id, deliveryDate: day(), source: "sheet", clientUuid: uuid(), orders: [{ addressId: c.addr["Xã Đàn"], lines: [{ productId: 910, unit: "kg", qty: 28 }] }] }); // 1,4tr
    expect(ok.body.creditBlocked).toBe(false);
    // lô thứ hai chỉ 200k nhưng cộng với 1,4tr đang mở → 1,6tr > 1,5tr
    const r = await post({ customerId: c.id, deliveryDate: day(2), source: "sheet", clientUuid: uuid(), orders: [{ addressId: c.addr["Láng Hạ"], lines: [{ productId: 911, unit: "kg", qty: 10 }] }, { addressId: c.addr["Xã Đàn"], lines: [{ productId: 911, unit: "kg", qty: 10 }] }] });
    expect(r.body.creditBlocked).toBe(true);
  });

  it("ghép cột nhớ cho lần sau; parse-sheet ghép theo TÊN nên đổi thứ tự cột vẫn đúng", async () => {
    const c = await chain("Chuỗi G", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const tsv1 = ["TÊN NVL\tĐVT\tTỔNG SL\tXã Đàn\tNg. Khang\tLáng Hạ", "Bắp cải tím\tkg\t3\t1\t1\t1"].join("\n");
    const p1 = await api("manager", "POST", "/api/v1/bulk-import/parse-sheet", { customerId: c.id, tsv: tsv1 });
    expect(p1.status).toBe(200);
    expect(p1.body.columns.map((x: any) => [x.header, x.status, x.addressId])).toEqual([
      ["Xã Đàn", "exact", c.addr["Xã Đàn"]], ["Ng. Khang", "unmapped", null], ["Láng Hạ", "exact", c.addr["Láng Hạ"]],
    ]);
    expect(p1.body.needsAction).toBe(1);
    expect(p1.body.columns[1].candidates.map((x: any) => x.label)).toEqual(["Kho Đức Thượng"]);
    expect(p1.body.credit).toMatchObject({ creditLimit: 100_000_000, balance: 0 });
    // khách ghép "Ng. Khang" → Kho Đức Thượng khi tạo lô (nhớ lại), và bỏ cột "Cầu Giấy"
    const r = await post({
      customerId: c.id, deliveryDate: day(), source: "sheet", clientUuid: uuid(),
      orders: [{ addressId: c.addr["Kho Đức Thượng"], lines: [{ productId: 910, unit: "kg", qty: 1 }] }],
      columnsToRemember: [{ columnNorm: "Ng. Khang", columnLabel: "Ng. Khang", addressId: c.addr["Kho Đức Thượng"] }, { columnNorm: "Cầu Giấy", columnLabel: "Cầu Giấy", addressId: null }],
    });
    expect(r.status).toBe(201);
    const tsv2 = ["TÊN NVL\tĐVT\tCầu Giấy\tLáng Hạ\tNg. Khang\tXã Đàn", "Bắp cải tím\tkg\t5\t1\t2\t3"].join("\n");
    const p2 = await api("manager", "POST", "/api/v1/bulk-import/parse-sheet", { customerId: c.id, tsv: tsv2 });
    expect(p2.body.columns.map((x: any) => [x.header, x.status, x.addressId])).toEqual([
      ["Cầu Giấy", "skipped", null], ["Láng Hạ", "exact", c.addr["Láng Hạ"]], ["Ng. Khang", "saved", c.addr["Kho Đức Thượng"]], ["Xã Đàn", "exact", c.addr["Xã Đàn"]],
    ]);
    expect(p2.body.needsAction).toBe(0);
    // API bảng nhớ
    const list = await api("manager", "GET", `/api/v1/bulk-import/column-map?customerId=${c.id}`);
    expect(list.body.items.map((x: any) => [x.columnNorm, x.addressLabel, x.skipped])).toEqual([["caugiay", null, true], ["ngkhang", "Kho Đức Thượng", false]]);
    expect((await api("manager", "PUT", "/api/v1/bulk-import/column-map", { customerId: c.id, column: "Ng. Khang", addressId: c.addr["Láng Hạ"] })).status).toBe(200);
    expect((await api("manager", "PUT", "/api/v1/bulk-import/column-map", { customerId: c.id, column: "X", addressId: 999999 })).status).toBe(422);
    expect((await api("manager", "DELETE", `/api/v1/bulk-import/column-map?customerId=${c.id}&columnNorm=caugiay`)).status).toBe(200);
    expect((await api("manager", "GET", `/api/v1/bulk-import/column-map?customerId=${c.id}`)).body.items).toHaveLength(1);
  });

  it("ghi nhớ cột với địa chỉ không thuộc khách bị từ chối, cả lô không tạo", async () => {
    const c = await chain("Chuỗi H", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const other = await chain("Khách I", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const r = await post(body(c, { columnsToRemember: [{ columnNorm: "x", addressId: other.addr["Xã Đàn"] }] }));
    expect(r.status).toBe(422);
    expect((await db().prepare(`SELECT COUNT(*) n FROM orders WHERE customer_id = ?`).bind(c.id).first<any>()).n).toBe(0);
  });
});

describe("lô từ màn tạo đơn sỉ (nhiều tab chi nhánh): thuế, chiết khấu, ghi chú, khung giờ", () => {
  it("mỗi đơn mang thuế / chiết khấu dòng / ghi chú dòng / chiết khấu cả đơn + lý do / khung giờ; giá vẫn do server tính", async () => {
    const c = await chain("Chuỗi M1", ["Xã Đàn", "Láng Hạ"]);
    const b = body(c, {
      orders: [
        { addressId: c.addr["Xã Đàn"], deliveryWindow: "05:00-06:00", note: "Giao cổng sau", orderDiscount: 10_000, discountReason: "Khách thân",
          lines: [{ productId: 910, unit: "kg", qty: 2, vatRateBp: 800, discountBp: 1000, note: "Chín vừa" }, { productId: 911, unit: "kg", qty: 10, vatRateBp: null }] },
        { addressId: c.addr["Láng Hạ"], lines: [{ productId: 910, unit: "kg", qty: 1 }] },
      ],
    });
    const r = await post(b, "owner");
    expect(r.status).toBe(201);
    const o1 = r.body.orders.find((o: any) => o.addressId === c.addr["Xã Đàn"]);
    const row = await db().prepare(`SELECT note, delivery_window w, discount_reason dr, discount d, subtotal st, total t FROM orders WHERE id = ?`).bind(o1.id).first<any>();
    expect(row.note).toBe("Giao cổng sau"); expect(row.w).toBe("05:00-06:00"); expect(row.dr).toBe("Khách thân");
    // 2 kg × 50.000 = 100.000, CK 10% = 10.000 → 90.000; + 10 kg × 10.000 = 100.000 (KCT); chiết khấu cả đơn 10.000 chia theo tỷ lệ
    expect(row.d).toBe(10_000 + 10_000);
    const ls = (await db().prepare(`SELECT product_id p, vat_rate_bp v, note n, unit_price up FROM order_lines WHERE order_id = ? ORDER BY product_id`).bind(o1.id).all<any>()).results;
    expect(ls[0]).toMatchObject({ p: 910, v: 800, n: "Chín vừa", up: 50_000 });
    expect(ls[1]).toMatchObject({ p: 911, v: -1, up: 10_000 });
    expect(row.t).toBe(row.st + (await db().prepare(`SELECT SUM(vat_amount) v FROM order_lines WHERE order_id = ?`).bind(o1.id).first<any>()).v);
  });

  it("chiết khấu thiếu lý do / khung giờ lạ → 422 kèm addressId của đơn lỗi, cả lô không tạo", async () => {
    const c = await chain("Chuỗi M2", ["Xã Đàn", "Láng Hạ"]);
    const count = async () => (await db().prepare(`SELECT COUNT(*) n FROM orders WHERE customer_id = ?`).bind(c.id).first<{ n: number }>())!.n;
    const bad = body(c, { orders: [
      { addressId: c.addr["Xã Đàn"], lines: [{ productId: 910, unit: "kg", qty: 1 }] },
      { addressId: c.addr["Láng Hạ"], lines: [{ productId: 910, unit: "kg", qty: 1, discountBp: 500 }] },
    ] });
    const r = await post(bad, "owner");
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("discount_reason_required");
    expect(r.body.error.details.addressId).toBe(c.addr["Láng Hạ"]);
    const w = body(c, { orders: [{ addressId: c.addr["Xã Đàn"], deliveryWindow: "03:00-04:00", lines: [{ productId: 910, unit: "kg", qty: 1 }] }] });
    const r2 = await post(w, "owner");
    expect(r2.body.error.code).toBe("invalid_delivery_window");
    expect(r2.body.error.details.addressId).toBe(c.addr["Xã Đàn"]);
    expect(await count()).toBe(0);
  });

  it("người không có quyền sửa giá: giá client bị bỏ (đúng giá bảng giá)", async () => {
    const perms = ROLE_PERMS.accountant as Set<string>;
    perms.add("b2b.write"); // vai trò có b2b.write nhưng không có sales.price_edit
    try {
      const c = await chain("Chuỗi M3", ["Xã Đàn", "Láng Hạ"]);
      const r = await post(body(c, { orders: [{ addressId: c.addr["Xã Đàn"], lines: [{ productId: 910, unit: "kg", qty: 1, unitPrice: 1 }] }] }), "accountant");
      expect(r.status).toBe(201);
      expect(r.body.total).toBe(50_000); // đúng giá bảng giá, không phải 1
    } finally { perms.delete("b2b.write"); }
  });

  it("chủ (sales.price_edit): giá sửa tay được giữ trong lô và ghi nhật ký", async () => {
    const c = await chain("Chuỗi M3b", ["Xã Đàn", "Láng Hạ"]);
    const r = await post(body(c, { orders: [{ addressId: c.addr["Xã Đàn"], lines: [{ productId: 910, unit: "kg", qty: 1, unitPrice: 45_000 }] }] }), "owner");
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(45_000);
    const code = r.body.orders[0].code ?? (await db().prepare(`SELECT code FROM orders WHERE id = ?`).bind(r.body.orders[0].id).first<{ code: string }>())!.code;
    const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'b2b_order.price_override' AND entity_id = ?`).bind(code).first<{ after_json: string }>();
    expect(JSON.parse(a!.after_json).lines).toEqual([{ productId: 910, unit: "kg", oldPrice: 50_000, newPrice: 45_000, belowMargin: false }]);
  });
});

describe("danh sách / chi tiết / huỷ lô", () => {
  it("liệt kê, xem chi tiết và huỷ cả lô: nhả giữ tồn, đơn thành cancelled", async () => {
    const c = await chain("Chuỗi J", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const before = await lotRes(910);
    const r = await post(body(c));
    expect(await lotRes(910)).toBe(before + 2500);
    const list = await api("accountant", "GET", `/api/v1/bulk-import/batches?customerId=${c.id}`);
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({ id: r.body.batchId, orderCount: 3, status: "created", source: "sheet", customerName: "Chuỗi J", total: 1_625_000 });
    const det = await api("accountant", "GET", `/api/v1/bulk-import/batches/${r.body.batchId}`);
    expect(det.body.orders).toHaveLength(3);
    expect((await api("manager", "GET", "/api/v1/bulk-import/batches/LO-00000000-9999")).status).toBe(404);

    expect((await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/cancel`, { reason: "x" })).status).toBe(422); // lý do ≥ 3 ký tự
    const can = await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/cancel`, { reason: "Khách báo nhầm ngày" });
    expect(can.status).toBe(200);
    expect(can.body.status).toBe("cancelled");
    expect(can.body.orders.every((o: any) => o.status === "cancelled")).toBe(true);
    expect(await lotRes(910)).toBe(before);
    expect((await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/cancel`, { reason: "Lần hai" })).status).toBe(409);
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='b2b_order.cancel' AND reason='Khách báo nhầm ngày'`).first<any>()).n).toBe(3);
  });

  it("huỷ khi đã có đơn giao → 409 và KHÔNG huỷ đơn nào", async () => {
    const c = await chain("Chuỗi K", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const r = await post(body(c));
    const shipped = r.body.orders[1].id;
    await db().prepare(`UPDATE orders SET status='shipping' WHERE id = ?`).bind(shipped).run();
    const can = await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/cancel`, { reason: "Thử huỷ" });
    expect(can.status).toBe(409);
    expect(can.body.error.code).toBe("batch_has_delivered");
    expect(can.body.error.details.orders[0].id).toBe(shipped);
    const st = (await db().prepare(`SELECT status FROM orders WHERE import_batch_id = ? ORDER BY id`).bind(r.body.batchId).all<any>()).results.map((x) => x.status);
    expect(st).toEqual(["confirmed", "shipping", "confirmed"]);
    expect((await api("manager", "GET", `/api/v1/bulk-import/batches/${r.body.batchId}`)).body.status).toBe("created");
  });

  it("huỷ lô đang chờ duyệt đóng luôn yêu cầu duyệt hạn mức", async () => {
    const c = await chain("Chuỗi L", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"], { creditLimit: 100_000 });
    const r = await post(body(c));
    expect(r.body.creditBlocked).toBe(true);
    expect((await api("manager", "POST", `/api/v1/bulk-import/batches/${r.body.batchId}/cancel`, { reason: "Không lấy nữa" })).status).toBe(200);
    expect((await db().prepare(`SELECT status FROM approvals WHERE id = ?`).bind(r.body.approvalId).first<any>()).status).toBe("rejected");
  });
});

describe("lô: hàng chưa có giá bán sỉ (giá gợi ý từ giá nhập)", () => {
  it("không gửi giá → 422 no_price nói rõ chi nhánh, không tạo đơn nào; gửi đúng giá gợi ý → lưu giá đó", async () => {
    const now = new Date().toISOString();
    const soon = new Date(Date.now() + 10 * 86400_000).toISOString();
    await db().batch([
      db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (913,'XOAI-GY','Xoài gợi ý','kg')`),
      db().prepare(`INSERT OR IGNORE INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (913,'LOT-XG-1',913,1,?1,?2,30000,100000,100000)`).bind(now, soon),
    ]);
    const c = await chain("Chuỗi GY", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const sug = await api("manager", "GET", `/api/v1/prices/quote?productId=913&channel=b2b&customerId=${c.id}`);
    expect(sug.body.source).toBe("suggested");
    const price = sug.body.suggested as number;
    const thieu = body(c);
    thieu.orders[1].lines.push({ productId: 913, unit: "kg", qty: 2 } as any);
    const r1 = await post(thieu);
    expect(r1.status).toBe(422);
    expect(r1.body.error.code).toBe("no_price");
    expect(r1.body.error.details.addressId).toBe(c.addr["Láng Hạ"]);
    expect((await db().prepare(`SELECT COUNT(*) n FROM orders WHERE customer_id = ?`).bind(c.id).first<{ n: number }>())!.n).toBe(0);
    const du = body(c);
    du.orders[1].lines.push({ productId: 913, unit: "kg", qty: 2, unitPrice: price } as any);
    const r2 = await post(du);
    expect(r2.status).toBe(201);
    const lh = r2.body.orders.find((o: any) => o.addressId === c.addr["Láng Hạ"]);
    const xg = await db().prepare(`SELECT unit_price FROM order_lines WHERE order_id = ? AND product_id = 913`).bind(lh.id).first<{ unit_price: number }>();
    expect(xg!.unit_price).toBe(price);
    const bc = await db().prepare(`SELECT ol.unit_price FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE o.customer_id = ? AND o.address_id = ? AND ol.product_id = 910`).bind(c.id, c.addr["Xã Đàn"]).first<{ unit_price: number }>();
    expect(bc!.unit_price).toBe(50000);
  });
});

describe("quyền", () => {
  it("chỉ vai trò có b2b.write được đọc bảng / tạo / huỷ lô; b2b.view xem được danh sách", async () => {
    const c = await chain("Chuỗi M", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const tsv = "TÊN\tĐVT\tXã Đàn\nCam\tkg\t1";
    for (const role of ["cashier", "accountant", "warehouse"]) {
      expect((await api(role, "POST", "/api/v1/bulk-import/parse-sheet", { customerId: c.id, tsv })).status).toBe(403);
      expect((await post(body(c), role)).status).toBe(403);
      expect((await api(role, "POST", "/api/v1/bulk-import/batches/LO-1/cancel", { reason: "abc" })).status).toBe(403);
    }
    expect((await api("cashier", "GET", "/api/v1/bulk-import/batches")).status).toBe(403);
    expect((await api("warehouse", "GET", "/api/v1/bulk-import/batches")).status).toBe(200);
    expect((await api("manager", "POST", "/api/v1/bulk-import/parse-sheet", { customerId: c.id, tsv })).status).toBe(200);
  });

  it("parse-sheet: bảng hỏng → 422; khách lẻ / không tồn tại → 422", async () => {
    const c = await chain("Chuỗi N", ["Xã Đàn"]);
    expect((await api("manager", "POST", "/api/v1/bulk-import/parse-sheet", { customerId: c.id, tsv: "TÊN\tĐVT\nCam\tkg" })).body.error.code).toBe("sheet_no_branch");
    expect((await api("manager", "POST", "/api/v1/bulk-import/parse-sheet", { customerId: 999999, tsv: "a\tb" })).status).toBe(422);
  });

  it("giá xem trước theo khách, không lộ giá vốn", async () => {
    const c = await chain("Chuỗi O", ["Xã Đàn"]);
    const r = await api("manager", "POST", "/api/v1/bulk-import/prices", { customerId: c.id, items: [{ productId: 910, unit: "kg" }] });
    expect(r.status).toBe(200);
    expect(r.body.items[0]).toEqual({ productId: 910, unit: "kg", factorMilli: 1000, unitPrice: 50000 });
  });
});

describe("lô + khớp tên (aliasesToRemember / unmatchedNames)", () => {
  const aliasRows = async (cid: number) => (await db().prepare(`SELECT alias_norm, product_id, unit, uses FROM customer_product_aliases WHERE customer_id = ? ORDER BY alias_norm`).bind(cid).all<any>()).results;
  const unmatched = async (norm: string) => db().prepare(`SELECT seen_count FROM unmatched_names WHERE name_norm = ?`).bind(norm).first<{ seen_count: number }>();

  it("ghi tên riêng theo khách + tên chưa nhận ra cùng batch với lô, có audit; sản phẩm không nằm trong lô thì bỏ qua", async () => {
    const c = await chain("Chuỗi AL1", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const r = await post(body(c, {
      aliasesToRemember: [{ alias: "Bắp cải tím tươi", productId: 910 }, { alias: "Cải trắng", productId: 911, unit: "kg" }, { alias: "Hàng lạ", productId: 99999 }],
      unmatchedNames: ["Rau lạ bl1", "rau LẠ bl1", "Cải trắng"],
    }));
    expect(r.status).toBe(201);
    expect(await aliasRows(c.id)).toEqual([
      { alias_norm: "bap cai tim tuoi", product_id: 910, unit: null, uses: 1 },
      { alias_norm: "cai trang", product_id: 911, unit: "kg", uses: 1 },
    ]);
    expect((await unmatched("rau la bl1"))?.seen_count).toBe(1);
    expect(await db().prepare(`SELECT 1 FROM unmatched_name_customers WHERE name_norm = 'rau la bl1' AND customer_id = ?`).bind(c.id).first()).toBeTruthy();
    const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'customer_alias.remember' AND entity_id = ? ORDER BY id DESC LIMIT 1`).bind(String(c.id)).first<any>();
    expect(a.after_json).toContain(r.body.batchId);
    expect(a.after_json).not.toContain("99999");
    // lần sau bộ khớp tên nhận ra ngay theo tên riêng của khách này, khách khác thì không
    const m = await api("manager", "POST", "/api/v1/bulk-import/match", { customerId: c.id, names: ["Bắp cải tím tươi"] });
    expect(m.body.items[0]).toMatchObject({ status: "ok", via: "customer_alias", productId: 910 });
  });

  it("nguyên tử: lô bị từ chối (địa chỉ lạ / trùng lô) thì không ghi tên riêng và không gom tên chưa nhận ra", async () => {
    const c = await chain("Chuỗi AL2", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const other = await chain("Chuỗi AL2 khác", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const extra = { aliasesToRemember: [{ alias: "Tên rollback", productId: 910 }], unmatchedNames: ["Tên rollback bl2"] };
    const bad = body(c, extra); bad.orders[1].addressId = other.addr["Láng Hạ"];
    expect((await post(bad)).status).toBe(422);
    expect(await aliasRows(c.id)).toEqual([]);
    expect(await unmatched("ten rollback bl2")).toBeNull();
    // tạo lô thật, rồi tạo lại cùng ngày (409) và replay cùng clientUuid: không ghi / không nhân đôi
    const first = body(c, { aliasesToRemember: [{ alias: "Tên thật", productId: 910 }], unmatchedNames: ["Tên thật bl2"] });
    expect((await post(first)).status).toBe(201);
    expect((await post(first)).status).toBe(200);
    expect((await post(body(c, { aliasesToRemember: [{ alias: "Tên thật", productId: 911 }], unmatchedNames: ["Tên thật bl2"] }))).status).toBe(409);
    expect(await aliasRows(c.id)).toEqual([{ alias_norm: "ten that", product_id: 910, unit: null, uses: 1 }]);
    expect((await unmatched("ten that bl2"))?.seen_count).toBe(1);
  });

  it("quyền: vai trò không có b2b.write bị chặn, không ghi gì", async () => {
    const c = await chain("Chuỗi AL3", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    const r = await post(body(c, { aliasesToRemember: [{ alias: "Không được", productId: 910 }], unmatchedNames: ["Không được bl3"] }), "cashier");
    expect(r.status).toBe(403);
    expect(await aliasRows(c.id)).toEqual([]);
    expect(await unmatched("khong duoc bl3")).toBeNull();
  });

  it("dữ liệu sai hình dạng → 422 (alias rỗng, quá dài)", async () => {
    const c = await chain("Chuỗi AL4", ["Xã Đàn", "Láng Hạ", "Kho Đức Thượng"]);
    expect((await post(body(c, { aliasesToRemember: [{ alias: "", productId: 910 }] }))).status).toBe(422);
    expect((await post(body(c, { unmatchedNames: ["x".repeat(101)] }))).status).toBe(422);
  });
});

describe("POST /bulk-import/sheet-units", () => {
  it("quy đổi ĐVT khách ghi theo cùng quy tắc tin nhắn: lạng → kg (×0,1), đơn vị đếm có sẵn, thiếu đơn vị thì báo", async () => {
    await db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (912,'TRUNG','Trứng gà','trai')`).run();
    await db().prepare(`INSERT OR IGNORE INTO product_units(product_id, unit, factor_milli) VALUES (912,'trai',1000)`).run();
    const r = await api("manager", "POST", "/api/v1/bulk-import/sheet-units", { items: [
      { productId: 910, unit: "kg" }, { productId: 910, unit: "Lạng" }, { productId: 910, unit: null }, { productId: 912, unit: "quả" },
      { productId: 910, unit: "bìa" }, { productId: 910, unit: "xyz" }, { productId: 99999, unit: "kg" },
    ] });
    expect(r.status).toBe(200);
    const [kg, lang, none, qua, bia, xyz, nope] = r.body.items;
    expect(kg).toMatchObject({ ok: true, unit: "kg", mult: 1 });
    expect(lang).toMatchObject({ ok: true, unit: "kg", mult: 0.1 });
    expect(none).toMatchObject({ ok: true, unit: "kg", mult: 1 });
    expect(qua).toMatchObject({ ok: true, unit: "trai", mult: 1 });
    expect(bia).toMatchObject({ ok: false, unit: null, chatUnit: "bia" });
    expect(bia.hint).toContain("bìa");
    expect(xyz.ok).toBe(false);
    expect(nope.ok).toBe(false);
  });

  it("chỉ b2b.write", async () => {
    expect((await api("cashier", "POST", "/api/v1/bulk-import/sheet-units", { items: [{ productId: 910, unit: "kg" }] })).status).toBe(403);
  });
});
