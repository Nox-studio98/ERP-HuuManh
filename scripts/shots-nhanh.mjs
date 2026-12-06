// Ảnh chụp đợt "thao tác nhanh" (PR E) ở 1440 và 390 (deviceScaleFactor 1).
// Dùng: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/f-nhanh 8889
//       BASE=http://localhost:8889 SEED=1 node scripts/shots-nhom4.mjs      (nhân viên, lịch ca, yêu cầu bổ sung công)
//       BASE=http://localhost:8889 PERSIST=.wrangler/f-nhanh SEED=1 node scripts/shots-nhanh.mjs
// SEED=1 (một lần trên DB mới): yêu cầu duyệt mẫu, nghỉ phép / tăng ca chờ duyệt, phiếu thu chi, đơn sỉ chờ soạn.
// Ảnh ra docs/screenshots/nhanh-*.png
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const req = createRequire(import.meta.url);
let pw; try { pw = req("playwright"); } catch { pw = createRequire("/opt/node-tools/node_modules/")("playwright"); }
const { chromium } = pw;
const BASE = process.env.BASE ?? "http://localhost:8889";
const PERSIST = process.env.PERSIST ?? ".wrangler/f-nhanh";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
const SEED = process.env.SEED === "1";
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const TZ = "Asia/Ho_Chi_Minh";
const vnDate = (off = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + off * 86400000));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const vp = (w, h, mob) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: !!mob, hasTouch: !!mob, serviceWorkers: "block", locale: "vi-VN", timezoneId: TZ });
const errs = [];
async function open(w, h, mob) {
  const ctx = await browser.newContext(vp(w, h, mob)); const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errs.push("pageerror " + e.message));
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill("chu"); await page.getByLabel("Mật khẩu").fill(PASS);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const api = async (ctx, m, p, data) => { const r = await ctx.request[m](BASE + "/api/v1" + p, { headers: hdr, data }); if (!r.ok()) throw new Error(`${m} ${p} ${r.status()} ${await r.text()}`); return r.json(); };
const sql = (q) => execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", PERSIST, "--command", q], { stdio: "pipe" });
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); await page.waitForTimeout(700); };
const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: join(OUT, name) }); console.log("  ảnh", name); };

const TMR = vnDate(1);
if (SEED) {
  const { ctx } = await open(1440, 900);
  // Yêu cầu duyệt mẫu (id ≥ 900): 4 loại rủi ro thấp + 2 loại phải duyệt từng mục
  const ap = [
    [961, "order.discount", "discount", { total: 1250000, discountValue: 180000 }],
    [962, "order.discount", "discount", { total: 860000, discountValue: 120000 }],
    [963, "price.activate", null, { unitPrice: 45000, productId: 1, effectiveFrom: new Date().toISOString() }],
    [964, "purchase_order.approve", null, { code: "PO-0961", supplierName: "Vựa trái cây Tiền Giang" }],
    [965, "order.below_cost", "below_cost", { total: 540000, discountValue: 0 }],
    [966, "cash_voucher.post", null, { code: "PC-0966", amount: 12500000 }],
  ];
  for (const [id, t, r, p] of ap) sql(`INSERT OR IGNORE INTO approvals(id, type, ref_type, ref_id, payload_json, reason, requested_by) VALUES (${id}, '${t}', 'order', '${id}', '${JSON.stringify(p)}', ${r ? `'${r}'` : "NULL"}, 901)`);
  // Nghỉ phép + tăng ca chờ duyệt cho nhân viên do shots-nhom4 tạo
  sql(`INSERT OR IGNORE INTO overtime_requests(id, employee_id, work_date, minutes, reason, requested_by) SELECT 960 + e.id, e.id, '${vnDate(-1)}', 90, 'Ở lại nhận hàng', 901 FROM employees e ORDER BY e.id LIMIT 3`);
  sql(`INSERT OR IGNORE INTO leave_requests(id, employee_id, leave_type_id, from_date, to_date, days_x10, reason, requested_by) SELECT 960 + e.id, e.id, (SELECT id FROM leave_types ORDER BY id LIMIT 1), '${vnDate(5)}', '${vnDate(5)}', 10, 'Việc gia đình', 901 FROM employees e ORDER BY e.id LIMIT 3`);
  // Phiếu thu chi: đủ nhiều để có phân trang số
  const funds = (await api(ctx, "get", "/funds")).items ?? [];
  const cats = (await api(ctx, "get", "/cash-categories")).items ?? [];
  const who = ["Chị Lan (bán sỉ)", "Anh Tuấn giao hàng", "Điện lực Quận 1", "Vựa trái cây Tiền Giang", "Cửa hàng bao bì Phú Thọ"];
  for (let i = 0; i < 34; i++) {
    const dir = i % 3 ? "out" : "in";
    const cat = cats.find((c) => c.direction === dir) ?? cats[0];
    try { await api(ctx, "post", "/vouchers", { direction: dir, fundId: funds[0].id, categoryId: cat.id, amount: 50000 + i * 37000, counterparty: who[i % who.length], note: i % 4 ? undefined : "Thanh toán trong ngày" }); } catch (e) { console.log("voucher", e.message.slice(0, 120)); }
  }
  // Đơn sỉ chờ soạn ngày mai (hộp Soạn & giao)
  const prods = ((await api(ctx, "get", "/products?limit=20")).items ?? []).filter((p) => !p.isService).slice(0, 3);
  const loc = ((await api(ctx, "get", "/locations")).items ?? [])[0];
  const sup = ((await api(ctx, "get", "/suppliers")).items ?? [])[0];
  const doc = await api(ctx, "post", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: sup.id, supplierRef: "NHANH-shots" });
  for (const p of prods) await api(ctx, "post", `/stock-docs/${doc.id}/lines`, { productId: p.id, unit: p.baseUnit, qty: 300, unitCost: 15000, expiresAt: vnDate(20) });
  await api(ctx, "post", `/stock-docs/${doc.id}/post`);
  const grp = (await api(ctx, "get", "/customer-groups")).items?.[0]?.id ?? 1;
  for (const [k, n] of ["Nhà hàng Bếp Quê", "Quán Cơm Bà Tư"].entries()) {
    const cu = await api(ctx, "post", "/customers", { name: n, type: "b2b", customerGroupId: grp, creditLimit: 500_000_000, paymentTermsDays: 15, contacts: [{ name: "Chị Lan", phone: `09012398${10 + k}`, isReceiver: true }], addresses: [{ label: "CN Quận 1", address: "12 Lê Lợi", isDefault: true }] });
    await api(ctx, "post", "/b2b/orders", { customerId: cu.id, addressId: cu.addresses[0].id, deliveryDate: TMR, deliveryWindow: "06:00-08:00", clientUuid: `nhanh-don-${k}`, lines: prods.map((p) => ({ productId: p.id, unit: p.baseUnit, qty: 3 + k })) });
  }
  await ctx.close();
  console.log("đã nạp dữ liệu mẫu");
}

