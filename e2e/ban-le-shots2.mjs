// Ảnh nhóm Bán lẻ (POS + hoá đơn + ca/két) ở 1440×900 và 390×844. Dùng DB mới:
//   AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-bl2 9629
//   BASE=http://localhost:9629 PERSIST=.wrangler/e-bl2 OUT=/đường/dẫn node e2e/ban-le-shots2.mjs
// Mỗi màn chụp ở cả hai cỡ (hậu tố -1440 / -390). ONLY=1440 hoặc ONLY=390 để chụp một cỡ. DPR1=2 chụp 1440 nét gấp đôi.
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
const base = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const desktop = { ...base, viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DPR1 ?? 1) };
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
let curPage = null;
const tryDo = async (what, fn) => { try { await fn(); } catch (e) { console.log("  (bỏ qua)", what, String(e.message).split("\n")[0]); if (curPage) await curPage.screenshot({ path: join(OUT, "loi-" + what.replace(/\W+/g, "-") + ".png") }).catch(() => {}); } };
const esc = (page) => page.keyboard.press("Escape");

// ---------- chuẩn bị (qua API, tài khoản chủ)
const o = await session(desktop, OWNER.u, OWNER.p);
const doc = await send(o.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1 });
const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
for (const [productId, unit, qty, unitCost] of [[1, "kg", 200, 100000], [5, "kg", 200, 60000], [10, "trai", 200, 80000], [9, "trai", 100, 50000], [12, "trai", 100, 40000], [25, "hop", 50, 300000], [27, "hop", 50, 40000]]) await send(o.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId, unit, qty, unitCost, expiresAt: exp });
await send(o.ctx, "POST", `/stock-docs/${doc.id}/post`);
await send(o.ctx, "PUT", "/settings", { settings: { "pos.tare_enabled": 1, "sepay.enabled": 1, "payment.bank_account": "0123456789", "payment.bank_account_name": "HUU MANH", "payment.bank_bin": "970436" } }).catch((e) => console.log("settings", e.message));
await send(o.ctx, "PUT", "/approval-pin", { pin: "246810", password: OWNER.p }).catch((e) => console.log("pin", e.message));
const mk = async (u, name) => { await send(o.ctx, "POST", "/users", { username: u, fullName: name, role: "cashier", tempPassword: PW }); const c = await browser.newContext(); await c.request.post(BASE + "/api/auth/login", { headers: hdr, data: { username: u, password: PW } }); await c.request.post(BASE + "/api/auth/change-password", { headers: hdr, data: { current: PW, next: PW + "x" } }).catch(() => {}); await c.close(); return PW + "x"; };
const pw1 = await mk("thungan1", "Thu ngân Lan"), pw2 = await mk("thungan2", "Thu ngân Hải");

await send(o.ctx, "POST", "/shifts/open", { openingCash: 500000, denoms: { "500000": 1 } }).catch((e) => console.log("ca chủ", e.message)); // ca của chủ cho phần hoá đơn / đóng ca
const WEIGH = "Táo Envy";
async function addLines(page, mob) {
  await page.getByLabel("Tìm sản phẩm").waitFor();
  await page.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
  await page.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
  await page.locator(`button.ptile[aria-label="Thêm ${WEIGH}"]`).click();
  await page.getByRole("button", { name: "1.5 kg" }).first().click();
  await page.getByRole("button", { name: /^Thêm 1[.,]5 kg/ }).click();
  if (mob) await page.getByRole("button", { name: /^Xem giỏ/ }).click();
}

