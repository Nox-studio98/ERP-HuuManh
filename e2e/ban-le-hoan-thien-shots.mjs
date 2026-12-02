// Ảnh đợt "Bán lẻ hoàn thiện": gợi ý KM, chọn KM, thêm nhanh khách, khoản chờ gán (QR quầy lần hai), P3 thanh toán điện thoại, P4 còn nợ.
//   npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/b-9 9629
//   SETUP=1 BASE=http://localhost:9629 PERSIST=.wrangler/b-9 OUT=/đường/dẫn node e2e/ban-le-hoan-thien-shots.mjs
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9629";
const OUT = process.env.OUT ?? "docs/screenshots/ban-le";
const OWNER = { u: "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
mkdirSync(OUT, { recursive: true });
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const browser = await chromium.launch();
const base = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const desktop = { ...base, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const mobile = { ...base, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const send = async (ctx, method, p, data) => { const r = await ctx.request.fetch(BASE + "/api/v1" + p, { method, headers: hdr, data }); if (!r.ok()) throw new Error(`${method} ${p} ${r.status()} ${await r.text()}`); return r.json(); };
async function session(opts) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  await page.goto(BASE + "/"); await page.getByLabel("Tên đăng nhập").fill(OWNER.u); await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click(); await page.locator("#main").waitFor(); return { ctx, page };
}
const snap = async (page, name) => { await page.waitForTimeout(800); await page.screenshot({ path: join(OUT, name + ".png") }); console.log("  ảnh", name); };
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
let cur = null;
const tryDo = async (what, fn) => { try { await fn(); } catch (e) { console.log("  (lỗi)", what, String(e.message).split("\n")[0]); if (cur) await cur.screenshot({ path: join(OUT, "loi-" + what.replace(/\W+/g, "-") + ".png") }).catch(() => {}); } };

const o = await session(desktop);
if (process.env.SETUP === "1") {
  const doc = await send(o.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1 });
  const exp = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  for (const [productId, unit, qty, unitCost] of [[1, "kg", 200, 100000], [5, "kg", 200, 60000], [10, "trai", 200, 80000], [9, "trai", 100, 50000]]) await send(o.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId, unit, qty, unitCost, expiresAt: exp });
  await send(o.ctx, "POST", `/stock-docs/${doc.id}/post`);
  await send(o.ctx, "PUT", "/settings", { settings: { "sepay.enabled": 1, "payment.bank_account": "0123456789", "payment.bank_account_name": "HUU MANH", "payment.bank_bin": "970436", "pos.retail_credit_enabled": 1 } }).catch((e) => console.log("settings", e.message));
  for (const b of [
    { name: "Giảm 10% đơn từ 300.000đ", kind: "percent", valueBp: 1000, minOrder: 300000 },
    { name: "Giảm 30.000đ đơn từ 200.000đ", kind: "amount", valueAmount: 30000, minOrder: 200000 },
    { name: "Giảm 150.000đ đơn từ 3 triệu", kind: "amount", valueAmount: 150000, minOrder: 3000000 },
  ]) { const c = await send(o.ctx, "POST", "/promotions", { ...b, channels: ["pos"], startsAt: "2020-01-01", endsAt: "2099-12-31" }); await send(o.ctx, "POST", `/promotions/${c.id}/submit`); }
}
await send(o.ctx, "POST", "/shifts/open", { openingCash: 500000 }).catch(() => {});

