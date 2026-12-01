import { useState } from "react";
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
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Banner } from "@astryxdesign/core/Banner";
import { Banknote, QrCode, ShieldCheck, Lock, Scale, Truck, MapPin } from "lucide-react";
import { ShopFrame, Page, Crumbs, MoneyRow, useMobile, s } from "../shop/kit";
import { byId, vnd, kg, est, FREE_SHIP, SHIP_FEE, COD_LIMIT } from "../shop/data";
import { CART } from "./cart";

export const DISTRICTS = ["Ba Đình", "Hoàn Kiếm", "Hai Bà Trưng", "Đống Đa", "Tây Hồ", "Cầu Giấy", "Thanh Xuân", "Hoàng Mai", "Long Biên", "Nam Từ Liêm", "Bắc Từ Liêm", "Hà Đông"];
const DAYS = [["30/11", "Hôm nay"], ["01/12", "Thứ Ba"], ["02/12", "Thứ Tư"], ["03/12", "Thứ Năm"], ["04/12", "Thứ Sáu"]];
const SLOTS: [string, "ok" | "full" | "late"][] = [["08:00 – 10:00", "late"], ["10:00 – 12:00", "late"], ["14:00 – 16:00", "ok"], ["16:00 – 18:00", "ok"], ["18:00 – 20:00", "full"]];

export function OrderMini() {
  const sub = CART.reduce((a, l) => a + est(byId(l.id), l.q), 0);
  const ship = sub >= FREE_SHIP ? 0 : SHIP_FEE;
  return (
    <Card padding={5} elevation="low">
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center"><Heading level={3}>Đơn hàng của bạn</Heading><Link href="#gio-hang" isStandalone>Sửa giỏ</Link></HStack>
        <VStack gap={3}>
          {CART.map((l) => {
            const p = byId(l.id);
            return (
              <HStack key={l.id} hAlign="between" vAlign="start" gap={3}>
                <VStack gap={0}><Text weight="semibold">{p.name}</Text><Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{kg(l.q)} × {vnd(p.price)}</Text></VStack>
                <Text weight="medium" hasTabularNumbers>{vnd(est(p, l.q))}</Text>
              </HStack>
            );
          })}
        </VStack>
        <Divider />
        <VStack gap={2}>
          <MoneyRow label="Tạm tính" value={vnd(sub)} />
          <MoneyRow label="Phí giao hàng (Cầu Giấy)" value={ship === 0 ? "Miễn phí" : vnd(ship)} />
        </VStack>
        <Divider />
        <MoneyRow label="Tổng cộng" value={vnd(sub + ship)} strong />
        <HStack gap={2} vAlign="start"><Icon icon={Scale} size="sm" color="accent" /><Text type="supporting" size="sm" color="secondary">Giá tạm tính, chốt theo cân thực tế. Chênh thì hoàn lại hoặc báo bạn xác nhận trước khi giao.</Text></HStack>
        <VStack gap={2}>
          <Button label={`Đặt hàng · ${vnd(sub + ship)}`} variant="primary" size="lg" width="100%" icon={<Icon icon={Lock} />} href="#cho-chuyen-khoan" />
          <Text type="supporting" size="sm" color="secondary" justify="center">Bằng việc đặt hàng, bạn đồng ý để Rau Huy Hùng liên hệ giao hàng theo thông tin trên.</Text>
        </VStack>
      </VStack>
    </Card>
  );
}

function StepHead({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <HStack gap={3} vAlign="center">
      <Badge variant="success" label={String(n)} />
      <VStack gap={0}><Heading level={3}>{title}</Heading>{sub && <Text type="supporting" size="sm" color="secondary">{sub}</Text>}</VStack>
    </HStack>
  );
}

