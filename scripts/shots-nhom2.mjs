// Ảnh chụp màn gom NHÓM 2 (Ca bán hàng + Khách hàng) ở 1440, 1920 và 390, sau khi sửa lệch concept.
// Dùng: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/f2 9732
//       BASE=http://localhost:9732 SEED=1 node scripts/shots-nhom2.mjs
// SEED=1: tạo vài ca (một ca lệch, một ca khớp, một ca đang mở) qua API trước khi chụp.
// Kèm kiểm tên truy cập của các nút "Thêm khách hàng", "Thu / chi két trong ca", "Chốt ca".
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9732";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const SIZES = {
  "1440": { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common },
  "1920": { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, ...common },
  "390": { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common },
};
const want = (process.env.SIZES ?? Object.keys(SIZES).join(",")).split(",");

const browser = await chromium.launch();
const errs = [], over = [], a11y = [];
const J = async (page, method, path, body) => {
  const r = await page.request.fetch(BASE + "/api/v1" + path, { method, data: body, headers: { "X-Requested-With": "hm-erp", "content-type": "application/json" } });
  const t = await r.text();
  return { status: r.status(), body: t ? JSON.parse(t) : null };
};
const login = async (page) => {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill("chu");
  await page.getByLabel("Mật khẩu").fill(PASS);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
};

if (process.env.SEED === "1") {
  const ctx = await browser.newContext(SIZES["1440"]);
  const page = await ctx.newPage();
  await login(page);
  const cur = (await J(page, "GET", "/shifts/current")).body?.shift;
  if (!cur) {
    for (const [open, counted, why] of [[2000000, 1950000, "Thiếu tiền lẻ trả khách"], [1500000, 1500000]]) {
      const s = (await J(page, "POST", "/shifts/open", { openingCash: open })).body;
      const id = s?.shift?.id ?? s?.id;
      const r = await J(page, "POST", `/shifts/${id}/close`, { countedCash: counted, ...(why ? { diffReason: why } : {}) });
      if (r.status >= 400) console.error("chốt ca lỗi", r.status, JSON.stringify(r.body));
    }
    await J(page, "POST", "/shifts/open", { openingCash: 2000000 });
  }
  // Khách mẫu: vài khách lẻ, hai khách sỉ nhiều chi nhánh (tên dài để kiểm cắt chữ)
  const groups = (await J(page, "GET", "/customer-groups")).body?.items ?? [];
  const si1 = groups.find((g) => g.code === "si_1")?.id;
  for (const [name, phone] of [["Chị Hoa", "0911000001"], ["Anh Minh Tuấn", "0911000002"], ["Cô Lan Phương", "0911000003"]])
    await J(page, "POST", "/customers", { type: "retail", name, phone });
  for (const [name, n] of [["Công ty TNHH Nhà hàng Hương Sen Việt", 3], ["Chuỗi cà phê Mộc Trà", 2]]) {
    const r = await J(page, "POST", "/customers", { type: "b2b", name, customerGroupId: si1, creditLimit: 5000000, paymentTermsDays: 7, creditReason: "mẫu",
      contacts: [{ name: "Chị Lan", isReceiver: true }],
      addresses: Array.from({ length: n }, (_, i) => ({ label: `Chi nhánh ${i + 1}`, address: `${i + 1} Lê Lợi, Q.1`, receiverContactIndex: 0, isDefault: i === 0 })) });
    if (r.status >= 400) console.error("tạo khách sỉ lỗi", r.status, JSON.stringify(r.body));
  }
  await ctx.close();
  console.log("đã tạo ca mẫu");
}

const shot = async (page, tag, name) => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(900);
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  if (w[0] > w[1]) over.push(`[${tag}] ${name}: scrollWidth ${w[0]} > ${w[1]}`);
  await page.screenshot({ path: join(OUT, `${name}-${tag}.png`) });
};
const nameOf = async (loc) => (await loc.count()) ? loc.first().evaluate((el) => el.getAttribute("aria-label") ?? el.textContent) : null;

for (const tag of want) {
  const ctx = await browser.newContext(SIZES[tag]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errs.push(`[${tag}] pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(`[${tag}] console ${m.text()}`); });
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400 && !/auth\/me$/.test(r.url())) errs.push(`[${tag}] ${r.status()} ${r.url()}`); });
  await login(page);
  const go = async (p) => { await page.goto(BASE + p); await page.locator("#main").waitFor(); };
  try {
    await go("/shift-history"); await shot(page, tag, "gom-ca-lich-su");
    await go("/shift-close"); await shot(page, tag, "gom-ca-chot");
    for (const n of ["Thu / chi két trong ca", "Chốt ca"]) {
      const b = page.getByRole("button", { name: n, exact: true });
      a11y.push(`[${tag}] nút "${n}": ${(await b.count()) ? "có tên truy cập đúng" : "KHÔNG tìm thấy theo tên"}`);
    }
    await go("/khach-hang"); await shot(page, tag, "gom-khach");
    const add = page.getByRole("button", { name: "Thêm khách hàng", exact: true });
    a11y.push(`[${tag}] nút "Thêm khách hàng": ${(await add.count()) ? "có tên truy cập đúng" : "KHÔNG tìm thấy theo tên"} (${await nameOf(page.locator("button[aria-label='Thêm khách hàng']"))})`);
    if (tag !== "390") {
      // Mở rộng dòng khách sỉ đầu tiên, rồi khách lẻ đầu tiên
      await go("/khach-hang?type=b2b");
      const nm = page.locator("#main table tbody tr").first().getByRole("button").first();
      await nm.click(); await shot(page, tag, "gom-khach-mo-dong-si");
      for (const t of ["Chi nhánh", "Công nợ", "Bảng giá"]) {
        const tb = page.locator("#main tbody").getByRole("button", { name: t }).first();
        if (await tb.count()) { await tb.click(); await shot(page, tag, `gom-khach-mo-dong-si-${t === "Chi nhánh" ? "chi-nhanh" : t === "Công nợ" ? "cong-no" : "bang-gia"}`); }
      }
      await go("/khach-hang?type=retail");
      await page.locator("#main table tbody tr").first().getByRole("button").first().click(); await shot(page, tag, "gom-khach-mo-dong-le");
    } else {
      await page.getByRole("button", { name: "Lọc" }).click(); await page.waitForTimeout(500); await shot(page, tag, "gom-khach-loc");
      await page.keyboard.press("Escape");
    }
    await go("/shop-accounts"); await shot(page, tag, "gom-khach-tai-khoan-web");
  } catch (e) { errs.push(`[${tag}] ${e.message.split("\n")[0]}`); }
  await ctx.close();
}
await browser.close();
console.log(a11y.join("\n"));
if (over.length) console.error("TRÀN NGANG:\n" + over.join("\n"));
if (errs.length) console.error(errs.join("\n"));
console.log("xong");
