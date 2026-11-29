import {strHash} from './art';

/** Mã QR minh hoạ (ma trận giả lập, không quét được) — bản thật dùng thư viện QR hiện có của website. */
export function QrArt({seed = 'RHH241129018', n = 25}: {seed?: string; n?: number}) {
  const h = strHash(seed);
  const cells: [number, number][] = [];
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (finder(x, y)) continue;
    if (((x * 73856093) ^ (y * 19349663) ^ h) % 7 < 3) cells.push([x, y]);
  }
  const eye = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width={7} height={7} fill="currentColor" />
      <rect x={x + 1} y={y + 1} width={5} height={5} fill="var(--color-background-surface, #fff)" />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill="currentColor" />
    </g>
  );
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} width="100%" style={{maxWidth: 260, color: '#14301f'}} role="img" aria-label="Mã VietQR minh hoạ" shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      {cells.map(([x, y]) => <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill="currentColor" />)}
      {eye(0, 0)}{eye(n - 7, 0)}{eye(0, n - 7)}
    </svg>
  );
}
