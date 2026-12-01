/**
 * Tính toán phiếu nhập hàng (nhóm Giao dịch): giảm giá dòng + giảm giá cả phiếu + chi phí nhập hàng phân bổ vào giá vốn lô, VAT đầu vào theo dòng.
 * Hàm thuần (không đụng DB) để test được; ghi sổ dùng kết quả này trong `services/purchase-post.ts`.
 * Tiền nguyên VND; số lượng milli của đơn vị chính (1 kg = 1000). Mọi phép chia làm tròn dồn phần dư vào dòng cuối (như B-18).
 */

export type VatMode = "off" | "cost" | "deduct";
export type CostMethod = "value" | "weight" | "equal";
export type CostPayer = "supplier" | "third_party";

export interface CalcLine {
  id: number;
  /** Thành tiền trên chứng từ NCC (VND), chưa giảm giá. */
  amount: number;
  /** Giảm giá của riêng dòng (VND). */
  discount: number;
  /** Số lượng thực nhận (milli đơn vị chính). */
  qtyMilli: number;
  /** Thuế suất VAT (bp) khai báo ở dòng; null = không khai báo. */
  vatRateBp: number | null;
}
export interface CalcCost {
  id?: number;
  amount: number;
  payer: CostPayer;
  method: CostMethod;
}
export interface CalcLineResult {
  id: number;
  amount: number;
  lineDiscount: number;
  docDiscountShare: number;
  costShare: number;
  /** Tiền hàng sau mọi giảm giá (chưa chi phí, chưa VAT khấu trừ). */
  net: number;
  vat: number;
  /** Giá trị tính vào giá vốn lô = net + chi phí (+ VAT nếu tính vào giá vốn ... đã nằm trong giá). */
  landed: number;
  /** Có bị điều chỉnh so với giá chứng từ không (giảm giá hoặc chi phí). */
  adjusted: boolean;
}
export interface CalcResult {
  lines: CalcLineResult[];
  grossTotal: number;
  lineDiscountTotal: number;
  docDiscount: number;
  /** Tiền hàng sau giảm giá. */
  goodsNet: number;
  supplierCost: number;
  thirdPartyCost: number;
  /** Tổng VAT của phiếu (theo chế độ). */
  vatTotal: number;
  /** VAT cộng thêm vào số phải trả NCC (chỉ chế độ khấu trừ). */
  vatPayable: number;
  /** Số phải trả NCC = hàng sau giảm giá + chi phí NCC thu + VAT khấu trừ. */
  billTotal: number;
}

/** Chia `total` theo trọng số, dồn phần dư vào phần tử cuối có trọng số > 0. Tổng các phần luôn = total. */
export function allocateProportional(total: number, weights: number[]): number[] {
  const out = weights.map(() => 0);
  const sum = weights.reduce((s, w) => s + Math.max(w, 0), 0);
  if (total <= 0 || weights.length === 0) return out;
  if (sum <= 0) {
    // không có trọng số → chia đều
    const base = Math.floor(total / weights.length);
    out.fill(base);
    out[out.length - 1] += total - base * weights.length;
    return out;
  }
  let given = 0;
  let last = -1;
  weights.forEach((w, i) => {
    if (w > 0) last = i;
  });
  weights.forEach((w, i) => {
    if (w <= 0 || i === last) return;
    out[i] = Math.floor((total * w) / sum);
    given += out[i];
  });
  out[last] = total - given;
  return out;
}

export function computeReceipt(input: {
  lines: CalcLine[];
  docDiscount: number;
  costs: CalcCost[];
  vatMode: VatMode;
  /** VAT cấp phiếu kiểu cũ (đã nằm trong giá, chuyển sang hoá đơn mua) — dùng khi không dòng nào khai báo thuế suất. */
  legacyVat?: number;
}): CalcResult {
  const { lines, costs } = input;
  const afterLine = lines.map((l) => Math.max(l.amount - l.discount, 0));
  const lineDiscountTotal = lines.reduce((s, l) => s + Math.min(l.discount, l.amount), 0);
  const gross = lines.reduce((s, l) => s + l.amount, 0);
  const docDiscount = Math.min(Math.max(input.docDiscount, 0), afterLine.reduce((s, v) => s + v, 0));
  const docShare = allocateProportional(docDiscount, afterLine);

  const net = afterLine.map((v, i) => v - docShare[i]);
  const costShare = lines.map(() => 0);
  for (const c of costs) {
    const w = c.method === "value" ? net : c.method === "weight" ? lines.map((l) => l.qtyMilli) : lines.map(() => 1);
    const part = allocateProportional(c.amount, w);
    part.forEach((p, i) => (costShare[i] += p));
  }
  const supplierCost = costs.filter((c) => c.payer === "supplier").reduce((s, c) => s + c.amount, 0);
  const thirdPartyCost = costs.filter((c) => c.payer === "third_party").reduce((s, c) => s + c.amount, 0);

  const anyRate = input.vatMode !== "off" && lines.some((l) => l.vatRateBp != null);
  const res: CalcLineResult[] = lines.map((l, i) => {
    let vat = 0;
    if (anyRate && l.vatRateBp != null && l.vatRateBp > 0) {
      // deduct: giá nhập CHƯA thuế → VAT = net × t; cost: giá đã gồm thuế → VAT = net × t / (1 + t) (chỉ để khai báo)
      vat = input.vatMode === "deduct" ? Math.round((net[i] * l.vatRateBp) / 10000) : Math.round((net[i] * l.vatRateBp) / (10000 + l.vatRateBp));
    }
    return {
      id: l.id,
      amount: l.amount,
      lineDiscount: Math.min(l.discount, l.amount),
      docDiscountShare: docShare[i],
      costShare: costShare[i],
      net: net[i],
      vat,
      landed: net[i] + costShare[i],
      adjusted: l.discount > 0 || docShare[i] > 0 || costShare[i] > 0,
    };
  });
  const goodsNet = net.reduce((s, v) => s + v, 0);
  let vatTotal = res.reduce((s, r) => s + r.vat, 0);
  if (!anyRate && input.vatMode !== "off") vatTotal = Math.max(input.legacyVat ?? 0, 0);
  const vatPayable = input.vatMode === "deduct" && anyRate ? vatTotal : 0;
  return {
    lines: res,
    grossTotal: gross,
    lineDiscountTotal,
    docDiscount,
    goodsNet,
    supplierCost,
    thirdPartyCost,
    vatTotal,
    vatPayable,
    billTotal: goodsNet + supplierCost + vatPayable,
  };
}

/** Giá vốn / đơn vị chính (VND) của lô từ giá trị đã phân bổ và số lượng milli. */
export const unitCostOf = (landed: number, qtyMilli: number) => (qtyMilli > 0 ? Math.round((landed * 1000) / qtyMilli) : 0);
