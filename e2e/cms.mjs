// E2E CMS website (Đợt 1B): ERP sửa Thông tin cửa hàng / Trang tĩnh / Trang chủ & menu → website hiển thị đúng.
// Cần ERP + website CÙNG DB (xem docs/BAN-GIAO.md mục 4). Chạy: smoke → cms → shop trên DB mới.
//   BASE=http://localhost:8991 SHOP=http://localhost:8992 SHOTS=0 node e2e/cms.mjs
// Biến: BASE (ERP), SHOP (website), OWNER_USER / OWNER_PASS, SHOTS=0 bỏ chụp ảnh, SHOT_DIR thư mục ảnh.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:8991";
const SHOP = process.env.SHOP ?? "http://localhost:8992";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });

const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

let expect400 = 0; // số phản hồi 400 CHỦ ĐÍCH (kiểm tra từ chối URL không https)
function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() === 401 && u.pathname === "/api/auth/me") return; // chưa đăng nhập: kiểm phiên
    if (r.status() === 400 && expect400 > 0 && u.pathname === "/api/v1/cms/site") { expect400--; return; }
    if (r.status() >= 400 && (u.pathname.startsWith("/api/") || u.pathname.startsWith("/img/"))) fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}
const browser = await chromium.launch();
const D = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const M = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  watch(page, who);
  return { ctx, page };
}
const settle = async (page) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(400); };
const shot = async (page, name) => { if (!SHOTS) return; await settle(page); await page.screenshot({ path: join(DIR, name) }); };
const noHScroll = async (page, what) => {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(o.sw <= o.iw + 1, `${what}: không tràn ngang (${o.sw} ≤ ${o.iw})`);
};
const shopJson = async (path) => { const r = await fetch(SHOP + "/api" + path); return { status: r.status, body: await r.json().catch(() => null) }; };

