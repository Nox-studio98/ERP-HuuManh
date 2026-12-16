import { beforeAll, describe, expect, it } from "vitest";
import { api, PASSWORD, seedBase, testEnv } from "./helpers";
import { hashPassword } from "../src/worker/lib/crypto";
import { buildFtsQuery } from "../src/worker/lib/fold";
import { highlightRanges, initialsOf, PosSearchIndex, type SearchableProduct } from "../src/web/lib/pos-search";
import { listBackupTables } from "../src/worker/services/backup";

const V = "/api/v1";
const db = () => testEnv.DB;

describe("PosSearchIndex (Hash Map O(1) + Prefix Trie + chuẩn hoá tiếng Việt + gõ nhanh SL)", () => {
  const sample: SearchableProduct[] = [
    { id: 1, sku: "Bạc Hà", name: "Bạc Hà", groupId: 1, barcode: "8930000000001" },
    { id: 2, sku: "CC-01", name: "Cà Chua", groupId: 1, barcode: "8930000000002", units: [{ unit: "kg", factorMilli: 1000 }, { unit: "thùng", factorMilli: 10000, barcode: "8930000000029" }] },
    { id: 3, sku: "CCB-01", name: "Cà Chua Bi Đà Lạt", groupId: 1 },
    { id: 4, sku: "BCT-01", name: "Bắp Cải Tím", groupId: 1 },
    { id: 5, sku: "BC-01", name: "Bắp Cải", groupId: 1 },
    { id: 6, sku: "BCT-02", name: "bí cô tiên", groupId: 2 },
    { id: 7, sku: "BO-034", name: "Bơ 034", groupId: 2 },
    { id: 8, sku: "BIA-333", name: "Bia 333", groupId: 3 },
    { id: 9, sku: "DC-01", name: "Dưa Chuột", groupId: 1 },
    { id: 10, sku: "DP-01", name: "Đậu Phụ Mơ", groupId: 2 },
    { id: 11, sku: "AT-01", name: "Atiso Đà Lạt", groupId: 2 },
    { id: 12, sku: "BAPCAI", name: "Bắpcải", groupId: 1 },
    { id: 13, sku: "Rau Mồng Tơi X9", name: "Rau Mồng Tơi X9", groupId: 1 },
  ];
  const idx = new PosSearchIndex(sample);

  it("chỉ trả hàng khớp từ khoá (không lẫn bí cô tiên khi gõ 'a'), xếp tên bắt đầu bằng từ khoá lên đầu", () => {
    const r = idx.search("a");
    const ids = r.items.map((x) => x.id);
    expect(ids[0]).toBe(11); // Atiso Đà Lạt bắt đầu bằng 'a'
    expect(ids).not.toContain(6); // bí cô tiên không có chữ 'a'
    expect(r.qty).toBeUndefined();
  });

  it("chuẩn hoá tiếng Việt không dấu (đ -> d) và tìm theo tiền tố nhiều từ", () => {
    expect(idx.search("dau phu").items.map((x) => x.id)).toEqual([10]);
    expect(idx.search("ca ch").items.map((x) => x.id)).toEqual([2, 3]);
    // tên ngắn hơn lên trước khi cùng mức khớp
    expect(idx.search("ca chua").items[0].id).toBe(2);
    // vẫn khớp substring giữa từ không có dấu cách ("cải" -> "Bắpcải")
    expect(idx.search("cải").items.map((x) => x.id)).toContain(12);
  });

  it("tìm nhanh theo viết tắt chữ cái đầu (initials)", () => {
    expect(initialsOf("bap cai tim")).toBe("bct");
    expect(idx.search("cc").items[0].id).toBe(2); // Cà Chua (initials "cc")
    expect(idx.search("dc").items[0].id).toBe(9); // Dưa Chuột
    expect(idx.search("bc").items[0].id).toBe(5); // Bắp Cải (exact initials "bc") trước Bắp Cải Tím ("bct")
    expect(idx.search("bct").items.map((x) => x.id)).toEqual(expect.arrayContaining([4, 6]));
  });

  it("tra cứu O(1) chính xác theo mã vạch chính, mã vạch đơn vị phụ (kèm unit) và SKU", () => {
    const byMainBc = idx.search("8930000000002");
    expect(byMainBc.exact?.product.id).toBe(2);
    expect(byMainBc.exact?.unit).toBeUndefined();

    const byUnitBc = idx.search("8930000000029");
    expect(byUnitBc.exact).toMatchObject({ product: { id: 2 }, unit: "thùng" });
    expect(byUnitBc.items[0].id).toBe(2);

    const bySku = idx.search("cc-01");
    expect(bySku.exact?.product.id).toBe(2);
    expect(bySku.items[0].id).toBe(2);
  });

  it("gõ nhanh số lượng (ca chua 5, cc 2.5, cc 2,5, ca chua x3) nhưng KHÔNG tách nhầm tên hàng có số (Bơ 034, Bia 333)", () => {
    const r1 = idx.search("ca chua 5");
    expect(r1.query).toBe("ca chua");
    expect(r1.qty).toBe(5);
    expect(r1.items[0].id).toBe(2);

    const r2 = idx.search("cc 2.5");
    expect(r2.query).toBe("cc");
    expect(r2.qty).toBe(2.5);
    expect(r2.items[0].id).toBe(2);

    const r3 = idx.search("dc 1,25");
    expect(r3.qty).toBe(1.25);
    expect(r3.items[0].id).toBe(9);

    const r4 = idx.search("ca chua x3");
    expect(r4.query).toBe("ca chua");
    expect(r4.qty).toBe(3);
    expect(r4.items[0].id).toBe(2);

    // Bảo vệ sản phẩm có số trong tên: KHÔNG tách nhầm!
    const bo = idx.search("bo 034");
    expect(bo.qty).toBeUndefined();
    expect(bo.items[0].id).toBe(7);

    const bia = idx.search("bia 333");
    expect(bia.qty).toBeUndefined();
    expect(bia.items[0].id).toBe(8);

    // Nhưng gõ thêm SL phía sau vẫn nhận chuẩn!
    const bo2 = idx.search("bo 034 2");
    expect(bo2.query).toBe("bo 034");
    expect(bo2.qty).toBe(2);
    expect(bo2.items[0].id).toBe(7);

    const boHalf = idx.search("bo 034 0.5");
    expect(boHalf.query).toBe("bo 034");
    expect(boHalf.qty).toBe(0.5);
    expect(boHalf.items[0].id).toBe(7);

    const boExp = idx.search("bo 034 x 2.5");
    expect(boExp.query).toBe("bo 034");
    expect(boExp.qty).toBe(2.5);
    expect(boExp.items[0].id).toBe(7);

    // Bảo vệ tên hàng có ký hiệu 'X<số>' như "Rau Mồng Tơi X9" / "Khay X10"
    const x9 = idx.search("mong toi x9");
    expect(x9.qty).toBeUndefined();
    expect(x9.items.map((x) => x.id)).toEqual([13]);

    const x9Qty = idx.search("mong toi x9 x3");
    expect(x9Qty.query).toBe("mong toi x9");
    expect(x9Qty.qty).toBe(3);
    expect(x9Qty.items[0].id).toBe(13);
  });

  it("lọc theo nhóm hàng (groupIdSet) và trả kết quả đồng nhất từ cache", () => {
    const g2 = new Set([2]);
    const a = idx.search("b", { groupIdSet: g2 });
    const b = idx.search("b", { groupIdSet: g2 });
    expect(a.items.every((x) => x.groupId === 2)).toBe(true);
    expect(a).toBe(b); // cache hit trả cùng object tham chiếu
  });

  it("highlightRanges tô đậm không phân biệt dấu và hỗ trợ viết tắt chữ cái đầu", () => {
    const p1 = highlightRanges("Cà Chua Bi", "ca ch");
    expect(p1).toEqual([{ text: "Cà Ch", hit: true }, { text: "ua Bi", hit: false }]);

    const p2 = highlightRanges("Đậu Phụ Mơ", "dau");
    expect(p2).toEqual([{ text: "Đậu", hit: true }, { text: " Phụ Mơ", hit: false }]);

    const p3 = highlightRanges("Cà Chua", "cc");
    expect(p3).toEqual([
      { text: "C", hit: true },
      { text: "à ", hit: false },
      { text: "C", hit: true },
      { text: "hua", hit: false },
    ]);
  });

  it("buildFtsQuery lọc ký tự đặc biệt an toàn và gán đúng cột", () => {
    expect(buildFtsQuery("cà chua")).toBe('"ca"* "chua"*');
    expect(buildFtsQuery("BGH-230", ["sku", "barcode"])).toBe('{sku_fold barcode} : "bgh"* {sku_fold barcode} : "230"*');
    expect(buildFtsQuery("Đậu phụ", ["name"])).toBe('name_fold : "dau"* name_fold : "phu"*');
    expect(buildFtsQuery(`"a" OR * (b) - : ^`)).toBe('"a"* "or"* "b"*');
    expect(buildFtsQuery("---!!!")).toBeNull();
  });
});

