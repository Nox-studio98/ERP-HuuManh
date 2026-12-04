import { beforeAll, describe, expect, it } from "vitest";
import { api, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { call, register, seedShop } from "./shop-helpers";
import { deliver, newOrder, seedProducts, uuid, V } from "./don-si-fixtures";
import { vnDate } from "../src/worker/lib/time";

/**
 * PR 4b "Khách theo khả năng": `customers.type` chỉ còn là dữ liệu cũ. Mọi khách (kể cả khách lẻ cũ KL-, khách tạo mới không loại)
 * làm được đơn sỉ, chi nhánh, hạn mức, báo giá, nhập dòng hàng loạt, bảng kê tháng, bán nợ tại quầy, tích điểm.
 * Dữ liệu cũ không đổi: điểm / công nợ / giá của khách cũ giữ nguyên; đơn sỉ không tích điểm (theo thiết kế: điểm theo kênh POS/online).
 */
const db = () => testEnv.DB;
const set = (k: string, v: string) => db().prepare(`INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`).bind(k, v).run();
const pts = async (id: number) => (await db().prepare(`SELECT points p FROM customers WHERE id = ?`).bind(id).first<{ p: number }>())!.p;
const posSale = (customerId: number, extra: Record<string, unknown> = {}) =>
  api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), customerId, lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 100000 }], ...extra });

