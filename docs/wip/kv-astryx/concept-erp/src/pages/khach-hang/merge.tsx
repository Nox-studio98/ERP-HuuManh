// Màn 11: gộp khách trùng (chỉ khách lẻ; không gộp lẻ với sỉ).
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { TextArea } from "@astryxdesign/core/TextArea";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Item } from "@astryxdesign/core/Item";
import { List } from "@astryxdesign/core/List";
import { Card } from "@astryxdesign/core/Card";
import { LayoutPanel } from "@astryxdesign/core/Layout";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ArrowLeftRight, Merge, CheckCircle2, Copy } from "lucide-react";
import { DUP } from "./data";
import { Page, PageTitle, vnd, useCompact } from "./kit";

type Side = (typeof DUP)[number]["a"];

function Profile({ title, tone, p }: { title: string; tone: "keep" | "stop"; p: Side }) {
  return (
    <Card variant={tone === "keep" ? "muted" : "default"} padding={3}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" justify="between"><Heading level={4}>{title}</Heading><Badge label={tone === "keep" ? "Giữ lại" : "Sẽ ngừng"} variant={tone === "keep" ? "success" : "warning"} /></HStack>
        <VStack gap={0}><Text weight="semibold">{p.name}</Text><Text type="supporting">{p.code}</Text></VStack>
        <MetadataList columns={1} label={{ width: 110 }}>
          <MetadataListItem label="Điện thoại">{p.phone}</MetadataListItem>
          <MetadataListItem label="Số đơn">{p.orders}</MetadataListItem>
          <MetadataListItem label="Điểm">{p.points}</MetadataListItem>
          <MetadataListItem label="Tổng bán">{vnd(p.sales)}</MetadataListItem>
          <MetadataListItem label="Công nợ">{vnd(p.debt)}</MetadataListItem>
          <MetadataListItem label="Tham gia">{p.since}</MetadataListItem>
          <MetadataListItem label="Tài khoản web">{p.web}</MetadataListItem>
        </MetadataList>
      </VStack>
    </Card>
  );
}

export function GopTrung({ empty = false, initialIndex = 0, swapped = false }: { empty?: boolean; initialIndex?: number; swapped?: boolean }) {
  const compact = useCompact();
  const [i, setI] = useState(initialIndex);
  const [swap, setSwap] = useState(swapped);
  const [why, setWhy] = useState("Cùng một khách, đăng ký website bằng tên không dấu");
  const d = DUP[i];
  const keep = swap ? d.b : d.a;
  const stop = swap ? d.a : d.b;
  const blocked = stop.debt > 0;
  const list = (
    <VStack gap={2} padding={compact ? 0 : 4}>
      <Heading level={3}>Cặp nghi trùng ({DUP.length})</Heading>
      <List hasDividers edge="bleed">
        {DUP.map((x, n) => <Item key={x.id} label={`${x.a.name} và ${x.b.name}`} description={`${x.why} · ${x.a.phone}`} isSelected={n === i} onClick={() => { setI(n); setSwap(false); }} />)}
      </List>
      <Text type="supporting">Chỉ gộp được khách lẻ với khách lẻ. Chủ quán sỉ mua lẻ lấy điểm: dùng liên kết, không gộp hồ sơ.</Text>
    </VStack>
  );
  return (
    <Page start={compact || empty ? undefined : <LayoutPanel hasDivider padding={0} width={300} label="Cặp nghi trùng">{list}</LayoutPanel>}
      header={<PageTitle title="Gộp khách trùng" dep="/retail-customers/:id/merge · MỚI: phát hiện trùng theo SĐT, so sánh hai hồ sơ trước khi gộp"
      actions={<Button label="Quét lại" size="sm" icon={<Icon icon={Copy} />} />} />}>
      {empty ? <EmptyState icon={<Icon icon={CheckCircle2} size="lg" />} title="Không phát hiện khách trùng" description="Mọi số điện thoại khách lẻ đang hoạt động đều khác nhau. Quét lại sau khi nhập file." /> : (
        <VStack gap={4}>
          {compact ? list : null}
          <Grid columns={{ minWidth: 300, max: 2 }} gap={3}>
            <Profile title="Hồ sơ giữ lại" tone="keep" p={keep} />
            <Profile title="Hồ sơ sẽ ngừng" tone="stop" p={stop} />
          </Grid>
          <HStack><Button label="Đổi bên giữ lại" size="sm" icon={<Icon icon={ArrowLeftRight} />} onClick={() => setSwap(!swap)} /></HStack>
          <Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
            <VStack gap={3}>
              <Heading level={3}>Sau khi gộp</Heading>
              <MetadataList columns={1} label={{ width: 120 }}>
                <MetadataListItem label="Số đơn">{keep.orders + stop.orders}</MetadataListItem>
                <MetadataListItem label="Điểm">{keep.points + stop.points}</MetadataListItem>
                <MetadataListItem label="Tổng bán">{vnd(keep.sales + stop.sales)}</MetadataListItem>
                <MetadataListItem label="Công nợ">{vnd(keep.debt + stop.debt)}</MetadataListItem>
              </MetadataList>
            </VStack>
            <VStack gap={3}>
              {blocked ? <Banner status="error" title={`Không gộp được: ${stop.code} còn nợ ${vnd(stop.debt)}`} description="Thu hoặc điều chỉnh nợ trước, hoặc đổi bên giữ lại sang hồ sơ đang có nợ." collapsible={false} /> : <Banner status="warning" title="Hồ sơ ngừng sẽ chuyển sang khách đã gộp" description="Đơn, sổ điểm và tài khoản web chuyển sang hồ sơ giữ lại; hồ sơ cũ giữ lịch sử, không xoá. Thao tác ghi nhật ký và không hoàn tác." collapsible={false} />}
              <TextArea label="Lý do gộp" isRequired rows={2} value={why} onChange={setWhy} />
              <Button label="Gộp hai hồ sơ" variant="primary" icon={<Icon icon={Merge} />} isDisabled={blocked || !why} />
            </VStack>
          </Grid>
        </VStack>
      )}
    </Page>
  );
}
