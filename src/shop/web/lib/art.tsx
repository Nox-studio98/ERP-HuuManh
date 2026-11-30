import { strHash } from "./format";

/** Khối giữ chỗ nhẹ khi sản phẩm chưa có ảnh: nền #f6f7f2 + lá xanh nhạt, không tranh minh hoạ. */
export function Placeholder({ seed, className }: { seed?: string; className?: string }) {
  const tilt = ((strHash(seed || "x") % 5) - 2) * 4;
  return (
    <div className={`ph ${className ?? ""}`} aria-hidden="true">
      <svg width="34%" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ maxWidth: 64, transform: `rotate(${tilt}deg)` }}>
        <path d="M24 15c-6-4-14-1-14 8 0 8 6 17 14 17s14-9 14-17c0-9-8-12-14-8z" />
        <path d="M24 15c0-4 2-8 6-10" />
      </svg>
    </div>
  );
}

/** Logo: ô vuông bo góc, hình quả (concept 1). */
export function LogoMark({ size = 36, tone = "light" }: { size?: number; tone?: "light" | "dark" }) {
  const bg = tone === "light" ? "#fff" : "var(--brand)";
  const fg = tone === "light" ? "var(--brand)" : "#fff";
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <rect width="40" height="40" rx="10" fill={bg} />
      <g transform="translate(9 9)" fill="none" stroke={fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 6c-3-2-7-1-7 4 0 4 3 9 7 9s7-5 7-9c0-5-4-6-7-4z" />
        <path d="M11 6c0-2 1-4 3-4" />
      </g>
    </svg>
  );
}
