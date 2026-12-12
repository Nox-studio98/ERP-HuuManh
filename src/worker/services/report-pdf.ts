import { PDFDocument } from "pdf-lib";
import type { Env } from "../env";
import { fmtDate, fmtVnd, loadFonts } from "./pdf";
import { PdfWriter, bankLines, openKit, type QrBox } from "./pdf-kit";
import { printProfile } from "./print-profile";
import { buildVietQr } from "../../shop/worker/lib/vietqr";
import { vnDate } from "../lib/time";
import type { PayslipLine } from "./payroll-calc";

/**
 * C-28: PDF cho báo cáo (lãi lỗ, tuổi nợ), bảng lương kỳ và phiếu lương. Dùng chung font BeVietnamPro trên R2 với báo giá/hoá đơn (services/pdf.ts).
 * Bộ dựng nhỏ theo khối: tiêu đề → các khối (bảng, cặp nhãn/giá trị, đoạn chữ), tự ngắt trang, lặp dòng tiêu đề bảng.
 * Phân quyền do route quyết định TRƯỚC khi gọi các hàm render ở đây (dữ liệu truyền vào đã là dữ liệu người dùng được xem).
 */

export interface PdfCol { header: string; w: number; align?: "left" | "right" | "center" }
export type PdfBlock =
  | { t: "heading"; text: string }
  | { t: "kv"; rows: { label: string; value: string; bold?: boolean; indent?: number; muted?: boolean }[] }
  | { t: "table"; cols: PdfCol[]; rows: string[][]; total?: string[]; size?: number }
  | { t: "text"; text: string; muted?: boolean; label?: string; /** khoảng trống phía trên (pt), vd ghi chú ngay dưới bảng */ before?: number }
  /** Thông tin đối tác 2 cột (nhà cung cấp, khách hàng...). */
  | { t: "party"; items: { label: string; value: string; wide?: boolean; bold?: boolean }[] }
  /** Bảng tổng tiền bên phải + ô QR / số tài khoản bên trái. */
  | { t: "pay"; totals: [string, string][]; qr?: QrBox | null }
  /** "Số tiền bằng chữ: ..." */
  | { t: "words"; amount: number }
  | { t: "signatures"; labels: string[]; date?: string };
export interface PdfReport {
  title: string;
  code?: string;
  /** Dòng nhỏ giữa trang, dưới tiêu đề (kỳ báo cáo, đơn vị tính...). */
  subtitle: string[];
  /** Thêm vào cột phải đầu phiếu, dưới "Số: ..." (ngày lập...). */
  meta?: string[];
  landscape?: boolean;
  /** In dòng chân phiếu tuỳ chỉnh ("Cảm ơn quý khách..."): chỉ chứng từ gửi khách. */
  footerNote?: boolean;
  blocks: PdfBlock[];
}

/** Dựng PDF báo cáo / chứng từ theo khung chung kiểu A (services/pdf-kit.ts). */
export async function renderReportPdf(env: Env, r: PdfReport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await loadFonts(env, pdf);
  const kit = await openKit(env, pdf, fonts);
  pdf.setTitle(r.title + (r.code ? ` ${r.code}` : ""));
  pdf.setProducer("Rau Huy Hùng ERP");
  const meta = [...(r.code ? [`Số: ${r.code}`] : []), ...(r.meta ?? [])];
  const w = new PdfWriter(kit, { title: r.title, subtitle: r.subtitle, meta: meta.length ? meta : [`Ngày in: ${fmtDate(vnDate())}`], short: r.title + (r.code ? ` ${r.code}` : ""), footerNote: !!r.footerNote }, r.landscape);
  for (const b of r.blocks) {
    if (b.t === "heading") w.heading(b.text);
    else if (b.t === "text") { if (b.before) w.gap(b.before); w.para(b.text, { muted: b.muted, label: b.label }); w.gap(3); }
    else if (b.t === "kv") w.kv(b.rows);
    else if (b.t === "party") w.party(b.items);
    else if (b.t === "pay") w.payBlock(b.totals, b.qr);
    else if (b.t === "words") w.words(b.amount);
    else if (b.t === "signatures") w.signatures(b.labels, b.date);
    else w.table(b.cols, b.rows, { size: b.size, ...(b.total ? { total: [b.total] } : {}) });
  }
  w.finish();
  return pdf.save();
}