async function flow(opts, tag, user, pass, mob) {
  const s = await session(opts, user, pass);
  const p = s.page; curPage = p;
  await go(p, "/pos");
  await tryDo("mở ca", async () => { await p.getByRole("heading", { name: "Mở ca bán hàng" }).waitFor(); await snap(p, `mo-ca-${tag}`); await p.getByLabel("Tiền đầu ca (₫)").fill("500000"); await p.getByRole("button", { name: "Mở ca", exact: true }).click(); await p.getByLabel("Tìm sản phẩm").waitFor(); });
  await snap(p, `ban-nhanh-${tag}`);
  await tryDo("bán thường", async () => { await p.getByRole("radio", { name: /Bán thường/ }).click(); await snap(p, `ban-thuong-${tag}`); await p.getByRole("radio", { name: /Bán nhanh/ }).click(); });
  if (mob) {
    await tryDo("P1", async () => { await p.getByTestId("pos-multi").check(); await p.locator("button.ptile").nth(0).click(); await p.locator("button.ptile").nth(1).click(); await snap(p, `p1-chon-nhieu-${tag}`); await p.getByTestId("pos-multi-done").click(); await snap(p, `p2-gio-hang-${tag}`); });
    await tryDo("quay lại", async () => { await p.getByRole("button", { name: "← Thêm hàng" }).click(); await p.getByTestId("pos-multi").uncheck().catch(() => {}); });
  }
  await tryDo("thêm hàng", async () => { await addLines(p, mob); });
  await snap(p, `ban-nhanh-co-gio-${tag}`);
  await tryDo("cân ký", async () => { await p.getByTestId("pos-weigh").first().click(); await snap(p, `can-ky-${tag}`); await esc(p); });
  await tryDo("giảm %", async () => { await p.getByTestId("pos-disc-pct").first().click(); await p.getByRole("dialog").getByLabel("Phần trăm giảm").fill("20"); await p.keyboard.press("Tab"); await snap(p, `giam-gia-${tag}`); await p.getByRole("dialog").getByRole("button", { name: /Áp dụng/ }).click(); });
  await tryDo("gắn khách + thêm nhanh", async () => { await p.getByRole("button", { name: /^(Gắn khách|Đổi khách)$/ }).click(); await snap(p, `gan-khach-${tag}`); await p.getByTestId("pos-quick-customer").click(); await p.getByRole("dialog", { name: "Thêm nhanh" }).getByLabel("Tên khách").fill("Chị Hương"); await p.getByRole("dialog", { name: "Thêm nhanh" }).getByLabel("Số điện thoại").fill("0912345678"); await snap(p, `them-nhanh-khach-${tag}`); const q = p.getByRole("dialog", { name: "Thêm nhanh" }); await q.getByRole("button", { name: "Lưu khách & chọn" }).click(); await p.getByRole("button", { name: "Dùng khách cũ" }).click({ timeout: 2500 }).catch(() => {}); await p.getByTestId("pos-customer").getByText("Chị Hương").waitFor(); });
  await tryDo("giao hàng", async () => { await p.getByTestId("pos-delivery").click(); const d = p.getByTestId("delivery-sheet"); await d.getByLabel("Địa chỉ giao").fill("Số 25 Hàng Bài, Hoàn Kiếm, Hà Nội"); await snap(p, `giao-hang-${tag}`); await esc(p); });
  await tryDo("thanh toán", async () => { await p.getByRole("button", { name: /^Thanh toán/ }).click(); await p.getByRole("dialog", { name: "Thanh toán" }).waitFor(); await snap(p, `thanh-toan-${tag}`); });
  await tryDo("thanh toán nhiều phương thức", async () => { const d = p.getByRole("dialog", { name: "Thanh toán" }); await d.getByLabel("Số tiền (Tiền mặt)").fill("300000"); await d.getByRole("button", { name: "Điền thiếu" }).first().click(); await snap(p, `thanh-toan-chia-${tag}`); });
  await tryDo("QR thiếu", async () => {
    const d = p.getByRole("dialog", { name: "Thanh toán" });
    await d.getByRole("button", { name: /Hiện mã VietQR/ }).click();
    await d.getByTestId("pos-qr-wait").waitFor(); await snap(p, `qr-cho-${tag}`);
    execSync(`npx wrangler d1 execute DB --local --persist-to ${PERSIST} --command "UPDATE pos_qr_requests SET received_amount = 70000 WHERE id = (SELECT MAX(id) FROM pos_qr_requests)"`, { stdio: "ignore" });
    await d.getByTestId("pos-qr-partial").waitFor({ timeout: 15000 }); await snap(p, `qr-thieu-${tag}`);
    await d.getByRole("button", { name: /^Huỷ mã/ }).click();
  });
  await tryDo("PIN duyệt", async () => {
    // thanh toán thật bằng tiền mặt để máy chủ đòi duyệt (giảm giá vượt ngưỡng) → khối PIN
    const d = p.getByRole("dialog", { name: "Thanh toán" });
    await d.getByLabel("Số tiền (QR)").fill("0");
    await d.getByLabel("Số tiền (Tiền mặt)").fill("9999999");
    await d.getByRole("button", { name: /^(Hoàn tất|Thử lại)/ }).click();
    await d.getByTestId("pos-approval").waitFor({ timeout: 6000 }); await snap(p, `pin-duyet-${tag}`);
  });
  await esc(p);
  return s;
}

const mkOrder = (ctx, note) => send(ctx, "POST", "/pos/orders", { clientUuid: "shot-" + Math.random().toString(36).slice(2), lines: [{ productId: 10, unit: "trai", qty: 2, ...(note ? { note } : {}) }], payments: [{ method: "cash", amount: 1_000_000 }] }).catch((e) => { console.log("order", e.message); return null; });

async function tail(opts, tag, cash) {
  const s = await session(opts, OWNER.u, OWNER.p);
  const p = s.page; curPage = p;
  await go(p, "/pos"); await tryDo("hàng mới", async () => { await p.getByTestId("pos-quick-product").click(); await p.getByRole("dialog", { name: "Thêm nhanh" }).getByRole("radio", { name: "Hàng hoá" }).click().catch(() => {}); await p.getByRole("dialog", { name: "Thêm nhanh" }).getByLabel("Tên hàng").fill("Mận hậu Mộc Châu"); await snap(p, `them-nhanh-hang-${tag}`); await esc(p); });
  const ord = await mkOrder(s.ctx, "chọn quả to");
  await mkOrder(s.ctx);
  await go(p, "/orders"); await snap(p, `hoa-don-${tag}`);
  if (ord?.id) {
    await go(p, `/orders?open=${ord.id}`); await snap(p, `hoa-don-chi-tiet-${tag}`);
    await tryDo("huỷ", async () => { await p.getByRole("button", { name: "Huỷ đơn" }).first().click(); await snap(p, `huy-hoa-don-${tag}`); await esc(p); });
  }
  await go(p, "/orders"); await tryDo("tìm nâng cao", async () => { await p.getByRole("button", { name: "Tìm nâng cao" }).click(); await snap(p, `tim-nang-cao-${tag}`); await esc(p); });
  await go(p, "/shift-close"); await snap(p, `dong-ca-${tag}`);
  await tryDo("thu chi két", async () => { await p.getByRole("button", { name: "Thu / chi két trong ca" }).click(); await snap(p, `thu-chi-ket-${tag}`); await esc(p); });
  await go(p, "/finance"); await tryDo("sổ quỹ", async () => { await p.getByRole("tab", { name: "Sổ quỹ" }).click(); await snap(p, `so-quy-${tag}`); });
}

const w = process.env.ONLY;
if (!w || w === "1440") { const d = await flow(desktop, "1440", "thungan1", pw1, false); await tail(desktop, "1440"); }
if (!w || w === "390") { const m = await flow(mobile, "390", "thungan2", pw2, true); await tail(mobile, "390"); }
await browser.close();