function Checkout() {
  const mobile = useMobile();
  const [day, setDay] = useState("30/11");
  const [slot, setSlot] = useState("14:00 – 16:00");
  const [pay, setPay] = useState("transfer");
  const [ok, setOk] = useState(true);
  const [dist, setDist] = useState("Cầu Giấy");
  return (
    <ShopFrame bare cart={3}>
      <Page gap={6}>
        <VStack gap={4}>
          <Crumbs items={[{ label: "Giỏ hàng", href: "#gio-hang" }, { label: "Thanh toán" }]} />
          <Heading level={1}>Thanh toán</Heading>
          <Stepper activeStep={1} label="Các bước đặt hàng">
            <Step step={0} label="Giỏ hàng" />
            <Step step={1} label="Thanh toán" />
            <Step step={2} label="Hoàn tất" />
          </Stepper>
        </VStack>
        <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols}>
          <VStack gap={5}>
            <Card padding={5}>
              <VStack gap={4}>
                <StepHead n={1} title="Thông tin nhận hàng" sub="Chúng tôi chỉ dùng để giao đơn này." />
                <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
                  <TextInput label="Họ tên người nhận" value="Nguyễn Thu Hà" onChange={() => {}} isRequired />
                  <TextInput label="Số điện thoại" type="tel" value="0912 345 678" onChange={() => {}} isRequired />
                </Grid>
                <TextInput label="Số nhà, tên đường" value="Số 12, ngõ 34 Trần Thái Tông" onChange={() => {}} isRequired />
                <Grid columns={{ minWidth: 170, max: 3 }} gap={4}>
                  <TextInput label="Phường/xã" value="Dịch Vọng Hậu" onChange={() => {}} isOptional />
                  <Selector label="Quận/huyện" value={dist} onChange={(v) => v && setDist(v)} hasSearch searchPlaceholder="Tìm quận/huyện" isRequired options={DISTRICTS.map((d) => ({ value: d, label: d }))} />
                  <TextInput label="Tỉnh/thành phố" value="Hà Nội" onChange={() => {}} isReadOnly />
                </Grid>
                <TextInput label="Email nhận thông báo" type="email" value="" onChange={() => {}} isOptional description="Chúng tôi gửi xác nhận và cập nhật đơn qua email này." placeholder="ten@email.com" />
                <HStack gap={3} vAlign="start">
                  <Icon icon={MapPin} color="success" />
                  <Text type="supporting" size="sm" color="secondary">Khu vực {dist}: giao trong ngày, phí <Text type="inherit" weight="semibold" hasTabularNumbers>{vnd(SHIP_FEE)}</Text>, miễn phí cho đơn từ <Text type="inherit" weight="semibold" hasTabularNumbers>{vnd(FREE_SHIP)}</Text>.</Text>
                </HStack>
              </VStack>
            </Card>

            <Card padding={5}>
              <VStack gap={4}>
                <StepHead n={2} title="Ngày và giờ giao" sub="Chỉ hiện các khung còn chỗ cho khu vực của bạn." />
                <HStack gap={2} isScrollable paddingBlock={1}>
                  {DAYS.map(([d, w]) => (
                    <SelectableCard key={d} label={`${w} ${d}`} isSelected={day === d} onChange={() => setDay(d)} padding={3} width={96}>
                      <VStack gap={0} hAlign="center" align="center"><Text type="supporting" size="sm" color="secondary">{w}</Text><Text weight="semibold" hasTabularNumbers>{d}</Text></VStack>
                    </SelectableCard>
                  ))}
                </HStack>
                <Grid columns={{ minWidth: 150, max: 3 }} gap={3}>
                  {SLOTS.map(([t, st]) => (
                    <SelectableCard key={t} label={t} isSelected={slot === t && st === "ok"} isDisabled={st !== "ok"} onChange={() => setSlot(t)} padding={3}>
                      <VStack gap={0.5}>
                        <Text weight="semibold" hasTabularNumbers>{t}</Text>
                        <Text type="supporting" size="sm" color="secondary">{st === "ok" ? "Còn chỗ" : st === "full" ? "Hết chỗ" : "Đã quá giờ chốt"}</Text>
                      </VStack>
                    </SelectableCard>
                  ))}
                </Grid>
              </VStack>
            </Card>

            <Card padding={5}>
              <VStack gap={4}>
                <StepHead n={3} title="Thanh toán" />
                <RadioList label="Hình thức thanh toán" isLabelHidden value={pay} onChange={setPay}>
                  <RadioListItem value="transfer" startContent={<Icon icon={QrCode} />} label="Chuyển khoản ngân hàng (VietQR)" description="Quét mã QR sau khi đặt hàng. Đơn được xác nhận tự động trong vài giây." endContent={<Badge variant="success" label="Khuyên dùng" />} />
                  <RadioListItem value="cod" startContent={<Icon icon={Banknote} />} label="Thanh toán khi nhận hàng (COD)" description={`Trả tiền mặt cho nhân viên giao hàng. Áp dụng cho đơn đến ${vnd(COD_LIMIT)}.`} />
                </RadioList>
                <TextArea label="Ghi chú cho cửa hàng" isOptional value="" onChange={() => {}} placeholder="Ví dụ: chọn trái chín vừa, gọi trước khi giao…" />
              </VStack>
            </Card>

            <VStack gap={3}>
              <CheckboxInput label="Tôi đồng ý để Rau Huy Hùng xử lý họ tên, số điện thoại và địa chỉ nhằm giao hàng theo Chính sách bảo mật (Nghị định 13/2023/NĐ-CP)." value={ok} onChange={setOk} />
              <Card variant="muted" padding={3}>
                <HStack gap={3} vAlign="center"><Icon icon={ShieldCheck} color="success" /><VStack gap={0}><Text weight="semibold">Đã xác minh bạn là người thật</Text><Text type="supporting" size="sm" color="secondary">Bảo vệ bởi Cloudflare Turnstile, không cần giải đố.</Text></VStack></HStack>
              </Card>
            </VStack>
          </VStack>
          <VStack gap={0} xstyle={mobile ? undefined : s.sticky}><OrderMini /></VStack>
        </Grid>
      </Page>
    </ShopFrame>
  );
}
export const pages_checkout: Record<string, P> = { "thanh-toan": { title: "Thanh toán (các bước)", group: "Mua sắm", C: Checkout } };
