import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, login, seedBase, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { buildXlsx } from "../src/worker/services/xlsx";
import { MOCK_INVOICE } from "../src/worker/services/bulk-image-mock";
import { analyzeReceiptRows, checkTotal, pasteToSheet, parseDateLoose, parseVnd, sheetToRawRows, type RawReceiptRow } from "../src/worker/services/receipt-import";
import { parseInvoiceJson } from "../src/worker/services/receipt-image";

// Nhập dòng phiếu nhập từ Excel/CSV, bảng dán, ảnh hoá đơn NCC: chỉ phân tích, không ghi DB.
const V = "/api/v1/purchase-receipts/import-lines";
const db = () => testEnv.DB;
const PNG = "data:image/png;base64,iVBORw0KGgo=";

const raw = (o: Partial<RawReceiptRow>): RawReceiptRow => ({ line: 2, code: "", name: "", qty: "", unit: "", cost: "", discount: "", expires: "", lot: "", ...o });
const H = ["Mã hàng", "Tên hàng", "Số lượng", "Đơn vị", "Đơn giá nhập", "Chiết khấu", "HSD", "Số lô"];
const csv = (rows: string[][], head = H) => new TextEncoder().encode("﻿" + [head, ...rows].map((r) => r.join(",")).join("\r\n"));
const xlsx = (rows: string[][], head = H) => buildXlsx([{ name: "S", columns: head.map((h) => ({ header: h, type: "text" as const })), rows }]);

async function upFile(role: string, bytes: Uint8Array, name: string, supplierId?: number) {
  const fd = new FormData();
  fd.set("file", new File([bytes as BlobPart], name));
  if (supplierId) fd.set("supplierId", String(supplierId));
  const res = await app.request(`${V}/file`, { method: "POST", headers: { authorization: `Bearer ${await login(role)}` }, body: fd }, testEnv);
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}
const paste = (text: string, supplierId?: number, role = "warehouse") => api(role, "POST", `${V}/paste`, { text, ...(supplierId ? { supplierId } : {}) });
const setLimit = (n: number) => db().prepare(`INSERT INTO settings(key, value) VALUES ('bulk.image_daily_limit', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(n)).run();
const byName = (lines: any[], n: string) => lines.find((l) => l.raw.name === n || l.raw.code === n);

beforeAll(async () => {
  await seedBase();
  await db().batch([
    db().prepare(`INSERT INTO suppliers(id, code, name) VALUES (7001,'NCC-ND','Nông sản Đà Lạt Xanh'),(7002,'NCC-KH','NCC khác')`),
    db().prepare(`INSERT INTO products(id, sku, barcode, name, group_id, base_unit, sell_by_weight, shelf_life_days) VALUES
      (7101,'CA-ROT','8930000000017','Cà rốt',1,'kg',1,14),(7102,'CA-CHUA',NULL,'Cà chua',1,'kg',1,7),(7103,'DUA-LEO',NULL,'Dưa leo',1,'kg',1,5),
      (7104,'KHOAI-TAY',NULL,'Khoai tây',1,'kg',1,21),(7105,'RAU-MUONG',NULL,'Rau muống',1,'bo',0,2),(7106,'CAM-A',NULL,'Cam sành',1,'kg',1,10),(7107,'CAM-B',NULL,'Cam sành loại 2',1,'kg',1,10)`),
    db().prepare(`INSERT INTO products(id, sku, name, group_id, base_unit, kind) VALUES (7108,'DV-VC','Cước vận chuyển',1,'lan','service')`),
    db().prepare(`INSERT INTO product_units(product_id, unit, factor_milli, barcode) VALUES
      (7101,'kg',1000,NULL),(7101,'thùng',10000,'8930000000024'),(7102,'kg',1000,NULL),(7103,'kg',1000,NULL),(7104,'kg',1000,NULL),(7105,'bo',1000,NULL),(7106,'kg',1000,NULL),(7107,'kg',1000,NULL),(7108,'lan',1000,NULL)`),
    // NCC 7001 hay cung cấp Cam sành (7106) → ưu tiên khi tên mơ hồ; giá thoả thuận Cà rốt 17.000/kg
    db().prepare(`INSERT INTO product_suppliers(product_id, supplier_id, agreed_price) VALUES (7106,7001,NULL),(7101,7001,17000)`),
    db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, supplier_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      ('L-CC-1',7102,1,7002,'2026-11-01T00:00:00Z',21000,1000,1000)`),
  ]);
});
beforeEach(async () => {
  await db().prepare(`DELETE FROM bulk_image_reads`).run();
  await setLimit(10);
  (testEnv as any).AI = undefined;
});

