// Ảnh "Công nợ theo công ty (MST) / theo cơ sở" + thẻ "Công nợ phải thu" ở Tổng quan, 1440 và 390.
// Dựng DB:  npm run build && bash scripts/e2e-db.sh .wrangler/e-congno 9951
// Chạy:     BASE=http://localhost:9951 PERSIST=.wrangler/e-congno node e2e/cong-no-mst-shots.mjs   (SHOT_DIR mặc định docs/screenshots)
// Hoá đơn mẫu ghi thẳng vào D1 local (wrangler d1 execute) để có nợ theo từng cơ sở, quá hạn, vượt hạn mức, trùng MST.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9951";
const PERSIST = process.env.PERSIST ?? ".wrangler/e-congno";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const DIR = process.env.SHOT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(DIR, { recursive: true });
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
const shot = async (page, name) => {
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(DIR, name) });
  console.log("  ảnh " + name);
};
const noOverflow = async (page, what) => {
  const sw = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw.sw <= sw.iw + 1, `${what}: không tràn ngang (${sw.sw} ≤ ${sw.iw})`);
};
const day = (n) => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0, 10);

try {
  const d = await newPage(1440, 900);
  // ---- dữ liệu: 4 khách sỉ, nhiều cơ sở, hai khách cùng MST ----
  const mk = async (name, taxCode, creditLimit, branches) =>
    api(d.ctx, "POST", "/customers", {
      name, type: "b2b", customerGroupId: 1, taxCode, creditLimit, paymentTermsDays: 15,
      contacts: [{ name: "Kế toán", phone: "0900000001", isReceiver: true }],
      addresses: branches.map((label, i) => ({ label, address: `${i + 1} ${label}`, isDefault: i === 0 })),
    });
  const sen = await mk("Công ty TNHH Sen Vàng", "0101234567", 20_000_000, ["CN Quảng An", "CN Lạc Long Quân", "CN Kim Mã"]);
  const bep = await mk("Chuỗi Bếp Ăn Hoà Bình", "0309998887", 50_000_000, ["Bếp trung tâm Láng", "Bếp Cầu Giấy"]);
  const la = await mk("Nhà hàng Lá Chuối", "0101234567", 15_000_000, ["Cơ sở Tây Hồ"]);
  const moc = await mk("Cafe Mộc Hàng Bè", "0312345678", 10_000_000, ["Hàng Bè"]);
  ok("tạo 4 khách sỉ (Sen Vàng và Lá Chuối cùng MST)");
  const rows = [
    [sen.id, 0, -24, 6_850_000], [sen.id, 0, 6, 3_200_000], [sen.id, 1, -9, 8_400_000], [sen.id, 2, 3, 2_750_000], [sen.id, null, -40, 1_900_000],
    [bep.id, 0, -5, 12_300_000], [bep.id, 1, 8, 9_600_000], [bep.id, 1, 12, 4_150_000],
    [la.id, 0, 10, 5_400_000], [la.id, null, -2, 750_000],
    [moc.id, 0, 14, 2_380_000],
  ];
  const sql = rows.map(([cid, br, due, amt], i) =>
    `INSERT INTO invoices(code, customer_id, issue_date, due_date, subtotal, total, address_id) VALUES ('HDB-CN-${String(i + 1).padStart(3, "0")}', ${cid}, '${day(due - 15)}', '${day(due)}', ${amt}, ${amt}, ${br == null ? "NULL" : `(SELECT id FROM customer_addresses WHERE customer_id = ${cid} ORDER BY id LIMIT 1 OFFSET ${br})`});`,
  ).join("\n");
  const f = join(tmpdir(), `cong-no-${Date.now()}.sql`);
  writeFileSync(f, sql);
  execSync(`npx wrangler d1 execute DB --local --persist-to ${PERSIST} --file ${f}`, { stdio: "ignore" });
  await api(d.ctx, "POST", "/debts/payments", { direction: "in", partnerType: "customer", partnerId: bep.id, fundId: 1, amount: 2_000_000, method: "cash" });
  ok("ghi 11 hoá đơn theo cơ sở + 1 phiếu thu trả trước");

  const s = await api(d.ctx, "GET", "/debts/summary?group=company");
  const b = await api(d.ctx, "GET", "/debts/summary?group=branch");
  assert(s.totals.outstanding === b.totals.outstanding, `tổng theo công ty = tổng theo cơ sở (${s.totals.outstanding})`);
  assert(s.items.find((x) => x.customerId === la.id)?.dupTaxCode === true, "Lá Chuối được gắn cờ trùng MST");

  // ---- 1440: theo công ty + mở chi tiết Sen Vàng ----
  await d.page.goto(BASE + "/debts");
  await d.page.getByRole("button", { name: /Công ty TNHH Sen Vàng/ }).first().click();
  await d.page.getByText("Dư nợ theo chi nhánh").waitFor();
  await noOverflow(d.page, "công nợ theo công ty 1440");
  await shot(d.page, "cong-no-cong-ty-1440.png");
  await d.page.getByRole("button", { name: "Đóng" }).first().click();
  await d.page.getByRole("radio", { name: "Theo cơ sở" }).click().catch(async () => d.page.getByText("Theo cơ sở", { exact: true }).click());
  await d.page.getByText("Chưa gán cơ sở").first().waitFor();
  await noOverflow(d.page, "công nợ theo cơ sở 1440");
  await shot(d.page, "cong-no-co-so-1440.png");
  // tìm theo MST
  await d.page.getByRole("textbox", { name: "Tìm khách" }).fill("0309998887");
  await d.page.waitForTimeout(800);
  assert(!(await d.page.getByText("Công ty TNHH Sen Vàng").first().isVisible()) && await d.page.getByText("Bếp Cầu Giấy").first().isVisible(), "tìm theo MST chỉ còn Bếp Hoà Bình");

  // ---- Tổng quan 1440 ----
  await d.page.goto(BASE + "/");
  const card = d.page.getByText("Công nợ phải thu", { exact: true }).first();
  await card.waitFor();
  await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await d.page.evaluate(() => document.querySelector("#main")?.scrollBy(0, -80) ?? window.scrollBy(0, -80));
  await noOverflow(d.page, "tổng quan 1440");
  await shot(d.page, "tong-quan-cong-no-1440.png");

  // ---- 390 ----
  const m = await newPage(390, 844, true);
  await m.page.goto(BASE + "/debts");
  await m.page.getByText("Công ty TNHH Sen Vàng").first().waitFor();
  await noOverflow(m.page, "công nợ theo công ty 390");
  await shot(m.page, "cong-no-cong-ty-390.png");
  await m.page.goto(BASE + "/debts?group=branch");
  await m.page.getByText("Chưa gán cơ sở").first().waitFor();
  await noOverflow(m.page, "công nợ theo cơ sở 390");
  await shot(m.page, "cong-no-co-so-390.png");
  await m.page.goto(BASE + "/");
  const mc = m.page.getByText("Công nợ phải thu", { exact: true }).first();
  await mc.waitFor();
  await mc.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await m.page.evaluate(() => document.querySelector("#main")?.scrollBy(0, -90) ?? window.scrollBy(0, -90));
  await noOverflow(m.page, "tổng quan 390");
  await shot(m.page, "tong-quan-cong-no-390.png");

  // ---- Sửa khách: cảnh báo trùng MST có nút mở hồ sơ kia ----
  await d.page.goto(BASE + `/khach-hang/${la.id}`);
  await d.page.getByRole("button", { name: /^Sửa/ }).first().click();
  await d.page.getByText(/MST này đã có ở khách/).waitFor();
  ok("hộp thoại sửa khách cảnh báo trùng MST");
  await shot(d.page, "khach-trung-mst-1440.png");
} catch (e) {
  fail("EXCEPTION: " + (e.stack ?? e.message).split("\n").slice(0, 4).join(" | "));
}
await browser.close();
if (failures.length) { console.error(`\n${failures.length} lỗi`); process.exit(1); }
console.log("\nXong.");
