// Ảnh màn điện thoại nhóm Bán lẻ (P2 giỏ, P4 danh sách hoá đơn, P5 chi tiết + chia sẻ, P6 mở/đóng ca) + thanh toán có Ví điện tử + PIN duyệt.
//   npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/bl-m1 9621
//   BASE=http://localhost:9621 PERSIST=.wrangler/bl-m1 OUT=/đường/dẫn node e2e/ban-le-mobile-shots.mjs
// Lần đầu trên DB mới thêm SETUP=1 (nhập tồn kho, PIN, cài đặt). ONLY=p2,pay,pin,p4,p5,p6,pay1440 chọn phần cần chụp. Ảnh 390×844 (DPR 2), riêng thanh toán Ví điện tử thêm 1440×900.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9621";
const OUT = process.env.OUT ?? "docs/screenshots/ban-le";
const ONLY = (process.env.ONLY ?? "p2,pay,pin,p4,p5,p6,pay1440").split(",");
const OWNER = { u: "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const PW = "MatKhau-Moi-2026";
mkdirSync(OUT, { recursive: true });
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const browser = await chromium.launch();
const base = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const desktop = { ...base, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const mobile = { ...base, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const send = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return r.json(); };
async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u); await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click(); await page.locator("#main").waitFor();
}
async function session(opts, u, p) { const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.setDefaultTimeout(10000); await login(page, u, p); return { ctx, page }; }
const snap = async (page, name) => { await page.waitForTimeout(700); await page.screenshot({ path: join(OUT, name + ".png") }); console.log("  ảnh", name); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
let cur = null;
const tryDo = async (what, fn) => { try { await fn(); } catch (e) { console.log("  (lỗi)", what, String(e.message).split("\n")[0]); if (cur) await cur.screenshot({ path: join(OUT, "loi-" + what.replace(/\W+/g, "-") + ".png") }).catch(() => {}); } };
const esc = (page) => page.keyboard.press("Escape");

// ---------- chuẩn bị (tài khoản chủ qua API): tồn kho, cài đặt, PIN, thu ngân
const o = await session(desktop, OWNER.u, OWNER.p);
const have = await send(o.ctx, "GET", "/stock/lots?productId=1").catch(() => null);
if (process.env.SETUP === "1") {
  const doc = await send(o.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1 });
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  for (const [productId, unit, qty, unitCost] of [[1, "kg", 200, 100000], [5, "kg", 200, 60000], [10, "trai", 200, 80000], [9, "trai", 100, 50000], [12, "trai", 100, 40000], [25, "hop", 50, 300000], [27, "hop", 50, 40000]]) await send(o.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId, unit, qty, unitCost, expiresAt: exp });
  await send(o.ctx, "POST", `/stock-docs/${doc.id}/post`);
  await send(o.ctx, "PUT", "/settings", { settings: { "pos.tare_enabled": 1, "sepay.enabled": 1, "payment.bank_account": "0123456789", "payment.bank_account_name": "HUU MANH", "payment.bank_bin": "970436" } }).catch((e) => console.log("settings", e.message));
  await send(o.ctx, "PUT", "/approval-pin", { pin: "246810", password: OWNER.p }).catch((e) => console.log("pin", e.message));
}
void have;
const mk = async (u, name) => { await send(o.ctx, "POST", "/users", { username: u, fullName: name, role: "cashier", tempPassword: PW }).catch(() => {}); const c = await browser.newContext(); await c.request.post(BASE + "/api/auth/login", { headers: hdr, data: { username: u, password: PW } }); await c.request.post(BASE + "/api/auth/change-password", { headers: hdr, data: { current: PW, next: PW + "x" } }).catch(() => {}); await c.close(); return PW + "x"; };
const pwA = await mk("thungan3", "Thu ngân Mai");
const mkOrder = (ctx, qty = 2, note) => send(ctx, "POST", "/pos/orders", { clientUuid: "ms-" + Math.random().toString(36).slice(2), lines: [{ productId: 10, unit: "trai", qty, ...(note ? { note } : {}) }, { productId: 1, unit: "kg", qty: 1.25 }], payments: [{ method: "cash", amount: 5_000_000 }] }).catch((e) => { console.log("order", e.message); return null; });
const WEIGH = "Táo Envy";
if (ONLY.includes("pay1440")) {
  // thanh toán có Ví điện tử ở 1440 (nét gấp đôi)
  await send(o.ctx, "POST", "/shifts/open", { openingCash: 500000 }).catch(() => {});
  const s14 = await session({ ...desktop, deviceScaleFactor: 2 }, OWNER.u, OWNER.p); const w = s14.page; cur = w;
  await go(w, "/pos");
  await tryDo("thanh toán 1440", async () => {
    await w.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
    await w.locator(`button.ptile[aria-label="Thêm ${WEIGH}"]`).click();
    await w.getByRole("button", { name: "1.5 kg" }).first().click(); await w.getByRole("button", { name: /^Thêm 1[.,]5 kg/ }).click();
    await w.getByRole("button", { name: /^Thanh toán/ }).click();
    const d = w.getByRole("dialog", { name: "Thanh toán" }); await d.waitFor();
    await d.getByLabel("Số tiền (Tiền mặt)").fill("217500"); await d.getByLabel("Số tiền (Ví điện tử)").fill("150000");
    await snap(w, "thanh-toan-vi-1440");
  });
}

