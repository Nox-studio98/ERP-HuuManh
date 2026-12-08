import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";

beforeAll(async () => { await seedBase(); });

describe("danh mục đơn vị /units", () => {
  it("seed sẵn 7 đơn vị cũ, ai có quyền xem hàng cũng đọc được", async () => {
    const r = await api("cashier", "GET", "/api/v1/units");
    expect(r.status).toBe(200);
    const codes = r.body.items.filter((u: any) => u.active).map((u: any) => u.code);
    for (const c of ["kg", "trai", "khay", "hop", "thung", "tui", "bo"]) expect(codes).toContain(c);
    expect(r.body.items.find((u: any) => u.code === "kg").isWeight).toBe(true);
  });

  it("thêm đơn vị mới: kiểm mã, chặn trùng, cần quyền sửa hàng hoá", async () => {
    expect((await api("cashier", "POST", "/api/v1/units", { code: "can_ky", name: "Cân ký" })).status).toBe(403);
    expect((await api("owner", "POST", "/api/v1/units", { code: "Có Dấu", name: "x" })).status).toBe(422);
    const ok = await api("owner", "POST", "/api/v1/units", { code: "lang", name: "lạng", isWeight: true });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ code: "lang", name: "lạng", isWeight: true, active: true });
    expect((await api("owner", "POST", "/api/v1/units", { code: "lang", name: "lạng" })).status).toBe(409);
  });

  it("sửa tên, ngừng dùng; hàng đang dùng đơn vị vẫn được đếm; đơn vị không có thì 404; không có đường xoá", async () => {
    await testEnv.DB.prepare(`INSERT INTO products(id, sku, name, base_unit) VALUES (9401,'U-1','Hàng thử đơn vị','lang')`).run();
    const r = await api("owner", "PATCH", "/api/v1/units/lang", { name: "lạng ta", active: false });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "lạng ta", active: false, usedCount: 1 });
    expect((await api("owner", "PATCH", "/api/v1/units/khong_co", { name: "x" })).status).toBe(404);
    expect((await api("owner", "DELETE", "/api/v1/units/lang")).status).toBeGreaterThanOrEqual(404);
  });
});
