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

/** Logo Rau Huy Hùng (ảnh nền trong suốt). tone "dark" = đặt trên nền tối/xanh → chữ trắng; "light" = nền sáng → chữ đen. */
export function LogoMark({ size = 36, tone = "dark" }: { size?: number; tone?: "light" | "dark" }) {
  return <img className="logo" src={tone === "dark" ? "/logo-light-256.webp" : "/logo-256.webp"} width={size} height={size} alt="" decoding="async" />;
}
