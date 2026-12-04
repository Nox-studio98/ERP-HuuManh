import { beforeAll, describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { app } from "../src/worker/index";
import { api, login, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";

// PR5: nguồn đơn (order_sources + orders.source_code) — backfill, ghi ở nơi tạo đơn, lọc/xuất, danh mục và phân quyền.
const db = () => testEnv.DB;
const src = async (id: number) => (await db().prepare(`SELECT source_code s FROM orders WHERE id = ?`).bind(id).first<{ s: string | null }>())!.s;
let n = 0;
const ins = async (channel: string, extra: { source?: string; kind?: string; original?: number } = {}) =>
  (await db()
    .prepare(`INSERT INTO orders(code, channel, kind, store_id, status, source, original_order_id, total) VALUES (?,?,?,1,'completed',?,?,1000) RETURNING id`)
    .bind(`NGUON-${++n}`, channel, extra.kind ?? "sale", extra.source ?? null, extra.original ?? null)
    .first<{ id: number }>())!.id;

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().batch([
    db().prepare(`INSERT INTO delivery_zones(id, name, districts_json, fee, free_over, min_order) VALUES (1,'Nội thành','["Quận 1"]',15000,500000,0)`),
  ]);
  expect((await api("cashier", "POST", "/api/v1/shifts/open", { openingCash: 0 })).status).toBe(201);
});

describe("migration 0089: backfill + trigger", () => {
  it("seeds built-in sources idempotently", async () => {
    const r = await db().prepare(`SELECT code FROM order_sources ORDER BY sort`).all<{ code: string }>();
    expect(r.results.map((x) => x.code)).toEqual(expect.arrayContaining(["quay", "website", "zalo", "facebook", "dien_thoai", "mang_xa_hoi", "si", "fresco"]));
  });

  it("backfills existing orders by channel (pos→quay, online→website, b2b→si, fresco→fresco, social→mang_xa_hoi, giao từ quầy→quay)", async () => {
    const ids = { pos: await ins("pos"), online: await ins("online"), b2b: await ins("b2b"), fresco: await ins("fresco"), social: await ins("social"), posDelivery: await ins("social", { source: "pos" }) };
    // giả lập dữ liệu trước migration: xoá nguồn rồi chạy lại đúng câu UPDATE trong 0089
    await db().prepare(`UPDATE orders SET source_code = NULL WHERE id IN (${Object.values(ids).join(",")})`).run();
    const mig = ((testEnv as any).TEST_MIGRATIONS as { name: string; queries: string[] }[]).find((m) => m.name.startsWith("0089"))!;
    const backfill = mig.queries.find((q) => /^\s*UPDATE orders SET source_code/.test(q))!;
    expect(backfill).toBeTruthy();
    await db().prepare(backfill).run();
    expect(await src(ids.pos)).toBe("quay");
    expect(await src(ids.online)).toBe("website");
    expect(await src(ids.b2b)).toBe("si");
    expect(await src(ids.fresco)).toBe("fresco");
    expect(await src(ids.social)).toBe("mang_xa_hoi");
    expect(await src(ids.posDelivery)).toBe("quay");
  });

  it("trigger fills source for writers that do not set it; returns inherit the original's source", async () => {
    const o = await ins("online");
    expect(await src(o)).toBe("website");
    await db().prepare(`UPDATE orders SET source_code = 'zalo' WHERE id = ?`).bind(o).run();
    const ret = await ins("online", { kind: "return", original: o });
    expect(await src(ret)).toBe("zalo");
  });
});

describe("order creators write source_code", () => {
  it("POS checkout → quay", async () => {
    const r = await api("cashier", "POST", "/api/v1/pos/orders", { clientUuid: "nguon-pos-0001-xxxx", lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 100000 }] });
    expect(r.status).toBe(201);
    expect(await src(r.body.id)).toBe("quay");
    expect(r.body.source_name).toBe("Tại quầy");
  });

  const social = { receiverName: "Chị Lan", receiverPhone: "0988000111", addressLine: "5 Nguyễn Huệ", district: "Quận 1", paymentMethod: "cod", items: [{ productId: 1, unit: "kg", qty: 1 }] };
  it("staff online order stores the chosen source; default mang_xa_hoi", async () => {
    const fb = await api("online_staff", "POST", "/api/v1/online-orders", { ...social, sourceCode: "facebook" });
    expect(fb.status).toBe(201);
    expect(await src(fb.body.id)).toBe("facebook");
    const none = await api("online_staff", "POST", "/api/v1/online-orders", social);
    expect(none.status).toBe(201);
    expect(await src(none.body.id)).toBe("mang_xa_hoi");
  });

  it("rejects unknown or hidden source with 422", async () => {
    const bad = await api("online_staff", "POST", "/api/v1/online-orders", { ...social, sourceCode: "khong_co" });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("invalid_source");
    expect((await api("owner", "PATCH", "/api/v1/order-sources/dien_thoai", { active: false })).status).toBe(200);
    const hidden = await api("online_staff", "POST", "/api/v1/online-orders", { ...social, sourceCode: "dien_thoai" });
    expect(hidden.status).toBe(422);
    expect((await api("owner", "PATCH", "/api/v1/order-sources/dien_thoai", { active: true })).status).toBe(200);
  });
});

