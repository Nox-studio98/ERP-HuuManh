import * as stylex from "@stylexjs/stylex";
import { colorVars, spacingVars, radiusVars, shadowVars } from "@astryxdesign/core/theme/tokens.stylex";

// Chỉ những gì component Astryx chưa diễn đạt được: nền nhấn, dính khi cuộn, icon lớn, ảnh phủ khung.
export const s = stylex.create({
  band: { backgroundColor: colorVars["--color-accent"], color: colorVars["--color-on-accent"] },
  bandSoft: { backgroundColor: colorVars["--color-accent-muted"], borderRadius: radiusVars["--radius-page"] },
  hero: { backgroundColor: colorVars["--color-accent"], color: colorVars["--color-on-accent"], borderColor: colorVars["--color-accent"] },
  navInset: { paddingInline: "max(var(--spacing-5), calc((100% - 1200px) / 2 + var(--spacing-5)))" },
  onAccent: { color: colorVars["--color-on-accent"] },
  onAccentSoft: { color: colorVars["--color-on-accent"], opacity: 0.86 },
  gold: { color: colorVars["--color-warning"] },
  goldFill: { backgroundColor: colorVars["--color-warning"], color: colorVars["--color-on-warning"] },
  bigIcon: { width: spacingVars["--spacing-10"], height: spacingVars["--spacing-10"] },
  midIcon: { width: spacingVars["--spacing-6"], height: spacingVars["--spacing-6"] },
  fill: { width: "100%", height: "100%", objectFit: "cover", display: "block" },
  sticky: { position: "sticky", top: "calc(var(--spacing-12) * 2)", alignSelf: "start" },
  stickyBottom: { position: "sticky", bottom: 0, zIndex: 5, backgroundColor: colorVars["--color-background-surface"], boxShadow: shadowVars["--shadow-high"] },
  surface: { backgroundColor: colorVars["--color-background-surface"] },
  footer: { backgroundColor: colorVars["--color-background-muted"] },
  round: { borderRadius: radiusVars["--radius-full"] },
  card: { borderRadius: radiusVars["--radius-container"], backgroundColor: colorVars["--color-background-surface"], boxShadow: shadowVars["--shadow-low"] },
  center: { textAlign: "center" },
  nowrap: { whiteSpace: "nowrap", flexShrink: 0 },
  qty: { minWidth: spacingVars["--spacing-12"], textAlign: "center" },
  qtyWide: { minWidth: spacingVars["--spacing-12"], textAlign: "center" },
  cartCols: { gridTemplateColumns: "minmax(0, 1fr) 400px" },
  qr: { width: spacingVars["--spacing-12"], height: spacingVars["--spacing-12"] },
  tocCols: { gridTemplateColumns: "240px minmax(0, 1fr)" },
  grow: { flexGrow: 1, minWidth: 0 },
  wFull: { width: "100%" },
  dashed: { borderStyle: "dashed", borderWidth: 1, borderColor: colorVars["--color-border-emphasized"], borderRadius: radiusVars["--radius-container"] },
});
