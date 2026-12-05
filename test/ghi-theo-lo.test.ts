// PR C — ghi theo lô: gom nhiều thao tác đơn lẻ thành MỘT request / MỘT batch (luật nghiệp vụ giữ nguyên).
import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { insertInvoice } from "./integration-helpers";
import { mkSentPo } from "./ncc-helpers";
import { mkProduct, mkSupplier } from "./po-helpers";
import { newCustomer, newOrder, seedProducts, tomorrow } from "./don-si-fixtures";
import { vnPeriod } from "../src/worker/lib/time";

const V = "/api/v1";
const db = () => testEnv.DB;
const auditCount = async (action: string, entityId?: string | number) =>
  (await db().prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action = ?${entityId != null ? " AND entity_id = ?" : ""}`).bind(...(entityId != null ? [action, String(entityId)] : [action])).first<{ n: number }>())!.n;
const lockPeriod = (p: string) => db().prepare(`INSERT OR REPLACE INTO periods(period, locked_at, locked_by) VALUES (?, '2020-01-01T00:00:00Z', 1)`).bind(p).run();
const unlockPeriod = (p: string) => db().prepare(`DELETE FROM periods WHERE period = ?`).bind(p).run();
const future = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();

beforeAll(async () => {
  await seedBase();
  await seedProducts();
  await mkSupplier(9601, "NCC ghi lô");
  // 9601: liên kết NCC 9601, có 2 lô (lô NCC khác mới hơn) → giá lần trước lấy lô của NCC 9601
  await mkProduct(9601, { supplierId: 9601 });
  await mkProduct(9602, {});
  await db().batch([
    db().prepare(`INSERT INTO suppliers(id, code, name) VALUES (9602,'NCC9602','NCC khác')`),
    db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, supplier_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES
      (96011,'LOT-GL-1',9601,1,9601,'2026-01-01T00:00:00Z',?1,31000,10000,10000),
      (96012,'LOT-GL-2',9601,1,9602,'2026-06-01T00:00:00Z',?1,45000,10000,10000),
      (96021,'LOT-GL-3',9602,1,NULL,'2026-06-01T00:00:00Z',?1,20000,10000,10000),
      (96022,'LOT-GL-4',9602,2,NULL,'2026-06-01T00:00:00Z',?1,20000,5000,5000)`).bind(future(10)),
  ]);
});

