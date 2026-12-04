/**
 * Xoá hẳn hồ sơ khách (PR 4a) — CHỈ khi khách chưa có lịch sử. "Lịch sử" = bất kỳ dòng nào ở các bảng tham chiếu khách / chi nhánh
 * của khách mà là chứng từ hoặc dấu vết nghiệp vụ (đơn, hoá đơn, báo giá, đơn lặp, sổ điểm, phiếu thu/chi, điều chỉnh công nợ,
 * yêu cầu thu nợ, lượt dùng voucher, tài khoản website, lô nhập file / đọc ảnh, giao hàng, hồ sơ đã gộp / liên kết vào khách này).
 * Các dòng còn lại chỉ là cấu hình gắn với khách (liên hệ, chi nhánh, bảng giá riêng, voucher cá nhân chưa dùng, bí danh tên hàng,
 * mẫu cột/ảnh, loại trừ nhóm, hàng đợi xếp nhóm) → xoá cùng khách trong MỘT batch.
 *
 * Mọi điều kiện dùng tham số ?1 = id khách. Danh sách bảng đối chiếu với khoá ngoại tới customers / customer_addresses ở migrations
 * (0001, 0003, 0004, 0005, 0034, 0047, 0050, 0051, 0053, 0060, 0075, 0076, 0082) và các bảng partner_type = 'customer'.
 */
const ADDR = `(SELECT id FROM customer_addresses WHERE customer_id = ?1)`;
const LISTS = `(SELECT id FROM price_lists WHERE customer_id = ?1)`;
const VOUCHERS = `(SELECT id FROM vouchers WHERE customer_id = ?1)`;

/** key → câu đếm (dùng ?1). Thứ tự = thứ tự hiển thị lý do. */
export const HISTORY_CHECKS: [key: string, label: string, sql: string][] = [
  ["orders", "đơn hàng", `SELECT COUNT(*) FROM orders WHERE customer_id = ?1 OR address_id IN ${ADDR}`],
  ["invoices", "hoá đơn", `SELECT COUNT(*) FROM invoices WHERE customer_id = ?1 OR address_id IN ${ADDR}`],
  ["quotes", "báo giá", `SELECT COUNT(*) FROM quotes WHERE customer_id = ?1`],
  ["recurring", "đơn lặp", `SELECT COUNT(*) FROM recurring_orders WHERE customer_id = ?1 OR address_id IN ${ADDR}`],
  ["deliveries", "giao hàng", `SELECT COUNT(*) FROM deliveries WHERE address_id IN ${ADDR}`],
  ["loyalty", "bút toán điểm", `SELECT COUNT(*) FROM loyalty_ledger WHERE customer_id = ?1`],
  ["payments", "phiếu thu / chi", `SELECT COUNT(*) FROM debt_payments WHERE partner_type = 'customer' AND partner_id = ?1`],
  ["adjustments", "điều chỉnh công nợ", `SELECT COUNT(*) FROM debt_adjustments WHERE partner_type = 'customer' AND partner_id = ?1`],
  ["collectRequests", "yêu cầu thu nợ", `SELECT COUNT(*) FROM debt_collect_requests WHERE customer_id = ?1 OR address_id IN ${ADDR}`],
  ["voucherUses", "lượt dùng voucher", `SELECT COUNT(*) FROM voucher_redemptions WHERE customer_id = ?1 OR voucher_id IN ${VOUCHERS}`],
  ["voucherDiscounts", "đơn dùng voucher cá nhân", `SELECT COUNT(*) FROM order_discounts WHERE voucher_id IN ${VOUCHERS}`],
  ["shopAccounts", "tài khoản website", `SELECT COUNT(*) FROM shop_accounts WHERE customer_id = ?1 OR retail_customer_id = ?1`],
  ["importBatches", "lô nhập đơn từ file", `SELECT COUNT(*) FROM import_batches WHERE customer_id = ?1`],
  ["imageReads", "lượt đọc ảnh đơn", `SELECT COUNT(*) FROM bulk_image_reads WHERE customer_id = ?1`],
  ["linked", "hồ sơ khác gộp / liên kết vào khách này", `SELECT COUNT(*) FROM customers WHERE merged_into = ?1 OR linked_retail_id = ?1`],
  ["merged", "hồ sơ đã gộp vào khách khác", `SELECT COUNT(*) FROM customers WHERE id = ?1 AND merged_into IS NOT NULL`],
  ["points", "điểm còn trong tài khoản", `SELECT COUNT(*) FROM customers WHERE id = ?1 AND points <> 0`],
  ["priceRefs", "bảng giá khác dựa trên giá riêng của khách", `SELECT (SELECT COUNT(*) FROM price_suggestions WHERE price_list_id IN ${LISTS}) + (SELECT COUNT(*) FROM price_lists WHERE base_list_id IN ${LISTS})`],
  ["columnMapAddr", "mẫu cột gắn chi nhánh của khách khác", `SELECT COUNT(*) FROM customer_column_map WHERE address_id IN ${ADDR} AND customer_id <> ?1`],
];

/** 1 = khách có lịch sử (không xoá được). Dùng trong assertStmt để kiểm lại TRONG batch. */
export const HAS_HISTORY_SQL = HISTORY_CHECKS.map(([, , sql]) => `(${sql}) > 0`).join(" OR ");

export async function customerHistory(db: D1Database, id: number) {
  const row = await db
    .prepare(`SELECT ${HISTORY_CHECKS.map(([k, , sql]) => `(${sql}) AS "${k}"`).join(", ")}`)
    .bind(id)
    .first<Record<string, number>>();
  const counts: Record<string, number> = {};
  const reasons: string[] = [];
  for (const [k, label] of HISTORY_CHECKS) {
    const n = Number(row?.[k] ?? 0);
    if (n > 0) {
      counts[k] = n;
      reasons.push(k === "points" || k === "merged" ? label : `${n} ${label}`);
    }
  }
  return { hasHistory: reasons.length > 0, counts, reasons };
}

/** Câu xoá dữ liệu cấu hình gắn với khách, theo thứ tự khoá ngoại (con trước, khách sau). */
export function deleteCustomerStmts(db: D1Database, id: number): D1PreparedStatement[] {
  const q = (sql: string) => db.prepare(sql).bind(id);
  return [
    q(`DELETE FROM customer_column_map WHERE customer_id = ?1`),
    q(`DELETE FROM customer_addresses WHERE customer_id = ?1`),
    q(`DELETE FROM customer_contacts WHERE customer_id = ?1`),
    q(`DELETE FROM prices WHERE price_list_id IN ${LISTS}`),
    q(`DELETE FROM price_lists WHERE customer_id = ?1`),
    q(`DELETE FROM vouchers WHERE customer_id = ?1`),
    q(`DELETE FROM customer_product_aliases WHERE customer_id = ?1`),
    q(`DELETE FROM unmatched_name_customers WHERE customer_id = ?1`),
    q(`DELETE FROM customer_image_template WHERE customer_id = ?1`),
    q(`DELETE FROM customer_group_exclusions WHERE customer_id = ?1`),
    q(`DELETE FROM customer_regroup_queue WHERE customer_id = ?1`),
    q(`DELETE FROM customers WHERE id = ?1`),
  ];
}
