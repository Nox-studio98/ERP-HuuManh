// Tab Phân tích (màn 12): dùng cho khách lẻ và khách sỉ.
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Banner } from "@astryxdesign/core/Banner";
import { Grid } from "@astryxdesign/core/Grid";
import { Badge } from "@astryxdesign/core/Badge";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { BarChart3 } from "lucide-react";
import { MONTHS, TOP_HANG, THU } from "./data";
import { Bar, vnd } from "./kit";

export function PhanTich({ si = false, empty = false }: { si?: boolean; empty?: boolean }) {
  const [range, setRange] = useState("3m");
  const [branch, setBranch] = useState("all");
  if (empty)
    return <EmptyState icon={<Icon icon={BarChart3} size="lg" />} title="Chưa đủ dữ liệu để phân tích" description="Khách cần có ít nhất 3 đơn hoàn tất. Hiện mới có 1 đơn." />;
  const maxM = Math.max(...MONTHS.map((x) => x.v));
  const maxT = Math.max(...THU.map((x) => x.v));
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="center">
        <SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange} size="sm">
          <SegmentedControlItem value="30d" label="30 ngày" />
          <SegmentedControlItem value="3m" label="3 tháng" />
          <SegmentedControlItem value="12m" label="12 tháng" />
        </SegmentedControl>
        {si ? (
          <SegmentedControl label="Chi nhánh giao" value={branch} onChange={setBranch} size="sm">
            <SegmentedControlItem value="all" label="Mọi chi nhánh" />
            <SegmentedControlItem value="1" label="CN01" />
            <SegmentedControlItem value="2" label="CN02" />
            <SegmentedControlItem value="3" label="CN03" />
          </SegmentedControl>
        ) : null}
      </HStack>
      <Grid columns={{ minWidth: 170, max: 4 }} gap={3}>
        <MetadataList columns={1} label={{ position: "top" }}>
          <MetadataListItem label="Khách từ">{si ? "09/2025 (14 tháng)" : "03/2025 (20 tháng)"}</MetadataListItem>
        </MetadataList>
        <MetadataList columns={1} label={{ position: "top" }}>
          <MetadataListItem label="Mua lần cuối">{si ? "28/11/2026 (2 ngày trước)" : "29/11/2026 (1 ngày trước)"}</MetadataListItem>
        </MetadataList>
        <MetadataList columns={1} label={{ position: "top" }}>
          <MetadataListItem label="Tổng mua / trả hàng">{si ? `${vnd(148620000)} / ${vnd(1240000)}` : `${vnd(18640000)} / ${vnd(538000)}`}</MetadataListItem>
        </MetadataList>
        <MetadataList columns={1} label={{ position: "top" }}>
          <MetadataListItem label="Tỷ lệ trả hàng">{si ? "0,8%" : "2,9%"}</MetadataListItem>
        </MetadataList>
      </Grid>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
        <VStack gap={2}>
          <Heading level={3}>Mua theo tháng</Heading>
          {MONTHS.map((m) => <Bar key={m.m} label={m.m} value={m.v} max={maxM} text={`${(m.v / 1000000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`} />)}
        </VStack>
        <VStack gap={2}>
          <Heading level={3}>Thường mua vào</Heading>
          {THU.map((t) => <Bar key={t.d} label={t.d} value={t.v} max={maxT} text={`${t.v} đơn`} />)}
          <Text type="supporting" color="secondary">Khung giờ hay mua: 17:00 đến 19:00 ({si ? "giao sáng, chốt đơn chiều hôm trước" : "sau giờ làm"}).</Text>
        </VStack>
      </Grid>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
        <VStack gap={2}>
          <Heading level={3}>Kênh bán</Heading>
          {(si
            ? [["Đơn sỉ", 62, "62 đơn"], ["Gọi điện / Zalo", 9, "9 đơn"]]
            : [["Tại quầy", 31, "31 đơn"], ["Website", 7, "7 đơn"]]
          ).map(([l, v, t]) => <Bar key={String(l)} label={String(l)} value={Number(v)} max={70} text={String(t)} />)}
        </VStack>
        <VStack gap={2}>
          <Heading level={3}>Top sản phẩm</Heading>
          {TOP_HANG.slice(0, 5).map((p) => <Bar key={p.name} label={p.name} value={p.v} max={TOP_HANG[0].v} text={`${(p.v / 1000000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`} />)}
        </VStack>
      </Grid>
      <Card variant="muted" padding={3}>
        <VStack gap={1}>
          <HStack gap={2} vAlign="center"><Badge label="Gợi ý" variant="info" /><Text weight="semibold">Chuẩn bị hàng theo thói quen</Text></HStack>
          <Text>{si ? "Khách thường chốt đơn chiều thứ Sáu để giao sáng thứ Bảy: chuẩn bị Sầu riêng Ri6 và Cherry Mỹ trước 17:00." : "Khách hay ghé chiều thứ Bảy: để dành Táo Envy NZ và Cherry Mỹ loại đẹp."}</Text>
        </VStack>
      </Card>
      <Banner status="info" title="Lợi nhuận gộp đang ẩn" description="Bạn chưa có quyền xem giá vốn (prices.view_cost), nên mục lợi nhuận theo khách không hiển thị." collapsible={false} />
    </VStack>
  );
}
