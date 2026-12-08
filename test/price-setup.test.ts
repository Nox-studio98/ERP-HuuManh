import { beforeAll, describe, expect, it } from "vitest";
import { api, login, seedBase, testEnv } from "./helpers";
import { seedSales } from "./seed-sales";
import { app } from "../src/worker/index";
import { resolvePrice } from "../src/worker/services/pricing";
import { listAppliesAt } from "../src/worker/lib/price-schedule";
import { buildXlsx } from "../src/worker/services/xlsx";

// Thiết lập giá kiểu KiotViet: bảng giá (hiệu lực, khung giờ, công thức, phạm vi), lưới nhiều bảng, xoá, Excel, > 100 hàng.
const V = "/api/v1";
const db = () => testEnv.DB;
let seq = 0;
const uuid = () => `ps-${++seq}-${crypto.randomUUID()}`;
// Bảng giá tạo trong test có hiệu lực từ lúc tạo, nên ngày thử phải ở tương lai:
// MON = thứ Hai kế tiếp theo giờ VN (ít nhất từ ngày mai), SAT = thứ Bảy cùng tuần.
const vnDay = (offsetDays: number) => new Date(Date.now() + 7 * 3600_000 + offsetDays * 86400_000);
const MON = (() => { for (let i = 1; ; i++) { const d = vnDay(i); if (d.getUTCDay() === 1) return d.toISOString().slice(0, 10); } })();
const SAT = new Date(Date.parse(`${MON}T00:00:00Z`) + 5 * 86400_000).toISOString().slice(0, 10);
const vn = (hhmm: string, day = MON) => new Date(`${day}T${hhmm}:00+07:00`).toISOString();
const mkList = (over: Record<string, unknown> = {}) =>
  api("owner", "POST", `${V}/price-lists`, { name: `BG ${++seq}`, channel: "all", kind: "promo", priority: 50, ...over });

beforeAll(async () => {
  await seedBase();
  await seedSales();
  await db().prepare(`UPDATE lots SET qty_in_milli=500000, qty_on_hand_milli=500000`).run();
  expect((await api("manager", "POST", `${V}/shifts/open`, { openingCash: 0 })).status).toBe(201);
  expect((await api("cashier", "POST", `${V}/shifts/open`, { openingCash: 0 })).status).toBe(201);
});

