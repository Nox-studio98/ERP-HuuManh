import type { Page as P } from "../registry";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Table } from "@astryxdesign/core/Table";
import { Search, Store, FileText, Handshake, Wallet, Truck, Scale } from "lucide-react";
import { ShopFrame, Page, Crumbs, MoneyRow, useMobile, s } from "../shop/kit";
import { PRODUCTS, vnd } from "../shop/data";

const wholesale = (price: number) => Math.round((price * 0.92) / 1000) * 1000; // giá sỉ minh hoạ
const QTY: Record<string, number> = { "tao-envy": 10, "cam-my": 20, "xoai-hoa-loc": 15 };

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "green" }) {
  const mobile = useMobile();
  return (
    <Card variant={tone} padding={5}>
      <VStack gap={1}><Text type="supporting" size="sm" color="secondary">{label}</Text><Text type={mobile ? "large" : "display-3"} weight="bold" hasTabularNumbers>{value}</Text>{sub && <Text type="supporting" size="sm" color="secondary">{sub}</Text>}</VStack>
    </Card>
  );
}

function B2b() {
  const mobile = useMobile();
  const total = PRODUCTS.reduce((a, p) => a + (QTY[p.id] ?? 0) * wholesale(p.price), 0);
  const cols: any[] = [
    { key: "n", header: "Mặt hàng", renderCell: (p: any) => <VStack gap={0}><Text weight="semibold">{p.name}</Text><Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{mobile ? `${vnd(wholesale(p.price))} / kg` : p.origin}</Text></VStack> },
    ...(mobile ? [] : [{ key: "g", header: "Giá sỉ", align: "end", renderCell: (p: any) => <Text hasTabularNumbers>{vnd(wholesale(p.price))}</Text> }]),
    { key: "q", header: "Số lượng (kg)", width: mobile ? 120 : 160, renderCell: (p: any) => <NumberInput label={`Số lượng ${p.name}`} isLabelHidden size="sm" value={QTY[p.id] ?? 0} onChange={() => {}} min={0} /> },
    ...(mobile ? [] : [{ key: "t", header: "Thành tiền", align: "end", renderCell: (p: any) => <Text weight="semibold" hasTabularNumbers color={QTY[p.id] ? "primary" : "disabled"}>{vnd((QTY[p.id] ?? 0) * wholesale(p.price))}</Text> }]),
  ];
  return (
    <ShopFrame active="mua-si">
      <Page gap={6}>
        <VStack gap={3}>
          <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Mua sỉ" }]} />
          <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
            <VStack gap={1}><Heading level={1}>Mua sỉ</Heading><Text color="secondary">Giá sỉ, công nợ và đặt nhanh theo bảng dành cho nhà hàng, quán, cửa hàng.</Text></VStack>
            <Badge variant="success" label="Đã liên kết: [TÊN KHÁCH SỈ]" icon={<Icon icon={Handshake} size="xsm" />} />
          </HStack>
        </VStack>
        <VStack gap={3}>
          <Heading level={3}>Công nợ của bạn</Heading>
          <Grid columns={{ minWidth: mobile ? 150 : 200, max: 4 }} gap={mobile ? 3 : 4}>
            <Tile label="Hạn mức" value={vnd(20000000)} />
            <Tile label="Dư nợ hiện tại" value={vnd(6450000)} />
            <Tile label="Còn có thể đặt" value={vnd(13550000)} tone="green" />
            <Tile label="Quá hạn" value={vnd(0)} sub="Không có khoản quá hạn" />
          </Grid>
        </VStack>
        <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="end" gap={3} wrap="wrap"><VStack gap={0}><Heading level={3}>Bảng đặt hàng nhanh theo giá sỉ</Heading><Text type="supporting" size="sm" color="secondary">Nhập số kg cho các mặt hàng cần đặt.</Text></VStack>
              <TextInput label="Tìm mặt hàng" isLabelHidden type="search" placeholder="Tìm mặt hàng…" startIcon={<Icon icon={Search} />} value="" onChange={() => {}} width={mobile ? "100%" : 240} /></HStack>
            <Card padding={3}><Table data={PRODUCTS} idKey="id" columns={cols} density="balanced" /></Card>
          </VStack>
          <VStack gap={0} xstyle={mobile ? undefined : s.sticky}>
            <Card padding={5} elevation="low">
              <VStack gap={4}>
                <Heading level={3}>Đặt hàng sỉ</Heading>
                <Selector label="Địa chỉ giao hàng" value="a1" onChange={() => {}} options={[{ value: "a1", label: "Kho nhà hàng, [ĐỊA CHỈ GIAO]" }, { value: "a2", label: "Chi nhánh 2, [ĐỊA CHỈ GIAO]" }]} />
                <DateInput label="Ngày giao" value="2026-12-01" onChange={() => {}} />
                <TextArea label="Ghi chú" isOptional value="" onChange={() => {}} placeholder="Ví dụ: giao trước 6 giờ sáng" />
                <Divider />
                <VStack gap={2}><MoneyRow label="Tổng tiền hàng" value={vnd(total)} /><MoneyRow label="Thuế GTGT (đã gồm)" value={vnd(Math.round(total * 0.05))} /></VStack>
                <Divider />
                <MoneyRow label="Tổng thanh toán" value={vnd(total)} strong />
                <HStack gap={2} vAlign="start"><Icon icon={Scale} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Hàng cân đúng ký như đơn lẻ. Công nợ được ghi nhận sau khi giao.</Text></HStack>
                <Button label="Đặt hàng sỉ" variant="primary" size="lg" width="100%" icon={<Icon icon={Truck} />} />
              </VStack>
            </Card>
          </VStack>
        </Grid>
      </Page>
    </ShopFrame>
  );
}

