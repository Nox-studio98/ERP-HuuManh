// Ảnh chụp màn gom NHÓM 1 (Sổ quỹ + Chi phí đầu vào) ở 1440 (sidebar mở + dải icon), 1920 và 390.
// Dùng: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/n1 9721
//       BASE=http://localhost:9721 SEED=1 node scripts/shots-nhom1.mjs
// SEED=1: tạo dữ liệu mẫu (phiếu thu chi, chuyển quỹ, hoá đơn đầu vào, mua dịch vụ) qua API trước khi chụp.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9721";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
const common = { serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const SIZES = {
  "1440": { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common },
  "1440-rail": { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...common },
  "1920": { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, ...common },
  "390": { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...common },
};
const want = (process.env.SIZES ?? Object.keys(SIZES).join(",")).split(",");
const SCREENS = (process.env.ONLY ?? "soquy,soquy-tong,soquy-ngan-hang,soquy-sepay,chiphi,chiphi-dv").split(",");
const PATHS = { soquy: "/finance", "soquy-tong": "/finance?view=tong-quy", "soquy-ngan-hang": "/bank", "soquy-sepay": "/sepay", chiphi: "/purchase-invoices", "chiphi-dv": "/service-purchases" };
const NAME = (s) => (s.startsWith("soquy") ? "gom-soquy" + s.slice(5) : "gom-chiphi" + s.slice(6));

const browser = await chromium.launch();
const errs = [], over = [];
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
  const cats = (await J(page, "GET", "/cash-categories")).body.items;
  const funds = (await J(page, "GET", "/funds")).body.items;
  const cash = funds.find((f) => f.type === "cash") ?? funds[0], bank = funds.find((f) => f.type === "bank");
  const cin = cats.filter((c) => c.direction === "in"), cout = cats.filter((c) => c.direction === "out" && !/lương/i.test(c.name));
  const V = [
    ["in", 0, 6800000, "Nhà hàng Sen Tây Hồ", "Thu nợ khách sỉ"], ["in", 1, 9350000, "Ca #1 · Minh", "Nộp tiền ca"], ["out", 0, 4200000, "Vựa rau Đà Lạt", "Trả NCC phiếu nhập"],
    ["out", 1, 350000, "Xe giao hàng buổi sáng", "Chi phí vận chuyển"], ["out", 2, 180000, "Nhà sách Fahasa", "Giấy in hoá đơn"], ["in", 0, 7120000, "Ca #3 · Hoa", "Nộp tiền ca"],
    ["out", 0, 2600000, "HTX rau sạch Sóc Sơn", "Trả tiền hàng"], ["in", 1, 120000, "Bán thùng carton cũ", "Thu khác"], ["out", 3, 1250000, "Điện lực TP.HCM", "Tiền điện tháng 11"],
  ];
  for (const [d, i, amount, who, note] of V) {
    const list = d === "in" ? cin : cout;
    await J(page, "POST", "/vouchers", { direction: d, fundId: cash.id, categoryId: list[i % list.length].id, amount, counterparty: who, note });
  }
  if (bank) await J(page, "POST", "/fund-transfers", { fromFundId: cash.id, toFundId: bank.id, amount: 5000000, idempotencyKey: "seed-n1-" + Date.now(), note: "Nộp tiền mặt vào ngân hàng" });
  const sups = (await J(page, "GET", "/suppliers?limit=10")).body.items;
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const INV = [[0, "0001284", 0, 48200000], [0, "0001279", 3, 36500000], [1, "0000931", 4, 12800000], [2, "0002210", 6, 5600000], [1, "0000925", 8, 9750000]];
  for (const [s, no, d, amt] of INV) {
    const sup = sups[s % sups.length];
    await J(page, "POST", "/purchase-invoices", { supplierId: sup.id, invoiceNo: no, series: "C26TAA", invoiceDate: day(d), sellerTaxCode: sup.taxCode ?? "031244567" + s, total: Math.round(amt * 1.05), lines: [{ nameRaw: "Hàng hoá theo hoá đơn " + no, qty: 10, unitPrice: amt / 10, vatRateBp: 500 }] });
  }
  const opex = cats.find((c) => c.direction === "out" && c.pnl_line === "opex");
  await J(page, "POST", "/service-purchases", { categoryId: opex.id, subtotal: 4250000, vatAmount: 340000, invoiceRef: "DL-1201", recurring: true });
  await J(page, "POST", "/service-purchases", { categoryId: opex.id, supplierId: sups[0].id, subtotal: 1800000, pay: { amount: 800000, method: "cash", fundId: cash.id } });
  await ctx.close();
  console.log("đã tạo dữ liệu mẫu");
}

for (const tag of want) {
  const ctx = await browser.newContext(SIZES[tag]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errs.push(`[${tag}] pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push(`[${tag}] console ${m.text()}`); });
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400 && !/auth\/me$/.test(r.url())) errs.push(`[${tag}] ${r.status()} ${r.url()}`); });
  await login(page);
  const rail = tag === "1440-rail";
  const isRail = async () => page.evaluate(() => !!document.querySelector(".sidebar.collapsed, [data-collapsed='true']"));
  for (const s of SCREENS) {
    try {
      await page.goto(BASE + PATHS[s]); await page.locator("#main").waitFor();
      if (rail && !(await isRail())) { await page.keyboard.press("Control+b"); await page.waitForTimeout(300); }
      if (!rail && tag !== "390" && (await isRail())) { await page.keyboard.press("Control+b"); await page.waitForTimeout(300); }
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(900);
      const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (w[0] > w[1]) over.push(`[${tag}] ${s}: scrollWidth ${w[0]} > ${w[1]}`);
      await page.screenshot({ path: join(OUT, `${NAME(s)}-${tag}.png`) });
      if ((s === "soquy" || s === "chiphi") && tag !== "1440-rail") {
        const row = page.locator("tbody tr:visible, [data-testid=voucher-card]:visible, [role=listitem]:visible").first();
        if (await row.count()) { await row.click().catch(() => {}); await page.waitForTimeout(900); await page.screenshot({ path: join(OUT, `${NAME(s)}-chi-tiet-${tag}.png`) }); await page.keyboard.press("Escape").catch(() => {}); }
      }
    } catch (e) { errs.push(`[${tag}] ${s}: ${e.message.split("\n")[0]}`); }
  }
  await ctx.close();
}
await browser.close();
if (over.length) console.error("TRÀN NGANG:\n" + over.join("\n"));
if (errs.length) console.error(errs.join("\n"));
console.log("xong");
