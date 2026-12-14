// Màn Tổng quan theo bố cục Astryx `dashboard-scorecard`, gắn trực tiếp trong `#main` của AppShell hiện tại:
// - Rộng (≥1240px): cột phân tích trái (Scorecards, Tỉ trọng kênh, Xu hướng 7 ngày, Công nợ) + cột phải Việc cần xử lý.
// - Trung bình & Điện thoại (<1240px / 390px): tự chuyển 1 cột mượt, Scorecard 2 cột gọn, không tràn ngang.
import { useState, type ComponentType } from "react";
import * as stylex from "@stylexjs/stylex";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Timestamp } from "@astryxdesign/core/Timestamp";
import { Icon } from "@astryxdesign/core/Icon";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Minus,
  Package,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Truck,
  Wallet,
} from "lucide-react";
import { get } from "../api";
import { TrendAreaChart } from "../components/charts";
import { deltaPct } from "../components/list";
import { useAsync } from "../components/ui";
import { SkeletonCard, SkeletonKpis, SkeletonLine } from "../components/skeleton";
import { CHANNELS, fmtDate, money, num } from "../format";
import { navigate } from "../router";
import { DebtCard, type DebtAlerts, type Receivables } from "./DashboardDebt";

type DashRange = "today" | "7d" | "month";
type PeriodSales = {
  day: string;
  from?: string;
  to?: string;
  orders: number;
  revenue: number;
  returns: number;
  grossProfit?: number;
  byChannel: { channel: string; orders: number; revenue: number }[];
};
type SeriesPoint = { day: string; revenue: number; orders: number };
type Dash = {
  today: string;
  range?: DashRange;
  period?: { from: string; to: string; prevFrom: string; prevTo: string };
  generatedAt?: string;
  sales?: { today: PeriodSales; yesterday: PeriodSales; current?: PeriodSales; previous?: PeriodSales; canSeeCost: boolean };
  series7d?: SeriesPoint[];
  seriesPrev7d?: SeriesPoint[];
  receivables?: Receivables;
  todo: {
    approvalsPending?: number;
    onlinePending?: number;
    b2bDeliveries?: { dueToday: number; late: number };
    b2bNoPrice?: { orders: number; editable: number };
    stock?: { lowStock: number; expiringSoon: number };
    overdueDebt?: { invoices: number; amount: number };
    attendanceReview?: { corrections: number; punches: number };
    customerDebtAlerts?: DebtAlerts;
  };
};

type TodoEntry = {
  key: string;
  count: number;
  tone: "error" | "warning" | "info" | "success";
  icon: ComponentType<any>;
  title: string;
  hint?: string;
  to: string;
};

const WD = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const shortD = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
const fullD = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const dayLabel = (d: string) => `${WD[new Date(d + "T00:00:00Z").getUTCDay()]}, ${fullD(d)}`;

function rangeSubtitle(D: Dash, range: DashRange) {
  if (range === "7d" && D.period) return `7 ngày (${shortD(D.period.from)} – ${fullD(D.period.to)}) · so với tuần trước`;
  if (range === "month" && D.period) return `Tháng ${Number(D.today.slice(5, 7))}/${D.today.slice(0, 4)} (${shortD(D.period.from)} – ${shortD(D.period.to)}) · so với cùng kỳ tháng trước`;
  return `${dayLabel(D.today)} · so với hôm qua`;
}

function compareLabel(range: DashRange) {
  if (range === "7d") return "Tuần trước";
  if (range === "month") return "Tháng trước";
  return "Hôm qua";
}

