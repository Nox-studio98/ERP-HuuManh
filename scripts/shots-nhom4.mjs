// Ảnh chụp màn gom NHÓM 4 (Chấm công + Lương) ở 1440, 1920 và 390, kèm ảnh tài khoản quản lý (bị chặn ở /payroll).
// Dùng: npm run build && AI_MOCK=1 bash scripts/e2e-db.sh .wrangler/f4 9734
//       BASE=http://localhost:9734 SEED=1 node scripts/shots-nhom4.mjs
// SEED=1 (chỉ chạy một lần trên DB mới): tạo nhân viên, xếp ca, nhập công, chốt + tính lương tháng trước,
// 3 yêu cầu bổ sung công chờ duyệt (để thấy nút "Duyệt N công chờ") và tài khoản quản lý.
// Mật khẩu của tài khoản phụ sinh ngẫu nhiên lúc chạy, không lưu ở đâu: ảnh quản lý chỉ chụp trong lần SEED=1.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const req = createRequire(import.meta.url);
let pw; try { pw = req("playwright"); } catch { pw = createRequire("/opt/node-tools/node_modules/")("playwright"); }
const { chromium } = pw;
const BASE = process.env.BASE ?? "http://localhost:9734";
const OUT = process.env.OUT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "screenshots");
mkdirSync(OUT, { recursive: true });
const PASS = process.env.USER_PASS ?? "ChuCuaHang-2026";
const SEED = process.env.SEED === "1";
const hdr = { "X-Requested-With": "hm-erp", "Content-Type": "application/json" };
const TZ = "Asia/Ho_Chi_Minh";
const vnDate = (off = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + off * 86400000));
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const mondayOf = (d) => addDays(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7));
const TODAY = vnDate();
const PAST = (() => { const [y, m] = TODAY.slice(0, 7).split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
const rnd = () => "Tam-" + randomBytes(9).toString("base64url") + "9a";
const browser = await chromium.launch();
const vp = (w, h, mob) => ({ viewport: { width: w, height: h }, deviceScaleFactor: mob ? 2 : 1, isMobile: !!mob, hasTouch: !!mob, serviceWorkers: "block", locale: "vi-VN", timezoneId: TZ });
const errs = [], over = [];
async function open(opts, u = "chu", p = PASS, np) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errs.push("pageerror " + e.message));
  await page.goto(BASE + "/");
  await page.getByLabel("Tên đăng nhập").fill(u); await page.getByLabel("Mật khẩu").fill(p);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  if (np) { await page.getByLabel("Mật khẩu hiện tại").fill(p); await page.getByLabel("Mật khẩu mới", { exact: true }).fill(np); await page.getByLabel("Nhập lại mật khẩu mới").fill(np); await page.getByRole("button", { name: "Đổi mật khẩu" }).click(); }
  await page.locator("#main").waitFor();
  return { ctx, page };
}
const api = async (ctx, m, p, data) => { const r = await ctx.request[m](BASE + "/api/v1" + p, { headers: hdr, data }); if (!r.ok()) throw new Error(`${m} ${p} ${r.status()} ${await r.text()}`); return r.json(); };