beforeAll(async () => {
  await seedShop();
  await seedSales();
  await seedProducts();
  await db().batch([
    db().prepare(`UPDATE lots SET qty_in_milli = 500000, qty_on_hand_milli = 500000 WHERE id = 1`),
    // nhóm 2 (si_1) có bảng giá nhóm kênh sỉ → "nhóm giá sỉ"
    db().prepare(`INSERT INTO price_lists(id, name, channel, customer_group_id, kind, priority) VALUES (9920,'Sỉ cấp 1','b2b',2,'group',50)`),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (9920,901,40000,'2020-01-01T00:00:00Z','active',1)`),
    // dữ liệu cũ: khách lẻ KL- có điểm, khách sỉ cũ có MST + chi nhánh, cùng SĐT với một khách lẻ cũ khác
    db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, points) VALUES
      (9931,'KL-0931','retail','Chị Lẻ cũ','0931000931',1,50),
      (9933,'KL-0933','retail','Anh Gộp','0931000933',1,30)`),
    db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, tax_code, credit_limit, payment_terms_days) VALUES
      (9932,'KH-0932','b2b','Công ty Sỉ cũ','0931000932',2,'0109930932',100000000,15),
      (9934,'KH-0934','b2b','Công ty Gộp','0931000933',2,'0109930934',100000000,15)`),
    db().prepare(`INSERT INTO customer_addresses(id, customer_id, code, label, address, is_default) VALUES
      (99311,9931,'KL-0931-CN01','Nhà','1 Hàng Mã',1),
      (99321,9932,'KH-0932-CN01','Kho','2 Hàng Mã',1),
      (99331,9933,'KL-0933-CN01','Nhà riêng','3 Hàng Mã',1),
      (99341,9934,'KH-0934-CN01','Kho chính','4 Hàng Mã',1)`),
  ]);
  await set("loyalty.enabled", "1");
  await set("pos.retail_credit_enabled", "1");
  await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 });
});

describe("khách mới không loại làm được mọi việc", () => {
  let cid = 0;
  let addrs: number[] = [];

  it("tạo chỉ tên + SĐT (type cũ = 'retail'), thêm 2 chi nhánh + hạn mức qua API sửa", async () => {
    const r = await api("manager", "POST", `${V}/customers`, { name: "Chị Thống Nhất", phone: "0931999001" });
    expect(r.status).toBe(201);
    expect(r.body.type).toBe("retail");
    cid = r.body.id;
    const up = await api("owner", "PUT", `${V}/customers/${cid}`, { version: r.body.version, creditLimit: 50_000_000, paymentTermsDays: 15, creditReason: "Khách lấy hàng thường xuyên" });
    expect(up.status).toBe(200);
    expect(up.body.creditLimit).toBe(50_000_000);
    expect((await api("manager", "POST", `${V}/customers/${cid}/addresses`, { label: "Quán 1", address: "10 Lý Thường Kiệt", isDefault: true })).status).toBe(201);
    const a2 = await api("manager", "POST", `${V}/customers/${cid}/addresses`, { label: "Quán 2", address: "20 Lý Thường Kiệt" });
    expect(a2.status).toBe(201);
    expect(a2.body.addresses).toHaveLength(2);
    expect(a2.body.addresses[0].code).toBe(`${r.body.code}-CN01`);
    addrs = a2.body.addresses.map((a: any) => a.id);
  });

  it("đơn sỉ, báo giá, dòng nhập hàng loạt, bảng kê tháng", async () => {
    const o = await newOrder(cid, addrs[1], [{ productId: 940, unit: "bo", qty: 4 }]);
    const { invId } = await deliver(o.id);
    const inv = (await db().prepare(`SELECT customer_id, buyer_tax_code FROM invoices WHERE id = ?`).bind(invId).first<any>())!;
    expect(inv).toEqual({ customer_id: cid, buyer_tax_code: null }); // không MST → người mua cá nhân
    const q = await api("manager", "POST", `${V}/quotes`, { customerId: cid, lines: [{ productId: 940, unit: "bo", qty: 5 }] });
    expect(q.status).toBe(201);
    const bl = await api("manager", "POST", `${V}/bulk-import/resolve`, { customerId: cid, productId: 940, qty: 3, unit: "bo" });
    expect(bl.status).toBe(200);
    const st = await api("accountant", "GET", `${V}/debts/statements/customer/${cid}/monthly?period=${vnDate().slice(0, 7)}&byBranch=1`);
    expect(st.status).toBe(200);
    expect(st.body.totals.invoiced).toBeGreaterThan(0);
  });

  it("bán nợ tại quầy dùng chung hạn mức với đơn sỉ; mua tại quầy được tích điểm", async () => {
    const before = await pts(cid);
    const cash = await posSale(cid);
    expect(cash.status).toBe(201);
    expect(await pts(cid)).toBe(before + 10); // 1 điểm / 10.000đ
    const credit = await posSale(cid, { payments: [], credit: { amount: 100000 } });
    expect(credit.status).toBe(201);
    // vượt hạn mức chung (nợ đơn sỉ + nợ quầy) → chặn
    await db().prepare(`UPDATE customers SET credit_limit = 1000 WHERE id = ?`).bind(cid).run();
    const over = await posSale(cid, { payments: [], credit: { amount: 100000 } });
    expect(over.status).toBeGreaterThanOrEqual(400);
    await db().prepare(`UPDATE customers SET credit_limit = 50000000 WHERE id = ?`).bind(cid).run();
  });

  it("nhóm tắt tích điểm (loyaltyEarn=false) → khách trong nhóm không tích", async () => {
    const g = await api("owner", "POST", `${V}/customer-groups`, { name: "Đại lý không điểm", code: "dl_khong_diem", loyaltyEarn: false });
    expect(g.status).toBe(201);
    expect(g.body.loyaltyEarn).toBe(false);
    await db().prepare(`UPDATE customers SET customer_group_id = ? WHERE id = ?`).bind(g.body.id, cid).run();
    const before = await pts(cid);
    expect((await posSale(cid)).status).toBe(201);
    expect(await pts(cid)).toBe(before);
    await db().prepare(`UPDATE customers SET customer_group_id = 1 WHERE id = ?`).bind(cid).run();
  });
});

describe("dữ liệu cũ giữ nguyên", () => {
  it("khách lẻ cũ KL- làm được đơn sỉ; điểm cũ không đổi (đơn sỉ không tích điểm)", async () => {
    const t = await api("manager", "POST", `${V}/b2b/orders`, { customerId: 9931, addressId: 99311, deliveryDate: vnDate(), clientUuid: uuid(), lines: [{ productId: 940, unit: "bo", qty: 2 }] });
    // không bị chặn vì loại; chỉ chặn vì hạn mức 0 (như mọi khách) → cấp hạn mức rồi đặt lại
    expect(t.status).toBe(409);
    expect(t.body.error.code).toBe("credit_blocked");
    await db().prepare(`UPDATE customers SET credit_limit = 10000000 WHERE id = 9931`).run();
    const o = await newOrder(9931, 99311, [{ productId: 940, unit: "bo", qty: 2 }]);
    await deliver(o.id);
    expect(await pts(9931)).toBe(50);
    const c = (await api("manager", "GET", `${V}/customers/9931`)).body;
    expect(c.code).toBe("KL-0931");
    expect(c.type).toBe("retail");
  });

  it("khách sỉ cũ: đơn sỉ không tích điểm, công nợ tính như cũ, hoá đơn ghi MST", async () => {
    const o = await newOrder(9932, 99321, [{ productId: 940, unit: "bo", qty: 2 }]);
    const { invId } = await deliver(o.id);
    expect(await pts(9932)).toBe(0);
    const inv = (await db().prepare(`SELECT total, buyer_tax_code FROM invoices WHERE id = ?`).bind(invId).first<any>())!;
    expect(inv.buyer_tax_code).toBe("0109930932");
    expect(inv.total).toBe(10000); // giá chung 5.000đ/bó, không đổi
    expect((await api("accountant", "GET", `${V}/customers/9932`)).body.debt.balance).toBe(10000);
  });
});

describe("gộp / ẩn danh trên mọi khách", () => {
  it("trùng SĐT khách lẻ cũ + khách sỉ cũ → gợi ý gộp; gộp chuyển đơn, điểm, địa chỉ", async () => {
    const dup = await api("manager", "GET", `${V}/customers/duplicates`);
    const cl = dup.body.items.find((x: any) => x.reason === "phone" && x.customers.some((c: any) => c.id === 9933));
    expect(cl.customers.map((c: any) => c.id).sort()).toEqual([9933, 9934]);
    const pos = await posSale(9933);
    expect(pos.status).toBe(201);
    const srcPts = await pts(9933);
    const v = async (id: number) => (await db().prepare(`SELECT version FROM customers WHERE id = ?`).bind(id).first<any>()).version;
    const pv = await api("manager", "GET", `${V}/customers/merge-preview?sourceId=9933&targetId=9934`);
    expect(pv.status).toBe(200);
    const m = await api("manager", "POST", `${V}/retail-customers/9933/merge`, { targetId: 9934, version: await v(9933), targetVersion: await v(9934), reason: "trùng SĐT" });
    expect(m.status).toBe(200);
    expect(m.body.pointsMoved).toBe(srcPts);
    expect(await pts(9934)).toBe(srcPts);
    expect((await db().prepare(`SELECT customer_id FROM orders WHERE id = ?`).bind(pos.body.id).first<any>()).customer_id).toBe(9934);
    const ad = (await db().prepare(`SELECT id, is_default FROM customer_addresses WHERE customer_id = 9934 ORDER BY id`).all<any>()).results;
    expect(ad).toEqual([{ id: 99331, is_default: 0 }, { id: 99341, is_default: 1 }]);
    expect((await db().prepare(`SELECT merged_into FROM customers WHERE id = 9933`).first<any>()).merged_into).toBe(9934);
  });

  it("ẩn danh khách sỉ cũ chưa có HĐ GTGT đã phát hành → được; có → 422 has_issued_vat_invoice", async () => {
    await db().batch([
      db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, tax_code) VALUES
        (9941,'KH-0941','b2b','Cty ẩn danh','0931000941',2,'0109930941'),(9942,'KH-0942','b2b','Cty có HĐ','0931000942',2,'0109930942')`),
      db().prepare(`INSERT INTO invoices(code, kind, customer_id, issue_date, due_date, subtotal, total, status, einvoice_status, buyer_tax_code, created_by)
        VALUES ('KN-HD1','sale',9942,'2026-01-01','2026-01-01',0,0,'cancelled','issued','0109930942',1)`),
    ]);
    const a = await api("owner", "POST", `${V}/customers/9941/anonymize`, { version: 1, reason: "Khách yêu cầu xoá" });
    expect(a.status).toBe(200);
    const row = (await db().prepare(`SELECT tax_code, phone FROM customers WHERE id = 9941`).first<any>())!;
    expect(row).toEqual({ tax_code: null, phone: null });
    const b = await api("owner", "POST", `${V}/customers/9942/anonymize`, { version: 1, reason: "Khách yêu cầu xoá" });
    expect(b.status).toBe(422);
    expect(b.body.error.code).toBe("has_issued_vat_invoice");
  });
});

