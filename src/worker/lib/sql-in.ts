/**
 * D1 giới hạn 100 tham số bind mỗi câu lệnh. Không ghép `IN (?,?,…)` theo kích thước
 * danh sách; dùng MỘT tham số JSON: `IN (SELECT value FROM json_each(?))`, bind `jarr(xs)`.
 * Số so với số, chuỗi so với chuỗi (json_each giữ đúng kiểu). Danh sách rỗng → không khớp gì.
 */
export const IN_J = "IN (SELECT value FROM json_each(?))";
export const NOT_IN_J = "NOT IN (SELECT value FROM json_each(?))";
export const jarr = (xs: ReadonlyArray<string | number>): string => JSON.stringify(xs);