// ---------------------------------------------------------------- 1. PUT /stock-docs/:id/lines
describe("PUT /stock-docs/:id/lines — lưu nháp phiếu nhập một request", () => {
  const line = (productId: number, qty = 2, unitCost = 30000) => ({ productId, unit: "kg", qty, docQty: qty, unitCost });
  async function draft() {
    const d = await api("warehouse", "POST", `${V}/stock-docs`, { type: "receipt", locationId: 1, supplierId: 9601 });
    expect(d.status).toBe(201);
    return d.body.id as number;
  }

  it("thay toàn bộ dòng trong một batch, tính như thêm từng dòng, có audit", async () => {
    const id = await draft();
    const a = await api("warehouse", "POST", `${V}/stock-docs/${id}/lines`, line(9601, 1, 10000));
    expect(a.status).toBe(201);
    const lines = Array.from({ length: 30 }, (_, i) => line(i % 2 ? 9601 : 9602, i + 1, 1000 * (i + 1)));
    const r = await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.lines).toHaveLength(30);
    expect(r.body.lines[4]).toMatchObject({ productId: 9602, qtyMilli: 5000, docQtyMilli: 5000, unitCost: 5000, amount: 25000 });
    // cùng kết quả với POST từng dòng
    const one = await draft();
    await api("warehouse", "POST", `${V}/stock-docs/${one}/lines`, lines[4]);
    const ref = (await db().prepare(`SELECT qty_milli, doc_qty_milli, unit_cost, amount, discount FROM stock_doc_lines WHERE doc_id = ?`).bind(one).first<any>())!;
    const got = (await db().prepare(`SELECT qty_milli, doc_qty_milli, unit_cost, amount, discount FROM stock_doc_lines WHERE doc_id = ? ORDER BY id LIMIT 1 OFFSET 4`).bind(id).first<any>())!;
    expect(got).toEqual(ref);
    expect(await auditCount("stock_doc.lines_replace", id)).toBe(1);
    // rỗng: xoá hết dòng
    const e = await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [] });
    expect(e.status).toBe(200);
    expect(e.body.lines).toHaveLength(0);
  });

  it("nguyên tử: một dòng sai → 422, giữ nguyên dòng cũ", async () => {
    const id = await draft();
    await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9601), line(9602)] });
    const before = (await db().prepare(`SELECT id, product_id, qty_milli FROM stock_doc_lines WHERE doc_id = ? ORDER BY id`).bind(id).all()).results;
    const bad = await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9601, 5), line(999999)] });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("invalid_product");
    expect(bad.body.error.details).toEqual({ line: 2 });
    const disc = await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [{ ...line(9601, 1, 1000), discount: 5000 }] });
    expect(disc.status).toBe(422);
    expect(disc.body.error.code).toBe("discount_exceeds_line");
    const after = (await db().prepare(`SELECT id, product_id, qty_milli FROM stock_doc_lines WHERE doc_id = ? ORDER BY id`).bind(id).all()).results;
    expect(after).toEqual(before);
  });

  it("403 khi thiếu quyền; 409 khi phiếu không còn nháp; 422 với phiếu không phải nhập hàng", async () => {
    const id = await draft();
    expect((await api("cashier", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9601)] })).status).toBe(403);
    expect((await api("accountant", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9601)] })).status).toBe(403);
    await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9601)] });
    expect((await api("warehouse", "POST", `${V}/stock-docs/${id}/cancel`)).status).toBe(200);
    const r = await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9602)] });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("doc_not_draft");
    const w = await api("warehouse", "POST", `${V}/stock-docs`, { type: "waste", locationId: 1 });
    expect((await api("warehouse", "PUT", `${V}/stock-docs/${w.body.id}/lines`, { lines: [line(9601)] })).status).toBe(422);
  });

  it("ngày hoá đơn NCC rơi vào kỳ đã khoá → 423, không ghi gì", async () => {
    const id = await draft();
    await db().prepare(`UPDATE stock_docs SET invoice_date = '2020-02-10' WHERE id = ?`).bind(id).run();
    await lockPeriod("2020-02");
    try {
      const r = await api("warehouse", "PUT", `${V}/stock-docs/${id}/lines`, { lines: [line(9601)] });
      expect(r.status).toBe(423);
      expect(r.body.error.code).toBe("period_locked");
      expect((await db().prepare(`SELECT COUNT(*) n FROM stock_doc_lines WHERE doc_id = ?`).bind(id).first<any>()).n).toBe(0);
    } finally { await unlockPeriod("2020-02"); }
  });
});

// ---------------------------------------------------------------- 2. giá nhập lần trước theo NCC
describe("GET /purchasing/last-costs", () => {
  it("map productId → giá lô mới nhất, ưu tiên lô của NCC đó; khớp lastCost của /purchasing/suggestions", async () => {
    const r = await api("warehouse", "GET", `${V}/purchasing/last-costs?supplierId=9601`);
    expect(r.status).toBe(200);
    expect(r.body.prices["9601"]).toBe(31000);
    expect(r.body.prices["9602"]).toBeUndefined(); // không liên kết NCC 9601
    const s = await api("warehouse", "GET", `${V}/purchasing/suggestions?supplierId=9601`);
    for (const it of s.body.items) expect(r.body.prices[String(it.productId)] ?? null).toBe(it.lastCost);
  });

  it("chỉ vai trò xem được giá vốn", async () => {
    expect((await api("cashier", "GET", `${V}/purchasing/last-costs?supplierId=9601`)).status).toBe(403);
    expect((await api("online_staff", "GET", `${V}/purchasing/last-costs`)).status).toBe(403);
    expect((await api("accountant", "GET", `${V}/purchasing/last-costs`)).status).toBe(200);
  });
});

