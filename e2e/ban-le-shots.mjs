// Chụp ảnh các màn nhóm Bán lẻ ở 1440×900 và 390×844 (DPR2). Chạy trên DB mới:
//   AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-bl 9627
//   BASE=http://localhost:9627 OUT=/đường/dẫn/ảnh node e2e/ban-le-shots.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9627";
const OUT = process.env.OUT ?? "docs/screenshots/ban-le";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
mkdirSync(OUT, { recursive: true });
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const send = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return r.json(); };
async function session(opts) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u); await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click(); await page.locator("#main").waitFor();
  return { ctx, page };
}
const snap = async (page, name) => { await page.waitForTimeout(600); await page.screenshot({ path: join(OUT, name) }); console.log("  ảnh", name); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };

const d = await session(desktop);
// dữ liệu: nhập kho, bật bì, đặt PIN, mở ca, vài đơn
const doc = await send(d.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1 });
const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
for (const [productId, unit, qty, unitCost] of [[10, "trai", 300, 80000], [9, "trai", 300, 50000]]) await send(d.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId, unit, qty, unitCost, expiresAt: exp });
await send(d.ctx, "POST", `/stock-docs/${doc.id}/post`);
await send(d.ctx, "PUT", "/settings", { settings: { "pos.tare_enabled": 1 } }).catch(() => {});
await send(d.ctx, "PUT", "/approval-pin", { pin: "246810", password: OWNER.p }).catch((e) => console.log("pin", e.message));
const sh = await send(d.ctx, "POST", "/shifts/open", { openingCash: 500000, denoms: { "500000": 1 } }).catch(() => null);
await go(d.page, "/pos"); await snap(d.page, "ban-le-ban-nhanh-1440.png");
const lst = (await send(d.ctx, "GET", "/pos/products?limit=5").catch(() => ({ items: [] }))).items ?? [];
const pid = lst[0]?.id ?? 9;
const mk = async (qty, note) => send(d.ctx, "POST", "/pos/orders", { clientUuid: "shot-" + Math.random().toString(36).slice(2), lines: [{ productId: pid, unit: "trai", qty, ...(note ? { note } : {}) }], payments: [{ method: "cash", amount: 1_000_000 }] }).catch((e) => { console.log("order", e.message); return null; });
const o1 = await mk(2, "chọn quả to"); await mk(1);
await go(d.page, "/orders"); await snap(d.page, "ban-le-hoa-don-1440.png");
if (o1?.id) { await go(d.page, `/orders?open=${o1.id}`); await snap(d.page, "ban-le-hoa-don-chi-tiet-1440.png"); await d.page.getByRole("button", { name: "Huỷ đơn" }).first().click().catch(() => {}); await snap(d.page, "ban-le-huy-hoa-don-1440.png"); await d.page.keyboard.press("Escape"); }
await go(d.page, "/orders"); await d.page.getByRole("button", { name: "Tìm nâng cao" }).click().catch(() => {}); await snap(d.page, "ban-le-hoa-don-tim-nang-cao-1440.png"); await d.page.keyboard.press("Escape");
await go(d.page, "/shift-close"); await snap(d.page, "ban-le-dong-ca-1440.png");
await d.page.getByRole("button", { name: "Thu / chi két trong ca" }).click().catch(() => {}); await snap(d.page, "ban-le-thu-chi-ket-1440.png"); await d.page.keyboard.press("Escape");
await go(d.page, "/finance"); await d.page.getByRole("button", { name: "Sổ quỹ" }).click().catch(() => {}); await snap(d.page, "ban-le-so-quy-1440.png");
// mobile
const m = await session(mobile);
await go(m.page, "/pos"); await snap(m.page, "ban-le-ban-nhanh-390.png");
await go(m.page, "/orders"); await snap(m.page, "ban-le-hoa-don-390.png");
if (o1?.id) { await go(m.page, `/orders?open=${o1.id}`); await snap(m.page, "ban-le-hoa-don-chi-tiet-390.png"); }
await go(m.page, "/shift-close"); await snap(m.page, "ban-le-dong-ca-390.png");
await go(m.page, "/finance"); await m.page.getByRole("button", { name: "Sổ quỹ" }).click().catch(() => {}); await snap(m.page, "ban-le-so-quy-390.png");
await browser.close();
