// "Nhập theo bảng" với TOÀN BỘ hàng đang bán: đơn sỉ (khách mới chưa lịch sử) + POS bán lẻ, ở 1440 và 390 (deviceScaleFactor 1).
// Dựng DB:  npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/e-banghang 8859
// Chạy:     BASE=http://localhost:8859 CHROME=/usr/bin/google-chrome node e2e/bang-hang-shots.mjs   (SHOTS=0 bỏ ảnh)
// Kiểm tra: khách mới mặc định "Nhập theo bảng" với đủ mọi hàng đang bán; Enter xuống dòng; nút "Chỉ hiện hàng đã nhập (n)"
// (aria-pressed, bấm lại hiện tất cả, thông báo trống khi chưa nhập); lọc nhóm; lưu bỏ dòng 0; POS: gõ số lượng → vào giỏ, 0 → ra giỏ,
// hàng cân nhập số lẻ, thanh toán ra đúng dòng; 390px không tràn ngang.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8859";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-4);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
async function newPage(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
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
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(DIR, name) });
  console.log("  ảnh " + name);
};
const noOverflow = async (page, what) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(r.sw <= r.iw + 1, `390: ${what} không tràn ngang (${r.sw} ≤ ${r.iw})`);
};
const onlyBtn = (page) => page.getByRole("button", { name: /^Chỉ hiện hàng đã nhập \(\d+\)$/ });

