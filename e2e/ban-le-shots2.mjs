// Ảnh nhóm Bán lẻ, phần POS: Bán thường, Cân ký, Giảm giá %, Thanh toán, QR nhận thiếu, PIN duyệt, Thu/chi két + màn điện thoại P1–P6.
//   AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-bl2 9629
//   BASE=http://localhost:9629 PERSIST=.wrangler/e-bl2 OUT=/đường/dẫn node e2e/ban-le-shots2.mjs
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9629";
const PERSIST = process.env.PERSIST ?? ".wrangler/e-bl2";
const OUT = process.env.OUT ?? "docs/screenshots/ban-le";
const OWNER = { u: "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const PW = "MatKhau-Moi-2026";
mkdirSync(OUT, { recursive: true });
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const send = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return r.json(); };
async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u); await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click(); await page.locator("#main").waitFor();
}
async function session(opts, u, p) { const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.setDefaultTimeout(10000); await login(page, u, p); return { ctx, page }; }
const snap = async (page, name) => { await page.waitForTimeout(700); await page.screenshot({ path: join(OUT, name) }); console.log("  ảnh", name); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
const tryDo = async (what, fn) => { try { await fn(); } catch (e) { console.log("  (bỏ qua)", what, String(e.message).split("\n")[0]); } };

// ---------- chuẩn bị
const o = await session(desktop, OWNER.u, OWNER.p);
const prods = (await send(o.ctx, "GET", "/pos/products?limit=8")).items;
const doc = await send(o.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1 });
const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
for (const p of prods) await send(o.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 300, unitCost: Math.max(1000, Math.round((p.price ?? 100000) * 0.6)), expiresAt: exp }).catch(() => {});
await send(o.ctx, "POST", `/stock-docs/${doc.id}/post`);
await send(o.ctx, "PUT", "/settings", { settings: { "pos.tare_enabled": 1, "sepay.enabled": 1, "payment.bank_account": "0123456789", "payment.bank_account_name": "HUU MANH", "payment.bank_bin": "970436" } }).catch((e) => console.log("settings", e.message));
await send(o.ctx, "PUT", "/approval-pin", { pin: "246810", password: OWNER.p });
const mk = async (u, name) => { await send(o.ctx, "POST", "/users", { username: u, fullName: name, role: "cashier", tempPassword: PW }); const c = await browser.newContext(); const r = await c.request.post(BASE + "/api/auth/login", { headers: hdr, data: { username: u, password: PW } }); await c.request.post(BASE + "/api/auth/change-password", { headers: hdr, data: { current: PW, next: PW + "x" } }).catch(() => {}); await c.close(); return PW + "x"; };
const pw1 = await mk("thungan1", "Thu ngân Lan"), pw2 = await mk("thungan2", "Thu ngân Hải");

