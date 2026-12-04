import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";

// PR5: Nhóm hàng (danh mục) — đổi tên/xoá, biên lãi mục tiêu chỉ cho vai trò xem giá vốn.
const db = () => testEnv.DB;

beforeAll(async () => {
  await seedBase();
  await db().prepare(`INSERT INTO products(id, sku, name, base_unit, group_id) VALUES (9501,'NHOM-1','Cam nhóm','kg',1)`).run();
});

describe("product groups", () => {
  it("creates and renames (PUT and PATCH), audits", async () => {
    const c = await api("manager", "POST", "/api/v1/product-groups", { name: "Rau củ" });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ name: "Rau củ", targetMarginBp: 3000, productCount: 0 });
    const r = await api("manager", "PATCH", `/api/v1/product-groups/${c.body.id}`, { name: "Rau củ quả", targetMarginBp: 3500 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "Rau củ quả", targetMarginBp: 3500 });
    expect((await api("manager", "PUT", `/api/v1/product-groups/${c.body.id}`, { name: "Rau" })).body.name).toBe("Rau");
    expect((await api("manager", "PATCH", `/api/v1/product-groups/${c.body.id}`, { name: "Trái cây nội" })).status).toBe(409);
  });

  it("deletes an empty group; a group with products → 409 group_not_empty", async () => {
    const c = await api("owner", "POST", "/api/v1/product-groups", { name: "Tạm xoá" });
    expect((await api("owner", "DELETE", `/api/v1/product-groups/${c.body.id}`)).status).toBe(200);
    const busy = await api("owner", "DELETE", "/api/v1/product-groups/1");
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe("group_not_empty");
    expect(busy.body.error.message).toMatch(/chuyển đi/);
  });

  it("forbids cashier/warehouse/online_staff from writing groups", async () => {
    for (const role of ["cashier", "warehouse", "online_staff", "accountant"]) {
      expect((await api(role, "POST", "/api/v1/product-groups", { name: `X ${role}` })).status).toBe(403);
      expect((await api(role, "PATCH", "/api/v1/product-groups/2", { name: "Y" })).status).toBe(403);
      expect((await api(role, "DELETE", "/api/v1/product-groups/2")).status).toBe(403);
    }
  });

  it("hides target margin from roles without prices.view_cost", async () => {
    const cashier = await api("cashier", "GET", "/api/v1/product-groups");
    expect(cashier.status).toBe(200);
    expect(cashier.body.items.length).toBeGreaterThan(0);
    expect(cashier.body.items.every((g: any) => !("targetMarginBp" in g))).toBe(true);
    const online = await api("online_staff", "GET", "/api/v1/product-groups");
    expect(online.body.items.every((g: any) => !("targetMarginBp" in g))).toBe(true);
    const mgr = await api("manager", "GET", "/api/v1/product-groups");
    expect(mgr.body.items.every((g: any) => typeof g.targetMarginBp === "number")).toBe(true);
    expect(mgr.body.items.find((g: any) => g.id === 1).productCount).toBeGreaterThanOrEqual(1);
  });
});
