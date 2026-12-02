import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { api, login, seedBase, testEnv } from "./helpers";
import { allocateFefoPartial, availableQty } from "../src/worker/services/stock";
import { encodeWeightBarcode, decodeWeightBarcode } from "../src/worker/lib/weight-barcode";
import { formulaPrice } from "../src/worker/routes/prices";

// Nhóm Hàng hoá/Giá/Kho theo đối chiếu KiotViet (HH-): nhóm 2 cấp, dịch vụ, ngừng bán/xoá, tem, công thức giá, Lô-HSD, gộp kiểm kê, ảnh huỷ, hao hụt.
beforeAll(seedBase);
const V = "/api/v1";
const db = () => testEnv.DB;
let n = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${++n}`;

async function mkProduct(extra: any = {}) {
  const sku = uid("HH");
  const r = await api("manager", "POST", `${V}/products`, { sku, name: `Hàng ${sku}`, baseUnit: "kg", sellByWeight: true, ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return { id: r.body.id as number, sku, body: r.body };
}
async function mkLot(productId: number, o: { qty?: number; cost?: number; expDays?: number | null; loc?: number; status?: string } = {}) {
  const qty = o.qty ?? 10000;
  const exp = o.expDays === null ? null : new Date(Date.now() + (o.expDays ?? 10) * 86400_000).toISOString();
  const code = uid("LOT");
  const r = await db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, status) VALUES (?,?,?,?,?,?,?,?,?)`)
    .bind(code, productId, o.loc ?? 1, new Date().toISOString(), exp, o.cost ?? 40000, qty, qty, o.status ?? "active").run();
  await db().prepare(`INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id) VALUES (?,?,?,?,'receipt','seed',0)`).bind(r.meta.last_row_id, productId, qty, o.cost ?? 40000).run();
  return { id: r.meta.last_row_id as number, code };
}
async function setPrice(productId: number, price: number, listId = 1) {
  const r = await api("owner", "POST", `${V}/prices/bulk`, { priceListId: listId, items: [{ productId, unitPrice: price }], overrideMargin: true, note: "test đặt giá" });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
}
async function raw(role: string, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const res = await app.request(`${V}${path}`, { method, headers: { authorization: `Bearer ${await login(role)}`, ...headers }, body }, testEnv);
  return res;
}

describe("N4 nhóm hàng 2 cấp", () => {
  it("tạo nhóm con, chặn cấp 3, lọc theo nhóm gồm nhóm con, xoá chỉ khi rỗng", async () => {
    const root = await api("manager", "POST", `${V}/product-groups`, { name: uid("Gốc") });
    const child = await api("manager", "POST", `${V}/product-groups`, { name: uid("Con"), parentId: root.body.id });
    expect(child.status).toBe(201);
    expect(child.body.parentId).toBe(root.body.id);
    const deep = await api("manager", "POST", `${V}/product-groups`, { name: uid("Cháu"), parentId: child.body.id });
    expect(deep.status).toBe(422);
    expect(deep.body.error.code).toBe("group_depth");
    // nhóm gốc đang có con không thành con
    const other = await api("manager", "POST", `${V}/product-groups`, { name: uid("Khác") });
    const bad = await api("manager", "PUT", `${V}/product-groups/${root.body.id}`, { parentId: other.body.id });
    expect(bad.status).toBe(422);
    const p = await mkProduct({ groupId: child.body.id });
    const list = await api("manager", "GET", `${V}/products?groupId=${root.body.id}`);
    expect(list.body.items.map((x: any) => x.id)).toContain(p.id);
    const groups = await api("manager", "GET", `${V}/product-groups`);
    const g = groups.body.items.find((x: any) => x.id === root.body.id);
    expect(g).toMatchObject({ productCount: 0, childCount: 1, totalCount: 1 });
    // xoá: còn hàng/nhóm con → 409; rỗng → ok
    expect((await api("manager", "DELETE", `${V}/product-groups/${root.body.id}`)).status).toBe(409);
    expect((await api("manager", "DELETE", `${V}/product-groups/${child.body.id}`)).status).toBe(409);
    await api("manager", "POST", `${V}/products/bulk`, { action: "set_group", ids: [p.id], groupId: null });
    expect((await api("manager", "DELETE", `${V}/product-groups/${child.body.id}`)).status).toBe(200);
    expect((await api("manager", "DELETE", `${V}/product-groups/${root.body.id}`)).status).toBe(200);
    expect((await api("cashier", "DELETE", `${V}/product-groups/${root.body.id}`)).status).toBe(403);
  });
});

describe("N5 loại Dịch vụ", () => {
  it("dịch vụ không cân/không hạn/không đơn vị quy đổi; không lô, không nhập kho, không tem; bán không cần tồn", async () => {
    const bad = await api("manager", "POST", `${V}/products`, { sku: uid("DV"), name: "Phí giao", baseUnit: "lan", kind: "service", sellByWeight: true });
    expect(bad.status).toBe(422);
    const sv = await mkProduct({ kind: "service", baseUnit: "lan", sellByWeight: false, name: "Phí giao hàng" });
    expect(sv.body.kind).toBe("service");
    expect(await availableQty(db(), sv.id, 1)).toBeGreaterThan(1_000_000);
    expect(await allocateFefoPartial(db(), sv.id, 5000, 1)).toEqual({ alloc: [], missingMilli: 0 });
    const doc = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1 });
    const line = await api("manager", "POST", `${V}/stock-docs/${doc.body.id}/lines`, { productId: sv.id, unit: "lan", qty: 1, unitCost: 1000 });
    expect(line.status).toBe(422);
    expect(line.body.error.code).toBe("service_not_stocked");
    const lb = await api("manager", "POST", `${V}/labels/render`, { items: [{ productId: sv.id }] });
    expect(lb.status).toBe(422);
    // hàng thường đã có lô → không đổi sang dịch vụ
    const g = await mkProduct();
    await mkLot(g.id);
    const cur = await api("manager", "GET", `${V}/products/${g.id}`);
    const put = await api("manager", "PUT", `${V}/products/${g.id}`, { sku: g.sku, name: "x", baseUnit: "kg", kind: "service", sellByWeight: false, version: cur.body.version });
    expect(put.status).toBe(409);
    expect(put.body.error.code).toBe("kind_locked");
  });
});