// ---------------------------------------------------------------- 3. /stock/lots?ids=
describe("GET /stock/lots?ids=", () => {
  it("chỉ trả đúng các lô yêu cầu (kể cả lô hết tồn khi includeEmpty=1), không lộ giá vốn cho thu ngân", async () => {
    await db().prepare(`INSERT OR IGNORE INTO lots(id, lot_code, product_id, location_id, received_at, unit_cost, qty_in_milli, qty_on_hand_milli) VALUES (96029,'LOT-GL-0',9602,1,'2026-01-01T00:00:00Z',1,1000,0)`).run();
    const r = await api("warehouse", "GET", `${V}/stock/lots?ids=96011,96021,96029&includeEmpty=1`);
    expect(r.status).toBe(200);
    expect(r.body.items.map((l: any) => l.id).sort()).toEqual([96011, 96021, 96029]);
    expect(r.body.items[0].unitCost).toBeDefined();
    const c = await api("cashier", "GET", `${V}/stock/lots?ids=96011`);
    expect(c.body.items).toHaveLength(1);
    expect(c.body.items[0].unitCost).toBeUndefined();
    expect((await api("warehouse", "GET", `${V}/stock/lots?ids=`)).body.items).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- 4a. cách ly nhiều lô
describe("POST /lots/bulk-quarantine", () => {
  async function lot(id: number, status = "active") {
    await db().prepare(`INSERT INTO lots(id, lot_code, product_id, location_id, received_at, expires_at, unit_cost, qty_in_milli, qty_on_hand_milli, status) VALUES (?,?,9602,1,'2026-01-01T00:00:00Z',?,20000,1000,1000,?)`).bind(id, `LOT-Q-${id}`, future(5), status).run();
    return id;
  }
  it("cách ly cả loạt trong một batch, mỗi lô một audit có lý do", async () => {
    const ids = [await lot(96101), await lot(96102), await lot(96103)];
    const r = await api("warehouse", "POST", `${V}/lots/bulk-quarantine`, { lotIds: ids, reason: "Dập nát cả lô" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.quarantined).toBe(3);
    const st = (await db().prepare(`SELECT status, quarantine_reason FROM lots WHERE id IN (96101,96102,96103)`).all<any>()).results;
    expect(st.every((x) => x.status === "quarantine" && x.quarantine_reason === "Dập nát cả lô")).toBe(true);
    for (const id of ids) expect(await auditCount("lot.quarantine", id)).toBe(1);
  });
  it("nguyên tử: một lô không còn hoạt động → 409, không lô nào bị cách ly", async () => {
    const ids = [await lot(96111), await lot(96112, "quarantine")];
    const r = await api("warehouse", "POST", `${V}/lots/bulk-quarantine`, { lotIds: ids, reason: "Thử nguyên tử" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("lot_not_active");
    expect((await db().prepare(`SELECT status FROM lots WHERE id = 96111`).first<any>()).status).toBe("active");
    expect(await auditCount("lot.quarantine", 96111)).toBe(0);
  });
  it("403 khi thiếu quyền; 422 khi thiếu lý do", async () => {
    const id = await lot(96121);
    expect((await api("cashier", "POST", `${V}/lots/bulk-quarantine`, { lotIds: [id], reason: "abc" })).status).toBe(403);
    expect((await api("accountant", "POST", `${V}/lots/bulk-quarantine`, { lotIds: [id], reason: "abc" })).status).toBe(403);
    expect((await api("warehouse", "POST", `${V}/lots/bulk-quarantine`, { lotIds: [id], reason: "x" })).status).toBe(422);
  });
});

// ---------------------------------------------------------------- 4b. phiếu huỷ nhiều lô
describe("POST /stock-docs/bulk-waste", () => {
  it("mỗi vị trí một phiếu huỷ nháp, dòng như POST từng dòng, có audit; chưa trừ kho", async () => {
    const r = await api("warehouse", "POST", `${V}/stock-docs/bulk-waste`, {
      note: "Lập từ tab Lô – HSD",
      lines: [{ lotId: 96021, qty: 2, unit: "kg", reason: "het_han" }, { lotId: 96022, qty: 1, unit: "kg", reason: "dap" }, { lotId: 96011, qty: 0.5, unit: "kg", reason: "dap" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.docs).toHaveLength(2);
    const byLoc = Object.fromEntries(r.body.docs.map((d: any) => [d.locationId, d]));
    expect(byLoc[1]).toMatchObject({ type: "waste", status: "draft", lineCount: 2, note: "Lập từ tab Lô – HSD" });
    expect(byLoc[2]).toMatchObject({ type: "waste", status: "draft", lineCount: 1 });
    const l = (await db().prepare(`SELECT * FROM stock_doc_lines WHERE doc_id = ? ORDER BY id`).bind(byLoc[1].id).all<any>()).results;
    expect(l[0]).toMatchObject({ lot_id: 96021, product_id: 9602, qty_milli: 2000, unit_cost: 20000, reason: "het_han" });
    for (const d of r.body.docs) expect(await auditCount("stock_doc.create", d.code)).toBe(1);
    expect((await db().prepare(`SELECT qty_on_hand_milli q FROM lots WHERE id = 96021`).first<any>()).q).toBe(10000);
    // ghi sổ vẫn qua luồng cũ
    const p = await api("manager", "POST", `${V}/stock-docs/${byLoc[2].id}/post`);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
  });
  it("nguyên tử: một lô không tồn tại → 422, không tạo phiếu nào", async () => {
    const n0 = (await db().prepare(`SELECT COUNT(*) n FROM stock_docs WHERE type = 'waste'`).first<any>()).n;
    const r = await api("warehouse", "POST", `${V}/stock-docs/bulk-waste`, { lines: [{ lotId: 96021, qty: 1, unit: "kg", reason: "dap" }, { lotId: 9_999_999, qty: 1, unit: "kg", reason: "dap" }] });
    expect(r.status).toBe(422);
    expect(r.body.error.details).toMatchObject({ line: 2 });
    expect((await db().prepare(`SELECT COUNT(*) n FROM stock_docs WHERE type = 'waste'`).first<any>()).n).toBe(n0);
  });
  it("403 khi thiếu quyền", async () => {
    expect((await api("cashier", "POST", `${V}/stock-docs/bulk-waste`, { lines: [{ lotId: 96021, qty: 1, unit: "kg", reason: "dap" }] })).status).toBe(403);
  });
});

// ---------------------------------------------------------------- 4c. đổi ngày giao hàng loạt
describe("POST /b2b/orders/bulk-delivery-date", () => {
  it("đổi ngày giao nhiều đơn trong một batch, mỗi đơn một audit b2b_order.update", async () => {
    const c = await newCustomer();
    const a = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 2 }]);
    const b = await newOrder(c.id, c.addresses[1].id, [{ productId: 941, unit: "kg", qty: 1 }]);
    const nd = new Date(Date.parse(`${tomorrow()}T00:00:00Z`) + 2 * 86400_000).toISOString().slice(0, 10);
    const r = await api("manager", "POST", `${V}/b2b/orders/bulk-delivery-date`, { orderIds: [a.id, b.id], deliveryDate: nd });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.updated).toHaveLength(2);
    for (const o of [a, b]) {
      expect((await db().prepare(`SELECT delivery_date d FROM orders WHERE id = ?`).bind(o.id).first<any>()).d).toBe(nd);
      expect(await auditCount("b2b_order.update", o.code)).toBe(1);
    }
  });
  it("nguyên tử: một đơn đã huỷ → 409 kèm mã đơn, không đổi đơn nào; ngày quá khứ → 422", async () => {
    const c = await newCustomer();
    const a = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 1 }]);
    const b = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 1 }]);
    expect((await api("manager", "POST", `${V}/b2b/orders/${b.id}/cancel`, { reason: "Khách huỷ" })).status).toBe(200);
    const before = (await db().prepare(`SELECT delivery_date d FROM orders WHERE id = ?`).bind(a.id).first<any>()).d;
    const r = await api("manager", "POST", `${V}/b2b/orders/bulk-delivery-date`, { orderIds: [a.id, b.id], deliveryDate: tomorrow() });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("order_not_editable");
    expect(r.body.error.details.orders[0].code).toBe(b.code);
    expect((await db().prepare(`SELECT delivery_date d FROM orders WHERE id = ?`).bind(a.id).first<any>()).d).toBe(before);
    expect((await api("manager", "POST", `${V}/b2b/orders/bulk-delivery-date`, { orderIds: [a.id], deliveryDate: "2020-01-01" })).status).toBe(422);
  });
  it("403 khi thiếu quyền", async () => {
    expect((await api("warehouse", "POST", `${V}/b2b/orders/bulk-delivery-date`, { orderIds: [1], deliveryDate: tomorrow() })).status).toBe(403);
    expect((await api("accountant", "POST", `${V}/b2b/orders/bulk-delivery-date`, { orderIds: [1], deliveryDate: tomorrow() })).status).toBe(403);
  });
});