// ---------------------------------------------------------------- báo cáo lãi lỗ
const EXP_NAMES: Record<string, string> = {
  opex: "Chi phí vận hành", payroll: "Lương", shrinkage: "Hao hụt", other: "Chi khác", badDebt: "Xoá nợ khó đòi",
  stockCount: "Chênh lệch kiểm kê", purchaseVariance: "Chênh lệch giá mua", internalUse: "Xuất dùng nội bộ",
};
const money = (n: number) => fmtVnd(n);
const GROUP_NAMES: Record<string, string> = { day: "ngày", channel: "kênh bán", group: "nhóm hàng" };

export async function renderPnlPdf(env: Env, p: any): Promise<Uint8Array> {
  const exp = Object.entries(p.expenses as Record<string, number>).filter(([, v]) => v);
  const oi = p.otherIncome ?? {};
  const oiRows = ([["forfeitedDeposits", "Cọc không hoàn"], ["payableDiscounts", "Chiết khấu nhà cung cấp"], ["settlementSurplus", "Chênh lệch đối soát thừa"], ["otherReceipts", "Thu khác"]] as const)
    .filter(([k]) => oi[k]);
  const blocks: PdfBlock[] = [
    { t: "heading", text: "Kết quả kinh doanh" },
    { t: "kv", rows: [
      { label: "Doanh thu bán hàng", value: money(p.salesTotal) },
      { label: "Trừ: hàng trả lại", value: money(-p.returnsTotal), indent: 1, muted: true },
      { label: "Doanh thu thuần", value: money(p.revenue), bold: true },
      { label: "Giá vốn hàng bán", value: money(p.cogs) },
      { label: "Lợi nhuận gộp", value: money(p.grossProfit), bold: true },
      ...(p.revenueDeductions?.paymentDiscount ? [{ label: "Chiết khấu thanh toán", value: money(p.revenueDeductions.paymentDiscount) }] : []),
    ] },
    { t: "heading", text: "Chi phí" },
    { t: "kv", rows: [
      ...exp.map(([k, v]) => ({ label: EXP_NAMES[k] ?? k, value: money(v as number), indent: 1 })),
      { label: "Tổng chi phí", value: money(p.totalExpenses), bold: true },
    ] },
    ...(oi.total ? [{ t: "heading", text: "Thu nhập khác" } as PdfBlock, { t: "kv", rows: [...oiRows.map(([k, l]) => ({ label: l, value: money(oi[k]), indent: 1 })), { label: "Tổng thu nhập khác", value: money(oi.total), bold: true }] } as PdfBlock] : []),
    { t: "kv", rows: [{ label: p.netProfit < 0 ? "LỖ RÒNG" : "LỢI NHUẬN RÒNG", value: `${money(p.netProfit)} đ`, bold: true }] },
  ];
  if (p.breakdown?.length) {
    blocks.push({ t: "heading", text: `Chi tiết theo ${GROUP_NAMES[p.groupBy] ?? p.groupBy}` });
    blocks.push({
      t: "table",
      cols: [{ header: "Mục", w: 3 }, { header: "Doanh thu", w: 2, align: "right" }, { header: "Giá vốn", w: 2, align: "right" }, { header: "Lợi nhuận gộp", w: 2, align: "right" }],
      rows: p.breakdown.map((b: any) => [p.groupBy === "day" ? fmtDate(b.key) : String(b.key ?? ""), money(b.revenue), money(b.cogs), money(b.grossProfit)]),
    });
  }
  return renderReportPdf(env, {
    title: "Báo cáo kết quả kinh doanh (lãi lỗ)",
    subtitle: [`Từ ngày ${fmtDate(p.from)} đến ngày ${fmtDate(p.to)}`, "Đơn vị tính: đồng (VND)"],
    blocks,
  });
}

// ---------------------------------------------------------------- tuổi nợ
const BUCKET_LABEL = (b: [number, number, number]) => ({
  current: "Chưa đến hạn", d1_30: `Quá hạn 1–${b[0]} ngày`, d31_60: `Quá hạn ${b[0] + 1}–${b[1]} ngày`, d61_90: `Quá hạn ${b[1] + 1}–${b[2]} ngày`, over90: `Quá hạn trên ${b[2]} ngày`,
}) as Record<string, string>;

