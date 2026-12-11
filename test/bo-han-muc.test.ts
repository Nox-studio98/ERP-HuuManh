// Bỏ hạn mức công nợ (góp ý khách 11/12/2026): vẫn ghi nợ, giữ kỳ hạn, không còn chặn / duyệt công nợ.
import { beforeAll, describe, expect, it } from "vitest";
import { api } from "./helpers";
import { V, db, deliver, newCustomer, newOrder, seedProducts, tomorrow, uuid } from "./don-si-fixtures";

beforeAll(async () => {
  await seedProducts();
});

const pendingCreditApprovals = async () =>
  (await db().prepare(`SELECT COUNT(*) AS n FROM approvals WHERE type IN ('order.credit_override','customer.credit_change','order.credit')`).first<{ n: number }>())!.n;

describe("bỏ hạn mức công nợ", () => {
  it("API khách bỏ qua creditLimit: lưu 0, không trả về; kỳ hạn lưu thẳng, không phiếu duyệt", async () => {
    const c = await newCustomer({ creditLimit: 900_000_000, paymentTermsDays: 90 }, 1);
    const row = await db().prepare(`SELECT credit_limit, payment_terms_days FROM customers WHERE id = ?`).bind(c.id).first<any>();
    expect(row).toEqual({ credit_limit: 0, payment_terms_days: 90 });
    const d = await api("manager", "GET", `${V}/customers/${c.id}`);
    expect(d.status).toBe(200);
    expect(d.body).not.toHaveProperty("creditLimit");
    // quản lý đổi kỳ hạn 60 ngày, không cần lý do → lưu ngay
    const u = await api("manager", "PUT", `${V}/customers/${c.id}`, { version: d.body.version, paymentTermsDays: 60, creditLimit: 5_000_000 });
    expect(u.status).toBe(200);
    expect(u.body.paymentTermsDays).toBe(60);
    expect(u.body.creditApprovalPending).toBeFalsy();
    expect((await db().prepare(`SELECT credit_limit, payment_terms_days FROM customers WHERE id = ?`).bind(c.id).first<any>())).toEqual({ credit_limit: 0, payment_terms_days: 60 });
    expect(await pendingCreditApprovals()).toBe(0);
  });

  it("khách hạn mức 0 có nợ quá hạn vẫn lập và giữ hàng đơn sỉ; credit-preview chỉ để xem", async () => {
    const c = await newCustomer({}, 1);
    const a = c.addresses[0].id;
    const o1 = await newOrder(c.id, a, [{ productId: 940, unit: "bo", qty: 100 }]); // 500.000đ
    const { invId } = await deliver(o1.id);
    await db().prepare(`UPDATE invoices SET due_date = '2020-01-01' WHERE id = ?`).bind(invId).run();

    const o2 = await newOrder(c.id, a, [{ productId: 940, unit: "bo", qty: 2000 }]); // 10.000.000đ, vượt mọi hạn mức cũ
    const d2 = await api("manager", "GET", `${V}/b2b/orders/${o2.id}`);
    expect(d2.body.status).toBe("confirmed");
    expect(d2.body.credit.overdueCount).toBe(1);
    expect(d2.body).not.toHaveProperty("creditOverrideApprovalId");

    const p = await api("manager", "GET", `${V}/b2b/credit-preview?customerId=${c.id}&amount=1000000`);
    expect(p.status).toBe(200);
    expect(p.body.overdueCount).toBe(1);
    for (const k of ["creditLimit", "available", "ok", "reasons", "overBy"]) expect(p.body).not.toHaveProperty(k);
    expect(await pendingCreditApprovals()).toBe(0);
  });

  it("lô nhiều chi nhánh luôn 'created', đơn giữ hàng ngay, không phiếu duyệt", async () => {
    const c = await newCustomer({}, 2);
    const r = await api("manager", "POST", `${V}/b2b/orders/batch`, {
      customerId: c.id, clientUuid: uuid(), deliveryDate: tomorrow(), source: "sheet",
      orders: c.addresses.map((x) => ({ addressId: x.id, lines: [{ productId: 941, unit: "kg", qty: 50 }] })),
    });
    expect([200, 201]).toContain(r.status);
    expect(r.body).not.toHaveProperty("creditBlocked");
    const b = await db().prepare(`SELECT status, approval_id FROM import_batches WHERE id = ?`).bind(r.body.batchId).first<any>();
    expect(b).toEqual({ status: "created", approval_id: null });
    const st = await db().prepare(`SELECT status FROM orders WHERE import_batch_id = ?`).bind(r.body.batchId).all<{ status: string }>();
    expect(st.results.length).toBe(2);
    expect(st.results.every((x) => x.status === "confirmed")).toBe(true);
    expect(await pendingCreditApprovals()).toBe(0);
  });

  it("các tham số hạn mức đã bỏ không còn trong cài đặt", async () => {
    const s = await db().prepare(`SELECT key FROM settings WHERE key IN ('approval.pos_credit_vnd','pos.retail_credit_default_limit','b2b.new_credit_limit_max_vnd','b2b.new_payment_terms_max_days')`).all();
    expect(s.results).toEqual([]);
  });
});
