import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE=process.env.BASE;
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1440,height:900},locale:"vi-VN"}); const page=await ctx.newPage();
await page.goto(BASE+"/"); await page.getByLabel("Tên đăng nhập").fill("chu"); await page.getByLabel("Mật khẩu").fill("ChuCuaHang-2026");
await page.getByRole("button",{name:"Đăng nhập"}).click(); await page.locator("#main").waitFor();
const r=await page.request.get(BASE+"/api/v1/purchasing/suggestions?onlyNeeded=1",{headers:{"X-Requested-With":"hm-erp"}}); console.log(r.status(), (await r.text()).slice(0,600));
await page.goto(BASE+"/purchasing"); await page.waitForTimeout(2000); await page.screenshot({path:"/home/user/wt-giao-dich/.shots-gd/dbg3.png"});
await b.close();