describe("khung thời gian áp dụng (giờ VN)", () => {
  it("listAppliesAt: hiệu lực, thứ, khung giờ (cuối khung loại trừ)", () => {
    const pl = { valid_from: "2026-12-01T00:00", valid_to: "2026-12-31T23:59", schedule_json: JSON.stringify({ weekdays: [1, 2], windows: [{ from: "13:00", to: "16:00" }, { from: "19:00", to: "20:00" }] }) };
    expect(listAppliesAt(pl, vn("14:00", "2026-12-07"))).toBe(true);
    expect(listAppliesAt(pl, vn("19:30", "2026-12-07"))).toBe(true);
    expect(listAppliesAt(pl, vn("16:00", "2026-12-07"))).toBe(false);
    expect(listAppliesAt(pl, vn("12:59", "2026-12-07"))).toBe(false);
    expect(listAppliesAt(pl, vn("14:00", "2026-12-09"))).toBe(false); // thứ Tư
    expect(listAppliesAt(pl, vn("14:00", "2027-01-05"))).toBe(false); // hết hiệu lực
    expect(listAppliesAt(pl, vn("14:00", "2026-11-30"))).toBe(false); // chưa tới
  });

  it("API chặn > 3 khung giờ, giờ đảo ngược, hiệu lực ngược", async () => {
    const w = (n: number) => Array.from({ length: n }, (_, i) => ({ from: `0${i + 1}:00`, to: `0${i + 1}:30` }));
    expect((await mkList({ schedule: { windows: w(4) } })).status).toBe(422);
    expect((await mkList({ schedule: { windows: [{ from: "16:00", to: "13:00" }] } })).status).toBe(422);
    expect((await mkList({ validFrom: "2026-12-10T00:00", validTo: "2026-12-01T00:00" })).status).toBe(422);
    expect((await mkList({ schedule: { windows: w(3) }, validFrom: "2026-12-01T00:00", validTo: "2026-12-31T23:59" })).status).toBe(201);
  });

  it("giờ vàng 13–16h thứ Hai–Sáu giảm 30%: đúng giờ thì áp, ngoài giờ về bảng chung; Chưa áp dụng thì bỏ", async () => {
    const r = await mkList({ name: "Giờ vàng", priority: 60, schedule: { weekdays: [1, 2, 3, 4, 5], windows: [{ from: "13:00", to: "16:00" }] }, formulaBase: "list", baseListId: 1, formulaUnit: "pct", formulaPctBp: -3000, roundTo: 1000 });
    expect(r.status).toBe(201);
    const id = r.body.id as number;
    expect(r.body.schedule.windows).toEqual([{ from: "13:00", to: "16:00" }]);
    const add = await api("owner", "POST", `${V}/price-lists/${id}/products`, { productIds: [1, 2] });
    expect(add.status).toBe(201);
    expect(add.body.added).toBe(1); // Nho: 140.000 < vốn 150.000 → chạm biên tối thiểu, bị bỏ qua
    expect(add.body.skipped).toHaveLength(1);
    const g = await api("manager", "GET", `${V}/price-setup/grid?lists=${id}`);
    const row = g.body.items.find((x: any) => x.productId === 1);
    expect(row.prices[String(id)].price).toBe(70000); // 100.000 − 30%
    expect(row.basePrice).toBe(100000);
    // áp đúng giờ
    expect((await resolvePrice(db(), 1, { channel: "pos", at: vn("14:00") })).unitPrice).toBe(70000);
    const r2 = await resolvePrice(db(), 1, { channel: "pos", at: vn("14:00") });
    expect(r2.priceListName).toBe("Giờ vàng");
    expect((await resolvePrice(db(), 1, { channel: "pos", at: vn("17:00") })).unitPrice).toBe(100000); // ngoài khung giờ
    expect((await resolvePrice(db(), 1, { channel: "pos", at: vn("14:00", SAT) })).unitPrice).toBe(100000); // thứ Bảy
    // Chưa áp dụng
    const cur = (await api("manager", "GET", `${V}/price-lists`)).body.items.find((x: any) => x.id === id);
    const off = await api("owner", "PUT", `${V}/price-lists/${id}`, { name: cur.name, channel: "all", kind: "promo", priority: 60, active: false, version: cur.version });
    expect(off.status).toBe(200);
    expect((await resolvePrice(db(), 1, { channel: "pos", at: vn("14:00") })).unitPrice).toBe(100000);
  });
});

