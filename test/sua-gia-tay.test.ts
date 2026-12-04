import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";
import { can, ROLE_PERMS } from "../src/worker/lib/rbac";

// Sửa giá bán tay khi bán hàng (phản hồi khách: "chỉnh giá thủ công"): quyền sales.price_edit chỉ chủ + quản lý.
// POS: giá dưới bảng giá vẫn qua luồng duyệt giảm giá / dưới vốn. Đơn sỉ: dưới vốn / dưới biên lãi tối thiểu cần b2b.approve.
const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uuid = () => `sgt-${++seq}-${crypto.randomUUID()}`;
const tomorrow = () => addDays(vnDate(), 1);
// Táo (1): giá 100.000, vốn 60.000 · Nho (2): giá 200.000, vốn 150.000
const sell = (role: string, unitPriceOverride: number | undefined, extra: Record<string, unknown> = {}, productId = 1, qty = 1) =>
  api(role, "POST", `${V}/pos/orders`, {
    clientUuid: uuid(), lines: [{ productId, unit: "kg", qty, ...(unitPriceOverride != null ? { unitPriceOverride } : {}) }],
    payments: [{ method: "cash", amount: (unitPriceOverride ?? (productId === 1 ? 100000 : 200000)) * qty }], ...extra,
  });

let cust: { id: number; addressId: number };
const order = (lines: any[], role = "manager", draft = true) =>
  api(role, "POST", `${V}/b2b/orders`, { customerId: cust.id, addressId: cust.addressId, deliveryDate: tomorrow(), clientUuid: uuid(), draft, lines });
const granted: [string, string][] = [];
const grant = (role: keyof typeof ROLE_PERMS, ...perms: string[]) => {
  for (const p of perms) if (!(ROLE_PERMS[role] as Set<string>).has(p)) { (ROLE_PERMS[role] as Set<string>).add(p); granted.push([role, p]); }
};
afterEach(() => { for (const [r, p] of granted.splice(0)) (ROLE_PERMS[r as keyof typeof ROLE_PERMS] as Set<string>).delete(p); });

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().batch([db().prepare(`UPDATE lots SET qty_in_milli=500000, qty_on_hand_milli=500000`)]);
  for (const r of ["cashier", "manager", "owner"]) expect((await api(r, "POST", `${V}/shifts/open`, { openingCash: 0 })).status).toBe(201);
  const c = await api("owner", "POST", `${V}/customers`, {
    name: "Nhà hàng sửa giá", type: "b2b", customerGroupId: 1, creditLimit: 100_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Anh Tùng", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }],
  });
  expect(c.status).toBe(201);
  cust = { id: c.body.id, addressId: c.body.addresses[0].id };
});

describe("quyền sales.price_edit", () => {
  it("mặc định chỉ chủ và quản lý", () => {
    for (const r of Object.keys(ROLE_PERMS) as (keyof typeof ROLE_PERMS)[]) expect(can(r, "sales.price_edit"), r).toBe(r === "owner" || r === "manager");
  });
  it("/auth/me trả quyền cho giao diện", async () => {
    expect((await api("manager", "GET", "/api/auth/me")).body.permissions).toContain("sales.price_edit");
    expect((await api("cashier", "GET", "/api/auth/me")).body.permissions).not.toContain("sales.price_edit");
  });
});

describe("POS: sửa giá tay", () => {
  it("thu ngân gửi giá khác bảng giá → 403 price_edit_forbidden, không tạo phiếu duyệt; gửi đúng giá bảng → được", async () => {
    const before = (await db().prepare(`SELECT COUNT(*) n FROM approvals`).first<{ n: number }>())!.n;
    const r = await sell("cashier", 90000);
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("price_edit_forbidden");
    expect(r.body.error.message).toMatch(/quyền sửa giá/);
    expect((await db().prepare(`SELECT COUNT(*) n FROM approvals`).first<{ n: number }>())!.n).toBe(before);
    // giá tăng cũng là sửa giá
    expect((await sell("cashier", 120000)).status).toBe(403);
    // gửi đúng giá bảng giá (không đổi) thì không tính là sửa giá
    expect((await sell("cashier", 100000)).status).toBe(201);
  });

  it("quản lý sửa giá trong ngưỡng → bán được, đơn giá lưu giá mới, ghi nhật ký giá cũ → giá mới", async () => {
    const r = await sell("manager", 95000);
    expect(r.status).toBe(201);
    expect(r.body.lines[0].unit_price).toBe(95000);
    const a = await db().prepare(`SELECT user_id, after_json FROM audit_log WHERE action = 'order.price_override' AND entity_id = ?`).bind(String(r.body.id)).first<{ user_id: number; after_json: string }>();
    expect(a!.user_id).toBe(2); // manager
    expect(JSON.parse(a!.after_json).lines).toEqual([{ productId: 1, unit: "kg", oldPrice: 100000, newPrice: 95000, priceListId: 1 }]);
  });

  it("quản lý sửa giá dưới vốn → vẫn qua luồng duyệt (tự duyệt phải ghi lý do), có lý do thì được", async () => {
    const no = await sell("manager", 50000); // vốn Táo 60.000
    expect(no.status).toBe(422);
    expect(no.body.error.code).toBe("override_reason_required");
    expect(no.body.error.details.reasons).toContain("below_cost");
    const ok = await sell("manager", 50000, { overrideReason: "Xả hàng cuối ngày" });
    expect(ok.status).toBe(201);
    expect(await db().prepare(`SELECT 1 x FROM audit_log WHERE action = 'order.price_override' AND entity_id = ?`).bind(String(ok.body.id)).first()).toBeTruthy();
  });

  it("người có quyền sửa giá nhưng không tự duyệt được: dưới vốn → cần quản lý duyệt (approval_required, PIN/Duyệt)", async () => {
    grant("cashier", "sales.price_edit");
    const r = await sell("cashier", 50000);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("approval_required");
    expect(r.body.error.details.reasons).toContain("below_cost");
    // giảm nhẹ trong ngưỡng (≤ 10%) không cần duyệt
    expect((await sell("cashier", 95000)).status).toBe(201);
  });
});

