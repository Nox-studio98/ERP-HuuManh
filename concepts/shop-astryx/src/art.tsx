export const strHash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};


/** Minh hoạ trái cây dùng khi sản phẩm chưa có ảnh (SVG, xác định theo tên → mỗi sản phẩm một màu/hình riêng). */
export type FruitKind = "tao" | "le" | "cherry" | "viet-quat" | "cam" | "buoi" | "nho-tim" | "nho-xanh" | "xoai" | "thanh-long" | "sau-rieng";

// Minh hoạ phẳng một phong cách, nền xám rất nhạt, vật thể ~70% khung vuông.
// Chỉ là ảnh giữ chỗ: bản thật dùng ảnh chụp nền trắng 1200×1200.
const TONE: Record<FruitKind, { v: number; a: string; b: string; leaf: string }> = {
  tao: { v: 0, a: "#d6453d", b: "#a82f2a", leaf: "#4d9a55" },
  le: { v: 1, a: "#a9c76a", b: "#7fa046", leaf: "#4d9a55" },
  cherry: { v: 3, a: "#c93a3a", b: "#962626", leaf: "#4d9a55" },
  "viet-quat": { v: 3, a: "#5a63a8", b: "#3d4580", leaf: "#4d9a55" },
  cam: { v: 2, a: "#f08a24", b: "#c96a12", leaf: "#4d9a55" },
  buoi: { v: 2, a: "#e8c64a", b: "#c4a032", leaf: "#4d9a55" },
  "nho-tim": { v: 3, a: "#7a4fa8", b: "#583480", leaf: "#4d9a55" },
  "nho-xanh": { v: 3, a: "#9ac05a", b: "#6f9a3a", leaf: "#4d9a55" },
  xoai: { v: 1, a: "#f2b134", b: "#d98a1c", leaf: "#4d9a55" },
  "thanh-long": { v: 4, a: "#d8467f", b: "#a82c5c", leaf: "#4d9a55" },
  "sau-rieng": { v: 5, a: "#a9c05a", b: "#7c9438", leaf: "#4d9a55" },
};

export function FruitArt({ kind, className }: { kind: FruitKind; className?: string }) {
  const p = TONE[kind];
  const v = p.v;
  return (
    <svg className={className} viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="400" height="400" fill="#f6f6f3" />
      <ellipse cx="200" cy="318" rx="92" ry="9" fill="#000" opacity=".06" />
      <g transform="translate(200 200) scale(1.06) translate(-200 -150)">
        {v === 0 && (
          <g>
            <path d="M200 92c-34-26-92-8-96 54-3 56 38 112 70 112 14 0 16-6 26-6s12 6 26 6c32 0 70-56 66-112-4-62-62-80-92-54z" fill={p.a} />
            <path d="M200 96c2-22 12-40 26-52" stroke="#6b4a2a" strokeWidth="6" strokeLinecap="round" fill="none" />
            <path d="M226 52c22-20 52-14 60 4-18 18-46 20-60-4z" fill={p.leaf} />
            <ellipse cx="156" cy="150" rx="12" ry="28" fill="#fff" opacity=".22" transform="rotate(18 156 150)" />
          </g>
        )}
        {v === 1 && (
          <g>
            <path d="M200 80c40 0 52 34 48 62-4 26 34 44 34 84 0 38-38 36-82 36s-82 2-82-36c0-40 38-58 34-84-4-28 8-62 48-62z" fill={p.a} />
            <path d="M200 82c0-18 6-30 16-38" stroke="#6b4a2a" strokeWidth="6" strokeLinecap="round" fill="none" />
            <path d="M216 50c18-18 46-12 54 6-16 16-42 18-54-6z" fill={p.leaf} />
            <ellipse cx="164" cy="190" rx="10" ry="28" fill="#fff" opacity=".22" transform="rotate(14 164 190)" />
          </g>
        )}
        {v === 2 && (
          <g>
            <circle cx="200" cy="158" r="100" fill={p.b} />
            <circle cx="200" cy="158" r="91" fill="#fff6e0" />
            <circle cx="200" cy="158" r="82" fill={p.a} />
            {Array.from({ length: 8 }).map((_, i) => (
              <path key={i} d="M200 158L200 84" stroke="#fff6e0" strokeWidth="4" strokeLinecap="round" transform={`rotate(${i * 45} 200 158)`} />
            ))}
            <circle cx="200" cy="158" r="8" fill="#fff6e0" />
          </g>
        )}
        {v === 3 && (
          <g>
            {[[150, 170, 46], [222, 160, 52], [186, 218, 44], [262, 214, 38], [120, 224, 34]].map(([x, y, r], i) => (
              <g key={i}>
                <circle cx={x} cy={y} r={r} fill={i % 2 ? p.b : p.a} />
                <circle cx={x - r * 0.3} cy={y - r * 0.35} r={r * 0.16} fill="#fff" opacity=".3" />
              </g>
            ))}
            <path d="M190 120c10-26 34-36 56-30-6 24-30 40-56 30z" fill={p.leaf} />
          </g>
        )}
        {v === 4 && (
          <g>
            <path d="M70 140a130 130 0 0 0 260 0z" fill={p.leaf} />
            <path d="M82 140a118 118 0 0 0 236 0z" fill="#f7f7ee" />
            <path d="M94 140a106 106 0 0 0 212 0z" fill={p.a} />
            {[[150, 176], [200, 196], [250, 176], [176, 222], [226, 224]].map(([x, y], i) => (
              <ellipse key={i} cx={x} cy={y} rx="5" ry="9" fill="#2b1a14" opacity=".7" transform={`rotate(${i * 20 - 30} ${x} ${y})`} />
            ))}
          </g>
        )}
        {v === 5 && (
          <g>
            <ellipse cx="200" cy="170" rx="96" ry="84" fill={p.a} />
            {Array.from({ length: 14 }).map((_, i) => (
              <path key={i} d="M-9 -84L0 -104L9 -84z" fill={p.b} transform={`translate(200 170) rotate(${i * (360 / 14)}) scale(1 0.95)`} />
            ))}
            <path d="M200 86c0-18 10-30 22-36" stroke="#6b4a2a" strokeWidth="6" strokeLinecap="round" fill="none" />
          </g>
        )}
      </g>
    </svg>
  );
}

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="18" fill="#1d7f46" />
      <path d="M32 20c-12-9-22 2-19 14 3 11 12 18 19 18s16-7 19-18c3-12-7-23-19-14z" fill="#fff" opacity=".95" />
      <path d="M33 21c1-7 5-11 11-13 1 7-3 11-11 13z" fill="#f5b82e" />
    </svg>
  );
}
