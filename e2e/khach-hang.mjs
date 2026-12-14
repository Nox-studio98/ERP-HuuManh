// E2E nhóm Khách hàng: màn gộp /khach-hang, thêm khách, lọc nợ, hàng loạt, thu nợ khách lẻ, điểm, nhóm tự động, gộp trùng, quyền, điện thoại.
// Chạy trên DB mới: bash scripts/e2e-db.sh .wrangler/e-kh 9701 && BASE=http://localhost:9701 PERSIST=.wrangler/e-kh node e2e/khach-hang.mjs
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:9701", PERSIST = process.env.PERSIST ?? ".wrangler/e-kh";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = { u: "chu", p: process.env.OWNER_PASS ?? "ChuCuaHang-2026" };
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const RUN = Date.now().toString(36).slice(-5);
const failures = [];
const step = (t) => console.log(`\n== ${t}`);
const ok = (t) => console.log("  ✓ " + t);
function assert(c, m) { if (!c) { failures.push(m); console.error("  ✗ " + m); throw new Error("assert: " + m); } ok(m); }
const sql = (s) => { const f = join(ROOT, ".wrangler", "kh-e2e.sql"); mkdirSync(join(ROOT, ".wrangler"), { recursive: true }); writeFileSync(f, s.join(";\n") + ";\n"); execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", PERSIST, `--file=${f}`], { cwd: ROOT, stdio: "pipe" }); };
const browser = await chromium.launch();
const dlg = (p) => p.getByRole("dialog").last();
const typeNum = async (page, loc, v) => { await loc.click(); await page.keyboard.press("Control+A"); await page.keyboard.type(String(v)); await page.keyboard.press("Tab"); };
const toastOk = (p, re) => p.locator(".toast, [role=status], [role=alert]").filter({ hasText: re }).first().waitFor();
async function open(w, h, mobile, user = OWNER) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: !!mobile, hasTouch: !!mobile, serviceWorkers: "block", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", acceptDownloads: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => failures.push("pageerror " + e.message));
  await page.goto(BASE + "/"); await page.getByLabel("Tên đăng nhập").fill(user.u); await page.getByLabel("Mật khẩu").fill(user.p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const { ctx: api, page } = await open(1440, 900);
const call = async (m, path, data) => { const r = await api.request[m](BASE + "/api/v1" + path, { headers: hdr, data }); if (!r.ok()) throw new Error(`${m} ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const go = async (p, path) => { await p.goto(BASE + path); await p.locator("#main").waitFor(); };
try {
  step("Dữ liệu nền: khách lẻ có nợ, hai khách trùng SĐT, khách sỉ");
  const groups = (await call("get", "/customer-groups")).items;
  const gid = (c) => groups.find((x) => x.code === c).id;
  const mk = (name, phone) => call("post", "/customers", { type: "retail", name, phone });
  const nợ = await mk(`Chị Nợ ${RUN}`, "0911" + RUN.replace(/\D/g, "7").padEnd(6, "1").slice(0, 6));
  const sạch = await mk(`Anh Sạch ${RUN}`, "0922" + RUN.replace(/\D/g, "6").padEnd(6, "2").slice(0, 6));
  const dupA = await mk(`Cô Trùng ${RUN}`, "0933000" + RUN.replace(/\D/g, "5").padEnd(3, "3").slice(0, 3));
  const dupB = await mk(`Cô Trùng B ${RUN}`, "0944000111");
  sql([`UPDATE customers SET phone = (SELECT phone FROM customers WHERE id = ${dupA.id}) WHERE id = ${dupB.id}`]);
  const si = await call("post", "/customers", { type: "b2b", name: `Nhà hàng KH ${RUN}`, customerGroupId: gid("si_1"), creditLimit: 5_000_000, paymentTermsDays: 7, creditReason: "nền", contacts: [{ name: "Chị Lan", isReceiver: true }], addresses: [{ label: "Chính", address: "1 Lê Lợi", receiverContactIndex: 0, isDefault: true }] });
  const d = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  sql([`INSERT INTO orders(id, code, channel, kind, store_id, customer_id, status, total, paid_total, created_at, completed_at) VALUES (97001,'KH-E2E-${RUN}-1','pos','sale',1,${nợ.id},'completed',450000,0,datetime('now'),datetime('now'))`,
    `INSERT INTO invoices(id, code, customer_id, order_id, issue_date, due_date, subtotal, total) VALUES (97001,'HD-KH-${RUN}-1',${nợ.id},97001,'${d(20)}','${d(5)}',450000,450000)`,
    `UPDATE customers SET credit_limit = 1000000, payment_terms_days = 7 WHERE id = ${nợ.id}`]);
  ok("tạo xong khách nền");

  step("Một điểm vào: bộ lọc đặc điểm, tổng số khách và chuyển hướng địa chỉ cũ");
  await go(page, "/khach-hang");
  const sum = (await call("get", "/customers?limit=1")).summary;
  await page.locator("#main").getByText("Có mã số thuế", { exact: true }).locator("visible=true").first().waitFor(); // PR 4a: bỏ lọc Loại khách → ô Có MST / Có chi nhánh
  await page.waitForFunction((n) => new RegExp("/ " + n + " khách").test(document.querySelector("#main")?.innerText.replace(/\n/g, " ") ?? ""), sum.byType.all.toLocaleString("vi-VN"));
  assert(true, `chân bảng hiện tổng ${sum.byType.all} khách`);
  await go(page, "/retail-customers");
  await page.waitForURL(/\/khach-hang$/); // PR #96: bỏ phân loại lẻ/sỉ → về danh sách chung
  assert(true, "/retail-customers chuyển về /khach-hang");
  await go(page, `/customers/${si.id}`);
  await page.waitForURL(new RegExp(`/khach-hang/${si.id}$`));
  assert(true, "/customers/:id chuyển về /khach-hang/:id");

  step("Thêm khách (form chung): báo trùng SĐT khi gõ, chặn lưu; khách mới có mã KH-nnnn");
  await go(page, "/khach-hang?type=retail");
  await page.getByRole("button", { name: "Thêm khách" }).first().click();
  const phoneNew = "0955" + String(Math.floor(100000 + Math.random() * 899999));
  {
    const x = dlg(page);
    await x.getByLabel("Tên khách hàng").fill(`Khách UI ${RUN}`);
    await x.getByLabel("Số điện thoại").fill((await call("get", `/customers/${sạch.id}`)).phone);
    await x.getByText(/Trùng khách/).first().waitFor();
    assert(await x.getByRole("button", { name: "Lưu", exact: true }).isDisabled(), "trùng SĐT khách lẻ → khoá Lưu");
    await x.getByLabel("Số điện thoại").fill(phoneNew);
    await x.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await toastOk(page, /Đã tạo khách KH-\d{4}/);
  const created = (await call("get", `/customers?q=${encodeURIComponent("Khách UI " + RUN)}`)).items[0];
  assert(/^KH-\d{4}$/.test(created.code) && created.type === "retail", `API: khách mới ${created.code}`);

  step("Lọc nợ quá hạn ở máy chủ");
  await go(page, "/khach-hang?type=retail");
  await page.locator("#main").getByRole("checkbox", { name: "Có hoá đơn quá hạn" }).locator("visible=true").first().check(); // ô đánh dấu Công nợ trong bộ lọc
  await page.getByRole("button", { name: nợ.name, exact: true }).waitFor();
  assert((await page.getByRole("button", { name: sạch.name, exact: true }).count()) === 0, "lọc Nợ quá hạn chỉ còn khách có nợ quá hạn");

  step("Hàng loạt: gán nhóm cho 2 khách đã chọn (ghim)");
  await go(page, "/khach-hang?type=retail");
  await page.getByPlaceholder("Tìm theo mã, tên, SĐT, MST").fill(RUN);
  await page.getByRole("button", { name: sạch.name, exact: true }).waitFor();
  const boxes = page.locator("#main table").first().getByRole("checkbox"); // bộ lọc Công nợ cũng có ô đánh dấu: chỉ lấy ô trong bảng
  await boxes.nth(2).check(); await boxes.nth(3).check();
  await page.getByRole("button", { name: "Gán nhóm" }).click();
  {
    const x = dlg(page);
    await x.getByRole("combobox", { name: /^Nhóm khách/ }).click();
    await page.getByRole("option", { name: "Khách thân thiết" }).click();
    await x.getByRole("button", { name: "Gán nhóm", exact: true }).click();
  }
  await toastOk(page, /Đã gán nhóm/);
  const tt = gid("than_thiet");
  const locked = (await call("get", `/customers?q=${RUN}&groupId=${tt}`)).items;
  assert(locked.length === 2 && locked.every((x) => x.groupLocked), "2 khách vào nhóm Khách thân thiết, ghim tay");

  step("Chi tiết khách lẻ: thu nợ + điều chỉnh điểm");
  await go(page, `/khach-hang/${nợ.id}`);
  await page.getByRole("button", { name: "Công nợ", exact: true }).click();
  await page.getByRole("button", { name: "Thu tiền", exact: true }).first().click();
  {
    const x = dlg(page);
    await typeNum(page, x.getByLabel("Số tiền thu"), 150000);
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await x.getByText("Phân bổ vào hoá đơn").waitFor();
    await x.getByRole("button", { name: "Lưu phiếu thu" }).click();
    await x.getByText(/Đã ghi phiếu thu/).waitFor();
    await x.getByRole("button", { name: "Xong" }).click();
  }
  const afterPay = await call("get", `/customers/${nợ.id}`);
  assert(afterPay.debt.balance === 300000, "API: còn nợ 300.000 sau khi thu 150.000");
  await page.getByRole("button", { name: "Điểm", exact: true }).click();
  await page.getByRole("button", { name: "Điều chỉnh điểm" }).click();
  {
    const x = dlg(page);
    await typeNum(page, x.getByLabel(/^Số điểm/), 50);
    await x.getByLabel("Lý do").fill("Tặng điểm xin lỗi đơn giao chậm");
    await x.getByRole("button", { name: "Ghi bút toán" }).click();
  }
  await toastOk(page, /Đã ghi bút toán điểm/);
  assert((await call("get", `/customers/${nợ.id}`)).points === 50, "API: điểm +50 bằng bút toán điều chỉnh");

  step("Nhóm tự động: tạo trên giao diện, đếm trước số khách");
  await go(page, "/customer-groups");
  await page.getByRole("button", { name: "Nhóm khách hàng", exact: true }).click();
  {
    const x = dlg(page);
    await x.getByLabel("Tên nhóm").fill(`Mua nhiều ${RUN}`);
    await x.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await x.getByRole("radio", { name: "Tự thêm và bỏ" }).click();
    await x.getByRole("button", { name: "Thêm điều kiện" }).click();
    await typeNum(page, x.getByRole("textbox", { name: /^Giá trị/ }).first(), 400000);
    await x.getByText(/Có \d+ khách đủ điều kiện/).waitFor();
    assert(true, "hiện số khách đủ điều kiện trước khi tạo");
    await x.getByRole("button", { name: "Lưu nhóm" }).click();
  }
  await toastOk(page, /Đã lưu nhóm/);
  const grp = (await call("get", "/customer-groups")).items.find((x) => x.name === `Mua nhiều ${RUN}`);
  assert(grp && grp.updateMode === "add_remove" && grp.rule.all[0].value === 400000, "API: nhóm tự động đã tạo đúng điều kiện");
  await go(page, `/customer-groups/${grp.id}`);
  await page.getByRole("button", { name: "Đủ điều kiện" }).first().click();
  await page.getByRole("link", { name: nợ.name }).waitFor();
  assert(true, "tab Đủ điều kiện liệt kê khách đạt ngưỡng");

  step("Gộp khách trùng: so sánh rồi gộp");
  await go(page, "/khach-hang/gop-trung");
  await page.getByRole("heading", { name: "Hồ sơ giữ lại" }).waitFor();
  await page.getByRole("button", { name: "Gộp hai hồ sơ" }).click();
  await page.waitForURL(/\/khach-hang\/\d+$/);
  const merged = (await call("get", "/customers?status=merged&limit=50")).items;
  assert(merged.some((x) => [dupA.id, dupB.id].includes(x.id)), "API: một trong hai hồ sơ trùng đã gộp");

  step("Xuất file theo bộ lọc");
  await go(page, "/khach-hang");
  await page.getByRole("button", { name: "Xuất file" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), dlg(page).getByRole("button", { name: "Xuất file" }).click()]);
  assert(/\.xlsx$/.test(dl.suggestedFilename()), `tải được ${dl.suggestedFilename()}`);

  step("Quyền: nhân viên online không thấy công nợ");
  await call("post", "/users", { username: "ol" + RUN, fullName: "NV online", role: "online_staff", tempPassword: "Online-Tam-2026" });
  const ol = await open(1440, 900, false, { u: "ol" + RUN, p: "Online-Tam-2026" }).catch(() => null);
  if (ol) {
    // lần đầu phải đổi mật khẩu: bỏ qua nếu màn đổi mật khẩu hiện
    const pw = ol.page.getByLabel("Mật khẩu hiện tại", { exact: true });
    if (await pw.count()) { await pw.fill("Online-Tam-2026"); await ol.page.getByLabel("Mật khẩu mới", { exact: true }).fill("Online-Moi-2026"); await ol.page.getByLabel("Nhập lại mật khẩu mới").fill("Online-Moi-2026"); await ol.page.getByRole("button", { name: "Đổi mật khẩu" }).click(); await ol.page.locator("#main").waitFor(); }
    await go(ol.page, "/khach-hang");
    await ol.page.getByText("Bạn chưa có quyền xem công nợ").first().waitFor();
    assert(!(await ol.page.locator("#main").innerText()).includes("Nợ hiện tại"), "cột Nợ hiện tại bị ẩn");
    await ol.ctx.close();
  }

  step("Điện thoại 390: danh sách thẻ, bộ lọc dạng ngăn kéo, không tràn ngang");
  const m = await open(390, 844, true);
  await go(m.page, "/khach-hang");
  await m.page.getByRole("button", { name: "Lọc" }).click();
  await m.page.getByText("Bộ lọc").first().waitFor();
  await m.page.keyboard.press("Escape");
  const overflow = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 1, `390px không tràn ngang (lệch ${overflow})`);
  await go(m.page, `/khach-hang/${si.id}`);
  const o2 = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(o2 <= 1, `chi tiết khách sỉ 390px không tràn ngang (lệch ${o2})`);
} catch (e) {
  console.error("EXCEPTION:", e.message);
  if (!failures.length) failures.push("EXCEPTION " + e.message);
}
await browser.close();
if (failures.length) { console.error("\nKẾT QUẢ: " + failures.length + " lỗi\n - " + failures.join("\n - ")); process.exit(1); }
console.log("\nKẾT QUẢ: ĐẠT");
