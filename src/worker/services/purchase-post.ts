/**
 * Ghi sổ phiếu nhập hàng — phần "mua hàng" của nhóm Giao dịch (tách khỏi routes/inventory.ts cho gọn):
 *  - DX-2/DX-3: giảm giá dòng + cả phiếu, chi phí nhập (NCC thu hộ cộng nợ; bên thứ ba ghi phiếu chi) phân bổ vào giá vốn lô (`lots.unit_cost`).
 *  - DX-4: chặn trùng số hoá đơn NCC (mở khoá bằng lý do, có nhật ký). DX-5: NCC ngừng giao dịch không nhận phiếu mới.
 *  - DX-6: hạn trả tính từ ngày hoá đơn NCC; phiếu nằm trong kỳ đã khoá bị chặn ngay.
 *  - DX-1/GD2: trả NCC ngay (phiếu chi + gạch nợ cùng batch). Thủ kho (không có debt.write) chỉ trả tiền mặt trong hạn mức/ngày, chờ kế toán đối soát.
 *  - DX-7: cảnh báo giá nhập lệch / giá bán thấp hơn giá vốn mới (không chặn).
 *  - DX-8: dư có NCC (trả hàng sau khi đã thanh toán, chế độ "trừ nợ lần sau") tự cấn vào hoá đơn mua mới.
 * Mọi câu lệnh trả về để gộp vào MỘT db.batch cùng audit (xem postedStmts trong inventory.ts).
 */
import type { Context } from "hono";
import type { AppBindings } from "../env";
import { AppError, conflict } from "../lib/errors";
import { can } from "../lib/rbac";
import { nextCode, PREFIX } from "../lib/codes";
import { vnDate, vnDayRangeUtc } from "../lib/time";
import { addDays } from "./debt";
import { assertStmt } from "./guard";
import { assertPeriodOpen } from "./period";
import { categoryId, voucherStmt } from "./debt-ledger";
import { outNeedsApproval } from "./debt-ledger";
import { getSettingInt } from "./settings";
import { resolvePrice } from "./pricing";
import { computeReceipt, unitCostOf, type CalcCost, type CalcResult, type VatMode } from "./purchase-calc";

type Ctx = Context<AppBindings>;

export interface PurchaseWarning {
  code: "price_change" | "margin_low" | "zero_cost";
  productId: number;
  lineId: number;
  [k: string]: unknown;
}

export const normRef = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();

export async function getVatMode(db: D1Database): Promise<VatMode> {
  const r = await db.prepare(`SELECT value FROM settings WHERE key = 'purchase.vat_mode'`).first<{ value: string }>();
  return r?.value === "off" || r?.value === "deduct" ? r.value : "cost";
}

export async function loadDocCosts(db: D1Database, docId: number) {
  const { results } = await db
    .prepare(`SELECT c.*, t.name AS type_name, t.code AS type_code FROM stock_doc_costs c JOIN purchase_cost_types t ON t.id = c.type_id WHERE c.doc_id = ? ORDER BY c.id`)
    .bind(docId)
    .all<any>();
  return results;
}

/** Dư có NCC chưa cấn: phiếu điều chỉnh 'return_credit' của NCC còn phần chưa gạch vào hoá đơn (FIFO theo id). */
export async function supplierCredits(db: D1Database, supplierId: number): Promise<{ id: number; code: string; remaining: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.code, d.amount - COALESCE((SELECT SUM(x.amount) FROM debt_allocations x WHERE x.adjustment_id = d.id), 0) AS remaining
         FROM debt_adjustments d WHERE d.partner_type = 'supplier' AND d.partner_id = ? AND d.type = 'return_credit' AND d.status = 'posted' ORDER BY d.id`,
    )
    .bind(supplierId)
    .all<any>();
  return results.filter((r) => r.remaining > 0);
}

/** Tổng thủ kho (hoặc người dùng) đã trả tiền ngay trong ngày VN hôm nay, tính theo phiếu nhập đã ghi sổ. */
async function cashPaidToday(db: D1Database, userId: number): Promise<number> {
  const r = vnDayRangeUtc(vnDate());
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(pay_now_amount + (SELECT COALESCE(SUM(c.amount),0) FROM stock_doc_costs c WHERE c.doc_id = stock_docs.id AND c.payer = 'third_party' AND c.voucher_id IS NOT NULL)), 0) AS s
         FROM stock_docs WHERE type = 'receipt' AND status = 'posted' AND created_by = ? AND pay_recon_status IN ('pending','confirmed') AND posted_at >= ? AND posted_at < ?`,
    )
    .bind(userId, r.from, r.to)
    .first<{ s: number }>();
  return row?.s ?? 0;
}