describe("N1 khoá đơn vị chính", () => {
  it("không đổi đơn vị chính khi đã có lô; thêm đơn vị quy đổi thì được", async () => {
    const p = await mkProduct();
    await mkLot(p.id);
    const cur = await api("manager", "GET", `${V}/products/${p.id}`);
    const put = await api("manager", "PUT", `${V}/products/${p.id}`, { sku: p.sku, name: "n", baseUnit: "hop", version: cur.body.version });
    expect(put.status).toBe(409);
    expect(put.body.error.code).toBe("base_unit_locked");
    const ok = await api("manager", "PUT", `${V}/products/${p.id}`, { sku: p.sku, name: "n", baseUnit: "kg", units: [{ unit: "thung", factorMilli: 10000 }], version: cur.body.version });
    expect(ok.status).toBe(200);
    expect(ok.body.units.map((u: any) => u.unit).sort()).toEqual(["kg", "thung"]);
  });
});

describe("sao chép / ngừng bán / xoá", () => {
  it("sao chép bỏ trống mã vạch (sinh mã nội bộ mới), không trùng gốc", async () => {
    const p = await mkProduct({ barcode: "8930001112223", units: [{ unit: "thung", factorMilli: 10000, barcode: "8930001112230" }] });
    const r = await api("manager", "POST", `${V}/products/${p.id}/copy`, {});
    expect(r.status).toBe(201);
    expect(r.body.sku).toBe(`${p.sku}-COPY`);
    expect(r.body.barcode).not.toBe("8930001112223");
    expect(r.body.barcode).toMatch(/^HMP\d{8}$/);
    const u = await db().prepare(`SELECT barcode FROM product_units WHERE product_id = ?`).bind(r.body.id).all<any>();
    expect(u.results.every((x) => x.barcode === null)).toBe(true);
    expect((await api("manager", "POST", `${V}/products/${p.id}/copy`, {})).body.sku).toBe(`${p.sku}-COPY2`);
    expect((await api("cashier", "POST", `${V}/products/${p.id}/copy`, {})).status).toBe(403);
  });

  it("N3 ngừng bán: cảnh báo tồn/đơn giữ, ẩn khỏi POS + website, lô giữ nguyên; cho bán lại", async () => {
    const p = await mkProduct();
    const lot = await mkLot(p.id, { qty: 18500 });
    await db().prepare(`UPDATE lots SET qty_reserved_milli = 2000 WHERE id = ?`).bind(lot.id).run();
    const imp = await api("manager", "GET", `${V}/products/${p.id}/impact`);
    expect(imp.body).toMatchObject({ onHandMilli: 18500, reservedMilli: 2000, lotCount: 1, canDelete: false });
    const d = await api("manager", "POST", `${V}/products/${p.id}/deactivate`, { reason: "hết mùa" });
    expect(d.status).toBe(200);
    expect(d.body.changed).toBe(true);
    expect(d.body.impact.onHandMilli).toBe(18500);
    const row = await db().prepare(`SELECT active, published_online FROM products WHERE id = ?`).bind(p.id).first<any>();
    expect(row).toMatchObject({ active: 0, published_online: 0 });
    // POS không bán được
    const sale = await api("manager", "POST", `${V}/pos/orders`, { items: [{ productId: p.id, qty: 1, unit: "kg" }], payments: [{ method: "cash", amount: 1 }] });
    expect(sale.status).not.toBe(201);
    // lô, tồn giữ nguyên
    expect((await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id = ?`).bind(lot.id).first<any>()).q).toBe(18500);
    // lặp lại không đổi gì; audit có lý do
    expect((await api("manager", "POST", `${V}/products/${p.id}/deactivate`, {})).body.changed).toBe(false);
    const au = await db().prepare(`SELECT reason FROM audit_log WHERE action = 'product.deactivate' AND entity_id = ?`).bind(String(p.id)).first<any>();
    expect(au.reason).toBe("hết mùa");
    expect((await api("manager", "POST", `${V}/products/${p.id}/activate`)).body.changed).toBe(true);
  });

  it("N2 xoá: chặn khi đã có lô/chứng từ; xoá được hàng mới tạo (kèm đơn vị, giá); audit", async () => {
    const used = await mkProduct();
    await mkLot(used.id, { qty: 800 });
    const del = await api("manager", "DELETE", `${V}/products/${used.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe("product_has_documents");
    expect(del.body.error.details.suggest).toBe("deactivate");
    const fresh = await mkProduct({ units: [{ unit: "thung", factorMilli: 10000 }] });
    await setPrice(fresh.id, 30000);
    expect((await api("manager", "GET", `${V}/products/${fresh.id}/impact`)).body.canDelete).toBe(true);
    expect((await api("cashier", "DELETE", `${V}/products/${fresh.id}`)).status).toBe(403);
    expect((await api("manager", "DELETE", `${V}/products/${fresh.id}`)).status).toBe(200);
    expect(await db().prepare(`SELECT 1 FROM products WHERE id = ?`).bind(fresh.id).first()).toBeNull();
    expect(await db().prepare(`SELECT 1 FROM prices WHERE product_id = ?`).bind(fresh.id).first()).toBeNull();
    expect(await db().prepare(`SELECT 1 FROM audit_log WHERE action = 'product.delete' AND entity_id = ?`).bind(String(fresh.id)).first()).not.toBeNull();
    expect((await api("manager", "DELETE", `${V}/products/${fresh.id}`)).status).toBe(404);
  });

  it("hàng loạt: đổi nhóm, ngừng/cho bán nhiều hàng trong một lần + audit", async () => {
    const a = await mkProduct();
    const b = await mkProduct();
    const g = await api("manager", "POST", `${V}/product-groups`, { name: uid("HL") });
    expect((await api("manager", "POST", `${V}/products/bulk`, { action: "set_group", ids: [a.id, b.id], groupId: g.body.id })).body.updated).toBe(2);
    expect((await api("manager", "POST", `${V}/products/bulk`, { action: "deactivate", ids: [a.id, b.id], reason: "dọn" })).body.updated).toBe(2);
    expect((await api("manager", "POST", `${V}/products/bulk`, { action: "deactivate", ids: [a.id, b.id] })).body.updated).toBe(0);
    expect((await api("manager", "POST", `${V}/products/bulk`, { action: "activate", ids: [a.id] })).body.updated).toBe(1);
    expect((await api("manager", "POST", `${V}/products/bulk`, { action: "set_group", ids: [a.id, 99999999], groupId: null })).status).toBe(422);
    expect((await api("cashier", "POST", `${V}/products/bulk`, { action: "deactivate", ids: [a.id] })).status).toBe(403);
  });
});

describe("danh sách hàng: bộ lọc + còn bán được (N8)", () => {
  it("lọc tồn, xuất xứ, vị trí, hạn dùng, tìm theo ghi chú; tính ngày còn bán và rủi ro hết hạn", async () => {
    const origin = uid("Hoà Lộc");
    const p = await mkProduct({ origin, minStockMilli: 20000, description: "ghi chú đặc biệt xyz" });
    const lot = await mkLot(p.id, { qty: 14000, expDays: 3, loc: 1 });
    // bán 14 kg trong 14 ngày gần nhất → 1 kg/ngày → còn 14 ngày, nhưng lô hết hạn sau 3 ngày
    await db().prepare(`INSERT INTO stock_moves(lot_id, product_id, qty_delta_milli, unit_cost, move_type, ref_type, ref_id, at) VALUES (?,?,?,?,'sale','order',1,?)`)
      .bind(lot.id, p.id, -14000, 40000, new Date(Date.now() - 2 * 86400_000).toISOString()).run();
    await db().prepare(`UPDATE lots SET qty_on_hand_milli = 14000, qty_in_milli = 28000 WHERE id = ?`).bind(lot.id).run();
    const r = await api("manager", "GET", `${V}/products?origin=${encodeURIComponent(origin)}`);
    const it = r.body.items.find((x: any) => x.id === p.id);
    expect(r.body.coverWindowDays).toBe(14);
    expect(it.daysCover).toBe(14);
    expect(it.nearestExpiryDays).toBe(3);
    expect(it.sellableDays).toBe(3);
    expect(it.expiryRisk).toBe(true);
    const f = async (q: string) => (await api("manager", "GET", `${V}/products?origin=${encodeURIComponent(origin)}&${q}`)).body.items.length;
    expect(await f("stock=in")).toBe(1);
    expect(await f("stock=low")).toBe(1); // 14 < 20 kg tối thiểu
    expect(await f("stock=out")).toBe(0);
    expect(await f("expiry=soon&expiryDays=5")).toBe(1);
    expect(await f("expiry=soon&expiryDays=2")).toBe(0);
    expect(await f("expiry=expired")).toBe(0);
    expect(await f("locationId=1")).toBe(1);
    expect(await f("locationId=2")).toBe(0);
    expect(await f("coverMax=20")).toBe(1);
    // "Còn bán ≤ N ngày" dùng cùng định nghĩa sellableDays (có cả HSD lô): lô hết hạn sau 3 ngày → vào ≤ 3, không vào ≤ 2
    expect(await f("coverMax=5")).toBe(1);
    expect(await f("coverMax=3")).toBe(1);
    expect(await f("coverMax=2")).toBe(0);
    expect(await f("coverDays=7&coverMax=20")).toBe(1);
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    expect(await f(`createdFrom=${today}&createdTo=${today}`)).toBe(1);
    expect(await f("createdTo=2000-01-01")).toBe(0);
    expect((await api("manager", "GET", `${V}/products?q=xyz&searchIn=note&origin=${encodeURIComponent(origin)}`)).body.items).toHaveLength(1);
    expect((await api("manager", "GET", `${V}/products?q=xyz&origin=${encodeURIComponent(origin)}`)).body.items).toHaveLength(0);
    const sum = await api("manager", "GET", `${V}/products/summary`);
    expect(sum.body.active).toBeGreaterThan(0);
    expect(sum.body.expiringSoon).toBeGreaterThan(0);
    expect(sum.body.coverLe3).toBeGreaterThan(0); // thẻ "Còn bán ≤ 3 ngày" khớp chấm đỏ ở dòng hàng
    expect(sum.body.coverLe7).toBeGreaterThanOrEqual(sum.body.coverLe3);
    // giá vốn chỉ cho người có quyền
    expect(it.avgCost).toBeDefined();
    expect((await api("cashier", "GET", `${V}/products?origin=${encodeURIComponent(origin)}`)).body.items[0].avgCost).toBeUndefined();
  });

  it("tồn khả dụng theo vị trí cho panel xem nhanh", async () => {
    const p = await mkProduct();
    await mkLot(p.id, { qty: 5000, loc: 1 });
    await mkLot(p.id, { qty: 2000, loc: 2 });
    const r = await api("cashier", "GET", `${V}/products/${p.id}/stock`);
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: any) => [x.locationId, x.onHandMilli])).toEqual([[1, 5000], [2, 2000]]);
    expect(r.body.total.onHandMilli).toBe(7000);
  });
});

