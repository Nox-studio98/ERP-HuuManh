// Tab Phân tích: hành vi mua của một khách (lẻ và sỉ). Dữ liệu từ GET /customers/:id/analytics.
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Grid } from "@astryxdesign/core/Grid";
import { Badge } from "@astryxdesign/core/Badge";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { BarChart3 } from "lucide-react";
import { get } from "../../api";
import { fmtDate, NUM_LOCALE } from "../../format";
import { Bar, ErrorBanner, LoadingRows, useLoad, vnd } from "./kit";

const CHANNEL: Record<string, string> = { pos: "Tại quầy", online: "Website", b2b: "Đơn sỉ", fresco: "Fresco", social: "Mạng xã hội" };
const mil = (n: number) => `${(n / 1_000_000).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 1 })} tr`;
const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;

export function PhanTich({ id, si = false, branches = [] }: { id: number; si?: boolean; branches?: { addressId: number; code: string; label: string }[] }) {
  const [range, setRange] = useState("3m");
  const [branch, setBranch] = useState("");
  const r = useLoad(() => get<any>(`/customers/${id}/analytics`, { range, addressId: branch || undefined }), [id, range, branch]);
  const a = r.data;
  if (r.err) return <ErrorBanner err={r.err} onRetry={r.reload} title="Không tải được phân tích" />;
  const maxM = Math.max(1, ...(a?.byMonth ?? []).map((x: any) => x.revenue));
  const maxD = Math.max(1, ...(a?.byDow ?? []).map((x: any) => x.orders));
  const maxC = Math.max(1, ...(a?.byChannel ?? []).map((x: any) => x.orders));
  const maxP = Math.max(1, ...(a?.topProducts ?? []).map((x: any) => x.amount));
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="center">
        <SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange} size="sm">
          <SegmentedControlItem value="30d" label="30 ngày" />
          <SegmentedControlItem value="3m" label="3 tháng" />
          <SegmentedControlItem value="12m" label="12 tháng" />
        </SegmentedControl>
        {si && branches.length ? <Selector label="Chi nhánh giao" isLabelHidden size="sm" width={220} value={branch} onChange={setBranch} placeholder="Mọi chi nhánh" options={[{ value: "", label: "Mọi chi nhánh" }, ...branches.map((b) => ({ value: String(b.addressId), label: `${b.code.slice(-4)} · ${b.label}` }))]} /> : null}
      </HStack>
      {r.loading && !a ? <LoadingRows rows={4} label="Đang tải phân tích" /> : null}
      {a && !a.enoughData ? (
        <EmptyState isCompact icon={<Icon icon={BarChart3} size="lg" />} title="Chưa đủ dữ liệu để phân tích" description={`Khách cần có ít nhất 3 đơn hoàn tất trong khoảng này. Hiện có ${a.purchases.orders} đơn.`} />
      ) : null}
      {a && a.enoughData ? (
        <VStack gap={4}>
          <Grid columns={{ minWidth: 190, max: 4 }} gap={3}>
            <MetadataList columns={1} label={{ position: "top" }}><MetadataListItem label="Khách từ">{a.customerSince ? fmtDate(a.customerSince) : "—"}</MetadataListItem></MetadataList>
            <MetadataList columns={1} label={{ position: "top" }}><MetadataListItem label="Mua lần cuối">{a.lastPurchaseAt ? fmtDate(a.lastPurchaseAt) : "Chưa mua"}</MetadataListItem></MetadataList>
            <MetadataList columns={1} label={{ position: "top" }}><MetadataListItem label="Tổng mua / trả hàng">{`${vnd(a.purchases.bought)} / ${vnd(a.purchases.returned)}`}</MetadataListItem></MetadataList>
            <MetadataList columns={1} label={{ position: "top" }}><MetadataListItem label="Tỷ lệ trả hàng">{`${(a.purchases.returnRateBp / 100).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 1 })}%`}</MetadataListItem></MetadataList>
          </Grid>
          <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
            <VStack gap={2}>
              <Heading level={3}>Mua theo tháng</Heading>
              {a.byMonth.map((m: any) => <Bar key={m.month} label={monthLabel(m.month)} value={m.revenue} max={maxM} text={mil(m.revenue)} />)}
            </VStack>
            <VStack gap={2}>
              <Heading level={3}>Thường mua vào</Heading>
              {a.byDow.map((t: any) => <Bar key={t.dow} label={t.label} value={t.orders} max={maxD} text={`${t.orders} đơn`} />)}
              {a.usualHour ? <Text type="supporting" color="secondary">Khung giờ hay mua: {String(a.usualHour.hour).padStart(2, "0")}:00 đến {String((a.usualHour.hour + 1) % 24).padStart(2, "0")}:00.</Text> : null}
            </VStack>
          </Grid>
          <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
            <VStack gap={2}>
              <Heading level={3}>Kênh bán</Heading>
              {a.byChannel.map((c: any) => <Bar key={c.channel} label={CHANNEL[c.channel] ?? c.channel} value={c.orders} max={maxC} text={`${c.orders} đơn`} />)}
              {si && a.byBranch?.length ? (
                <VStack gap={2}>
                  <Heading level={4}>Theo chi nhánh</Heading>
                  {a.byBranch.map((b: any) => <Bar key={b.addressId ?? "x"} label={b.label} value={b.revenue} max={Math.max(1, ...a.byBranch.map((x: any) => x.revenue))} text={mil(b.revenue)} />)}
                </VStack>
              ) : null}
            </VStack>
            <VStack gap={2}>
              <Heading level={3}>Top sản phẩm</Heading>
              {a.topProducts.slice(0, 6).map((p: any) => <Bar key={p.productId} label={p.name} value={p.amount} max={maxP} text={mil(p.amount)} />)}
            </VStack>
          </Grid>
          {a.usualDay ? (
            <Card variant="muted" padding={3}>
              <VStack gap={1}>
                <HStack gap={2} vAlign="center"><Badge label="Gợi ý" variant="info" /><Text weight="semibold">Chuẩn bị hàng theo thói quen</Text></HStack>
                <Text>Khách hay mua vào {a.usualDay.label}{a.usualHour ? ` quanh ${String(a.usualHour.hour).padStart(2, "0")}:00` : ""}: {a.topProducts.slice(0, 2).map((p: any) => p.name).join(", ") || "xem mục Top sản phẩm"} nên để sẵn trước giờ đó.</Text>
              </VStack>
            </Card>
          ) : null}
          {a.topProducts[0] && a.topProducts[0].profit === undefined ? <Banner status="info" title="Lợi nhuận gộp đang ẩn" description="Bạn chưa có quyền xem giá vốn, nên mục lợi nhuận theo khách không hiển thị." collapsible={false} /> : null}
        </VStack>
      ) : null}
    </VStack>
  );
}