describe("phạm vi và ưu tiên", () => {
  it("nhóm khách hàng quyết định bảng giá; nhiều bảng hợp lệ → priority cao thắng", async () => {
    const lo = await mkList({ name: "Sỉ cấp 1", kind: "group", customerGroupId: 2, priority: 30 });
    const hi = await mkList({ name: "KM cuối tuần", priority: 80 });
    for (const l of [lo, hi]) expect((await api("manager", "POST", `${V}/prices/bulk`, { priceListId: l.body.id, items: [{ productId: 2, unitPrice: l === lo ? 180000 : 190000 }] })).status).toBe(201);
    const t = vn("10:00");
    // khách nhóm 2: KM (80) thắng sỉ (30)
    expect((await resolvePrice(db(), 2, { channel: "pos", customerGroupId: 2, at: t })).priceListId).toBe(hi.body.id);
    // đóng KM bằng khung giờ khác → sỉ áp cho nhóm 2, nhóm 1 về giá chung
    await api("owner", "PUT", `${V}/price-lists/${hi.body.id}`, { name: "KM cuối tuần", channel: "all", kind: "promo", priority: 80, active: true, version: hi.body.version, schedule: { weekdays: [6, 7] } });
    expect((await resolvePrice(db(), 2, { channel: "pos", customerGroupId: 2, at: t })).priceListId).toBe(lo.body.id);
    expect((await resolvePrice(db(), 2, { channel: "pos", customerGroupId: 1, at: t })).priceListId).toBe(1);
    // kênh: bảng chỉ cho online không áp ở pos
    const on = await mkList({ name: "Online", channel: "online", priority: 99 });
    await api("manager", "POST", `${V}/prices/bulk`, { priceListId: on.body.id, items: [{ productId: 2, unitPrice: 250000 }] });
    expect((await resolvePrice(db(), 2, { channel: "pos", customerGroupId: 1, at: t })).priceListId).toBe(1);
    expect((await resolvePrice(db(), 2, { channel: "online", at: t })).unitPrice).toBe(250000);
  });

  it("bán POS chọn tay bảng giá; chọn bảng ngoài khung giờ bị bỏ qua", async () => {
    const l = await mkList({ name: "Chọn tay", priority: 5 });
    await api("manager", "POST", `${V}/prices/bulk`, { priceListId: l.body.id, items: [{ productId: 1, unitPrice: 90000 }] });
    const ap = await api("cashier", "GET", `${V}/price-lists/applicable?channel=pos`);
    expect(ap.status).toBe(200);
    expect(ap.body.items.some((x: any) => x.id === l.body.id)).toBe(true);
    const q = await api("cashier", "GET", `${V}/prices/quote?productId=1&channel=pos&priceListId=${l.body.id}`);
    expect(q.body.unitPrice).toBe(90000);
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), priceListId: l.body.id, lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 90000 }] });
    expect(o.status).toBe(201);
    expect(o.body.total).toBe(90000);
    const line = await db().prepare(`SELECT price_list_id FROM order_lines WHERE order_id=?`).bind(o.body.id).first<any>();
    expect(line.price_list_id).toBe(l.body.id);
  });
});

