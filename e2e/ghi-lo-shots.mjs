// Ghi theo lô (PR C): đo số request (lưu nháp phiếu nhập 30 dòng, đếm 100 lô ở phiếu kiểm kê) + ảnh 1440 / 390 các màn đổi giao diện.
// Chạy: BASE=http://localhost:8861 [SHOTS=0] [MEASURE_ONLY=1] node e2e/ghi-lo-shots.mjs   (DB mới dựng bằng scripts/e2e-db.sh)
// Cùng script chạy được trên bản cũ (chỉ đo, MEASURE_ONLY=1) để so trước / sau.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8861";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const ONLY = process.env.MEASURE_ONLY === "1";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const ok = (t) => console.log("  ✓ " + t);
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const assert = (c, m) => { if (!c) { fail("ASSERT: " + m); throw new Error(m); } ok(m); };

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const opts = (w, h) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", ...(w < 600 ? { isMobile: true, hasTouch: true } : {}) });
async function session(w, h) {
  const ctx = await browser.newContext(opts(w, h));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => fail(`pageerror: ${e.message}`));
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const { ctx, page } = await session(1440, 900);
const api = async (method, path, body) => {
  const r = await ctx.request.fetch(BASE + "/api/v1" + path, { method, headers: { "X-Requested-With": "hm-erp", "content-type": "application/json" }, data: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status(), body: t ? JSON.parse(t) : null };
};
const must = async (method, path, body) => { const r = await api(method, path, body); if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const go = async (p, path) => { await p.goto(BASE + path); await p.locator("#main").waitFor(); };

/** Đếm request /api/ của một trang trong lúc chạy fn. */
async function countRequests(p, fn) {
  const seen = [];
  let inflight = 0;
  const onReq = (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/")) { seen.push(`${r.method()} ${u.pathname}`); inflight++; } };
  const onDone = (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) inflight--; };
  p.on("request", onReq); p.on("requestfinished", onDone); p.on("requestfailed", onDone);
  const idle = async () => { for (let i = 0; i < 200; i++) { if (inflight <= 0) { await p.waitForTimeout(250); if (inflight <= 0) return; } await p.waitForTimeout(50); } };
  try { await fn(idle); await idle(); } finally { p.off("request", onReq); p.off("requestfinished", onDone); p.off("requestfailed", onDone); }
  return seen;
}
const summary = (seen) => { const m = {}; for (const s of seen) { const k = s.replace(/\/\d+/g, "/:id"); m[k] = (m[k] ?? 0) + 1; } return m; };
const result = {};

try {
  // ---------------------------------------------------------------- dữ liệu
  const prods = (await must("GET", "/products?limit=200&active=1&kind=goods")).items.filter((p) => p.kind !== "service").slice(0, 30);
  assert(prods.length === 30, "có 30 mặt hàng để lập phiếu");
  const sup = await must("POST", "/suppliers", { name: `NCC ghi lô ${RUN}`, paymentTermsDays: 7 });
  const loc = (await must("GET", "/locations")).items.find((l) => l.sellable) ?? (await must("GET", "/locations")).items[0];

  // ---------------------------------------------------------------- 1. lưu nháp phiếu nhập 30 dòng
  console.log("\n[1] Nhập hàng: lưu nháp phiếu 30 dòng");
  const draft = await must("POST", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: sup.id });
  for (const [i, p] of prods.entries()) await must("POST", `/stock-docs/${draft.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: i + 1, docQty: i + 1, unitCost: 10000 + i * 500 });
  await go(page, "/nhap-hang");
  await page.getByText(draft.code).first().click();
  await page.getByRole("button", { name: "Sửa phiếu nháp" }).click();
  await page.getByText("Thông tin phiếu").first().waitFor();
  await page.getByText(/Tiền hàng \(30 dòng\)/).first().waitFor();
  await page.waitForTimeout(800);
  const saveReq = await countRequests(page, async () => {
    await page.getByRole("button", { name: "Lưu nháp" }).click();
    await page.locator(".toast").filter({ hasText: "Đã lưu nháp" }).first().waitFor();
  });
  result.saveDraft30 = { total: saveReq.length, by: summary(saveReq) };
  console.log("  request khi bấm Lưu nháp:", JSON.stringify(result.saveDraft30));
  const after = await must("GET", `/stock-docs/${draft.id}`);
  assert(after.lines.length === 30, "sau khi lưu nháp phiếu vẫn đủ 30 dòng");
  // thêm hàng: giá nhập lần trước
  const addReq = await countRequests(page, async (idle) => {
    for (const p of (await must("GET", "/products?limit=200&active=1&kind=goods")).items.filter((x) => x.kind !== "service").slice(30, 33)) {
      await page.getByPlaceholder(/Tìm hàng theo tên/).fill(p.name.slice(0, 12));
      await page.getByRole("option", { name: new RegExp(p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
      await idle();
    }
  });
  const pur = addReq.filter((s) => s.includes("/purchasing/"));
  result.addProducts3 = { purchasing: pur.length, by: summary(pur) };
  console.log("  request /purchasing/* khi thêm 3 hàng:", JSON.stringify(result.addProducts3));
  await page.getByRole("button", { name: "Đóng" }).first().click().catch(() => {});

  // ---------------------------------------------------------------- 2. kiểm kê 100 lô
  console.log("\n[2] Kiểm kê: đếm 100 lô");
  const rc = await must("POST", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: sup.id, supplierRef: `GL-${RUN}` });
  for (let i = 0; i < 100; i++) { const p = prods[i % 30]; await must("POST", `/stock-docs/${rc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 5 + (i % 7), unitCost: 12000 }); }
  await must("POST", `/stock-docs/${rc.id}/post`);
  const rcLines = (await must("GET", `/stock-docs/${rc.id}`)).lines;
  const lots = rcLines.map((l) => l.lotId);
  assert(lots.length === 100 && lots.every(Boolean), "100 lô mới từ phiếu nhập");
  const kk = await must("POST", "/stock-docs", { type: "count", locationId: loc.id, note: `Kiểm kê ghi lô ${RUN}` });
  for (const l of rcLines) await must("POST", `/stock-docs/${kk.id}/lines`, { lotId: l.lotId, countedQty: 5, unit: l.unit });
  const kkDoc = await must("GET", `/stock-docs/${kk.id}`);
  assert(kkDoc.lines.length === 100, "phiếu kiểm kê có 100 dòng");
  const countReq = await countRequests(page, async (idle) => {
    await go(page, `/inventory?open=${kk.id}`);
    const inputs = page.getByRole("spinbutton", { name: /^Thực tế / });
    await inputs.first().waitFor();
    await idle();
    for (let i = 0; i < 100; i++) {
      const el = inputs.nth(i);
      await el.click();
      await el.fill(String(6 + (i % 3)));
      await el.press("Enter");
      await idle();
      if (!ONLY && i < 99 && i % 33 === 0) {
        const at = await page.evaluate(() => [...document.querySelectorAll(".kk-count input")].indexOf(document.activeElement));
        assert(at === i + 1, `Enter ở dòng ${i + 1} chuyển xuống ô đếm kế tiếp`);
      }
    }
  });
  result.count100 = { total: countReq.length, by: summary(countReq) };
  console.log("  request mở phiếu + đếm 100 lô:", JSON.stringify(result.count100));
  const kk2 = await must("GET", `/stock-docs/${kk.id}`);
  assert(kk2.lines.filter((l) => l.qtyMilli !== 5000).length === 100, "đủ 100 số đếm đã lưu trên server");
  if (!ONLY) {
    // giao diện cập nhật tại chỗ: ô thứ 50 hiện đúng số vừa ghi, chênh lệch đúng
    const v50 = await page.getByRole("spinbutton", { name: /^Thực tế / }).nth(49).inputValue();
    assert(Number(v50.replace(",", ".")) === 6 + (49 % 3), "ô đếm dòng 50 hiện đúng số vừa ghi (cập nhật tại chỗ)");
    if (SHOTS) {
      await page.evaluate(() => (document.activeElement)?.blur());
      await page.mouse.move(1000, 400);
      await page.mouse.wheel(0, -40000);
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(OUT, "ghi-lo-kiem-ke-1440.png") });
      await page.mouse.wheel(0, 40000);
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(OUT, "ghi-lo-kiem-ke-cuoi-1440.png") });
    }
    // F3 mở ô tìm / quét
    await page.keyboard.press("F3");
    await page.getByPlaceholder("Tìm hàng hoặc quét mã vạch").waitFor();
    ok("F3 mở ô tìm / quét hàng");
    // Ctrl+Enter: hỏi xác nhận (bấm Huỷ thì không ghi sổ)
    // hộp xác nhận trong app (thay window.confirm): đọc tiêu đề rồi bấm Huỷ
    await page.keyboard.press("Control+Enter");
    const cd = page.getByTestId("confirm-dialog");
    await cd.waitFor();
    const asked = await cd.innerText();
    await cd.getByRole("button", { name: "Huỷ" }).click();
    await page.waitForTimeout(800);
    assert(/Ghi sổ phiếu KK-/.test(asked), "Ctrl+Enter hỏi xác nhận ghi sổ");
    assert((await must("GET", `/stock-docs/${kk.id}`)).status === "draft", "bấm Huỷ ở hộp xác nhận thì phiếu vẫn nháp");
  }

  if (!ONLY && SHOTS) {
    console.log("\n[3] Ảnh thanh chọn nhiều / nút hàng loạt");
    // Lô – HSD: chọn 2 lô → thanh Lập phiếu huỷ / Cách ly / Khuyến mãi xả
    const soon = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const ex = await must("POST", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: sup.id, supplierRef: `GL-HSD-${RUN}` });
    for (const p of prods.slice(0, 5)) await must("POST", `/stock-docs/${ex.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 4, unitCost: 15000, expiresAt: soon });
    await must("POST", `/stock-docs/${ex.id}/post`);
    await go(page, "/inventory?tab=expiry");
    await page.getByText(/HML\d+/).first().waitFor();
    const boxes = page.getByRole("row").getByRole("checkbox");
    await boxes.nth(1).check(); await boxes.nth(2).check();
    await page.getByText(/Đã chọn 2 lô/).waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, "ghi-lo-lo-hsd-chon-1440.png") });
    // Đơn sỉ + Hoá đơn: thanh thao tác hàng loạt (dựng 3 đơn sỉ, giao 2 đơn để có hoá đơn)
    const grp = (await must("GET", "/customer-groups")).items?.[0]?.id ?? 1;
    const cu = await must("POST", "/customers", { name: `Khách sỉ ghi lô ${RUN}`, type: "b2b", customerGroupId: grp, creditLimit: 500_000_000, paymentTermsDays: 15, contacts: [{ name: "Chị Lan", phone: "0901234567", isReceiver: true }], addresses: [{ label: "CN Quận 1", address: "12 Lê Lợi", isDefault: true }] });
    const tmr = new Date(Date.now() + 7 * 3600_000 + 86400_000).toISOString().slice(0, 10);
    const ords = [];
    for (let i = 0; i < 3; i++) ords.push(await must("POST", "/b2b/orders", { customerId: cu.id, addressId: cu.addresses[0].id, deliveryDate: tmr, clientUuid: `gl-${RUN}-${i}`, lines: [{ productId: prods[i].id, unit: prods[i].baseUnit, qty: 2 + i }] }));
    for (const o of ords.slice(0, 2)) {
      const d = await must("GET", `/b2b/orders/${o.id}`);
      const pk = await must("POST", `/b2b/orders/${o.id}/pick`);
      await must("POST", `/deliveries/${pk.deliveryId}/ready`, { reason: "soạn đủ" });
      await must("POST", `/deliveries/${pk.deliveryId}/ship`, { shipper: "Anh Ba" });
      await must("POST", `/deliveries/${pk.deliveryId}/confirm`, { receiverName: "Chị Lan", lines: d.lines.map((l) => ({ orderLineId: l.id, deliveredQty: l.qty ?? l.qtyMilli / 1000 })) });
    }
    await go(page, "/b2b-orders");
    await page.getByText(ords[0].code).first().waitFor();
    const ob = page.getByRole("row").getByRole("checkbox");
    await ob.nth(1).check(); await ob.nth(2).check(); await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, "ghi-lo-don-si-chon-1440.png") });
    await go(page, "/invoices");
    await page.getByRole("row").nth(2).waitFor();
    const ib = page.getByRole("row").getByRole("checkbox");
    await ib.nth(1).check(); await ib.nth(2).check(); await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Phát hành HĐĐT hàng loạt" }).waitFor();
    await page.screenshot({ path: join(OUT, "ghi-lo-hoa-don-chon-1440.png") });
    const einv = await countRequests(page, async () => {
      await page.getByRole("button", { name: "Phát hành HĐĐT hàng loạt" }).click();
      await page.locator(".toast").filter({ hasText: /Đã xếp hàng phát hành 2\/2/ }).first().waitFor();
    });
    assert(einv.filter((x) => x.startsWith("POST")).length === 1, "phát hành 2 HĐĐT: một request POST /invoices/bulk-einvoice");

    // 390px
    const m = await session(390, 844);
    await go(m.page, `/inventory?open=${kk.id}`);
    await m.page.getByRole("spinbutton", { name: /^Thực tế / }).first().waitFor();
    await m.page.waitForTimeout(500);
    await m.page.screenshot({ path: join(OUT, "ghi-lo-kiem-ke-390.png") });
    await go(m.page, "/inventory?tab=expiry");
    await m.page.getByText(/HML\d+/).first().waitFor();
    await m.page.getByRole("button", { name: "Chọn", exact: true }).click();
    await m.page.getByRole("checkbox", { name: /^Chọn lô / }).nth(0).check();
    await m.page.getByRole("checkbox", { name: /^Chọn lô / }).nth(1).check();
    await m.page.getByText(/Đã chọn 2 lô/).waitFor();
    await m.page.getByRole("region", { name: "Thao tác với các lô đã chọn" }).scrollIntoViewIfNeeded();
    await m.page.waitForTimeout(400);
    await m.page.screenshot({ path: join(OUT, "ghi-lo-lo-hsd-chon-390.png") });
    await m.ctx.close();
    ok("đã chụp ảnh 1440 / 390");
  }
} catch (e) {
  fail(String(e?.stack ?? e));
}
console.log("\nKẾT QUẢ ĐO:", JSON.stringify(result, null, 1));
await browser.close();
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nOK");
