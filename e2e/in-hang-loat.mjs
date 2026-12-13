// In hàng loạt: phiếu giao hàng (Đơn sỉ + chi tiết đơn) và hoá đơn (Hoá đơn) → MỘT PDF nhiều trang.
// Cần dữ liệu từ smoke.mjs + b2b.mjs trên cùng DB. Chạy: BASE=http://localhost:9881 OUT=/đường/dẫn/thư-mục node e2e/in-hang-loat.mjs
// Lưu PDF vào $OUT và đổi từng trang thành ảnh bằng pdftoppm (nếu có) để xem tay.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9881";
const OUT = process.env.OUT ?? "/tmp/in-hang-loat";
const USER = process.env.USER_NAME ?? "chu", PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
mkdirSync(OUT, { recursive: true });
let fail = 0;
const check = (ok, msg) => { console.log((ok ? "OK  " : "LỖI ") + msg); if (!ok) fail++; };
// đếm trang bằng pdfinfo (poppler); pdf-lib nén cây trang nên không đếm bằng regex được
const pageCount = (buf) => {
  const f = join(OUT, "_tmp.pdf"); writeFileSync(f, buf);
  return Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [f]).toString())?.[1] ?? 0);
};
const toPng = (file, prefix) => { try { execFileSync("pdftoppm", ["-r", "70", "-png", file, join(OUT, prefix)]); } catch { /* không có pdftoppm */ } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
const page = await ctx.newPage();
await page.goto(BASE + "/");
await page.getByLabel("Tên đăng nhập").fill(USER);
await page.getByLabel("Mật khẩu").fill(PASS);
await page.getByRole("button", { name: "Đăng nhập" }).click();
await page.locator("#main").waitFor();

async function bam(name, urlPart) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(urlPart) && r.request().method() === "POST", { timeout: 60000 }),
    page.getByRole("button", { name }).first().click(),
  ]);
  return { resp, body: await resp.body() };
}

// (a) Đơn sỉ: chọn tất cả → In phiếu giao (N)
await page.goto(BASE + "/b2b-orders?period=all"); await page.locator("#main").waitFor(); await page.waitForTimeout(1500);
await page.locator("th input[type=checkbox], thead [role=checkbox]").first().check().catch(async () => { await page.locator("thead").getByRole("checkbox").first().click(); });
await page.waitForTimeout(300);
const n1 = Number(((await page.getByText(/Đã chọn \d+ đơn/).first().textContent()) ?? "").match(/\d+/)?.[0] ?? 0);
check(n1 > 1, `chọn ${n1} đơn trên danh sách`);
await page.screenshot({ path: join(OUT, "ui-orderlist-chon.png") });
const a = await bam(/^In phiếu giao \(\d+\)/, "/b2b/print/delivery-notes");
check(a.resp.status() === 200 && (a.resp.headers()["content-type"] ?? "").includes("pdf"), "phiếu giao hàng loạt trả PDF");
const nA = Number(a.resp.headers()["x-print-count"] ?? 0);
check(nA === n1 && pageCount(a.body) >= nA, `PDF phiếu giao: ${nA} phiếu, ${pageCount(a.body)} trang (đã chọn ${n1})`);
writeFileSync(join(OUT, "phieu-giao.pdf"), a.body); toPng(join(OUT, "phieu-giao.pdf"), "phieu-giao");

// (b) Hoá đơn
await page.goto(BASE + "/invoices"); await page.locator("#main").waitFor(); await page.waitForTimeout(1500);
await page.locator("thead").getByRole("checkbox").first().click();
await page.waitForTimeout(300);
const n2 = Number(((await page.getByText(/Đã chọn \d+ hoá đơn/).first().textContent()) ?? "").match(/\d+/)?.[0] ?? 0);
check(n2 > 0, `chọn ${n2} hoá đơn`);
const b = await bam(/^In hoá đơn \(\d+\)/, "/invoices/print");
check(b.resp.status() === 200 && (b.resp.headers()["content-type"] ?? "").includes("pdf"), "hoá đơn hàng loạt trả PDF");
const nB = Number(b.resp.headers()["x-print-count"] ?? 0);
check(nB >= 1 && pageCount(b.body) >= nB, `PDF hoá đơn: ${nB} hoá đơn, ${pageCount(b.body)} trang`);
writeFileSync(join(OUT, "hoa-don.pdf"), b.body); toPng(join(OUT, "hoa-don.pdf"), "hoa-don");

// (c) Chi tiết đơn: nút In phiếu giao
const id = await page.evaluate(async () => { const r = await fetch("/api/v1/b2b/orders?limit=1"); const j = await r.json(); return (j.items ?? j.rows ?? j)[0]?.id; });
await page.goto(BASE + `/b2b-orders/${id}`); await page.locator("#main").waitFor(); await page.waitForTimeout(1200);
await page.screenshot({ path: join(OUT, "ui-orderdetail.png") });
const c = await bam("In phiếu giao", "/b2b/print/delivery-notes");
check(c.resp.status() === 200 && pageCount(c.body) === 1, "chi tiết đơn: in 1 phiếu giao = 1 trang");
writeFileSync(join(OUT, "phieu-giao-1.pdf"), c.body); toPng(join(OUT, "phieu-giao-1.pdf"), "phieu-giao-1");

// (d) Màn Hoá đơn gộp (/orders): Chọn nhiều → In hoá đơn A4 (N) → POST /orders/print
await page.goto(BASE + "/orders"); await page.locator("#main").waitFor(); await page.waitForTimeout(1200);
await page.getByTestId("orders-picking-btn").click();
await page.getByRole("button", { name: "Chọn tất cả đang hiển thị" }).click();
await page.waitForTimeout(300);
const d = await bam(/^In hoá đơn A4 \(\d+\)/, "/orders/print");
check(d.resp.status() === 200 && (d.resp.headers()["content-type"] ?? "").includes("pdf"), "Hoá đơn /orders in A4 hàng loạt trả PDF");
const nD = Number(d.resp.headers()["x-print-count"] ?? 0);
check(nD >= 1 && pageCount(d.body) >= nD, `PDF hoá đơn A4: ${nD} phiếu, ${pageCount(d.body)} trang`);
writeFileSync(join(OUT, "hoa-don-a4-hang-loat.pdf"), d.body); toPng(join(OUT, "hoa-don-a4-hang-loat.pdf"), "hoa-don-a4-hang-loat");

await browser.close();
console.log(fail ? `\nE2E FAIL (${fail})` : "\nE2E PASS");
process.exit(fail ? 1 : 0);
