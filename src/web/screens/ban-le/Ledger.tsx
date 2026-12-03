// M20: sổ quỹ có số dư luỹ kế — đầu kỳ, tổng thu, tổng chi, tồn quỹ; mỗi dòng có số dư sau dòng đó.
import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Selector } from "@astryxdesign/core/Selector";
import { Badge } from "@astryxdesign/core/Badge";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { get } from "../../api";
import { DateRangeFilter, rangeOf, type DateRange } from "../../components/list";
import { useAsync } from "../../components/ui";
import { fmtDateTime, money } from "../../format";
import { type Col, KpiRow, RowTable, Tone } from "../giao-dich/kit";

const COLS: Col<any>[] = [
  { key: "c", header: "Mã phiếu", width: 130, render: (x) => <Text weight="semibold">{x.code}</Text> },
  { key: "t", header: "Thời gian", width: 140, render: (x) => <Text hasTabularNumbers>{fmtDateTime(x.at)}</Text> },
  { key: "n", header: "Nội dung", fill: 2, min: 160, render: (x) => <HStack gap={2} vAlign="center"><Text maxLines={1}>{x.label || x.category || "—"}</Text>{x.reversal ? <Badge variant="warning" label="Đảo" /> : null}</HStack> },
  { key: "i", header: "Thu", width: 124, align: "end", render: (x) => (x.direction === "in" ? <Tone tone="green">{money(x.amount)}</Tone> : null) },
  { key: "o", header: "Chi", width: 124, align: "end", render: (x) => (x.direction === "out" ? <Tone tone="red">{money(x.amount)}</Tone> : null) },
  { key: "b", header: "Số dư luỹ kế", width: 140, align: "end", render: (x) => <Tone bold>{money(x.balance)}</Tone> },
];

export function Ledger({ funds }: { funds: any[] }) {
  const real = funds.filter((f) => f.active && !["cod_clearing", "marketplace_clearing", "card_clearing"].includes(f.type));
  const [fundId, setFundId] = useState<string>(String(real[0]?.id ?? ""));
  useEffect(() => { if (!fundId && real[0]) setFundId(String(real[0].id)); }, [fundId, real.length]); // quỹ tải xong sau khi màn mở
  const [range, setRange] = useState<DateRange>(() => rangeOf("month"));
  const led = useAsync(() => (fundId ? get(`/funds/${fundId}/ledger`, { from: range.from, to: range.to }, { silent: true }).catch(() => null) : Promise.resolve(null)), [fundId, range.from, range.to]);
  const d = led.data;
  const rows = (d?.items ?? []).map((x: any, i: number) => ({ ...x, k: `${x.code}-${i}` }));
  return (
    <VStack gap={4} data-testid="fund-ledger">
      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector label="Quỹ" value={fundId} onChange={(v) => setFundId(String(v ?? ""))} options={real.map((f) => ({ value: String(f.id), label: f.name }))} />
        <DateRangeFilter value={range} onChange={setRange} />
      </HStack>
      {led.loading ? <Skeleton height={80} /> : !d ? <Banner status="error" title="Không tải được sổ quỹ" /> : (
        <>
          <KpiRow items={[
            { label: "Quỹ đầu kỳ", value: money(d.opening) },
            { label: "Tổng thu", value: "+" + money(d.totalIn), tone: "green" },
            { label: "Tổng chi", value: "−" + money(d.totalOut), tone: "red" },
            { label: "Tồn quỹ", value: money(d.closing), tone: d.closing < 0 ? "red" : undefined },
          ]} />
          <RowTable<any> cols={COLS} rows={rows} idKey="k" empty={{ title: "Chưa có phát sinh trong kỳ", description: "Đổi quỹ hoặc khoảng ngày để xem các dòng thu chi." }}
            card={(x) => ({ title: x.label || x.category || x.code, desc: [x.code, fmtDateTime(x.at), `Số dư ${money(x.balance)}`].join(" · "), end: <Tone bold tone={x.direction === "in" ? "green" : "red"}>{(x.direction === "in" ? "+" : "−") + money(x.amount)}</Tone> })} />
        </>
      )}
    </VStack>
  );
}
