import { useId, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { money, num } from "../format";

/** `maxBar` (tuỳ chọn, đơn vị viewBox): giới hạn bề rộng cột và gom nhóm cột vào giữa khi ít dữ liệu, tránh cột to bản. */
export function BarChart({ data, height = 180, format = money, maxBar, width, labelMax }: { data: { label: string; value: number }[]; height?: number; format?: (n: number) => string; maxBar?: number; width?: number; /** Nhãn là tên (không phải ngày): cắt đuôi kèm "…" khi dài hơn số ký tự này, thay cho cách lấy 5 ký tự cuối. */ labelMax?: number }) {
  const narrow = typeof window !== "undefined" && window.innerWidth < 600;
  const W = narrow ? Math.min(width ?? 340, 340) : width ?? 560, padL = 8, padB = 22, padT = 16;
  const max = Math.max(1, ...data.map((d) => d.value));
  const slot = (W - padL * 2) / Math.max(1, data.length);
  const bw = maxBar ? Math.min(slot, maxBar / 0.7) : slot;
  const off = maxBar ? (W - padL * 2 - bw * data.length) / 2 : 0;
  const fit = Math.floor(bw / 6.2); // ~6 đơn vị viewBox mỗi ký tự cỡ 11px: nhãn dài không đè nhau
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={"Biểu đồ cột: " + data.map((d) => `${d.label} ${format(d.value)}`).join(", ")}>
      <line className="axis" x1={padL} x2={W - padL} y1={height - padB} y2={height - padB} />
      {data.map((d, i) => {
        const h = Math.max(1, ((height - padB - padT) * Math.max(0, d.value)) / max);
        const x = padL + off + i * bw + bw * 0.15, w = bw * 0.7;
        return (
          <g key={i}>
            <rect className="bar" x={x} y={height - padB - h} width={w} height={h} rx={3}><title>{`${d.label}: ${format(d.value)}`}</title></rect>
            {data.length <= 12 && (() => {
              const cut = !!labelMax && d.label.length > Math.min(labelMax, fit);
              return (<>
                <text className={cut ? "lbl-s" : undefined} x={x + w / 2} y={height - 6} textAnchor="middle">{labelMax ? (cut ? d.label.slice(0, Math.max(2, Math.min(labelMax, fit) - 1)) + "…" : d.label) : d.label.length > 8 ? d.label.slice(-5) : d.label}</text>
                {/* nhãn đủ chữ: chỉ hiện khi in báo cáo (xem app.css), trên màn hình ẩn */}
                {cut && <text className="lbl-full" x={x + w / 2} y={height - 6} textAnchor="middle">{d.label}</text>}
              </>);
            })()}
            {data.length <= 7 && d.value > 0 && <text x={x + w / 2} y={height - padB - h - 4} textAnchor="middle">{num(Math.round(d.value / 1000))}k</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function LineChart({ points, height = 160 }: { points: { label: string; value: number }[]; height?: number }) {
  const W = 560, p = 24;
  if (points.length < 1) return null;
  const vs = points.map((x) => x.value);
  const min = Math.min(...vs), max = Math.max(...vs), span = max - min || 1;
  const X = (i: number) => p + (points.length === 1 ? (W - 2 * p) / 2 : (i * (W - 2 * p)) / (points.length - 1));
  const Y = (v: number) => height - p - ((v - min) / span) * (height - 2 * p);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={"Biểu đồ giá: " + points.map((x) => `${x.label} ${money(x.value)}`).join(", ")}>
      <line className="axis" x1={p} x2={W - p} y1={height - p} y2={height - p} />
      <polyline className="ln" points={points.map((x, i) => `${X(i)},${Y(x.value)}`).join(" ")} />
      {points.map((x, i) => <circle key={i} className="pt" cx={X(i)} cy={Y(x.value)} r={4}><title>{`${x.label}: ${money(x.value)}`}</title></circle>)}
      <text x={p} y={12}>{money(max)}</text>
      <text x={p} y={height - 6}>{points[0].label}</text>
      <text x={W - p} y={height - 6} textAnchor="end">{points[points.length - 1].label}</text>
    </svg>
  );
}

const trendSt = stylex.create({
  svg: { width: "100%", height: "auto", display: "block", overflow: "visible" },
  swatch: { width: 8, height: 8, borderRadius: 2, display: "inline-block", flexShrink: 0 },
  swatchGreen: { backgroundColor: colorVars["--color-text-green"] },
  swatchBlue: { backgroundColor: colorVars["--color-text-blue"] },
  swatchPrior: { backgroundColor: colorVars["--color-text-secondary"], opacity: 0.45 },
});

function shortTick(v: number, kind: "money" | "count") {
  if (v <= 0) return "0";
  if (kind === "money") {
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}tr`;
    if (v >= 1_000) return `${Math.round(v / 1_000)}k`;
  }
  return num(Math.round(v));
}

/**
 * Biểu đồ vùng xu hướng SVG nhẹ (0 dependency, responsive 100% ở mọi kích thước màn hình)
 * theo ngôn ngữ Astryx `dashboard-scorecard`: đường nét liền kỳ này + đường nét đứt kỳ trước + xem điểm khi rê chuột / chạm.
 */
export function TrendAreaChart({
  data,
  prior,
  tone = "green",
  kind = "money",
  format = money,
  currentLabel = "Tuần này",
  priorLabel = "Tuần trước",
  ariaLabel,
}: {
  data: { label: string; value: number }[];
  prior?: { label: string; value: number }[];
  tone?: "green" | "blue";
  kind?: "money" | "count";
  format?: (n: number) => string;
  currentLabel?: string;
  priorLabel?: string;
  ariaLabel: string;
}) {
  const gradId = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (data.length === 0) return null;

  const W = 360, H = 140, padL = 40, padR = 12, padT = 12, padB = 22;
  const allVals = [...data.map((d) => Math.max(0, d.value)), ...(prior ?? []).map((d) => Math.max(0, d.value))];
  const rawMax = Math.max(1, ...allVals);
  const maxV = rawMax * 1.15;
  const xOf = (i: number) => padL + (data.length === 1 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (data.length - 1));
  const yOf = (v: number) => padT + (1 - Math.max(0, v) / maxV) * (H - padT - padB);

  const curPts = data.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.value).toFixed(1)}`).join(" ");
  const areaPath = `M ${xOf(0).toFixed(1)},${(H - padB).toFixed(1)} L ${data.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.value).toFixed(1)}`).join(" L ")} L ${xOf(data.length - 1).toFixed(1)},${(H - padB).toFixed(1)} Z`;
  const hasPrior = !!prior && prior.length === data.length && prior.some((p) => p.value > 0);
  const priorPts = hasPrior ? prior!.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.value).toFixed(1)}`).join(" ") : "";

  const strokeColor = tone === "blue" ? "var(--color-text-blue, #2563EB)" : "var(--color-text-green, #15803D)";
  const gridColor = "var(--color-border-emphasized, rgba(0,0,0,0.08))";
  const mutedText = "var(--color-text-secondary, #6B7280)";
  const surfaceBg = "var(--color-background-surface, #FFFFFF)";
  const ticks = [0, 0.5, 1];
  const slotW = data.length > 1 ? (W - padL - padR) / (data.length - 1) : 60;
  const active = hoverIdx != null ? data[hoverIdx] : null;
  const activePrev = hoverIdx != null && prior ? prior[hoverIdx] : null;

  return (
    <VStack gap={2}>
      <svg
        {...stylex.props(trendSt.svg)}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {ticks.map((t, k) => {
          const y = padT + (1 - t) * (H - padT - padB);
          return (
            <g key={k}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke={gridColor} strokeWidth={1} />
              <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize={10} fill={mutedText}>
                {shortTick(maxV * t, kind)}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill={`url(#${gradId})`} />
        {hasPrior ? (
          <polyline points={priorPts} fill="none" stroke={mutedText} strokeOpacity={0.5} strokeWidth={1.5} strokeDasharray="4 4" />
        ) : null}
        <polyline points={curPts} fill="none" stroke={strokeColor} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) => {
          const cx = xOf(i), cy = yOf(d.value);
          const isHot = hoverIdx === i;
          return (
            <g key={i}>
              <text x={cx} y={H - 5} textAnchor="middle" fontSize={10} fill={mutedText}>{d.label}</text>
              <circle cx={cx} cy={cy} r={isHot ? 4.5 : 3} fill={strokeColor} stroke={surfaceBg} strokeWidth={1.5}>
                <title>{`${d.label}: ${format(d.value)}`}</title>
              </circle>
              <rect
                x={Math.max(padL, cx - slotW / 2)}
                y={padT}
                width={slotW}
                height={H - padT - padB}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(isHot ? null : i)}
              />
            </g>
          );
        })}
      </svg>
      <HStack gap={3} justify="between" vAlign="center" wrap="wrap">
        <HStack gap={3} vAlign="center">
          <HStack gap={1.5} vAlign="center">
            <span {...stylex.props(trendSt.swatch, tone === "blue" ? trendSt.swatchBlue : trendSt.swatchGreen)} />
            <Text type="supporting" size="xsm">{currentLabel}</Text>
          </HStack>
          {hasPrior ? (
            <HStack gap={1.5} vAlign="center">
              <span {...stylex.props(trendSt.swatch, trendSt.swatchPrior)} />
              <Text type="supporting" size="xsm">{priorLabel}</Text>
            </HStack>
          ) : null}
        </HStack>
        {active ? (
          <Text type="supporting" size="xsm" hasTabularNumbers>
            {`${active.label}: ${format(active.value)}${activePrev && hasPrior ? ` (trước: ${format(activePrev.value)})` : ""}`}
          </Text>
        ) : null}
      </HStack>
    </VStack>
  );
}