describe("tem cân + in tem (N6, N7)", () => {
  it("mã EAN-13 tem cân khớp quy tắc; lookup trả khối lượng + tiền theo giá hiện hành", async () => {
    expect(decodeWeightBarcode(encodeWeightBarcode(12, 1250))).toEqual({ productId: 12, weightMilli: 1250 });
    const good = encodeWeightBarcode(12, 1250);
    expect(decodeWeightBarcode(good.slice(0, 12) + String((Number(good[12]) + 1) % 10))).toBeNull(); // sai số kiểm
    const p = await mkProduct();
    await setPrice(p.id, 154000);
    const code = encodeWeightBarcode(p.id, 1250);
    const r = await api("cashier", "GET", `${V}/products/lookup?code=${code}`);
    expect(r.status).toBe(200);
    expect(r.body.product.id).toBe(p.id);
    expect(r.body.weight).toEqual({ qtyMilli: 1250, unitPrice: 154000, amount: 192500 });
    // đổi giá sau khi in tem → tính theo giá mới
    await setPrice(p.id, 160000);
    expect((await api("cashier", "GET", `${V}/products/lookup?code=${code}`)).body.weight.amount).toBe(200000);
    expect((await api("cashier", "GET", `${V}/products/lookup?code=${encodeWeightBarcode(p.id + 5000, 1000)}`)).status).toBe(404);
  });

  it("render tem sản phẩm / cân / lô; không lộ giá vốn; cảnh báo thiếu giá, thiếu mã vạch", async () => {
    const p = await mkProduct({ origin: "Úc" });
    await setPrice(p.id, 99000);
    const lot = await mkLot(p.id, { cost: 70000 });
    const r = await api("manager", "POST", `${V}/labels/render`, { items: [{ productId: p.id, copies: 3 }, { productId: p.id, kind: "weight", weightMilli: 1250 }, { productId: p.id, kind: "lot", lotId: lot.id }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.total).toBe(5);
    expect(JSON.stringify(r.body)).not.toContain("70000");
    const [prod, wt, lt] = r.body.labels;
    expect(prod).toMatchObject({ name: p.body.name, unitPrice: 99000, origin: "Úc" });
    expect(wt.barcode).toBe(encodeWeightBarcode(p.id, 1250));
    expect(wt.amount).toBe(123750);
    expect(lt.barcode).toBe(lot.code);
    const np = await mkProduct({ sellByWeight: false });
    await db().prepare(`UPDATE products SET barcode = NULL WHERE id = ?`).bind(np.id).run();
    const w = await api("manager", "POST", `${V}/labels/render`, { items: [{ productId: np.id }] });
    expect(w.body.warnings.map((x: any) => x.code).sort()).toEqual(["no_barcode", "no_price"]);
    const notW = await api("manager", "POST", `${V}/labels/render`, { items: [{ productId: np.id, kind: "weight", weightMilli: 500 }] });
    expect(notW.status).toBe(422);
    // thu ngân in tem được nhưng không thấy giá vốn (và giá thì có)
    const c = await api("cashier", "POST", `${V}/labels/render`, { items: [{ productId: p.id }] });
    expect(c.status).toBe(200);
    expect(JSON.stringify(c.body)).not.toContain("70000");
  });
});

describe("N14 xuất file", () => {
  it("cần products.export; CSV theo bộ lọc, chống công thức; có cột giá vốn khi có quyền; audit", async () => {
    const origin = uid("XK");
    const p = await mkProduct({ origin, name: "=HYPERLINK(\"x\")" });
    await mkLot(p.id, { qty: 3000, cost: 50000 });
    await setPrice(p.id, 80000);
    expect((await api("cashier", "GET", `${V}/products/export?format=csv`)).status).toBe(403);
    expect((await api("warehouse", "GET", `${V}/products/export?format=csv`)).status).toBe(403);
    const res = await raw("manager", "GET", `/products/export?format=csv&origin=${encodeURIComponent(origin)}&columns=sku,name,onHand,price,avgCost`);
    expect(res.status).toBe(200);
    const text = await res.text();
    const lines = text.replace("﻿", "").trim().split("\r\n");
    expect(lines[0]).toBe("Mã hàng,Tên hàng,Tồn khả dụng,Giá bán,Giá vốn");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[1].endsWith(",3,80000,50000")).toBe(true);
    const x = await raw("manager", "GET", `/products/export?origin=${encodeURIComponent(origin)}`);
    expect(x.headers.get("content-type")).toContain("spreadsheetml");
    expect(new Uint8Array(await x.arrayBuffer())[0]).toBe(0x50); // zip
    const sel = await raw("manager", "GET", `/products/export?format=csv&scope=selected&ids=${p.id}&columns=sku`);
    expect((await sel.text()).trim().split("\r\n")).toHaveLength(2);
    expect((await raw("manager", "GET", `/products/export?scope=selected`)).status).toBe(422);
    expect((await raw("manager", "GET", `/products/export?columns=bogus`)).status).toBe(422);
    expect(await db().prepare(`SELECT 1 FROM audit_log WHERE action = 'product.export'`).first()).not.toBeNull();
  });
});

describe("N9 kế hoạch đặt NCC + phân tích hàng", () => {
  it("gom theo NCC từ hàng đã chọn; bỏ qua dịch vụ", async () => {
    const sup = await api("manager", "POST", `${V}/suppliers`, { name: uid("NCC") });
    const a = await mkProduct();
    const sv = await mkProduct({ kind: "service", baseUnit: "lan", sellByWeight: false });
    await db().prepare(`INSERT INTO product_suppliers(product_id, supplier_id, preferred, lead_time_days, min_order_milli) VALUES (?,?,1,1,5000)`).bind(a.id, sup.body.id).run();
    const r = await api("manager", "POST", `${V}/products/po-plan`, { productIds: [a.id, sv.id] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.skipped).toEqual([{ productId: sv.id, reason: "service" }]);
    const g = r.body.suppliers.find((s: any) => s.supplierId === sup.body.id);
    expect(g.lines[0]).toMatchObject({ productId: a.id, suggestedMilli: 5000 });
  });

  it("phân tích: doanh thu/kg theo kênh, ẩn giá vốn khi không có quyền", async () => {
    const p = await mkProduct();
    const lot = await mkLot(p.id, { cost: 40000 });
    const o = await db().prepare(`INSERT INTO orders(code, channel, kind, store_id, status, completed_at, created_by, total) VALUES (?,?,?,?,?,?,?,?)`).bind(uid("DH"), "pos", "sale", 1, "completed", new Date().toISOString(), 1, 100000).run();
    await db().prepare(`INSERT INTO order_lines(order_id, product_id, unit, qty_milli, unit_price, line_total, cost_amount) VALUES (?,?,?,?,?,?,?)`).bind(o.meta.last_row_id, p.id, "kg", 2000, 50000, 100000, 80000).run();
    void lot;
    const r = await api("manager", "GET", `${V}/products/${p.id}/analysis`);
    expect(r.body).toMatchObject({ revenue: 100000, qtyMilli: 2000, cost: 80000, grossProfit: 20000, orders: 1 });
    expect(r.body.channels[0]).toMatchObject({ channel: "pos", revenue: 100000 });
    const acc = await api("accountant", "GET", `${V}/products/${p.id}/analysis`);
    expect(acc.body.cost).toBeDefined(); // kế toán có prices.view_cost
    expect((await api("online_staff", "GET", `${V}/products/${p.id}/analysis`)).status).toBe(403);
  });
});

describe("N10/N11/N12 bảng giá công thức + biên tối thiểu + so sánh", () => {
  it("làm tròn công thức", () => {
    expect(formulaPrice(100000, -1000, 1000, "down")).toBe(90000);
    expect(formulaPrice(118000, 500, 1000, "nearest")).toBe(124000);
    expect(formulaPrice(118000, -500, 1000, "down")).toBe(112000);
    expect(formulaPrice(118000, -500, 1000, "up")).toBe(113000);
    expect(formulaPrice(33333, 0, 0, "nearest")).toBe(33333);
  });

  it("N11 giá ≤ vốn hoặc dưới biên 8% bị chặn; người duyệt bỏ qua kèm lý do", async () => {
    const p = await mkProduct();
    await mkLot(p.id, { cost: 100000 });
    const items = [{ productId: p.id, unitPrice: 100000 }];
    const blocked = await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("below_min_margin");
    expect(blocked.body.error.details.items[0]).toMatchObject({ productId: p.id, avgCost: 100000, minPrice: 108000 });
    expect((await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p.id, unitPrice: 107000 }] })).status).toBe(422);
    expect((await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p.id, unitPrice: 108000 }] })).status).toBe(201);
    // bỏ qua: cần lý do
    expect((await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items, overrideMargin: true })).status).toBe(422);
    const ok = await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p.id, unitPrice: 99000 }], overrideMargin: true, note: "xả hàng cuối mùa" });
    expect(ok.status).toBe(201);
    expect(ok.body.belowCost).toEqual([p.id]);
    // tắt = 0
    await db().prepare(`UPDATE settings SET value = '0' WHERE key = 'prices.min_margin_bp'`).run();
    expect((await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p.id, unitPrice: 90000 }] })).status).toBe(201);
    await db().prepare(`UPDATE settings SET value = '800' WHERE key = 'prices.min_margin_bp'`).run();
  });

  it("bảng giá con: xem trước + áp công thức + tự cập nhật theo bảng gốc; chặn vòng lặp", async () => {
    const p1 = await mkProduct();
    const p2 = await mkProduct();
    await mkLot(p2.id, { cost: 118000 });
    await api("owner", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p1.id, unitPrice: 100000 }, { productId: p2.id, unitPrice: 150000 }] });
    const sub = await api("manager", "POST", `${V}/price-lists`, { name: uid("Sỉ -10%"), channel: "b2b", kind: "group", priority: 5, customerGroupId: 2, baseListId: 1, formulaPctBp: -1000, roundTo: 1000, roundMode: "down", autoFollow: true, fillMissing: true });
    expect(sub.status, JSON.stringify(sub.body)).toBe(201);
    expect(sub.body).toMatchObject({ baseListId: 1, formulaPctBp: -1000, roundTo: 1000, autoFollow: true, fillMissing: true });
    const prev = await api("manager", "POST", `${V}/prices/formula-preview`, { priceListId: sub.body.id, productIds: [p1.id, p2.id] });
    expect(prev.status, JSON.stringify(prev.body)).toBe(200);
    const r1 = prev.body.items.find((x: any) => x.productId === p1.id);
    const r2 = prev.body.items.find((x: any) => x.productId === p2.id);
    expect(r1).toMatchObject({ basePrice: 100000, unitPrice: 90000, warnings: [] });
    expect(r2).toMatchObject({ basePrice: 150000, unitPrice: 135000, avgCost: 118000 });
    // áp
    const ap = await api("manager", "POST", `${V}/price-lists/${sub.body.id}/apply-formula`, { productIds: [p1.id, p2.id] });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);
    const cur = async (pid: number) => (await db().prepare(`SELECT unit_price FROM prices WHERE price_list_id = ? AND product_id = ? AND status='active' AND effective_to IS NULL`).bind(sub.body.id, pid).first<any>())?.unit_price;
    expect(await cur(p1.id)).toBe(90000);
    expect(await cur(p2.id)).toBe(135000);
    // tự cập nhật: bảng gốc đổi giá → bảng con sinh dòng mới, dòng cũ giữ lịch sử
    await new Promise((r) => setTimeout(r, 5));
    const up = await api("manager", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p1.id, unitPrice: 120000 }] });
    expect(up.body.followed).toEqual([{ priceListId: sub.body.id, updated: 1, skipped: 0 }]);
    expect(await cur(p1.id)).toBe(108000);
    expect((await db().prepare(`SELECT COUNT(*) n FROM prices WHERE price_list_id = ? AND product_id = ?`).bind(sub.body.id, p1.id).first<any>()).n).toBe(2);
    // bảng con chạm biên (gốc giảm sát vốn) bị bỏ qua, không làm hỏng giao dịch đổi giá của bảng gốc
    await new Promise((r) => setTimeout(r, 5));
    await api("owner", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p2.id, unitPrice: 130000 }], overrideMargin: true, note: "test" });
    expect(await cur(p2.id)).toBe(135000); // 117.000 ≤ vốn 118.000 → giữ giá cũ của bảng con
    // vòng lặp
    const loop = await api("manager", "PUT", `${V}/price-lists/1`, { name: "Giá chung", channel: "all", kind: "base", priority: 0, active: true, version: (await api("manager", "GET", `${V}/price-lists`)).body.items.find((x: any) => x.id === 1).version, baseListId: sub.body.id });
    expect(loop.status).toBe(422);
    expect(loop.body.error.code).toBe("price_list_cycle");
    expect((await api("manager", "POST", `${V}/price-lists`, { name: uid("x"), channel: "all", kind: "group", priority: 1, customerGroupId: 2, autoFollow: true })).status).toBe(422);
  });

  it("so sánh nhiều bảng giá + rà giá ≤ giá vốn; ẩn vốn với người không có quyền", async () => {
    const p = await mkProduct();
    await mkLot(p.id, { cost: 100000 });
    await api("owner", "POST", `${V}/prices/bulk`, { priceListId: 1, items: [{ productId: p.id, unitPrice: 100000 }], overrideMargin: true, note: "test so sánh" });
    const r = await api("manager", "GET", `${V}/prices/compare?lists=1&review=below_cost&q=${p.sku}`);
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0]).toMatchObject({ productId: p.id, avgCost: 100000, prices: { "1": 100000 }, marginBp: { "1": 0 } });
    const all = await api("cashier", "GET", `${V}/prices/compare?lists=1&q=${p.sku}`);
    expect(all.body.items[0].avgCost).toBeUndefined();
    expect(JSON.stringify(all.body)).not.toContain("100000,\"avgCost");
    expect((await api("cashier", "GET", `${V}/prices/compare?lists=1&review=below_cost`)).status).toBe(403);
    expect((await api("manager", "GET", `${V}/prices/compare`)).status).toBe(422);
  });
});