describe("phân tích số / ngày", () => {
  it("parseVnd / parseDateLoose", () => {
    expect(parseVnd("18.000")).toBe(18000);
    expect(parseVnd("18,000 đ")).toBe(18000);
    expect(parseVnd("18000")).toBe(18000);
    expect(parseVnd("")).toBeNull();
    expect(parseVnd("abc")).toBeUndefined();
    expect(parseDateLoose("20/12/2026")).toBe("2026-12-20");
    expect(parseDateLoose("2026-12-05")).toBe("2026-12-05");
    expect(parseDateLoose("5-1-27")).toBe("2027-01-05");
    expect(parseDateLoose("46000")).toMatch(/^2025-/); // số serial Excel
    expect(parseDateLoose("31/02/2026")).toBeUndefined();
    expect(parseDateLoose("")).toBeNull();
  });
  it("bảng dán không tiêu đề → theo thứ tự Tên, SL, ĐVT, Giá", () => {
    const t = sheetToRawRows(pasteToSheet("Cà chua\t5\tkg\t20000\nDưa leo\t2\tkg\t15000"));
    expect(t.headerless).toBe(true);
    expect(t.rows.map((r) => [r.name, r.qty, r.unit, r.cost])).toEqual([["Cà chua", "5", "kg", "20000"], ["Dưa leo", "2", "kg", "15000"]]);
  });
  it("checkTotal: lệch nhỏ (làm tròn) không báo, lệch lớn báo", () => {
    const l = [{ qty: 2, unitCost: 10000, discount: 0 }, { qty: 1, unitCost: 5000, discount: 500 }];
    expect(checkTotal(l, 24500)).toMatchObject({ computed: 24500, mismatch: false });
    expect(checkTotal(l, 30000).mismatch).toBe(true);
    expect(checkTotal(l, null).mismatch).toBe(false);
  });
  it("parseInvoiceJson: bọc ```json, số kiểu Việt, bỏ dòng rỗng; rác → null", () => {
    const r = parseInvoiceJson('```json\n{"supplier":"A","total":"1.000.000","rows":[{"name":"Cà","qty":"1,5","price":"25.000"},{"name":"","code":""}]}\n```')!;
    expect(r.total).toBe(1000000);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ qty: "1,5", price: "25.000" });
    expect(parseInvoiceJson("không có json")).toBeNull();
  });
});

