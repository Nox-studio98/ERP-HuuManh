// Làm mới & giảm tải (PR D): đo số request màn Thu chi + thời gian / số request danh sách NCC; ảnh 1440 / 390:
// Soạn & giao (chọn nhiều đơn, hộp xác nhận), Tài chính, danh sách NCC.
// Chạy: BASE=http://localhost:8871 [SHOTS=0] [MEASURE_ONLY=1] node e2e/lam-moi-shots.mjs   (DB mới dựng bằng scripts/e2e-db.sh)
// MEASURE_ONLY=1 chạy được trên bản cũ để so trước / sau.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8871";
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

try {
  // ---------------------------------------------------------------- dữ liệu: 50 NCC có công nợ, 3 quỹ thật, 6 đơn sỉ chờ soạn
  const prods = (await must("GET", "/products?limit=200&active=1&kind=goods")).items.filter((p) => p.kind !== "service").slice(0, 8);
  const loc = (await must("GET", "/locations")).items.find((l) => l.sellable) ?? (await must("GET", "/locations")).items[0];
  const sups = [];
  for (let i = 0; i < 50; i++) sups.push(await must("POST", "/suppliers", { name: `Nhà vườn ${String(i + 1).padStart(2, "0")} · ${RUN}`, paymentTermsDays: 3 + (i % 10) }));
  for (const [i, s] of sups.slice(0, 12).entries()) {
    const doc = await must("POST", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: s.id, supplierRef: `LM-${RUN}-${i}` });
    for (const p of prods.slice(0, 3)) await must("POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 40 + i, unitCost: 15000 + i * 700, expiresAt: new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10) });
    await must("POST", `/stock-docs/${doc.id}/post`);
  }
  ok("50 NCC, 12 NCC có phiếu nhập ghi nợ");
  const funds = (await must("GET", "/funds")).items;
  const real = funds.filter((f) => f.active !== 0 && !["cod_clearing", "marketplace_clearing", "card_clearing"].includes(f.type));
  ok(`${real.length} quỹ thật / ${funds.length} quỹ`);
  // vài phiếu thu / chi để thẻ tổng quỹ có số (ảnh)
  const cats = (await must("GET", "/cash-categories")).items.filter((c) => c.pnlLine !== "transfer" && c.pnl_line !== "transfer" && c.code !== "LUONG");
  const cIn = cats.find((c) => c.direction === "in") ?? cats[0], cOut = cats.find((c) => c.direction === "out") ?? cats[0];
  for (const [i, [dir, amt, who]] of [["in", 2_500_000, "Thu tiền bán hàng sáng"], ["out", 850_000, "Mua thùng xốp"], ["in", 1_200_000, "Khách sỉ trả nợ"], ["out", 300_000, "Tiền xăng giao hàng"]].entries())
    await must("POST", "/vouchers", { direction: dir, fundId: real[i % real.length].id, categoryId: (dir === "in" ? cIn : cOut).id, amount: amt, counterparty: who });

  // ---------------------------------------------------------------- đo: danh sách NCC (100 dòng/trang) + màn Thu chi
  const timeIt = async (path) => { const ts = []; for (let i = 0; i < 5; i++) { const t0 = Date.now(); await must("GET", path); ts.push(Date.now() - t0); } ts.sort((a, b) => a - b); return ts[2]; };
  const supMs = await timeIt("/suppliers-board?limit=50");
  console.log(`[đo] GET /suppliers-board?limit=50: trung vị ${supMs} ms`);
  const supSeen = await countRequests(page, async () => { await go(page, "/suppliers"); await page.getByText(sups[0].name).first().waitFor(); });
  console.log("[đo] mở danh sách NCC:", JSON.stringify(summary(supSeen)));
  const finSeen = await countRequests(page, async () => { await go(page, "/finance"); await page.getByText("Quỹ đầu kỳ").first().waitFor(); });
  const fs = summary(finSeen);
  console.log(`[đo] mở Thu chi: ${finSeen.length} request API`, JSON.stringify(fs));
  if (ONLY) { await browser.close(); process.exit(0); }
  assert(!Object.keys(fs).some((k) => k.includes("/ledger")), "Thu chi không còn tải sổ chi tiết từng quỹ");
  assert(fs["GET /api/v1/funds/totals"] === 1, "Thu chi gọi /funds/totals đúng 1 lần");

  // ---------------------------------------------------------------- đơn sỉ chờ soạn
  const grp = (await must("GET", "/customer-groups")).items?.[0]?.id ?? 1;
  const tmr = new Date(Date.now() + 7 * 3600_000 + 86400_000).toISOString().slice(0, 10);
  const doc = await must("POST", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: sups[0].id, supplierRef: `LM-${RUN}-stock` });
  for (const p of prods) await must("POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 300, unitCost: 15000, expiresAt: new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10) });
  await must("POST", `/stock-docs/${doc.id}/post`);
  const names = ["Nhà hàng Bếp Quê", "Quán Cơm Bà Tư", "Bếp ăn Trường Hoa Mai", "Khách sạn Sông Hàn"];
  const ords = [];
  for (const [k, n] of names.entries()) {
    const cu = await must("POST", "/customers", { name: `${n} ${RUN}`, type: "b2b", customerGroupId: grp, creditLimit: 500_000_000, paymentTermsDays: 15, contacts: [{ name: "Chị Lan", phone: `09012345${10 + k}`, isReceiver: true }], addresses: [{ label: ["CN Quận 1", "Hải Châu", "Cơ sở 2", "Sơn Trà"][k], address: "12 Lê Lợi", isDefault: true }] });
    for (let j = 0; j < (k < 2 ? 2 : 1); j++) ords.push(await must("POST", "/b2b/orders", { customerId: cu.id, addressId: cu.addresses[0].id, deliveryDate: tmr, deliveryWindow: j ? "12:00-17:00" : "06:00-08:00", clientUuid: `lm-${RUN}-${k}-${j}`, lines: prods.slice(k, k + 3).map((p) => ({ productId: p.id, unit: p.baseUnit, qty: 3 + k + j })) }));
  }
  // 1 đơn đang soạn để cột giữa có dữ liệu
  const pk = await must("POST", `/b2b/orders/${ords[ords.length - 1].id}/pick`);
  ok(`${ords.length} đơn sỉ (1 đang soạn ${pk.code ?? pk.deliveryId})`);

  // ---------------------------------------------------------------- Soạn & giao 1440: chọn nhiều, hộp xác nhận, tạo phiếu
  await go(page, `/deliveries?date=${tmr}`);
  await page.getByText(ords[0].code).first().waitFor();
  // bấm "Mở phiếu" của đơn đang soạn: mở thẳng phiếu, không GET chi tiết đơn
  const openSeen = await countRequests(page, async () => { await page.getByText(ords[ords.length - 1].code).first().click(); await page.waitForURL(/\/deliveries\/\d+$/); await page.getByTestId("pick-list").waitFor(); });
  // trước: GET đơn để tìm phiếu + GET đơn ở màn phiếu (in) = 2; nay chỉ còn lệnh của màn phiếu
  assert(openSeen.filter((s) => /\/b2b\/orders\/\d+$/.test(s)).length <= 1, `mở phiếu đang soạn không cần GET chi tiết đơn để tìm phiếu (${JSON.stringify(summary(openSeen))})`);
  await go(page, `/deliveries?date=${tmr}`);
  await page.getByText(ords[0].code).first().waitFor();
  for (const o of ords.slice(0, 3)) await page.getByRole("checkbox", { name: `Chọn đơn ${o.code}` }).check();
  await page.getByRole("button", { name: /Soạn các đơn đã chọn \(3\)/ }).waitFor();
  await page.waitForTimeout(300);
  if (SHOTS) await page.screenshot({ path: join(OUT, "lam-moi-soan-giao-chon-1440.png") });
  await page.getByRole("button", { name: /Soạn các đơn đã chọn/ }).click();
  await page.getByRole("heading", { name: "Soạn 3 đơn đã chọn?" }).waitFor();
  await page.waitForTimeout(300);
  if (SHOTS) await page.screenshot({ path: join(OUT, "lam-moi-soan-giao-xac-nhan-1440.png") });
  const batchSeen = await countRequests(page, async () => { await page.getByRole("button", { name: "Tạo 3 phiếu soạn" }).click(); await page.getByText("Đã tạo 3 phiếu soạn").first().waitFor(); });
  assert(batchSeen.filter((s) => s.includes("pick-batch")).length === 1, "tạo 3 phiếu soạn bằng 1 request");
  for (const o of ords.slice(0, 3)) assert((await must("GET", `/b2b/orders/${o.id}`)).status === "preparing", `${o.code} → đang soạn`);
  // tab ẩn rồi hiện lại → tự làm mới
  const visSeen = await countRequests(page, async () => {
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  });
  assert(visSeen.filter((s) => s.endsWith("/b2b/orders")).length === 3, "tab hiện lại → làm mới 3 cột");
  await page.waitForTimeout(300);
  if (SHOTS) await page.screenshot({ path: join(OUT, "lam-moi-soan-giao-sau-1440.png") });

  // ---------------------------------------------------------------- 390
  const m = await session(390, 844);
  await go(m.page, `/deliveries?date=${tmr}`);
  await m.page.getByText(ords[3].code).first().waitFor();
  await m.page.getByRole("checkbox", { name: `Chọn đơn ${ords[3].code}` }).check();
  await m.page.getByRole("checkbox", { name: `Chọn đơn ${ords[4].code}` }).check();
  await m.page.waitForTimeout(300);
  if (SHOTS) await m.page.screenshot({ path: join(OUT, "lam-moi-soan-giao-chon-390.png") });
  await m.page.getByRole("button", { name: /Soạn các đơn đã chọn/ }).click();
  await m.page.getByRole("heading", { name: "Soạn 2 đơn đã chọn?" }).waitFor();
  await m.page.waitForTimeout(500);
  if (SHOTS) await m.page.screenshot({ path: join(OUT, "lam-moi-soan-giao-xac-nhan-390.png") });
  await m.page.getByRole("button", { name: "Bỏ qua" }).click();

  // ---------------------------------------------------------------- Tài chính + NCC
  await go(page, "/finance");
  await page.getByText("Quỹ đầu kỳ").first().waitFor();
  await page.waitForTimeout(600);
  if (SHOTS) await page.screenshot({ path: join(OUT, "lam-moi-tai-chinh-1440.png") });
  await go(m.page, "/finance");
  await m.page.getByText(/^Đầu kỳ/).first().waitFor();
  await m.page.waitForTimeout(600);
  if (SHOTS) await m.page.screenshot({ path: join(OUT, "lam-moi-tai-chinh-390.png") });
  await go(page, "/suppliers");
  await page.getByText(sups[0].name).first().waitFor();
  await page.waitForTimeout(600);
  if (SHOTS) await page.screenshot({ path: join(OUT, "lam-moi-ncc-1440.png") });
  await go(m.page, "/suppliers");
  await m.page.getByText(sups[0].name).first().waitFor();
  await m.page.waitForTimeout(600);
  if (SHOTS) await m.page.screenshot({ path: join(OUT, "lam-moi-ncc-390.png") });

  // ---------------------------------------------------------------- tab Tổng quỹ (query đổi, màn không dựng lại) → đúng nội dung
  await go(page, "/finance");
  await page.locator(".tb-tabs, .set-tabs").getByText("Tổng quỹ", { exact: true }).first().click();
  await page.waitForURL(/view=tong-quy/);
  await page.getByText("Số dư từng quỹ và thu chi tháng này").first().waitFor();
  ok("tab Tổng quỹ đổi đúng màn khi chỉ đổi query");
  await page.locator(".tb-tabs, .set-tabs").getByText("Tiền mặt", { exact: true }).first().click();
  await page.getByText("Quỹ đầu kỳ").first().waitFor();
  ok("quay lại Thu chi đúng màn");
} catch (e) {
  fail(String(e?.stack ?? e));
}
await browser.close();
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong.");