for (const [w, h, mob, tag] of [[1440, 900, false, "1440"], [390, 844, true, "390"]]) {
  console.log(`\n[${tag}]`);
  const { ctx, page } = await open(w, h, mob);
  // 1. Duyệt: chọn nhiều + hộp xác nhận chung
  await go(page, "/approvals");
  await page.getByTestId("ap-pick").click();
  await page.getByTestId("ap-bulk").getByText(/Chọn tất cả/).click();
  await shot(page, `nhanh-duyet-hangloat-${tag}.png`);
  await page.getByTestId("ap-bulk").getByRole("button", { name: /Duyệt \d+ mục đã chọn/ }).click();
  await page.getByTestId("confirm-dialog").waitFor();
  await shot(page, `nhanh-xacnhan-${tag}.png`);
  await page.getByTestId("confirm-dialog").getByRole("button", { name: "Huỷ" }).click();
  await page.getByTestId("ap-pick").click();
  // chi tiết một yêu cầu: nút "Duyệt & sang mục tiếp"
  await page.locator("text=/#966/ >> visible=true").first().click();
  await page.getByRole("button", { name: "Duyệt & sang mục tiếp" }).waitFor();
  await shot(page, `nhanh-duyet-chitiet-${tag}.png`);

  // 2. Duyệt chấm công: chọn nhiều (nghỉ phép)
  await go(page, "/hr/approvals");
  await page.getByRole("tab", { name: /^Nghỉ phép/ }).first().click();
  await page.getByTestId("att-bulk").waitFor();
  await page.getByTestId("att-bulk").getByRole("checkbox").check();
  await shot(page, `nhanh-chamcong-chon-${tag}.png`);

  // 3. Bảng chấm công: phím mũi tên giữa các ô
  await go(page, "/hr/attendance");
  const cell = page.locator("button[data-cell]").first();
  if (await cell.count()) { await cell.focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowDown"); }
  await shot(page, `nhanh-bang-ca-${tag}.png`);

  // 4. Sổ quỹ + form "Lưu và thêm tiếp"
  await go(page, "/finance");
  await shot(page, `nhanh-soquy-${tag}.png`);
  if (!mob) {
    const sw = await page.evaluate(() => {
      const t = document.querySelector("#main table"); let sc = t?.parentElement;
      while (sc && sc !== document.body && !/(auto|scroll)/.test(getComputedStyle(sc).overflowX)) sc = sc.parentElement;
      return { tw: t?.scrollWidth ?? 0, cw: sc?.clientWidth ?? 0, scroll: sc ? sc.scrollWidth - sc.clientWidth : 0, doc: document.documentElement.scrollWidth, vw: innerWidth };
    });
    console.log("  bảng Sổ quỹ:", JSON.stringify(sw), sw.scroll <= 1 && sw.doc <= sw.vw ? "không tràn ngang" : "TRÀN NGANG");
  }
  await page.getByRole("button", { name: /^\+? ?Phiếu chi$/ }).first().click();
  await page.getByRole("button", { name: "Lưu và thêm tiếp" }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, `nhanh-form-luu-tiep-${tag}.png`);
  await page.keyboard.press("Escape");

  // 5. Soạn & giao: hộp xác nhận soạn 2 đơn (390 cao vừa nội dung)
  await go(page, `/deliveries?date=${TMR}`);
  const boxes = page.getByRole("checkbox", { name: /^Chọn đơn / });
  await boxes.first().waitFor();
  await boxes.nth(0).check(); await boxes.nth(1).check();
  await page.getByRole("button", { name: /Soạn các đơn đã chọn/ }).click();
  await page.getByRole("heading", { name: "Soạn 2 đơn đã chọn?" }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, `nhanh-soan-giao-${tag}.png`);
  await ctx.close();
}
await browser.close();
if (errs.length) { console.log("Lỗi trang:", errs.join("\n")); process.exit(1); }
console.log("\nXong");