function B2bRegister() {
  const mobile = useMobile();
  return (
    <ShopFrame active="mua-si">
      <Page width={960} gap={6}>
        <VStack gap={3}>
          <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Mua sỉ" }]} />
          <Heading level={1}>Đăng ký tài khoản mua sỉ</Heading>
          <Text color="secondary">Dành cho nhà hàng, quán cà phê, cửa hàng. Gửi thông tin để cửa hàng liên kết tài khoản với hồ sơ khách sỉ và áp bảng giá sỉ.</Text>
        </VStack>
        <Grid columns={{ minWidth: 320, max: 2 }} gap={mobile ? 5 : 8} align="start">
          <Card padding={5}>
            <VStack gap={4}>
              <TextInput label="Tên công ty / cửa hàng" value="" onChange={() => {}} isRequired placeholder="Ví dụ: Nhà hàng [TÊN]" />
              <TextInput label="Mã số thuế" value="" onChange={() => {}} isRequired description="8 đến 20 chữ số." />
              <TextArea label="Ghi chú" isOptional value="" onChange={() => {}} placeholder="Loại hình kinh doanh, nhu cầu mỗi tuần…" />
              <Button label="Gửi yêu cầu" variant="primary" size="lg" icon={<Icon icon={FileText} />} />
            </VStack>
          </Card>
          <VStack gap={4}>
            <Banner status="info" title="Yêu cầu của bạn đang chờ cửa hàng duyệt" description="Chúng tôi sẽ liên hệ khi có kết quả. Trạng thái này hiện sau khi bạn gửi yêu cầu." collapsible={false} />
            {[[Wallet, "Bảng giá sỉ và công nợ", "Giá sỉ áp tự động, theo dõi hạn mức và dư nợ ngay trên tài khoản."], [Store, "Đặt nhanh theo bảng", "Nhập số kg theo từng mặt hàng, đặt cả tuần chỉ trong vài phút."], [Truck, "Giao đúng ngày", "Chọn ngày giao, hàng cân đúng ký như đơn lẻ."]].map(([I, t, d]: any) => (
              <HStack key={t} gap={3} vAlign="start"><Card variant="green" padding={2}><Icon icon={I} color="success" /></Card><VStack gap={0.5}><Text weight="semibold">{t}</Text><Text type="supporting" size="sm" color="secondary">{d}</Text></VStack></HStack>
            ))}
          </VStack>
        </Grid>
      </Page>
    </ShopFrame>
  );
}
export const pages_b2b: Record<string, P> = {
  "mua-si": { title: "Mua sỉ: công nợ + bảng đặt nhanh", group: "Mua sỉ", C: B2b },
  "mua-si-dang-ky": { title: "Mua sỉ: đăng ký khách sỉ", group: "Mua sỉ", C: B2bRegister },
};