describe("Migration 0101 (FTS5 + Index) & GET /products/pos-catalog", () => {
  const BASE_ID = 98100;
  const COUNT = 215;

  beforeAll(async () => {
    await seedBase();
    const hash = await hashPassword(PASSWORD);
    const now = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [
      db().prepare(`INSERT OR IGNORE INTO users(id, username, full_name, pass_hash, role, store_id) VALUES (9801,'ps_staff','NV chấm công',?,'staff',1)`).bind(hash),
    ];
    for (let i = 1; i <= COUNT; i++) {
      const id = BASE_ID + i;
      stmts.push(db().prepare(`INSERT INTO products(id, sku, name, base_unit, sell_by_weight, active) VALUES (?,?,?,?,1,1)`).bind(id, `PSC-${i}`, `Rau cải nhanh ${String(i).padStart(3, "0")}`, "kg"));
      stmts.push(db().prepare(`INSERT INTO product_units(product_id, unit, factor_milli, barcode) VALUES (?,?,1000,?)`).bind(id, "kg", i === 210 ? "8939810002101" : null));
      stmts.push(db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli, status) VALUES (?,?,1,?,?,5000,5000,'active')`).bind(`PSC-LOT-${i}`, id, now, 15000));
    }
    for (let i = 0; i < stmts.length; i += 50) await db().batch(stmts.slice(i, i + 50));
  });

  it("FTS5 đồng bộ tự động khi tạo, sửa tên/mã vạch, gộp mã; tìm được tiếng Việt có Đ và fallback substring giữa từ", async () => {
    const tag = `FT${Date.now() % 100000}`;
    const c1 = await api("manager", "POST", `${V}/products`, { sku: `${tag}-A`, name: `Đậu Hà Lan ${tag}`, baseUnit: "kg", sellByWeight: true });
    expect(c1.status, JSON.stringify(c1.body)).toBe(201);
    const id = c1.body.id;

    // Tìm không dấu chữ Đ qua FTS5
    const s1 = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent(`dau ha ${tag}`)}&sort=relevance&limit=10`);
    expect(s1.status).toBe(200);
    expect(s1.body.items.map((x: any) => x.id)).toContain(id);

    // Cập nhật tên + mã vạch mới → FTS5 phải xoá tên cũ, khớp tên mới & mã vạch mới
    const newBc = `893888${String(Date.now()).slice(-7)}`;
    const upd = await api("manager", "PUT", `${V}/products/${id}`, {
      sku: `${tag}-A`, name: `Củ Dền Đỏ ${tag}`, baseUnit: "kg", sellByWeight: true, barcode: newBc, version: c1.body.version, units: [{ unit: "kg", factorMilli: 1000 }],
    });
    expect(upd.status, JSON.stringify(upd.body)).toBe(200);

    const oldSearch = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent(`dau ha ${tag}`)}&sort=relevance&limit=10`);
    expect(oldSearch.body.items.map((x: any) => x.id)).not.toContain(id);

    const newSearch = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent(`cu den ${tag}`)}&sort=relevance&limit=10`);
    expect(newSearch.body.items.map((x: any) => x.id)).toContain(id);

    const bcSearch = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent(newBc)}&searchIn=barcode&limit=5`);
    expect(bcSearch.body.items.map((x: any) => x.id)).toEqual([id]);

    // Tạo hàng ghép không dấu cách ("Xàlách...") để kiểm tra fallback LIKE khi FTS5 trả 0
    const c2 = await api("manager", "POST", `${V}/products`, { sku: `${tag}-B`, name: `Xàlách${tag}`, baseUnit: "kg", sellByWeight: true });
    expect(c2.status).toBe(201);
    const mid = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent(`lach${tag}`)}&sort=relevance&limit=10`);
    expect(mid.body.items.map((x: any) => x.id)).toContain(c2.body.id);

    // Ký tự đặc biệt FTS5 không gây 500
    const wild = await api("cashier", "GET", `${V}/products?q=${encodeURIComponent(`"OR" * (test) ^`)}&sort=relevance&limit=10`);
    expect(wild.status).toBe(200);
  });

  it("GET /products/pos-catalog phân trang cursor vượt 200 dòng, có tồn & mã vạch đơn vị, KHÔNG lộ giá vốn cho thu ngân", async () => {
    const all: any[] = [];
    let cursor: number | null = null;
    do {
      const r: any = await api("cashier", "GET", `${V}/products/pos-catalog?limit=150&active=1${cursor ? `&cursor=${cursor}` : ""}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(typeof r.body.defaultVatBp).toBe("number");
      all.push(...r.body.items);
      cursor = r.body.nextCursor;
    } while (cursor);

    const mine = all.filter((x) => x.id > BASE_ID && x.id <= BASE_ID + COUNT);
    expect(mine.length).toBe(COUNT);
    const p210 = mine.find((x) => x.id === BASE_ID + 210);
    expect(p210).toMatchObject({ sku: "PSC-210", availableMilli: 5000, active: true });
    expect(p210.units[0]).toMatchObject({ unit: "kg", barcode: "8939810002101" });

    // Không bao giờ lộ giá vốn cho thu ngân hay quản lý trên endpoint POS catalog
    const json = JSON.stringify(all);
    expect(json).not.toContain('"avgCost"');
    expect(json).not.toContain('"unitCost"');

    // RBAC & Zod validation
    expect((await api("ps_staff", "GET", `${V}/products/pos-catalog`)).status).toBe(403);
    expect((await api("cashier", "GET", `${V}/products/pos-catalog?limit=0`)).status).toBe(422);
    expect((await api("cashier", "GET", `${V}/products/pos-catalog?active=x`)).status).toBe(422);
  });

  it("sao lưu R2 (listBackupTables) tự bỏ qua bảng ảo products_fts và các bảng bóng products_fts_*", async () => {
    const tables = await listBackupTables(db());
    expect(tables.some((t) => t === "products_fts" || t.startsWith("products_fts_"))).toBe(false);
  });
});