describe("công thức, làm tròn, tự cập nhật", () => {
  it("công thức ± ₫ từ bảng chung; làm tròn lên; không tự cập nhật khi nền là giá vốn", async () => {
    const l = await mkList({ name: "Chung − 7.777đ", formulaBase: "list", baseListId: 1, formulaUnit: "vnd", formulaVnd: -7777, roundTo: 1000, roundMode: "up" });
    expect(l.status).toBe(201);
    const add = await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [1] });
    expect(add.body.added).toBe(1);
    const g = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&q=TAO`);
    expect(g.body.items[0].prices[String(l.body.id)].price).toBe(93000); // 100.000 − 7.777 = 92.223 → lên 93.000
    // nền giá vốn: tự cập nhật bị tắt, giá = vốn 60.000 × 1,3 = 78.000
    const c = await mkList({ name: "Vốn + 30%", formulaBase: "cost", formulaUnit: "pct", formulaPctBp: 3000, autoFollow: true, baseListId: 1 });
    expect(c.status).toBe(201);
    expect(c.body.autoFollow).toBe(false);
    expect(c.body.baseListId).toBeNull();
    await api("owner", "POST", `${V}/price-lists/${c.body.id}/products`, { productIds: [1] });
    const g2 = await api("manager", "GET", `${V}/price-setup/grid?lists=${c.body.id}&q=TAO`);
    expect(g2.body.items[0].prices[String(c.body.id)].price).toBe(78000);
    // người không có quyền xem giá vốn không dùng được công thức theo vốn
    expect((await api("cashier", "POST", `${V}/price-lists`, { name: "x", channel: "all", kind: "promo", priority: 1, formulaBase: "cost" })).status).toBe(403);
  });

  it("đặt giá theo công thức (Giá hiện tại + 10%) cho cả bảng; xem trước; bảng tự cập nhật bị khoá sửa tay", async () => {
    const l = await mkList({ name: "Tay" });
    await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [1, 2] });
    const pv = await api("owner", "POST", `${V}/price-lists/${l.body.id}/formula-set`, { spec: { base: "current", sign: "+", amount: 10, unit: "pct" }, allInList: true, preview: true });
    expect(pv.body.items.map((x: any) => x.unitPrice).sort()).toEqual([110000, 220000]);
    const ap = await api("owner", "POST", `${V}/price-lists/${l.body.id}/formula-set`, { spec: { base: "current", sign: "+", amount: 10, unit: "pct" }, allInList: true });
    expect(ap.status).toBe(201);
    expect(ap.body.applied).toBe(2);
    const auto = await mkList({ name: "Tự theo chung", formulaBase: "list", baseListId: 1, formulaPctBp: -1000, autoFollow: true });
    await api("owner", "POST", `${V}/price-lists/${auto.body.id}/products`, { productIds: [1] });
    const lock = await api("manager", "POST", `${V}/prices/bulk`, { priceListId: auto.body.id, items: [{ productId: 1, unitPrice: 5000 }] });
    expect(lock.status).toBe(409);
    expect(lock.body.error.code).toBe("formula_locked");
    // đổi giá bảng chung → bảng tự cập nhật đổi theo
    await new Promise((r) => setTimeout(r, 5));
    await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: 1, unitPrice: 120000 }] });
    const g = await api("manager", "GET", `${V}/price-setup/grid?lists=${auto.body.id}&q=TAO`);
    expect(g.body.items[0].prices[String(auto.body.id)].price).toBe(108000);
    expect(g.body.lists[0].locked).toBe(true);
    await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: 1, unitPrice: 100000 }] }); // trả lại cho test sau
  });

  it("thêm hàng thấp hơn biên tối thiểu bị bỏ qua và báo", async () => {
    await db().prepare(`UPDATE settings SET value='2000' WHERE key='prices.min_margin_bp'`).run(); // biên tối thiểu 20%
    try {
      const l = await mkList({ name: "Sát vốn", formulaBase: "cost", formulaPctBp: 500 }); // vốn + 5% < biên 20%
      const r = await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [1] });
      expect(r.body.added).toBe(0);
      expect(r.body.skipped).toHaveLength(1);
    } finally {
      await db().prepare(`UPDATE settings SET value='0' WHERE key='prices.min_margin_bp'`).run();
    }
  });
});

describe("lưới Thiết lập giá và quyền giá vốn", () => {
  it("cashier không thấy giá vốn / giá nhập cuối; quản lý thấy; sắp xếp; phạm vi in/out", async () => {
    const l = await mkList({ name: "Lưới" });
    await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [2] });
    const c = await api("cashier", "GET", `${V}/price-setup/grid?lists=${l.body.id}`);
    expect(c.status).toBe(200);
    expect(JSON.stringify(c.body)).not.toMatch(/avgCost|lastCost|minMarginBp/);
    const m = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&sort=cost&dir=desc`);
    expect(m.body.items[0]).toMatchObject({ sku: "NHO", avgCost: 150000, lastCost: 150000 });
    const inn = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&scope=in`);
    expect(inn.body.items.map((x: any) => x.sku)).toEqual(["NHO"]);
    const out = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&scope=out`);
    expect(out.body.items.some((x: any) => x.sku === "NHO")).toBe(false);
    const byBase = await api("manager", "GET", `${V}/price-setup/grid?sort=base&dir=desc`);
    expect(byBase.body.items[0].sku).toBe("NHO");
  });

  it("bỏ hàng khỏi bảng giá giữ lịch sử; thêm cả nhóm; > 120 hàng không lỗi D1", async () => {
    const stmts: D1PreparedStatement[] = [];
    for (let i = 0; i < 130; i++) stmts.push(db().prepare(`INSERT INTO products(id, sku, name, base_unit, group_id) VALUES (?,?,?, 'kg', 2)`).bind(2000 + i, `BULK${i}`, `Hàng loạt ${i}`));
    stmts.push(db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) SELECT 1, id, 10000 + id, '2020-01-01T00:00:00Z', 'active', 1 FROM products WHERE id >= 2000`));
    await db().batch(stmts);
    const l = await mkList({ name: "Cả nhóm" });
    const add = await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { groupId: 2 });
    if (add.status !== 201) console.log(JSON.stringify(add.body));
    expect(add.status).toBe(201);
    expect(add.body.added).toBe(130);
    const g = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&pageSize=200&groupId=2`);
    expect(g.body.total).toBe(130);
    expect(g.body.items).toHaveLength(130);
    expect(g.body.items.every((x: any) => x.prices[String(l.body.id)]?.price === x.basePrice)).toBe(true);
    // bảng giá cạnh nhau
    const l2 = await mkList({ name: "Cạnh nhau" });
    const two = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id},${l2.body.id}&groupId=2&pageSize=200`);
    expect(two.body.lists).toHaveLength(2);
    // bỏ 120 hàng một lần
    const ids = g.body.items.slice(0, 120).map((x: any) => x.productId);
    const rm = await api("owner", "POST", `${V}/price-lists/${l.body.id}/remove-products`, { productIds: ids.slice(0, 120) });
    expect(rm.body.removed).toBe(120);
    const left = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&scope=in&groupId=2`);
    expect(left.body.total).toBe(10);
    const hist = await db().prepare(`SELECT COUNT(*) n FROM prices WHERE price_list_id=?`).bind(l.body.id).first<{ n: number }>();
    expect(hist!.n).toBe(130); // lịch sử còn nguyên
    // Excel xuất > 120 hàng
    const token = await login("manager");
    const ex = await app.request(`${V}/price-setup/export?lists=${l.body.id}&groupId=2`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(ex.status).toBe(200);
    expect(ex.headers.get("content-type")).toMatch(/spreadsheetml/);
    expect((await ex.arrayBuffer()).byteLength).toBeGreaterThan(2000);
  });
});

