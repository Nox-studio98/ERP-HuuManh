// Bảng kê cuối tháng theo khách mẹ: số dư đầu/cuối kỳ khớp sổ, tách chi nhánh, PDF + xlsx, quyền debt.view
import { beforeAll, describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { api, login, testEnv } from "./helpers";
import { app } from "../src/worker/index";
import { FONT_KEYS } from "../src/worker/services/pdf";
import { vnDate } from "../src/worker/lib/time";
import regularFont from "@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf?inline";
import boldFont from "@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf?inline";
import { db, deliver, newCustomer, newOrder, seedProducts, V } from "./don-si-fixtures";

const fromDataUri = (u: string) => Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
beforeAll(async () => {
  await seedProducts();
  await testEnv.FILES.put(FONT_KEYS.regular, fromDataUri(regularFont));
  await testEnv.FILES.put(FONT_KEYS.bold, fromDataUri(boldFont));
});
const prevPeriod = () => { const d = new Date(Date.UTC(Number(vnDate().slice(0, 4)), Number(vnDate().slice(5, 7)) - 2, 15)); return d.toISOString().slice(0, 7); };
const bin = async (role: string, path: string) => {
  const token = await login(role);
  const r = await app.request(path, { headers: { authorization: `Bearer ${token}` } }, testEnv);
  return { status: r.status, type: r.headers.get("content-type"), buf: new Uint8Array(await r.arrayBuffer()) };
};

describe("bảng kê cuối tháng", () => {
  it("số dư đầu/cuối kỳ khớp sổ qua hai tháng, tách chi nhánh, tổng chi nhánh = tổng công ty mẹ", async () => {
    const P = vnDate().slice(0, 7), P0 = prevPeriod();
    const c = await newCustomer();
    const [a, b] = c.addresses.map((x) => x.id);
    // hoá đơn tháng trước (chi nhánh A): lùi ngày lập về tháng trước
    const o1 = await newOrder(c.id, a, [{ productId: 940, unit: "bo", qty: 10 }]);
    const d1 = await deliver(o1.id);
    await db().prepare(`UPDATE invoices SET issue_date = ? WHERE id = ?`).bind(`${P0}-15`, d1.invId).run();
    const inv1 = (await db().prepare(`SELECT total FROM invoices WHERE id = ?`).bind(d1.invId).first<any>())!.total as number;
    // tháng này: hoá đơn chi nhánh B, thu một phần (gạch hoá đơn cũ nhất = chi nhánh A), trả hàng chi nhánh B
    const o2 = await newOrder(c.id, b, [{ productId: 940, unit: "bo", qty: 8 }]);
    const d2 = await deliver(o2.id);
    const inv2 = (await db().prepare(`SELECT total FROM invoices WHERE id = ?`).bind(d2.invId).first<any>())!.total as number;
    const pay = await api("accountant", "POST", `${V}/debts/payments`, { direction: "in", partnerType: "customer", partnerId: c.id, amount: 20_000, method: "cash", fundId: 1 });
    expect(pay.status).toBe(201);
    const lines = (await api("manager", "GET", `${V}/b2b/orders/${o2.id}`)).body.lines;
    const ret = await api("manager", "POST", `${V}/b2b/orders/${o2.id}/returns`, { lines: [{ orderLineId: lines[0].id, qty: 2, unit: "bo", restock: true, reason: "Dập" }], refund: { mode: "debt" } });
    expect(ret.status).toBe(201);

    const m0 = (await api("accountant", "GET", `${V}/debts/statements/customer/${c.id}/monthly?period=${P0}&byBranch=1`)).body;
    expect(m0).toMatchObject({ opening: 0, closing: inv1 });
    expect(m0.invoices).toHaveLength(1);
    const m1 = (await api("accountant", "GET", `${V}/debts/statements/customer/${c.id}/monthly?period=${P}&byBranch=1`)).body;
    expect(m1.opening).toBe(m0.closing);
    expect(m1.totals.invoiced).toBe(inv2);
    expect(m1.totals.paid).toBe(20_000);
    expect(m1.totals.adjusted).toBeGreaterThan(0);
    expect(m1.closing).toBe(m1.opening + inv2 - m1.totals.adjusted - 20_000);
    // khớp sổ: cùng số với sao kê công nợ và với dư nợ hiện tại
    const st = (await api("accountant", "GET", `${V}/debts/statements/customer/${c.id}?from=${P}-01&to=${P}-31`)).body;
    expect(st.opening).toBe(m1.opening);
    expect(st.closing).toBe(m1.closing);
    expect((await api("accountant", "GET", `${V}/customers/${c.id}`)).body.debt.balance).toBe(m1.closing);
    // tách chi nhánh: tổng các chi nhánh = tổng công ty mẹ
    const sum = (k: string) => m1.branches.reduce((s: number, r: any) => s + r[k], 0);
    expect(sum("opening")).toBe(m1.opening);
    expect(sum("closing")).toBe(m1.closing);
    expect(sum("debit") - sum("credit")).toBe(m1.closing - m1.opening);
    const A = m1.branches.find((r: any) => r.addressId === a), B = m1.branches.find((r: any) => r.addressId === b);
    expect(A.opening).toBe(inv1);
    expect(A.credit).toBe(20_000); // phiếu thu gạch hoá đơn cũ nhất (chi nhánh A)
    expect(B.debit).toBe(inv2);
    expect(B.credit).toBe(m1.totals.adjusted);
    // không tách chi nhánh: không có bảng chi nhánh
    expect((await api("accountant", "GET", `${V}/debts/statements/customer/${c.id}/monthly?period=${P}`)).body.branches).toEqual([]);
    expect((await api("accountant", "GET", `${V}/debts/statements/customer/${c.id}/monthly?period=2026-13`)).status).toBe(422);
  });

  it("PDF + xlsx tải được; thiếu quyền debt.view bị từ chối; khách không tồn tại 404", async () => {
    const c = await newCustomer();
    const o = await newOrder(c.id, c.addresses[0].id, [{ productId: 940, unit: "bo", qty: 3 }]);
    await deliver(o.id);
    const P = vnDate().slice(0, 7);
    const pdf = await bin("owner", `${V}/debts/statements/customer/${c.id}/monthly?period=${P}&byBranch=1&format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.type).toBe("application/pdf");
    expect(new TextDecoder("latin1").decode(pdf.buf.slice(0, 5))).toBe("%PDF-");
    const x = await bin("owner", `${V}/debts/statements/customer/${c.id}/monthly?period=${P}&byBranch=1&format=xlsx`);
    expect(x.status).toBe(200);
    const names = Object.keys(unzipSync(x.buf));
    expect(names.some((n) => n.includes("sheet5"))).toBe(true); // 5 sheet khi tách chi nhánh
    expect((await bin("cashier", `${V}/debts/statements/customer/${c.id}/monthly?period=${P}`)).status).toBe(403);
    expect((await api("owner", "GET", `${V}/debts/statements/customer/999999/monthly?period=${P}`)).status).toBe(404);
    expect((await db().prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='debt.monthly_statement_export'`).first<any>()).n).toBe(2);
  });
});