// ---------- P2 giỏ (thu ngân 3, mở ca bằng ô tiền)
const s = await session(mobile, "thungan3", pwA); const p = s.page; cur = p;
await go(p, "/pos");
await tryDo("mở ca", async () => {
  await p.getByRole("button", { name: "Mở ca", exact: true }).waitFor();
  await p.getByLabel(/Tiền đầu ca/).first().fill("500000").catch(() => {});
  await p.getByRole("button", { name: "Mở ca", exact: true }).click();
  await p.getByLabel("Tìm sản phẩm").waitFor();
});
if (ONLY.includes("p2")) {
  await tryDo("P2", async () => {
    await p.getByLabel("Tìm sản phẩm").waitFor();
    await p.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
    await p.locator(`button.ptile[aria-label="Thêm ${WEIGH}"]`).click();
    await p.getByRole("button", { name: "1.5 kg" }).first().click();
    await p.getByRole("button", { name: /^Thêm 1[.,]5 kg/ }).click();
    await p.getByRole("button", { name: /^Xem giỏ/ }).click();
    await p.getByTestId("m-cart").waitFor();
    await snap(p, "p2-gio-hang-390");
    await p.getByTestId("m-cart-lines").getByText("Táo Envy").click();
    await p.getByTestId("m-line-editor").waitFor();
    if (process.env.DOM) console.log(await p.evaluate(() => [...document.querySelectorAll("[role=dialog],dialog,[class*=bottom-sheet],[class*=BottomSheet],[data-bottom-sheet],[aria-modal]")].map((n) => n.tagName + " role=" + n.getAttribute("role") + " modal=" + n.getAttribute("aria-modal") + " open=" + n.hasAttribute("open") + " cls=" + String(n.className).slice(0, 60) + " " + [...n.attributes].map((a) => a.name).join(",")).join("\n")));
    await snap(p, "p2-sua-dong-390");
    await p.getByRole("button", { name: "Xong", exact: true }).click();
  });
}
if (ONLY.includes("pay") || ONLY.includes("pin")) {
  await tryDo("thanh toán 390", async () => {
    await p.getByRole("button", { name: /^Thanh toán/ }).click();
    const d = p.getByRole("dialog", { name: "Thanh toán" }); await d.waitFor();
    await d.getByLabel("Số tiền (Tiền mặt)").fill("217500");
    await d.getByLabel("Số tiền (Ví điện tử)").fill("150000");
    await snap(p, "thanh-toan-vi-390");
    await p.evaluate(() => document.querySelector("dialog[open] [class*=content], dialog[open]")?.scrollTo?.(0, 0));
  });
  await tryDo("PIN duyệt 390", async () => {
    const d = p.getByRole("dialog", { name: "Thanh toán" });
    await d.getByRole("button", { name: "Quay lại" }).click();
    await p.getByTestId("m-cart-lines").getByText("Táo Envy").click();
    await p.getByLabel("Giảm giá (%)").fill("30"); await p.keyboard.press("Tab");
    await p.getByRole("button", { name: "Xong", exact: true }).click();
    await p.getByRole("button", { name: /^Thanh toán/ }).click();
    const d2 = p.getByRole("dialog", { name: "Thanh toán" }); await d2.waitFor();
    await d2.getByRole("button", { name: /^(Hoàn tất|Thử lại)/ }).click();
    await d2.getByTestId("pos-approval").waitFor({ timeout: 8000 });
    await d2.getByTestId("pin-approval").scrollIntoViewIfNeeded();
    await snap(p, "pin-duyet-390");
  });
}
if (ONLY.includes("p4") || ONLY.includes("p5")) {
  await mkOrder(s.ctx, 2, "chọn quả to"); await mkOrder(s.ctx, 1); const last = await mkOrder(s.ctx, 3);
  await go(p, "/orders");
  await tryDo("P4", async () => {
    await p.getByTestId("m-orders-list").waitFor();
    await snap(p, "p4-hoa-don-390");
    await p.getByRole("button", { name: /^Tổng / }).click(); await snap(p, "p4-thong-tin-hien-thi-390"); await esc(p);
  });
  await tryDo("P5", async () => {
    await p.getByTestId("m-orders-list").getByRole("button").first().click();
    await p.getByTestId("m-order").waitFor();
    await snap(p, "p5-chi-tiet-390");
    await p.getByTestId("m-order-menu").getByRole("button").click(); await snap(p, "p5-menu-390"); await esc(p);
    await p.getByTestId("m-order-share").click(); await p.getByTestId("m-share-sheet").waitFor(); await snap(p, "p5-chia-se-zalo-390"); await esc(p);
  });
  await tryDo("ảnh hoá đơn", async () => {
    await p.getByTestId("m-order-share").click(); await p.getByTestId("m-share-sheet").waitFor();
    const [dl] = await Promise.all([p.waitForEvent("download"), p.getByText("Tải ảnh hoá đơn").click()]);
    await dl.saveAs(join(OUT, "p5-anh-hoa-don.png")); console.log("  ảnh p5-anh-hoa-don");
  });
  void last;
}
if (ONLY.includes("p6")) {
  const pw4 = await mk("thungan4", "Thu ngân Hải");
  const s6 = await session(mobile, "thungan4", pw4); const q = s6.page; cur = q;
  await go(q, "/pos");
  await tryDo("P6 mở ca", async () => {
    await q.getByTestId("m-open-shift").waitFor();
    await snap(q, "p6-mo-ca-390");
    for (const [d, n] of [[500000, 1], [200000, 1], [100000, 2], [50000, 1], [20000, 2]]) for (let i = 0; i < n; i++) await q.getByRole("button", { name: `Thêm một tờ ${d.toLocaleString("en-US")}` }).click();
    await snap(q, "p6-mo-ca-dem-390");
    await q.getByRole("button", { name: "Mở ca", exact: true }).click();
    await q.getByLabel("Tìm sản phẩm").waitFor();
  });
  await tryDo("P6 đơn tiền mặt", async () => { await mkOrder(s6.ctx, 2); });
  await go(q, "/shift-close");
  await tryDo("P6 đóng ca", async () => {
    await q.getByTestId("m-shift-close").waitFor();
    await q.getByTestId("m-shift-total").waitFor();
    for (const [d, n] of [[500000, 2], [200000, 1], [100000, 2], [50000, 1], [20000, 2], [10000, 1]]) for (let i = 0; i < n; i++) await q.getByRole("button", { name: `Thêm một tờ ${d.toLocaleString("en-US")}` }).click();
    await q.evaluate(() => window.scrollTo(0, 0)); await snap(q, "p6-dong-ca-390");
    await q.getByLabel(/Lý do chênh lệch/).fill("Trả nhầm tiền thừa 30.000 ₫").catch(() => {});
    await q.getByLabel(/Giữ lại trong két/).fill("500000").catch(() => {});
    await q.keyboard.press("Tab");
    await q.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await snap(q, "p6-dong-ca-cuoi-390");
  });
}
await browser.close();