describe("xoá bảng giá", () => {
  it("xoá được khi chưa giao dịch; đã bán thì 409 gợi ý Chưa áp dụng; bảng gốc của bảng khác không xoá", async () => {
    const free = await mkList({ name: "Tạm" });
    await api("owner", "POST", `${V}/price-lists/${free.body.id}/products`, { productIds: [1] });
    expect((await api("owner", "DELETE", `${V}/price-lists/${free.body.id}`)).status).toBe(200);
    expect(await db().prepare(`SELECT 1 FROM price_lists WHERE id=?`).bind(free.body.id).first()).toBeNull();
    expect(await db().prepare(`SELECT 1 FROM prices WHERE price_list_id=?`).bind(free.body.id).first()).toBeNull();
    expect((await api("owner", "DELETE", `${V}/price-lists/${free.body.id}`)).status).toBe(404);

    const used = await mkList({ name: "Đã bán", priority: 90 });
    await api("owner", "POST", `${V}/price-lists/${used.body.id}/products`, { productIds: [1] });
    const o = await api("cashier", "POST", `${V}/pos/orders`, { clientUuid: uuid(), lines: [{ productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 100000 }], priceListId: used.body.id });
    expect(o.status).toBe(201);
    const del = await api("owner", "DELETE", `${V}/price-lists/${used.body.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe("price_list_used");
    expect(del.body.error.details.hint).toBe("deactivate");

    const base = await mkList({ name: "Gốc" });
    await mkList({ name: "Con", formulaBase: "list", baseListId: base.body.id });
    expect((await api("owner", "DELETE", `${V}/price-lists/${base.body.id}`)).body.error.code).toBe("price_list_is_base");
    expect((await api("cashier", "DELETE", `${V}/price-lists/${base.body.id}`)).status).toBe(403);
    expect((await api("owner", "DELETE", `${V}/price-lists/1`)).status).toBe(409); // bảng nền cuối cùng / đã bán
  });
});

describe("nhập / xuất Excel", () => {
  const up = async (step: "preview" | "commit", rows: unknown[][], headers: string[]) => {
    const bytes = buildXlsx([{ name: "G", columns: headers.map((h) => ({ header: h, type: "text" as const })), rows }]);
    const fd = new FormData();
    fd.set("file", new File([bytes as BlobPart], "gia.xlsx"));
    const res = await app.request(`${V}/price-setup/import/${step}`, { method: "POST", headers: { authorization: `Bearer ${await login("owner")}` }, body: fd }, testEnv);
    const t = await res.text();
    return { status: res.status, body: t ? JSON.parse(t) : null };
  };

  it("ghi đè theo mã hàng; báo dòng lỗi; bỏ qua ô trống và cột lạ; bảng tự cập nhật bị khoá", async () => {
    const l = await mkList({ name: "Nhập Excel" });
    const lock = await mkList({ name: "Khoá Excel", formulaBase: "list", baseListId: 1, autoFollow: true });
    const H = ["Mã hàng", "Tên hàng", "Nhập Excel", "Khoá Excel", "Cột lạ"];
    const rows = [["TAO", "x", "95.000", "1", "z"], ["NHO", "x", "", "", ""], ["KHONGCO", "x", "5000", "", ""], ["TAO", "x", "96000", "", ""], ["BULK1", "x", "abc", "", ""], ["BULK2", "x", "=1+1", "", ""]];
    const pv = await up("preview", rows, H);
    expect(pv.status).toBe(200);
    expect(pv.body.summary).toMatchObject({ lines: 6, ok: 1, error: 4 });
    expect(pv.body.ignoredColumns).toEqual(["Cột lạ"]);
    expect(pv.body.warnings.join(" ")).toMatch(/Khoá Excel/);
    expect(pv.body.rows.find((r: any) => r.sku === "KHONGCO").errors[0]).toMatch(/Không tìm thấy/);
    const cm = await up("commit", rows, H);
    expect(cm.status).toBe(201);
    expect(cm.body.applied).toBe(1);
    expect(cm.body.errors).toBe(4);
    const g = await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&q=TAO`);
    expect(g.body.items[0].prices[String(l.body.id)].price).toBe(95000);
    // chỉ có dòng lỗi → 422
    expect((await up("commit", [["KHONGCO", "x", "1", "", ""]], H)).status).toBe(422);
    // thiếu cột mã hàng
    expect((await up("preview", [["1"]], ["Nhập Excel"])).status).toBe(422);
    // mẫu tải về
    const tpl = await app.request(`${V}/price-setup/template.xlsx`, { headers: { authorization: `Bearer ${await login("owner")}` } }, testEnv);
    expect(tpl.status).toBe(200);
  });
});

