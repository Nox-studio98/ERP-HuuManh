// Gộp luồng bán hàng (lẻ + sỉ thành 1 luồng 1 bước, phản hồi khách 13/12/2026)
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { api, login, seedBase, testEnv, vatByCustomer } from "./helpers";
import { lotQty, seedSales } from "./seed-sales";
import { app } from "../src/worker/index";
import { FONT_KEYS } from "../src/worker/services/pdf";
import { processJob } from "../src/worker/services/jobs";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";

const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uid = () => `u1l-${Date.now()}-${++seq}`;
const set = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();
const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));

let custId: number;
let addrIds: number[] = [];

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli = 500000, qty_on_hand_milli = 500000 WHERE id IN (1, 2)`).run();
  await set("pos.retail_credit_enabled", "1");
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));

  // Khách hàng có MST + 3 chi nhánh + nhóm khách có % lãi gợi ý riêng
  await db().prepare(`INSERT INTO customer_groups(id, code, name, suggest_margin_bp) VALUES (980, 'nha_hang_1l', 'Nhà hàng 1L', 1000)`).run();
  const c = await api("owner", "POST", `${V}/customers`, {
    name: "Chuỗi Ốc Thuỷ",
    taxCode: "0109988776",
    customerGroupId: 980,
    paymentTermsDays: 7,
    contacts: [{ name: "Chị Thuỷ", phone: "0988111222", isReceiver: true }],
    addresses: [
      { label: "CN Trần Phú", address: "85 Trần Phú, Hà Đông", isDefault: true },
      { label: "CN Nguyễn Trãi", address: "120 Nguyễn Trãi", isDefault: false },
      { label: "CN Cầu Giấy", address: "45 Xuân Thuỷ", isDefault: false },
    ],
  });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  custId = c.body.id;
  addrIds = c.body.addresses.map((a: any) => a.id);

  // Sản phẩm 981: chưa có bảng giá, chưa từng nhập (chờ giá 0đ)
  // Sản phẩm 982: chưa có bảng giá, có giá nhập 50.000đ (gợi ý 50k × 1,10 = 55k)
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (981,'U1L-0D','Sầu riêng chờ giá','kg',0),(982,'U1L-GY','Cải thảo gợi ý','kg',0)`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (982,'LOT-U1L-982',982,1,?,?,50000,200000,200000)`).bind(now, later),
  ]);
});

describe("Bán hàng 1 luồng: không bắt buộc mở ca khi không thu tiền mặt", () => {
  it("thu ngân chưa mở ca: bán ghi nợ và chuyển khoản đều qua ngay (shift_id = null); bán tiền mặt vẫn đòi mở ca", async () => {
    const beforeLot = await lotQty(1);
    const cashFail = await api("cashier", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 100_000 }],
    });
    expect(cashFail.status).toBe(409);
    expect(cashFail.body.error.code).toBe("no_open_shift");

    const creditOk = await api("cashier", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), customerId: custId, addressId: addrIds[0],
      lines: [{ productId: 1, unit: "kg", qty: 2 }], payments: [], credit: { amount: 200_000 },
    });
    expect(creditOk.status, JSON.stringify(creditOk.body)).toBe(201);
    expect(creditOk.body.shift_id).toBeNull();
    expect(creditOk.body.status).toBe("completed");
    expect(creditOk.body.address).toMatchObject({ id: addrIds[0], label: "CN Trần Phú" });
    expect(await lotQty(1)).toBe(beforeLot - 2000);

    const tfOk = await api("cashier", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), customerId: custId,
      lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "transfer", amount: 100_000, ref: "FT-1L" }],
    });
    expect(tfOk.status, JSON.stringify(tfOk.body)).toBe(201);
    expect(tfOk.body.shift_id).toBeNull();
    expect(tfOk.body.paid_total).toBe(100_000);
  });
});

describe("Giá gợi ý theo khách + dòng chờ giá (0đ) + điền giá sau", () => {
  it("quote-batch unified trả giá gợi ý theo nhóm khách + không lộ giá vốn cho thu ngân", async () => {
    await set("b2b.suggest_before_general", "1");
    try {
      const m = await api("manager", "POST", `${V}/prices/quote-batch`, {
        productIds: [981, 982], channel: "pos", unified: true, customerId: custId, hints: true,
      });
      expect(m.status).toBe(200);
      expect(m.body.items["981"]).toBeNull();
      // 50.000 × 1,10 = 55.000
      expect(m.body.items["982"]).toMatchObject({ source: "suggested", basis: "cost", unitPrice: 55_000, marginBp: 1000, marginFrom: "group" });

      const cs = await api("cashier", "POST", `${V}/prices/quote-batch`, {
        productIds: [982], channel: "pos", unified: true, customerId: custId, hints: true,
      });
      expect(cs.status).toBe(200);
      expect(cs.body.items["982"]).toMatchObject({ source: "suggested", unitPrice: 55_000 });
      expect(cs.body.items["982"].marginBp).toBeUndefined();
      expect(cs.body.items["982"].lastCost).toBeUndefined();

      // Thu ngân bán đúng giá gợi ý mà không cần sales.price_edit
      const sold = await api("cashier", "POST", `${V}/pos/orders`, {
        clientUuid: uid(), customerId: custId,
        lines: [{ productId: 982, unit: "kg", qty: 2, unitPriceOverride: 55_000 }],
        payments: [], credit: { amount: 110_000 },
      });
      expect(sold.status, JSON.stringify(sold.body)).toBe(201);
      expect(sold.body.lines[0].unit_price).toBe(55_000);

      // Khách lẻ (type='retail', kể cả khi có nhóm mặc định 'Khách lẻ' id=1) KHÔNG bị giá gợi ý từ giá nhập hay bảng giá sỉ chung (channel='b2b') đè lên Giá chung
      const retCust = await api("manager", "POST", `${V}/pos/customers`, { name: "Khách lẻ kiểm giá", phone: "0901234982" });
      expect(retCust.status).toBe(201);
      await db().prepare(`UPDATE customers SET customer_group_id = 1 WHERE id = ?`).bind(retCust.body.id).run();
      await db().prepare(`INSERT OR IGNORE INTO price_lists(id, name, channel, kind, priority, active) VALUES (980, 'Sỉ chung test', 'b2b', 'base', 20, 1)`).run();
      await db().prepare(`INSERT OR IGNORE INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1, 982, 89000, '2026-01-01T00:00:00Z', 'active', 1)`).run();
      await db().prepare(`INSERT OR IGNORE INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (980, 982, 75000, '2026-01-01T00:00:00Z', 'active', 1)`).run();
      const qRet = await api("manager", "POST", `${V}/prices/quote-batch`, {
        productIds: [982], channel: "pos", unified: true, customerId: retCust.body.id,
      });
      expect(qRet.status).toBe(200);
      expect(qRet.body.items["982"]).toMatchObject({ source: "price_list", unitPrice: 89_000 });
      await db().prepare(`DELETE FROM prices WHERE product_id = 982`).run();
      await db().prepare(`DELETE FROM price_lists WHERE id = 980`).run();
    } finally {
      await set("b2b.suggest_before_general", "0");
    }
  });

  it("tạo đơn 0đ (chờ giá) → hiện ở GET /orders?noPrice=1 & Dashboard → quản lý điền giá → cộng nợ tự động", async () => {
    const o = await api("cashier", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), customerId: custId, addressId: addrIds[1],
      lines: [{ productId: 981, unit: "kg", qty: 3, unitPriceOverride: 0 }],
      payments: [],
    });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(o.body.total).toBe(0);
    expect(o.body.no_price_lines).toBe(1);
    const lineId = o.body.lines[0].id as number;

    const list = await api("manager", "GET", `${V}/orders?noPrice=1`);
    expect(list.body.items.some((x: any) => x.id === o.body.id && x.no_price_lines === 1)).toBe(true);

    const dash = await api("owner", "GET", `${V}/dashboard`);
    expect(dash.body.todo.b2bNoPrice.orders).toBeGreaterThanOrEqual(1);

    // Thu ngân không có quyền điền giá
    expect((await api("cashier", "POST", `${V}/orders/${o.body.id}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 80_000 }] })).status).toBe(403);

    // Đơn còn 0đ chưa được xuất HĐĐT
    const preInv = await api("owner", "POST", `${V}/orders/${o.body.id}/issue-invoice`, {});
    expect(preInv.status).toBe(422);
    expect(preInv.body.error.code).toBe("has_pending_price");

    const debtBefore = (await api("cashier", "GET", `${V}/pos/customers/${custId}/debts`)).body.outstanding as number;
    const filled = await api("owner", "POST", `${V}/orders/${o.body.id}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 80_000 }] });
    expect(filled.status, JSON.stringify(filled.body)).toBe(200);
    expect(filled.body.total).toBe(240_000);
    expect(filled.body.no_price_lines).toBe(0);
    expect(filled.body.priceAdjustment?.code).toBeTruthy();

    const debtAfter = (await api("cashier", "GET", `${V}/pos/customers/${custId}/debts`)).body.outstanding as number;
    expect(debtAfter - debtBefore).toBe(240_000);

    // Điền giá lại dòng đã có giá → 409
    const again = await api("owner", "POST", `${V}/orders/${o.body.id}/set-prices`, { lines: [{ orderLineId: lineId, unitPrice: 90_000 }] });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("line_has_price");

    const listAfter = await api("manager", "GET", `${V}/orders?noPrice=1`);
    expect(listAfter.body.items.some((x: any) => x.id === o.body.id)).toBe(false);
  });
});

describe("Chốt nhiều chi nhánh 1 bước (POST /pos/orders/batch) & In hàng loạt (POST /orders/print)", () => {
  let batchOrderIds: number[] = [];

  it("chốt 3 chi nhánh ghi nợ không cần mở ca → 3 đơn completed + 3 hoá đơn nợ + trừ kho đúng + idempotent", async () => {
    const before = await lotQty(1);
    const batchUuid = uid();
    const payload = {
      clientUuid: batchUuid,
      customerId: custId,
      paymentMode: "credit",
      orders: [
        { addressId: addrIds[0], lines: [{ productId: 1, unit: "kg", qty: 2 }] },
        { addressId: addrIds[1], lines: [{ productId: 1, unit: "kg", qty: 3 }] },
        { addressId: addrIds[2], lines: [{ productId: 1, unit: "kg", qty: 1 }] },
      ],
    };
    const r = await api("cashier", "POST", `${V}/pos/orders/batch`, payload);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.replay).toBe(false);
    expect(r.body.total).toBe(600_000);
    expect(r.body.orders).toHaveLength(3);
    expect(r.body.orders.every((x: any) => x.invoiceCode)).toBe(true);
    expect(await lotQty(1)).toBe(before - 6000);
    batchOrderIds = r.body.orders.map((x: any) => x.id);

    // Gửi lại cùng clientUuid → 200 replay, không trừ kho lần 2
    const dup = await api("cashier", "POST", `${V}/pos/orders/batch`, payload);
    expect(dup.status).toBe(200);
    expect(dup.body.replay).toBe(true);
    expect(dup.body.orders.map((x: any) => x.id)).toEqual(batchOrderIds);
    expect(await lotQty(1)).toBe(before - 6000);

    // Chế độ tiền mặt khi chưa mở ca → 409 no_open_shift
    const cashBlock = await api("cashier", "POST", `${V}/pos/orders/batch`, {
      clientUuid: uid(), customerId: custId, paymentMode: "cash",
      orders: [{ addressId: addrIds[0], lines: [{ productId: 1, unit: "kg", qty: 1 }] }],
    });
    expect(cashBlock.status).toBe(409);
    expect(cashBlock.body.error.code).toBe("no_open_shift");
  });

  it("POST /orders/print trả 1 file PDF 3 trang theo mẫu gọn; bỏ qua id không tồn tại", async () => {
    const token = await login("cashier");
    const res = await app.request(`${V}/orders/print`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ orderIds: [...batchOrderIds, 999999] }),
    }, testEnv);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/pdf");
    expect(res.headers.get("x-print-count")).toBe("3");
    expect(res.headers.get("x-print-skipped")).toBe("1");
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(3);

    const miss = await app.request(`${V}/orders/print`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ orderIds: [999999] }),
    }, testEnv);
    expect(miss.status).toBe(404);
  });

  it("GET /orders lọc theo customerId, addressId, payment (unpaid / paid)", async () => {
    const byBranch = await api("cashier", "GET", `${V}/orders?customerId=${custId}&addressId=${addrIds[2]}`);
    expect(byBranch.status).toBe(200);
    expect(byBranch.body.items.length).toBeGreaterThanOrEqual(1);
    expect(byBranch.body.items.every((o: any) => o.address_id === addrIds[2] && o.address_label === "CN Cầu Giấy")).toBe(true);

    const unpaid = await api("cashier", "GET", `${V}/orders?customerId=${custId}&payment=unpaid`);
    expect(unpaid.body.items.length).toBeGreaterThanOrEqual(3);
    expect(unpaid.body.items.every((o: any) => o.debt_outstanding > 0)).toBe(true);

    const paid = await api("cashier", "GET", `${V}/orders?customerId=${custId}&payment=paid`);
    expect(paid.body.items.length).toBeGreaterThanOrEqual(1);
    expect(paid.body.items.every((o: any) => (o.debt_outstanding ?? 0) === 0)).toBe(true);
  });
});

describe("Xuất HĐĐT theo yêu cầu (POST /orders/:id/issue-invoice)", () => {
  it("đơn đã thanh toán ngay → xuất HĐĐT với paid_at_sale = total, không tạo nợ ảo", async () => {
    await vatByCustomer(true);
    try {
      const debtBefore = (await api("cashier", "GET", `${V}/pos/customers/${custId}/debts`)).body.outstanding as number;
      // Chuỗi Ốc Thuỷ là HKD (5%): 2 kg × 100k = 200k + 10k VAT = 210k
      const o = await api("owner", "POST", `${V}/pos/orders`, {
        clientUuid: uid(), customerId: custId, addressId: addrIds[0],
        lines: [{ productId: 1, unit: "kg", qty: 2 }],
        payments: [{ method: "transfer", amount: 210_000 }],
      });
      expect(o.status, JSON.stringify(o.body)).toBe(201);
      expect(o.body.total).toBe(210_000);

      const iss = await api("owner", "POST", `${V}/orders/${o.body.id}/issue-invoice`, {});
      expect(iss.status, JSON.stringify(iss.body)).toBe(202);
      expect(iss.body).toMatchObject({ subtotal: 200_000, vatAmount: 10_000, total: 210_000, paidAtSale: 210_000, outstanding: 0 });

      // Công nợ khách không tăng
      const debtAfter = (await api("cashier", "GET", `${V}/pos/customers/${custId}/debts`)).body.outstanding as number;
      expect(debtAfter).toBe(debtBefore);

      // Xử lý job HĐĐT (FakeProvider) → issued; gọi lại → 409 already_issued
      const job = await db().prepare(`SELECT id FROM integration_jobs WHERE ref_type='invoice' AND ref_id=? ORDER BY id DESC LIMIT 1`).bind(iss.body.id).first<{ id: number }>();
      expect(job).toBeTruthy();
      const out = await processJob(testEnv, job!.id);
      expect(out.status).toBe("done");
      const again = await api("owner", "POST", `${V}/orders/${o.body.id}/issue-invoice`, {});
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe("already_issued");
    } finally {
      await vatByCustomer(false);
    }
  });

  it("đơn ghi nợ 1 phần → nâng cấp hoá đơn lên đủ dòng + VAT, vẫn giữ đúng số nợ gốc", async () => {
    const o = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(), customerId: custId, addressId: addrIds[0],
      lines: [{ productId: 1, unit: "kg", qty: 2, vatRateBp: 500 }],
      payments: [{ method: "transfer", amount: 60_000 }],
      credit: { amount: 150_000 },
    });
    expect(o.status, JSON.stringify(o.body)).toBe(201);

    const iss = await api("owner", "POST", `${V}/orders/${o.body.id}/issue-invoice`, {});
    expect(iss.status, JSON.stringify(iss.body)).toBe(202);
    expect(iss.body).toMatchObject({ subtotal: 200_000, vatAmount: 10_000, total: 210_000, paidAtSale: 60_000, outstanding: 150_000 });
    const lineCount = (await db().prepare(`SELECT COUNT(*) n FROM invoice_lines WHERE invoice_id = ?`).bind(iss.body.id).first<{ n: number }>())!.n;
    expect(lineCount).toBe(1);
  });
});
