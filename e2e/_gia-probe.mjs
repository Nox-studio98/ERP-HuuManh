import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block", locale: "vi-VN" });
const p = await ctx.newPage(); p.setDefaultTimeout(8000);
p.on("pageerror", (e) => console.log("pageerror", e.message));
p.on("console", (m) => { if (m.type() === "error") console.log("console", m.text().slice(0, 300)); });
await p.goto(BASE + "/login");
await p.getByLabel("Tên đăng nhập").fill("chu"); await p.getByLabel("Mật khẩu").fill("ChuCuaHang-2026"); await p.getByRole("button", { name: "Đăng nhập" }).click();
await p.locator("#main").waitFor();
await p.goto(BASE + "/prices");
const t0 = Date.now();
try { await Promise.race([p.evaluate(() => 1), new Promise((_, r) => setTimeout(() => r(new Error("evaluate treo")), 6000))]); console.log("evaluate ok", Date.now() - t0); } catch (e) { console.log(e.message); }
await p.waitForTimeout(2500);
console.log("shot start");
await p.screenshot({ path: process.env.OUT + "/probe.png", timeout: 20000 });
console.log("shot done");
await b.close();