// ---------- dữ liệu cho khoản chờ gán + còn nợ: khách nợ, QR nhận thiếu rồi nhận thêm lần hai
const cu = await send(o.ctx, "POST", "/pos/customers", { name: "Chị Hương", phone: "0912345678" }).catch(() => null);
if (cu) { const det = await send(o.ctx, "GET", `/customers/${cu.id}`); await send(o.ctx, "PUT", `/customers/${cu.id}`, { creditLimit: 5_000_000, creditReason: "Khách quen", version: det.version }).catch((e) => console.log("limit", e.message)); }
const custId = cu?.id ?? (await send(o.ctx, "GET", "/pos/customers?q=0912345678")).items[0].id;
const debtOrder = await send(o.ctx, "POST", "/pos/orders", { clientUuid: "ht-" + Math.random().toString(36).slice(2), customerId: custId, lines: [{ productId: 10, unit: "trai", qty: 2 }, { productId: 1, unit: "kg", qty: 1 }], payments: [{ method: "cash", amount: 215300 }], credit: { amount: 160000 } }).catch((e) => { console.log("debt order", e.message); return null; });
const secret = (() => { try { return readFileSync("dist/huu_manh_erp/.dev.vars", "utf8").match(/^SEPAY_WEBHOOK_SECRET=(.*)$/m)?.[1]?.replace(/"/g, ""); } catch { return null; } })();
async function hook(code, amount) {
  if (!secret) { console.log("  (không có SEPAY_WEBHOOK_SECRET trong dist/.dev.vars: bỏ qua giao dịch giả)"); return; }
  const id = Math.floor(Math.random() * 1e9);
  const vn = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
  const raw = JSON.stringify({ id, gateway: "Vietcombank", transactionDate: vn, accountNumber: "0123456789", code, content: `${code} chuyen khoan`, transferType: "in", transferAmount: amount, accumulated: 0, referenceCode: "FT" + id });
  const ts = Math.floor(Date.now() / 1000);
  const sig = "sha256=" + createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
  const r = await fetch(BASE + "/api/integrations/sepay/webhook", { method: "POST", headers: { "content-type": "application/json", "x-sepay-signature": sig, "x-sepay-timestamp": String(ts) }, body: raw });
  console.log("  webhook", amount, r.status);
}
const qr = await send(o.ctx, "POST", "/pos/qr-requests", { amount: 160000 }).catch((e) => { console.log("qr", e.message); return null; });
if (qr) { await hook(qr.code, 100000); await hook(qr.code, 60000); }

// ---------- máy tính 1440: gợi ý KM + chọn KM
const d = await session(desktop); cur = d.page; const w = d.page;
await go(w, "/pos");
// màn Bán nhanh (máy tính): thêm hàng bằng ô tìm + gợi ý thả xuống
const addDesk = async (name) => { await w.getByLabel("Tìm sản phẩm").fill(name.split(" ").slice(0, 2).join(" ")); await w.getByRole("button", { name: `Thêm ${name}`, exact: true }).click(); };
await tryDo("goi-y-km-1440", async () => {
  await addDesk("Dưa lưới Đài Loan"); // ~1 trái: chưa đủ ngưỡng
  await w.getByTestId("pos-promo-hint").first().waitFor();
  await snap(w, "ht-goi-y-km-1440");
});
await tryDo("chon-km-1440", async () => {
  await addDesk("Dưa lưới Đài Loan");
  await addDesk("Dưa lưới Đài Loan");
  await w.getByTestId("pos-promo-pick").waitFor();
  await w.getByTestId("pos-promo-pick").click();
  await w.getByTestId("promo-pick").waitFor();
  await w.getByRole("radio").nth(2).check({ force: true }).catch(() => {});
  await snap(w, "ht-chon-km-1440");
  await w.getByTestId("promo-pick-apply").click();
  await w.waitForTimeout(800);
  await snap(w, "ht-km-da-chon-1440");
});

// ---------- thêm nhanh khách (đủ trường) ở màn Khách? — mở từ hộp chọn khách của giỏ
await tryDo("them-khach-1440", async () => {
  await w.getByRole("button", { name: /Gắn khách|Đổi khách/ }).first().click();
  await w.getByTestId("pos-quick-customer").click();
  const dlg = w.getByRole("dialog", { name: "Thêm nhanh" }); await dlg.waitFor();
  await dlg.getByLabel("Tên khách").fill("Anh Dũng");
  await dlg.getByLabel("Số điện thoại").fill("0987654321");
  await dlg.getByLabel("Địa chỉ").fill("12 Hàng Bài, Hoàn Kiếm, Hà Nội");
  await snap(w, "ht-them-khach-1440");
});

// ---------- khoản chờ gán (kế toán/quản lý)
await tryDo("cho-gan-1440", async () => {
  await w.keyboard.press("Escape");
  await go(w, "/sepay");
  await w.getByText("QR quầy chờ gán", { exact: true }).click();
  await w.waitForTimeout(800);
  await snap(w, "ht-cho-gan-1440");
  await w.getByRole("button", { name: "Gán" }).first().click();
  const sel = w.getByLabel("Gán vào"); await sel.selectOption("pos");
  await w.getByLabel("Mã hoá đơn / mã đơn POS").fill(debtOrder?.code ?? "HD-");
  await snap(w, "ht-gan-hoa-don-1440");
});

// ---------- điện thoại 390: P2 gợi ý, P3 thanh toán, P4 còn nợ
const m = await session(mobile); cur = m.page; const p = m.page;
await go(p, "/pos");
await tryDo("P2", async () => {
  await p.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
  await p.getByRole("button", { name: /^Xem giỏ/ }).click();
  await p.getByTestId("m-cart-lines").waitFor();
  await p.getByTestId("pos-promo-hint").first().waitFor();
  await snap(p, "ht-goi-y-km-390");
  await p.getByRole("button", { name: "Thêm hàng" }).click();
  await p.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
  await p.getByRole("button", { name: /^Xem giỏ/ }).click();
  await p.getByRole("button", { name: "Thêm hàng" }).click();
  await p.locator('button.ptile[aria-label="Thêm Dưa lưới Đài Loan"]').click();
  await p.getByRole("button", { name: /^Xem giỏ/ }).click();
  await p.getByTestId("pos-promo-pick").click();
  await p.getByTestId("promo-pick").waitFor();
  await snap(p, "ht-chon-km-390");
  await p.getByTestId("promo-pick-apply").click();
});
await tryDo("P3", async () => {
  await p.getByRole("button", { name: /^Thanh toán/ }).click();
  await p.getByTestId("m-checkout").waitFor();
  await p.getByLabel("Khách đưa").fill("1000000");
  await snap(p, "ht-p3-thanh-toan-390");
  await p.getByRole("button", { name: "Hoàn tất" }).first().waitFor();
});
await go(p, "/orders");
await tryDo("P4", async () => {
  await p.getByTestId("m-order-debt").first().waitFor();
  await snap(p, "ht-p4-con-no-390");
});
await browser.close();