// ---------------------------------------------------------------- 4d. phát hành HĐĐT hàng loạt
describe("POST /invoices/bulk-einvoice", () => {
  it("một request: xếp hàng từng hoá đơn, trả kết quả từng cái, hoá đơn lỗi không chặn cả loạt", async () => {
    const a = await insertInvoice();
    const b = await insertInvoice({ einvoice: "issued" });
    const c = await insertInvoice();
    const r = await api("accountant", "POST", `${V}/invoices/bulk-einvoice`, { invoiceIds: [a, b, c, 99_999_999] });
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ ok: 2, failed: 2 });
    const res = Object.fromEntries(r.body.results.map((x: any) => [x.id, x]));
    expect(res[a].ok).toBe(true);
    expect(res[b]).toMatchObject({ ok: false, error: { code: "already_issued" } });
    expect(res[99_999_999]).toMatchObject({ ok: false, error: { code: "invoice_not_found" } });
    for (const id of [a, c]) {
      const i = await db().prepare(`SELECT code, einvoice_status s FROM invoices WHERE id = ?`).bind(id).first<any>();
      expect(i.s).toBe("queued");
      expect((await db().prepare(`SELECT COUNT(*) n FROM integration_jobs WHERE ref_type='invoice' AND ref_id = ? AND type='einvoice.issue'`).bind(id).first<any>()).n).toBe(1);
      expect(await auditCount("invoice.einvoice_request", i.code)).toBe(1);
    }
    // gửi lại: job đang chờ không bị nhân đôi
    await api("accountant", "POST", `${V}/invoices/bulk-einvoice`, { invoiceIds: [a] });
    expect((await db().prepare(`SELECT COUNT(*) n FROM integration_jobs WHERE ref_type='invoice' AND ref_id = ? AND type='einvoice.issue'`).bind(a).first<any>()).n).toBe(1);
  });
  it("403 khi thiếu quyền phát hành", async () => {
    const a = await insertInvoice();
    expect((await api("warehouse", "POST", `${V}/invoices/bulk-einvoice`, { invoiceIds: [a] })).status).toBe(403);
    expect((await api("cashier", "POST", `${V}/invoices/bulk-einvoice`, { invoiceIds: [a] })).status).toBe(403);
  });
});

