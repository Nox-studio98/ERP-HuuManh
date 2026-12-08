// Đơn mẫu theo khách sỉ (migration 0093): CRUD, quyền, không xem chéo khách, hàng ngừng bán, lưu mẫu từ đơn cũ.
import { beforeAll, describe, expect, it } from "vitest";
import { api } from "./helpers";
import { V, db, newCustomer, newOrder, seedProducts } from "./don-si-fixtures";

let a: { id: number; addresses: { id: number }[] };
let b: { id: number; addresses: { id: number }[] };

beforeAll(async () => {
  await seedProducts();
  await db().batch([
    db().prepare(`INSERT OR IGNORE INTO products(id, sku, name, base_unit) VALUES (9930,'DM-A','Cải ngọt DM','kg'),(9931,'DM-B','Hàng ngừng DM','kg')`),
    db().prepare(`INSERT OR IGNORE INTO product_units(product_id, unit, factor_milli) VALUES (9930,'thung',10000)`),
    db().prepare(`INSERT OR IGNORE INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES (1,9930,7000,'2020-01-01T00:00:00Z','active',1),(1,9931,9000,'2020-01-01T00:00:00Z','active',1)`),
  ]);
  a = await newCustomer({}, 3);
  b = await newCustomer({}, 1);
});