const st = stylex.create({
  root: { width: "100%", maxWidth: "100%", minWidth: 0 },
  minZero: { minWidth: 0 },
  splitWide: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 332px",
    gap: 20,
    alignItems: "start",
    width: "100%",
    minWidth: 0,
  },
  railDivider: {
    borderInlineStartWidth: 1,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colorVars["--color-border-emphasized"],
    paddingInlineStart: 20,
    minWidth: 0,
  },
  deltaOk: { color: colorVars["--color-text-green"] },
  deltaWarn: { color: colorVars["--color-text-orange"] },
  deltaErr: { color: colorVars["--color-text-red"] },
  deltaMuted: { color: colorVars["--color-text-secondary"] },
  icoBadge: {
    width: 28,
    height: 28,
    borderRadius: 9999,
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
  },
  icoErr: { backgroundColor: colorVars["--color-background-red"], color: colorVars["--color-text-red"] },
  icoWarn: { backgroundColor: colorVars["--color-background-orange"], color: colorVars["--color-text-orange"] },
  icoInfo: { backgroundColor: colorVars["--color-background-blue"], color: colorVars["--color-text-blue"] },
  icoOk: { backgroundColor: colorVars["--color-background-green"], color: colorVars["--color-text-green"] },
  chevron: { flexShrink: 0, color: colorVars["--color-text-secondary"] },
  noWrap: { whiteSpace: "nowrap" },
});

function DeltaBadge({ pct, higherIsBetter = true }: { pct: number | null; higherIsBetter?: boolean }) {
  if (pct == null) return null;
  const isUp = pct > 0;
  const isDown = pct < 0;
  const good = higherIsBetter ? isUp : isDown;
  const bad = higherIsBetter ? isDown : isUp;
  const toneStyle = good ? st.deltaOk : bad ? st.deltaWarn : st.deltaMuted;
  const Glyph = isUp ? ArrowUp : isDown ? ArrowDown : Minus;
  return (
    <HStack gap={0.5} vAlign="center" xstyle={[toneStyle, st.noWrap]}>
      <Text size="xsm" weight="semibold" hasTabularNumbers xstyle={toneStyle}>
        {isUp ? `+${pct}%` : `${pct}%`}
      </Text>
      <Icon icon={Glyph} size="xsm" />
    </HStack>
  );
}

function ScorecardTile({
  label,
  value,
  sub,
  pct,
  higherIsBetter = true,
  valueTone,
  compact,
}: {
  label: string;
  value: string;
  sub?: string;
  pct?: number | null;
  higherIsBetter?: boolean;
  valueTone?: "ok" | "warn" | "err";
  compact: boolean;
}) {
  const valStyle = valueTone === "ok" ? st.deltaOk : valueTone === "warn" ? st.deltaWarn : valueTone === "err" ? st.deltaErr : undefined;
  return (
    <Card padding={compact ? 3 : 4}>
      <VStack gap={1} xstyle={st.minZero}>
        <Text type="supporting" size="xsm" maxLines={1}>{label}</Text>
        <HStack gap={1.5} vAlign="baseline" wrap="wrap">
          <Text type={compact ? "body" : "large"} weight="semibold" hasTabularNumbers xstyle={valStyle}>{value}</Text>
          {pct !== undefined ? <DeltaBadge pct={pct} higherIsBetter={higherIsBetter} /> : null}
        </HStack>
        {sub ? <Text type="supporting" size="xsm" maxLines={1}>{sub}</Text> : null}
      </VStack>
    </Card>
  );
}

function SectionHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <HStack justify="between" vAlign="baseline" gap={2} wrap="wrap">
      <Heading level={3}>{title}</Heading>
      {hint ? <Text type="supporting" size="xsm">{hint}</Text> : null}
    </HStack>
  );
}