// ---------------------------------------------------------------- 4e. chiết khấu thanh toán sớm NCC
describe("POST /debts/adjustments/bulk", () => {
  let n = 0;
  async function bill(total: number) {
    const code = `CNP-GL-${++n}`;
    await db().prepare(`INSERT INTO supplier_bills(code, supplier_id, issue_date, due_date, total) VALUES (?,9601,'2026-11-01','2026-12-31',?)`).bind(code, total).run();
    return (await db().prepare(`SELECT id FROM supplier_bills WHERE code = ?`).bind(code).first<{ id: number }>())!.id;
  }
  const os = async (id: number) => (await db().prepare(`SELECT b.total - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x JOIN debt_adjustments d ON d.id = x.adjustment_id AND d.status='posted' WHERE x.bill_id = b.id),0) AS o FROM supplier_bills b WHERE b.id = ?`).bind(id).first<any>()).o;
  const body = (items: any[]) => ({ type: "discount", partnerType: "supplier", partnerId: 9601, reason: "Chiết khấu thanh toán sớm", items });

  it("mỗi hoá đơn một chứng từ DCN gắn đúng hoá đơn, một batch, có audit", async () => {
    const b1 = await bill(1_000_000), b2 = await bill(500_000);
    const r = await api("owner", "POST", `${V}/debts/adjustments/bulk`, body([{ billId: b1, amount: 20_000 }, { billId: b2, amount: 10_000 }]));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.posted).toBe(2);
    expect(await os(b1)).toBe(980_000);
    expect(await os(b2)).toBe(490_000);
    for (const a of r.body.adjustments) expect(await auditCount("debt.discount", a.code)).toBe(1);
  });
  it("vượt ngưỡng mà không có quyền duyệt → chờ duyệt như bản đơn lẻ", async () => {
    await db().prepare(`UPDATE settings SET value = '15000' WHERE key = 'approval.writeoff_vnd'`).run();
    try {
      const b1 = await bill(1_000_000), b2 = await bill(1_000_000);
      const r = await api("accountant", "POST", `${V}/debts/adjustments/bulk`, body([{ billId: b1, amount: 20_000 }, { billId: b2, amount: 10_000 }]));
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ posted: 1, pending: 1 });
      expect(await os(b1)).toBe(1_000_000);
      expect(await os(b2)).toBe(990_000);
    } finally { await db().prepare(`UPDATE settings SET value = '0' WHERE key = 'approval.writeoff_vnd'`).run(); }
  });
  it("nguyên tử: một dòng vượt số còn nợ → 422, không ghi dòng nào", async () => {
    const b1 = await bill(100_000), b2 = await bill(100_000);
    const n0 = (await db().prepare(`SELECT COUNT(*) n FROM debt_adjustments`).first<any>()).n;
    const r = await api("owner", "POST", `${V}/debts/adjustments/bulk`, body([{ billId: b1, amount: 1_000 }, { billId: b2, amount: 200_000 }]));
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("adjustment_exceeds_outstanding");
    expect((await db().prepare(`SELECT COUNT(*) n FROM debt_adjustments`).first<any>()).n).toBe(n0);
    expect(await os(b1)).toBe(100_000);
  });
  it("assertStmt trong batch: còn nợ đổi giữa lúc kiểm và lúc ghi → 409, không ghi gì", async () => {
    const b1 = await bill(100_000);
    const { assertStmt } = await import("../src/worker/services/guard");
    const { BILL_OUTSTANDING_SQL } = await import("../src/worker/services/debt");
    const g = assertStmt(db(), "debt.adjust_bulk", `SELECT ${BILL_OUTSTANDING_SQL} >= ? FROM supplier_bills b WHERE b.id = ?`, [100_001, b1]);
    await expect(db().batch([g, db().prepare(`INSERT INTO debt_adjustments(code, type, partner_type, partner_id, amount, status, reason) VALUES ('DCN-GL-X','discount','supplier',9601,1,'posted','x')`)])).rejects.toThrow(/state_changed/);
    expect(await db().prepare(`SELECT 1 FROM debt_adjustments WHERE code = 'DCN-GL-X'`).first()).toBeNull();
  });
  it("403 khi thiếu quyền; kỳ hiện tại đã khoá → 423", async () => {
    const b1 = await bill(100_000);
    expect((await api("warehouse", "POST", `${V}/debts/adjustments/bulk`, body([{ billId: b1, amount: 1_000 }]))).status).toBe(403);
    const p = vnPeriod();
    await lockPeriod(p);
    try {
      const r = await api("owner", "POST", `${V}/debts/adjustments/bulk`, body([{ billId: b1, amount: 1_000 }]));
      expect(r.status).toBe(423);
      expect(await os(b1)).toBe(100_000);
    } finally { await unlockPeriod(p); }
  });
});

