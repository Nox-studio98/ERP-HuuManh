// Cập nhật giá đơn hàng cũ theo Bảng giá khách hàng (nhóm / giá riêng)
import { beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { api, login, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { app } from "../src/worker/index";
import { FONT_KEYS } from "../src/worker/services/pdf";
import { customerDebtStatus } from "../src/worker/services/debt";
import { customerDebtBulk } from "../src/worker/services/customer-query";
import { vnDate } from "../src/worker/lib/time";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";

const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uid = () => `rpr-${Date.now()}-${++seq}`;
const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const set = (k: string, v: string) =>
  db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();

async function setListPrice(priceListId: number, productId: number, unitPrice: number) {
  await db()
    .prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (?,?,?,'2025-01-01T00:00:00Z','active',1)`)
    .bind(priceListId, productId, unitPrice)
    .run();
}

async function assertDebtParity(customerId: number) {
  const today = vnDate();
  const single = await customerDebtStatus(db(), customerId, today);
  const bulk = (await customerDebtBulk(db(), today, [customerId])).get(customerId);
  expect(bulk).toBeTruthy();
  expect(bulk!.outstanding).toBe(single.outstanding);
  expect(bulk!.balance).toBe(single.balance);
  return single;
}

let grpAId: number;
let grpBId: number;
let plGrpAId: number;
let plGrpBId: number;
let custAId: number;
let custBId: number;

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli = 500000, qty_on_hand_milli = 500000 WHERE id IN (1, 2)`).run();
  await set("pos.retail_credit_enabled", "1");
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));

  // Thêm sản phẩm 990 (Cam sành) không nằm trong bảng giá nhóm để kiểm tra giữ nguyên giá cũ
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, vat_rate_bp) VALUES (990,'RPR-CAM','Cam sành','kg',0)`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (990,'LOT-RPR-990',990,1,?,?,40000,500000,500000)`).bind(now, later),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,990,80000,'2020-01-01T00:00:00Z','active',1)`),
    db().prepare(`INSERT INTO customer_groups(id, code, name) VALUES (991,'rpr_si_a','Sỉ nhóm A'),(992,'rpr_si_b','Sỉ nhóm B')`),
  ]);
  grpAId = 991;
  grpBId = 992;

  const plA = await api("owner", "POST", `${V}/price-lists`, {
    name: "Bảng giá nhóm A",
    channel: "all",
    kind: "group",
    customerGroupId: grpAId,
    priority: 30,
  });
  expect(plA.status, JSON.stringify(plA.body)).toBe(201);
  plGrpAId = plA.body.id;

  const plB = await api("owner", "POST", `${V}/price-lists`, {
    name: "Bảng giá nhóm B",
    channel: "all",
    kind: "group",
    customerGroupId: grpBId,
    priority: 30,
  });
  expect(plB.status, JSON.stringify(plB.body)).toBe(201);
  plGrpBId = plB.body.id;

  // Giá ban đầu: nhóm A (Táo 95k, Nho 190k); nhóm B (Táo 92k)
  await setListPrice(plGrpAId, 1, 95_000);
  await setListPrice(plGrpAId, 2, 190_000);
  await setListPrice(plGrpBId, 1, 92_000);

  const cA = await api("owner", "POST", `${V}/customers`, {
    name: "Nhà hàng An Khang",
    type: "b2b",
    taxType: "company",
    taxCode: "0109911001",
    customerGroupId: grpAId,
    paymentTermsDays: 15,
    addresses: [{ label: "CN1", address: "10 Nguyễn Trãi", isDefault: true }],
  });
  expect(cA.status, JSON.stringify(cA.body)).toBe(201);
  custAId = cA.body.id;

  const cB = await api("owner", "POST", `${V}/customers`, {
    name: "Quán Bình Minh",
    type: "b2b",
    taxType: "company",
    taxCode: "0109911002",
    customerGroupId: grpBId,
    paymentTermsDays: 15,
    addresses: [{ label: "CN1", address: "20 Cầu Giấy", isDefault: true }],
  });
  expect(cB.status, JSON.stringify(cB.body)).toBe(201);
  custBId = cB.body.id;
});

describe("1. Giảm giá & tăng giá đơn công nợ (kèm VAT 5%), ưu tiên bảng giá riêng > nhóm, in lại PDF", () => {
  it("cập nhật giá giảm rồi tăng theo bảng giá nhóm & giá riêng + đồng bộ hoá đơn/công nợ/PDF", async () => {
    // Tạo 1 đơn công nợ cho khách A: 2kg Táo (95k) + 1kg Nho (190k), VAT 5% → net 380k + VAT 19k = 399k
    const o = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      lines: [
        { productId: 1, unit: "kg", qty: 2, vatRateBp: 500 },
        { productId: 2, unit: "kg", qty: 1, vatRateBp: 500 },
      ],
      payments: [],
      credit: { amount: 399_000 },
    });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(o.body.total).toBe(399_000);
    const orderId = o.body.id as number;
    const debt0 = await assertDebtParity(custAId);

    // Giảm giá Táo trên bảng giá nhóm A: 95k → 80k (giảm 15k × 2kg = -30k net, -1.5k VAT = -31.5k total)
    await setListPrice(plGrpAId, 1, 80_000);

    const pv = await api("owner", "POST", `${V}/orders/reprice-by-pricelist/preview`, {
      orderIds: [orderId],
      mode: "customer_auto",
    });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.totals.selectedOrdersCount).toBe(1);
    expect(pv.body.totals.oldTotal).toBe(399_000);
    expect(pv.body.totals.newTotal).toBe(367_500);
    expect(pv.body.totals.deltaTotal).toBe(-31_500);
    expect(pv.body.expectedDeltaTotal).toBe(-31_500);

    // Stale expectedDeltaTotal → 409 price_preview_stale
    const stale = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [orderId],
      mode: "customer_auto",
      reason: "Thử lệch delta",
      expectedDeltaTotal: -10_000,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("price_preview_stale");

    // Áp dụng giảm giá thật
    const ap = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [orderId],
      mode: "customer_auto",
      reason: "Khách thoả thuận giảm giá Táo tháng này",
      expectedDeltaTotal: pv.body.expectedDeltaTotal,
    });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);
    expect(ap.body.updatedOrderIds).toEqual([orderId]);
    expect(ap.body.adjustments[0].code).toMatch(/^DCG-\d{8}-\d{4}$/);

    // Kiểm tra orders, order_lines, invoices, payments(credit), công nợ parity
    const ord = await db().prepare(`SELECT subtotal, total FROM orders WHERE id = ?`).bind(orderId).first<any>();
    expect(ord.total).toBe(367_500);
    const inv = await db().prepare(`SELECT subtotal, vat_amount, total FROM invoices WHERE order_id = ? AND kind='sale'`).bind(orderId).first<any>();
    expect(inv.total).toBe(367_500);
    const pay = await db().prepare(`SELECT amount FROM payments WHERE order_id = ? AND method='credit'`).bind(orderId).first<any>();
    expect(pay.amount).toBe(367_500);
    const debt1 = await assertDebtParity(custAId);
    expect(debt1.balance - debt0.balance).toBe(-31_500);

    // Kiểm tra badge endpoint & lịch sử điều chỉnh
    const idsRes = await api("owner", "GET", `${V}/orders/price-adjusted-ids?ids=${orderId},999999`);
    expect(idsRes.status).toBe(200);
    expect(idsRes.body.ids).toEqual([orderId]);

    const hist = await api("owner", "GET", `${V}/orders/${orderId}/price-adjustments`);
    expect(hist.status).toBe(200);
    expect(hist.body.items).toHaveLength(1);
    expect(hist.body.items[0].items[0]).toMatchObject({ productId: 1, oldUnitPrice: 95_000, newUnitPrice: 80_000 });

    // Bảng giá RIÊNG của khách A đặt Táo = 90k (tăng 10k so với 80k) → ưu tiên hơn bảng giá nhóm (80k)
    const priv = await api("owner", "PUT", `${V}/customers/${custAId}/prices`, {
      items: [{ productId: 1, unitPrice: 90_000 }],
      note: "Đặt giá riêng tăng nhẹ",
    });
    expect(priv.status, JSON.stringify(priv.body)).toBe(200);

    const apUp = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [orderId],
      mode: "customer_auto",
      reason: "Áp giá riêng mới cho Táo",
    });
    expect(apUp.status, JSON.stringify(apUp.body)).toBe(201);
    expect(apUp.body.totals.deltaTotal).toBe(21_000); // +20k net + 1k VAT
    const debt2 = await assertDebtParity(custAId);
    expect(debt2.balance - debt1.balance).toBe(21_000);

    // In lại hoá đơn A4 PDF sau khi cập nhật giá → 200 PDF 1 trang hợp lệ
    const token = await login("owner");
    const pdfRes = await app.request(
      `${V}/orders/print`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ orderIds: [orderId] }),
      },
      testEnv,
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toContain("application/pdf");
    const pdf = await PDFDocument.load(new Uint8Array(await pdfRes.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(1);

    // Dọn giá riêng để các test sau dùng bảng giá nhóm A sạch
    await db().prepare(`UPDATE price_lists SET active = 0 WHERE kind = 'customer' AND customer_id = ?`).bind(custAId).run();
  });
});

describe("2. Chọn nhiều đơn của nhiều khách thuộc 2 nhóm khác nhau trong 1 lần + không ghi đè món ngoài bảng", () => {
  it("mỗi khách tự áp bảng giá nhóm của mình, món ngoài bảng giá nhóm giữ nguyên khi includeBaseFallback=false", async () => {
    // Khôi phục giá nhóm A = 95k, nhóm B = 92k; tạo 2 đơn kèm Cam sành (productId=990, giá 80k ở Giá chung, KHÔNG có trong bảng nhóm)
    await setListPrice(plGrpAId, 1, 95_000);
    await setListPrice(plGrpBId, 1, 92_000);

    const oA = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      lines: [
        { productId: 1, unit: "kg", qty: 2 }, // 190k
        { productId: 990, unit: "kg", qty: 1, unitPriceOverride: 75_000 }, // giá cũ 75k (khác Giá chung 80k)
      ],
      payments: [],
      credit: { amount: 265_000 },
    });
    expect(oA.status, JSON.stringify(oA.body)).toBe(201);

    const oB = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custBId,
      lines: [{ productId: 1, unit: "kg", qty: 3 }], // 3 × 92k = 276k
      payments: [],
      credit: { amount: 276_000 },
    });
    expect(oB.status, JSON.stringify(oB.body)).toBe(201);

    // Đổi giá nhóm A: Táo 95k → 85k (-20k), nhóm B: Táo 92k → 72k (-60k)
    await setListPrice(plGrpAId, 1, 85_000);
    await setListPrice(plGrpBId, 1, 72_000);

    const ap = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [oA.body.id, oB.body.id],
      mode: "customer_auto",
      includeBaseFallback: false,
      reason: "Cập nhật hàng loạt 2 nhóm sỉ",
    });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);
    expect(ap.body.adjustments).toHaveLength(2);
    expect(ap.body.totals.deltaTotal).toBe(-80_000);

    // Đơn A: Táo → 85k (170k), Cam sành GIỮ NGUYÊN 75k (KHÔNG bị Giá chung 80k đè!) → total = 245k
    const rowA = await db().prepare(`SELECT total FROM orders WHERE id = ?`).bind(oA.body.id).first<any>();
    expect(rowA.total).toBe(245_000);
    const camLine = await db().prepare(`SELECT unit_price FROM order_lines WHERE order_id = ? AND product_id = 990`).bind(oA.body.id).first<any>();
    expect(camLine.unit_price).toBe(75_000);

    // Đơn B: Táo → 72k × 3 = 216k
    const rowB = await db().prepare(`SELECT total FROM orders WHERE id = ?`).bind(oB.body.id).first<any>();
    expect(rowB.total).toBe(216_000);

    await assertDebtParity(custAId);
    await assertDebtParity(custBId);
  });
});

describe("3. Cờ chọn lọc: excludeProductIds, excludeOrderIds, skipManualOverrides, includePendingZero", () => {
  it("bảo vệ dòng sửa tay khi skipManualOverrides=true và điền dòng chờ giá 0đ khi includePendingZero=true", async () => {
    await setListPrice(plGrpAId, 1, 85_000);
    await setListPrice(plGrpAId, 2, 175_000);

    // Đơn 1: Táo sửa tay 99k (price_list_id=NULL) + Nho chờ giá 0đ
    const o1 = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      overrideReason: "Tạo đơn chờ chốt giá Nho",
      lines: [
        { productId: 1, unit: "kg", qty: 1, unitPriceOverride: 99_000 },
        { productId: 2, unit: "kg", qty: 1, unitPriceOverride: 0 },
      ],
      payments: [],
      credit: { amount: 99_000 },
    });
    expect(o1.status, JSON.stringify(o1.body)).toBe(201);

    // Đơn 2: để kiểm tra excludeOrderIds
    const o2 = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      overrideReason: "Tạo đơn 2 chờ chốt giá Nho",
      lines: [{ productId: 2, unit: "kg", qty: 1, unitPriceOverride: 0 }],
      payments: [],
    });
    expect(o2.status, JSON.stringify(o2.body)).toBe(201);

    // Preview với skipManualOverrides=true + includePendingZero=true + excludeOrderIds=[o2]
    const pv = await api("owner", "POST", `${V}/orders/reprice-by-pricelist/preview`, {
      orderIds: [o1.body.id, o2.body.id],
      mode: "customer_auto",
      skipManualOverrides: true,
      includePendingZero: true,
      excludeOrderIds: [o2.body.id],
    });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.totals.selectedOrdersCount).toBe(1);
    expect(pv.body.totals.deltaTotal).toBe(175_000); // chỉ điền dòng Nho 0đ → 175k, Táo sửa tay 99k được giữ nguyên!

    const ap = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [o1.body.id, o2.body.id],
      mode: "customer_auto",
      skipManualOverrides: true,
      includePendingZero: true,
      excludeOrderIds: [o2.body.id],
      reason: "Điền dòng 0đ và giữ nguyên dòng sửa tay",
    });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);
    expect(ap.body.updatedOrderIds).toEqual([o1.body.id]);

    const lTao = await db().prepare(`SELECT unit_price FROM order_lines WHERE order_id = ? AND product_id = 1`).bind(o1.body.id).first<any>();
    const lNho = await db().prepare(`SELECT unit_price FROM order_lines WHERE order_id = ? AND product_id = 2`).bind(o1.body.id).first<any>();
    expect(lTao.unit_price).toBe(99_000);
    expect(lNho.unit_price).toBe(175_000);
    const o2Row = await db().prepare(`SELECT total FROM orders WHERE id = ?`).bind(o2.body.id).first<any>();
    expect(o2Row.total).toBe(0); // bị excludeOrderIds
  });
});

describe("4. Biên kế toán: đơn đã thu nợ, đơn trả chuyển khoản ngay (giảm tạo dư có, tăng tạo phải thu), trả hỗn hợp", () => {
  it("đơn công nợ đã thu tiền → giảm giá tạo số dư có (invoiceCredit) khớp DEBT_CTE", async () => {
    const c = await api("owner", "POST", `${V}/customers`, {
      name: "Khách Biên Đã Thu",
      type: "b2b",
      taxType: "company",
      customerGroupId: grpBId,
      paymentTermsDays: 7,
    });
    expect(c.status).toBe(201);
    const cid = c.body.id as number;
    await setListPrice(plGrpBId, 1, 90_000);

    const o = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: cid,
      lines: [{ productId: 1, unit: "kg", qty: 2 }], // 180k
      payments: [],
      credit: { amount: 180_000 },
    });
    expect(o.status).toBe(201);
    const inv = await db().prepare(`SELECT id FROM invoices WHERE order_id = ? AND kind='sale'`).bind(o.body.id).first<{ id: number }>();
    // Khách đã thanh toán đủ 180k công nợ
    const pay = await api("owner", "POST", `${V}/debts/payments`, {
      direction: "in",
      partnerType: "customer",
      partnerId: cid,
      fundId: 2,
      amount: 180_000,
      method: "transfer",
      idempotencyKey: uid(),
      allocations: [{ invoiceId: inv!.id, amount: 180_000 }],
    });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    expect((await assertDebtParity(cid)).balance).toBe(0);

    // Giảm giá Táo nhóm B: 90k → 75k (giảm 30k)
    await setListPrice(plGrpBId, 1, 75_000);
    const ap = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [o.body.id],
      mode: "customer_auto",
      reason: "Giảm giá đơn đã thu đủ nợ",
    });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);

    const ds = await assertDebtParity(cid);
    expect(ds.invoiceCredit).toBe(30_000);
    expect(ds.balance).toBe(-30_000);
    expect(ds.credit).toBe(30_000);
  });

  it("đơn đã thu chuyển khoản ngay (paid-at-sale): giảm giá tạo dư có độc lập, tăng giá tạo phải thu, không sửa payments gốc", async () => {
    const c = await api("owner", "POST", `${V}/customers`, {
      name: "Khách Biên CK Ngay",
      type: "b2b",
      taxType: "company",
      customerGroupId: grpBId,
      paymentTermsDays: 7,
    });
    expect(c.status).toBe(201);
    const cid = c.body.id as number;
    await setListPrice(plGrpBId, 1, 80_000);

    // Đơn 1: trả CK ngay 160k (2kg × 80k)
    const oDown = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: cid,
      lines: [{ productId: 1, unit: "kg", qty: 2 }],
      payments: [{ method: "transfer", amount: 160_000, ref: "CK-DOWN" }],
    });
    expect(oDown.status, JSON.stringify(oDown.body)).toBe(201);

    // Giảm giá: 80k → 70k (-20k) → payments gốc vẫn 160k, tạo adjustment độc lập -20k, khớp cả customerDebtStatus & DEBT_CTE!
    await setListPrice(plGrpBId, 1, 70_000);
    const apDown = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [oDown.body.id],
      mode: "customer_auto",
      reason: "Giảm giá hồi tố đơn đã chuyển khoản",
    });
    expect(apDown.status, JSON.stringify(apDown.body)).toBe(201);

    const origPay = await db().prepare(`SELECT amount FROM payments WHERE order_id = ? AND method='transfer'`).bind(oDown.body.id).first<any>();
    expect(origPay.amount).toBe(160_000); // KHÔNG sửa sổ quỹ/ca gốc!
    const ds1 = await assertDebtParity(cid);
    expect(ds1.invoiceCredit).toBe(20_000);
    expect(ds1.balance).toBe(-20_000);

    // Đơn 2: trả CK ngay 140k (2kg × 70k) → sau đó TĂNG giá lên 85k (+30k) → tạo hoá đơn phải thu +30k
    const oUp = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: cid,
      lines: [{ productId: 1, unit: "kg", qty: 2 }],
      payments: [{ method: "transfer", amount: 140_000, ref: "CK-UP" }],
    });
    expect(oUp.status, JSON.stringify(oUp.body)).toBe(201);

    await setListPrice(plGrpBId, 1, 85_000);
    const apUp = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [oUp.body.id],
      mode: "customer_auto",
      reason: "Tăng giá hồi tố đơn đã chuyển khoản",
    });
    expect(apUp.status, JSON.stringify(apUp.body)).toBe(201);

    const ds2 = await assertDebtParity(cid);
    // Dư có -20k trước đó + phải thu +30k = balance +10k
    expect(ds2.outstanding).toBe(30_000);
    expect(ds2.invoiceCredit).toBe(20_000);
    expect(ds2.balance).toBe(10_000);
  });

  it("đơn thanh toán hỗn hợp (CK + ghi nợ) giảm sâu hơn phần đã thu → tạo creditAdjustmentStmt giữ cân bằng", async () => {
    const c = await api("owner", "POST", `${V}/customers`, {
      name: "Khách Hỗn Hợp",
      type: "b2b",
      taxType: "company",
      customerGroupId: grpBId,
      paymentTermsDays: 7,
    });
    expect(c.status).toBe(201);
    const cid = c.body.id as number;
    await setListPrice(plGrpBId, 1, 100_000);

    // 2kg × 100k = 200k: trả CK 150k + ghi nợ 50k
    const o = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: cid,
      lines: [{ productId: 1, unit: "kg", qty: 2 }],
      payments: [{ method: "transfer", amount: 150_000, ref: "CK-MIX" }],
      credit: { amount: 50_000 },
    });
    expect(o.status, JSON.stringify(o.body)).toBe(201);

    // Giảm sâu: 100k → 65k (tổng mới 130k < đã thu 150k → excess credit 20k!)
    await setListPrice(plGrpBId, 1, 65_000);
    const ap = await api("owner", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [o.body.id],
      mode: "customer_auto",
      reason: "Giảm giá sâu hơn tiền cọc",
    });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);

    const ds = await assertDebtParity(cid);
    expect(ds.outstanding).toBe(0);
    expect(ds.invoiceCredit).toBe(20_000);
    expect(ds.balance).toBe(-20_000);
  });
});

describe("5. Rào an toàn (HĐĐT, khoá kỳ, trả hàng, khuyến mãi) & phân quyền RBAC", () => {
  it("chặn thu ngân & kế toán (403); tự động bỏ qua đơn đã xuất HĐĐT, đơn có trả hàng và đơn thuộc kỳ đã khoá", async () => {
    await setListPrice(plGrpAId, 1, 95_000);

    // Đơn A1: sẽ đánh dấu HĐĐT đã phát hành
    const oEinv = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      lines: [{ productId: 1, unit: "kg", qty: 1 }],
      payments: [],
      credit: { amount: 95_000 },
    });
    expect(oEinv.status).toBe(201);
    await db().prepare(`UPDATE invoices SET einvoice_status = 'issued' WHERE order_id = ?`).bind(oEinv.body.id).run();

    // Đơn A2: có phiếu trả hàng liên kết
    const oRet = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      lines: [{ productId: 1, unit: "kg", qty: 2 }],
      payments: [],
      credit: { amount: 190_000 },
    });
    expect(oRet.status).toBe(201);
    await db()
      .prepare(`INSERT INTO orders(code, channel, kind, store_id, customer_id, original_order_id, status, subtotal, discount, total, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,1)`)
      .bind(`TH-${Date.now()}`, "pos", "return", 1, custAId, oRet.body.id, "completed", 95_000, 0, 95_000)
      .run();

    // Đơn A3: thuộc kỳ kế toán cũ 2024-01 đã khoá sổ
    const oLocked = await api("owner", "POST", `${V}/pos/orders`, {
      clientUuid: uid(),
      customerId: custAId,
      lines: [{ productId: 1, unit: "kg", qty: 1 }],
      payments: [],
      credit: { amount: 95_000 },
    });
    expect(oLocked.status).toBe(201);
    await db().prepare(`UPDATE orders SET created_at = '2024-01-15T04:00:00Z', completed_at = '2024-01-15T04:00:00Z' WHERE id = ?`).bind(oLocked.body.id).run();
    await db().prepare(`INSERT OR REPLACE INTO periods(period, locked_at, locked_by) VALUES ('2024-01', '2024-02-01T00:00:00Z', 1)`).run();

    await setListPrice(plGrpAId, 1, 78_000);

    // RBAC: cashier và accountant bị 403
    for (const role of ["cashier", "accountant"] as const) {
      const r1 = await api(role, "POST", `${V}/orders/reprice-by-pricelist/preview`, { orderIds: [oEinv.body.id] });
      expect(r1.status).toBe(403);
      const r2 = await api(role, "POST", `${V}/orders/reprice-by-pricelist`, { orderIds: [oEinv.body.id], reason: "Thử vượt quyền" });
      expect(r2.status).toBe(403);
    }

    // Manager gọi preview thấy cả 3 đơn đều trong skippedOrders đúng reasonCode
    const pv = await api("manager", "POST", `${V}/orders/reprice-by-pricelist/preview`, {
      orderIds: [oEinv.body.id, oRet.body.id, oLocked.body.id],
      mode: "customer_auto",
    });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.eligibleOrders).toHaveLength(0);
    const codes = new Map(pv.body.skippedOrders.map((s: any) => [s.orderId, s.reasonCode]));
    expect(codes.get(oEinv.body.id)).toBe("einvoice_locked");
    expect(codes.get(oRet.body.id)).toBe("has_return");
    expect(codes.get(oLocked.body.id)).toBe("period_locked");

    // Gọi apply khi không còn đơn hợp lệ → 422 no_changes
    const apEmpty = await api("manager", "POST", `${V}/orders/reprice-by-pricelist`, {
      orderIds: [oEinv.body.id, oRet.body.id, oLocked.body.id],
      mode: "customer_auto",
      reason: "Thử áp rỗng",
    });
    expect(apEmpty.status).toBe(422);
    expect(apEmpty.body.error.code).toBe("no_changes");
  });
});
