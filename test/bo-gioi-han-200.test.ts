import { beforeAll, describe, expect, it } from "vitest";
import { api, PASSWORD, seedBase, testEnv } from "./helpers";
import { hashPassword } from "../src/worker/lib/crypto";

// PR B "Bỏ giới hạn 200 dòng": danh sách bị chặn 200 dòng/lần nên ô chọn tải "tất cả" một lần không thấy mục #201+.
// Ô chọn mới tìm trên máy chủ (q / ids) và bản đồ đơn vị lấy từ /products/units (mọi hàng, không giá).
const V = "/api/v1";
const db = () => testEnv.DB;
const N = 250;
const P0 = 96000; // hàng 96000..96249 — "hàng #230" = 96229
const S0 = 96500; // NCC
const C0 = 97000; // khách
const nth = (base: number, i: number) => base + i - 1;

beforeAll(async () => {
  await seedBase();
  const hash = await hashPassword(PASSWORD);
  const stmts: D1PreparedStatement[] = [
    db().prepare(`INSERT INTO users(id, username, full_name, pass_hash, role, store_id) VALUES (9601,'bgh_staff','NV không xem kho',?,'staff',1)`).bind(hash),
  ];
  for (let i = 1; i <= N; i++) {
    const id = nth(P0, i);
    stmts.push(db().prepare(`INSERT INTO products(id, sku, name, base_unit, sell_by_weight) VALUES (?,?,?,?,1)`).bind(id, `BGH-${i}`, `Hàng giới hạn số ${String(i).padStart(3, "0")}`, "kg"));
    stmts.push(db().prepare(`INSERT INTO product_units(product_id, unit, factor_milli) VALUES (?,?,1000)`).bind(id, "kg"));
    stmts.push(db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli, status) VALUES (?,?,1,?,?,1000,1000,'active')`).bind(`BGH-LOT-${i}`, id, new Date().toISOString(), 12345));
    stmts.push(db().prepare(`INSERT INTO suppliers(id, code, name, phone) VALUES (?,?,?,?)`).bind(nth(S0, i), `NCC-BGH-${i}`, `Nhà vườn số ${String(i).padStart(3, "0")}`, `0280${String(i).padStart(6, "0")}`));
    stmts.push(db().prepare(`INSERT INTO customers(id, code, type, name, phone, tax_code) VALUES (?,?,'b2b',?,?,?)`).bind(nth(C0, i), `KH-BGH-${i}`, `Quán ăn số ${String(i).padStart(3, "0")}`, `0390${String(i).padStart(6, "0")}`, `03${String(i).padStart(8, "0")}`));
  }
  // hàng #230 có thêm đơn vị thùng (10 kg) + mã vạch thùng
  stmts.push(db().prepare(`INSERT INTO product_units(product_id, unit, factor_milli, barcode) VALUES (?,?,10000,?)`).bind(nth(P0, 230), "thùng", "8930000002301"));
  for (let i = 0; i < stmts.length; i += 50) await db().batch(stmts.slice(i, i + 50));
});

describe("GET /products/units", () => {
  it("trả MỌI hàng (> 200) kèm đơn vị + hệ số, không có giá / giá vốn / tồn cho vai trò không xem giá vốn", async () => {
    for (const role of ["cashier", "online_staff", "manager"]) {
      const r = await api(role, "GET", `${V}/products/units`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const mine = r.body.items.filter((x: any) => x.id >= P0 && x.id < P0 + N);
      expect(mine.length).toBe(N);
      const p230 = r.body.items.find((x: any) => x.id === nth(P0, 230));
      expect(p230).toMatchObject({ sku: "BGH-230", baseUnit: "kg", sellByWeight: true, active: true });
      expect(p230.units).toEqual(expect.arrayContaining([{ unit: "kg", factorMilli: 1000 }, { unit: "thùng", factorMilli: 10000 }]));
      const json = JSON.stringify(r.body);
      for (const k of ["avgCost", "unitCost", "price", "cost", "availableMilli", "barcode"]) expect(json).not.toContain(`"${k}"`);
    }
  });

  it("cần quyền xem kho (403 với nhân viên chỉ chấm công) và kiểm tra tham số bằng zod", async () => {
    expect((await api("bgh_staff", "GET", `${V}/products/units`)).status).toBe(403);
    expect((await api("cashier", "GET", `${V}/products/units?active=x`)).status).toBe(422);
    const act = await api("cashier", "GET", `${V}/products/units?active=1`);
    expect(act.status).toBe(200);
    expect(act.body.items.every((x: any) => x.active)).toBe(true);
  });

  it("không bị /products/:id nuốt đường dẫn", async () => {
    const r = await api("cashier", "GET", `${V}/products/units`);
    expect(Array.isArray(r.body.items)).toBe(true);
  });
});

describe("tìm trên máy chủ thấy mục thứ 230", () => {
  it("hàng: q theo tên / mã / mã vạch đơn vị phụ", async () => {
    const byName = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent("Hàng giới hạn số 230")}&sort=relevance&active=1&limit=20`);
    expect(byName.status).toBe(200);
    expect(byName.body.items[0].id).toBe(nth(P0, 230));
    expect(byName.body.items[0].units.map((u: any) => u.unit)).toContain("thùng");
    expect(byName.body.items[0].avgCost).toBeUndefined(); // thu ngân không xem giá vốn
    const bySku = await api("cashier", "GET", `${V}/products?q=BGH-230&searchIn=sku,barcode&limit=5`);
    expect(bySku.body.items.map((x: any) => x.id)).toContain(nth(P0, 230));
    const byBarcode = await api("cashier", "GET", `${V}/products?q=8930000002301&searchIn=sku,barcode&limit=5`);
    expect(byBarcode.body.items.map((x: any) => x.id)).toEqual([nth(P0, 230)]);
    // giới hạn 200 vẫn giữ cho danh sách thường
    const page = await api("manager", "GET", `${V}/products?limit=500`);
    expect(page.body.items.length).toBe(200);
  });

  it("NCC: q tìm #230 và ids lấy đúng NCC đã chọn", async () => {
    const r = await api("warehouse", "GET", `${V}/suppliers?q=${encodeURIComponent("Nhà vườn số 230")}&activeOnly=1&limit=20`);
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: any) => x.id)).toEqual([nth(S0, 230)]);
    const byPhone = await api("warehouse", "GET", `${V}/suppliers?q=0280000230&limit=20`);
    expect(byPhone.body.items.map((x: any) => x.id)).toContain(nth(S0, 230));
    const ids = await api("warehouse", "GET", `${V}/suppliers?ids=${nth(S0, 230)},${nth(S0, 249)},abc&limit=100`);
    expect(ids.status).toBe(200);
    expect(ids.body.items.map((x: any) => x.id).sort()).toEqual([nth(S0, 230), nth(S0, 249)]);
    // không lộ tài khoản ngân hàng NCC cho vai trò không xem công nợ
    const cashier = await api("cashier", "GET", `${V}/suppliers?ids=${nth(S0, 230)}`);
    expect(cashier.body.items[0].bankAccount).toBeUndefined();
    const empty = await api("warehouse", "GET", `${V}/suppliers?ids=abc`);
    expect(empty.body.items).toEqual([]);
  });

  it("khách: q theo tên / mã / MST tìm #230, ids lấy đúng khách đã chọn", async () => {
    const byName = await api("manager", "GET", `${V}/customers?q=${encodeURIComponent("Quán ăn số 230")}&status=active&sort=name&limit=20`);
    expect(byName.status, JSON.stringify(byName.body)).toBe(200);
    expect(byName.body.items.map((x: any) => x.id)).toEqual([nth(C0, 230)]);
    const byTax = await api("manager", "GET", `${V}/customers?q=0300000230&status=active&limit=20`);
    expect(byTax.body.items.map((x: any) => x.id)).toContain(nth(C0, 230));
    const byCode = await api("warehouse", "GET", `${V}/customers?q=KH-BGH-230&status=active&limit=20`);
    expect(byCode.body.items.map((x: any) => x.id)).toContain(nth(C0, 230));
    const ids = await api("manager", "GET", `${V}/customers?ids=${nth(C0, 230)},${nth(C0, 1)}&status=all&limit=100`);
    expect(ids.status).toBe(200);
    expect(ids.body.items.map((x: any) => x.id).sort()).toEqual([nth(C0, 1), nth(C0, 230)]);
    // SĐT chỉ tìm được khi có quyền xem thông tin cá nhân (thủ kho không có)
    const phoneNoPii = await api("warehouse", "GET", `${V}/customers?q=0390000230&status=active&limit=20`);
    expect(phoneNoPii.body.items.map((x: any) => x.id)).not.toContain(nth(C0, 230));
    expect((await api("cashier", "GET", `${V}/customers?ids=${nth(C0, 230)}`)).status).toBe(403);
  });
});