describe("Đơn sỉ: sửa giá tay", () => {
  it("quản lý (sales.price_edit) sửa giá → lưu giá mới, ghi nhật ký", async () => {
    const r = await order([{ productId: 1, unit: "kg", qty: 2, unitPrice: 90000 }]);
    expect(r.status).toBe(201);
    expect(r.body.lines[0]).toMatchObject({ unitPrice: 90000, lineTotal: 180000 });
    const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'b2b_order.price_override' AND entity_id = ?`).bind(r.body.code).first<{ after_json: string }>();
    expect(JSON.parse(a!.after_json).lines).toEqual([{ productId: 1, unit: "kg", oldPrice: 100000, newPrice: 90000, belowMargin: false }]);
  });

  it("không có sales.price_edit → 403 price_override_forbidden", async () => {
    grant("accountant", "b2b.write");
    const r = await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 90000 }], "accountant");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("price_override_forbidden");
    // không gửi giá / gửi đúng giá bảng → được
    expect((await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 100000 }], "accountant")).status).toBe(201);
  });

  it("dưới biên lãi tối thiểu mà không có b2b.approve → 403; có b2b.approve → được (ghi belowMargin)", async () => {
    grant("accountant", "b2b.write", "sales.price_edit"); // accountant: có xem giá vốn, không có b2b.approve
    // vốn Táo 60.000, biên tối thiểu 8% → tối thiểu 64.800
    const low = await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 62000 }], "accountant");
    expect(low.status).toBe(403);
    expect(low.body.error.code).toBe("price_below_margin");
    expect(low.body.error.details).toMatchObject({ cost: 60000, minPrice: 64800 }); // có prices.view_cost → thấy số
    const below = await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 50000 }], "accountant");
    expect(below.status).toBe(403);
    expect(below.body.error.message).toMatch(/giá vốn/);
    expect((await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 70000 }], "accountant")).status).toBe(201);
    const ok = await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 50000 }], "manager");
    expect(ok.status).toBe(201);
    const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'b2b_order.price_override' AND entity_id = ?`).bind(ok.body.code).first<{ after_json: string }>();
    expect(JSON.parse(a!.after_json).lines[0]).toMatchObject({ newPrice: 50000, belowMargin: true });
  });

  it("không lộ giá vốn trong lỗi cho người không có prices.view_cost", async () => {
    grant("online_staff", "b2b.write", "sales.price_edit");
    const r = await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 62000 }], "online_staff");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("price_below_margin");
    expect(r.body.error.details.cost).toBeUndefined();
    expect(r.body.error.details.minPrice).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toMatch(/60[.,]?000|64[.,]?800/);
  });

  it("sửa đơn: gửi lại đúng giá đã lưu không tính là sửa giá mới (người không có quyền vẫn sửa được số lượng)", async () => {
    const r = await order([{ productId: 1, unit: "kg", qty: 1, unitPrice: 90000 }]);
    expect(r.status).toBe(201);
    grant("accountant", "b2b.write");
    const up = await api("accountant", "PUT", `${V}/b2b/orders/${r.body.id}`, { lines: [{ productId: 1, unit: "kg", qty: 3, unitPrice: 90000 }] });
    expect(up.status).toBe(200);
    expect(up.body.lines[0]).toMatchObject({ unitPrice: 90000, lineTotal: 270000 });
    const n = await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action = 'b2b_order.price_override' AND entity_id = ?`).bind(r.body.code).first<{ n: number }>();
    expect(n!.n).toBe(1); // chỉ lần tạo
    const again = await api("accountant", "PUT", `${V}/b2b/orders/${r.body.id}`, { lines: [{ productId: 1, unit: "kg", qty: 3, unitPrice: 85000 }] });
    expect(again.status).toBe(403);
  });
});

describe("gợi ý giá (POST /prices/quote-batch hints)", () => {
  it("giá lần trước cho khách; gợi ý từ giá nhập chỉ cho người xem giá vốn", async () => {
    expect((await order([{ productId: 2, unit: "kg", qty: 1, unitPrice: 190000 }], "manager", false)).status).toBe(201);
    const body = { productIds: [1, 2], channel: "pos", customerId: cust.id, hints: true };
    const m = await api("manager", "POST", `${V}/prices/quote-batch`, body);
    expect(m.status).toBe(200);
    expect(m.body.hints["2"]).toMatchObject({ lastPrice: 190000, costSuggested: 173000 }); // 150.000 × 1,15 → 172.500 → làm tròn lên 173.000
    const cs = await api("cashier", "POST", `${V}/prices/quote-batch`, body);
    expect(cs.status).toBe(200);
    expect(cs.body.hints["2"].lastPrice).toBe(190000);
    expect(cs.body.hints["2"].costSuggested).toBeUndefined();
    expect(cs.body.hints["1"]?.costSuggested).toBeUndefined();
  });
});