let mgr = null;
if (SEED) {
  const { ctx } = await open(vp(1440, 900));
  const P = [["Phương", "Quản lý", 12000000], ["Lan", "Thu ngân", 8320000], ["Hoa", "Thu ngân", 8000000], ["Minh", "Thu ngân", 4800000], ["Tuấn", "Kho", 9100000], ["Dũng", "Giao hàng", 8400000], ["Trang", "Bán sỉ", 12900000]];
  const emps = [];
  for (const [i, [n, pos, sal]] of P.entries()) {
    const body = { fullName: n, position: pos, storeId: 1, hireDate: "2026-01-01", payType: "monthly", baseSalary: sal };
    if (i === 1 || i === 2) body.createUser = { username: "nv" + i + randomBytes(2).toString("hex"), role: "staff" };
    emps.push(await api(ctx, "post", "/employees", body));
  }
  const tpls = (await api(ctx, "get", "/shift-templates")).items;
  const S = tpls.find((t) => t.code === "SANG"), C = tpls.find((t) => t.code === "CHIEU");
  const mon = mondayOf(TODAY);
  const days = [...Array(7)].map((_, i) => addDays(mon, i));
  const pastDays = [...Array(10)].map((_, i) => `${PAST}-${String(i + 2).padStart(2, "0")}`);
  const asg = [];
  emps.forEach((e, i) => { for (const d of [...days, ...pastDays]) if ((i + new Date(d).getUTCDay()) % 7 !== 0) asg.push({ employeeId: e.id, workDate: d, shiftTemplateId: (i % 3 === 2 ? C : S).id }); });
  for (let k = 0; k < asg.length; k += 50) await api(ctx, "post", "/schedule/bulk", { assignments: asg.slice(k, k + 50) });
  const board = await api(ctx, "get", `/attendance/board?from=${PAST}-01&to=${addDays(mon, 6)}`);
  const done = board.cells.filter((c) => c.assignmentId && c.workDate < TODAY);
  for (const [j, c] of done.entries()) {
    if (c.workDate >= mon && j % 5 === 3) continue; // để trống vài ô tuần này → có ô "chưa chấm" / yêu cầu bổ sung
    const ch = c.shiftId === C.id; const late = j % 9 === 4;
    const body = { targets: [{ assignmentId: c.assignmentId }], type: "work", inTime: ch ? (late ? "14:20" : "13:58") : late ? "06:25" : "05:57", outTime: ch ? "22:01" : "14:02", applyLate: true, note: "Nhập mẫu ảnh chụp" };
    if (j % 17 === 8) Object.assign(body, { type: "paid_leave", inTime: undefined, outTime: undefined });
    try { await api(ctx, "post", "/attendance/manual", body); } catch (e) { console.log("manual", e.message.slice(0, 120)); }
  }
  try { await api(ctx, "post", `/timesheets/${PAST}/close`, { force: true, reason: "Chốt mẫu để chụp ảnh" }); } catch (e) { console.log("close", e.message.slice(0, 200)); }
  try { await api(ctx, "post", `/payroll/entries`, { employeeId: emps[1].id, period: PAST, kind: "bonus", amount: 300000, reason: "Chuyên cần", taxable: true }); } catch (e) { console.log(e.message.slice(0, 120)); }
  try { await api(ctx, "post", `/payroll/periods/${PAST}/calculate`, {}); } catch (e) { console.log("calc", e.message.slice(0, 200)); }
  // Yêu cầu bổ sung công chờ duyệt (nhân viên tự gửi) → nút "Duyệt N công chờ"
  const prev = TODAY > mon ? addDays(TODAY, -1) : TODAY;
  for (const [i, type, kind, hh] of [[1, "missing_in", "in", "05:58"], [1, "missing_out", "out", "14:05"], [2, "out_of_area", "in", "13:56"]]) {
    const e = emps[i];
    const np = rnd();
    let s;
    try { s = await open(vp(390, 844, true), e.username, e.tempPassword, np); e.tempPassword = undefined; e.pass = np; } catch { s = await open(vp(390, 844, true), e.username, e.pass); }
    try { await api(s.ctx, "post", "/me/attendance/corrections", { workDate: prev, type, kind, requestedAt: `${prev}T${hh}:00+07:00`, reason: "Quên chấm công, nhờ chủ duyệt" }); } catch (err) { console.log("correction", err.message.slice(0, 160)); }
    await s.ctx.close();
  }
  mgr = { u: "quanly" + randomBytes(2).toString("hex"), p: rnd() };
  try { await api(ctx, "post", "/users", { username: mgr.u, fullName: "Quản lý ảnh", role: "manager", tempPassword: mgr.p }); } catch (e) { console.log(e.message.slice(0, 120)); mgr = null; }
  await ctx.close();
  console.log("đã tạo dữ liệu mẫu", emps.length, asg.length, done.length);
}

const shots = [["/hr/attendance", "gom-chamcong"], ["/payroll", "gom-luong"]];
const sizes = [["1440", vp(1440, 900)], ["1920", vp(1920, 1080)], ["390", vp(390, 844, true)]];
const only = process.env.ONLY;
const check = async (page, tag) => {
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  if (w[0] > w[1]) over.push(`[${tag}] scrollWidth ${w[0]} > ${w[1]}`);
  const bar = await page.evaluate(() => { const b = document.querySelector("[data-testid=board-toolbar]"); if (!b) return null; const ys = new Set([...b.children].map((c) => Math.round(c.getBoundingClientRect().top))); return { rows: ys.size, overflow: b.scrollWidth > b.clientWidth }; });
  if (bar) console.log(`[${tag}] thanh công cụ: ${bar.rows} mốc dọc, tràn=${bar.overflow}`);
};
for (const [tag, opts] of sizes) {
  if (only && !only.split(",").includes(tag)) continue;
  const { ctx, page } = await open(opts);
  for (const [path, name] of shots) {
    await page.goto(BASE + path); await page.locator("#main").waitFor();
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(1500);
    await check(page, `${tag} ${name}`);
    await page.screenshot({ path: `${OUT}/${name}-${tag}.png` });
    if (name === "gom-luong") {
      // cuối trang: hàng tổng trong bảng (PC) / thẻ Tổng + nút dính đáy (điện thoại)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${name}-cuoi-${tag}.png` });
    }
  }
  await ctx.close();
}
if (mgr && (!only || only.includes("mgr"))) {
  const s = await open(vp(1440, 900), mgr.u, mgr.p, rnd());
  await s.page.goto(BASE + "/hr/attendance"); await s.page.waitForTimeout(1500);
  await s.page.screenshot({ path: `${OUT}/gom-chamcong-quanly-1440.png` });
  await s.page.goto(BASE + "/payroll"); await s.page.waitForTimeout(1200);
  await s.page.screenshot({ path: `${OUT}/gom-luong-quanly-1440.png` });
  const txt = await s.page.locator("#main").innerText();
  console.log("quản lý /payroll:", txt.slice(0, 200).replace(/\n/g, " | "));
  if (/Thực lĩnh|\d{1,3}\.\d{3}\.\d{3}/.test(txt)) errs.push("LỘ LƯƠNG cho quản lý!");
}
await browser.close();
if (over.length) console.error("TRÀN NGANG:\n" + over.join("\n"));
if (errs.length) console.error(errs.join("\n"));
console.log("xong");