describe("website: giá sỉ theo nhóm, không theo loại", () => {
  it("khách lẻ cũ trong nhóm giá sỉ → liên kết được, xem giá sỉ; khách không nhóm giá sỉ → 422 not_wholesale_customer", async () => {
    const s = await register("kha-nang@example.com", "Matkhau-123", "0931777001");
    const acc = (await db().prepare(`SELECT id FROM shop_accounts WHERE email = 'kha-nang@example.com'`).first<any>())!;
    const r = await db().prepare(`INSERT INTO customers(code, type, name, phone, customer_group_id) VALUES ('KL-0951','retail','Chị Lẻ nhóm sỉ','0931000951',1) RETURNING id`).first<any>();
    const no = await api("manager", "POST", `${V}/shop-accounts/${acc.id}/b2b-link`, { customerId: r.id });
    expect(no.status).toBe(422);
    expect(no.body.error.code).toBe("not_wholesale_customer");
    await db().prepare(`UPDATE customers SET customer_group_id = 2 WHERE id = ?`).bind(r.id).run();
    const ok = await api("manager", "POST", `${V}/shop-accounts/${acc.id}/b2b-link`, { customerId: r.id });
    expect(ok.status).toBe(200);
    expect((await call("GET", "/api/me", undefined, { headers: s.headers })).body.b2bStatus).toBe("approved");
    const cat = await call("GET", "/api/b2b/catalog", undefined, { headers: s.headers });
    expect(cat.status).toBe(200);
    expect(cat.body.items.find((p: any) => p.id === 901).price).toBe(40000);
  });
});
