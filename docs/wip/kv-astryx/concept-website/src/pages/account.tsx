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
import { Avatar } from "@astryxdesign/core/Avatar";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Item } from "@astryxdesign/core/Item";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table } from "@astryxdesign/core/Table";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { ChevronRight, ShieldCheck, ArrowRight, Plus, MapPin, Gift, Package, Leaf, Truck, Scale, Clock, RotateCcw } from "lucide-react";
import { ShopFrame, Page, Crumbs, PromiseStrip, useMobile, s } from "../shop/kit";
import { vnd } from "../shop/data";
import { OrderView } from "./order";

/* ---------- Đăng nhập / đăng ký (tách đôi: biểu mẫu + tấm thương hiệu) ---------- */
function Turnstile() {
  return (
    <Card variant="muted" padding={3}>
      <HStack gap={3} vAlign="center"><Icon icon={ShieldCheck} color="success" /><VStack gap={0}><Text weight="semibold">Đã xác minh bạn là người thật</Text><Text type="supporting" size="sm" color="secondary">Bảo vệ bởi Cloudflare Turnstile.</Text></VStack></HStack>
    </Card>
  );
}
function BrandPanel() {
  return (
    <Card padding={8} xstyle={s.hero}>
      <VStack gap={6}>
        <img src="./logo-light.webp" width={72} height={72} alt="" />
        <VStack gap={2}>
          <Heading level={2} type="display-3" color="inherit">Trái cây tươi, chọn kỹ từng ký</Heading>
          <Text color="inherit" xstyle={s.onAccentSoft}>Tài khoản giúp bạn theo dõi đơn, lưu địa chỉ giao hàng và tích điểm cho mỗi đơn.</Text>
        </VStack>
        <VStack gap={3}>
          {[[Scale, "Cân đúng ký, thiếu hoàn chênh"], [Truck, "Giao trong ngày tại Hà Nội"], [RotateCcw, "Đổi trả trong 24 giờ"], [Gift, "Tích điểm cho mỗi đơn hàng"]].map(([I, t]: any) => (
            <HStack key={t} gap={3} vAlign="center"><Icon icon={I} color="inherit" /><Text color="inherit">{t}</Text></HStack>
          ))}
        </VStack>
      </VStack>
    </Card>
  );
}
function Auth({ register = false }: { register?: boolean }) {
  const mobile = useMobile();
  return (
    <ShopFrame bare cart={0}>
      <Page width={1100} gap={6}>
        <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} align="center">
          <VStack gap={5}>
            <VStack gap={1}>
              <Heading level={1}>{register ? "Tạo tài khoản" : "Đăng nhập"}</Heading>
              <Text color="secondary">{register ? "Chỉ mất một phút. Bạn có thể đặt hàng ngay sau đó." : "Chào mừng bạn quay lại. Đăng nhập để xem đơn và đặt nhanh hơn."}</Text>
            </VStack>
            <VStack gap={4}>
              {register && <TextInput label="Họ và tên" value="" onChange={() => {}} isRequired placeholder="Nguyễn Thu Hà" />}
              <TextInput label="Email" type="email" value="thu.ha@email.com" onChange={() => {}} isRequired />
              {register && <TextInput label="Số điện thoại" type="tel" value="" onChange={() => {}} isRequired placeholder="0912 345 678" description="Để cửa hàng gọi khi giao hàng." />}
              <TextInput label="Mật khẩu" type="password" value="" onChange={() => {}} isRequired description={register ? "Ít nhất 8 ký tự." : undefined} />
              {!register && <HStack hAlign="end"><Link href="#dang-nhap" isStandalone>Quên mật khẩu?</Link></HStack>}
              {register && <CheckboxInput label="Tôi đồng ý để Rau Huy Hùng xử lý dữ liệu cá nhân của tôi theo Chính sách bảo mật (Nghị định 13/2023/NĐ-CP)." value={true} onChange={() => {}} />}
              <Turnstile />
              <Button label={register ? "Tạo tài khoản" : "Đăng nhập"} variant="primary" size="lg" width="100%" href="#tai-khoan" />
            </VStack>
            <Divider />
            <Text color="secondary">{register ? "Đã có tài khoản? " : "Chưa có tài khoản? "}<Link href={register ? "#dang-nhap" : "#dang-ky"}>{register ? "Đăng nhập" : "Đăng ký"}</Link></Text>
          </VStack>
          {!mobile && <BrandPanel />}
        </Grid>
      </Page>
    </ShopFrame>
  );
}

