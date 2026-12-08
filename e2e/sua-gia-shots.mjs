// Ảnh "Sửa giá bán tay" (quyền sales.price_edit: chủ, quản lý) ở 1440 và 390:
//   - Bán lẻ: ô đơn giá sửa được + dòng gợi ý "Bảng giá · Lần trước · Gợi ý từ giá nhập" (máy tính); thẻ sửa dòng (điện thoại).
//   - Đơn sỉ: khung gợi ý giá ("Dùng giá …", "Nhập giá khác", nguồn giá) ở bảng nhập theo khách; giá sửa tay được giữ khi lưu.
// Dựng DB:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-suagia 9941
// Chạy:     BASE=http://localhost:9941 node e2e/sua-gia-shots.mjs   (SHOT_DIR mặc định docs/screenshots)
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9941";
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
async function newPage(w, h, mobile = false, init) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  if (init) await ctx.addInitScript(init.fn, init.arg);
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
const shot = async (page, name) => {
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(DIR, name) });
  console.log("  ảnh " + name);
};
const noOverflow = async (page, what) => {
  const sw = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `${what}: không tràn ngang (${sw.sw} ≤ ${sw.iw})`);
};

try {
  const d = await newPage(1440, 900);
  // ---- dữ liệu: nhập hàng (giá vốn), khách lẻ đã mua Táo giá 150.000, khách sỉ có đơn cũ + bảng giá riêng ----
  const exp = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await api(d.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const [productId, unit, qty, unitCost] of [[1, "kg", 200, 110000], [5, "kg", 200, 70000], [10, "trai", 200, 90000]]) await api(d.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId, unit, qty, unitCost, expiresAt: exp });
  await api(d.ctx, "POST", `/stock-docs/${doc.id}/post`, {});
  await api(d.ctx, "POST", "/shifts/open", { openingCash: 500000 }).catch(() => {});
  const le = await api(d.ctx, "POST", "/customers", { name: `Chị Mai ${RUN}`, type: "retail", phone: `09${String(Date.now()).slice(-8)}` });
  await api(d.ctx, "POST", "/pos/orders", { clientUuid: `sg-${RUN}-pos`, customerId: le.id, lines: [{ productId: 1, unit: "kg", qty: 1, unitPriceOverride: 150000 }], payments: [{ method: "cash", amount: 150000 }] });
  const prods = (await api(d.ctx, "GET", "/products?ids=1,5,10&limit=10")).items;
  const byId = new Map(prods.map((p) => [p.id, p]));
  ok("khách lẻ có đơn cũ Táo 150.000 (giá sửa tay)");

  // ---- Bán lẻ 1440: giỏ có khách, sửa giá Táo → ô đơn giá đổi màu, dòng gợi ý ----
  const cart = {
    tabs: [{ id: `t-${RUN}`, cartId: `c-${RUN}-${Math.random().toString(36).slice(2)}`, discount: 0, note: "", sellerId: null, charges: [],
      customer: { id: le.id, name: le.name, phone: le.phone },
      lines: [[1, "kg", 1.25], [5, "kg", 2], [10, "trai", 1]].map(([id, unit, qty], i) => ({ key: `k${i}`, product: byId.get(id), unit, qty, discount: 0 })) }],
    active: `t-${RUN}`,
  };
  const seedCart = { fn: (c) => { try { if (!sessionStorage.getItem("sg-seeded")) { localStorage.setItem("hm_pos_tabs", JSON.stringify(c)); localStorage.setItem("hm_pos_view", "list"); sessionStorage.setItem("sg-seeded", "1"); } } catch { /* bỏ qua */ } }, arg: cart };
  const pd = await newPage(1440, 900, false, seedCart);
  await pd.page.goto(BASE + "/pos");
  const inp = pd.page.getByLabel("Đơn giá Táo Envy");
  await inp.waitFor();
  await pd.page.getByTestId("pos-price-hint").first().waitFor();
  const hint = await pd.page.getByTestId("pos-price-hint").first().innerText();
  assert(/Bảng giá/.test(hint) && /Lần trước/.test(hint) && /Gợi ý từ giá nhập/.test(hint), `dòng gợi ý: ${hint.replace(/\s+/g, " ")}`);
  await inp.click();
  await pd.page.keyboard.type("149000");
  await pd.page.keyboard.press("Enter");
  await pd.page.waitForTimeout(400);
  assert(/149[.,]000/.test(await inp.inputValue()), "ô đơn giá giữ giá sửa tay 149.000");
  assert(await pd.page.getByText("sửa tay").first().isVisible(), "hiện nhãn 'sửa tay'");
  await shot(pd.page, "sua-gia-pos-1440.png");
  // bấm "Bảng giá" ở dòng gợi ý → về giá cũ
  await pd.page.getByRole("button", { name: /^Dùng giá bảng giá/ }).first().click();
  await pd.page.waitForTimeout(300);
  assert(/159[.,]000/.test(await inp.inputValue()), "bấm 'Bảng giá' → về 159.000");
  await inp.click(); await pd.page.keyboard.type("149000"); await pd.page.keyboard.press("Enter");

  // ---- Bán lẻ 390: thẻ sửa dòng (ô đơn giá + gợi ý) ----
  const pm = await newPage(390, 844, true, seedCart);
  await pm.page.goto(BASE + "/pos");
  await pm.page.getByRole("button", { name: /^Xem giỏ/ }).click();
  await pm.page.getByRole("button", { name: "Sửa Táo Envy" }).click();
  await pm.page.getByTestId("m-price-row").waitFor();
  const mIn = pm.page.getByLabel(/^Đơn giá \(₫\/kg\)/);
  await mIn.click();
  await mIn.press("Control+a");
  await pm.page.keyboard.type("149000");
  await mIn.press("Enter");
  await pm.page.waitForTimeout(400);
  assert(/^149\.?000$/.test(await mIn.inputValue()), `390: ô đơn giá = ${await mIn.inputValue()}`);
  await pm.page.getByTestId("m-price-row").getByText("Lần trước").click({ trial: true }).catch(() => {});
  await pm.page.locator("body").press("Tab").catch(() => {});
  await shot(pm.page, "sua-gia-pos-390.png");
  await noOverflow(pm.page, "POS 390");

  // ---- Đơn sỉ: khách sỉ có đơn cũ + bảng giá riêng ----
  const name = `Nhà hàng Sen ${RUN}`;
  const cu = await api(d.ctx, "POST", "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Anh Tú", phone: "0909456789", isReceiver: true }], addresses: [{ label: "Hoàn Kiếm", address: "3 Hàng Bè", isDefault: true }],
  });
  const pl = await api(d.ctx, "POST", "/price-lists", { name: `Giá riêng ${name}`, channel: "b2b", kind: "customer", customerId: cu.id, priority: 50 });
  await api(d.ctx, "POST", "/prices/bulk", { priceListId: pl.id, items: [{ productId: 1, unitPrice: 145000 }, { productId: 5, unitPrice: 90000 }, { productId: 10, unitPrice: 120000 }], overrideMargin: true, note: "Giá riêng khách (ảnh)" });
  const tmr = new Date(Date.now() + 7 * 3600_000 + 86400000).toISOString().slice(0, 10);
  await api(d.ctx, "POST", "/b2b/orders", { customerId: cu.id, addressId: cu.addresses[0].id, deliveryDate: tmr, clientUuid: `sg-${RUN}-b2b`, lines: [{ productId: 1, unit: "kg", qty: 5, unitPrice: 140000 }, { productId: 5, unit: "kg", qty: 3 }] });
  ok(`khách sỉ ${cu.code}: đơn cũ Táo 140.000, bảng giá riêng`);

  const openPop = async (page, before) => {
    await page.goto(`${BASE}/b2b-orders/moi?customerId=${cu.id}`);
    await page.getByRole("radio", { name: "Nhập theo bảng" }).waitFor();
    await page.getByLabel("Số lượng", { exact: true }).first().waitFor();
    await page.getByLabel("Số lượng", { exact: true }).first().fill("6");
    if (before) { await page.getByLabel("Số lượng", { exact: true }).first().blur(); await shot(page, before); }
    await page.getByRole("button", { name: "145,000" }).first().click();
    await page.getByRole("button", { name: /^Dùng giá 14\d\.000/ }).waitFor();
  };
  await openPop(d.page);
  const dlg = await d.page.getByRole("dialog", { name: /Giá bán Táo Envy/ }).innerText();
  assert(/Bảng giá sỉ/.test(dlg) && /Lần trước/.test(dlg) && /Nhập giá khác/.test(dlg), "khung gợi ý: Bảng giá sỉ, Lần trước, Nhập giá khác");
  await shot(d.page, "sua-gia-donsi-1440.png");
  assert((await d.page.getByLabel(/^Nhập giá khác/).count()) === 1, "chỉ dựng nội dung khung gợi ý của ô đang mở");
  await d.page.getByLabel(/^Nhập giá khác/).fill("142000");
  await d.page.getByRole("button", { name: "Áp dụng" }).click();
  await d.page.waitForTimeout(400);
  assert(await d.page.getByText("Nhập tay").first().isVisible(), "nguồn giá đổi thành 'Nhập tay'");
  await shot(d.page, "sua-gia-donsi-1440-nhap-tay.png");
  await d.page.getByRole("button", { name: /Lưu và giữ hàng/ }).click();
  await d.page.waitForURL(/\/b2b-orders\/\d+$/);
  const od = await api(d.ctx, "GET", `/b2b/orders/${d.page.url().split("/").pop()}`);
  const tao = od.lines.find((l) => l.productId === 1);
  assert(tao?.unitPrice === 142000, `đơn đã lưu giữ giá sửa tay: ${tao?.unitPrice}`);

  const m = await newPage(390, 844, true);
  await openPop(m.page, "sua-gia-donsi-390-bang.png").catch(async (e) => { await m.page.screenshot({ path: join(DIR, "loi-sua-gia-390.png") }); throw e; });
  await shot(m.page, "sua-gia-donsi-390.png");
  await noOverflow(m.page, "Đơn sỉ 390");
} catch (e) {
  fail(String(e?.message ?? e).split("\n")[0]);
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong.");