describe("voucher phân trang thật", () => {
  it("cursor đọc hết > 500 voucher, có tổng số", async () => {
    const pr = await db()
      .prepare(`INSERT INTO promotions(code, name, kind, channels, value_bp, starts_at, ends_at, requires_voucher, status, created_by) VALUES ('KM-BGH','KM giới hạn','percent','pos',1000,'2020-01-01T00:00:00Z','2099-01-01T00:00:00Z',1,'active',1) RETURNING id`)
      .first<{ id: number }>();
    const stmts: D1PreparedStatement[] = [];
    for (let i = 1; i <= 620; i++) stmts.push(db().prepare(`INSERT INTO vouchers(code, promotion_id, max_uses, per_customer_limit) VALUES (?,?,1,1)`).bind(`BGH${String(i).padStart(4, "0")}`, pr!.id));
    for (let i = 0; i < stmts.length; i += 100) await db().batch(stmts.slice(i, i + 100));
    const seen = new Set<string>();
    let cursor: number | null = null;
    let first: any = null;
    do {
      const r: any = await api("manager", "GET", `${V}/promotions/${pr!.id}/vouchers?limit=250${cursor ? `&cursor=${cursor}` : ""}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      first ??= r.body;
      for (const v of r.body.items) seen.add(v.code);
      cursor = r.body.nextCursor;
    } while (cursor);
    expect(first.total).toBe(620);
    expect(first.items.length).toBe(250);
    expect(seen.size).toBe(620);
    expect((await api("manager", "GET", `${V}/promotions/${pr!.id}/vouchers?limit=0`)).status).toBe(422);
    expect((await api("cashier", "GET", `${V}/promotions/${pr!.id}/vouchers`)).status).toBe(403);
  });
});