export async function renderAgingPdf(env: Env, a: { side: string; asOf: string; items: any[]; totals: Record<string, number>; bounds: [number, number, number] }): Promise<Uint8Array> {
  const labels = BUCKET_LABEL(a.bounds);
  const recv = a.side === "receivable";
  const total = Object.values(a.totals).reduce((s, x) => s + x, 0);
  const byPartner = new Map<string, Record<string, number>>();
  for (const i of a.items) {
    const rec = byPartner.get(i.partnerName) ?? { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
    rec[i.bucket] += i.outstanding;
    byPartner.set(i.partnerName, rec);
  }
  const keys = ["current", "d1_30", "d31_60", "d61_90", "over90"];
  return renderReportPdf(env, {
    title: recv ? "Báo cáo tuổi nợ phải thu" : "Báo cáo tuổi nợ phải trả",
    landscape: true,
    subtitle: [`Tính đến ngày ${fmtDate(a.asOf)}`, "Đơn vị tính: đồng (VND)"],
    blocks: [
      { t: "heading", text: "Tổng hợp theo nhóm tuổi nợ" },
      { t: "kv", rows: [...keys.map((k) => ({ label: labels[k], value: money(a.totals[k] ?? 0), indent: 1 })), { label: "Tổng còn nợ", value: money(total), bold: true }] },
      { t: "heading", text: recv ? "Theo khách hàng" : "Theo nhà cung cấp" },
      {
        t: "table",
        cols: [{ header: recv ? "Khách hàng" : "Nhà cung cấp", w: 3.2 }, ...keys.map((k) => ({ header: labels[k], w: 1.6, align: "right" as const })), { header: "Tổng", w: 1.8, align: "right" as const }],
        rows: [...byPartner].sort((x, y) => Object.values(y[1]).reduce((s, v) => s + v, 0) - Object.values(x[1]).reduce((s, v) => s + v, 0))
          .map(([n, r]) => [n || "Khách lẻ", ...keys.map((k) => (r[k] ? money(r[k]) : "")), money(Object.values(r).reduce((s, v) => s + v, 0))]),
        total: ["Cộng", ...keys.map((k) => money(a.totals[k] ?? 0)), money(total)],
      },
      { t: "heading", text: "Chi tiết theo chứng từ" },
      {
        t: "table", size: 8.5,
        cols: [{ header: recv ? "Khách hàng" : "Nhà cung cấp", w: 3 }, { header: "Chứng từ", w: 2 }, { header: "Ngày", w: 1.4 }, { header: "Hạn", w: 1.4 }, { header: "Quá hạn (ngày)", w: 1.2, align: "right" }, { header: "Giá trị", w: 1.6, align: "right" }, { header: "Còn nợ", w: 1.6, align: "right" }, { header: "Nhóm", w: 2.4 }],
        rows: [...a.items].sort((x, y) => y.overdueDays - x.overdueDays)
          .map((i) => [i.partnerName || "Khách lẻ", i.docCode, fmtDate(i.issueDate), fmtDate(i.dueDate), String(i.overdueDays), money(i.total), money(i.outstanding), labels[i.bucket]]),
      },
    ],
  });
}

// ---------------------------------------------------------------- lương
const PAY_TYPE: Record<string, string> = { monthly: "Theo tháng", hourly: "Theo giờ", shift: "Theo ca" };
const STATUS: Record<string, string> = { draft: "Nháp", calculated: "Đã tính (chưa duyệt)", approved: "Đã duyệt", paid: "Đã chi" };
const periodLabel = (p: string) => `${p.slice(5, 7)}/${p.slice(0, 4)}`;

export async function renderPayrollPdf(env: Env, d: { period: string; status: string; totals: any; items: any[] }): Promise<Uint8Array> {
  const cols: PdfCol[] = [
    { header: "Mã NV", w: 1.1 }, { header: "Họ tên", w: 2.6 }, { header: "Hình thức", w: 1.3 }, { header: "Công (giờ/ngày)", w: 1.2, align: "right" },
    { header: "Lương cơ bản", w: 1.5, align: "right" }, { header: "Phụ cấp", w: 1.3, align: "right" }, { header: "Tăng ca", w: 1.3, align: "right" }, { header: "Thưởng, phạt, điều chỉnh", w: 1.6, align: "right" },
    { header: "Tổng thu nhập", w: 1.6, align: "right" }, { header: "Bảo hiểm", w: 1.3, align: "right" }, { header: "Thuế TNCN", w: 1.2, align: "right" }, { header: "Tạm ứng", w: 1.2, align: "right" }, { header: "Thực lĩnh", w: 1.6, align: "right" },
  ];
  const sum = (f: (i: any) => number) => d.items.reduce((s, i) => s + f(i), 0);
  const bonus = (i: any) => i.bonus + i.salesBonus + i.adjustments - i.penalties;
  const work = (i: any) => (i.payType === "hourly" ? `${(i.workedMinutes / 60).toFixed(1)} giờ` : i.payType === "shift" ? `${i.shifts} ca` : `${i.paidDaysX10 / 10} ngày`);
  return renderReportPdf(env, {
    title: `Bảng lương tháng ${periodLabel(d.period)}`,
    landscape: true,
    subtitle: [`Trạng thái: ${STATUS[d.status] ?? d.status}   —   ${d.items.length} nhân viên`, "Đơn vị tính: đồng (VND). Tài liệu mật, chỉ dùng nội bộ."],
    blocks: [
      { t: "table", size: 8, cols,
        rows: d.items.map((i) => [i.code, i.name, PAY_TYPE[i.payType] ?? i.payType, work(i), money(i.basePay), money(i.allowances), money(i.overtimePay), money(bonus(i)), money(i.gross), money(i.insuranceEmployee), money(i.pit), money(i.advances), money(i.net)]),
        total: ["", "Cộng", "", "", money(sum((i) => i.basePay)), money(sum((i) => i.allowances)), money(sum((i) => i.overtimePay)), money(sum(bonus)), money(d.totals.gross), money(d.totals.insuranceEmployee), money(d.totals.pit), money(sum((i) => i.advances)), money(d.totals.net)] },
      { t: "kv", rows: [
        { label: "Bảo hiểm doanh nghiệp đóng", value: money(d.totals.insuranceEmployer), muted: true },
        { label: "Tổng chi phí lương của cửa hàng", value: `${money(d.totals.cost)} đ`, bold: true },
      ] },
    ],
  });
}

export async function renderPayslipPdf(env: Env, s: { period: string; status: string; employee: { code: string; name: string; position: string | null }; item: any }): Promise<Uint8Array> {
  const i = s.item;
  const lines: PayslipLine[] = i.lines ?? [];
  const income = lines.filter((l) => l.group === "income");
  const deduct = lines.filter((l) => l.group === "deduction");
  const info = lines.filter((l) => l.group === "info");
  const row = (l: PayslipLine) => ({ label: l.note ? `${l.label} (${l.note})` : l.label, value: money(l.amount), indent: 1 });
  const blocks: PdfBlock[] = [
    { t: "kv", rows: [
      { label: "Nhân viên", value: `${s.employee.name} (${s.employee.code})`, bold: true },
      ...(s.employee.position ? [{ label: "Vị trí", value: s.employee.position }] : []),
      { label: "Hình thức trả lương", value: PAY_TYPE[i.payType] ?? i.payType },
      { label: "Giờ công / số ca", value: `${(i.workedMinutes / 60).toFixed(1)} giờ, ${i.shifts} ca, ${i.paidDaysX10 / 10} ngày hưởng lương` },
    ] },
    { t: "heading", text: "Thu nhập" },
    { t: "kv", rows: [
      ...(income.length ? income.map(row) : [
        { label: "Lương cơ bản", value: money(i.basePay), indent: 1 }, { label: "Phụ cấp", value: money(i.allowances), indent: 1 }, { label: "Tăng ca", value: money(i.overtimePay), indent: 1 },
        { label: "Thưởng", value: money(i.bonus + i.salesBonus), indent: 1 }, { label: "Phạt", value: money(-i.penalties), indent: 1 }, { label: "Điều chỉnh", value: money(i.adjustments), indent: 1 },
      ]),
      { label: "Tổng thu nhập", value: money(i.gross), bold: true },
    ] },
    { t: "heading", text: "Khấu trừ" },
    { t: "kv", rows: [
      { label: "Bảo hiểm người lao động", value: money(-i.insuranceEmployee), indent: 1 },
      { label: `Thuế thu nhập cá nhân (thu nhập tính thuế ${money(i.taxableIncome)})`, value: money(-i.pit), indent: 1 },
      { label: "Tạm ứng khấu trừ kỳ này", value: money(-i.advances), indent: 1 },
      ...deduct.filter((l) => !/bảo hiểm|thuế|tạm ứng/i.test(l.label)).map(row),
    ] },
    { t: "kv", rows: [{ label: "THỰC LĨNH", value: `${money(i.net)} đ`, bold: true }] },
  ];
  if (i.advancesCarried) blocks.push({ t: "text", text: `Tạm ứng chuyển sang kỳ sau: ${money(i.advancesCarried)} đ`, muted: true });
  const infoText = info.filter((l) => l.note).map((l) => `${l.label}: ${l.note}`);
  if (infoText.length) blocks.push({ t: "text", text: infoText.join("\n"), muted: true });
  if (s.status !== "approved" && s.status !== "paid") blocks.push({ t: "text", text: "Bản tham khảo: kỳ lương chưa được duyệt, số liệu có thể thay đổi.", muted: true });
  blocks.push({ t: "words", amount: i.net }, { t: "signatures", labels: ["Người lao động", "Người lập phiếu"] });
  return renderReportPdf(env, {
    title: `Phiếu lương tháng ${periodLabel(s.period)}`,
    code: `${s.employee.code}-${s.period}`,
    subtitle: [`Trạng thái kỳ lương: ${STATUS[s.status] ?? s.status}`, "Đơn vị tính: đồng (VND). Tài liệu mật của nhân viên."],
    blocks,
  });
}

// ---------------------------------------------------------------- bảng kê cuối tháng (khách sỉ)
export async function renderMonthlyStatementPdf(env: Env, s: import("./monthly-statement").MonthlyStatement): Promise<Uint8Array> {
  const label = `${s.period.slice(5, 7)}/${s.period.slice(0, 4)}`;
  const blocks: PdfBlock[] = [
    { t: "party", items: [
      { label: "Khách hàng", value: `${s.customer.name} (${s.customer.code})`, bold: true, wide: !s.customer.taxCode },
      ...(s.customer.taxCode ? [{ label: "MST", value: s.customer.taxCode }] : []),
      ...(s.customer.billingAddress ? [{ label: "Địa chỉ", value: s.customer.billingAddress, wide: true }] : []),
    ] },
    { t: "heading", text: "Tổng hợp công nợ" },
    { t: "kv", rows: [
      { label: "Số dư đầu kỳ", value: money(s.opening) },
      { label: "Cộng: hoá đơn bán trong tháng", value: money(s.totals.invoiced), indent: 1 },
      ...(s.totals.refunded ? [{ label: "Cộng: hoàn tiền dư cho khách", value: money(s.totals.refunded), indent: 1 }] : []),
      { label: "Trừ: trả hàng / điều chỉnh", value: money(s.totals.adjusted), indent: 1 },
      { label: "Trừ: khách thanh toán", value: money(s.totals.paid), indent: 1 },
      { label: "Số dư cuối kỳ (còn phải thu)", value: money(s.closing), bold: true },
    ] },
  ];
  if (s.byBranch && s.branches.length)
    blocks.push(
      { t: "heading", text: "Theo chi nhánh giao" },
      { t: "table", cols: [{ header: "Chi nhánh", w: 3 }, { header: "Đầu kỳ", w: 1.5, align: "right" }, { header: "Phát sinh tăng", w: 1.6, align: "right" }, { header: "Phát sinh giảm", w: 1.6, align: "right" }, { header: "Cuối kỳ", w: 1.5, align: "right" }],
        rows: s.branches.map((b) => [`${b.code ? b.code + " — " : ""}${b.label}`, money(b.opening), money(b.debit), money(b.credit), money(b.closing)]),
        total: ["Cộng", money(s.opening), money(s.branches.reduce((a, b) => a + b.debit, 0)), money(s.branches.reduce((a, b) => a + b.credit, 0)), money(s.closing)] },
    );
  blocks.push(
    { t: "heading", text: "Hoá đơn bán trong tháng" },
    s.invoices.length
      ? { t: "table", cols: [{ header: "Ngày", w: 1.2 }, { header: "Số hoá đơn", w: 2 }, ...(s.byBranch ? [{ header: "Chi nhánh", w: 2.6 }] : []), { header: "Hạn thanh toán", w: 1.4 }, { header: "Giá trị", w: 1.6, align: "right" as const }],
          rows: s.invoices.map((i) => [fmtDate(i.date), i.code, ...(s.byBranch ? [i.branch ?? ""] : []), i.dueDate ? fmtDate(i.dueDate) : "", money(i.amount)]), total: ["", "Cộng", ...(s.byBranch ? [""] : []), "", money(s.totals.invoiced)] }
      : { t: "text", text: "Không có hoá đơn trong tháng.", muted: true },
    // giá trị mỗi hoá đơn là tổng phải thu của hoá đơn (đã gồm thuế GTGT nếu có)
    ...(s.invoices.length ? [{ t: "text", text: "(Giá trị hoá đơn đã bao gồm thuế GTGT, nếu có)", muted: true, before: 6 } as PdfBlock] : []),
    { t: "heading", text: "Trả hàng / điều chỉnh" },
    s.adjustments.length
      ? { t: "table", cols: [{ header: "Ngày", w: 1.2 }, { header: "Chứng từ", w: 2 }, { header: "Loại", w: 2.4 }, ...(s.byBranch ? [{ header: "Chi nhánh", w: 2.2 }] : []), { header: "Giá trị giảm nợ", w: 1.6, align: "right" as const }],
          rows: s.adjustments.map((a) => [fmtDate(a.date), a.code, a.label, ...(s.byBranch ? [a.branch ?? ""] : []), money(a.amount)]) }
      : { t: "text", text: "Không có trả hàng hoặc điều chỉnh trong tháng.", muted: true },
    { t: "heading", text: "Thanh toán của khách" },
    s.payments.length
      ? { t: "table", cols: [{ header: "Ngày", w: 1.2 }, { header: "Phiếu", w: 2 }, { header: "Loại", w: 2 }, ...(s.byBranch ? [{ header: "Chi nhánh được gạch", w: 2.6 }] : []), { header: "Số tiền", w: 1.6, align: "right" as const }],
          rows: s.payments.map((p) => [fmtDate(p.date), p.code, p.label, ...(s.byBranch ? [p.branch ?? ""] : []), money(p.amount)]) }
      : { t: "text", text: "Không có thanh toán trong tháng.", muted: true },
  );
  // Còn phải thu: in mã QR + số tài khoản để khách chuyển khoản (nội dung = mã khách + tháng, thu ngân đối soát)
  if (s.closing > 0) {
    const prof = await printProfile(env);
    if (prof.bank) {
      const content = `${s.customer.code} T${s.period.slice(5, 7)}${s.period.slice(2, 4)}`.replace(/[^0-9A-Za-z ]/g, "");
      blocks.push({ t: "heading", text: "Thanh toán" }, {
        t: "pay",
        totals: [["Còn phải thu", money(s.closing)]],
        qr: { payload: buildVietQr({ bankBin: prof.bank.bin, accountNo: prof.bank.account, amount: s.closing, content }), lines: bankLines(prof, { title: "Quét mã để chuyển khoản", content, amount: `${money(s.closing)} đ` }) },
      });
    }
  }
  blocks.push({ t: "signatures", labels: ["Khách hàng xác nhận", "Người lập bảng kê"] });
  return renderReportPdf(env, {
    title: `Bảng kê công nợ tháng ${label}`,
    code: s.customer.code,
    footerNote: true,
    meta: [`Kỳ: ${fmtDate(s.from)} - ${fmtDate(s.to)}`],
    landscape: s.byBranch,
    subtitle: [`Đơn vị tính: đồng (VND)${s.periodLocked ? "" : " · Kỳ chưa khoá sổ, số liệu có thể còn thay đổi"}`],
    blocks,
  });
}
