import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE=process.env.BASE;
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:"vi-VN"}); const page=await ctx.newPage();
await page.goto(BASE+"/"); 
await page.getByLabel("Tên đăng nhập").fill("chu"); await page.getByLabel("Mật khẩu").fill("ChuCuaHang-2026");
await page.getByRole("button",{name:"Đăng nhập"}).click(); await page.locator("#main").waitFor();
await page.goto(BASE+"/nhap-hang"); await page.locator("#main").waitFor();
await page.getByRole("button",{name:/Phiếu nhập/}).first().click();
await page.waitForTimeout(1500);
const info = await page.evaluate(()=>{
  const d=document.querySelector("dialog"); const out=[];
  let el=document.querySelector("dialog [aria-label='Thao tác phiếu']")||[...document.querySelectorAll("dialog *")].find(e=>e.textContent==="Ghi sổ");
  while(el&&el!==d.parentElement){const cs=getComputedStyle(el);const r=el.getBoundingClientRect();out.push([el.tagName,(el.className||"").toString().slice(0,30),cs.display,cs.overflowY,cs.height,Math.round(r.top),Math.round(r.height),el.scrollHeight,el.clientHeight]);el=el.parentElement;}
  return out;});
console.log(info.map(x=>x.join(" | ")).join("\n"));
await page.screenshot({path:"/home/user/wt-giao-dich/.shots-gd/dbg2.png"}); await b.close();
