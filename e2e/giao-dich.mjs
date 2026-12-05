// E2E nhóm Giao dịch (Mua hàng + NCC): Nhập hàng (danh sách, tạo phiếu, ghi sổ), Trả hàng nhập, Hoá đơn đầu vào, Mua dịch vụ, Nhà cung cấp.
// Chạy: BASE=http://localhost:9681 [SHOTS=0] [OUT=/thư/mục/ảnh] node e2e/giao-dich.mjs   (cần DB mới dựng bằng scripts/e2e-db.sh, có seed/seed*.sql)
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9681";
const OWNER = { u: process.env.OWNER_USER ?? "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const SHOTS = process.env.SHOTS !== "0";
const DIR = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
if (SHOTS) mkdirSync(DIR, { recursive: true });
const RUN = Date.now().toString(36).slice(-5);

const failures = [];
const fail = (m) => { failures.push(m); console.error("  ✗ " + m); };
let stepNo = 0;
const step = (t) => console.log(`\n[${String(++stepNo).padStart(2, "0")}] ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { fail("ASSERT: " + m); throw new Error("assert: " + m); } ok(m); }

const allowed = [];
const allowAlways = (status, re) => allowed.push({ status, re });
function watch(page, who) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) fail(`[${who}] console.error: ${m.text()}`); });
  page.on("pageerror", (e) => fail(`[${who}] pageerror: ${e.message}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/") || r.status() < 400) return;
    if (allowed.some((a) => a.status === r.status() && a.re.test(u.pathname))) return;
    fail(`[${who}] ${r.request().method()} ${u.pathname} → ${r.status()} (không dự kiến)`);
  });
}
const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DSF ?? 1), serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" };
async function newPage(opts, who) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  watch(page, who);
  allowAlways(401, /\/api\/auth\/me$/);
  allowAlways(409, /\/stock-docs\/\d+\/purchase$/); // trùng số hoá đơn NCC bị chặn (có chủ đích)
  return { ctx, page };
}
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(DIR, name) });
};
async function login(page, u, p) {
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u);
  await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
}
const go = async (page, path) => { await page.goto(BASE + path); await page.locator("#main").waitFor(); };
const J = async (page, method, path, body) => {
  const r = await page.request.fetch(BASE + "/api/v1" + path, { method, data: body, headers: { "X-Requested-With": "hm-erp", "content-type": "application/json" } });
  const t = await r.text();
  return { status: r.status(), body: t ? JSON.parse(t) : null };
};