describe("chỉ chủ mới được ghi ở Thiết lập giá (prices.setup)", () => {
  it("quản lý và thu ngân bị 403 ở mọi route ghi; vẫn xem được lưới", async () => {
    const l = await mkList({ name: "Quyền" });
    const body = { name: "x", channel: "all", kind: "promo", priority: 1 };
    for (const role of ["manager", "cashier"]) {
      expect((await api(role, "POST", `${V}/price-lists`, body)).status).toBe(403);
      expect((await api(role, "PUT", `${V}/price-lists/${l.body.id}`, { ...body, active: true, version: 1 })).status).toBe(403);
      expect((await api(role, "DELETE", `${V}/price-lists/${l.body.id}`)).status).toBe(403);
      expect((await api(role, "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [1] })).status).toBe(403);
      expect((await api(role, "POST", `${V}/price-lists/${l.body.id}/remove-products`, { all: true })).status).toBe(403);
      expect((await api(role, "POST", `${V}/price-lists/${l.body.id}/formula-set`, { spec: { base: "current", amount: 1, unit: "pct" }, allInList: true })).status).toBe(403);
      expect((await api(role, "POST", `${V}/price-lists/${l.body.id}/recalc`, {})).status).toBe(403);
      expect((await api(role, "POST", `${V}/price-setup/cells`, { priceListId: l.body.id, items: [{ productId: 1, unitPrice: 100000 }] })).status).toBe(403);
      expect((await api(role, "GET", `${V}/price-setup/grid`)).status).toBe(200);
    }
    const ok = await api("owner", "POST", `${V}/price-setup/cells`, { priceListId: l.body.id, items: [{ productId: 1, unitPrice: 99000 }] });
    expect(ok.status).toBe(201);
    expect((await api("manager", "GET", `${V}/price-setup/grid?lists=${l.body.id}&q=TAO`)).body.items.find((x: any) => x.productId === 1).prices[String(l.body.id)].price).toBe(99000);
  });

  it("công thức theo ô: một hàng, qua chặn biên", async () => {
    const l = await mkList({ name: "Ô công thức" });
    await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [1, 2] });
    const r = await api("owner", "POST", `${V}/price-lists/${l.body.id}/formula-set`, { spec: { base: "list", baseListId: 1, sign: "-", amount: 5000, unit: "vnd" }, productIds: [1] });
    expect(r.status).toBe(201);
    expect(r.body.applied).toBe(1);
    const g = await api("owner", "GET", `${V}/price-setup/grid?lists=${l.body.id}&ids=1,2`);
    expect(g.body.items.find((x: any) => x.productId === 1).prices[String(l.body.id)].price).toBe(95000);
    expect(g.body.items.find((x: any) => x.productId === 2).prices[String(l.body.id)].price).toBe(200000); // hàng khác không đổi
  });
});

describe("đơn sỉ: bảng giá áp cho đơn", () => {
  it("hiện tên bảng giá; chủ/người duyệt đổi tay; nhân viên không có quyền duyệt bị chặn", async () => {
    const cu = await api("manager", "POST", `${V}/customers`, { name: "Nhà hàng PS", type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15, contacts: [{ name: "A", isReceiver: true }], addresses: [{ label: "Kho", address: "1 Lê Lợi", isDefault: true }] });
    expect(cu.status).toBe(201);
    const l = await mkList({ name: "Sỉ tay", priority: 1 });
    await api("owner", "POST", `${V}/price-lists/${l.body.id}/products`, { productIds: [1] });
    expect((await api("owner", "POST", `${V}/price-setup/cells`, { priceListId: l.body.id, items: [{ productId: 1, unitPrice: 85000 }] })).status).toBe(201);
    const day = new Date(Date.now() + 2 * 86400_000 + 7 * 3600_000).toISOString().slice(0, 10);
    const base = { customerId: cu.body.id, addressId: cu.body.addresses[0].id, deliveryDate: day, draft: true, lines: [{ productId: 1, unit: "kg", qty: 2 }] };
    const o1 = await api("owner", "POST", `${V}/b2b/orders`, { ...base, clientUuid: uuid(), priceListId: l.body.id });
    expect(o1.status).toBe(201);
    expect(o1.body.lines[0].unitPrice).toBe(85000);
    expect(o1.body.priceLists.map((x: any) => x.name)).toEqual(["Sỉ tay"]);
    const denied = await api("manager", "POST", `${V}/b2b/orders`, { ...base, clientUuid: uuid(), priceListId: l.body.id });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("price_list_override_forbidden");
    const o2 = await api("owner", "POST", `${V}/b2b/orders`, { ...base, clientUuid: uuid() });
    expect(o2.body.lines[0].unitPrice).not.toBe(85000);
    const aud = await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='b2b_order.create' AND after_json LIKE ?`).bind(`%"priceListId":${l.body.id}%`).first<{ n: number }>();
    expect(aud!.n).toBe(1);
  });
});
