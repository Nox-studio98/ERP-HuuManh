/**
 * AI GIẢ để chạy E2E trên `wrangler dev` (binding Workers AI là remote, đòi đăng nhập Cloudflare).
 * CHỈ bật khi `APP_ENV === "dev"` VÀ `AI_MOCK === "1"` (đặt trong dist/huu_manh_erp/.dev.vars, xem scripts/e2e-db.sh).
 * Production / staging / demo luôn bỏ qua: không có đường nào bật được từ request hay từ dữ liệu.
 * Bảng trả về cố định, khớp ảnh dựng trong e2e/bulk-image.mjs (5 hàng; hàng 3 lệch TỔNG, hàng 4 để trống 1 ô tô màu).
 */
import type { AiRunner } from "./bulk-image";

export function useAiMock(env: { APP_ENV?: string; AI_MOCK?: string }): boolean {
  return env.APP_ENV === "dev" && env.AI_MOCK === "1";
}

const BRANCHES = ["Xã Đàn", "Láng Hạ", "Nguyễn Khang"];
const ROWS: { name: string; total: number; qty: (number | null)[] }[] = [
  { name: "Cà chua", total: 6, qty: [2, 1.5, 2.5] },
  { name: "Dưa leo", total: 5, qty: [2, null, 3] },
  { name: "Bí xanh", total: 8, qty: [3, 3, 1] }, // cộng = 7 ≠ TỔNG 8 → cần xem
  { name: "Khoai tây", total: 9, qty: [4, null, 3] }, // ô giữa có màu nhưng "máy" không đọc được → điền sẵn 2 theo TỔNG, vẫn cần xác nhận
  { name: "Hành lá", total: 3, qty: [1, 1, 1] },
];

export const mockAi: AiRunner = {
  async run(_model, input) {
    const text = JSON.stringify((input as any)?.messages ?? "");
    const n = Number(/có (\d+) cột chi nhánh/.exec(text)?.[1] ?? 3) || 3;
    return {
      response: JSON.stringify({
        branches: BRANCHES.slice(0, n),
        rows: ROWS.map((r) => ({ name: r.name, unit: "kg", total: r.total, qty: Array.from({ length: n }, (_, j) => r.qty[j] ?? null) })),
      }),
      usage: { neurons: 0 },
    };
  },
};