function TodoRail({ items }: { items: TodoEntry[] }) {
  const hotCount = items.filter((x) => x.count > 0).length;
  const badgeStyle = (t: TodoEntry["tone"]) => (t === "error" ? st.icoErr : t === "warning" ? st.icoWarn : t === "info" ? st.icoInfo : st.icoOk);
  return (
    <VStack gap={3} xstyle={st.minZero} data-testid="dash-todo">
      <SectionHead title="Việc cần làm" hint={hotCount > 0 ? `${hotCount} mục cần chú ý` : "Mọi thứ đều ổn"} />
      <VStack gap={2} xstyle={st.minZero}>
        {items.map((item) => {
          const active = item.count > 0;
          const tone: TodoEntry["tone"] = active ? item.tone : "success";
          const Glyph = active ? item.icon : CheckCircle2;
          return (
            <ClickableCard key={item.key} label={`${item.title}: ${num(item.count)}`} padding={3} onClick={() => navigate(item.to)}>
              <HStack gap={2.5} vAlign="start">
                <div {...stylex.props(st.icoBadge, badgeStyle(tone))}>
                  <Icon icon={Glyph} size="sm" />
                </div>
                <VStack gap={0.5} width="100%" xstyle={st.minZero}>
                  <HStack justify="between" vAlign="center" gap={2}>
                    <Text size="sm" weight="semibold">{item.title}</Text>
                    <Badge label={num(item.count)} variant={active ? (tone === "error" ? "error" : tone === "warning" ? "warning" : "info") : "success"} />
                  </HStack>
                  {item.hint ? <Text type="supporting" size="xsm">{item.hint}</Text> : null}
                </VStack>
                <span {...stylex.props(st.chevron)} aria-hidden="true"><Icon icon={ChevronRight} size="sm" /></span>
              </HStack>
            </ClickableCard>
          );
        })}
      </VStack>
    </VStack>
  );
}

