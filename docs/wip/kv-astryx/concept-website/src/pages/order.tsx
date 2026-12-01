import type { Page as P } from "../registry";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { Link } from "@astryxdesign/core/Link";
import { Banner } from "@astryxdesign/core/Banner";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Table } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Switch } from "@astryxdesign/core/Switch";
import { Spinner } from "@astryxdesign/core/Spinner";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { Copy, QrCode, Clock, ShieldAlert, Bell, Scale, ReceiptText } from "lucide-react";
import { ShopFrame, Page, Crumbs, MoneyRow, useMobile, s } from "../shop/kit";
import { byId, vnd, kg, est, FREE_SHIP, SHIP_FEE } from "../shop/data";
import { CART } from "./cart";

const CODE = "HM2611-0042";
const SUB = CART.reduce((a, l) => a + est(byId(l.id), l.q), 0);
const TOTAL = SUB + (SUB >= FREE_SHIP ? 0 : SHIP_FEE);
// Cân thực tế mẫu (milli kg) cho đơn đã cân
const ACTUAL: Record<string, number> = { "tao-envy": 1060, "cherry-my": 500, "xoai-hoa-loc": 1000 };

/* ---------- Chờ chuyển khoản VietQR ---------- */
function CopyRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3}>
      <VStack gap={0}>
        <Text type="supporting" size="sm" color="secondary">{label}</Text>
        <Text type={strong ? "large" : "body"} weight={strong ? "bold" : "semibold"} hasTabularNumbers>{value}</Text>
      </VStack>
      <Button label={`Sao chép ${label.toLowerCase()}`} variant="ghost" size="sm" isIconOnly icon={<Icon icon={Copy} />} tooltip="Sao chép" />
    </HStack>
  );
}

function PayQr() {
  const mobile = useMobile();
  return (
    <ShopFrame bare cart={0}>
      <Page width={960} gap={6}>
        <VStack gap={4}>
          <Crumbs items={[{ label: "Giỏ hàng", href: "#gio-hang" }, { label: "Thanh toán", href: "#thanh-toan" }, { label: "Chuyển khoản" }]} />
          <Heading level={1}>Chuyển khoản để hoàn tất đơn</Heading>
          <Stepper activeStep={1} label="Tiến trình đơn hàng">
            <Step step={0} label="Đặt hàng" />
            <Step step={1} label="Chuyển khoản" />
            <Step step={2} label="Cửa hàng xác nhận" />
            <Step step={3} label="Giao hàng" />
          </Stepper>
        </VStack>
        <Grid columns={{ minWidth: 320, max: 2 }} gap={mobile ? 5 : 8} align="start">
          <Card padding={5} elevation="low">
            <VStack gap={4} hAlign="center" align="center">
              <HStack gap={2} vAlign="center"><Icon icon={QrCode} color="accent" /><Text weight="semibold">VietQR · napas 24/7</Text></HStack>
              <VStack maxWidth={280} width="100%"><Card variant="muted" padding={0}><AspectRatio ratio={1}><Center width="100%" height="100%"><VStack gap={2} hAlign="center" align="center"><Icon icon={QrCode} color="secondary" xstyle={s.qr} /><Text type="supporting" size="2xs" color="secondary">Mã QR minh hoạ</Text></VStack></Center></AspectRatio></Card></VStack>
              <Text type="supporting" size="sm" color="secondary" justify="center" textWrap="balance">Mở ứng dụng ngân hàng, chọn quét mã và kiểm tra lại số tiền trước khi xác nhận.</Text>
            </VStack>
          </Card>
          <VStack gap={4}>
            <Card padding={5}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}><Heading level={3}>Thông tin chuyển khoản</Heading><Badge variant="warning" label="Chờ thanh toán" icon={<Icon icon={Clock} size="xsm" />} /></HStack>
                <CopyRow label="Ngân hàng" value="[TÊN NGÂN HÀNG]" />
                <Divider />
                <CopyRow label="Số tài khoản" value="[SỐ TÀI KHOẢN]" />
                <Divider />
                <CopyRow label="Chủ tài khoản" value="[TÊN CHỦ TÀI KHOẢN]" />
                <Divider />
                <CopyRow label="Số tiền" value={vnd(TOTAL)} strong />
                <Divider />
                <CopyRow label="Nội dung" value={CODE} strong />
              </VStack>
            </Card>
            <Card variant="muted" padding={4}>
              <HStack gap={3} vAlign="center"><Spinner size="md" aria-label="Đang chờ tiền về" /><VStack gap={0}><Text weight="semibold">Đang chờ tiền về</Text><Text type="supporting" size="sm" color="secondary">Trang tự cập nhật khi nhận được. Đơn được giữ trong <Text type="inherit" weight="semibold" hasTabularNumbers>14:32</Text> phút.</Text></VStack></HStack>
            </Card>
          </VStack>
        </Grid>
        <Banner status="warning" title="Giữ nguyên nội dung và chuyển đúng số tiền" description="Đơn được xác nhận tự động trong vài giây. Chuyển sai số tiền thì cửa hàng phải xử lý thủ công." collapsible={false} />
        <HStack gap={3} wrap="wrap">
          <Button label="Xem đơn hàng" variant="secondary" href="#theo-doi-don" />
          <Button label="Đổi sang thanh toán khi nhận hàng" variant="ghost" />
        </HStack>
      </Page>
    </ShopFrame>
  );
}