// ---------------------------------------------------------------- 4f. nhận hàng PO + phiếu báo giao trong cùng batch
describe("POST /purchase-orders/:id/receive với deliveryCodes", () => {
  async function confirmedPo(pid: number) {
    await mkSupplier(pid, `NCC PO ghi lô ${pid}`);
    await mkProduct(pid, { supplierId: pid });
    const sent = await mkSentPo(pid, [{ productId: pid, qty: 5 }]);
    const conf = await api("manager", "POST", `${V}/purchase-orders/${sent.id}/supplier-response`, { action: "confirm", version: sent.version });
    expect(conf.status, JSON.stringify(conf.body)).toBe(200);
    await db().batch([
      db().prepare(`INSERT INTO po_deliveries(code, po_id, supplier_id, eta) VALUES (?,?,?,?)`).bind(`GH-${pid}-1`, sent.id, pid, future(0)),
      db().prepare(`INSERT INTO po_deliveries(code, po_id, supplier_id, eta, status) VALUES (?,?,?,?,'cancelled')`).bind(`GH-${pid}-2`, sent.id, pid, future(0)),
    ]);
    return conf.body;
  }
  it("đánh dấu phiếu báo giao 'đã nhận' ngay trong batch nhận hàng (có audit), bỏ qua phiếu đã xử lý", async () => {
    const po = await confirmedPo(9611);
    const r = await api("warehouse", "POST", `${V}/purchase-orders/${po.id}/receive`, { version: po.version, lines: [{ poLineId: po.lines[0].id, qtyMilli: 5000 }], deliveryCodes: ["GH-9611-1", "GH-9611-2", "GH-KHAC"] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const st = Object.fromEntries((await db().prepare(`SELECT code, status FROM po_deliveries WHERE po_id = ?`).bind(po.id).all<any>()).results.map((x) => [x.code, x.status]));
    expect(st).toEqual({ "GH-9611-1": "received", "GH-9611-2": "cancelled" });
    expect(await auditCount("po_delivery.received", "GH-9611-1")).toBe(1);
  });
  it("kỳ đã khoá → 423, phiếu báo giao vẫn 'announced'; 403 khi thiếu quyền", async () => {
    const po = await confirmedPo(9612);
    const body = { version: po.version, lines: [{ poLineId: po.lines[0].id, qtyMilli: 5000 }], deliveryCodes: ["GH-9612-1"] };
    expect((await api("accountant", "POST", `${V}/purchase-orders/${po.id}/receive`, body)).status).toBe(403);
    const p = vnPeriod();
    await lockPeriod(p);
    try {
      expect((await api("warehouse", "POST", `${V}/purchase-orders/${po.id}/receive`, body)).status).toBe(423);
    } finally { await unlockPeriod(p); }
    expect((await db().prepare(`SELECT status FROM po_deliveries WHERE code = 'GH-9612-1'`).first<any>()).status).toBe("announced");
  });
});