/* ---------- Tài khoản ---------- */
type Tab = "don" | "dia-chi" | "diem" | "thong-tin";
function Account({ tab, children, crumb }: { tab: Tab; children: React.ReactNode; crumb?: { label: string; href?: string }[] }) {
  return (
    <ShopFrame cart={0}>
      <Page gap={6}>
        <Crumbs items={crumb ?? [{ label: "Trang chủ", href: "#trang-chu" }, { label: "Tài khoản" }]} />
        <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
          <HStack gap={4} vAlign="center">
            <Avatar name="Nguyễn Thu Hà" size={72} />
            <VStack gap={0.5}><Heading level={1}>Xin chào, Thu Hà</Heading><Text color="secondary">thu.ha@email.com · 0912 345 678</Text></VStack>
          </HStack>
          <Button label="Đăng xuất" variant="secondary" />
        </HStack>
        <TabList value={tab} onChange={() => {}} hasDivider>
          <Tab value="don" label="Đơn của tôi" href="#tai-khoan" />
          <Tab value="dia-chi" label="Sổ địa chỉ" href="#tai-khoan-dia-chi" />
          <Tab value="diem" label="Điểm thưởng" href="#tai-khoan-diem" />
          <Tab value="thong-tin" label="Thông tin" href="#tai-khoan" />
        </TabList>
        {children}
      </Page>
    </ShopFrame>
  );
}

