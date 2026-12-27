import { beforeAll, describe, expect, it } from "vitest";
import { api, login, seedBase, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { buildXlsx } from "../src/worker/services/xlsx";
import { parseImportFile } from "../src/worker/services/import-parse";
import { pasteToSheet, quoteSheetToRawRows } from "../src/worker/services/quote-import";

const V = "/api/v1/quotes/import-lines";
const db = () => testEnv.DB;

const H = ["Mã hàng", "Tên hàng", "Số lượng", "Đơn vị", "Đơn giá", "Ghi chú"];
const csvBytes = (rows: string[][], head = H) =>
  new TextEncoder().encode("\uFEFF" + [head, ...rows].map((r) => r.join(",")).join("\r\n"));
const xlsxBytes = (rows: string[][], head = H) =>
  buildXlsx([{ name: "BaoGia", columns: head.map((h) => ({ header: h, type: "text" as const })), rows }]);

async function upFile(role: string, bytes: Uint8Array, name: string, customerId?: number, onlyWithQty?: "auto" | "1" | "0") {
  const fd = new FormData();
  fd.set("file", new File([bytes as BlobPart], name));
  if (customerId) fd.set("customerId", String(customerId));
  if (onlyWithQty) fd.set("onlyWithQty", onlyWithQty);
  const res = await app.request(`${V}/file`, { method: "POST", headers: { authorization: `Bearer ${await login(role)}` }, body: fd }, testEnv);
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}

let custId = 0;

beforeAll(async () => {
  await seedBase();
  const c = await api("owner", "POST", "/api/v1/customers", {
    name: "Nhà hàng Báo Giá Nhanh",
    phone: "0912345699",
    type: "b2b",
    taxType: "company",
    customerGroupId: 2,
    addresses: [{ label: "Cơ sở 1", address: "14 ngõ 34 Hoàng Cầu", isDefault: true }],
  });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  custId = c.body.id;

  await db().batch([
    db().prepare(`INSERT INTO products(id, sku, barcode, name, group_id, base_unit, sell_by_weight) VALUES
      (7501,'BG-CAROT','8930000007501','Cà rốt Đà Lạt',1,'kg',1),
      (7502,'BG-CACHUA',NULL,'Cà chua bi',1,'kg',1),
      (7503,'BG-DUALEO',NULL,'Dưa leo Nhật',1,'kg',1),
      (7504,'BG-NO-PRICE',NULL,'Rau rừng chưa có giá',1,'kg',1)`),
    db().prepare(`INSERT INTO product_units(product_id, unit, factor_milli, barcode) VALUES
      (7501,'kg',1000,NULL),(7501,'thùng',10000,'8930000007599'),
      (7502,'kg',1000,NULL),(7503,'kg',1000,NULL),(7504,'kg',1000,NULL)`),
    db().prepare(`INSERT INTO prices(price_list_id, product_id, unit_price, effective_from, status, created_by) VALUES
      (1, 7501, 22000, '2020-01-01T00:00:00Z', 'active', 1),
      (1, 7502, 35000, '2020-01-01T00:00:00Z', 'active', 1)`),
    // Dưa leo Nhật chưa có bảng giá nhưng có lô nhập 20.000đ → hệ thống tự gợi ý giá từ giá nhập
    db().prepare(`INSERT INTO lots(lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      ('L-BG-7503', 7503, 1, '2026-12-01T00:00:00Z', 20000, 10000, 10000)`),
  ]);
});

describe("Nhập file / dán bảng cho Tạo báo giá", () => {
  it("quyền và tải file mẫu .xlsx / .csv hợp lệ", async () => {
    const denied = await upFile("cashier", csvBytes([["BG-CAROT", "", "10", "kg", "", ""]]), "bg.csv", custId);
    expect(denied.status).toBe(403);

    const token = await login("owner");
    const rx = await app.request(`${V}/template.xlsx`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(rx.status).toBe(200);
    const xBuf = new Uint8Array(await rx.arrayBuffer());
    expect(xBuf[0]).toBe(0x50);
    expect(xBuf[1]).toBe(0x4b); // PK zip header

    const rc = await app.request(`${V}/template.csv`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(rc.status).toBe(200);
    const cText = await rc.text();
    expect(cText).toContain("Mã hàng");
    expect(cText).toContain("Đơn giá");
  });

  it("nhập file .xlsx: khớp SKU, mã vạch đơn vị, tên gần đúng, đổi g→kg, tự lấy giá bảng & giá gợi ý, và tạo báo giá thành công", async () => {
    const r = await upFile(
      "owner",
      xlsxBytes([
        ["BG-CAROT", "", "10", "kg", "", "Giao sáng"],
        ["8930000007599", "", "2", "", "21000", ""],
        ["", "Ca chua bi", "500", "g", "", ""],
        ["", "Dưa leo Nhật", "", "kg", "", "Chưa có SL vẫn sẵn sàng"],
      ]),
      "bao-gia.xlsx",
      custId,
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const L = r.body.lines;
    expect(L).toHaveLength(4);
    expect(L[0]).toMatchObject({ status: "ok", via: "code", productId: 7501, unit: "kg", qty: 10, unitPrice: 22000, priceSource: "price_list", note: "Giao sáng", ready: true });
    expect(L[1]).toMatchObject({ status: "ok", via: "unit_barcode", productId: 7501, unit: "thùng", qty: 2, unitPrice: 21000, filePrice: 21000, priceSource: "file", ready: true });
    expect(L[2]).toMatchObject({ status: "ok", productId: 7502, unit: "kg", qty: 0.5, unitPrice: 35000, priceSource: "price_list", ready: true });
    expect(L[3]).toMatchObject({ status: "ok", productId: 7503, unit: "kg", qty: null, priceSource: "suggested", ready: true });
    expect(L[3].unitPrice).toBeGreaterThan(20000);
    expect(r.body.summary).toMatchObject({ rows: 4, ready: 4, unmatched: 0 });

    // Đẩy trực tiếp các dòng vừa nhập sang POST /quotes → tạo báo giá thành công
    const created = await api("owner", "POST", "/api/v1/quotes", {
      customerId: custId,
      validDays: 7,
      note: "Nhập từ file Excel",
      lines: [
        { productId: L[0].productId, unit: L[0].unit, qty: L[0].qty, unitPrice: L[0].unitPrice, note: L[0].note },
        { productId: L[2].productId, unit: L[2].unit, qty: L[2].qty, unitPrice: L[2].unitPrice },
      ],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    // 10 * 22,000 + 0.5 * 35,000 = 220,000 + 17,500 = 237,500đ
    expect(created.body.subtotal).toBe(237_500);
  });

  it("file CSV có dòng lỗi (SL âm/chữ, đơn vị lạ, công thức, chưa có giá, không khớp) được báo rõ và không ready", async () => {
    const r = await upFile(
      "owner",
      csvBytes([
        ["BG-CAROT", "", "abc", "kg", "", ""],
        ["BG-CAROT", "", "2", "tạ-lạ", "", ""],
        ["BG-NO-PRICE", "", "3", "kg", "", ""],
        ["", "=SUM(1,2)", "2", "kg", "", ""],
        ["", "Món không tồn tại XYZ", "2", "kg", "", ""],
      ]),
      "loi.csv",
      custId,
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const L = r.body.lines;
    expect(L.every((x: any) => !x.ready)).toBe(true);
    expect(L[0].issues.join(" ")).toContain("Số lượng");
    expect(L[1].issues.join(" ")).toContain("Đơn vị");
    expect(L[2].issues.join(" ")).toContain("Chưa có giá");
    expect(L[3].status).toBe("error");
    expect(L[4].status).toBe("missing");
  });

  it("dán bảng không tiêu đề + chọn tay hàng cho dòng chưa khớp (/paste và /resolve)", async () => {
    const parsed = quoteSheetToRawRows(pasteToSheet("Cà rốt Đà Lạt\t5\tkg\t23000\nCà chua bi\t3\tkg\t"));
    expect(parsed.headerless).toBe(true);
    expect(parsed.rows).toHaveLength(2);

    const p = await api("owner", "POST", `${V}/paste`, {
      customerId: custId,
      text: "Cà rốt Đà Lạt\t5\tkg\t23000\nCà chua bi\t3\tkg\t",
    });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.headerless).toBe(true);
    expect(p.body.summary).toMatchObject({ rows: 2, ready: 2 });
    expect(p.body.lines[0]).toMatchObject({ productId: 7501, qty: 5, unitPrice: 23000, priceSource: "file", ready: true });
    expect(p.body.lines[1]).toMatchObject({ productId: 7502, qty: 3, unitPrice: 35000, priceSource: "price_list", ready: true });

    // Chọn tay hàng cho dòng chưa khớp
    const res = await api("owner", "POST", `${V}/resolve`, {
      customerId: custId,
      productId: 7502,
      raw: { code: "", name: "Cà chua đỏ", qty: "4", unit: "kg", price: "", note: "chọn tay" },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.line).toMatchObject({
      status: "ok",
      via: "manual",
      productId: 7502,
      qty: 4,
      unit: "kg",
      unitPrice: 35000,
      priceSource: "price_list",
      ready: true,
    });
  });

  it("tải mẫu điền sẵn hàng & giá của khách (kèm lọc nhóm) → điền SL 2 dòng → tải lên tự lọc dòng trống SL và không báo bỏ qua cột Nhóm hàng", async () => {
    const token = await login("owner");

    // 1) Tải mẫu .xlsx điền sẵn danh mục hàng + đơn giá hiện tại của khách
    const rAll = await app.request(`${V}/template.xlsx?customerId=${custId}`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(rAll.status).toBe(200);
    const allBytes = new Uint8Array(await rAll.arrayBuffer());
    const sheet = parseImportFile(allBytes, "mau-bao-gia.xlsx");
    expect(sheet.header).toEqual(["Mã hàng", "Tên hàng", "Nhóm hàng", "Số lượng", "Đơn vị", "Đơn giá", "Ghi chú"]);
    const carotRow = sheet.rows.find((r) => r.cells[0] === "BG-CAROT");
    const dualeoRow = sheet.rows.find((r) => r.cells[0] === "BG-DUALEO");
    const noPriceRow = sheet.rows.find((r) => r.cells[0] === "BG-NO-PRICE");
    expect(carotRow).toBeTruthy();
    expect(carotRow!.cells[5]).toBe("22000"); // giá bảng hiện tại
    expect(dualeoRow).toBeTruthy();
    expect(Number(dualeoRow!.cells[5])).toBeGreaterThan(20000); // giá gợi ý từ giá nhập
    expect(noPriceRow).toBeTruthy();
    expect(noPriceRow!.cells[5] ?? "").toBe(""); // chưa có giá → để trống (ô rỗng cuối dòng xlsx trả undefined)

    // 2) Tải mẫu CSV theo nhóm hàng (groupId = 1 chỉ lấy hàng nhóm 1)
    const rGrp = await app.request(`${V}/template.csv?customerId=${custId}&groupId=1`, { headers: { authorization: `Bearer ${token}` } }, testEnv);
    expect(rGrp.status).toBe(200);
    const grpCsv = await rGrp.text();
    expect(grpCsv).toContain("BG-CAROT");
    expect(grpCsv).toContain("22000");

    // 3) Chủ điền SL cho 2 dòng (BG-CAROT giữ nguyên giá 22000; BG-CACHUA sửa giá thành 33000), giữ nguyên các dòng trống SL khác rồi up ngược lên
    const editedRows = sheet.rows.map((r) => {
      const cells = [...r.cells];
      while (cells.length < 7) cells.push("");
      if (cells[0] === "BG-CAROT") cells[3] = "12";
      if (cells[0] === "BG-CACHUA") {
        cells[3] = "5";
        cells[5] = "33000";
      }
      return cells;
    });
    const editedXlsx = buildXlsx([
      { name: "Báo giá", columns: sheet.header.map((h) => ({ header: h, type: "text" as const })), rows: editedRows },
    ]);
    const up = await upFile("owner", editedXlsx, "mau-bao-gia-da-dien.xlsx", custId);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.ignoredColumns).toEqual([]); // Nhóm hàng không bị báo thừa!
    expect(up.body.autoFilteredEmptyQty).toBe(true);
    expect(up.body.skippedEmptyQty).toBe(editedRows.length - 2);
    expect(up.body.lines).toHaveLength(2);
    const lCarot = up.body.lines.find((l: any) => l.productId === 7501);
    const lCachua = up.body.lines.find((l: any) => l.productId === 7502);
    // Giữ nguyên giá mẫu tải về → giữ priceSource='price_list', filePrice=null (không coi là sửa giá tay)
    expect(lCarot).toMatchObject({ qty: 12, unit: "kg", unitPrice: 22000, filePrice: null, priceSource: "price_list", ready: true });
    // Sửa giá 35000 → 33000 → ghi nhận priceSource='file', filePrice=33000
    expect(lCachua).toMatchObject({ qty: 5, unit: "kg", unitPrice: 33000, filePrice: 33000, priceSource: "file", ready: true });

    // 4) Khi người dùng bấm "Hiện cả dòng trống SL" (onlyWithQty=0) → trả về đầy đủ toàn bộ dòng
    const upAll = await upFile("owner", editedXlsx, "mau-bao-gia-da-dien.xlsx", custId, "0");
    expect(upAll.status).toBe(200);
    expect(upAll.body.skippedEmptyQty).toBe(0);
    expect(upAll.body.lines.length).toBe(editedRows.length);
  });
});
