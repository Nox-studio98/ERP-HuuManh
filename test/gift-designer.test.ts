import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { lotQty, seedSales } from "./seed-sales";
import { ceilTo, suggestPrice } from "../src/worker/services/gift";
import { resolvePrice } from "../src/worker/services/pricing";

const V = "/api/v1";
const db = () => testEnv.DB;
const B = 110; // giỏ thiết kế
const TAO = 1, NHO = 2, HOP = 101, NO = 102;

beforeAll(async () => {
  await seedBase();
  await seedSales(); // Táo: vốn 60k, giá 100k, 20kg | Nho: vốn 150k, giá 200k, 5kg
  const now = new Date().toISOString();
  await db().batch([
    db().prepare(`INSERT OR IGNORE INTO product_groups(id, name, target_margin_bp) VALUES (3,'Giỏ quà',4000)`),
    db().prepare(`INSERT INTO products(id, sku, name, base_unit, group_id) VALUES (101,'HOP-MAY','Hộp giỏ mây size M','cai',900),(102,'NO-LUA','Nơ lụa + thiệp','bo',900),(110,'GQ-TEST-M','Giỏ Test — size M','hop',3)`),
    db().prepare(`INSERT INTO product_units(product_id, unit, factor_milli) VALUES (101,'cai',1000),(102,'bo',1000),(110,'hop',1000)`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (11,'LOT-HOP',101,1,?1,NULL,65000,50000,50000),(12,'LOT-NO',102,1,?1,NULL,15000,50000,50000)`).bind(now),
  ]);
});

const comps = [{ productId: TAO, qty: 1.5 }, { productId: NHO, qty: 0.4 }, { productId: HOP, qty: 1 }, { productId: NO, qty: 1 }];
const get = (role: string, id = B) => api(role, "GET", `${V}/gift/designs/${id}`);

describe("tính giá (thuần)", () => {
  it("làm tròn LÊN theo 1.000 / 10.000 / 50.000, không làm tròn thêm khi đã chẵn", () => {
    expect(ceilTo(1_053_077, 50000)).toBe(1_100_000);
    expect(ceilTo(1_050_000, 50000)).toBe(1_050_000);
    expect(ceilTo(1_053_077, 10000)).toBe(1_060_000);
    expect(ceilTo(1_053_077, 1000)).toBe(1_054_000);
  });
  it("biên 35% (ví dụ concept): 684.500 → 1.053.077 → 1.100.000, biên thực 37,8%, hệ số 1,61", () => {
    const s = suggestPrice(684_500, { mode: "margin", marginBp: 3500, markupMilli: 1600, roundTo: 50000, manualPrice: null });
    expect(s.raw).toBe(1_053_077);
    expect(s.price).toBe(1_100_000);
    expect(s.profit).toBe(415_500);
    expect(s.realMarginBp).toBe(3777);
    expect(s.markupMilli).toBe(1607);
  });
  it("hệ số và nhập tay", () => {
    expect(suggestPrice(250_000, { mode: "markup", marginBp: 0, markupMilli: 1610, roundTo: 10000, manualPrice: null }).price).toBe(410_000);
    const m = suggestPrice(250_000, { mode: "manual", marginBp: 0, markupMilli: 1000, roundTo: 50000, manualPrice: 399_000 });
    expect(m.price).toBe(399_000); // nhập tay giữ nguyên
  });
});

describe("thiết kế giỏ + giá vốn + quyền", () => {
  it("lưu thiết kế (version 0 → 1); người không có products.write bị 403", async () => {
    const body = { version: 0, sizeLabel: "M", components: comps, extraCosts: [{ name: "Công đóng giỏ", amount: 20000 }] };
    expect((await api("cashier", "PUT", `${V}/gift/designs/${B}`, body)).status).toBe(403);
    expect((await api("warehouse", "PUT", `${V}/gift/designs/${B}`, body)).status).toBe(403);
    const r = await api("manager", "PUT", `${V}/gift/designs/${B}`, body);
    expect(r.status).toBe(200);
    expect(r.body.version).toBe(1);
    expect(r.body.components).toHaveLength(4);
    // phiên bản cũ → 409, không mất dữ liệu
    expect((await api("manager", "PUT", `${V}/gift/designs/${B}`, { ...body, components: [] })).status).toBe(409);
    expect((await get("manager")).body.components).toHaveLength(4);
  });

  it("giá vốn 1 giỏ = Σ vốn bình quân × SL + chi phí khác; tách 3 phần; tỷ trọng", async () => {
    const r = (await get("manager")).body;
    // Táo 1,5×60k=90k + Nho 0,4×150k=60k = 150k; bao bì 65k+15k = 80k; công 20k → 250k
    expect(r.cost).toMatchObject({ fruit: 150000, packaging: 80000, extra: 20000, total: 250000, incomplete: false });
    const tao = r.components.find((c: any) => c.productId === TAO);
    expect(tao).toMatchObject({ kind: "fruit", unitCost: 60000, lineCost: 90000, shareBp: 3600 });
    expect(r.components.filter((c: any) => c.kind === "packaging").map((c: any) => c.productId).sort()).toEqual([HOP, NO]);
    expect(r.pricing.retailFruitTotal).toBe(1.5 * 100000 + 0.4 * 200000); // 230.000
  });

  it("không có prices.view_cost → không có giá vốn trong phản hồi; định giá 403", async () => {
    for (const role of ["cashier", "online_staff"]) {
      const r = await get(role);
      expect(r.status).toBe(200);
      const txt = JSON.stringify(r.body);
      for (const k of ["unitCost", "lineCost", "shareBp", '"cost"', '"pricing"', '"amount"', "defaultExtraCostPerBasket"]) expect(txt, `${role} thấy ${k}`).not.toContain(k);
      expect(r.body.extraCosts[0].name).toBe("Công đóng giỏ");
      const list = await api(role, "GET", `${V}/gift/templates`);
      expect(JSON.stringify(list.body)).not.toMatch(/marginAlert|realMarginBp/);
    }
    // warehouse có view_cost nhưng không có view_sell: thấy vốn, không thấy giá bán
    const w = (await get("warehouse")).body;
    expect(w.cost.total).toBe(250000);
    expect(w.pricing.currentPrice).toBeNull();
    expect(w.pricing.retailFruitTotal).toBeNull();
    const pr = { version: 1, mode: "margin", marginBp: 3500, roundTo: 50000 };
    expect((await api("cashier", "PUT", `${V}/gift/designs/${B}/pricing`, pr)).status).toBe(403);
    expect((await api("warehouse", "PUT", `${V}/gift/designs/${B}/pricing`, pr)).status).toBe(403); // thiếu prices.write
    expect((await api("accountant", "PUT", `${V}/gift/designs/${B}/pricing`, pr)).status).toBe(403);
    expect((await api("accountant", "POST", `${V}/gift/designs/${B}/apply-price`, {})).status).toBe(403);
    expect((await api("cashier", "PUT", `${V}/gift/designs/${B}`, { version: 1, components: comps, extraCosts: [{ name: "x", amount: 1 }] })).status).toBe(403);
  });

  it("đặt giá theo biên 35%: đề xuất 400.000, lãi 150.000, biên thực 37,5%, hệ số 1,6; so với lẻ trái cây", async () => {
    const r = await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: 1, mode: "margin", marginBp: 3500, roundTo: 50000 });
    expect(r.status).toBe(200);
    expect(r.body.version).toBe(2);
    const s = r.body.pricing.suggestion;
    expect(s).toMatchObject({ raw: 384616, price: 400000, profit: 150000, realMarginBp: 3750, markupMilli: 1600 });
    expect(r.body.pricing.premium).toBe(400000 - 230000);
    // chế độ hệ số 1,61, làm tròn 10.000 → 410.000
    const h = await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: 2, mode: "markup", markupMilli: 1610, roundTo: 10000 });
    expect(h.body.pricing.suggestion.price).toBe(410000);
    // nhập tay thiếu giá → 422; biên 100% → 422
    expect((await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: 3, mode: "manual", roundTo: 1000 })).status).toBe(422);
    expect((await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: 3, mode: "margin", marginBp: 10000, roundTo: 1000 })).status).toBe(422);
    // quay lại biên 35%
    const back = await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: 3, mode: "margin", marginBp: 3500, roundTo: 50000 });
    expect(back.body.version).toBe(4);
  });
});

describe("áp giá bán qua luồng giá có sẵn + cảnh báo biên", () => {
  it("Lưu & áp giá: ghi prices (bảng giá nền), có audit; giá client không can thiệp được", async () => {
    expect((await resolvePrice(db(), B, { channel: "pos" }).catch(() => null))).toBeNull();
    const r = await api("manager", "POST", `${V}/gift/designs/${B}/apply-price`, { unitPrice: 1 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "active", unitPrice: 400000, costTotal: 250000, realMarginBp: 3750 });
    const p = await resolvePrice(db(), B, { channel: "pos" });
    expect(p.unitPrice).toBe(400000);
    const a = await db().prepare(`SELECT COUNT(*) c FROM audit_log WHERE action='price.bulk_update' AND entity_id='1'`).first<{ c: number }>();
    expect(a!.c).toBeGreaterThan(0);
    expect(r.body.view.pricing.currentPrice).toBe(400000);
    expect(r.body.view.pricing.belowMin).toBe(false);
  });

  it("vốn thành phần tăng → biên thực < 30%: cảnh báo ở thiết kế + danh sách; giá bán KHÔNG tự đổi", async () => {
    await db().prepare(`UPDATE lots SET unit_cost = 140000 WHERE id = 1`).run(); // Táo 60k → 140k: vốn 250k → 370k
    try {
      const v = (await get("manager")).body;
      expect(v.cost.total).toBe(370000);
      expect(v.pricing.currentPrice).toBe(400000); // giá không đổi
      expect(v.pricing.currentMarginBp).toBe(750);
      expect(v.pricing.belowMin).toBe(true);
      const list = (await api("manager", "GET", `${V}/gift/templates`)).body;
      const all = [...list.loose, ...list.templates.flatMap((t: any) => t.variants)];
      expect(all.find((x: any) => x.productId === B)).toMatchObject({ marginAlert: true, realMarginBp: 750 });
      expect((await resolvePrice(db(), B, { channel: "pos" })).unitPrice).toBe(400000);
      // ngưỡng riêng 5% → hết cảnh báo
      const ver = v.version;
      const o = await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: ver, mode: "margin", marginBp: 3500, roundTo: 50000, minMarginBp: 500 });
      expect(o.body.pricing.belowMin).toBe(false);
      await api("manager", "PUT", `${V}/gift/designs/${B}/pricing`, { version: ver + 1, mode: "margin", marginBp: 3500, roundTo: 50000, minMarginBp: null });
    } finally {
      await db().prepare(`UPDATE lots SET unit_cost = 60000 WHERE id = 1`).run();
    }
    expect((await get("manager")).body.pricing.belowMin).toBe(false);
  });

  it("tham số gift.* có mặc định", async () => {
    const r = await db().prepare(`SELECT key, value FROM settings WHERE key LIKE 'gift.%' ORDER BY key`).all<any>();
    expect(r.results.map((x) => [x.key, x.value])).toEqual([["gift.min_margin_alert_bp", "3000"], ["gift.round_to", "50000"], ["gift.target_margin_bp", "3500"]]);
  });
});

describe("tồn tối đa & hạn dùng", () => {
  it("đóng tối đa N = min theo thành phần; hạn giỏ = hạn sớm nhất; cảnh báo HSD sắp hết", async () => {
    const soon = new Date(Date.now() + 3 * 86400_000).toISOString();
    await db().prepare(`UPDATE lots SET expires_at = ? WHERE id = 2`).bind(soon).run();
    const r = (await get("manager")).body;
    // Táo 20.000/1.500=13; Nho 5.000/400=12 (giới hạn); hộp, nơ 50
    expect(r.assemble.maxQty).toBe(12);
    expect(r.assemble.limitingProductId).toBe(NHO);
    expect(r.assemble.expiresAt).toBe(soon);
    expect(r.assemble.expiringComponents.map((x: any) => x.productId)).toEqual([NHO]);
    expect(r.components.find((c: any) => c.productId === NHO).expiresSoon).toBe(true);
    // người không có view_cost vẫn thấy tồn/hạn (thông tin kho)
    expect((await get("cashier")).body.assemble.maxQty).toBe(12);
    // hạn giỏ muộn hơn hạn thành phần → 422 expiry_too_late (đã có sẵn)
    const late = await api("warehouse", "POST", `${V}/assembly-orders`, { bundleProductId: B, qty: 1, unit: "hop", expiresAt: new Date(Date.now() + 9 * 86400_000).toISOString() });
    expect(late.status).toBe(422);
    expect(late.body.error.code).toBe("expiry_too_late");
  });

  it("đóng giỏ: extra_cost mặc định = tổng chi phí khác × số giỏ; vẫn ghi đè được", async () => {
    const r = await api("warehouse", "POST", `${V}/assembly-orders`, { bundleProductId: B, qty: 2, unit: "hop" });
    expect(r.status).toBe(201);
    expect(r.body.extraCost).toBe(40000);
    // giá vốn lô giỏ = (Táo 3kg×60k + Nho 0,8kg×150k + hộp 2×65k + nơ 2×15k + 40k) / 2 = (180+120+130+30+40)/2 = 250k
    expect(r.body.unitCost).toBe(250000);
    const r2 = await api("warehouse", "POST", `${V}/assembly-orders`, { bundleProductId: B, qty: 1, unit: "hop", extraCost: 0 });
    expect(r2.body.extraCost).toBe(0);
    expect(await lotQty(1)).toBe(20000 - 3000 - 1500);
    // đóng "tối đa N" còn lại hợp lệ: 12 − 3 giỏ Nho đã dùng (0,4×3 = 1,2kg) → còn 9
    expect((await get("manager")).body.assemble.maxQty).toBe(9);
    const max = await api("warehouse", "POST", `${V}/assembly-orders`, { bundleProductId: B, qty: 9, unit: "hop" });
    expect(max.status).toBe(201);
    expect((await get("manager")).body.assemble.maxQty).toBe(0);
    const over = await api("warehouse", "POST", `${V}/assembly-orders`, { bundleProductId: B, qty: 1, unit: "hop" });
    expect(over.status).toBe(409);
  });
});

describe("mẫu giỏ + biến thể", () => {
  let tplId = 0;
  let varId = 0;

  it("giỏ chưa thuộc mẫu nằm ở loose; + Biến thể tạo mẫu, sản phẩm mới trong nhóm Giỏ quà, sao chép thành phần + chi phí khác, KHÔNG sao chép giá", async () => {
    const l0 = (await api("manager", "GET", `${V}/gift/templates`)).body;
    expect(l0.loose.map((x: any) => x.productId)).toContain(B);
    expect((await api("cashier", "POST", `${V}/gift/designs/${B}/variants`, { sizeLabel: "L" })).status).toBe(403);
    const r = await api("manager", "POST", `${V}/gift/designs/${B}/variants`, { sizeLabel: "L" });
    expect(r.status).toBe(201);
    varId = r.body.productId;
    const v = r.body.view;
    expect(v.sizeLabel).toBe("L");
    expect(v.components.map((c: any) => [c.productId, c.qtyMilli]).sort()).toEqual(comps.map((c) => [c.productId, c.qty * 1000]).sort());
    expect(v.extraCosts.map((x: any) => x.amount)).toEqual([20000]);
    expect(v.cost.total).toBe(250000);
    expect(v.pricing.currentPrice).toBeNull();
    expect(v.variants.map((x: any) => x.sizeLabel).sort()).toEqual(["L", "M"]);
    const p = await db().prepare(`SELECT group_id, base_unit, barcode FROM products WHERE id = ?`).bind(varId).first<any>();
    expect(p.group_id).toBe(3);
    expect(p.base_unit).toBe("hop");
    expect(p.barcode).toMatch(/^HMP/);
    const l1 = (await api("manager", "GET", `${V}/gift/templates`)).body;
    expect(l1.loose.map((x: any) => x.productId)).not.toContain(B);
    const t = l1.templates.find((x: any) => x.variants.some((y: any) => y.productId === varId));
    tplId = t.id;
    expect(t.variants.map((y: any) => y.sizeLabel)).toEqual(["M", "L"]);
    // trùng size → 409
    expect((await api("manager", "POST", `${V}/gift/designs/${B}/variants`, { sizeLabel: "l" })).status).toBe(409);
    // biến thể mới độc lập: sửa thành phần của L không đổi M
    const ed = await api("manager", "PUT", `${V}/gift/designs/${varId}`, { version: v.version, components: [{ productId: TAO, qty: 3 }] });
    expect(ed.status).toBe(200);
    expect((await get("manager")).body.components).toHaveLength(4);
  });

  it("nhân bản mẫu: sao chép mọi biến thể (thành phần, chi phí khác), tên mới, giá không sao chép", async () => {
    expect((await api("cashier", "POST", `${V}/gift/templates/${tplId}/duplicate`, { name: "Bản sao" })).status).toBe(403);
    const r = await api("manager", "POST", `${V}/gift/templates/${tplId}/duplicate`, { name: "Giỏ Test Sao" });
    expect(r.status).toBe(201);
    expect(r.body.variants.map((x: any) => x.size)).toEqual(["M", "L"]);
    const nv = (await get("manager", r.body.firstProductId)).body;
    expect(nv.template.name).toBe("Giỏ Test Sao");
    expect(nv.components).toHaveLength(4);
    expect(nv.extraCosts).toHaveLength(1);
    expect(nv.pricing.currentPrice).toBeNull();
    expect((await api("manager", "POST", `${V}/gift/templates/${tplId}/duplicate`, { name: "Giỏ Test Sao" })).status).toBe(409);
  });

  it("tạo giỏ mới ngay trên màn: mẫu + biến thể đầu tiên trong nhóm Giỏ quà", async () => {
    expect((await api("cashier", "POST", `${V}/gift/templates`, { name: "Mẫu mới", sizeLabel: "S" })).status).toBe(403);
    const r = await api("manager", "POST", `${V}/gift/templates`, { name: "Giỏ Trung Thu", sizeLabel: "S" });
    expect(r.status).toBe(201);
    expect(r.body.view.name).toBe("Giỏ Trung Thu — size S");
    expect(r.body.view.components).toEqual([]);
    const p = await db().prepare(`SELECT group_id FROM products WHERE id = ?`).bind(r.body.productId).first<any>();
    expect(p.group_id).toBe(3);
    expect((await api("manager", "POST", `${V}/gift/templates`, { name: "Giỏ Trung Thu" })).status).toBe(409);
    // đổi tên mẫu có khoá phiên bản
    const tid = r.body.view.template.id;
    expect((await api("manager", "PUT", `${V}/gift/templates/${tid}`, { name: "Giỏ Trung Thu 2027", version: 9 })).status).toBe(409);
    expect((await api("manager", "PUT", `${V}/gift/templates/${tid}`, { name: "Giỏ Trung Thu 2027", version: r.body.view.template.version })).status).toBe(200);
  });
});