/* ---------- Đơn hàng: đặt thành công / theo dõi / chi tiết trong tài khoản ---------- */
type Mode = "success" | "weigh" | "done";
export function OrderView({ mode, embedded = false }: { mode: Mode; embedded?: boolean }) {
  const mobile = useMobile();
  const weighed = mode !== "success";
  const actualTotal = CART.reduce((a, l) => a + est(byId(l.id), ACTUAL[l.id]), 0) + 0;
  const stepIdx = mode === "success" ? 1 : mode === "weigh" ? 2 : 4;
  const rows = CART.map((l) => ({ id: l.id, l }));
  const body = (
    <VStack gap={6}>
      {mode === "success" && (
        <Banner status="success" title="Đặt hàng thành công!" description={`Cảm ơn bạn. Mã đơn của bạn là ${CODE}. Cửa hàng sẽ xác nhận và giao đúng khung giờ bạn chọn.`} collapsible={false}
          endContent={<Button label="Tiếp tục mua sắm" variant="secondary" href="#danh-muc" />} />
      )}
      {mode === "weigh" && (
        <Banner status="warning" title="Cần bạn xác nhận khối lượng thực tế" collapsible={false}
          description={`Sau khi cân, khối lượng chênh lệch so với đơn đặt. Tổng tiền mới là ${vnd(actualTotal + (actualTotal >= FREE_SHIP ? 0 : SHIP_FEE))}.`}
          endContent={<HStack gap={2} wrap="wrap"><Button label="Đồng ý, giao hàng" variant="primary" /><Button label="Không đồng ý, huỷ đơn" variant="secondary" /></HStack>} />
      )}
      <HStack hAlign="between" vAlign="start" gap={4} wrap="wrap">
        <VStack gap={1}>
          <HStack gap={3} vAlign="center" wrap="wrap"><Heading level={1}>Đơn {CODE}</Heading>
            <Badge variant={mode === "done" ? "success" : mode === "weigh" ? "warning" : "info"} label={mode === "done" ? "Đã giao" : mode === "weigh" ? "Chờ bạn xác nhận cân" : "Chờ cửa hàng xác nhận"} /></HStack>
          <Text color="secondary">Đặt lúc 09:42, 30/11/2026 · Giao 14:00 – 16:00, hôm nay</Text>
        </VStack>
        <HStack gap={2}><Button label="In đơn" variant="secondary" icon={<Icon icon={ReceiptText} />} /><Button label="Mua lại đơn này" variant="secondary" href="#gio-hang" /></HStack>
      </HStack>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
        <VStack gap={5}>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={3}>Tiến trình đơn hàng</Heading>
              <Stepper activeStep={stepIdx} orientation="vertical" label="Tiến trình đơn hàng">
                <Step step={0} label="Đặt hàng" description="09:42, 30/11" />
                <Step step={1} label="Cửa hàng xác nhận" description={mode === "success" ? "Chúng tôi sẽ xác nhận trong ít phút" : "09:58, 30/11"} />
                <Step step={2} label="Cân và đóng gói" description={weighed ? "10:40, 30/11 · Khối lượng thực tế đã ghi nhận" : "Cân lại từng loại trước khi đóng gói"} />
                <Step step={3} label="Đang giao" description={mode === "done" ? "14:05, 30/11" : "Theo khung giờ 14:00 – 16:00"} />
                <Step step={4} label="Đã giao" description={mode === "done" ? "14:38, 30/11" : undefined} />
              </Stepper>
            </VStack>
          </Card>
          <Card padding={5}>
            <VStack gap={3}>
              <Heading level={3}>Sản phẩm</Heading>
              {mobile ? (
                <VStack gap={3}>
                  {rows.map((r, i) => (
                    <VStack key={r.id} gap={3}>
                      {i > 0 && <Divider />}
                      <HStack hAlign="between" vAlign="start" gap={3}>
                        <VStack gap={0.5}>
                          <Text weight="semibold">{byId(r.id).name}</Text>
                          <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{weighed ? `Đặt ${kg(r.l.q)} · cân thực tế ${kg(ACTUAL[r.id])}` : `${kg(r.l.q)} × ${vnd(byId(r.id).price)}`}</Text>
                        </VStack>
                        <Text weight="semibold" hasTabularNumbers>{vnd(est(byId(r.id), weighed ? ACTUAL[r.id] : r.l.q))}</Text>
                      </HStack>
                    </VStack>
                  ))}
                </VStack>
              ) : (
              <Table
                data={rows} idKey="id" density="balanced"
                columns={[
                  { key: "n", header: "Mặt hàng", renderCell: (r: any) => <VStack gap={0}><Text weight="semibold">{byId(r.id).name}</Text><Text type="supporting" size="sm" color="secondary">{byId(r.id).origin}</Text></VStack> },
                  { key: "q", header: "Đặt", align: "end", renderCell: (r: any) => <Text hasTabularNumbers>{kg(r.l.q)}</Text> },
                  ...(weighed ? [{ key: "a", header: "Cân thực tế", align: "end" as const, renderCell: (r: any) => <Text hasTabularNumbers weight={ACTUAL[r.id] !== r.l.q ? "semibold" : "normal"}>{kg(ACTUAL[r.id])}</Text> }] : [{ key: "p", header: "Giá / kg", align: "end" as const, renderCell: (r: any) => <Text hasTabularNumbers color="secondary">{vnd(byId(r.id).price)}</Text> }]),
                  { key: "t", header: weighed ? "Thành tiền" : "Tạm tính", align: "end", renderCell: (r: any) => <Text weight="semibold" hasTabularNumbers>{vnd(est(byId(r.id), weighed ? ACTUAL[r.id] : r.l.q))}</Text> },
                ] as any}
              />
              )}
              {weighed && <HStack gap={2} vAlign="start"><Icon icon={Scale} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Tổng tiền đã chốt theo cân thực tế. Phần chênh nhỏ được tính theo giá niêm yết.</Text></HStack>}
            </VStack>
          </Card>
        </VStack>
        <VStack gap={5}>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={3}>Giao hàng</Heading>
              <MetadataList columns="single" label={{ position: "top" }}>
                <MetadataListItem label="Người nhận">Nguyễn Thu Hà · 0912 345 678</MetadataListItem>
                <MetadataListItem label="Địa chỉ">Số 12, ngõ 34 Trần Thái Tông, Dịch Vọng Hậu, Cầu Giấy, Hà Nội</MetadataListItem>
                <MetadataListItem label="Thời gian giao">14:00 – 16:00, hôm nay 30/11</MetadataListItem>
                <MetadataListItem label="Thanh toán">Chuyển khoản (VietQR) · <Text type="inherit" weight="semibold">{weighed ? "Đã thanh toán" : "Chờ thanh toán"}</Text></MetadataListItem>
              </MetadataList>
              <Divider />
              <VStack gap={2}>
                <MoneyRow label="Tạm tính" value={vnd(weighed ? actualTotal : SUB)} />
                <MoneyRow label="Phí giao hàng" value={(weighed ? actualTotal : SUB) >= FREE_SHIP ? "Miễn phí" : vnd(SHIP_FEE)} />
                <Divider />
                <MoneyRow label="Tổng cộng" value={vnd((weighed ? actualTotal : SUB) + ((weighed ? actualTotal : SUB) >= FREE_SHIP ? 0 : SHIP_FEE))} strong />
              </VStack>
            </VStack>
          </Card>
          <Card variant="muted" padding={4}>
            <HStack gap={3} vAlign="start"><Icon icon={Bell} color="accent" /><VStack gap={2}><Text weight="semibold">Nhận thông báo khi đơn đổi trạng thái</Text><Text type="supporting" size="sm" color="secondary">Biết ngay khi đơn được xác nhận, đang giao hoặc cần bạn chốt cân nặng.</Text><Switch label="Bật thông báo" value={false} onChange={() => {}} /></VStack></HStack>
          </Card>
          {mode === "success" && <Text type="supporting" size="sm" color="secondary">Lưu lại đường dẫn này để theo dõi đơn (cần 4 số cuối điện thoại người nhận).</Text>}
        </VStack>
      </Grid>
    </VStack>
  );
  if (embedded) return body;
  return (
    <ShopFrame cart={0}>
      <Page gap={6}>
        <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: mode === "success" ? "Đặt hàng thành công" : "Theo dõi đơn" }]} />
        {body}
      </Page>
    </ShopFrame>
  );
}

export const pages_order: Record<string, P> = {
  "cho-chuyen-khoan": { title: "Chờ chuyển khoản VietQR", group: "Mua sắm", C: PayQr },
  "dat-hang-thanh-cong": { title: "Đặt thành công", group: "Mua sắm", C: () => <OrderView mode="success" /> },
  "theo-doi-don": { title: "Theo dõi đơn (chờ xác nhận cân)", group: "Mua sắm", C: () => <OrderView mode="weigh" /> },
};
