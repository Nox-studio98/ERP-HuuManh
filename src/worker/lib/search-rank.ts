/** Xếp kết quả tìm hàng theo độ khớp với từ khoá (dùng cho ô gợi ý: gõ "củ cải" thì "Củ Cải" lên đầu). */

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFC").toLocaleLowerCase("vi").replace(/\s+/g, " ").trim();

/** Điểm khớp: càng nhỏ càng khớp. 0 trùng hẳn tên/mã · 1 tên bắt đầu bằng từ khoá · 2 một chữ trong tên bắt đầu bằng từ khoá · 3 tên chứa từ khoá · 4 mã bắt đầu bằng từ khoá · 5 khớp chỗ khác (mã vạch, ghi chú…). */
export function matchScore(q: string, name: string | null | undefined, sku?: string | null): number {
  const k = norm(q);
  if (!k) return 5;
  const n = norm(name), s = norm(sku);
  if (n === k || s === k) return 0;
  if (n.startsWith(k)) return 1;
  if ((" " + n).includes(" " + k)) return 2;
  if (n.includes(k)) return 3;
  if (s.startsWith(k)) return 4;
  return 5;
}

/** Sắp xếp: điểm khớp → tên ngắn hơn → tên theo bảng chữ cái tiếng Việt → id. Không đổi mảng gốc. */
export function rankByMatch<T extends { id: number; name?: string | null; sku?: string | null }>(q: string, rows: T[]): T[] {
  const scored = rows.map((r) => ({ r, sc: matchScore(q, r.name, r.sku), len: norm(r.name).length }));
  scored.sort((a, b) => a.sc - b.sc || a.len - b.len || norm(a.r.name).localeCompare(norm(b.r.name), "vi") || a.r.id - b.r.id);
  return scored.map((x) => x.r);
}