describe("M14 Lô – HSD", () => {
  it("liệt kê lô theo FEFO với gợi ý xử lý, KPI; ẩn giá vốn", async () => {
    const p = await mkProduct();
    const exp = await mkLot(p.id, { expDays: -1, qty: 1000 });
    const near = await mkLot(p.id, { expDays: 1, qty: 2000 });
    const mid = await mkLot(p.id, { expDays: 4, qty: 3000 });
    await mkLot(p.id, { expDays: 30, qty: 4000 });
    const q = await mkLot(p.id, { expDays: 20, qty: 500, status: "quarantine" });
    const r = await api("manager", "GET", `${V}/stock/expiry?days=5&q=${p.sku}`);
    expect(r.status).toBe(200);
    const byId = new Map(r.body.items.map((i: any) => [i.lotId, i]));
    expect(byId.get(exp.id)).toMatchObject({ suggestion: "waste", expired: true });
    expect(byId.get(near.id)).toMatchObject({ suggestion: "clearance", daysLeft: 1 });
    expect(byId.get(mid.id)).toMatchObject({ suggestion: "sell_first" });
    expect(byId.get(q.id)).toMatchObject({ suggestion: "review" });
    expect(r.body.items).toHaveLength(4); // lô còn 30 ngày không nằm trong cửa sổ 5 ngày
    expect(r.body.items.map((i: any) => i.lotId).slice(0, 3)).toEqual([exp.id, near.id, mid.id]);
    expect(r.body.kpi).toEqual({ expired: 1, le2: 1, le5: 2, quarantined: 1 });
    expect(r.body.items[0].unitCost).toBe(40000);
    expect((await api("cashier", "GET", `${V}/stock/expiry?q=${p.sku}`)).body.items[0].unitCost).toBeUndefined();
  });
});

