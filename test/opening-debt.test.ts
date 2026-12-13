import { beforeAll, describe, expect, it } from "vitest";
import { api, seedBase, testEnv } from "./helpers";
import { addDays } from "../src/worker/services/debt";
import { vnDate } from "../src/worker/lib/time";

const V = "/api/v1";
const db = () => testEnv.DB;
const today = vnDate();
const d = (n: number) => addDays(today, n);

beforeAll(async () => {
  await seedBase();
});

describe("opening debt on customer create & existing customers (2-way signed)", () => {
  it("creates customer with negative opening debt (< 0 = customer owes store), syncs across debt/POS/statement, blocks einvoice & ignores revenue", async () => {
    const res = await api("owner", "POST", `${V}/customers`, {
      name: "Nhà hàng Đầu Kỳ Nợ",
      phone: "0911000111",
      paymentTermsDays: 15,
      openingDebt: { amount: -2_500_000, issueDate: d(-10), dueDate: d(-2), note: "Nợ cũ sổ Excel" },
    });
    expect(res.status).toBe(201);
    const cid = res.body.id;
    expect(res.body.debt).toMatchObject({ balance: 2_500_000, outstanding: 2_500_000, credit: 0, overdueAmount: 2_500_000, overdueCount: 1 });
    expect(res.body.openingDebts.locked).toBe(false);
    expect(res.body.openingDebts.entries).toHaveLength(1);
    const entry = res.body.openingDebts.entries[0];
    expect(entry).toMatchObject({ kind: "invoice", amount: -2_500_000, absAmount: 2_500_000, issueDate: d(-10), dueDate: d(-2), note: "Nợ cũ sổ Excel", editable: true, usedAmount: 0 });

    // Danh sách khách (DEBT_CTE) khớp customerDetail
    const list = await api("accountant", "GET", `${V}/customers?q=${res.body.code}`);
    expect(list.body.items[0].debt).toMatchObject({ balance: 2_500_000, outstanding: 2_500_000, overdueAmount: 2_500_000 });

    // GET /invoices và GET /pos/customers/:id/debts đều trả isOpening = true
    const invs = await api("accountant", "GET", `${V}/invoices?customerId=${cid}&status=open`);
    expect(invs.body.items).toHaveLength(1);
    expect(invs.body.items[0]).toMatchObject({ id: entry.id, isOpening: true, outstanding: 2_500_000, note: "Nợ cũ sổ Excel" });

    const posDebts = await api("cashier", "GET", `${V}/pos/customers/${cid}/debts`);
    expect(posDebts.status).toBe(200);
    expect(posDebts.body.invoices[0]).toMatchObject({ id: entry.id, isOpening: true, outstanding: 2_500_000 });

    // Sao kê hiển thị docType riêng cho nợ đầu kỳ và số dư khớp
    const stmt = await api("accountant", "GET", `${V}/debts/statements/customer/${cid}`);
    expect(stmt.body.closing).toBe(2_500_000);
    expect(stmt.body.lines[0]).toMatchObject({ docType: "opening_balance_receivable", docCode: entry.code, debit: 2_500_000, credit: 0, balance: 2_500_000 });

    // Không làm phồng doanh thu ở lịch sử khách hàng
    const hist = await api("owner", "GET", `${V}/customers/${cid}/history`);
    expect(hist.body.revenueByMonth).toEqual([]);
    expect(hist.body.invoices[0].isOpening).toBe(true);

    // Chặn phát hành HĐĐT (cả đơn lẻ lẫn hàng loạt)
    const e1 = await api("accountant", "POST", `${V}/invoices/${entry.id}/einvoice`, {});
    expect(e1.status).toBe(422);
    expect(e1.body.error.code).toBe("opening_no_einvoice");

    const e2 = await api("accountant", "POST", `${V}/invoices/bulk-einvoice`, { invoiceIds: [entry.id] });
    expect(e2.status).toBe(202);
    expect(e2.body.failed).toBe(1);
    expect(e2.body.results[0].error.code).toBe("opening_no_einvoice");

    // Thu một phần tiền → chứng từ đầu kỳ tự khoá sửa/huỷ
    const pay = await api("accountant", "POST", `${V}/debts/payments`, {
      direction: "in", partnerType: "customer", partnerId: cid, fundId: 1, amount: 1_000_000, method: "cash",
    });
    expect(pay.status).toBe(201);
    const afterPay = await api("accountant", "GET", `${V}/customers/${cid}/opening-debt`);
    expect(afterPay.body.entries[0]).toMatchObject({ editable: false, usedAmount: 1_000_000 });

    const blockedPatch = await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/invoice/${entry.id}`, { amount: -3_000_000 });
    expect(blockedPatch.status).toBe(409);
    expect(blockedPatch.body.error.code).toBe("opening_in_use");

    const blockedDel = await api("owner", "DELETE", `${V}/customers/${cid}/opening-debt/invoice/${entry.id}`, { reason: "Thử xoá sau thu" });
    expect(blockedDel.status).toBe(409);
    expect(blockedDel.body.error.code).toBe("opening_in_use");
  });

  it("creates customer with positive opening debt (> 0 = store owes customer / credit), creates no fake cash, and supports refund + offset to new invoice", async () => {
    const vouchersBefore = (await db().prepare(`SELECT COUNT(*) n FROM cash_vouchers`).first<{ n: number }>())!.n;
    const res = await api("owner", "POST", `${V}/customers`, {
      name: "Chị Lan Dư Có Đầu Kỳ",
      phone: "0911000222",
      openingDebt: { amount: 800_000, issueDate: d(-5), note: "Khách ứng trước từ sổ cũ" },
    });
    expect(res.status).toBe(201);
    const cid = res.body.id;

    // Không tạo phiếu thu/chi quỹ ảo
    const vouchersAfter = (await db().prepare(`SELECT COUNT(*) n FROM cash_vouchers`).first<{ n: number }>())!.n;
    expect(vouchersAfter).toBe(vouchersBefore);

    // Số dư ròng = -800,000 (dư có 800,000) khớp ở mọi điểm đọc
    expect(res.body.debt).toMatchObject({ balance: -800_000, outstanding: 0, unapplied: 0, invoiceCredit: 800_000, credit: 800_000 });
    const entry = res.body.openingDebts.entries[0];
    expect(entry).toMatchObject({ kind: "adjustment", amount: 800_000, absAmount: 800_000, issueDate: d(-5), dueDate: null, note: "Khách ứng trước từ sổ cũ", editable: true });

    const list = await api("accountant", "GET", `${V}/customers?q=${res.body.code}`);
    expect(list.body.items[0].debt.balance).toBe(-800_000);

    const recv = await api("accountant", "GET", `${V}/debts/receivables?q=${res.body.code}`);
    expect(recv.body.items[0]).toMatchObject({ balance: -800_000, credit: 800_000, invoiceCredit: 800_000, unapplied: 0 });

    const sum = await api("accountant", "GET", `${V}/debts/summary?group=company&q=${res.body.code}`);
    expect(sum.body.items[0]).toMatchObject({ balance: -800_000, credit: 800_000 });

    const stmt1 = await api("accountant", "GET", `${V}/debts/statements/customer/${cid}`);
    expect(stmt1.body.closing).toBe(-800_000);
    expect(stmt1.body.lines[0]).toMatchObject({ docType: "opening_balance", docCode: entry.code, debit: 0, credit: 800_000, balance: -800_000 });

    // Không hoàn vượt quá số dư có
    expect((await api("accountant", "POST", `${V}/debts/payments`, {
      direction: "out", partnerType: "customer", partnerId: cid, fundId: 1, amount: 900_000, method: "cash",
    })).status).toBe(422);

    // 1) Hoàn trả tiền mặt 300,000 cho khách → còn dư có 500,000, chứng từ đầu kỳ bị khoá sửa/huỷ
    const ref = await api("accountant", "POST", `${V}/debts/payments`, {
      direction: "out", partnerType: "customer", partnerId: cid, fundId: 1, amount: 300_000, method: "cash", note: "Hoàn bớt tiền ứng trước",
    });
    expect(ref.status).toBe(201);
    const afterRef = await api("accountant", "GET", `${V}/customers/${cid}`);
    expect(afterRef.body.debt).toMatchObject({ balance: -500_000, credit: 500_000, invoiceCredit: 500_000 });
    expect(afterRef.body.openingDebts.entries[0]).toMatchObject({ editable: false, usedAmount: 300_000 });
    expect((await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/adjustment/${entry.id}`, { amount: 900_000 })).status).toBe(409);
    expect((await api("owner", "DELETE", `${V}/customers/${cid}/opening-debt/adjustment/${entry.id}`, { reason: "Thử xoá sau hoàn" })).status).toBe(409);

    // 2) Phát sinh hoá đơn bán mới 1,200,000 và cấn trừ 500,000 dư có đầu kỳ còn lại → còn nợ 700,000
    await db().prepare(`INSERT INTO invoices(code, kind, customer_id, issue_date, due_date, subtotal, total, einvoice_status, created_by) VALUES ('T-OPEN-NEW1', 'sale', ?, ?, ?, 1200000, 1200000, 'not_required', 1)`).bind(cid, today, d(15)).run();
    const newInv = await db().prepare(`SELECT id FROM invoices WHERE code = 'T-OPEN-NEW1'`).first<{ id: number }>();

    // Vượt 500,000 bị chặn
    expect((await api("accountant", "POST", `${V}/debts/adjustments`, {
      type: "return_credit", partnerType: "customer", partnerId: cid, amount: 550_000, reason: "Cấn vượt dư có", invoiceId: newInv!.id,
    })).status).toBe(422);

    const apply = await api("accountant", "POST", `${V}/debts/adjustments`, {
      type: "return_credit", partnerType: "customer", partnerId: cid, amount: 500_000, reason: "Cấn dư có đầu kỳ vào đơn mới", invoiceId: newInv!.id,
    });
    expect(apply.status).toBe(201);

    const afterApply = await api("accountant", "GET", `${V}/customers/${cid}`);
    expect(afterApply.body.debt).toMatchObject({ balance: 700_000, outstanding: 700_000, credit: 0, invoiceCredit: 0 });

    const listAfter = await api("accountant", "GET", `${V}/customers?q=${res.body.code}`);
    expect(listAfter.body.items[0].debt.balance).toBe(700_000);

    const stmt2 = await api("accountant", "GET", `${V}/debts/statements/customer/${cid}`);
    expect(stmt2.body.closing).toBe(700_000);
  });

  it("supports adding, editing, sign-flipping (- <-> +) and deleting opening debt on existing customers", async () => {
    const cu = await api("owner", "POST", `${V}/customers`, { name: "Khách Có Sẵn Sửa Nợ", phone: "0911000333", paymentTermsDays: 10 });
    expect(cu.status).toBe(201);
    const cid = cu.body.id;
    expect(cu.body.openingDebts.entries).toEqual([]);

    // Thêm nợ đầu kỳ âm cho khách có sẵn
    const add = await api("owner", "POST", `${V}/customers/${cid}/opening-debt`, { amount: -1_000_000, issueDate: d(-3), note: "Nợ cũ đợt 1" });
    expect(add.status).toBe(201);
    const invEntry = add.body.entries[0];
    expect(invEntry).toMatchObject({ kind: "invoice", amount: -1_000_000, dueDate: d(7), editable: true });

    // Sửa cùng chiều âm
    const editSame = await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/invoice/${invEntry.id}`, { amount: -1_500_000, dueDate: d(12), note: "Sửa lại đúng số" });
    expect(editSame.status).toBe(200);
    expect(editSame.body.entries[0]).toMatchObject({ kind: "invoice", id: invEntry.id, amount: -1_500_000, dueDate: d(12), note: "Sửa lại đúng số" });
    expect((await api("owner", "GET", `${V}/customers/${cid}`)).body.debt.balance).toBe(1_500_000);

    // Đổi chiều âm → dương (khách nợ -> cửa hàng nợ khách)
    const flipToPos = await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/invoice/${invEntry.id}`, { amount: 600_000, note: "Đổi sang mình nợ khách" });
    expect(flipToPos.status).toBe(200);
    expect(flipToPos.body.entries).toHaveLength(1);
    const adjEntry = flipToPos.body.entries[0];
    expect(adjEntry).toMatchObject({ kind: "adjustment", amount: 600_000, note: "Đổi sang mình nợ khách" });
    expect((await api("owner", "GET", `${V}/customers/${cid}`)).body.debt).toMatchObject({ balance: -600_000, credit: 600_000 });

    // Sửa cùng chiều dương
    const editPos = await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/adjustment/${adjEntry.id}`, { amount: 750_000, issueDate: d(-1), note: "Cập nhật dư có" });
    expect(editPos.status).toBe(200);
    expect(editPos.body.entries[0]).toMatchObject({ kind: "adjustment", id: adjEntry.id, amount: 750_000, issueDate: d(-1) });

    // Đổi chiều dương → âm lại
    const flipToNeg = await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/adjustment/${adjEntry.id}`, { amount: -900_000 });
    expect(flipToNeg.status).toBe(200);
    const inv2 = flipToNeg.body.entries[0];
    expect(inv2).toMatchObject({ kind: "invoice", amount: -900_000 });
    expect((await api("owner", "GET", `${V}/customers/${cid}`)).body.debt.balance).toBe(900_000);

    // Huỷ chứng từ đầu kỳ (bắt buộc lý do)
    expect((await api("owner", "DELETE", `${V}/customers/${cid}/opening-debt/invoice/${inv2.id}`, { reason: "x" })).status).toBe(422);
    const del = await api("owner", "DELETE", `${V}/customers/${cid}/opening-debt/invoice/${inv2.id}`, { reason: "Nhập nhầm khách" });
    expect(del.status).toBe(200);
    expect(del.body.entries).toEqual([]);
    expect((await api("owner", "GET", `${V}/customers/${cid}`)).body.debt).toMatchObject({ balance: 0, outstanding: 0, credit: 0 });
  });

  it("enforces debt.write permission and opening_balances_lock while still allowing normal customer creation after lock", async () => {
    // Thu ngân không có debt.write
    const noPerm = await api("cashier", "POST", `${V}/customers`, { name: "Khách Thu Ngân", openingDebt: { amount: -100_000 } });
    expect(noPerm.status).toBe(403);

    const cu = await api("owner", "POST", `${V}/customers`, { name: "Khách Trước Khi Khoá", phone: "0911000444", openingDebt: { amount: 200_000 } });
    expect(cu.status).toBe(201);
    const cid = cu.body.id;
    const adjId = cu.body.openingDebts.entries[0].id;

    expect((await api("cashier", "POST", `${V}/customers/${cid}/opening-debt`, { amount: -50_000 })).status).toBe(403);

    // Khoá số dư đầu kỳ
    expect((await api("owner", "POST", `${V}/debts/opening-balances/lock`, {})).status).toBe(200);

    // Tạo khách kèm nợ đầu kỳ bị chặn 423
    const lockedCreate = await api("owner", "POST", `${V}/customers`, { name: "Khách Sau Khoá Có Nợ", phone: "0911000555", openingDebt: { amount: -50_000 } });
    expect(lockedCreate.status).toBe(423);
    expect(lockedCreate.body.error.code).toBe("opening_locked");

    // Tạo khách bình thường (không có nợ đầu kỳ) vẫn thành công
    const okCreate = await api("owner", "POST", `${V}/customers`, { name: "Khách Sau Khoá Bình Thường", phone: "0911000555" });
    expect(okCreate.status).toBe(201);

    // Thêm / sửa / huỷ nợ đầu kỳ của khách cũ đều trả 423 và editable = false
    const listAfterLock = await api("owner", "GET", `${V}/customers/${cid}/opening-debt`);
    expect(listAfterLock.body.locked).toBe(true);
    expect(listAfterLock.body.entries[0].editable).toBe(false);
    expect((await api("owner", "POST", `${V}/customers/${cid}/opening-debt`, { amount: -10_000 })).status).toBe(423);
    expect((await api("owner", "PATCH", `${V}/customers/${cid}/opening-debt/adjustment/${adjId}`, { amount: 300_000 })).status).toBe(423);
    expect((await api("owner", "DELETE", `${V}/customers/${cid}/opening-debt/adjustment/${adjId}`, { reason: "Thử huỷ sau khoá" })).status).toBe(423);
  });
});