export default function Dashboard() {
  const [range, setRange] = useState<DashRange>("today");
  const isWide = useMediaQuery("(min-width: 1240px)");
  const isPhone = useMediaQuery("(max-width: 640px)");
  const d = useAsync(() => get<Dash>("/dashboard", range === "today" ? undefined : { range }), [range]);

  if (d.loading && !d.data) {
    return (
      <VStack gap={4} xstyle={st.root} role="status" aria-label="Đang tải tổng quan" aria-busy="true">
        <SkeletonLine width={220} label="" />
        <SkeletonKpis count={isPhone ? 2 : 4} sub label="" />
        <SkeletonCard lines={5} rowHeight={48} label="" />
      </VStack>
    );
  }

  if (!d.data) {
    return (
      <Banner
        status="error"
        title="Không tải được dữ liệu tổng quan"
        description="Vui lòng thử tải lại sau giây lát."
        collapsible={false}
        endContent={<Button label="Tải lại" size="sm" onClick={d.reload} />}
      />
    );
  }

  const D = d.data;
  const s = D.sales;
  const cur = s?.current ?? s?.today;
  const prev = s?.previous ?? s?.yesterday;
  const t = D.todo;
  const prevLbl = compareLabel(range);

  // Gom nhóm các mục "Việc cần làm" giữ 100% đúng quyền & đường dẫn hiện có
  const todoItems: TodoEntry[] = [];
  if (t.b2bNoPrice?.orders) {
    todoItems.push({
      key: "b2b-np",
      count: t.b2bNoPrice.orders,
      tone: "error",
      icon: Receipt,
      title: "Đơn chưa có giá",
      hint: "Phiếu 0 đồng — mở để điền giá bán",
      to: "/orders?noPrice=1",
    });
  }
  if (t.overdueDebt) {
    todoItems.push({
      key: "debt",
      count: t.overdueDebt.invoices,
      tone: "error",
      icon: Wallet,
      title: "Công nợ quá hạn",
      hint: t.overdueDebt.invoices ? `Tổng quá hạn ${money(t.overdueDebt.amount)}` : "Không có hoá đơn quá hạn",
      to: "/debts",
    });
  }
  if (t.approvalsPending != null) {
    todoItems.push({
      key: "ap",
      count: t.approvalsPending,
      tone: "warning",
      icon: ClipboardCheck,
      title: "Phiếu chờ duyệt",
      hint: "Giảm giá, hao hụt, chi vượt ngưỡng…",
      to: "/approvals",
    });
  }
  if (t.onlinePending != null) {
    todoItems.push({
      key: "on",
      count: t.onlinePending,
      tone: "info",
      icon: ShoppingBag,
      title: "Đơn online chờ xử lý",
      hint: "Đơn mới chưa xác nhận",
      to: "/online-orders",
    });
  }
  if (t.b2bDeliveries && t.b2bDeliveries.dueToday + t.b2bDeliveries.late > 0) {
    todoItems.push({
      key: "b2b",
      count: t.b2bDeliveries.dueToday + t.b2bDeliveries.late,
      tone: t.b2bDeliveries.late ? "error" : "warning",
      icon: Truck,
      title: "Đơn sỉ cũ cần giao",
      hint: t.b2bDeliveries.late ? `Trong đó ${t.b2bDeliveries.late} đơn trễ hạn` : "Đến hạn giao trong ngày",
      to: "/deliveries",
    });
  }
  if (t.stock) {
    todoItems.push({
      key: "low",
      count: t.stock.lowStock,
      tone: "error",
      icon: Package,
      title: "Hàng sắp hết",
      hint: "Dưới mức tồn tối thiểu",
      to: "/inventory",
    });
    todoItems.push({
      key: "exp",
      count: t.stock.expiringSoon,
      tone: "warning",
      icon: AlertTriangle,
      title: "Lô sắp hết hạn",
      hint: "Hết hạn trong 2 ngày tới",
      to: "/inventory",
    });
  }
  if (t.attendanceReview) {
    todoItems.push({
      key: "att",
      count: t.attendanceReview.corrections + t.attendanceReview.punches,
      tone: "info",
      icon: Clock,
      title: "Chấm công cần xem lại",
      hint: "Yêu cầu bổ sung công, chấm offline chờ duyệt",
      to: "/hr/approvals",
    });
  }

  // Sắp xếp đưa mục có số lượng > 0 lên trên để chủ nhìn thấy ngay việc gấp
  todoItems.sort((a, b) => Number(b.count > 0) - Number(a.count > 0));

  const channels = cur ? [...cur.byChannel].sort((a, b) => b.revenue - a.revenue) : [];
  const totalChannelRev = Math.max(1, channels.reduce((acc, c) => acc + Math.max(0, c.revenue), 0));

  const rev7d = (D.series7d ?? []).reduce((a, x) => a + x.revenue, 0);
  const revPrev7d = (D.seriesPrev7d ?? []).reduce((a, x) => a + x.revenue, 0);
  const ord7d = (D.series7d ?? []).reduce((a, x) => a + x.orders, 0);
  const ordPrev7d = (D.seriesPrev7d ?? []).reduce((a, x) => a + x.orders, 0);

  const rangeTitle = range === "7d" ? "7 ngày" : range === "month" ? "tháng này" : "hôm nay";

  const mainColumn = (
    <VStack gap={5} xstyle={st.minZero}>
      {/* 1. SCORECARDS (3 cột trên máy tính, tự xuống 2 cột mượt ở tablet & 390px) */}
      {s && cur && prev ? (
        <VStack gap={3} xstyle={st.minZero} data-testid="dash-scorecards">
          <SectionHead title="Chỉ số chính" hint={`Hiệu suất ${rangeTitle} · so với ${prevLbl.toLowerCase()}`} />
          <Grid columns={{ minWidth: isPhone ? 150 : 205, repeat: "fit" }} gap={isPhone ? 2 : 3}>
            <ScorecardTile
              compact={isPhone}
              label={`Doanh thu ${rangeTitle}`}
              value={money(cur.revenue)}
              pct={deltaPct(cur.revenue, prev.revenue)}
              sub={`${prevLbl}: ${money(prev.revenue)}`}
              valueTone="ok"
            />
            <ScorecardTile
              compact={isPhone}
              label={`Số đơn ${rangeTitle}`}
              value={`${num(cur.orders)} đơn`}
              pct={deltaPct(cur.orders, prev.orders)}
              sub={`${prevLbl}: ${num(prev.orders)} đơn`}
            />
            {s.canSeeCost ? (
              <ScorecardTile
                compact={isPhone}
                label={`Lãi gộp ${rangeTitle}`}
                value={money(cur.grossProfit ?? 0)}
                pct={deltaPct(cur.grossProfit ?? 0, prev.grossProfit ?? 0)}
                sub={`${prevLbl}: ${money(prev.grossProfit ?? 0)}`}
              />
            ) : null}
            <ScorecardTile
              compact={isPhone}
              label={`Trả hàng ${rangeTitle}`}
              value={money(cur.returns)}
              pct={deltaPct(cur.returns, prev.returns)}
              higherIsBetter={false}
              sub={`${prevLbl}: ${money(prev.returns)}`}
              valueTone={cur.returns > 0 ? "warn" : undefined}
            />
            {D.receivables ? (
              <ScorecardTile
                compact={isPhone}
                label="Công nợ phải thu"
                value={money(D.receivables.total)}
                sub={D.receivables.overdue > 0 ? `Quá hạn ${money(D.receivables.overdue)}` : `${num(D.receivables.debtors)} khách còn nợ`}
                valueTone={D.receivables.overdue > 0 ? "err" : undefined}
              />
            ) : null}
          </Grid>
        </VStack>
      ) : null}

      {/* Trên màn hình <1240px: đưa Việc cần làm ngay dưới Chỉ số chính để xem & thao tác ngay */}
      {!isWide && todoItems.length > 0 ? <TodoRail items={todoItems} /> : null}

      {/* 2. TỈ TRỌNG DOANH THU THEO KÊNH (ProgressBar giống Goal attainment của dashboard-scorecard) */}
      {s && cur ? (
        <VStack gap={3} xstyle={st.minZero}>
          <SectionHead title={`Doanh thu ${rangeTitle} theo kênh`} hint={channels.length ? `${channels.length} kênh phát sinh` : undefined} />
          <Card padding={isPhone ? 3 : 4}>
            {channels.length === 0 ? (
              <Text type="supporting">Chưa có đơn hoàn tất trong kỳ này.</Text>
            ) : (
              <VStack gap={3}>
                {channels.map((c, idx) => {
                  const pct = Math.max(0, Math.min(100, Math.round((Math.max(0, c.revenue) / totalChannelRev) * 100)));
                  const barVar = c.channel === "pos" ? "success" : c.channel === "online" ? "accent" : "neutral";
                  return (
                    <VStack key={c.channel} gap={2}>
                      {idx > 0 ? <Divider /> : null}
                      <HStack justify="between" vAlign="baseline" gap={2}>
                        <Text size="sm" weight="semibold">{CHANNELS[c.channel] ?? c.channel}</Text>
                        <Text size="sm" weight="semibold" hasTabularNumbers>{pct}%</Text>
                      </HStack>
                      <ProgressBar
                        label={CHANNELS[c.channel] ?? c.channel}
                        isLabelHidden
                        value={Math.max(0, c.revenue)}
                        max={totalChannelRev}
                        variant={barVar}
                      />
                      <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
                        <Text type="supporting" size="xsm">{num(c.orders)} đơn hoàn tất</Text>
                        <Text size="sm" weight="medium" hasTabularNumbers>{money(c.revenue)}</Text>
                      </HStack>
                    </VStack>
                  );
                })}
              </VStack>
            )}
          </Card>
        </VStack>
      ) : null}

      {/* 3. XU HƯỚNG 7 NGÀY GẦN NHẤT (2 biểu đồ vùng SVG nhẹ so sánh tuần này vs tuần trước) */}
      {D.series7d ? (
        <VStack gap={3} xstyle={st.minZero} data-testid="dash-trends">
          <SectionHead title="Xu hướng 7 ngày gần nhất" hint="Tuần này vs tuần trước" />
          <Grid columns={{ minWidth: isPhone ? 250 : 300, max: 2 }} gap={3}>
            <Card padding={isPhone ? 3 : 4}>
              <VStack gap={3}>
                <HStack justify="between" vAlign="baseline" gap={2} wrap="wrap">
                  <VStack gap={0}>
                    <Text type="supporting" size="xsm">Doanh thu 7 ngày</Text>
                    <Text type="large" weight="semibold" hasTabularNumbers>{money(rev7d)}</Text>
                  </VStack>
                  <DeltaBadge pct={deltaPct(rev7d, revPrev7d)} />
                </HStack>
                <TrendAreaChart
                  tone="green"
                  kind="money"
                  format={money}
                  ariaLabel="Biểu đồ doanh thu 7 ngày gần nhất"
                  data={D.series7d.map((x) => ({ label: fmtDate(x.day + "T12:00:00+07:00").slice(0, 5), value: x.revenue }))}
                  prior={D.seriesPrev7d?.map((x) => ({ label: fmtDate(x.day + "T12:00:00+07:00").slice(0, 5), value: x.revenue }))}
                />
              </VStack>
            </Card>

            <Card padding={isPhone ? 3 : 4}>
              <VStack gap={3}>
                <HStack justify="between" vAlign="baseline" gap={2} wrap="wrap">
                  <VStack gap={0}>
                    <Text type="supporting" size="xsm">Số đơn 7 ngày</Text>
                    <Text type="large" weight="semibold" hasTabularNumbers>{num(ord7d)} đơn</Text>
                  </VStack>
                  <DeltaBadge pct={deltaPct(ord7d, ordPrev7d)} />
                </HStack>
                <TrendAreaChart
                  tone="blue"
                  kind="count"
                  format={(v) => `${num(v)} đơn`}
                  ariaLabel="Biểu đồ số đơn 7 ngày gần nhất"
                  data={D.series7d.map((x) => ({ label: fmtDate(x.day + "T12:00:00+07:00").slice(0, 5), value: x.orders }))}
                  prior={D.seriesPrev7d?.map((x) => ({ label: fmtDate(x.day + "T12:00:00+07:00").slice(0, 5), value: x.orders }))}
                />
              </VStack>
            </Card>
          </Grid>
        </VStack>
      ) : null}

      {/* 4. CÔNG NỢ PHẢI THU */}
      {D.receivables ? <DebtCard r={D.receivables} alerts={t.customerDebtAlerts} /> : null}
    </VStack>
  );

  const hasAny = Boolean(s || todoItems.length > 0 || D.receivables);

  return (
    <VStack gap={4} xstyle={st.root} data-testid="dashboard-scorecard">
      {/* Thanh tiêu đề kỳ so sánh — gắn gọn ngay dưới .topbar của AppShell, không trùng <h1> */}
      <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
        <HStack gap={1.5} vAlign="baseline" wrap="wrap" xstyle={st.minZero}>
          <Text type="supporting" size="sm">{rangeSubtitle(D, range)}</Text>
          {D.generatedAt ? (
            <HStack gap={1} vAlign="baseline">
              <Text type="supporting" size="xsm">·</Text>
              <Timestamp value={D.generatedAt} format="time" type="supporting" size="xsm" color="secondary" />
            </HStack>
          ) : null}
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          {s ? (
            <SegmentedControl
              label="Kỳ so sánh"
              size="sm"
              value={range}
              onChange={(v) => setRange(v as DashRange)}
            >
              <SegmentedControlItem value="today" label="Hôm nay" />
              <SegmentedControlItem value="7d" label="7 ngày" />
              <SegmentedControlItem value="month" label="Tháng này" />
            </SegmentedControl>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            label="Làm mới"
            isIconOnly={isPhone}
            icon={<Icon icon={RefreshCw} size="sm" />}
            isLoading={d.loading}
            onClick={d.reload}
          />
        </HStack>
      </HStack>

      <Divider />

      {!hasAny ? (
        <Banner status="info" title="Chưa có số liệu nào dành cho vai trò của bạn." collapsible={false} />
      ) : isWide && todoItems.length > 0 ? (
        <div {...stylex.props(st.splitWide)}>
          {mainColumn}
          <div {...stylex.props(st.railDivider)}>
            <TodoRail items={todoItems} />
          </div>
        </div>
      ) : (
        mainColumn
      )}
    </VStack>
  );
}