try {
  const d = await newPage(1440, 900);
  // ---- thêm hàng để bảng dài hơn 100 dòng (kiểm tra hiển thị dần); chạy lại thì bỏ qua hàng đã có ----
  const MORE = Number(process.env.MORE ?? 160);
  const have = new Set((await api(d.ctx, "GET", "/products?limit=500&q=BH-")).items.map((p) => p.sku));
  for (let i = 0; i < MORE; i++) {
    const sku = `BH-${String(i).padStart(3, "0")}`;
    if (!have.has(sku)) await api(d.ctx, "POST", "/products", { sku, name: `Hàng thêm ${String(i).padStart(3, "0")}`, baseUnit: i % 2 ? "kg" : "hop", sellByWeight: !!(i % 2) });
  }
  // ---- dữ liệu: khách sỉ MỚI (chưa đơn nào, chưa bảng giá riêng) ----
  const name = `Quán Cơm Mới ${RUN}`;
  const cu = await api(d.ctx, "POST", "/customers", {
    name, type: "b2b", customerGroupId: 1, creditLimit: 50_000_000, paymentTermsDays: 15,
    contacts: [{ name: "Chị Lan", phone: "0909111222", isReceiver: true }],
    addresses: [{ label: "Quận 1", address: "12 Lê Lợi", isDefault: true }],
  });
  const sheet = await api(d.ctx, "GET", `/b2b/customers/${cu.id}/order-sheet`);
  const all = sheet.items.length;
  assert(all > 20 && !sheet.truncated, `order-sheet khách mới: ${all} hàng đang bán`);
  assert(sheet.items.every((x) => !("lastCost" in x) && !("avgCost" in x)), "order-sheet không có giá vốn");

  // ===================== Đơn sỉ =====================
  const donSi = async (p, tag) => {
    await p.goto(`${BASE}/b2b-orders/moi?customerId=${cu.id}`);
    const bang = p.getByRole("radio", { name: "Nhập theo bảng" });
    await bang.waitFor();
    for (let i = 0; i < 40 && !(await bang.isChecked()); i++) await p.waitForTimeout(200);
    assert(await bang.isChecked(), `${tag}: khách mới mặc định "Nhập theo bảng"`);
    await p.getByText(`/${all} dòng`).first().waitFor();
    ok(`${tag}: bảng có đủ ${all} dòng (đếm ở thanh công cụ)`);
    const q = p.getByLabel("Số lượng", { exact: true });
    const drawn = await q.count();
    assert(drawn >= Math.min(all, 100) && drawn <= Math.max(120, Math.min(all, 120)), `${tag}: vẽ dần ${drawn} dòng đầu`);
    if (all > drawn) {
      await p.getByRole("button", { name: /^Hiện thêm/ }).first().scrollIntoViewIfNeeded();
      await p.waitForTimeout(500);
      assert((await q.count()) > drawn, `${tag}: cuộn tới cuối → vẽ thêm dòng (${await q.count()})`);
      await p.evaluate(() => { document.querySelector(".ds-rows")?.scrollTo(0, 0); window.scrollTo(0, 0); });
    }
    await q.nth(0).click();
    for (const v of ["10", "4"]) { await p.keyboard.type(v); await p.keyboard.press("Enter"); }
    await p.keyboard.press("Enter"); // bỏ qua một dòng
    await p.keyboard.type("2.5");
    await p.keyboard.press("Tab");
    await p.waitForTimeout(500);
    assert(/4/.test(await q.nth(1).inputValue()), `${tag}: Enter xuống dòng`);
    await onlyBtn(p).filter({ hasText: "(3)" }).waitFor();
    ok(`${tag}: nút lọc đếm 3 dòng đã nhập`);
    await p.evaluate(() => { document.activeElement?.blur?.(); document.querySelector(".ds-rows")?.scrollTo(0, 0); window.scrollTo(0, 0); });
    await shot(p, `bang-hang-donsi-${tag}.png`);
    await onlyBtn(p).click();
    await p.waitForTimeout(300);
    assert((await onlyBtn(p).getAttribute("aria-pressed")) === "true", `${tag}: nút lọc aria-pressed=true`);
    assert((await q.count()) === 3, `${tag}: chỉ còn 3 dòng đã nhập`);
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, `bang-hang-donsi-loc-${tag}.png`);
    if (tag === "390") await noOverflow(p, "đơn sỉ đang lọc");
    await onlyBtn(p).click();
    await p.waitForTimeout(300);
    assert((await q.count()) >= Math.min(all, 100), `${tag}: bấm lại → hiện lại tất cả`);
  };
  await donSi(d.page, "1440");
  // lọc nhóm hàng (tại chỗ)
  const groups = [...new Set(sheet.items.map((x) => x.groupName).filter(Boolean))];
  if (groups.length > 1) {
    await d.page.getByLabel("Nhóm hàng").first().click();
    await d.page.getByRole("option", { name: groups[0], exact: true }).click();
    await d.page.waitForTimeout(300);
    const nG = sheet.items.filter((x) => x.groupName === groups[0]).length;
    const seen = await d.page.getByLabel("Số lượng", { exact: true }).count();
    assert(seen === Math.min(nG, 100), `lọc nhóm "${groups[0]}": ${seen} dòng (${nG} hàng trong nhóm)`);
    await d.page.getByLabel("Nhóm hàng").first().click();
    await d.page.getByRole("option", { name: "Tất cả nhóm hàng" }).click();
  }
  // đang lọc mà chưa nhập dòng nào: thông báo trống thân thiện
  const m = await newPage(390, 844);
  await donSi(m.page, "390");
  await noOverflow(m.page, "đơn sỉ");
  // lưu (1440): chỉ dòng có số lượng
  await d.page.getByRole("button", { name: /Lưu và giữ hàng/ }).click();
  await d.page.waitForURL(/\/b2b-orders\/\d+$/);
  const od = await api(d.ctx, "GET", `/b2b/orders/${Number(d.page.url().split("/").pop())}`);
  assert(od.lines.length === 3, `đơn đã lưu có ${od.lines.length} dòng (bỏ dòng số lượng 0)`);

  // ===================== POS =====================
  await d.page.goto(BASE + "/pos");
  const open = d.page.getByRole("heading", { name: "Mở ca bán hàng" });
  await open.or(d.page.getByLabel("Tìm sản phẩm")).first().waitFor();
  if (await open.isVisible()) {
    await d.page.getByLabel("Tiền đầu ca (₫)").fill("500000");
    await d.page.getByRole("button", { name: "Mở ca", exact: true }).click();
  }
  await d.page.getByLabel("Tìm sản phẩm").waitFor();
  await d.page.getByTestId("pos-mode-table").click();
  const ps = await api(d.ctx, "GET", "/pos/price-sheet");
  assert(ps.items.length === all, `POS price-sheet: ${ps.items.length} hàng (bằng bảng đơn sỉ)`);
  await d.page.getByTestId("pos-sheet").getByText(`/${all} hàng`).waitFor();
  const dq = d.page.locator("input[data-sheet-qty]");
  const priced = ps.items.filter((x) => x.price > 0 && x.kind === "goods");
  const kg = priced.find((x) => x.sellByWeight), unit = priced.find((x) => !x.sellByWeight);
  assert(kg && unit, `có hàng cân (${kg?.name}) và hàng chiếc (${unit?.name}) có giá`);
  // nhập kho cho các hàng sẽ bán (tồn 0 thì quầy chặn thanh toán)
  const third = priced.find((x) => x.id !== kg.id && x.id !== unit.id);
  const exp10 = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const doc = await api(d.ctx, "POST", "/stock-docs", { type: "receipt", locationId: 1, supplierId: 1 });
  for (const x of [kg, unit, third]) await api(d.ctx, "POST", `/stock-docs/${doc.id}/lines`, { productId: x.id, unit: x.baseUnit, qty: 50, unitCost: 10000, expiresAt: exp10 });
  await api(d.ctx, "POST", `/stock-docs/${doc.id}/post`, {});
  await d.page.reload();
  await d.page.getByTestId("pos-sheet").getByText(`/${all} hàng`).waitFor();
  const qOf = (p, x) => p.getByLabel(`Số lượng ${x.name}`, { exact: true });
  const filter = async (p, s) => { await p.getByRole("textbox", { name: "Lọc hàng trong bảng" }).fill(s); await p.waitForTimeout(250); };
  await filter(d.page, kg.sku);
  await qOf(d.page, kg).fill("1,5");
  await filter(d.page, unit.sku);
  await qOf(d.page, unit).fill("3");
  await filter(d.page, "");
  await filter(d.page, third.sku);
  await qOf(d.page, third).fill("2");
  await filter(d.page, "");
  const sub = async () => parseInt((await d.page.getByTestId("pos-subtotal").innerText()).replace(/\D/g, ""), 10);
  const exp = Math.round(1.5 * kg.price) + 3 * unit.price + 2 * third.price;
  await d.page.waitForTimeout(400);
  assert((await sub()) === exp, `giỏ cộng đúng: ${await sub()} = ${exp}`);
  await onlyBtn(d.page).filter({ hasText: "(3)" }).waitFor();
  assert((await dq.count()) >= Math.min(all, 100), "POS: bảng vẽ dần ≥ 100 dòng");
  await shot(d.page, "bang-hang-pos-1440.png");
  await onlyBtn(d.page).click();
  await d.page.waitForTimeout(300);
  assert((await dq.count()) === 3, "POS: lọc chỉ còn 3 hàng đã nhập");
  await shot(d.page, "bang-hang-pos-loc-1440.png");
  // sửa về 0 → bỏ khỏi giỏ
  await qOf(d.page, third).fill("0");
  await d.page.waitForTimeout(300);
  assert((await sub()) === Math.round(1.5 * kg.price) + 3 * unit.price, "POS: số lượng 0 → dòng ra khỏi giỏ");
  assert(/\(2\)/.test(await onlyBtn(d.page).innerText()), "POS: nút lọc còn (2)");
  await onlyBtn(d.page).click();
  // thanh toán theo luồng panel cũ
  await d.page.getByTestId("pos-method-cash").click();
  await d.page.getByRole("button", { name: "Vừa đủ" }).click();
  await d.page.getByTestId("pos-pay").click();
  await d.page.getByRole("button", { name: "Đơn mới" }).waitFor();
  const orders = (await api(d.ctx, "GET", "/orders?limit=5")).items;
  const last = await api(d.ctx, "GET", `/orders/${orders[0].id}`);
  const lines = last.lines ?? last.items ?? [];
  assert(lines.length === 2 && lines.some((l) => (l.productId ?? l.product_id) === kg.id && (l.qtyMilli ?? l.qty_milli) === 1500), `đơn POS ${last.code}: 2 dòng, hàng cân 1,5 kg`);
  await d.page.getByRole("button", { name: "Đơn mới" }).click();
  await d.page.getByTestId("pos-mode-table").waitFor();
  await d.page.reload();
  await d.page.getByTestId("pos-sheet").waitFor();
  ok("POS: nhớ chế độ “Nhập theo bảng” sau khi tải lại");

  // ---- POS 390 ----
  await m.page.goto(BASE + "/pos");
  await m.page.getByRole("radio", { name: "Nhập theo bảng" }).click();
  await m.page.getByTestId("pos-sheet").getByText(`/${all} hàng`).waitFor();
  const mq = m.page.locator("input[data-sheet-qty]");
  await mq.nth(0).click();
  await m.page.keyboard.type("2");
  await m.page.keyboard.press("Enter");
  await m.page.keyboard.type("1");
  await m.page.keyboard.press("Enter");
  await m.page.waitForTimeout(400);
  await onlyBtn(m.page).filter({ hasText: "(2)" }).waitFor();
  ok("390 POS: gõ 2 dòng, Enter xuống dòng");
  await m.page.evaluate(() => window.scrollTo(0, 0));
  await shot(m.page, "bang-hang-pos-390.png");
  await noOverflow(m.page, "POS bảng");
  await onlyBtn(m.page).click();
  await m.page.waitForTimeout(300);
  assert((await mq.count()) === 2, "390 POS: lọc còn 2 hàng");
  await shot(m.page, "bang-hang-pos-loc-390.png");
  await noOverflow(m.page, "POS bảng đang lọc");
  // về 0 hết → thông báo trống thân thiện khi đang lọc
  await mq.nth(0).fill("0"); await mq.nth(0).fill("0");
  await m.page.waitForTimeout(300);
  await m.page.getByText("Chưa nhập số lượng cho hàng nào").waitFor();
  ok("390 POS: đang lọc mà chưa nhập → thông báo trống");
} catch (e) {
  fail(String(e?.stack ?? e));
} finally {
  await browser.close();
}
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong.");
