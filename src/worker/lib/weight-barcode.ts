/**
 * Mã vạch tem cân (EAN-13 bắt đầu bằng "2"): 2 + mã hàng (5 chữ số = products.id) + khối lượng gram (6 chữ số) + số kiểm.
 * Khối lượng = milli của đơn vị chính (kg): 1,250 kg = 001250. POS đọc tem rồi tính tiền theo GIÁ HIỆN HÀNH (không in giá lên mã).
 */
export function ean13Check(d12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function encodeWeightBarcode(productId: number, weightMilli: number): string {
  if (!Number.isInteger(productId) || productId <= 0 || productId > 99999) throw new RangeError("productId ngoài phạm vi tem cân");
  if (!Number.isInteger(weightMilli) || weightMilli <= 0 || weightMilli > 999_999) throw new RangeError("Khối lượng ngoài phạm vi tem cân");
  const body = `2${String(productId).padStart(5, "0")}${String(weightMilli).padStart(6, "0")}`;
  return body + ean13Check(body);
}

export function decodeWeightBarcode(code: string): { productId: number; weightMilli: number } | null {
  if (!/^2\d{12}$/.test(code)) return null;
  if (ean13Check(code.slice(0, 12)) !== Number(code[12])) return null;
  const productId = Number(code.slice(1, 6));
  const weightMilli = Number(code.slice(6, 12));
  return productId > 0 && weightMilli > 0 ? { productId, weightMilli } : null;
}
