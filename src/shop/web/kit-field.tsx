// Ô nhập một dòng nhẹ cho trang danh mục (tìm kiếm, khoảng giá): cùng token và dáng với TextInput của Astryx
// (viền, bo góc, vòng focus, cỡ chữ 16px trên iOS) nhưng không kéo theo hook bàn phím/ngữ cảnh nhập liệu (~35 kB gzip).
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, type ReactNode } from "react";
import { colorVars, spacingVars, radiusVars, borderVars, sizeVars, typographyVars, typeScaleVars, durationVars, easeVars } from "@astryxdesign/core/theme/tokens.stylex";

const fs = stylex.create({
  wrap: {
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    gap: spacingVars["--spacing-2"],
    height: `max(${sizeVars["--size-element-md"]}, calc(${typeScaleVars["--text-body-size"]} * ${typeScaleVars["--text-body-leading"]} + 2 * ${borderVars["--border-width"]}))`,
    minWidth: 0,
    paddingInline: spacingVars["--spacing-2"],
    borderWidth: borderVars["--border-width"],
    borderStyle: "solid",
    borderColor: {
      default: colorVars["--color-border-emphasized"],
      ":focus-within": { default: colorVars["--color-accent"], "@media (forced-colors: active)": "Highlight" },
    },
    borderRadius: radiusVars["--radius-element"],
    backgroundColor: colorVars["--color-background-surface"],
    color: colorVars["--color-text-secondary"],
    transitionProperty: "border-color, box-shadow",
    transitionDuration: { default: durationVars["--duration-fast"], "@media (prefers-reduced-motion: reduce)": "0s", "@media (pointer: coarse)": "0s" },
    transitionTimingFunction: easeVars["--ease-standard"],
    boxShadow: {
      default: "none",
      ":hover:not(:focus-within)": { "@media (hover: hover)": `inset 0 0 0 2px color-mix(in srgb, ${colorVars["--color-border-emphasized"]} 30%, transparent)` },
      ":focus-within": `inset 0 0 0 2px ${colorVars["--color-accent-muted"]}`,
    },
  },
  input: {
    display: "block",
    flex: 1,
    minWidth: 0,
    width: "100%",
    borderWidth: 0,
    borderStyle: "none",
    padding: 0,
    margin: 0,
    outline: "none",
    backgroundColor: "transparent",
    color: colorVars["--color-text-primary"],
    fontFamily: typographyVars["--font-family-body"],
    fontSize: {
      default: typeScaleVars["--text-body-size"],
      "@media (pointer: coarse)": { "@supports (-webkit-touch-callout: none)": `max(1rem, ${typeScaleVars["--text-body-size"]})` },
    },
    lineHeight: typeScaleVars["--text-body-leading"],
    "::placeholder": { color: colorVars["--color-text-secondary"] },
    appearance: "none",
  },
  icon: { display: "inline-flex", flexShrink: 0 },
});

export function Field({ label, value, onChange, onEnter, startIcon, width, autoFocus, ...rest }: {
  label: string; value: string; onChange: (v: string) => void; onEnter?: () => void; startIcon?: ReactNode; width?: number | string; autoFocus?: boolean;
  type?: "text" | "search"; placeholder?: string; inputMode?: "numeric" | "text" | "search"; enterKeyHint?: "search" | "done" | "go";
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <label {...stylex.props(fs.wrap)} style={{ width }}>
      {startIcon && <span {...stylex.props(fs.icon)} aria-hidden="true">{startIcon}</span>}
      <input
        ref={ref}
        {...stylex.props(fs.input)}
        aria-label={label}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onEnter ? (e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter(); } } : undefined}
        {...rest}
      />
    </label>
  );
}