export function calcFromDoc(doc: any, lines: any[], costs: any[], vatMode: VatMode): CalcResult {
  const val = (cost: number, qty: number) => Math.round((cost * Math.abs(qty)) / 1000);
  return computeReceipt({
    lines: lines.map((l) => ({
      id: l.id,
      amount: l.amount ?? val(l.unit_cost ?? 0, l.qty_milli),
      discount: l.discount ?? 0,
      qtyMilli: l.qty_milli,
      vatRateBp: l.vat_rate_bp ?? null,
    })),
    docDiscount: doc.discount_amount ?? 0,
    costs: costs.map<CalcCost>((c) => ({ amount: c.amount, payer: c.payer, method: c.method })),
    vatMode,
    legacyVat: doc.vat_amount ?? 0,
  });
}

/** Cảnh báo giá (không chặn): lệch giá nhập, giá bán thấp hơn giá vốn mới cộng biên tối thiểu, giá vốn 0 (hàng tặng). */
export async function priceWarnings(db: D1Database, doc: any, lines: any[], calc: CalcResult): Promise<PurchaseWarning[]> {
  const out: PurchaseWarning[] = [];
  const alertPct = await getSettingInt(db, "purchase.price_alert_pct", 15);
  const minMarginBp = await getSettingInt(db, "purchase.min_margin_bp", 800);
  for (const l of lines) {
    const cl = calc.lines.find((x) => x.id === l.id)!;
    const newCost = cl.adjusted ? unitCostOf(cl.landed, l.qty_milli) : l.unit_cost ?? 0;
    if (newCost === 0) out.push({ code: "zero_cost", productId: l.product_id, lineId: l.id });
    const prev = await db
      .prepare(`SELECT unit_cost, received_at FROM lots WHERE product_id = ? AND (receipt_doc_id IS NULL OR receipt_doc_id <> ?) ORDER BY (supplier_id IS ?) DESC, received_at DESC, id DESC LIMIT 1`)
      .bind(l.product_id, doc.id, doc.supplier_id ?? null)
      .first<{ unit_cost: number; received_at: string }>();
    if (prev && prev.unit_cost > 0 && newCost > 0) {
      const pct = Math.round(((newCost - prev.unit_cost) / prev.unit_cost) * 1000) / 10;
      if (Math.abs(pct) > alertPct) out.push({ code: "price_change", productId: l.product_id, lineId: l.id, prevUnitCost: prev.unit_cost, newUnitCost: newCost, pct, prevAt: prev.received_at });
    }
    if (newCost > 0) {
      try {
        const sell = (await resolvePrice(db, l.product_id, { channel: "pos" })).unitPrice;
        const marginBp = Math.round(((sell - newCost) * 10000) / sell);
        if (sell <= newCost || marginBp < minMarginBp) out.push({ code: "margin_low", productId: l.product_id, lineId: l.id, sellPrice: sell, newUnitCost: newCost, marginBp });
      } catch {
        /* chưa có giá bán: không cảnh báo biên */
      }
    }
  }
  return out;
}

/** Số hoá đơn NCC đã dùng ở hoá đơn mua còn hiệu lực của cùng NCC (ngoài phiếu `exceptDocId`). */
export async function findDuplicateRef(db: D1Database, supplierId: number, ref: string, exceptDocId: number | null) {
  const n = normRef(ref);
  if (!n) return null;
  return db
    .prepare(
      `SELECT b.id, b.code FROM supplier_bills b WHERE b.supplier_id = ? AND b.status = 'open' AND b.kind = 'goods' AND UPPER(TRIM(b.supplier_ref)) = ? AND (b.stock_doc_id IS NULL OR b.stock_doc_id <> ?) LIMIT 1`,
    )
    .bind(supplierId, n, exceptDocId ?? 0)
    .first<{ id: number; code: string }>();
}