describe("CSV / Excel: khớp hàng, đơn vị, giá", () => {
  it("khớp theo mã, mã vạch, mã vạch đơn vị quy đổi, tên; đổi đơn vị thùng/g; chiết khấu; HSD", async () => {
    const r = await upFile("warehouse", xlsx([
      ["CA-ROT", "", "10", "kg", "18000", "", "", ""],
      ["8930000000017", "", "5", "kg", "18.000", "5%", "20/12/2026", "LO-9"],
      ["8930000000024", "", "2", "", "170000", "", "", ""],          // mã vạch của thùng → đơn vị thùng
      ["", "Ca chua", "500", "g", "22000", "", "", ""],               // 500 g = 0,5 kg; giá ghi theo g? (cùng đơn vị) → giá/ kg = 22000/0.001? không: giá theo đơn vị đã nhập
      ["", "Rau muống", "3", "bó", "8000", "10000", "", ""],
    ]), "d.xlsx");
    expect(r.status).toBe(200);
    const L = r.body.lines;
    expect(L[0]).toMatchObject({ status: "ok", via: "code", productId: 7101, unit: "kg", qty: 10, qtyMilli: 10000, unitCost: 18000, ready: true });
    expect(L[1]).toMatchObject({ via: "barcode", productId: 7101, discount: Math.round(5 * 18000 * 0.05), expiresAt: "2026-12-20", ready: true });
    expect(L[1].notes.join(" ")).toContain("Số lô NCC");
    expect(L[2]).toMatchObject({ via: "unit_barcode", unit: "thùng", qty: 2, qtyMilli: 20000, unitCost: 170000, ready: true });
    expect(L[3]).toMatchObject({ productId: 7102, unit: "kg", qty: 0.5, qtyMilli: 500 });
    expect(L[3].unitCost).toBe(22000 * 1000); // giá ghi theo g → quy về giá/kg
    expect(L[4]).toMatchObject({ productId: 7105, unit: "bo", qtyMilli: 3000, discount: 10000 });
    expect(r.body.summary.rows).toBe(5);
  });

  it("CSV: dòng lỗi (số lượng sai, đơn vị lạ, thiếu giá, công thức, thiếu mã/tên, dịch vụ) không 'ready' và có lý do", async () => {
    const r = await upFile("warehouse", csv([
      ["", "Cà rốt", "abc", "kg", "18000", "", "", ""],
      ["", "Cà rốt", "2", "tạ ba", "18000", "", "", ""],
      ["", "Dưa leo", "2", "kg", "", "", "", ""],
      ["", "=HYPERLINK(1)", "2", "kg", "10", "", "", ""],
      ["", "", "2", "kg", "10", "", "", ""],
      ["DV-VC", "", "1", "lan", "50000", "", "", ""],
      ["", "Cà rốt", "1", "kg", "1000", "9999999", "", ""],
      ["", "Cà rốt", "1", "kg", "1000", "", "31/02/2026", ""],
    ]), "d.csv");
    expect(r.status).toBe(200);
    const L = r.body.lines;
    expect(L.every((l: any) => !l.ready)).toBe(true);
    expect(L[0].issues.join()).toContain("Số lượng");
    expect(L[1].issues.join()).toContain("Đơn vị");
    expect(L[2].issues.join()).toContain("Chưa có đơn giá");
    expect(L[3].status).toBe("error");
    expect(L[4].status).toBe("error");
    expect(L[5]).toMatchObject({ isService: true });
    expect(L[5].issues.join()).toContain("Dịch vụ");
    expect(L[6].issues.join()).toContain("Chiết khấu lớn hơn");
    expect(L[7].issues.join()).toContain("HSD");
    expect(r.body.summary.ready).toBe(0);
  });

  it("gợi ý theo NCC: tên mơ hồ → đoán hàng NCC hay cung cấp; giá để trống → giá thoả thuận / lần nhập gần nhất (có quyền xem giá vốn)", async () => {
    const text = "Tên hàng\tSố lượng\tĐơn vị\tĐơn giá nhập\nCam\t10\tkg\t30000\nCà rốt\t4\tkg\t\nCà chua\t3\tkg\t";
    const noSup = (await paste(text)).body.lines;
    expect(noSup[0].status).toBe("choose"); // hai hàng 'Cam sành…' gần giống
    const withSup = (await paste(text, 7001)).body.lines;
    expect(withSup[0]).toMatchObject({ status: "guess", via: "supplier", productId: 7106, ready: false });
    expect(withSup[1]).toMatchObject({ unitCost: 17000, costSource: "agreed", ready: true });
    expect(withSup[2]).toMatchObject({ unitCost: 21000, costSource: "last" });
  });

  it("không có quyền xem giá vốn → không gợi ý giá (dùng thẳng hàm phân tích)", async () => {
    const res = await analyzeReceiptRows(db(), [raw({ name: "Cà rốt", qty: "1", unit: "kg" })], { supplierId: 7001, canCost: false });
    expect(res.lines[0].unitCost).toBeNull();
    expect(res.lines[0].issues.join()).toContain("đơn giá");
    const ok = await analyzeReceiptRows(db(), [raw({ name: "Cà rốt", qty: "1", unit: "kg" })], { supplierId: 7001, canCost: true });
    expect(ok.lines[0].unitCost).toBe(17000);
  });

  it("dòng không khớp: missing/choose kèm ứng viên; chọn tay qua /resolve tính lại đơn vị + giá", async () => {
    const r = (await paste("Tên hàng\tSố lượng\tĐơn vị\tĐơn giá nhập\nSản phẩm lạ hoắc\t2\tkg\t1000\nCam\t2\tkg\t3000")).body.lines;
    expect(r[0]).toMatchObject({ status: "missing", ready: false });
    expect(r[0].candidates).toEqual([]);
    const rs = await api("warehouse", "POST", `${V}/resolve`, { productId: 7101, supplierId: 7001, raw: { name: "Sản phẩm lạ hoắc", qty: "2", unit: "thùng", cost: "170000" } });
    expect(rs.status).toBe(200);
    expect(rs.body.line).toMatchObject({ via: "manual", productId: 7101, unit: "thùng", qtyMilli: 20000, unitCost: 170000, ready: true });
    expect((await api("warehouse", "POST", `${V}/resolve`, { productId: 99999, raw: { qty: "1" } })).status).toBe(422);
  });

  it("file sai: thiếu dữ liệu, sai đuôi, quá lớn; trùng hàng trong file có ghi chú", async () => {
    expect((await upFile("warehouse", new TextEncoder().encode(""), "a.csv")).status).toBe(422);
    expect((await upFile("warehouse", csv([["x", "y", "1", "kg", "1", "", "", ""]]), "a.pdf")).status).toBe(422);
    const dup = (await paste("Tên hàng\tSố lượng\tĐơn vị\tĐơn giá nhập\nCà chua\t1\tkg\t1000\nCà chua\t2\tkg\t1000")).body.lines;
    expect(dup[1].notes.join()).toContain("Trùng hàng");
  });

  it("không ghi gì: số dòng stock_docs / lots / audit_log không đổi sau khi phân tích", async () => {
    const cnt = async () => (await db().prepare(`SELECT (SELECT COUNT(*) FROM stock_docs) d, (SELECT COUNT(*) FROM stock_doc_lines) l, (SELECT COUNT(*) FROM lots) t, (SELECT COUNT(*) FROM stock_moves) m`).first<any>());
    const before = await cnt();
    await upFile("warehouse", csv([["CA-ROT", "", "1", "kg", "1000", "", "", ""]]), "a.csv");
    await paste("Cà chua\t1\tkg\t1000");
    expect(await cnt()).toEqual(before);
  });
});

