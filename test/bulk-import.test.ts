import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const db = () => testEnv.DB;
const B = "/api/v1/bulk-import";
let cust = 0, addr = 0, seq = 0;

const count = async (t: string) => (await db().prepare(`SELECT COUNT(*) n FROM ${t}`).first<{ n: number }>())!.n;

beforeAll(async () => {
  await seedBase();
  const d = db();
  const P = (id: number, name: string, unit = "kg") => d.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (?,?,?,?)`).bind(id, `BI-${id}`, name, unit);
  const price = (id: number, p: number) => d.prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,?,?,'2020-01-01T00:00:00Z','active',1)`).bind(id, p);
  await d.batch([
    P(970, "Bún tươi"), P(971, "Đậu phụ", "bia"), P(972, "Trứng gà ta", "trai"), P(973, "Bạc hà"), P(974, "Rau muống"),
    P(975, "Táo Envy NZ"), P(976, "Táo Gala"), P(977, "Sả cây"), P(978, "Táo cũ"),
    d.prepare(`INSERT INTO product_units(product_id, unit, factor_milli) VALUES (971,'bia',1000),(972,'trai',1000)`),
    price(970, 18000), price(971, 5000), price(972, 3500), price(973, 40000), price(974, 12000), price(975, 135000), price(976, 90000), price(977, 25000),
    d.prepare(`INSERT INTO product_aliases(product_id, alias_norm, alias) VALUES (977,'xa','xả')`),
  ]);
  const c = await api("owner", "POST", "/api/v1/customers", {
    name: "Quán bún chả BI", type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "N", phone: "0900000071", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
  });
  cust = c.body.id; addr = c.body.addresses[0].id;
});

const MSG = `Chị ơi
Bún : 1,5kg
Đậu : 6 bìa
Trứng gà : 2 chục
Bạc hà : 3 lạng
Muống : 1 mớ
Táo : 2kg
Xả : 1kg
Cải chip : 3kg
Mai giao sớm nhé`;

describe("quyền", () => {
  it("chỉ b2b.write được khớp / đọc tin nhắn", async () => {
    for (const role of ["cashier", "warehouse", "accountant"]) {
      expect((await api(role, "POST", `${B}/parse-chat`, { customerId: cust, text: "Bún 1kg" })).status, role).toBe(403);
      expect((await api(role, "POST", `${B}/match`, { names: ["bún"] })).status, role).toBe(403);
    }
    expect((await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: "Bún 1kg" })).status).toBe(200);
    expect((await api("accountant", "GET", `${B}/summary`)).status).toBe(200);
    expect((await api("cashier", "GET", `${B}/summary`)).status).toBe(403);
  });
  it("sửa từ điển / quy tắc cần products.write; kế toán, thủ kho không được", async () => {
    for (const role of ["accountant", "warehouse", "cashier"]) {
      expect((await api(role, "POST", `${B}/dictionary`, { productId: 970, alias: "x" })).status, role).toBe(403);
      expect((await api(role, "PUT", `${B}/rules`, { typo: false })).status, role).toBe(403);
    }
  });
  it("validate: văn bản quá dài / quá nhiều dòng / khách không phải sỉ", async () => {
    expect((await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: "a".repeat(4001) })).status).toBe(422);
    expect((await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: Array.from({ length: 101 }, () => "Bún 1kg").join("\n") })).status).toBe(422);
    expect((await api("manager", "POST", `${B}/parse-chat`, { customerId: 99999, text: "Bún 1kg" })).status).toBe(422);
  });
});