const ORDERS = [
  { code: "HM2611-0042", date: "30/11/2026", lines: 3, pay: "Chuyển khoản", total: 498240, st: "Chờ bạn xác nhận cân", v: "warning" as const, href: "#tai-khoan-don" },
  { code: "HM2611-0031", date: "27/11/2026", lines: 2, pay: "COD", total: 312000, st: "Đã giao", v: "success" as const, href: "#tai-khoan-don" },
  { code: "HM2611-0017", date: "22/11/2026", lines: 4, pay: "Chuyển khoản", total: 745500, st: "Đã giao", v: "success" as const, href: "#tai-khoan-don" },
  { code: "HM2610-0094", date: "14/11/2026", lines: 1, pay: "COD", total: 154000, st: "Đã huỷ", v: "neutral" as const, href: "#tai-khoan-don" },
];
function Orders() {
  const mobile = useMobile();
  return (
    <Account tab="don">
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center"><Heading level={2}>Đơn của tôi</Heading><Text color="secondary">{ORDERS.length} đơn gần đây</Text></HStack>
        <Card padding={0}>
          <VStack gap={0}>
            {ORDERS.map((o, i) => (
              <VStack key={o.code} gap={0}>
                {i > 0 && <Divider />}
                <Item
                  href={o.href}
                  density="spacious"
                  startContent={<Card variant="green" padding={2}><Icon icon={Package} color="success" /></Card>}
                  label={<Text weight="semibold">{o.code}</Text>}
                  description={mobile ? `${o.date} · ${o.lines} mặt hàng` : `${o.date} · ${o.lines} mặt hàng · ${o.pay}`}
                  endContent={
                    <HStack gap={4} vAlign="center">
                      {mobile ? (
                        <VStack gap={1} hAlign="end" align="end"><Text weight="bold" hasTabularNumbers>{vnd(o.total)}</Text><Badge variant={o.v} label={o.st} /></VStack>
                      ) : (
                        <><Badge variant={o.v} label={o.st} /><Text weight="bold" hasTabularNumbers>{vnd(o.total)}</Text></>
                      )}
                      <Icon icon={ChevronRight} color="secondary" />
                    </HStack>
                  }
                />
              </VStack>
            ))}
          </VStack>
        </Card>
        <HStack gap={3} wrap="wrap"><Button label="Mua lại đơn gần nhất" variant="secondary" href="#gio-hang" icon={<Icon icon={Clock} />} /><Button label="Tra cứu đơn khác" variant="ghost" /></HStack>
      </VStack>
    </Account>
  );
}
function OrderDetail() {
  return (
    <Account tab="don" crumb={[{ label: "Tài khoản", href: "#tai-khoan" }, { label: "Đơn của tôi", href: "#tai-khoan" }, { label: "HM2611-0031" }]}>
      <OrderView mode="done" embedded />
    </Account>
  );
}
function Addresses() {
  const list = [
    { n: "Nguyễn Thu Hà", ph: "0912 345 678", a: "Số 12, ngõ 34 Trần Thái Tông, Dịch Vọng Hậu, Cầu Giấy, Hà Nội", d: true, tag: "Nhà riêng" },
    { n: "Nguyễn Thu Hà", ph: "0912 345 678", a: "Tầng 5, 18 Tôn Thất Thuyết, Mỹ Đình 2, Nam Từ Liêm, Hà Nội", d: false, tag: "Văn phòng" },
  ];
  return (
    <Account tab="dia-chi">
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center"><Heading level={2}>Sổ địa chỉ</Heading><Button label="Thêm địa chỉ" variant="primary" icon={<Icon icon={Plus} />} /></HStack>
        <Grid columns={{ minWidth: 320, max: 2 }} gap={4}>
          {list.map((x) => (
            <Card key={x.tag} padding={5}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center"><HStack gap={2} vAlign="center"><Icon icon={MapPin} color="accent" /><Text weight="semibold">{x.tag}</Text></HStack>{x.d && <Badge variant="success" label="Mặc định" />}</HStack>
                <VStack gap={0.5}><Text weight="semibold">{x.n} · <Text type="inherit" hasTabularNumbers>{x.ph}</Text></Text><Text color="secondary">{x.a}</Text></VStack>
                <HStack gap={2} wrap="wrap"><Button label="Sửa" variant="secondary" size="sm" /><Button label="Xoá" variant="ghost" size="sm" />{!x.d && <Button label="Đặt làm mặc định" variant="ghost" size="sm" />}</HStack>
              </VStack>
            </Card>
          ))}
          <Card variant="transparent" padding={5} xstyle={s.dashed}>
            <Center minHeight={140}><VStack gap={2} hAlign="center" align="center"><Icon icon={Plus} color="secondary" /><Text weight="semibold">Thêm địa chỉ mới</Text><Text type="supporting" size="sm" color="secondary" justify="center">Lưu sẵn để thanh toán nhanh hơn.</Text></VStack></Center>
          </Card>
        </Grid>
      </VStack>
    </Account>
  );
}
function Points() {
  const rows = [
    { id: 1, d: "30/11/2026", t: "Đơn HM2611-0042 (chờ cân)", p: 0, b: 480 },
    { id: 2, d: "27/11/2026", t: "Tích điểm đơn HM2611-0031", p: 31, b: 480 },
    { id: 3, d: "24/11/2026", t: "Dùng điểm cho đơn HM2611-0017", p: -120, b: 449 },
    { id: 4, d: "22/11/2026", t: "Tích điểm đơn HM2611-0017", p: 74, b: 569 },
  ];
  return (
    <Account tab="diem">
      <VStack gap={5}>
        <Heading level={2}>Điểm thưởng</Heading>
        <Grid columns={{ minWidth: 260, max: 3 }} gap={4}>
          <Card variant="green" padding={5}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Điểm hiện có</Text><Text type="display-2" weight="bold" hasTabularNumbers>480</Text><Text type="supporting" size="sm" color="secondary">Dùng khi thanh toán</Text></VStack></Card>
          <Card padding={5}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Giá trị quy đổi</Text><Text type="display-2" weight="bold" hasTabularNumbers>{vnd(48000)}</Text><Text type="supporting" size="sm" color="secondary">1 điểm = 100 ₫ (số mẫu)</Text></VStack></Card>
          <Card padding={5}><VStack gap={2}><Text type="supporting" size="sm" color="secondary">Cách tích điểm</Text><HStack gap={2} vAlign="start"><Icon icon={Leaf} color="success" size="sm" /><Text type="supporting" size="sm">Mỗi đơn đã giao được cộng điểm theo giá trị đơn.</Text></HStack><HStack gap={2} vAlign="start"><Icon icon={Gift} color="success" size="sm" /><Text type="supporting" size="sm">Dùng điểm ở bước thanh toán, tối đa theo giá trị đơn.</Text></HStack></VStack></Card>
        </Grid>
        <VStack gap={3}>
          <Heading level={3}>Lịch sử điểm</Heading>
          <Card padding={4}>
            <Table data={rows} idKey="id" columns={[
              { key: "d", header: "Ngày", width: 130, renderCell: (r: any) => <Text hasTabularNumbers color="secondary">{r.d}</Text> },
              { key: "t", header: "Nội dung" },
              { key: "p", header: "Điểm", align: "end", renderCell: (r: any) => <Text weight="semibold" hasTabularNumbers color={r.p > 0 ? "accent" : "primary"}>{r.p > 0 ? `+${r.p}` : r.p === 0 ? "0" : r.p}</Text> },
              { key: "b", header: "Số dư", align: "end", renderCell: (r: any) => <Text hasTabularNumbers>{r.b}</Text> },
            ] as any} />
          </Card>
        </VStack>
      </VStack>
    </Account>
  );
}
export const pages_account: Record<string, P> = {
  "dang-nhap": { title: "Đăng nhập", group: "Tài khoản", C: () => <Auth /> },
  "dang-ky": { title: "Đăng ký (đồng ý NĐ13)", group: "Tài khoản", C: () => <Auth register /> },
  "tai-khoan": { title: "Tài khoản: đơn của tôi", group: "Tài khoản", C: Orders },
  "tai-khoan-don": { title: "Tài khoản: chi tiết đơn", group: "Tài khoản", C: OrderDetail },
  "tai-khoan-dia-chi": { title: "Tài khoản: sổ địa chỉ", group: "Tài khoản", C: Addresses },
  "tai-khoan-diem": { title: "Tài khoản: điểm thưởng", group: "Tài khoản", C: Points },
};
