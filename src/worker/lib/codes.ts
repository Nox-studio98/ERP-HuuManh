import { vnDay } from "./time";

/** Sinh mã chứng từ tăng dần theo ngày, nguyên tử trên D1: HD-20261123-0001 */
export async function nextCode(db: D1Database, prefix: string): Promise<string> {
  const day = vnDay();
  const row = await db
    .prepare(
      `INSERT INTO doc_sequences(prefix, day, seq) VALUES (?1, ?2, 1)
       ON CONFLICT(prefix, day) DO UPDATE SET seq = seq + 1 RETURNING seq`,
    )
    .bind(prefix, day)
    .first<{ seq: number }>();
  return `${prefix}-${day}-${String(row!.seq).padStart(4, "0")}`;
}

/**
 * Mã đơn ONLINE: DH + ngày VN (8 số) + số thứ tự (4 số), không gạch, độ dài cố định (14 ký tự) — khớp "Cấu trúc mã thanh toán" của SePay
 * (tiền tố DH, hậu tố 12 chữ số) để dùng luôn làm nội dung chuyển khoản. Dùng chung dãy số với `nextCode(db, "DH")` cũ.
 */
export async function nextOnlineCode(db: D1Database): Promise<string> {
  const old = await nextCode(db, "DH"); // DH-YYYYMMDD-NNNN
  return old.replaceAll("-", "");
}

/** Mã vạch nội bộ Code128 cho sản phẩm/lô không có mã sẵn (M2-15). */
export const internalBarcode = (kind: "P" | "L", id: number) => `HM${kind}${String(id).padStart(8, "0")}`;

/** Prefix chứng từ dùng chung toàn hệ thống. */
export const PREFIX = {
  order: "HD",
  return: "TH",
  receipt: "PN",
  issue: "PX",
  waste: "HH",
  adjust: "DC",
  count: "KK",
  transfer: "CK",
  internal_use: "XN",
  fundTransfer: "CQ",
  cashIn: "PT",
  cashOut: "PC",
} as const;

/** N11: mã khách lẻ ngắn KL-0132 (dãy doc_sequences 'KL','-'); bỏ qua số đã bị mã khác chiếm. Mã cũ KL-yyyymmdd-nnnn giữ nguyên. */
/**
 * Mã khách thống nhất KH-0001 (PR 4a/4b): số tăng liên tục, nguyên tử qua doc_sequences; bỏ qua số đã bị mã nhập tay chiếm.
 * Dùng cho MỌI khách tạo mới trong ERP (form khách, thêm nhanh ở quầy). KL- chỉ còn cho khách tạo từ website.
 */
export async function nextCustomerCode(db: D1Database): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const r = await db
      .prepare(`INSERT INTO doc_sequences(prefix, day, seq) VALUES ('KH','-',1) ON CONFLICT(prefix, day) DO UPDATE SET seq = seq + 1 RETURNING seq`)
      .first<{ seq: number }>();
    const code = `KH-${String(r!.seq).padStart(4, "0")}`;
    if (!(await db.prepare(`SELECT 1 FROM customers WHERE code = ?`).bind(code).first())) return code;
  }
  throw new Error("Không sinh được mã khách");
}

export async function nextRetailCode(db: D1Database): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const r = await db
      .prepare(`INSERT INTO doc_sequences(prefix, day, seq) VALUES ('KL','-',1) ON CONFLICT(prefix, day) DO UPDATE SET seq = seq + 1 RETURNING seq`)
      .first<{ seq: number }>();
    const code = `KL-${String(r!.seq).padStart(4, "0")}`;
    if (!(await db.prepare(`SELECT 1 FROM customers WHERE code = ?`).bind(code).first())) return code;
  }
  throw new Error("Không sinh được mã khách lẻ");
}