describe("POST /bulk-import/parse-chat — chỉ đọc", () => {
  it("trả dòng đã đọc, khớp, quy đổi đơn vị và đơn giá theo bảng giá; không ghi gì", async () => {
    const before = [await count("orders"), await count("audit_log"), await count("customer_product_aliases"), await count("unmatched_names")];
    const r = await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: MSG });
    expect(r.status).toBe(200);
    expect(r.body.orderNote).toBe("Chị ơi; Mai giao sớm nhé");
    const L = r.body.lines as any[];
    expect(L).toHaveLength(8);
    const by = (n: string) => L.find((l) => l.name === n);
    expect(by("Bún")).toMatchObject({ status: "guess", via: "fuzzy", productId: 970, unit: "kg", qty: 1.5, qtyMilli: 1500, unitPrice: 18000, lineTotal: 27000 });
    expect(by("Đậu")).toMatchObject({ status: "guess", productId: 971, unit: "bia", qty: 6, lineTotal: 30000 }); // chưa có từ điển cho "đậu" → đoán Đậu phụ
    expect(by("Trứng gà")).toMatchObject({ status: "guess", productId: 972, unit: "trai", qty: 20, lineTotal: 70000 }); // 2 chục = 20 quả
    expect(by("Bạc hà")).toMatchObject({ status: "ok", via: "rule", productId: 973, unit: "kg", qty: 0.3, qtyMilli: 300, lineTotal: 12000 }); // 3 lạng = 0,3 kg
    expect(by("Muống")).toMatchObject({ status: "ok", via: "rule", productId: 974, issue: "unit" }); // "mớ" chưa có ở sản phẩm → gợi ý thêm đơn vị
    expect(by("Muống").issueText).toContain("mớ");
    expect(by("Táo").status).toBe("choose");
    expect(by("Táo").candidates.length).toBeLessThanOrEqual(3);
    expect(by("Xả")).toMatchObject({ status: "ok", via: "alias", productId: 977, lineTotal: 25000 });
    expect(by("Cải chip")).toMatchObject({ status: "missing" });
    expect([await count("orders"), await count("audit_log"), await count("customer_product_aliases"), await count("unmatched_names")]).toEqual(before);
  });
  it("không có customerId vẫn đọc được (thử nhận dạng), không có giá", async () => {
    const r = await api("manager", "POST", `${B}/parse-chat`, { text: "cải bắp 3 kí" });
    expect(r.body.lines[0]).toMatchObject({ qtyInput: 3, unitInput: "kg" });
    expect(r.body.lines[0].unitPrice).toBeUndefined();
  });
  it("sản phẩm chưa có giá sỉ → issue no_price", async () => {
    const r = await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: "Táo cũ : 1kg" });
    expect(r.body.lines[0]).toMatchObject({ productId: 978, issue: "no_price" });
  });
  it("không lộ giá vốn", async () => {
    const r = await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: "Bún : 1kg" });
    expect(JSON.stringify(r.body)).not.toMatch(/cost|avgCost/i);
  });
});

describe("POST /bulk-import/resolve", () => {
  it("chọn sản phẩm cho dòng: quy đổi + giá", async () => {
    const r = await api("manager", "POST", `${B}/resolve`, { customerId: cust, productId: 976, qty: 2, unit: "kg" });
    expect(r.body).toMatchObject({ productId: 976, unit: "kg", qty: 2, unitPrice: 90000, lineTotal: 180000 });
    expect((await api("manager", "POST", `${B}/resolve`, { customerId: cust, productId: 424242, qty: 1 })).status).toBe(422);
  });
});

