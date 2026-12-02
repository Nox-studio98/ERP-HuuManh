// M20: sổ quỹ có số dư luỹ kế — đầu kỳ, tổng thu, tổng chi, tồn quỹ; mỗi dòng có số dư sau dòng đó.
import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Selector } from "@astryxdesign/core/Selector";
import { Badge } from "@astryxdesign/core/Badge";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { get } from "../../api";
import { DateRangeFilter, rangeOf, type DateRange } from "../../components/list";
import { DataTable, useAsync } from "../../components/ui";
import { fmtDateTime, money } from "../../format";

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "accent" }) {
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={1}><Text type="supporting" color="secondary">{label}</Text><Text type="large" weight="semibold" color={tone} hasTabularNumbers>{value}</Text></VStack>
    </Card>
  );
}

export function Ledger({ funds }: { funds: any[] }) {
  const real = funds.filter((f) => f.active && !["cod_clearing", "marketplace_clearing", "card_clearing"].includes(f.type));
  const [fundId, setFundId] = useState<string>(String(real[0]?.id ?? ""));
  useEffect(() => { if (!fundId && real[0]) setFundId(String(real[0].id)); }, [fundId, real.length]); // quỹ tải xong sau khi màn mở
  const [range, setRange] = useState<DateRange>(() => rangeOf("month"));
  const led = useAsync(() => (fundId ? get(`/funds/${fundId}/ledger`, { from: range.from, to: range.to }, { silent: true }).catch(() => null) : Promise.resolve(null)), [fundId, range.from, range.to]);
  const d = led.data;
  // Lọc phía máy khách (số dư luỹ kế vẫn là của cả kỳ): theo chiều thu/chi/phiếu đảo và theo mã hoặc nội dung
  const [dir, setDir] = useState<"all" | "in" | "out" | "rev">("all");
  const [kw, setKw] = useState("");
  const shown = (d?.items ?? []).filter((x: any) => (dir === "all" || (dir === "rev" ? !!x.reversal : x.direction === dir)) && (!kw.trim() || `${x.code} ${x.label ?? ""} ${x.category ?? ""}`.toLowerCase().includes(kw.trim().toLowerCase())));
  return (
    <VStack gap={4} data-testid="fund-ledger">
      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector label="Quỹ" value={fundId} onChange={(v) => setFundId(String(v ?? ""))} options={real.map((f) => ({ value: String(f.id), label: f.name }))} />
        <DateRangeFilter value={range} onChange={setRange} />
        <SegmentedControl label="Loại phiếu" size="sm" value={dir} onChange={(v) => setDir(v as typeof dir)}>
          <SegmentedControlItem value="all" label="Tất cả" />
          <SegmentedControlItem value="in" label="Thu" />
          <SegmentedControlItem value="out" label="Chi" />
          <SegmentedControlItem value="rev" label="Phiếu đảo" />
        </SegmentedControl>
        <TextInput label="Tìm trong sổ" value={kw} onChange={(v) => setKw(String(v))} placeholder="Mã phiếu, nội dung…" />
      </HStack>
      {led.loading ? <Skeleton height={80} /> : !d ? <Banner status="error" title="Không tải được sổ quỹ" /> : (
        <>
          <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
            <Kpi label="Quỹ đầu kỳ" value={money(d.opening)} />
            <Kpi label="Tổng thu" value={money(d.totalIn)} tone="accent" />
            <Kpi label="Tổng chi" value={money(d.totalOut)} />
            <Kpi label="Tồn quỹ" value={money(d.closing)} />
          </Grid>
          <DataTable rows={shown} rowKey={(x: any, i?: number) => `${x.code}-${x.at}-${x.direction}-${x.amount}-${i ?? 0}`} emptyState={<EmptyState title={d.items.length ? "Không có dòng nào khớp bộ lọc" : "Chưa có phát sinh trong kỳ"} />}
            cols={[
              { key: "c", label: "Mã", title: true, render: (x: any) => <b className="nw">{x.code}</b> },
              { key: "t", label: "Thời gian", render: (x: any) => <span className="nw">{fmtDateTime(x.at)}</span> },
              { key: "n", label: "Nội dung", render: (x: any) => <>{x.label || x.category || "—"} {x.reversal && <Badge variant="warning" label="Đảo" />}</> },
              { key: "i", label: "Thu", num: true, render: (x: any) => (x.direction === "in" ? money(x.amount) : "") },
              { key: "o", label: "Chi", num: true, render: (x: any) => (x.direction === "out" ? money(x.amount) : "") },
              { key: "b", label: "Số dư luỹ kế", num: true, render: (x: any) => <b className="money">{money(x.balance)}</b> },
            ]} />
        </>
      )}
    </VStack>
  );
}