describe("quyền", () => {
  it("thu ngân (không có inventory.write) bị 403 ở mọi route; thủ kho/chủ được", async () => {
    expect((await paste("Cà chua\t1\tkg\t1000", undefined, "cashier")).status).toBe(403);
    expect((await api("cashier", "GET", `${V}/info`)).status).toBe(403);
    expect((await api("cashier", "POST", `${V}/image`, { image: PNG })).status).toBe(403);
    expect((await api("cashier", "POST", `${V}/resolve`, { productId: 7101, raw: {} })).status).toBe(403);
    expect((await upFile("cashier", csv([]), "a.csv")).status).toBe(403);
    expect((await api("warehouse", "GET", `${V}/info`)).status).toBe(200);
    const tpl = await app.request(`${V}/template.csv`, { headers: { authorization: `Bearer ${await login("warehouse")}` } }, testEnv);
    expect(tpl.status).toBe(200);
    expect(await tpl.text()).toContain("Đơn giá nhập");
    const x = await app.request(`${V}/template.xlsx`, { headers: { authorization: `Bearer ${await login("owner")}` } }, testEnv);
    expect(x.status).toBe(200);
  });
});

describe("ảnh hoá đơn NCC (AI mock) + hạn mức", () => {
  const useMock = () => { const e = testEnv as any; e.AI = undefined; e.AI_MOCK = "1"; e.APP_ENV = "dev"; return () => { e.AI_MOCK = undefined; e.APP_ENV = undefined; }; };

  it("đọc ảnh: khớp hàng, cảnh báo lệch tổng (không chặn), trả thông tin hoá đơn; ghi audit + 1 lượt hạn mức; không lưu ảnh", async () => {
    const off = useMock();
    try {
      const files = (await testEnv.FILES.list()).objects.length;
      const r = await api("warehouse", "POST", `${V}/image`, { image: PNG, supplierId: 7001 });
      expect(r.status).toBe(200);
      const L = r.body.lines;
      expect(L).toHaveLength(MOCK_INVOICE.rows.length);
      expect(L[0]).toMatchObject({ via: "code", productId: 7101, qty: 20, unitCost: 18000, ready: true });
      expect(byName(L, "Cà chua")).toMatchObject({ productId: 7102, ready: true });
      expect(byName(L, "Dưa leo")).toMatchObject({ expiresAt: "2026-12-10" });
      expect(byName(L, "Khoai tai")).toMatchObject({ productId: 7104, status: "guess", ready: false }); // thiếu dấu → đoán, phải xác nhận
      expect(byName(L, "Rau lạ Hà Nội")).toMatchObject({ status: "missing", ready: false });
      expect(r.body.total).toMatchObject({ declared: 1_000_000, computed: 1_010_000, mismatch: true });
      expect(r.body.warnings.join(" ")).toContain("lệch tổng");
      expect(r.body.invoice).toMatchObject({ invoiceNo: "HD-0420", invoiceDate: "2026-11-30" });
      expect(r.body.ai).toMatchObject({ usedToday: 1, dailyLimit: 10 });
      const a = await db().prepare(`SELECT after_json FROM audit_log WHERE action = 'receipt.image_read'`).first<any>();
      expect(a).toBeTruthy();
      expect(String(a.after_json)).not.toContain("base64");
      expect((await testEnv.FILES.list()).objects.length).toBe(files);
    } finally { off(); }
  });

  it("hạn mức/ngày dùng chung với nhập đơn hàng loạt: hết hạn mức → 429; ảnh hỏng không tính; thiếu AI → 503", async () => {
    const e = testEnv as any;
    expect((await api("warehouse", "POST", `${V}/image`, { image: PNG })).body.error.code).toBe("ai_not_configured");
    await setLimit(1);
    // một lượt đã dùng bởi nguồn khác (bảng đặt hàng sỉ) → nguồn ảnh phiếu nhập cũng hết
    await db().prepare(`INSERT INTO bulk_image_reads(day, user_id, tiles, status) VALUES (?, 1, 1, 'done')`).bind(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)).run();
    const off = useMock();
    try {
      const r = await api("warehouse", "POST", `${V}/image`, { image: PNG });
      expect(r.status).toBe(429);
      expect(r.body.error.code).toBe("image_daily_limit");
      await setLimit(5);
      e.AI_MOCK = undefined; e.APP_ENV = undefined;
      e.AI = { run: async () => ({ response: "xin lỗi, không đọc được" }) };
      const bad = await api("warehouse", "POST", `${V}/image`, { image: PNG });
      expect([502, 429]).toContain(bad.status);
      expect((await db().prepare(`SELECT COUNT(*) n FROM bulk_image_reads WHERE status = 'failed'`).first<any>()).n).toBeGreaterThanOrEqual(1);
      const info = await api("warehouse", "GET", `${V}/info`);
      expect(info.body.ai).toMatchObject({ configured: true, dailyLimit: 5, usedToday: 1 }); // lượt hỏng không tính
      // ảnh không phải data URL ảnh / quá lớn → 422
      expect((await api("warehouse", "POST", `${V}/image`, { image: "http://x/y.png" })).status).toBe(422);
      expect((await api("warehouse", "POST", `${V}/image`, { image: "data:image/png;base64," + "A".repeat(3_600_000) })).status).toBe(422);
    } finally { off(); e.AI = undefined; }
  });
});

describe("sửa phiếu nháp có dòng đơn vị quy đổi", () => {
  it("GET /purchase-receipts/:id trả factorMilli của đơn vị dòng (1 thùng = 10 kg → 10000) để màn sửa hiện đúng số lượng", async () => {
    const d = (await api("warehouse", "POST", "/api/v1/stock-docs", { type: "receipt", locationId: 1, supplierId: 7001 })).body;
    const l = await api("warehouse", "POST", `/api/v1/stock-docs/${d.id}/lines`, { productId: 7101, unit: "thùng", qty: 2, unitCost: 170000, expiresAt: "2026-12-30" });
    expect(l.status).toBe(201);
    const r = (await api("warehouse", "GET", `/api/v1/purchase-receipts/${d.id}`)).body;
    expect(r.lines[0]).toMatchObject({ unit: "thùng", qtyMilli: 20000, factorMilli: 10000 });
  });
});