describe("Đơn mẫu theo khách", () => {
  it("tạo / xem / sửa / xoá; số lượng mặc định; ghi nhật ký", async () => {
    const c = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, {
      name: "Hằng ngày", note: "Đặt trước 17h",
      lines: [{ productId: 941, unit: "kg", defaultQty: 2.5 }, { productId: 940, unit: "bo" }, { productId: 9930, unit: "thung", defaultQty: null }, { productId: 941, unit: "kg", defaultQty: 9 }],
    });
    expect(c.status).toBe(201);
    // trùng hàng → giữ dòng đầu, đúng thứ tự
    expect(c.body.lines.map((l: any) => [l.productId, l.unit, l.defaultQty])).toEqual([[941, "kg", 2.5], [940, "bo", null], [9930, "thung", null]]);
    const tid = c.body.id;

    const list = await api("warehouse", "GET", `${V}/b2b/customers/${a.id}/templates`);
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([expect.objectContaining({ id: tid, name: "Hằng ngày", lineCount: 3, active: true })]);

    const u = await api("manager", "PUT", `${V}/b2b/customers/${a.id}/templates/${tid}`, { name: "Hằng ngày (sáng)", lines: [{ productId: 940, unit: "bo", defaultQty: 10 }] });
    expect(u.status).toBe(200);
    expect(u.body.name).toBe("Hằng ngày (sáng)");
    expect(u.body.lines).toEqual([expect.objectContaining({ productId: 940, defaultQty: 10, productActive: true })]);
    expect(u.body.note).toBe("Đặt trước 17h");

    // tắt mẫu: không còn trong danh sách mặc định, vẫn có khi all=1
    await api("manager", "PUT", `${V}/b2b/customers/${a.id}/templates/${tid}`, { active: false });
    expect((await api("manager", "GET", `${V}/b2b/customers/${a.id}/templates`)).body.items).toHaveLength(0);
    expect((await api("manager", "GET", `${V}/b2b/customers/${a.id}/templates?all=1`)).body.items).toHaveLength(1);

    const audit = await db().prepare(`SELECT action FROM audit_log WHERE entity = 'order_template' ORDER BY id`).all<{ action: string }>();
    expect(audit.results.map((r) => r.action)).toEqual(expect.arrayContaining(["b2b_template.create", "b2b_template.update"]));

    expect((await api("manager", "DELETE", `${V}/b2b/customers/${a.id}/templates/${tid}`)).status).toBe(200);
    expect((await api("manager", "GET", `${V}/b2b/customers/${a.id}/templates/${tid}`)).status).toBe(404);
    expect((await db().prepare(`SELECT COUNT(*) n FROM order_template_lines WHERE template_id = ?`).bind(tid).first<{ n: number }>())!.n).toBe(0);
  });

  it("quyền: thu ngân không xem; kho chỉ xem, không tạo / sửa / xoá", async () => {
    const c = await api("owner", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Quyền", lines: [{ productId: 940, unit: "bo" }] });
    expect(c.status).toBe(201);
    expect((await api("cashier", "GET", `${V}/b2b/customers/${a.id}/templates`)).status).toBe(403);
    expect((await api("warehouse", "GET", `${V}/b2b/customers/${a.id}/templates/${c.body.id}`)).status).toBe(200);
    expect((await api("warehouse", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "X", lines: [{ productId: 940, unit: "bo" }] })).status).toBe(403);
    expect((await api("warehouse", "PUT", `${V}/b2b/customers/${a.id}/templates/${c.body.id}`, { name: "Y" })).status).toBe(403);
    expect((await api("warehouse", "DELETE", `${V}/b2b/customers/${a.id}/templates/${c.body.id}`)).status).toBe(403);
    // zod: tên rỗng, số lượng âm
    expect((await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: " ", lines: [{ productId: 940, unit: "bo" }] })).status).toBe(422);
    expect((await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Âm", lines: [{ productId: 940, unit: "bo", defaultQty: -1 }] })).status).toBe(422);
    expect((await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Rỗng", lines: [] })).body.error.code).toBe("empty_template");
  });

  it("khách khác không xem / sửa / xoá được mẫu", async () => {
    const c = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Riêng A", lines: [{ productId: 941, unit: "kg" }] });
    const tid = c.body.id;
    expect((await api("manager", "GET", `${V}/b2b/customers/${b.id}/templates/${tid}`)).status).toBe(404);
    expect((await api("manager", "PUT", `${V}/b2b/customers/${b.id}/templates/${tid}`, { name: "Cướp" })).status).toBe(404);
    expect((await api("manager", "DELETE", `${V}/b2b/customers/${b.id}/templates/${tid}`)).status).toBe(404);
    expect((await api("manager", "GET", `${V}/b2b/customers/${b.id}/templates`)).body.items.map((t: any) => t.id)).not.toContain(tid);
    expect((await api("manager", "GET", `${V}/b2b/customers/${a.id}/templates/${tid}`)).body.name).toBe("Riêng A");
  });

  it("hàng ngừng bán: không cho thêm vào mẫu; mẫu cũ vẫn trả dòng nhưng đánh dấu productActive=false; đơn vị lạ bị chặn", async () => {
    const bad = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Có hàng ngừng", lines: [{ productId: 9931, unit: "kg" }] });
    expect(bad.status).toBe(201); // lúc này còn bán
    await db().prepare(`UPDATE products SET active = 0 WHERE id = 9931`).run();
    const again = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Sau ngừng", lines: [{ productId: 940, unit: "bo" }, { productId: 9931, unit: "kg" }] });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe("product_inactive");
    const d = await api("manager", "GET", `${V}/b2b/customers/${a.id}/templates/${bad.body.id}`);
    expect(d.body.lines).toEqual([expect.objectContaining({ productId: 9931, productActive: false })]);
    const unit = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Đơn vị lạ", lines: [{ productId: 940, unit: "thung" }] });
    expect(unit.status).toBe(422);
    expect(unit.body.error.code).toBe("unknown_unit");
  });

  it("lưu thành mẫu từ đơn cũ: chỉ đơn của chính khách, bỏ hàng ngừng bán, tuỳ chọn giữ số lượng theo đơn vị dòng", async () => {
    await db().prepare(`UPDATE products SET active = 1 WHERE id = 9931`).run();
    const o = await newOrder(a.id, a.addresses[0].id, [{ productId: 941, unit: "kg", qty: 3 }, { productId: 9930, unit: "thung", qty: 2 }, { productId: 9931, unit: "kg", qty: 1 }], undefined, "owner");
    await db().prepare(`UPDATE products SET active = 0 WHERE id = 9931`).run();
    expect((await api("manager", "POST", `${V}/b2b/customers/${b.id}/templates`, { name: "Chéo", fromOrderId: o.id })).status).toBe(404);
    const t = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Từ đơn cũ", fromOrderId: o.id, withQty: true });
    expect(t.status).toBe(201);
    expect(t.body.skipped).toBe(1);
    expect(t.body.lines.map((l: any) => [l.productId, l.unit, l.defaultQty])).toEqual([[941, "kg", 3], [9930, "thung", 2]]);
    const t2 = await api("manager", "POST", `${V}/b2b/customers/${a.id}/templates`, { name: "Từ đơn cũ trống", fromOrderId: o.id });
    expect(t2.body.lines.every((l: any) => l.defaultQty === null)).toBe(true);
  });
});