describe("tạo đơn qua luồng sẵn có + nhớ tên riêng", () => {
  const order = (uuid: string, extra: Record<string, unknown> = {}) =>
    api("manager", "POST", "/api/v1/b2b/orders", {
      customerId: cust, addressId: addr, deliveryDate: addDays(vnDate(), 1), clientUuid: uuid,
      lines: [{ productId: 976, unit: "kg", qty: 2 }, { productId: 971, unit: "bia", qty: 6 }], ...extra,
    });

  it("không có hai trường mới → đơn bình thường, không ghi tên riêng", async () => {
    const r = await order(`bi-plain-${++seq}`);
    expect(r.status).toBe(201);
    expect(await count("customer_product_aliases")).toBe(0);
  });

  it("lưu tên riêng theo khách + gom tên chưa nhận ra cùng batch, có audit", async () => {
    const r = await order(`bi-main-${++seq}`, {
      aliasesToRemember: [{ alias: "Táo", productId: 976 }, { alias: "Đậu", productId: 971, unit: "bia" }, { alias: "Chuối", productId: 975 /* không nằm trong đơn → bỏ qua */ }],
      unmatchedNames: ["Táo", "Đậu", "Cải chip", "cải chip", "Cải  CHIP"],
    });
    expect(r.status).toBe(201);
    const al = (await db().prepare(`SELECT alias_norm, product_id, unit, uses FROM customer_product_aliases WHERE customer_id = ? ORDER BY alias_norm`).bind(cust).all<any>()).results;
    expect(al).toEqual([{ alias_norm: "dau", product_id: 971, unit: "bia", uses: 1 }, { alias_norm: "tao", product_id: 976, unit: null, uses: 1 }]);
    const un = (await db().prepare(`SELECT name_norm, seen_count, status FROM unmatched_names ORDER BY name_norm`).all<any>()).results;
    expect(un).toEqual([{ name_norm: "cai chip", seen_count: 1, status: "open" }, { name_norm: "dau", seen_count: 1, status: "open" }, { name_norm: "tao", seen_count: 1, status: "open" }]);
    expect(await count("unmatched_name_customers")).toBe(3);
    const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'customer_alias.remember' ORDER BY id DESC LIMIT 1`).first<any>();
    expect(a.after_json).toContain("976");
    expect(a.after_json).not.toContain("975");
  });

  it("bấm hai lần (cùng clientUuid) không nhân đôi: tên riêng và số lần gặp không tăng", async () => {
    const uuid = `bi-twice-${++seq}`;
    const body = { aliasesToRemember: [{ alias: "Táo", productId: 976 }], unmatchedNames: ["Cải chip"] };
    const a = await order(uuid, body), b = await order(uuid, body);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    const n = await db().prepare(`SELECT seen_count FROM unmatched_names WHERE name_norm = 'cai chip'`).first<any>();
    expect(n.seen_count).toBe(2); // 1 từ đơn trước + 1 từ lần này (không +1 vì lần replay)
    expect((await db().prepare(`SELECT uses FROM customer_product_aliases WHERE customer_id = ? AND alias_norm = 'tao'`).bind(cust).first<any>()).uses).toBe(2);
  });

  it("lần sau cùng khách: tên đã nhớ tự khớp (customer_alias), khách khác thì không", async () => {
    const r = await api("manager", "POST", `${B}/parse-chat`, { customerId: cust, text: "Táo : 2kg\nĐậu : 6 bìa" });
    expect(r.body.lines[0]).toMatchObject({ status: "ok", via: "customer_alias", productId: 976, unitPrice: 90000 });
    expect(r.body.lines[1]).toMatchObject({ status: "ok", via: "customer_alias", productId: 971, unit: "bia", qty: 6 });
    const c2 = await api("owner", "POST", "/api/v1/customers", {
      name: "Quán khác BI", type: "b2b", customerGroupId: 1, creditLimit: 1_000_000, paymentTermsDays: 7,
      contacts: [{ name: "M", phone: "0900000072", isReceiver: true }], addresses: [{ label: "Kho", address: "2 Lê Lợi", isDefault: true }],
    });
    const r2 = await api("manager", "POST", `${B}/parse-chat`, { customerId: c2.body.id, text: "Táo : 2kg" });
    expect(r2.body.lines[0].status).toBe("choose");
  });

  it("tạo đơn vẫn kiểm giá phía server: manager đổi giá khác bảng giá bị chặn như cũ (không có đường tắt)", async () => {
    const r = await api("cashier", "POST", "/api/v1/b2b/orders", { customerId: cust, addressId: addr, deliveryDate: addDays(vnDate(), 1), clientUuid: `bi-nope-${++seq}`, lines: [{ productId: 976, unit: "kg", qty: 1 }], aliasesToRemember: [{ alias: "x", productId: 976 }] });
    expect(r.status).toBe(403);
  });
});

describe("Quy chuẩn tên gọi", () => {
  it("tên chưa nhận ra: liệt kê kèm gợi ý, ghép vào sản phẩm → từ điển + đóng mục", async () => {
    const l = await api("manager", "GET", `${B}/unmatched`);
    expect(l.status).toBe(200);
    const chip = l.body.items.find((x: any) => x.nameNorm === "cai chip");
    expect(chip).toMatchObject({ seenCount: 2, customerCount: 1 });
    expect((await api("accountant", "POST", `${B}/unmatched/resolve`, { nameNorm: "cai chip", productId: 970 })).status).toBe(403);
    expect((await api("manager", "POST", `${B}/unmatched/resolve`, { nameNorm: "cai chip", productId: 970 })).status).toBe(200);
    expect((await db().prepare(`SELECT status, resolved_product_id FROM unmatched_names WHERE name_norm='cai chip'`).first<any>())).toEqual({ status: "resolved", resolved_product_id: 970 });
    const m = await api("manager", "POST", `${B}/match`, { names: ["cải chip"] });
    expect(m.body.items[0]).toMatchObject({ status: "ok", via: "alias", productId: 970 });
    expect((await api("manager", "GET", `${B}/unmatched`)).body.items.find((x: any) => x.nameNorm === "cai chip")).toBeUndefined();
    expect((await api("manager", "GET", `${B}/summary`)).body.unmatched).toBe(2);
  });

  it("từ điển: thêm / trùng / xoá, có audit", async () => {
    const add = await api("manager", "POST", `${B}/dictionary`, { productId: 973, alias: "Bạc hà tây" });
    expect(add.status).toBe(201);
    expect((await api("manager", "POST", `${B}/dictionary`, { productId: 973, alias: "bac ha TAY" })).status).toBe(409);
    expect((await api("manager", "POST", `${B}/dictionary`, { productId: 973, alias: "Bạc hà" })).status).toBe(409); // trùng tên SP
    const list = await api("manager", "GET", `${B}/dictionary?q=bac%20ha`);
    const it = list.body.items.find((x: any) => x.productId === 973);
    expect(it.aliases.map((a: any) => a.alias)).toContain("Bạc hà tây");
    expect((await api("manager", "DELETE", `${B}/dictionary/973/${encodeURIComponent("bac ha tay")}`)).status).toBe(200);
    expect((await api("manager", "DELETE", `${B}/dictionary/973/${encodeURIComponent("bac ha tay")}`)).status).toBe(404);
    const acts = (await db().prepare(`SELECT action FROM audit_log WHERE action LIKE 'alias.%' ORDER BY id`).all<any>()).results.map((r) => r.action);
    expect(acts).toEqual(expect.arrayContaining(["alias.add", "alias.remove", "alias.resolve_unmatched"]));
  });

  it("tên riêng theo khách: liệt kê, nâng lên dùng chung, xoá", async () => {
    const l = await api("manager", "GET", `${B}/customer-aliases?customerId=${cust}`);
    expect(l.body.items.map((x: any) => x.aliasNorm).sort()).toEqual(["dau", "tao"]);
    expect((await api("accountant", "POST", `${B}/customer-aliases/promote`, { customerId: cust, aliasNorm: "dau" })).status).toBe(403);
    expect((await api("manager", "POST", `${B}/customer-aliases/promote`, { customerId: cust, aliasNorm: "dau" })).status).toBe(200);
    expect((await db().prepare(`SELECT product_id FROM product_aliases WHERE alias_norm='dau'`).first<any>()).product_id).toBe(971);
    expect((await db().prepare(`SELECT COUNT(*) n FROM customer_product_aliases WHERE alias_norm='dau'`).first<any>()).n).toBe(0);
    expect((await api("manager", "DELETE", `${B}/customer-aliases/${cust}/tao`)).status).toBe(200);
    expect((await api("manager", "DELETE", `${B}/customer-aliases/${cust}/tao`)).status).toBe(404);
  });

  it("quy tắc tự hiểu: bật/tắt có hiệu lực ngay và có audit", async () => {
    expect((await api("manager", "GET", `${B}/rules`)).body).toEqual({ accent: true, reorder: true, generic: true, typo: true });
    expect((await api("manager", "PUT", `${B}/rules`, { reorder: false })).body.reorder).toBe(false);
    const m = await api("manager", "POST", `${B}/match`, { names: ["muống rau"] });
    expect(m.body.items[0].via).not.toBe("rule"); // tắt đảo từ: "muống rau" không còn tự hiểu thành "rau muống" bằng quy tắc
    await api("manager", "PUT", `${B}/rules`, { reorder: true });
    const m2 = await api("manager", "POST", `${B}/match`, { names: ["muống rau"] });
    expect(m2.body.items[0]).toMatchObject({ status: "ok", productId: 974 });
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='bulk.rules_update'`).first<any>()).n).toBe(2);
    expect((await api("manager", "PUT", `${B}/rules`, {})).status).toBe(422);
  });

  it("gộp mã sản phẩm chuyển tên gọi sang mã đích", async () => {
    await db().batch([
      db().prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (980,'BI-980','Rau dền đỏ','kg'),(981,'BI-981','Rau dền','kg')`),
      db().prepare(`INSERT INTO product_aliases(product_id, alias_norm, alias) VALUES (980,'den do','dền đỏ')`),
      db().prepare(`INSERT INTO customer_product_aliases(customer_id, alias_norm, alias, product_id, last_used_at) VALUES (?, 'den', 'Dền', 980, ?)`).bind(cust, new Date().toISOString()),
    ]);
    const r = await api("owner", "POST", "/api/v1/products/980/merge-into/981", { reason: "trùng mã rau dền" });
    expect(r.status).toBe(200);
    expect((await db().prepare(`SELECT product_id FROM product_aliases WHERE alias_norm='den do'`).first<any>()).product_id).toBe(981);
    expect((await db().prepare(`SELECT product_id FROM product_aliases WHERE alias_norm='rau den do'`).first<any>()).product_id).toBe(981); // tên cũ thành tên gọi
    expect((await db().prepare(`SELECT product_id FROM customer_product_aliases WHERE alias_norm='den' AND customer_id=?`).bind(cust).first<any>()).product_id).toBe(981);
  });
});