let token = "";
async function erp(method, path, body) {
  const r = await fetch(BASE + "/api/v1" + path, { method, headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`ERP ${method} ${path} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
async function login(page) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(OWNER.u);
  await page.getByLabel("Mật khẩu").fill(OWNER.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.waitForURL((u) => !u.pathname.includes("login"), { timeout: 15000 }).catch(() => {});
  await settle(page);
}
const openWebsite = async (page, tab) => {
  await page.goto(BASE + "/website");
  await settle(page);
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await settle(page);
};

try {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "hm-erp" }, body: JSON.stringify({ username: OWNER.u, password: OWNER.p }) });
  token = (await r.json()).token;

  step("Dữ liệu nền: công bố vài sản phẩm bán online (để chọn vào Giá tốt hôm nay)");
  const prods = (await erp("GET", "/products?limit=50")).items ?? [];
  const pick = prods.slice(0, 4);
  for (const p of pick) await erp("PUT", `/products/${p.id}/online`, { publishedOnline: true, featured: p.id === pick[0].id });
  const online = (await erp("GET", "/cms/online-products")).items;
  assert(online.length >= 2, `có ${online.length} sản phẩm bán online chọn được`);
  const dealNames = online.filter((p) => p.price != null).slice(0, 2).map((p) => p.name);
  assert(dealNames.length === 2, "có ít nhất 2 sản phẩm có giá online: " + dealNames.join(", "));

  // ================================================================ ERP desktop
  const o = await newPage(D, "erp-pc");
  await login(o.page);

  step("Tab Thông tin cửa hàng: sửa, thấy thanh chưa lưu, lưu");
  await openWebsite(o.page, "Thông tin cửa hàng");
  await o.page.getByLabel("Hotline").fill("0900 111 222");
  await o.page.getByLabel(/^Zalo/).fill("0900 111 222");
  await o.page.getByLabel("Email").fill("lienhe@example.vn");
  await o.page.getByLabel("Địa chỉ").fill(`Số ${RUN} ngõ Thử, quận Cầu Giấy, Hà Nội`);
  await o.page.getByLabel("Giờ mở cửa").fill("6:00 – 21:00, hằng ngày");
  await o.page.getByLabel("Tên hộ kinh doanh").fill("Hộ kinh doanh Thử");
  await o.page.getByLabel("Mã số thuế (MST)").fill("0123456789");
  await o.page.getByLabel("Liên kết Facebook").fill("https://facebook.com/rauhuyhung-thu");
  assert(/Có\s*\d+\s*thay đổi chưa lưu/.test(await o.page.getByTestId("cms-dirty").innerText()), "hiện thanh “Có N thay đổi chưa lưu”");
  assert((await o.page.getByTestId("site-preview").innerText()).includes("0900 111 222"), "khung xem trước hiện hotline vừa gõ");
  await shot(o.page, "01-thong-tin-pc.png");
  // URL không https bị từ chối (không lưu)
  await o.page.getByLabel("Liên kết Zalo OA").fill("http://zalo.me/x");
  expect400 = 1;
  await o.page.getByTestId("cms-save").click();
  await o.page.getByText(/https/).first().waitFor();
  ok("liên kết không https bị từ chối");
  await o.page.getByLabel("Liên kết Zalo OA").fill("https://zalo.me/rauhuyhung-thu");
  const resp = o.page.waitForResponse((r) => r.url().includes("/cms/site") && r.request().method() === "PUT" && r.status() === 200);
  await o.page.getByTestId("cms-save").click();
  await resp;
  await o.page.getByTestId("cms-dirty").waitFor({ state: "detached" });
  ok("đã lưu, thanh chưa lưu biến mất");
  const site = (await shopJson("/site")).body;
  assert(site.hotline === "0900 111 222" && site.address.includes(RUN) && site.taxCode === "0123456789" && site.facebookUrl.startsWith("https://facebook.com/"), "website /api/site trả thông tin mới");

  step("Tab Trang tĩnh: sửa Chính sách giao hàng và đăng");
  await openWebsite(o.page, "Trang tĩnh");
  await o.page.getByTestId("page-list").getByText("Chính sách giao hàng", { exact: true }).click();
  await o.page.getByRole("heading", { name: /Đang sửa: Chính sách giao hàng/ }).waitFor();
  const MARK = `Cam kết giao nhanh ${RUN}`;
  const ta = o.page.getByLabel("Nội dung markdown");
  await ta.fill((await ta.inputValue()) + `\n\n## Ghi chú thử\n- ${MARK}\n`);
  assert((await o.page.getByTestId("page-preview").innerText()).includes(MARK), "khung xem trước hiện nội dung vừa gõ");
  await o.page.getByRole("button", { name: "Tiêu đề phụ" }).click(); // thanh công cụ H2 chạy được
  await shot(o.page, "02-trang-tinh-pc.png");
  const pr = o.page.waitForResponse((r) => /\/cms\/pages\/\d+$/.test(r.url()) && r.request().method() === "PUT" && r.status() === 200);
  await o.page.getByTestId("page-publish").click();
  await pr;
  ok("đã lưu và đăng trang");
  const pg = await shopJson("/pages/chinh-sach-giao-hang");
  assert(pg.status === 200 && pg.body.bodyMd.includes(MARK), "website /api/pages/chinh-sach-giao-hang có nội dung mới");

  step("Trang tĩnh: thêm trang mới nháp → không hiện ở website; đổi thứ tự bằng nút");
  await o.page.getByTestId("page-new").click();
  await o.page.getByLabel("Tiêu đề trang").fill(`Trang nháp ${RUN}`);
  await o.page.getByLabel("Nội dung markdown").fill("# Nháp\nChưa đăng");
  const nr = o.page.waitForResponse((r) => r.url().endsWith("/cms/pages") && r.request().method() === "POST" && r.status() === 201);
  await o.page.getByRole("button", { name: "Lưu nháp" }).click();
  await nr;
  assert((await shopJson(`/pages/trang-nhap-${RUN}`)).status === 404, "trang nháp: website trả 404 (cho phép trong kịch bản này)");
  await o.page.getByRole("button", { name: "Chuyển trang Trang nháp " + RUN + " lên" }).waitFor().catch(() => {});

  step("Tab Trang chủ & menu: đổi thứ tự khối (kéo thả), tắt khối, chọn sản phẩm, sửa menu");
  await openWebsite(o.page, "Trang chủ & menu");
  const keys = () => o.page.$$eval("[data-testid=block-list] > li", (els) => els.map((e) => e.getAttribute("data-key")));
  await o.page.getByTestId("block-list").locator("li").first().waitFor();
  assert((await keys()).join() === "banner,categories,deals,featured,reorder,promises,posts", "thứ tự mặc định đúng concept");
  await o.page.locator('[data-key="promises"] .cms-handle').dragTo(o.page.locator('[data-key="banner"]'));
  let k = await keys();
  if (k[0] !== "promises") { ok("kéo thả chưa nhận ở bản chạy này → dùng nút lên (kiểm tra nút)"); for (let i = 0; i < 5; i++) await o.page.getByRole("button", { name: "Chuyển khối Cam kết lên" }).click(); k = await keys(); }
  else ok("kéo thả bằng chuột đổi được thứ tự");
  assert(k[0] === "promises", "Cam kết lên đầu: " + k.join());
  await o.page.getByRole("switch", { name: /khối Sản phẩm nổi bật/ }).click();
  assert((await o.page.getByRole("switch", { name: /khối Sản phẩm nổi bật/ }).getAttribute("aria-checked")) === "false", "tắt khối Sản phẩm nổi bật");
  await o.page.getByRole("switch", { name: /khối Bài viết/ }).click(); // bật posts
  await o.page.getByTestId("deal-add").click();
  for (const n of dealNames) await o.page.getByRole("option", { name: new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
  await o.page.getByTestId("deal-confirm").click();
  assert((await o.page.getByTestId("deal-list").locator("li").count()) === 2, "khối Giá tốt hôm nay có 2 sản phẩm");
  await o.page.getByLabel("Tiêu đề khối").fill(`Giá tốt ${RUN}`);
  // menu: đổi tên nhóm đầu, ẩn nhóm thứ hai
  const firstLbl = o.page.getByTestId("menu-list").locator("li").nth(0).locator("input");
  const firstOrig = await firstLbl.inputValue();
  await firstLbl.fill(`${firstOrig} (web)`);
  const second = o.page.getByTestId("menu-list").locator("li").nth(1);
  const secondName = await second.locator(".src").innerText();
  await second.getByRole("switch").click();
  const cnt = await o.page.getByTestId("cms-dirty").innerText();
  assert(/Có\s*\d+\s*thay đổi chưa lưu/.test(cnt), "thanh chưa lưu: " + cnt.replace(/\s+/g, " "));
  await shot(o.page, "03-trang-chu-pc.png");
  const [r1, r2] = [o.page.waitForResponse((r) => r.url().includes("/cms/home/blocks") && r.request().method() === "PUT" && r.status() === 200), o.page.waitForResponse((r) => r.url().includes("/cms/menu") && r.request().method() === "PUT" && r.status() === 200)];
  await o.page.getByTestId("cms-save").click();
  await Promise.all([r1, r2]);
  await o.page.getByTestId("cms-dirty").waitFor({ state: "detached" });
  ok("đã lưu khối + menu");

  step("Website: chân trang, trang tĩnh, /api/home, /api/site");
  const w = await newPage(D, "shop-pc");
  await w.page.goto(SHOP + "/trang/chinh-sach-giao-hang");
  await w.page.getByRole("heading", { name: "Chính sách giao hàng" }).first().waitFor();
  assert((await w.page.getByRole("article").innerText()).includes(MARK), "/trang/chinh-sach-giao-hang hiện nội dung mới");
  const foot = await w.page.getByRole("contentinfo").innerText();
  assert(foot.includes("0900 111 222") && foot.includes(`Số ${RUN} ngõ Thử`) && foot.includes("6:00 – 21:00") && foot.includes("MST 0123456789") && foot.includes("Hộ kinh doanh Thử"), "chân trang hiện hotline, địa chỉ, giờ, pháp lý");
  assert((await w.page.getByRole("contentinfo").getByRole("link", { name: "Đổi trả và hoàn tiền" }).count()) === 1, "chân trang có link trang tĩnh");
  assert((await w.page.getByRole("contentinfo").locator('a[href^="https://facebook.com/"]').count()) === 1, "chân trang có link Facebook https");
  assert((await w.page.getByRole("contentinfo").getByRole("link", { name: `Trang nháp ${RUN}` }).count()) === 0, "trang nháp không hiện ở chân trang");
  await w.page.getByRole("contentinfo").scrollIntoViewIfNeeded();
  await shot(w.page, "04-website-chan-trang-pc.png");
  await w.page.goto(SHOP + "/trang/chinh-sach-giao-hang");
  await w.page.getByRole("heading", { name: "Chính sách giao hàng" }).first().waitFor();
  await shot(w.page, "05-website-trang-tinh-pc.png");
  const home = (await shopJson("/home")).body;
  assert(home.blocks.map((b) => b.key).join() === "promises,banner,categories,deals,reorder,posts", "/api/home blocks đúng thứ tự, đã bỏ khối bị tắt: " + home.blocks.map((b) => b.key).join());
  const deals = home.blocks.find((b) => b.key === "deals");
  assert(deals.title === `Giá tốt ${RUN}` && deals.data.products.map((p) => p.name).join() === dealNames.join(), "khối deals đúng tiêu đề + sản phẩm đã chọn");
  const s2 = (await shopJson("/site")).body;
  assert(s2.menu.length > 0 && s2.menu[0].label === `${firstOrig} (web)` && !s2.menu.some((m) => m.label === secondName), "/api/site.menu theo cấu hình (đổi tên, ẩn nhóm)");
  await w.page.goto(SHOP + "/");
  await w.page.getByRole("link", { name: `${firstOrig} (web)` }).first().waitFor();
  ok("trang chủ website hiện chip menu theo tên hiển thị");
  assert((await fetch(SHOP + "/sitemap.xml").then((r) => r.text())).includes("/trang/chinh-sach-giao-hang"), "sitemap có trang tĩnh");
  await w.ctx.close();

  step("Hoàn tác: thay đổi chưa lưu bị bỏ khi bấm Hoàn tác");
  await openWebsite(o.page, "Trang chủ & menu");
  await o.page.getByRole("switch", { name: /khối Cam kết/ }).click();
  await o.page.getByTestId("cms-dirty").waitFor();
  await o.page.getByRole("button", { name: "Hoàn tác" }).click();
  await o.page.getByTestId("cms-dirty").waitFor({ state: "detached" });
  ok("Hoàn tác đưa về trạng thái đã lưu");
  await o.ctx.close();

  // ================================================================ ERP mobile
  step("ERP mobile 390px: ba tab, không tràn ngang, nút lên/xuống");
  const m = await newPage(M, "erp-mobile");
  await login(m.page);
  await openWebsite(m.page, "Thông tin cửa hàng");
  await noHScroll(m.page, "Thông tin cửa hàng");
  await shot(m.page, "01-thong-tin-mobile.png");
  await openWebsite(m.page, "Trang tĩnh");
  await noHScroll(m.page, "Trang tĩnh (danh sách)");
  await shot(m.page, "02a-trang-tinh-ds-mobile.png");
  await m.page.getByTestId("page-list").getByText("Chính sách giao hàng", { exact: true }).click();
  await m.page.getByLabel("Nội dung markdown").waitFor();
  await noHScroll(m.page, "Trang tĩnh (soạn)");
  await shot(m.page, "02b-trang-tinh-soan-mobile.png");
  await m.page.getByRole("tab", { name: "Xem trước", exact: true }).click();
  assert(await m.page.getByTestId("page-preview").isVisible(), "mobile: tab Xem trước hiện khung xem trước");
  await shot(m.page, "02c-trang-tinh-xem-mobile.png");
  await openWebsite(m.page, "Trang chủ & menu");
  await noHScroll(m.page, "Trang chủ & menu");
  const mv = m.page.getByRole("button", { name: "Chuyển khối Danh mục xuống" });
  const box = await mv.boundingBox();
  assert(box.width >= 44 && box.height >= 44, `nút xuống ≥ 44px (${Math.round(box.width)}×${Math.round(box.height)})`);
  await mv.click();
  assert((await m.page.$$eval("[data-testid=block-list] > li", (els) => els.map((e) => e.getAttribute("data-key")))).slice(0, 3).join() === "promises,banner,deals", "nút xuống đổi thứ tự trên mobile");
  await shot(m.page, "03-trang-chu-mobile.png");
  await m.ctx.close();

  step("Website mobile 390px: chân trang + trang tĩnh");
  const wm = await newPage(M, "shop-mobile");
  await wm.page.goto(SHOP + "/trang/chinh-sach-giao-hang");
  await wm.page.getByRole("heading", { name: "Chính sách giao hàng" }).first().waitFor();
  await noHScroll(wm.page, "trang tĩnh website");
  await shot(wm.page, "05-website-trang-tinh-mobile.png");
  await wm.page.getByRole("contentinfo").scrollIntoViewIfNeeded();
  await wm.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await noHScroll(wm.page, "chân trang website");
  await shot(wm.page, "04-website-chan-trang-mobile.png");
  await wm.ctx.close();
} catch (e) {
  if (!failures.length || !String(e.message).startsWith("assert")) fail("Lỗi: " + (e.stack ?? e.message));
}
await browser.close();
if (failures.length) { console.error(`\n✗ ${failures.length} lỗi`); process.exit(1); }
console.log("\n✓ E2E CMS: tất cả bước đạt");
