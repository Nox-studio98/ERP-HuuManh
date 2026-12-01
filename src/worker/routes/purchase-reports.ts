import { Hono } from "hono";
import type { AppBindings } from "../env";
import { requirePerm } from "../lib/rbac";
import { AppError } from "../lib/errors";
import { getVatMode } from "../services/purchase-post";

/** Báo cáo VAT đầu vào theo hoá đơn NCC (DX-10): đủ / chưa đủ điều kiện khấu trừ (có số HĐ, không tạm tính), theo thuế suất dòng, trừ VAT hoàn lại khi trả hàng. */
export const purchaseReportRoutes = new Hono<AppBindings>();

purchaseReportRoutes.get("/reports/vat-input", requirePerm("reports.view"), async (c) => {
  const db = c.env.DB;
  const period = c.req.query("period") ?? "";
  if (!/^\d{4}-\d{2}$/.test(period)) throw new AppError(422, "validation_error", "period phải dạng YYYY-MM");
  const mode = await getVatMode(db);
  const { results } = await db
    .prepare(
      `SELECT b.id, b.code, b.kind, b.supplier_ref, b.is_provisional, b.issue_date, b.invoice_date, b.total, b.vat_amount, s.name AS supplier_name, s.tax_code,
              COALESCE((SELECT SUM(r.vat_refund) FROM purchase_returns r WHERE r.bill_id = b.id AND r.status = 'posted' AND r.bill_cancelled = 0), 0) AS vat_refund
         FROM supplier_bills b JOIN suppliers s ON s.id = b.supplier_id
        WHERE b.status = 'open' AND b.is_opening = 0 AND substr(COALESCE(b.invoice_date, b.issue_date),1,7) = ? ORDER BY COALESCE(b.invoice_date, b.issue_date), b.id`,
    )
    .bind(period)
    .all<any>();
  const items = results.map((r) => {
    const vat = Math.max(r.vat_amount - r.vat_refund, 0);
    const reason = r.vat_amount <= 0 ? "no_vat" : !r.supplier_ref ? "no_ref" : r.is_provisional ? "provisional" : null;
    return {
      billId: r.id, billCode: r.code, kind: r.kind, supplierName: r.supplier_name, taxCode: r.tax_code ?? null, supplierRef: r.supplier_ref ?? null,
      invoiceDate: r.invoice_date ?? r.issue_date, total: r.total, vat, vatRefund: r.vat_refund, eligible: reason === null, notEligibleReason: reason,
    };
  });
  const rate = (
    await db
      .prepare(
        `SELECT COALESCE(l.vat_rate_bp, -1) AS rateBp, COUNT(DISTINCT b.id) AS count, COALESCE(SUM(l.vat_amount),0) AS vat, COALESCE(SUM(l.amount - l.discount),0) AS base
           FROM stock_doc_lines l JOIN supplier_bills b ON b.stock_doc_id = l.doc_id
          WHERE b.status = 'open' AND b.is_opening = 0 AND substr(COALESCE(b.invoice_date, b.issue_date),1,7) = ? GROUP BY COALESCE(l.vat_rate_bp, -1) ORDER BY 1`,
      )
      .bind(period)
      .all<any>()
  ).results;
  const sum = (f: (i: (typeof items)[number]) => boolean) => items.filter(f).reduce((s, i) => s + i.vat, 0);
  return c.json({
    period, mode, items, byRate: rate,
    totals: { count: items.length, vat: sum(() => true), vatEligible: sum((i) => i.eligible), vatNotEligible: sum((i) => !i.eligible), notEligibleCount: items.filter((i) => !i.eligible && i.vat > 0).length },
    notice: mode === "off" ? "Đang ở chế độ không theo dõi VAT đầu vào (Cài đặt → Công nợ → Thuế GTGT đầu vào)." : "[Cần xác nhận hình thức thuế] Số liệu tham khảo từ hoá đơn mua đã ghi nhận.",
  });
});
