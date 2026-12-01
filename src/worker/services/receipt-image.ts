/**
 * Nhập dòng phiếu nhập › nguồn "Ảnh": đọc ảnh hoá đơn / phiếu giao hàng của NCC (chụp bằng điện thoại) bằng Workers AI.
 * Dùng lại bộ gọi model + thử lại + phát hiện hết hạn mức của bulk-image.ts (runVision); hạn mức ngày dùng chung (bulk-image-quota.ts).
 * Không lưu ảnh ở đâu cả. Kết quả chỉ là dòng THÔ để khớp hàng ở receipt-import.ts, nhân viên duyệt rồi mới thêm vào phiếu.
 */
import type { RawReceiptRow } from "./receipt-import";
import { parseDateLoose, parseVnd } from "./receipt-import";

/** Dấu hiệu để AI giả (bulk-image-mock.ts) nhận ra yêu cầu này. */
export const RECEIPT_PROMPT_MARK = "HOÁ ĐƠN NHẬP";

export function receiptPrompt(): string {
  return `Ảnh là một ${RECEIPT_PROMPT_MARK}: hoá đơn hoặc phiếu giao hàng của nhà cung cấp rau củ quả, có thể chụp bằng điện thoại (hơi nghiêng, chữ in hoặc viết tay).
Đọc CHÍNH XÁC bảng hàng hoá, mỗi dòng một mặt hàng theo thứ tự trong ảnh. Trả về DUY NHẤT JSON, không thêm chữ nào khác:
{"supplier":"tên nhà cung cấp hoặc null","invoiceNo":"số hoá đơn hoặc null","invoiceDate":"YYYY-MM-DD hoặc null","total":tổng tiền phải trả in trên ảnh hoặc null,"rows":[{"code":"mã hàng nếu có hoặc \\"\\"","name":"tên hàng","unit":"đơn vị","qty":số lượng,"price":đơn giá VND,"discount":chiết khấu dòng VND hoặc null,"amount":thành tiền dòng hoặc null,"expires":"YYYY-MM-DD hoặc null"}]}
Số kiểu Việt: "25.000" nghĩa là 25000; "1,5" nghĩa là 1.5. Không đưa dòng cộng tiền / VAT / chiết khấu cả phiếu vào rows. Không bịa dòng; ô không đọc được thì để null.`;
}

export interface InvoiceRead {
  supplier: string | null;
  invoiceNo: string | null;
  invoiceDate: string | null;
  total: number | null;
  rows: { code: string; name: string; unit: string; qty: string; price: string; discount: string; amount: number | null; expires: string }[];
}

const str = (x: unknown) => (x == null ? "" : typeof x === "number" ? String(x) : String(x).trim());
/** Số model trả: số thật, hoặc chuỗi kiểu Việt ("25.000"). Số thật giữ nguyên (đã là số). */
const numStr = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? String(x) : str(x));
const money = (x: unknown): number | null => {
  if (x == null || x === "") return null;
  if (typeof x === "number") return Number.isFinite(x) && x >= 0 ? Math.round(x) : null;
  const v = parseVnd(String(x));
  return v == null ? null : v;
};

export function parseInvoiceJson(text: string): InvoiceRead | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let o: any;
  try { o = JSON.parse(m[0]); } catch { return null; }
  if (!o || !Array.isArray(o.rows)) return null;
  const date = (x: unknown) => { const d = parseDateLoose(str(x)); return d ?? null; };
  return {
    supplier: str(o.supplier) || null,
    invoiceNo: str(o.invoiceNo) || null,
    invoiceDate: date(o.invoiceDate),
    total: money(o.total),
    rows: o.rows
      .filter((r: any) => r && typeof r === "object")
      .map((r: any) => ({
        code: str(r.code), name: str(r.name), unit: str(r.unit), qty: numStr(r.qty), price: numStr(r.price),
        discount: numStr(r.discount), amount: money(r.amount), expires: str(r.expires),
      }))
      .filter((r: InvoiceRead["rows"][number]) => r.name || r.code),
  };
}

export const invoiceToRaw = (read: InvoiceRead): RawReceiptRow[] =>
  read.rows.map((r, i) => ({ line: i + 1, code: r.code, name: r.name, qty: r.qty, unit: r.unit, cost: r.price, discount: r.discount, expires: r.expires, lot: "", amount: r.amount }));