try {
  step("Đăng nhập chủ + dựng dữ liệu mua hàng qua API");
  const { page } = await newPage(desktop, "chu");
  await login(page, OWNER.u, OWNER.p);
  const prods = (await J(page, "GET", "/products?limit=20&active=1")).body.items;
  assert(prods.length >= 3, "có hàng mẫu từ seed");
  const [pA, pB, pC] = prods;
  const mk = async (name, extra = {}) => (await J(page, "POST", "/suppliers", { name: `${name} ${RUN}`, paymentTermsDays: 7, allowDuplicate: true, ...extra })).body;
  const s1 = await mk("Nông sản Đà Lạt", { phone: `09${RUN.replace(/\D/g, "1").padEnd(8, "1").slice(0, 8)}`, contactName: "Anh Tùng", bankCode: "970436", bankAccount: "0011223344", bankHolder: "NGUYEN VAN TUNG", groupId: 940 });
  const s2 = await mk("Vựa Long Biên", { groupId: 941 });
  assert(s1.id && s2.id, "tạo 2 nhà cung cấp");
  const loc = (await J(page, "GET", "/locations")).body.items.find((l) => l.sellable) ?? (await J(page, "GET", "/locations")).body.items[0];
  const receipt = async (sup, lines, ref, extra = {}) => {
    const d = (await J(page, "POST", "/stock-docs", { type: "receipt", locationId: loc.id, supplierId: sup.id, ...(ref ? { supplierRef: ref } : {}) })).body;
    for (const l of lines) { const lr = await J(page, "POST", `/stock-docs/${d.id}/lines`, { productId: l.p.id, unit: l.p.baseUnit, qty: l.qty, unitCost: l.cost, ...(l.discount ? { discount: l.discount } : {}) }); assert(lr.status === 201, `thêm dòng: ${JSON.stringify(lr.body).slice(0, 100)}`); }
    if (extra.purchase) await J(page, "PUT", `/stock-docs/${d.id}/purchase`, extra.purchase);
    if (extra.post !== false) { const r = await J(page, "POST", `/stock-docs/${d.id}/post`); assert(r.status === 200, `ghi sổ ${d.code}: ${JSON.stringify(r.body).slice(0, 120)}`); }
    return d;
  };
  const r1 = await receipt(s1, [{ p: pA, qty: 80, cost: 120000 }, { p: pB, qty: 40, cost: 88000 }], `HD-${RUN}-1`, { purchase: { costs: [{ typeId: 940, amount: 400000 }], discountAmount: 200000 } });
  const r2 = await receipt(s2, [{ p: pC, qty: 30, cost: 70000 }], null);
  await receipt(s2, [{ p: pA, qty: 10, cost: 125000 }], `HD-${RUN}-3`, { purchase: { payNow: { amount: 500000, method: "cash", fundId: 1 } } });
  await receipt(s1, [{ p: pB, qty: 5, cost: 90000 }], `HD-${RUN}-4`, { post: false });
  const lot = (await J(page, "GET", `/purchase-receipts/${r1.id}`)).body.lines[0];
  const ret = await J(page, "POST", "/purchase-returns", { receiptDocId: r1.id, reason: "Dâu dập", reasonCode: "dap", lines: [{ lotId: lot.lotId, qty: 3 }] });
  assert(ret.status === 201, "tạo phiếu trả hàng NCC");
  const inv = await J(page, "POST", "/purchase-invoices", { supplierId: s1.id, invoiceNo: `0001${RUN}`, series: "C26TAA", invoiceDate: new Date().toISOString().slice(0, 10), sellerTaxCode: "0312345678", lines: [{ nameRaw: pA.name, qty: 10, unitPrice: 100000, vatRateBp: 800 }, { nameRaw: "Mặt hàng lạ XYZ", qty: 2, unitPrice: 50000 }] });
  assert(inv.status === 201, "tạo hoá đơn đầu vào");
  const cat = (await J(page, "GET", "/cash-categories")).body.items.find((c) => c.direction === "out" && c.pnl_line === "opex");
  const svc = await J(page, "POST", "/service-purchases", { categoryId: cat.id, subtotal: 4250000, vatAmount: 340000, invoiceRef: `DL-${RUN}`, recurring: true });
  assert(svc.status === 201, "tạo phiếu mua dịch vụ");
  await J(page, "POST", "/service-purchases", { categoryId: cat.id, supplierId: s2.id, subtotal: 1800000, pay: { amount: 800000, method: "cash", fundId: 1 } });

  // Ô chọn Astryx (Selector): bấm ô theo nhãn rồi chọn tuỳ chọn
  const pick = async (pg, label, option) => {
    await pg.getByText(label, { exact: true }).first().click();
    await pg.getByRole("option", { name: option }).first().click();
  };
  // Ô chọn tìm trên máy chủ (Typeahead): gõ vào ô theo nhãn, chờ gợi ý rồi chọn
  const typeahead = async (pg, label, text, option = text) => {
    const box = pg.getByRole("combobox", { name: label }).first();
    await box.click();
    await box.fill(text);
    await pg.getByRole("option", { name: new RegExp(option.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
  };
  const toastOf = async (pg, re) => { await pg.locator(".toast", { hasText: re }).first().waitFor({ timeout: 10000 }); };

  for (const [vp, tag] of [[desktop, "1440"], [mobile, "390"]]) {
    const o = await newPage(vp, tag);
    const pg = o.page;
    await login(pg, OWNER.u, OWNER.p);
    const compact = tag === "390";

    step(`Nhập hàng: danh sách + chi tiết dòng @${tag}`);
    await go(pg, "/nhap-hang");
    await pg.getByText(r1.code).first().waitFor();
    assert(await pg.getByText("Tạm tính").count() > 0, "phiếu không có số HĐ hiện nhãn Tạm tính");
    await pg.getByText(r1.code).first().click();
    await pg.getByText("Hàng & tiền").first().waitFor();
    assert(await pg.getByText("Cần trả NCC").count() > 0, "chi tiết phiếu có tổng cần trả NCC");
    await shot(pg, `nhap-hang-chi-tiet-${tag}.png`);

    step(`Nhập hàng: tạo phiếu mới rồi ghi sổ @${tag}`);
    await pg.getByRole("button", { name: /Phiếu nhập/ }).first().click();
    await pg.getByText("Thông tin phiếu").first().waitFor();
    await typeahead(pg, "Nhà cung cấp (F4)", s2.name);
    await pg.getByPlaceholder(/Tìm hàng theo tên/).fill(pA.name.slice(0, 5));
    await pg.getByRole("option", { name: new RegExp(pA.name) }).first().click();
    await pg.getByText("Chưa có dòng hàng").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    const price = pg.getByRole("spinbutton", { name: "Đơn giá nhập" }).first();
    await price.fill("118000"); await price.press("Tab");
    await pg.getByLabel("Số hoá đơn NCC").fill(`HD-UI-${RUN}-${tag}`);
    await shot(pg, `nhap-hang-tao-phieu-${tag}.png`);
    await pg.getByRole("button", { name: "Ghi sổ" }).click();
    await toastOf(pg, /Đã ghi sổ/);
    ok("ghi sổ phiếu nhập từ giao diện");
    if (!compact) await pg.getByText(`HD-UI-${RUN}-${tag}`).first().waitFor();

    step(`Nhập dòng vào phiếu: CSV + ảnh hoá đơn (AI giả) rồi ghi sổ @${tag}`);
    {
      // cần server chạy với AI_MOCK=1 (AI_MOCK=1 bash scripts/e2e-db.sh ...)
      const info = (await J(pg, "GET", "/purchase-receipts/import-lines/info")).body;
      assert(info.columns.length >= 6 && info.ai.configured, "API info trả cột nhập dòng và AI đã bật (AI_MOCK)");
      const csvPath = join(tmpdir(), `nhap-dong-${RUN}-${tag}.csv`);
      writeFileSync(csvPath, "\uFEFF" + ["Mã hàng,Tên hàng,Số lượng,Đơn vị,Đơn giá nhập,Chiết khấu,HSD", `${pA.sku},,2,${pA.baseUnit},119000,,`, `,${pB.name},1.5,${pB.baseUnit},87000,5%,31/12/2027`, ",Mặt hàng chưa từng có,3,kg,10000,,"].join("\r\n"));
      const imgPath = join(tmpdir(), `hoa-don-${RUN}-${tag}.png`);
      {
        const ip = await o.ctx.newPage();
        await ip.setViewportSize({ width: 560, height: 360 });
        await ip.setContent("<body style='font:16px sans-serif;padding:16px'><h3>HOÁ ĐƠN BÁN HÀNG</h3><table border=1 cellpadding=6 style='border-collapse:collapse'><tr><th>Tên hàng</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th></tr><tr><td>Cà rốt</td><td>kg</td><td>20</td><td>18.000</td></tr><tr><td>Cà chua</td><td>kg</td><td>15</td><td>22.000</td></tr><tr><td>Dưa leo</td><td>kg</td><td>10</td><td>15.000</td></tr></table><p>Tổng: 1.000.000</p></body>");
        await ip.screenshot({ path: imgPath });
        await ip.close();
      }
      await pg.getByRole("button", { name: /Phiếu nhập/ }).first().click();
      await pg.getByText("Thông tin phiếu").first().waitFor();
      await typeahead(pg, "Nhà cung cấp (F4)", s2.name);
      await pg.getByTestId("nhap-dong").click();
      await pg.getByText("Từ Excel/CSV, bảng dán hoặc ảnh hoá đơn nhà cung cấp").waitFor();
      await shot(pg, `nhap-dong-nguon-${tag}.png`);
      // 1) CSV
      await pg.locator("input[type=file]").last().setInputFiles(csvPath);
      await pg.getByText("sẵn sàng").first().waitFor();
      assert(await pg.getByText("Chưa khớp").count() > 0, "dòng 'Mặt hàng chưa từng có' báo Chưa khớp");
      assert(await pg.getByText(/Thêm \d+ dòng/).count() > 0, "nút thêm dòng hiện số dòng đã chọn");
      await pg.getByRole("button", { name: /Bỏ dòng 4/ }).first().click();
      await pg.getByRole("button", { name: /Thêm 2 dòng/ }).click();
      await toastOf(pg, /Đã thêm 2 dòng nháp/);
      assert(await pg.getByRole("spinbutton", { name: /Đơn giá nhập/ }).count() >= 2, "2 dòng từ CSV nằm trong phiếu");
      ok("nhập 2 dòng từ CSV (1 dòng không khớp đã bỏ)");
      // 2) ảnh
      await pg.getByTestId("nhap-dong").click();
      await pg.getByText(compact ? "Ảnh" : "Ảnh hoá đơn", { exact: true }).first().click();
      await pg.locator("input[type=file]").last().setInputFiles(imgPath);
      await pg.getByText(/lệch tổng/).first().waitFor();
      assert(await pg.getByText("Đoán — xem lại").count() > 0, "tên sai chính tả được đoán và yêu cầu xem lại");
      assert(await pg.getByText("Chưa khớp").count() > 0, "dòng lạ báo Chưa khớp");
      await shot(pg, `nhap-dong-duyet-${tag}.png`);
      await pg.getByRole("button", { name: /Bỏ dòng 5/ }).first().click();
      await pg.getByLabel("Thêm dòng 4").check();
      await pg.getByRole("button", { name: /Thêm 4 dòng/ }).click();
      await toastOf(pg, /Đã thêm 4 dòng nháp/);
      assert((await pg.getByLabel("Số hoá đơn NCC").inputValue()) === "HD-0420", "số HĐ trên ảnh được điền vào phiếu (đang để trống)");
      const ref = `HD-ND-${RUN}-${tag}`;
      await pg.getByLabel("Số hoá đơn NCC").fill(ref);
      await shot(pg, `nhap-dong-phieu-${tag}.png`);
      await pg.getByRole("button", { name: "Ghi sổ" }).click();
      await toastOf(pg, /Đã ghi sổ/);
      // Toast "Đã ghi sổ" của phiếu trước có thể còn trên màn hình; chờ phiếu vừa nhập thực sự được ghi sổ (lưu dòng + ghi sổ là nhiều lệnh gọi nối tiếp)
      let doc;
      for (let i = 0; i < 40 && !doc; i++) {
        doc = ((await J(pg, "GET", `/purchase-receipts?q=${encodeURIComponent(ref)}`)).body.items ?? [])[0];
        if (!doc) await pg.waitForTimeout(500);
      }
      assert(doc, "phiếu nhập từ import đã ghi sổ");
      const det = (await J(pg, "GET", `/purchase-receipts/${doc.id}`)).body;
      assert(det.status === "posted" && det.lines.length === 6, `phiếu ghi sổ có 6 dòng (CSV 2 + ảnh 4), có ${det.lines.length}`);
      const carrot = det.lines.find((l) => l.sku === "CA-ROT");
      assert(carrot && carrot.qtyMilli === 20000 && carrot.unitCost === 18000, "dòng Cà rốt từ ảnh: 20 kg × 18.000");
      const ex = det.lines.find((l) => l.productName === "Dưa leo");
      assert(ex && String(ex.expiresAt ?? "").startsWith("2026-12-10"), "HSD từ ảnh được giữ");
    }

    step(`Nhập hàng: trùng số hoá đơn bị chặn @${tag}`);
    await pg.getByRole("button", { name: /Phiếu nhập/ }).first().click();
    await pg.getByText("Thông tin phiếu").first().waitFor();
    await typeahead(pg, "Nhà cung cấp (F4)", s2.name);
    await pg.getByPlaceholder(/Tìm hàng theo tên/).fill(pA.name.slice(0, 5));
    await pg.getByRole("option", { name: new RegExp(pA.name) }).first().click();
    await pg.getByLabel("Số hoá đơn NCC").fill(`HD-UI-${RUN}-${tag}`);
    await pg.getByRole("button", { name: "Ghi sổ" }).click();
    await pg.getByText("Trùng số hoá đơn NCC").first().waitFor();
    await shot(pg, `nhap-hang-trung-so-hd-${tag}.png`);
    await pg.getByRole("button", { name: "Đóng" }).last().click();

    step(`Trả hàng nhập @${tag}`);
    await go(pg, "/tra-hang-nhap");
    await pg.getByText("TNC-").first().waitFor();
    await pg.getByText("TNC-").first().click();
    await pg.getByText("Xử lý tiền").first().waitFor();
    await shot(pg, `tra-hang-nhap-chi-tiet-${tag}.png`);
    await pg.getByRole("button", { name: /Phiếu trả hàng/ }).last().click();
    await pg.getByText("Chọn lô và số lượng trả").waitFor();
    await shot(pg, `tra-hang-nhap-tao-${tag}.png`);
    await pg.keyboard.press("Escape");

    step(`Hoá đơn đầu vào @${tag}`);
    await go(pg, "/purchase-invoices");
    await pg.getByText("C26TAA").first().waitFor();
    await pg.getByText("C26TAA").first().click();
    await pg.getByText("Dòng trên hoá đơn").first().waitFor().catch(() => {});
    await shot(pg, `hoa-don-dau-vao-chi-tiet-${tag}.png`);
    await pg.getByRole("button", { name: /Nhập hoá đơn|\+ Nhập hoá đơn/ }).last().click();
    await pg.getByText("Nhập hoá đơn đầu vào").first().waitFor();
    await shot(pg, `hoa-don-dau-vao-nhap-${tag}.png`);
    await pg.keyboard.press("Escape");

    step(`Mua dịch vụ @${tag}`);
    await go(pg, "/service-purchases");
    await pg.getByText("MDV-").first().waitFor();
    await pg.getByText("MDV-").first().click();
    await pg.getByText("Hạn thanh toán").first().waitFor();
    await shot(pg, `mua-dich-vu-chi-tiet-${tag}.png`);
    await pg.getByRole("button", { name: /Mua dịch vụ/ }).last().click();
    await pg.getByText("Cần thanh toán").first().waitFor();
    await shot(pg, `mua-dich-vu-tao-${tag}.png`);
    await pg.keyboard.press("Escape");

    step(`Nhà cung cấp @${tag}`);
    await go(pg, "/suppliers");
    await pg.getByText(s1.name).first().waitFor();
    await pg.getByText(s1.name).first().click();
    await pg.getByText("Hàng cung cấp").first().waitFor();
    await shot(pg, `nha-cung-cap-chi-tiet-${tag}.png`);
    await pg.getByText("Công nợ", { exact: true }).locator("visible=true").last().click();
    await pg.waitForTimeout(800);
    await shot(pg, `nha-cung-cap-cong-no-${tag}.png`);
    await pg.getByRole("button", { name: /Thêm NCC/ }).last().click();
    await pg.getByText("Thêm nhà cung cấp").first().waitFor();
    await shot(pg, `nha-cung-cap-form-${tag}.png`);
    await pg.keyboard.press("Escape");
    void compact;
    await o.ctx.close();
  }
} catch (e) {
  fail("Ngoại lệ: " + (e?.stack ?? e));
}
await browser.close();
if (failures.length) { console.error(`\nTHẤT BẠI (${failures.length})`); failures.forEach((f) => console.error(" - " + f)); process.exit(1); }
console.log("\nOK");