export interface ReceiptPostPlan {
  /** Giá vốn / đơn vị chính của lô theo dòng (id dòng → VND); chỉ có khi dòng bị điều chỉnh hoặc VAT khấu trừ. */
  unitCostByLine: Map<number, number>;
  calc: CalcResult;
  /** Tổng ghi vào stock_docs.total_amount (= số phải trả NCC khi có NCC, ngược lại = tiền hàng sau giảm giá). */
  total: number;
  /** Tổng giá trị đã phân bổ vào lô để tính chênh lệch làm tròn. */
  landedTotal: number;
  warnings: PurchaseWarning[];
  /** Các câu lệnh đặt SAU câu lệnh tạo lô: hoá đơn mua, chi phí, cấn dư có, trả NCC ngay, cập nhật chứng từ + dòng. */
  stmts: D1PreparedStatement[];
}

/** Kiểm tra + dựng kế hoạch ghi sổ phần mua hàng của phiếu nhập. Ném lỗi nghiệp vụ trước khi ghi bất cứ thứ gì. */
export async function planReceiptPurchase(c: Ctx, doc: any, lines: any[]): Promise<ReceiptPostPlan> {
  const db = c.env.DB;
  const u = c.get("user");
  const vatMode = await getVatMode(db);
  const costs = await loadDocCosts(db, doc.id);
  const calc = calcFromDoc(doc, lines, costs, vatMode);
  const supplierId: number | null = doc.supplier_id ?? null;
  const today = vnDate();

  if ((doc.discount_amount ?? 0) > calc.grossTotal - calc.lineDiscountTotal) throw new AppError(422, "discount_exceeds_total", "Giảm giá phiếu lớn hơn tiền hàng");
  for (const l of lines) {
    const amt = l.amount ?? Math.round(((l.unit_cost ?? 0) * l.qty_milli) / 1000);
    if ((l.discount ?? 0) > amt) throw new AppError(422, "discount_exceeds_line", "Giảm giá dòng lớn hơn thành tiền của dòng", { lineId: l.id });
  }
  if (!supplierId) {
    if (costs.some((x: any) => x.payer === "supplier")) throw new AppError(422, "cost_needs_supplier", "Chi phí do NCC thu hộ cần chọn nhà cung cấp");
    if ((doc.pay_now_amount ?? 0) > 0) throw new AppError(422, "pay_needs_supplier", "Trả tiền ngay cần chọn nhà cung cấp");
  }

  const stmts: D1PreparedStatement[] = [];
  const unitCostByLine = new Map<number, number>();
  const lineUpd: D1PreparedStatement[] = [];
  for (const l of lines) {
    const cl = calc.lines.find((x) => x.id === l.id)!;
    const newCost = cl.adjusted ? unitCostOf(cl.landed, l.qty_milli) : l.unit_cost;
    if (cl.adjusted) unitCostByLine.set(l.id, newCost);
    lineUpd.push(db.prepare(`UPDATE stock_doc_lines SET landed_unit_cost = ?, vat_amount = ? WHERE id = ?`).bind(newCost, cl.vat, l.id));
  }

  const warnings = await priceWarnings(db, doc, lines, calc);
  const total = supplierId ? calc.billTotal : calc.goodsNet;
  const landedTotal = calc.lines.reduce((s, x) => s + x.landed, 0);
  let paidOutNow = 0;
  let reconStatus: "none" | "pending" = "none";

  if (supplierId) {
    const sup = await db.prepare(`SELECT id, active, payment_terms_days d, name FROM suppliers WHERE id = ?`).bind(supplierId).first<any>();
    if (!sup) throw new AppError(422, "invalid_supplier", "Nhà cung cấp không tồn tại");
    if (!sup.active) throw new AppError(422, "supplier_inactive", "Nhà cung cấp đã ngừng giao dịch, không lập phiếu nhập mới được", { supplierId });
    // DX-6 / edge 13: kỳ của ngày hoá đơn NCC và của hôm nay đều phải còn mở
    if (doc.invoice_date) await assertPeriodOpen(db, doc.invoice_date, "phiếu nhập (ngày hoá đơn NCC)");
    await assertPeriodOpen(db, new Date(), "phiếu nhập");
    // DX-4: chặn trùng số hoá đơn NCC
    const ref = normRef(doc.supplier_ref);
    if (ref && !(doc.dup_ref_reason ?? "").trim()) {
      const dup = await findDuplicateRef(db, supplierId, ref, doc.id);
      if (dup) throw conflict("duplicate_supplier_ref", `Số hoá đơn ${doc.supplier_ref} của nhà cung cấp này đã nhập ở hoá đơn mua ${dup.code}. Nếu thật sự nhập lại, ghi lý do mở khoá trên phiếu.`, { billCode: dup.code, billId: dup.id });
    }
    if (calc.vatTotal > calc.billTotal) throw new AppError(422, "vat_exceeds_total", "VAT đầu vào không được lớn hơn tổng tiền phiếu nhập", { vatAmount: calc.vatTotal, total: calc.billTotal });

    const issue = today;
    const base = doc.invoice_date || issue;
    const due = addDays(base, sup.d ?? 0);
    const billCode = total > 0 ? await nextCode(db, "CNP") : null;
    if (billCode) {
      const rf = doc.supplier_ref?.trim() || null;
      if (ref && !(doc.dup_ref_reason ?? "").trim()) {
        stmts.push(
          assertStmt(
            db, "purchase.dup_ref",
            `SELECT NOT EXISTS (SELECT 1 FROM supplier_bills WHERE supplier_id = ? AND status = 'open' AND kind = 'goods' AND UPPER(TRIM(supplier_ref)) = ? AND (stock_doc_id IS NULL OR stock_doc_id <> ?))`,
            [supplierId, ref, doc.id],
          ),
        );
      }
      stmts.push(
        db
          .prepare(
            `INSERT INTO supplier_bills(code, supplier_id, stock_doc_id, supplier_ref, is_provisional, issue_date, due_date, total, created_by, vat_amount, invoice_date, discount_amount, cost_amount)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .bind(billCode, supplierId, doc.id, rf, rf ? 0 : 1, issue, due, calc.billTotal, doc.created_by, calc.vatTotal, doc.invoice_date ?? null, calc.lineDiscountTotal + calc.docDiscount, calc.supplierCost),
      );

      // Dư có NCC (trả hàng sau khi đã thanh toán) tự cấn vào hoá đơn mới — chỉ phần chưa trả ngay
      let left = calc.billTotal;
      for (const cr of await supplierCredits(db, supplierId)) {
        if (left <= 0) break;
        const take = Math.min(cr.remaining, left);
        stmts.push(
          db
            .prepare(`INSERT INTO debt_allocations(payment_id, adjustment_id, invoice_id, bill_id, amount) VALUES (NULL, ?, NULL, (SELECT id FROM supplier_bills WHERE code = ?), ?)`)
            .bind(cr.id, billCode, take),
        );
        left -= take;
      }

      // DX-1: trả NCC ngay
      const pay = doc.pay_now_amount ?? 0;
      if (pay > 0) {
        if (pay > left) throw new AppError(422, "pay_exceeds_due", `Tiền trả ngay (${pay}đ) vượt số còn phải trả của phiếu (${left}đ)`, { due: left });
        if (!doc.pay_now_fund_id || !doc.pay_now_method) throw new AppError(422, "pay_needs_fund", "Chọn quỹ và hình thức khi trả NCC ngay");
        const fund = await db.prepare(`SELECT id, type FROM funds WHERE id = ? AND active = 1`).bind(doc.pay_now_fund_id).first<any>();
        if (!fund) throw new AppError(422, "fund_not_found", "Quỹ không tồn tại hoặc đã ngừng");
        if (!can(u.role, "debt.write")) {
          const limit = await getSettingInt(db, "purchase.warehouse_cash_limit_vnd", 2_000_000);
          if (doc.pay_now_method !== "cash" || fund.type !== "cash") throw new AppError(403, "pay_cash_only", "Thủ kho chỉ ghi được khoản trả bằng tiền mặt (quỹ tiền mặt); chuyển khoản do kế toán xử lý");
          const used = await cashPaidToday(db, u.id);
          const thirdPaid = costs.filter((x: any) => x.payer === "third_party" && x.fund_id).reduce((s: number, x: any) => s + x.amount, 0);
          if (used + pay + thirdPaid > limit) throw new AppError(403, "pay_over_limit", `Vượt hạn mức tiền mặt thủ kho trong ngày (${limit}đ, đã dùng ${used}đ)`, { limit, used });
          reconStatus = "pending";
        } else {
          const gate = await outNeedsApproval(db, u.role, pay);
          if (gate.needApproval) throw new AppError(422, "pay_needs_approval", `Khoản trả ${pay}đ vượt ngưỡng duyệt (${gate.threshold}đ): ghi nợ phiếu rồi trả ở màn Công nợ để chủ duyệt`, { threshold: gate.threshold });
        }
        const pCode = await nextCode(db, "TTN");
        const vCode = await nextCode(db, PREFIX.cashOut);
        const cat = await categoryId(db, ["TIEN_HANG"], "out");
        stmts.push(
          assertStmt(db, "purchase.pay_fund", `SELECT active = 1 FROM funds WHERE id = ?`, [doc.pay_now_fund_id]),
          voucherStmt(db, { code: vCode, direction: "out", fundId: doc.pay_now_fund_id, categoryId: cat, amount: pay, counterparty: sup.name, refType: "debt_payment", note: `Trả ngay phiếu nhập ${doc.code}`, userId: u.id }),
          db
            .prepare(
              `INSERT INTO debt_payments(code, direction, partner_type, partner_id, fund_id, amount, method, ref, paid_at, cash_voucher_id, note, created_by)
               VALUES (?, 'out', 'supplier', ?, ?, ?, ?, ?, ?, (SELECT id FROM cash_vouchers WHERE code = ?), ?, ?)`,
            )
            .bind(pCode, supplierId, doc.pay_now_fund_id, pay, doc.pay_now_method, doc.code, new Date().toISOString(), vCode, `Trả ngay phiếu nhập ${doc.code}`, u.id),
          db.prepare(`UPDATE cash_vouchers SET ref_id = (SELECT id FROM debt_payments WHERE code = ?) WHERE code = ?`).bind(pCode, vCode),
          db
            .prepare(`INSERT INTO debt_allocations(payment_id, adjustment_id, invoice_id, bill_id, amount) VALUES ((SELECT id FROM debt_payments WHERE code = ?), NULL, NULL, (SELECT id FROM supplier_bills WHERE code = ?), ?)`)
            .bind(pCode, billCode, pay),
        );
        paidOutNow += pay;
      }
    } else if ((doc.pay_now_amount ?? 0) > 0) {
      throw new AppError(422, "pay_exceeds_due", "Phiếu không có số phải trả để trả ngay");
    }
  }

  // Chi phí bên thứ ba: phiếu chi ngay lúc ghi sổ (đã tính vào giá vốn nên khoản mục không vào lãi lỗ lần nữa)
  for (const cost of costs.filter((x: any) => x.payer === "third_party")) {
    if (!cost.fund_id) continue; // chưa chi (sẽ chi sau bằng phiếu chi thủ công)
    const fund = await db.prepare(`SELECT id, type FROM funds WHERE id = ? AND active = 1`).bind(cost.fund_id).first<any>();
    if (!fund) throw new AppError(422, "fund_not_found", "Quỹ trả chi phí nhập không tồn tại hoặc đã ngừng");
    if (!can(u.role, "debt.write")) {
      if (fund.type !== "cash") throw new AppError(403, "pay_cash_only", "Thủ kho chỉ chi chi phí nhập bằng tiền mặt");
      const limit = await getSettingInt(db, "purchase.warehouse_cash_limit_vnd", 2_000_000);
      const used = await cashPaidToday(db, u.id);
      if (used + paidOutNow + cost.amount > limit) throw new AppError(403, "pay_over_limit", `Vượt hạn mức tiền mặt thủ kho trong ngày (${limit}đ)`, { limit, used });
      reconStatus = "pending";
    }
    paidOutNow += cost.amount;
    const vCode = await nextCode(db, PREFIX.cashOut);
    const cat = await categoryId(db, ["CHI_PHI_NHAP_HANG"], "out");
    stmts.push(
      voucherStmt(db, { code: vCode, direction: "out", fundId: cost.fund_id, categoryId: cat, amount: cost.amount, counterparty: cost.type_name, refType: "stock_doc", refId: doc.id, note: `${cost.type_name} — phiếu nhập ${doc.code}`, userId: u.id }),
      db.prepare(`UPDATE stock_doc_costs SET voucher_id = (SELECT id FROM cash_vouchers WHERE code = ?) WHERE id = ?`).bind(vCode, cost.id),
    );
  }

  stmts.push(
    ...lineUpd,
    db
      .prepare(`UPDATE stock_docs SET cost_amount = ?, pay_recon_status = ?, vat_amount = ? WHERE id = ?`)
      .bind(calc.supplierCost + calc.thirdPartyCost, reconStatus, supplierId ? calc.vatTotal : 0, doc.id),
  );
  return { unitCostByLine, calc, total, landedTotal, warnings, stmts };
}
