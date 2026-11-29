export interface Env {
  DB: D1Database;
  FILES: R2Bucket; // hoá đơn PDF, file xuất Excel, bản sao lưu
  ASSETS: Fetcher; // SPA tĩnh
  APP_ENV: "dev" | "staging" | "demo" | "production";
  // Secret (wrangler secret put BOOTSTRAP_TOKEN): dùng một lần để tạo tài khoản chủ
  BOOTSTRAP_TOKEN?: string;
  // Đợt 2
  JOBS?: Queue<{ jobId: number }>; // outbox → xử lý tích hợp ngoài (MISA, nhắc nợ, Fresco)
  MISA_APP_ID?: string; // secrets hoá đơn điện tử MISA meInvoice
  MISA_TAX_CODE?: string;
  MISA_USERNAME?: string;
  MISA_PASSWORD?: string;
  MISA_BASE_URL?: string; // var: URL API MISA (theo tài liệu MISA cấp cho cửa hàng)
  FRESCO_WEBHOOK_SECRET?: string; // HMAC xác thực webhook sàn Fresco
  // SePay (xác nhận chuyển khoản): secret đặt bằng `wrangler secret put`
  SEPAY_WEBHOOK_SECRET?: string; // HMAC-SHA256 xác thực webhook SePay; rỗng = từ chối mọi request
  SEPAY_API_KEY?: string; // API key SePay v2 (đối soát cron); rỗng = không đối soát
  // Đợt 3: thông báo cho khách / nhân viên
  EMAIL?: SendEmail; // binding send_email (Cloudflare Email Service) khi notify.email_provider = cloudflare
  VAPID_PUBLIC_KEY?: string; // var: khoá công khai P-256 dạng raw base64url (65 byte)
  VAPID_PRIVATE_KEY?: string; // secret: JWK JSON của khoá riêng P-256
  VAPID_SUBJECT?: string; // var: "mailto:..." hoặc URL https của cửa hàng (claim sub của VAPID)
  SHOP_BASE_URL?: string; // var: origin website (vd https://rauhuyhung.com) để dựng link tra cứu trong email
  // Đợt 4
  ATTENDANCE_QR_SECRET?: string; // secret HMAC sinh mã QR chấm công xoay vòng (M9-13)
  // Nhập đơn hàng loạt › Ảnh bảng: Cloudflare Workers AI (binding "AI" trong wrangler.jsonc). Thiếu (local/test) → route trả 503 ai_not_configured.
  AI?: Ai;
  AI_MOCK?: string; // chỉ có tác dụng khi APP_ENV = 'dev' (E2E local): dùng AI giả thay Workers AI. Production bỏ qua.
  // Audit: Workers Rate Limiting (wrangler "ratelimits"). Bỏ qua khi APP_ENV = 'dev' (test/local).
  RL_AUTH?: RateLimiter; // đăng nhập / đặt lại mật khẩu: chặt
  RATE_LIMITER?: RateLimiter; // API chung
}

/** Binding Workers Rate Limiting (rút gọn) */
export interface RateLimiter {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

export type Role = "owner" | "manager" | "cashier" | "warehouse" | "accountant" | "online_staff" | "staff";

export interface SessionUser {
  id: number;
  username: string;
  fullName: string;
  role: Role;
  storeId: number | null;
  sessionId: string;
  deviceId: string | null;
}

export type AppBindings = { Bindings: Env; Variables: { user: SessionUser; requestId: string } };