describe("N15 kiểm kê: gộp, sao chép, theo nhóm", () => {
  async function countDoc(loc = 1) {
    return (await api("manager", "POST", `${V}/stock-docs`, { type: "count", locationId: loc })).body.id as number;
  }
  it("đếm theo nhóm; gộp 2 phiếu không cộng đôi một lô, giữ phiếu gốc, chặn ghi sổ phiếu đã gộp", async () => {
    const g = await api("manager", "POST", `${V}/product-groups`, { name: uid("KK") });
    const a = await mkProduct({ groupId: g.body.id });
    const b = await mkProduct({ groupId: g.body.id });
    const la = await mkLot(a.id, { qty: 10000 });
    const lb = await mkLot(b.id, { qty: 5000 });
    const d1 = await countDoc();
    const bulk = await api("manager", "POST", `${V}/stock-docs/${d1}/lines/bulk-count`, { groupId: g.body.id });
    expect(bulk.status).toBe(201);
    expect(bulk.body.added).toBe(2);
    expect((await api("manager", "POST", `${V}/stock-docs/${d1}/lines/bulk-count`, { groupId: g.body.id })).body.added).toBe(0);
    // phiếu 2 đếm lại lô a với số khác (+ lô b y nguyên)
    const d2 = await countDoc();
    await api("manager", "POST", `${V}/stock-docs/${d2}/lines`, { lotId: la.id, countedQty: 9.5, unit: "kg" });
    await api("manager", "POST", `${V}/stock-docs/${d1}/lines`, { lotId: la.id, countedQty: 10, unit: "kg" });
    const m = await api("manager", "POST", `${V}/stock-docs/merge-count`, { ids: [d1, d2] });
    expect(m.status, JSON.stringify(m.body)).toBe(201);
    const qtyOf = (lotId: number) => m.body.lines.find((l: any) => l.lotId === lotId)?.qtyMilli;
    expect(m.body.lines).toHaveLength(2); // không nhân đôi
    expect(qtyOf(la.id)).toBe(9500); // lấy số của phiếu lập sau
    expect(qtyOf(lb.id)).toBe(5000);
    expect(m.body.conflicts).toEqual([{ lotId: la.id, qtyMilli: [10000, 9500], keptDoc: d2 }]);
    const src = await api("manager", "GET", `${V}/stock-docs/${d1}`);
    expect(src.body).toMatchObject({ status: "draft", mergedInto: m.body.id });
    expect(src.body.lines.length).toBe(2);
    const post = await api("manager", "POST", `${V}/stock-docs/${d1}/post`);
    expect(post.status).toBe(409);
    expect(post.body.error.code).toBe("doc_merged");
    // không gộp lại phiếu đã gộp, không gộp phiếu khác loại
    expect((await api("manager", "POST", `${V}/stock-docs/merge-count`, { ids: [d1, d2] })).status).toBe(409);
    const w = await api("manager", "POST", `${V}/stock-docs`, { type: "waste", locationId: 1 });
    expect((await api("manager", "POST", `${V}/stock-docs/merge-count`, { ids: [w.body.id, m.body.id] })).status).toBe(422);
    // phiếu gộp ghi sổ được và cân bằng tồn
    const done = await api("manager", "POST", `${V}/stock-docs/${m.body.id}/post`);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id = ?`).bind(la.id).first<any>()).q).toBe(9500);
    expect((await api("cashier", "POST", `${V}/stock-docs/merge-count`, { ids: [d1, d2] })).status).toBe(403);
  });

  it("sao chép phiếu kiểm kê: chụp lại số hệ thống lúc sao chép", async () => {
    const p = await mkProduct();
    const lot = await mkLot(p.id, { qty: 8000 });
    const d1 = await countDoc();
    await api("manager", "POST", `${V}/stock-docs/${d1}/lines`, { lotId: lot.id, countedQty: 7, unit: "kg" });
    await db().prepare(`UPDATE lots SET qty_on_hand_milli = 6000 WHERE id = ?`).bind(lot.id).run();
    const cp = await api("manager", "POST", `${V}/stock-docs/${d1}/copy`);
    expect(cp.status, JSON.stringify(cp.body)).toBe(201);
    expect(cp.body).toMatchObject({ type: "count", status: "draft", copiedFrom: d1 });
    expect(cp.body.lines[0]).toMatchObject({ lotId: lot.id, docQtyMilli: 6000, qtyMilli: 6000 });
    expect(cp.body.code).not.toBe((await api("manager", "GET", `${V}/stock-docs/${d1}`)).body.code);
    const rc = await api("manager", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1 });
    expect((await api("manager", "POST", `${V}/stock-docs/${rc.body.id}/copy`)).status).toBe(422);
  });
});

describe("N16/N17 chuyển kho hao hụt + xuất huỷ có ảnh + báo cáo", () => {
  const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]);
  async function wasteDoc(lotId: number, qty: number, reason = "dap") {
    const d = await api("manager", "POST", `${V}/stock-docs`, { type: "waste", locationId: 1 });
    const l = await api("manager", "POST", `${V}/stock-docs/${d.body.id}/lines`, { lotId, qty, unit: "kg", reason });
    expect(l.status, JSON.stringify(l.body)).toBe(201);
    return d.body.id as number;
  }
  async function attach(docId: number) {
    const fd = new FormData();
    fd.set("file", new File([png()], "huy.png", { type: "image/png" }));
    return raw("manager", "POST", `/stock-docs/${docId}/attachments`, fd);
  }

  it("giá trị huỷ từ ngưỡng (hoặc lô cách ly) bắt buộc ảnh; dưới ngưỡng thì không", async () => {
    const p = await mkProduct();
    const lot = await mkLot(p.id, { qty: 1000000, cost: 100000 }); // 1000 kg × 100k (6 kg chưa vượt 5% lượng nhập)
    const small = await wasteDoc(lot.id, 1); // 100.000đ < 500.000đ
    expect((await api("owner", "POST", `${V}/stock-docs/${small}/post`)).status).toBe(200);
    const big = await wasteDoc(lot.id, 6); // 600.000đ
    const no = await api("owner", "POST", `${V}/stock-docs/${big}/post`);
    expect(no.status).toBe(422);
    expect(no.body.error.code).toBe("photo_required");
    expect(no.body.error.details).toMatchObject({ wasteValue: 600000, threshold: 500000 });
    const up = await attach(big);
    expect(up.status).toBe(201);
    expect((await api("manager", "GET", `${V}/stock-docs/${big}`)).body.attachments).toHaveLength(1);
    const att = (await up.json()) as any;
    const file = await raw("manager", "GET", `/stock-docs/${big}/attachments/${att.items[0].id}`);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/png");
    expect((await api("owner", "POST", `${V}/stock-docs/${big}/post`)).status).toBe(200);
    // đã ghi sổ: không thêm/xoá ảnh
    expect((await attach(big)).status).toBe(409);
    expect((await api("manager", "DELETE", `${V}/stock-docs/${big}/attachments/${att.items[0].id}`)).status).toBe(409);
    await expect(db().prepare(`DELETE FROM stock_doc_attachments WHERE doc_id = ?`).bind(big).run()).rejects.toThrow();
    // lô cách ly: dù giá trị nhỏ vẫn cần ảnh
    const ql = await mkLot(p.id, { qty: 1000, cost: 1000, status: "quarantine" });
    const qd = await wasteDoc(ql.id, 0.5, "heo");
    expect((await api("owner", "POST", `${V}/stock-docs/${qd}/post`)).body.error.code).toBe("photo_required");
    // file không phải ảnh bị từ chối
    const fd = new FormData();
    fd.set("file", new File([new Uint8Array([1, 2, 3, 4])], "x.png"));
    expect((await raw("manager", "POST", `/stock-docs/${qd}/attachments`, fd)).status).toBe(422);
    expect((await api("cashier", "POST", `${V}/stock-docs/${qd}/attachments`)).status).toBe(403);
  });

  it("báo cáo hao hụt: theo lý do/ngày/hàng + % so lượng nhập; gồm hao hụt khi nhận chuyển kho thiếu; ẩn giá trị khi không có quyền vốn", async () => {
    const p = await mkProduct();
    const lot = await mkLot(p.id, { qty: 50000, cost: 10000 });
    const wd = await wasteDoc(lot.id, 2, "het_han");
    expect((await api("owner", "POST", `${V}/stock-docs/${wd}/post`)).status).toBe(200);
    // chuyển 20 kg quầy → khu hàng hỏng? dùng vị trí 2 làm đích, nhận 19,2 kg → hao hụt 0,8 kg tự ghi thẻ kho
    const t = await api("manager", "POST", `${V}/stock-docs`, { type: "transfer", locationId: 1, toLocationId: 2 });
    const tl = await api("manager", "POST", `${V}/stock-docs/${t.body.id}/lines`, { lotId: lot.id, qty: 20, unit: "kg" });
    expect(tl.status).toBe(201);
    expect((await api("manager", "POST", `${V}/stock-docs/${t.body.id}/post`)).status).toBe(200);
    const lineId = tl.body.lines[0].id;
    const bad = await api("manager", "POST", `${V}/stock-docs/${t.body.id}/receive`, { lines: [{ lineId, qty: 19.2 }] });
    expect(bad.status).toBe(422); // thiếu lý do
    const rc = await api("manager", "POST", `${V}/stock-docs/${t.body.id}/receive`, { lines: [{ lineId, qty: 19.2, reason: "dập trên đường" }] });
    expect(rc.status, JSON.stringify(rc.body)).toBe(200);
    expect(rc.body.received[0]).toMatchObject({ sentMilli: 20000, receivedMilli: 19200, lostMilli: 800 });
    const rep = await api("manager", "GET", `${V}/stock/waste-report`);
    expect(rep.status).toBe(200);
    const row = rep.body.byProduct.find((x: any) => x.productId === p.id);
    expect(row).toMatchObject({ qtyMilli: 2800, value: 28000 });
    expect(row.wastePctBp).toBe(Math.round((2800 * 10000) / row.receivedMilli));
    const reasons = Object.fromEntries(rep.body.byReason.map((r: any) => [r.reason, r.qtyMilli]));
    expect(reasons.het_han).toBeGreaterThanOrEqual(2000);
    expect(reasons["dập trên đường"]).toBeGreaterThanOrEqual(800);
    expect(rep.body.byDay.length).toBeGreaterThan(0);
    const cash = await api("cashier", "GET", `${V}/stock/waste-report`);
    expect(cash.status).toBe(200);
    expect(cash.body.totalValue).toBeUndefined();
    expect(cash.body.byProduct[0].value).toBeUndefined();
    // % hao hụt của lô + thẻ kho có mã chứng từ
    const lots = await api("manager", "GET", `${V}/stock/lots?productId=${p.id}`);
    expect(lots.body.items.find((l: any) => l.id === lot.id).wastedMilli).toBe(2000);
    const card = await api("manager", "GET", `${V}/stock/card?productId=${p.id}`);
    expect(card.body.moves.some((m: any) => m.refType === "stock_doc" && /^HH/.test(m.refCode))).toBe(true);
    expect((await api("manager", "GET", `${V}/stock/waste-report?from=2026-12-01&to=2026-01-01`)).status).toBe(422);
  });
});

describe("N13 nhập Excel: cột ghi đè + có thể trùng", () => {
  const H = ["Mã hàng", "Tên hàng", "Đơn vị chính", "Xuất xứ", "Giá bán chung"];
  const csv = (rows: string[][]) => "﻿" + [H, ...rows].map((r) => r.join(",")).join("\r\n") + "\r\n";
  async function upload(step: "preview" | "commit", text: string, fields: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("file", new File([text], "hang.csv"));
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    const res = await raw("manager", "POST", `/imports/products/${step}`, fd);
    return { status: res.status, body: (await res.json()) as any };
  }
  it("cảnh báo tên trùng khác dấu; ghi đè chỉ các cột chọn", async () => {
    const sku1 = uid("IM");
    const mk = await mkProduct({ name: "Cam Mỹ " + sku1, sku: sku1, origin: "Mỹ" });
    const pv = await upload("preview", csv([[uid("IM2"), "Cam My " + sku1, "kg", "", ""], [sku1, "Tên mới", "kg", "Úc", ""]]));
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.rows[0].possibleDuplicate).toMatchObject({ sku: sku1, source: "db" });
    expect(pv.body.rows[0].warnings.join()).toContain("Có thể trùng");
    expect(pv.body.rows[0].errors).toEqual([]);
    expect(pv.body.summary.possibleDuplicate).toBe(1);
    const cm = await upload("commit", csv([[sku1, "Tên mới", "kg", "Úc", ""]]), { mode: "update", overwrite: "origin" });
    expect(cm.status, JSON.stringify(cm.body)).toBe(201);
    const after = await db().prepare(`SELECT name, origin FROM products WHERE id = ?`).bind(mk.id).first<any>();
    expect(after.origin).toBe("Úc");
    expect(after.name).toBe("Cam Mỹ " + sku1); // tên KHÔNG bị ghi đè vì không chọn cột tên
    expect((await upload("commit", csv([[sku1, "x", "kg", "", ""]]), { mode: "update", overwrite: "bogus" })).status).toBe(422);
  });
});

describe("HH8 quyền xuất file", () => {
  it("products.export chỉ chủ + quản lý", async () => {
    const { ROLE_PERMS } = await import("../src/worker/lib/rbac");
    const who = Object.entries(ROLE_PERMS).filter(([, s]) => s.has("products.export")).map(([r]) => r).sort();
    expect(who).toEqual(["manager", "owner"]);
  });
});

describe("M14/M18 ngưỡng huỷ và khuyến mãi xả", () => {
  it("ngưỡng huỷ lấy từ cài đặt thật, người chỉ xem kho cũng đọc được", async () => {
    await db().prepare(`UPDATE settings SET value = '700000' WHERE key = 'waste.photo_required_vnd'`).run();
    await db().prepare(`UPDATE settings SET value = '800' WHERE key = 'approval.waste_pct_bp'`).run();
    const r = await api("warehouse", "GET", `${V}/stock/waste-thresholds`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ photoRequiredVnd: 700000, wastePctBp: 800 });
    const m = await api("manager", "GET", `${V}/stock/waste-thresholds`);
    expect(m.status).toBe(200);
    expect(m.body).toEqual({ photoRequiredVnd: 700000, wastePctBp: 800 });
    await db().prepare(`UPDATE settings SET value = '500000' WHERE key = 'waste.photo_required_vnd'`).run();
    await db().prepare(`UPDATE settings SET value = '500' WHERE key = 'approval.waste_pct_bp'`).run();
  });

  it("khuyến mãi xả: tạo nháp theo HSD sớm nhất, chặn giá ≤ vốn, bỏ qua cần quyền + lý do", async () => {
    const p = await mkProduct();
    await setPrice(p.id, 50000);
    const l1 = await mkLot(p.id, { expDays: 2, cost: 40000 });
    const l2 = await mkLot(p.id, { expDays: 5, cost: 40000 });
    const ok = await api("manager", "POST", `${V}/promotions/clearance`, { lotIds: [l1.id, l2.id], pctBp: 1000 });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ kind: "percent", valueBp: 1000, status: "draft" });
    expect(ok.body.items).toEqual([{ productId: p.id, groupId: null, qtyMilli: null }]);
    const days = (Date.parse(ok.body.endsAt) - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(1.9); expect(days).toBeLessThan(3.1);
    // giảm 30%: 35.000 < vốn 40.000 → chặn
    const bad = await api("manager", "POST", `${V}/promotions/clearance`, { lotIds: [l1.id], pctBp: 3000 });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("below_min_margin");
    expect(bad.body.error.details?.items?.[0]?.priceAfter).toBe(35000);
    const noReason = await api("owner", "POST", `${V}/promotions/clearance`, { lotIds: [l1.id], pctBp: 3000, overrideMargin: true });
    expect(noReason.status).toBe(422);
    const forced = await api("owner", "POST", `${V}/promotions/clearance`, { lotIds: [l1.id], pctBp: 3000, overrideMargin: true, reason: "Xả hết trong ngày" });
    expect(forced.status, JSON.stringify(forced.body)).toBe(201);
    const noPerm = await api("cashier", "POST", `${V}/promotions/clearance`, { lotIds: [l1.id], pctBp: 1000 });
    expect(noPerm.status).toBe(403);
  });

  it("khuyến mãi xả chọn kênh: mặc định cả hai; chỉ quầy không áp online và ngược lại", async () => {
    const mk = async (channels?: string[]) => {
      const p = await mkProduct();
      await setPrice(p.id, 50000);
      const l = await mkLot(p.id, { expDays: 3, cost: 20000 });
      const r = await api("manager", "POST", `${V}/promotions/clearance`, { lotIds: [l.id], pctBp: 1000, ...(channels ? { channels } : {}) });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const sub = await api("manager", "POST", `${V}/promotions/${r.body.id}/submit`, {});
      expect(sub.body.status, JSON.stringify(sub.body)).toBe("active");
      return { p, promo: r.body };
    };
    const disc = async (productId: number, channel: "pos" | "online") => {
      const pv = await api("manager", "POST", `${V}/promotions/preview`, { channel, lines: [{ productId, unit: "kg", qty: 1 }] });
      expect(pv.status, JSON.stringify(pv.body)).toBe(200);
      return pv.body.discount as number;
    };
    const both = await mk();
    expect(both.promo.channels).toEqual(["pos", "online"]);
    expect(await disc(both.p.id, "pos")).toBe(5000);
    expect(await disc(both.p.id, "online")).toBe(5000);
    const posOnly = await mk(["pos"]);
    expect(posOnly.promo.channels).toEqual(["pos"]);
    expect(await disc(posOnly.p.id, "pos")).toBe(5000);
    expect(await disc(posOnly.p.id, "online")).toBe(0);
    const onlineOnly = await mk(["online"]);
    expect(onlineOnly.promo.channels).toEqual(["online"]);
    expect(await disc(onlineOnly.p.id, "pos")).toBe(0);
    expect(await disc(onlineOnly.p.id, "online")).toBe(5000);
    const bad = await api("manager", "POST", `${V}/promotions/clearance`, { lotIds: [1], pctBp: 1000, channels: ["b2b"] });
    expect(bad.status).toBe(422);
    const empty = await api("manager", "POST", `${V}/promotions/clearance`, { lotIds: [1], pctBp: 1000, channels: [] });
    expect(empty.status).toBe(422);
  });
});
