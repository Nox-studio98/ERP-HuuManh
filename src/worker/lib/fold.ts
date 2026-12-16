/**
 * Chuẩn hoá chuỗi để so khớp/tìm kiếm không phân biệt hoa-thường và dấu tiếng Việt.
 * Bản SQL tương ứng nằm ở migration 0090 (trigger tính cột `name_fold` của products/customers) — hai bên phải cho kết quả giống nhau.
 */

/** Bỏ dấu tiếng Việt, đ → d, chữ thường. */
export const foldVi = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

/** foldVi + gộp khoảng trắng, cắt hai đầu. Khớp với cột `name_fold` trong DB. */
export const foldText = (s: string | null | undefined) => foldVi(s ?? "").replace(/\s+/g, " ").trim();

/** Chuỗi LIKE `%từ khoá%` đã chuẩn hoá và thoát ký tự đặc biệt — dùng với `col LIKE ? ESCAPE '\'` trên cột name_fold. */
export const foldLike = (s: string) => `%${foldText(s).replace(/[\\%_]/g, (m) => "\\" + m)}%`;

/** Như foldLike nhưng chỉ khớp phần đầu (dùng để xếp hạng "tên bắt đầu bằng từ khoá"). */
export const foldLikePrefix = (s: string) => `${foldText(s).replace(/[\\%_]/g, (m) => "\\" + m)}%`;

/** Chuẩn hoá tiêu đề cột để so khớp: bỏ dấu, chữ thường, chỉ giữ chữ-số. */
export const foldKey = (s: string) => foldVi(s).replace(/[^a-z0-9]+/g, "");

/**
 * Chuyển từ khoá thành biểu thức MATCH an toàn cho SQLite FTS5 (`products_fts`, migration 0101).
 * Tách các token chữ-số `[a-z0-9]+`, bọc ngoặc kép + `*` (prefix match) để tránh lỗi cú pháp khi gõ ký tự đặc biệt / toán tử FTS5.
 */
export function buildFtsQuery(text: string, fields: string[] = ["name", "sku", "barcode"]): string | null {
  const tokens = foldText(text).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
  if (!tokens.length) return null;
  const cols: string[] = [];
  if (fields.includes("name")) cols.push("name_fold");
  if (fields.includes("sku")) cols.push("sku_fold");
  if (fields.includes("barcode")) cols.push("barcode");
  if (!cols.length) return null;
  if (cols.length === 3) return tokens.map((t) => `"${t}"*`).join(" ");
  const prefix = cols.length === 1 ? `${cols[0]} : ` : `{${cols.join(" ")}} : `;
  return tokens.map((t) => `${prefix}"${t}"*`).join(" ");
}
