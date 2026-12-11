import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";

/**
 * PR 4a "Bỏ phân biệt lẻ/sỉ": một biểu mẫu + một API cho mọi khách, kiểm trùng trên mọi khách, lọc Có MST / Có chi nhánh,
 * xoá khách chưa có lịch sử (có lịch sử → 409 kèm gợi ý ngừng hoạt động / ẩn danh).
 */
const V = "/api/v1";
const db = () => testEnv.DB;

beforeAll(async () => {
  await seedBase();
  const d = db();
  await d.batch([
    d.prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id, tax_code, credit_limit) VALUES
      (9701,'KL-0701','retail','Khách lẻ cũ','0917000701',1,NULL,0),
      (9702,'KH-0702','b2b','Công ty cũ','0917000702',1,'0101234567',5000000)`),
    d.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9790,'P9790','Cam thống nhất','kg')`),
    d.prepare(`INSERT INTO customer_addresses(id, customer_id, code, label, address, is_default) VALUES (97021, 9702, 'KH-0702-CN01', 'Cơ sở chính', '1 Lý Thái Tổ', 1)`),
  ]);
});

describe("tạo khách thống nhất", () => {
  it("chỉ tên + SĐT, không gửi type → tạo được, mã KH-, lưu type 'retail'", async () => {
    const r = await api("manager", "POST", `${V}/customers`, { name: "Chị Mai thống nhất", phone: "0917 111 222" });
    expect(r.status).toBe(201);
    expect(r.body.code).toMatch(/^KH-\d{4,}$/);
    expect(r.body.type).toBe("retail");
    expect(r.body.phone).toBe("0917111222");
    expect(r.body.addresses).toEqual([]);
    expect(r.body.retail).toBeTruthy(); // khối điểm / đơn có cho mọi khách
    const aud = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'customer.create' AND entity_id = ?`).bind(r.body.code).first<any>();
    expect(JSON.parse(aud.after_json).type).toBe("retail");
  });

  it("có MST hoặc chi nhánh → type 'b2b', không bắt buộc người nhận; chi nhánh tự sinh mã", async () => {
    const r = await api("manager", "POST", `${V}/customers`, {
      name: "Quán Hoa thống nhất", taxCode: "0312999888", addresses: [{ label: "Cơ sở 1", address: "12 Hàng Bông" }],
    });
    expect(r.status).toBe(201);
    expect(r.body.type).toBe("b2b");
    expect(r.body.code).toMatch(/^KH-/);
    expect(r.body.addresses).toHaveLength(1);
    expect(r.body.addresses[0].code).toBe(`${r.body.code}-CN01`);
    expect(r.body.addresses[0].receiverContactId).toBeNull();
    expect(r.body.contacts).toEqual([]);
    // bỏ hạn mức (11/12/2026): creditLimit gửi lên bị bỏ qua, không còn quyết định loại khách
    const lim = await api("manager", "POST", `${V}/customers`, { name: "Có hạn mức", creditLimit: 1_000_000 });
    expect(lim.status).toBe(201);
    expect(lim.body.type).toBe("retail");
    expect(lim.body).not.toHaveProperty("creditLimit");
    expect((await db().prepare(`SELECT credit_limit FROM customers WHERE id = ?`).bind(lim.body.id).first<any>()).credit_limit).toBe(0);
  });

  it("trường cá nhân + ngày sinh lưu cho mọi khách", async () => {
    const r = await api("owner", "POST", `${V}/customers`, { name: "Anh Tuấn", birthday: "1990-02-03", gender: "male", address: "5 Hàng Gai", area: "Hoàn Kiếm", marketingConsent: { source: "store" } });
    expect(r.status).toBe(201);
    expect(r.body.birthday).toBe("1990-02-03");
    expect(r.body.gender).toBe("male");
    expect(r.body.address).toBe("5 Hàng Gai");
    expect(r.body.marketingConsentSource).toBe("store");
  });

  it("PR 4b: client cũ gửi `type` → bị bỏ qua, vẫn tạo theo biểu mẫu thống nhất (KH-, không bắt buộc địa chỉ)", async () => {
    const r = await api("manager", "POST", `${V}/customers`, { type: "retail", name: "Lẻ kiểu cũ" });
    expect(r.status).toBe(201);
    expect(r.body.code).toMatch(/^KH-/);
    const s = await api("manager", "POST", `${V}/customers`, { type: "b2b", name: "Sỉ kiểu cũ", customerGroupId: 1, creditLimit: 0, paymentTermsDays: 0, contacts: [], addresses: [] });
    expect(s.status).toBe(201);
    expect(s.body.code).toMatch(/^KH-/);
  });

  it("khách cũ KL-/KH- giữ nguyên mã và loại", async () => {
    const a = await api("owner", "GET", `${V}/customers/9701`);
    const b = await api("owner", "GET", `${V}/customers/9702`);
    expect([a.body.code, a.body.type]).toEqual(["KL-0701", "retail"]);
    expect([b.body.code, b.body.type]).toEqual(["KH-0702", "b2b"]);
    expect(b.body.retail.orders).toEqual([]); // khách sỉ cũng có khối đơn / điểm
    expect(a.body.addresses).toEqual([]); // khách lẻ cũng có khối chi nhánh
  });
});

describe("sửa khách qua một API", () => {
  it("PUT/PATCH /customers/:id sửa được trường cá nhân cho khách sỉ và MST cho khách lẻ", async () => {
    const b = await api("owner", "GET", `${V}/customers/9702`);
    const u1 = await api("manager", "PATCH", `${V}/customers/9702`, { version: b.body.version, birthday: "05-20", address: "Kho Long Biên" });
    expect(u1.status).toBe(200);
    expect(u1.body.birthday).toBe("05-20");
    expect(u1.body.address).toBe("Kho Long Biên");
    const a = await api("owner", "GET", `${V}/customers/9701`);
    const u2 = await api("manager", "PUT", `${V}/customers/9701`, { version: a.body.version, taxCode: "0109998887", billingAddress: "10 Tràng Tiền", marketingConsent: { source: "phone" } });
    expect(u2.status).toBe(200);
    expect(u2.body.taxCode).toBe("0109998887");
    expect(u2.body.billingAddress).toBe("10 Tràng Tiền");
    expect(u2.body.marketingConsentSource).toBe("phone");
    expect(u2.body.type).toBe("retail"); // PR 4a không đổi loại đã lưu
    // chi nhánh thêm được cho khách lẻ cũ
    const br = await api("manager", "POST", `${V}/customers/9701/addresses`, { label: "Nhà riêng", address: "22 Hàng Đào" });
    expect(br.status).toBe(201);
    expect(br.body.addresses[0].code).toBe("KL-0701-CN01");
  });

  it("PR 4b: trùng SĐT giữa hai khách cá nhân (không MST) bị chặn bất kể loại cũ; khách có MST chỉ cảnh báo", async () => {
    const n = await api("manager", "POST", `${V}/customers`, { name: "Người trùng", phone: "0917555666" });
    expect(n.status).toBe(201);
    // khách sỉ cũ không MST đổi sang SĐT của khách cá nhân → chặn (trước đây chỉ chặn giữa khách lẻ)
    await db().prepare(`INSERT INTO customers(id, code, type, name, phone, customer_group_id) VALUES (9719,'KH-0719','b2b','Sỉ cũ không MST','0917000709',1)`).run();
    const b = await api("owner", "GET", `${V}/customers/9719`);
    const r = await api("manager", "PUT", `${V}/customers/9719`, { version: b.body.version, phone: "0917555666" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("phone_duplicate");
    // có MST thì được trùng (một chủ nhiều cơ sở)
    const ok = await api("manager", "PUT", `${V}/customers/9719`, { version: b.body.version, phone: "0917555666", taxCode: "0109990002" });
    expect(ok.status).toBe(200);
    // tạo mới không MST trùng SĐT → chặn; có MST → tạo được kèm cảnh báo
    const dup = await api("manager", "POST", `${V}/customers`, { name: "Người trùng 2", phone: "0917555666" });
    expect(dup.status).toBe(409);
    const co = await api("manager", "POST", `${V}/customers`, { name: "Cty trùng", phone: "0917555666", taxCode: "0109990001" });
    expect(co.status).toBe(201);
    expect(co.body.warnings.samePhone).toBeTruthy();
  });
});

describe("kiểm trùng + bộ lọc", () => {
  it("check-duplicate tìm MST trên mọi khách (cả khách lẻ)", async () => {
    const r = await api("manager", "GET", `${V}/customers/check-duplicate?taxCode=0109998887`);
    expect(r.status).toBe(200);
    expect(r.body.matches.map((m: any) => m.id)).toContain(9701);
    const p = await api("manager", "GET", `${V}/customers/check-duplicate?phone=0917000702`);
    expect(p.body.matches.map((m: any) => m.id)).toContain(9702);
  });

  it("lọc Có MST / Có chi nhánh", async () => {
    const tax = await api("owner", "GET", `${V}/customers?hasTaxCode=1&limit=200`);
    const ids = tax.body.items.map((x: any) => x.id);
    expect(ids).toContain(9701);
    expect(ids).toContain(9702);
    expect(tax.body.items.every((x: any) => !!x.taxCode)).toBe(true);
    const noTax = await api("owner", "GET", `${V}/customers?hasTaxCode=0&limit=200`);
    expect(noTax.body.items.every((x: any) => !x.taxCode)).toBe(true);
    const br = await api("owner", "GET", `${V}/customers?hasBranch=1&limit=200`);
    expect(br.body.items.every((x: any) => x.branchCount > 0)).toBe(true);
    expect(br.body.items.map((x: any) => x.id)).toEqual(expect.arrayContaining([9701, 9702]));
    const noBr = await api("owner", "GET", `${V}/customers?hasBranch=0&limit=200`);
    expect(noBr.body.items.every((x: any) => x.branchCount === 0)).toBe(true);
    expect(tax.body.summary.withTaxCode).toBeGreaterThanOrEqual(2);
    expect(tax.body.summary.withBranch).toBeGreaterThanOrEqual(2);
  });
});

describe("xoá khách", () => {
  it("chưa có lịch sử → xoá hẳn khách + chi nhánh + liên hệ + giá riêng, có audit", async () => {
    const c = await api("manager", "POST", `${V}/customers`, {
      name: "Khách tạo nhầm", taxCode: "0300111222",
      contacts: [{ name: "Chị Na", isReceiver: true }], addresses: [{ label: "CS1", address: "3 Hàng Mã", receiverContactIndex: 0 }],
    });
    expect(c.status).toBe(201);
    const id = c.body.id;
    const pr = await api("owner", "PUT", `${V}/customers/${id}/prices`, { items: [{ productId: 9790, unitPrice: 12000 }] });
    expect(pr.status).toBe(200);
    const del = await api("owner", "DELETE", `${V}/customers/${id}`, { version: c.body.version, reason: "Tạo nhầm" });
    expect(del.status).toBe(200);
    expect(del.body).toMatchObject({ id, deleted: true });
    const left = await db()
      .prepare(`SELECT (SELECT COUNT(*) FROM customers WHERE id = ?1) + (SELECT COUNT(*) FROM customer_addresses WHERE customer_id = ?1) + (SELECT COUNT(*) FROM customer_contacts WHERE customer_id = ?1) + (SELECT COUNT(*) FROM price_lists WHERE customer_id = ?1) AS n`)
      .bind(id)
      .first<{ n: number }>();
    expect(left!.n).toBe(0);
    const aud = await db().prepare(`SELECT before_json, reason FROM audit_log WHERE action = 'customer.delete' AND entity_id = ?`).bind(String(id)).first<any>();
    expect(JSON.parse(aud.before_json)).toMatchObject({ code: c.body.code, branches: 1, contacts: 1 });
    expect(aud.reason).toBe("Tạo nhầm");
    expect((await api("owner", "GET", `${V}/customers/${id}`)).status).toBe(404);
  });

  it("có đơn → 409 customer_has_history kèm gợi ý ngừng hoạt động / ẩn danh; không xoá gì", async () => {
    const c = await api("manager", "POST", `${V}/customers`, { name: "Khách đã mua" });
    const id = c.body.id;
    await db().prepare(`INSERT INTO orders(code, channel, kind, store_id, customer_id, status, total, created_at) VALUES ('TN-O1','pos','sale',1,?, 'completed', 50000, ?)`).bind(id, new Date().toISOString()).run();
    const del = await api("owner", "DELETE", `${V}/customers/${id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe("customer_has_history");
    expect(del.body.error.details.suggestions).toEqual(["deactivate", "anonymize"]);
    expect(del.body.error.details.history.orders).toBe(1);
    expect((await api("owner", "GET", `${V}/customers/${id}`)).status).toBe(200);
    // PR 4b: khách sỉ cũ có lịch sử cũng được gợi ý ẩn danh (không còn theo loại) — trừ khi đã có hoá đơn GTGT điện tử phát hành
    await db().prepare(`INSERT INTO orders(code, channel, kind, store_id, customer_id, status, total, created_at) VALUES ('TN-O2','b2b','sale',1,9702,'completed',50000,?)`).bind(new Date().toISOString()).run();
    const d2 = await api("owner", "DELETE", `${V}/customers/9702`);
    expect(d2.status).toBe(409);
    expect(d2.body.error.details.suggestions).toEqual(["deactivate", "anonymize"]);
    await db().prepare(`INSERT INTO invoices(code, kind, customer_id, issue_date, due_date, subtotal, total, einvoice_status, status) VALUES ('TN-HD1','sale',9702,'2026-11-01','2026-11-01',50000,50000,'issued','cancelled')`).run();
    const d3 = await api("owner", "DELETE", `${V}/customers/9702`);
    expect(d3.body.error.details.suggestions).toEqual(["deactivate"]);
  });

  it("sai version → 409; thiếu quyền b2b.approve → 403", async () => {
    const c = await api("manager", "POST", `${V}/customers`, { name: "Khách quyền" });
    const v = await api("owner", "DELETE", `${V}/customers/${c.body.id}`, { version: c.body.version + 5 });
    expect(v.status).toBe(409);
    expect(v.body.error.code).toBe("version_conflict");
    for (const role of ["accountant", "warehouse", "cashier"]) {
      const r = await api(role, "DELETE", `${V}/customers/${c.body.id}`);
      expect(r.status).toBe(403);
    }
    expect((await api("owner", "GET", `${V}/customers/${c.body.id}`)).status).toBe(200);
    expect((await api("owner", "DELETE", `${V}/customers/abc`)).status).toBe(422);
  });
});