describe("GET /orders + export theo nguồn", () => {
  it("filters by source and returns source code/name", async () => {
    const web = await ins("online");
    const all = await api("manager", "GET", "/api/v1/orders?source=website&limit=200");
    expect(all.status).toBe(200);
    expect(all.body.items.length).toBeGreaterThan(0);
    expect(all.body.items.every((o: any) => o.source_code === "website" && o.source_name === "Website")).toBe(true);
    expect(all.body.items.some((o: any) => o.id === web)).toBe(true);
    const fb = await api("manager", "GET", "/api/v1/orders?source=facebook&limit=200");
    expect(fb.body.items.every((o: any) => o.source_code === "facebook")).toBe(true);
    expect(fb.body.items.some((o: any) => o.id === web)).toBe(false);
  });

  it("order-lines export has a Nguồn đơn column", async () => {
    const token = await login("owner");
    const res = await app.request(`/api/v1/exports/order-lines.xlsx?source=quay`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(res.status).toBe(200);
    const xml = strFromU8(unzipSync(new Uint8Array(await res.arrayBuffer()))["xl/worksheets/sheet1.xml"]);
    expect(xml).toContain("Nguồn đơn");
    expect(xml).toContain("Tại quầy");
  });
});

describe("danh mục nguồn đơn: CRUD + quyền", () => {
  it("lists active sources for any orders.view role; all=1 includes hidden", async () => {
    const r = await api("cashier", "GET", "/api/v1/order-sources");
    expect(r.status).toBe(200);
    expect(r.body.items.find((x: any) => x.code === "website")).toMatchObject({ name: "Website", isBuiltin: true, active: true });
  });

  it("owner creates (auto code from name), renames, hides; cashier/manager forbidden", async () => {
    expect((await api("cashier", "POST", "/api/v1/order-sources", { name: "TikTok" })).status).toBe(403);
    expect((await api("manager", "POST", "/api/v1/order-sources", { name: "TikTok" })).status).toBe(403);
    expect((await api("cashier", "PATCH", "/api/v1/order-sources/zalo", { name: "Zalo OA" })).status).toBe(403);
    const c = await api("owner", "POST", "/api/v1/order-sources", { name: "TikTok Shop" });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ code: "tiktok_shop", name: "TikTok Shop", channel: "social", active: true, isBuiltin: false });
    expect((await api("owner", "POST", "/api/v1/order-sources", { name: "Trùng", code: "tiktok_shop" })).status).toBe(409);
    expect((await api("owner", "POST", "/api/v1/order-sources", { name: "x", code: "Mã Sai!" })).status).toBe(422);
    const ren = await api("owner", "PATCH", "/api/v1/order-sources/tiktok_shop", { name: "TikTok" });
    expect(ren.body).toMatchObject({ code: "tiktok_shop", name: "TikTok" });
    expect((await api("owner", "PATCH", "/api/v1/order-sources/tiktok_shop", { active: false })).body.active).toBe(false);
    expect((await api("cashier", "GET", "/api/v1/order-sources")).body.items.some((x: any) => x.code === "tiktok_shop")).toBe(false);
    expect((await api("owner", "GET", "/api/v1/order-sources?all=1")).body.items.some((x: any) => x.code === "tiktok_shop")).toBe(true);
    const audit = await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE entity = 'order_source' AND entity_id = 'tiktok_shop'`).first<{ n: number }>();
    expect(audit!.n).toBe(3);
  });

  it("built-in sources can be renamed but not hidden; unknown → 404", async () => {
    expect((await api("owner", "PATCH", "/api/v1/order-sources/website", { active: false })).status).toBe(422);
    const r = await api("owner", "PATCH", "/api/v1/order-sources/website", { name: "Website Rau Huy Hùng" });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe("Website Rau Huy Hùng");
    await api("owner", "PATCH", "/api/v1/order-sources/website", { name: "Website" });
    expect((await api("owner", "PATCH", "/api/v1/order-sources/khong_co", { name: "x" })).status).toBe(404);
  });
});