// ---------- P6 mở ca (điện thoại, chưa mở ca)
const m2 = await session(mobile, "thungan2", pw2);
await go(m2.page, "/pos"); await snap(m2.page, "ban-le-p6-mo-ca-390.png");
await m2.page.getByLabel("Tiền đầu ca (₫)").fill("500000").catch(() => {});
await m2.page.getByRole("button", { name: "Mở ca", exact: true }).click().catch(() => {});
// ---------- desktop thu ngân 1
const d = await session(desktop, "thungan1", pw1);
await go(d.page, "/pos"); await snap(d.page, "ban-le-mo-ca-1440.png");
await d.page.getByLabel("Tiền đầu ca (₫)").fill("500000"); await d.page.getByRole("button", { name: "Mở ca", exact: true }).click();
await d.page.getByLabel("Tìm sản phẩm").waitFor();
const first = prods[0];
await tryDo("bán thường", async () => { await d.page.getByRole("tab", { name: "Bán thường" }).click(); await snap(d.page, "ban-le-ban-thuong-1440.png"); await d.page.getByRole("tab", { name: "Bán nhanh" }).click(); });
await tryDo("thêm hàng", async () => { await d.page.getByRole("button", { name: `Thêm ${first.name}`, exact: true }).click(); await d.page.getByRole("dialog").getByRole("button", { name: /Thêm vào giỏ|Thêm/ }).first().click().catch(() => {}); });
await d.page.waitForTimeout(500);
await snap(d.page, "ban-le-ban-nhanh-co-gio-1440.png");
await tryDo("cân ký", async () => { await d.page.getByTestId("pos-weigh").first().click(); await d.page.getByRole("button", { name: "1,5 kg" }).first().click().catch(() => {}); await snap(d.page, "ban-le-can-ky-1440.png"); await d.page.keyboard.press("Escape"); });
await tryDo("giảm %", async () => { await d.page.getByTestId("pos-disc-pct").first().click(); await d.page.getByRole("dialog").getByLabel("Phần trăm giảm").fill("20"); await d.page.keyboard.press("Tab"); await snap(d.page, "ban-le-khuyen-mai-giam-gia-1440.png"); await d.page.getByRole("dialog").getByRole("button", { name: /Áp dụng/ }).click(); });
await tryDo("thanh toán", async () => { await d.page.getByRole("button", { name: /^Thanh toán/ }).click(); await snap(d.page, "ban-le-thanh-toan-1440.png"); });
await tryDo("QR thiếu", async () => {
  await d.page.getByRole("radio", { name: "QR" }).click();
  await d.page.getByRole("button", { name: /Hiện mã VietQR/ }).click();
  await d.page.getByTestId("pos-qr-wait").waitFor();
  execSync(`npx wrangler d1 execute DB --local --persist-to ${PERSIST} --command "UPDATE pos_qr_requests SET received_amount = 70000 WHERE id = (SELECT MAX(id) FROM pos_qr_requests)"`, { stdio: "ignore" });
  await d.page.getByTestId("pos-qr-partial").waitFor({ timeout: 15000 });
  await snap(d.page, "ban-le-qr-thieu-1440.png");
  await d.page.getByRole("radio", { name: "Tiền mặt" }).click();
});
await tryDo("PIN duyệt", async () => { await d.page.getByRole("button", { name: /Hoàn tất/ }).click(); await d.page.getByTestId("pin-approval").waitFor(); await snap(d.page, "ban-le-pin-duyet-1440.png"); });
await tryDo("thu chi két", async () => { await go(d.page, "/shift-close"); await d.page.getByRole("button", { name: "Thu / chi két trong ca" }).click(); await snap(d.page, "ban-le-thu-chi-ket-1440.png"); });
await tryDo("tìm nâng cao", async () => { await go(d.page, "/orders"); await d.page.getByRole("button", { name: "Tìm nâng cao" }).click(); await snap(d.page, "ban-le-hoa-don-tim-nang-cao-1440.png"); });
// ---------- mobile P1–P5 (thu ngân 2)
await tryDo("P1", async () => { await go(m2.page, "/pos"); await m2.page.getByTestId("pos-multi").check(); await m2.page.getByRole("button", { name: /^Chọn / }).nth(0).click(); await m2.page.getByRole("button", { name: /^Chọn / }).nth(1).click(); await snap(m2.page, "ban-le-p1-chon-nhieu-390.png"); await m2.page.getByTestId("pos-multi-done").click(); await snap(m2.page, "ban-le-p2-gio-hang-390.png"); });
await tryDo("P3", async () => { await m2.page.getByRole("button", { name: /^Thanh toán/ }).click(); await snap(m2.page, "ban-le-p3-thanh-toan-390.png"); await m2.page.keyboard.press("Escape"); });
await tryDo("P4/P5", async () => {
  await send(m2.ctx, "POST", "/pos/orders", { clientUuid: "p4-" + Date.now(), lines: [{ productId: first.id, unit: first.baseUnit, qty: 1 }], payments: [{ method: "cash", amount: 1_000_000 }] });
  await go(m2.page, "/orders"); await snap(m2.page, "ban-le-p4-ds-hoa-don-390.png");
  await m2.page.locator(".dt-card").first().click(); await snap(m2.page, "ban-le-p5-chi-tiet-390.png");
});
await tryDo("thu chi mobile", async () => { await go(m2.page, "/shift-close"); await m2.page.getByRole("button", { name: "Thu / chi két trong ca" }).click(); await snap(m2.page, "ban-le-thu-chi-ket-390.png"); });
await tryDo("QR thiếu mobile", async () => {});
await browser.close();
