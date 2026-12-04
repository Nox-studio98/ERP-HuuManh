// Ảnh màn Tạo đơn sỉ chế độ "Nhập theo bảng" (bảng hàng của khách điền sẵn giá, chỉ gõ số lượng) ở 1440 và 390.
// Dựng DB:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-nhapbang 9931
// Chạy:     BASE=http://localhost:9931 node e2e/donsi-nhap-bang-shots.mjs   (SHOT_DIR mặc định docs/screenshots)
// Kiểm tra tối thiểu: bảng có hàng khách hay đặt + hàng bảng giá riêng, Enter xuống dòng, lưu bỏ dòng 0, không tràn ngang ở 390.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9931";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-4);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
async function newPage(w, h, mobile = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => fail(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`console.error: ${m.text()}`); });
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const api = async (ctx, method, path, data) => {
  const r = await ctx.request.fetch(BASE + "/api/v1" + path, { method, headers: hdr, data });
  if (!r.ok()) throw new Error(`${method} ${path} ${r.status()} ${await r.text()}`);
  return r.json();
};
const shot = async (page, name, full = false) => {
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(DIR, name), fullPage: full });
  console.log("  ảnh " + name);
};

try {
  const d = await newPage(1440, 900);
  // ---- dữ liệu: 14 mặt hàng có tồn; khách có 3 đơn cũ (6 hàng hay đặt) + bảng giá riêng 10 hàng ----
  const all = (await api(d.ctx, "GET", "/products?limit=60&active=1&kind=goods")).items.filter((p) => !p.units?.length || p.units.length < 3);
  const prods = all.slice(0, 14);
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await api(d.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const p of prods) await api(d.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 200, unitCost: 18000, expiresAt: exp });
  await api(d.ctx, "POST", `/stock-docs/${doc.id}/post`, {});
  const name = `Nhà hàng Bếp Quê ${RUN}`;
  const cu = await api(d.ctx, "POST", "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Anh Tú", phone: "0909456456", isReceiver: true }],
    addresses: [{ label: "Hoàn Kiếm", address: "3 Hàng Bè", isDefault: true }, { label: "Ba Đình", address: "20 Đội Cấn" }],
  });
  const pl = await api(d.ctx, "POST", "/price-lists", { name: `Giá riêng ${name}`, channel: "b2b", kind: "customer", customerId: cu.id, priority: 50 });
  await api(d.ctx, "POST", "/prices/bulk", { priceListId: pl.id, items: prods.slice(4, 14).map((p, i) => ({ productId: p.id, unitPrice: 20000 + i * 1500 })), overrideMargin: true, note: "Giá riêng khách (ảnh chụp)" });
  const tmr = new Date(Date.now() + 7 * 3600_000 + 86400000).toISOString().slice(0, 10);
  for (let k = 0; k < 3; k++)
    await api(d.ctx, "POST", "/b2b/orders", { customerId: cu.id, addressId: cu.addresses[0].id, deliveryDate: tmr, clientUuid: `shot-${RUN}-${k}`, lines: prods.slice(k, k + 6).map((p) => ({ productId: p.id, unit: p.baseUnit, qty: 3 + k })) });
  ok(`khách ${cu.code}: 3 đơn cũ, bảng giá riêng 10 hàng`);

  const QTY = ["12", "5", "8", "2.5"];
  const fill = async (page) => {
    await page.goto(`${BASE}/b2b-orders/moi?customerId=${cu.id}`);
    await page.getByRole("radio", { name: "Nhập theo bảng" }).waitFor();
    await page.getByText("Đã nhập").first().waitFor();
    const q = page.getByLabel("Số lượng", { exact: true });
    await q.first().waitFor();
    const n = await q.count();
    assert(n >= 14, `bảng có ${n} dòng (hay đặt + bảng giá riêng)`);
    // gõ số → Enter → con trỏ xuống dòng dưới
    await q.nth(0).click();
    for (const v of QTY) { await page.keyboard.type(v); await page.keyboard.press("Enter"); }
    await page.keyboard.press("Enter"); // bỏ qua một dòng
    await page.keyboard.type("4");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(700);
    const val = await q.nth(1).inputValue();
    assert(/5/.test(val), `Enter xuống dòng: dòng 2 = ${val}`);
  };

  await fill(d.page);
  await shot(d.page, "donsi-nhap-bang-1440.png");
  await d.page.getByLabel("Chỉ hiện dòng đã nhập").check({ force: true });
  await d.page.waitForTimeout(300);
  const shown = await d.page.getByLabel("Số lượng", { exact: true }).count();
  assert(shown === 5, `Chỉ hiện dòng đã nhập: ${shown} dòng`);
  await shot(d.page, "donsi-nhap-bang-1440-da-nhap.png");

  const m = await newPage(390, 844, true);
  await fill(m.page);
  await m.page.evaluate(() => window.scrollTo(0, 0));
  await shot(m.page, "donsi-nhap-bang-390.png");
  const sw = await m.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `390: không tràn ngang (${sw.sw} ≤ ${sw.iw})`);

  // ---- đổi cách nhập: "Tìm từng món" chỉ giữ dòng đã nhập; quay lại bảng thì đủ dòng ----
  await d.page.getByRole("radio", { name: "Tìm từng món" }).click();
  await d.page.waitForTimeout(400);
  const tim = await d.page.getByLabel("Ghi chú dòng").count();
  assert(tim === 5, `Tìm từng món: ${tim} dòng (bỏ dòng bảng chưa nhập)`);
  await d.page.getByRole("radio", { name: "Nhập theo bảng" }).click();
  await d.page.getByLabel("Chỉ hiện dòng đã nhập").uncheck({ force: true }).catch(() => {});
  await d.page.waitForTimeout(400);
  const lai = await d.page.getByLabel("Số lượng", { exact: true }).count();
  assert(lai >= 14, `quay lại bảng: ${lai} dòng`);
  // ---- lưu (1440): chỉ 5 dòng có số lượng được gửi ----
  await d.page.getByRole("button", { name: /Lưu và giữ hàng/ }).click();
  await d.page.waitForURL(/\/b2b-orders\/\d+$/);
  const oid = Number(d.page.url().split("/").pop());
  const od = await api(d.ctx, "GET", `/b2b/orders/${oid}`);
  assert(od.lines.length === 5, `đơn đã lưu có ${od.lines.length} dòng (bỏ dòng số lượng 0)`);
} catch (e) {
  fail(String(e?.stack ?? e));
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong.");
