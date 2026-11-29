import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {TextInput} from '@astryxdesign/core/TextInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {BuildingStorefrontIcon, ReceiptPercentIcon, TruckIcon} from '@heroicons/react/24/outline';
import {Container, PageHead, TwoCol, DataTable} from '../shell';
import {PRODUCTS, vnd, ORDERS} from '../data';
import {go, href} from '../router';

const WHOLESALE = PRODUCTS.filter(p => p.byWeight && p.stock !== 'het').map((p, i) => ({slug: p.slug, name: p.name, origin: p.origin, price: Math.round(p.pricePerKg * 0.88 / 1000) * 1000, min: i % 3 === 0 ? 5 : 3}));

export function B2bLanding() {
  return (
    <Container gap={8}>
      <Card variant="green" padding={6}>
        <Grid columns={{minWidth: 320, max: 2}} gap={6} align="center">
          <VStack gap={4} hAlign="start">
            <Badge variant="green" label="Dành cho nhà hàng, quán cà phê, cửa hàng" />
            <Heading level={1} type="display-3">Trái cây sỉ, giá tốt, giao đều mỗi sáng</Heading>
            <Text type="large" color="secondary">Bảng giá sỉ cập nhật mỗi ngày, đặt nhanh theo số ký, công nợ theo tháng.</Text>
            <HStack gap={3} wrap="wrap"><Button label="Đăng ký khách sỉ" variant="primary" size="lg" href={href('/si/dang-ky')} /><Button label="Đăng nhập" size="lg" href={href('/si/dat-hang')} /></HStack>
          </VStack>
          <Grid columns={1} gap={3}>
            {[[BuildingStorefrontIcon, 'Giá sỉ riêng', 'Chiết khấu theo khối lượng, bảng giá minh bạch.'], [TruckIcon, 'Giao sớm 05:30 – 07:30', 'Đủ hàng trước giờ mở cửa của bạn.'], [ReceiptPercentIcon, 'Công nợ linh hoạt', 'Chốt công nợ theo kỳ, xuất hoá đơn VAT.']].map(([ic, t, d]) => (
              <Card key={String(t)} padding={4}><HStack gap={3} align="center"><Icon icon={ic as typeof BuildingStorefrontIcon} color="accent" /><VStack gap={0.5}><Text type="label" weight="semibold">{String(t)}</Text><Text type="supporting" color="secondary">{String(d)}</Text></VStack></HStack></Card>
            ))}
          </Grid>
        </Grid>
      </Card>
      <Banner status="info" title="Đăng nhập để xem bảng giá và đặt hàng" description="Tài khoản khách sỉ được cửa hàng duyệt trong vòng 1 ngày làm việc." />
    </Container>
  );
}

export function B2bRegister() {
  const [f, setF] = useState({company: '', tax: '', name: '', phone: ''});
  const [sent, setSent] = useState(false);
  const bad = f.tax.length > 0 && !/^[0-9-]{8,20}$/.test(f.tax);
  const set = (k: keyof typeof f) => (v: string) => setF(s => ({...s, [k]: v}));
  return (
    <Container narrow={640} gap={6}>
      <PageHead title="Đăng ký tài khoản mua sỉ" sub="Gửi thông tin để cửa hàng liên kết tài khoản với hồ sơ khách sỉ." crumbs={[['Mua sỉ', '/si'], ['Đăng ký']]} />
      <Card padding={5}>
        {sent ? <Banner status="success" title="Đã gửi yêu cầu" description="Cửa hàng sẽ liên hệ xác nhận trong 1 ngày làm việc." /> : (
          <FormLayout>
            <TextInput label="Tên doanh nghiệp / cửa hàng" isRequired value={f.company} onChange={set('company')} />
            <TextInput label="Mã số thuế" isRequired inputMode="numeric" value={f.tax} onChange={set('tax')} status={bad ? {type: 'error', message: 'Mã số thuế chưa hợp lệ (8–20 chữ số).'} : undefined} />
            <Grid columns={{minWidth: 220, max: 2}} gap={4}><TextInput label="Người liên hệ" isRequired value={f.name} onChange={set('name')} /><TextInput label="Số điện thoại" isRequired type="tel" value={f.phone} onChange={set('phone')} /></Grid>
            <HStack><Button label="Gửi yêu cầu" variant="primary" size="lg" isDisabled={bad || !f.company} onClick={() => setSent(true)} /></HStack>
          </FormLayout>
        )}
      </Card>
    </Container>
  );
}

export function B2bOrder({tab = 'dat-hang'}: {tab?: string}) {
  const [qty, setQty] = useState<Record<string, number>>({'tao-envy-new-zealand': 20, 'cam-vinh': 30});
  const total = WHOLESALE.reduce((a, r) => a + (qty[r.slug] ?? 0) * r.price, 0);
  return (
    <Container gap={6}>
      <PageHead title="Khu vực khách sỉ" sub="Nhà hàng Hương Sen · Mã KH S-0042" crumbs={[['Mua sỉ', '/si'], ['Đặt hàng']]} />
      <Grid columns={{minWidth: 160, max: 3}} gap={3}>
        <Card variant="muted"><VStack gap={1}><Text type="supporting" color="secondary">Công nợ hiện tại</Text><Text type="display-3" weight="bold">12,48tr</Text></VStack></Card>
        <Card variant="muted"><VStack gap={2}><Text type="supporting" color="secondary">Hạn mức 30.000.000đ</Text><ProgressBar label="Đã dùng hạn mức" isLabelHidden value={12480} max={30000} /><Text type="supporting">Còn 17.520.000đ</Text></VStack></Card>
        <Card variant="muted"><VStack gap={1}><Text type="supporting" color="secondary">Hạn thanh toán gần nhất</Text><Text type="display-3" weight="bold">05/12</Text></VStack></Card>
      </Grid>
      <TabList aria-label="Khách sỉ" value={tab} onChange={v => go(`/si/${v}`)} hasDivider isFullBleed>
        <Tab value="dat-hang" label="Đặt nhanh" /><Tab value="lich-su" label="Lịch sử đơn" />
      </TabList>
      {tab === 'lich-su' ? (
        <Card padding={5}><DataTable data={ORDERS} idKey="code" columns={[{key: 'code', header: 'Mã đơn'}, {key: 'date', header: 'Ngày'}, {key: 'status', header: 'Trạng thái', renderCell: (r: typeof ORDERS[number]) => <Badge variant={r.tone} label={r.status} />}, {key: 'total', header: 'Tổng', align: 'end', renderCell: (r: typeof ORDERS[number]) => vnd(r.total * 6)}]} /></Card>
      ) : (
        <TwoCol
          main={
            <Card padding={4}>
              <DataTable minWidth={0} data={WHOLESALE} idKey="slug" columns={[
                {key: 'name', header: 'Sản phẩm', renderCell: (r: typeof WHOLESALE[number]) => <VStack gap={0.5}><Text weight="medium">{r.name}</Text><Text type="supporting" color="secondary">{r.origin} · tối thiểu {r.min} kg</Text><Text type="supporting" color="accent">{vnd(r.price)}/kg</Text></VStack>},
                {key: 'qty', header: 'Số ký, tiền', align: 'end', renderCell: (r: typeof WHOLESALE[number]) => <VStack gap={1} align="end"><NumberInput label={`Số ký ${r.name}`} isLabelHidden value={qty[r.slug] ?? 0} min={0} onChange={v => setQty(q => ({...q, [r.slug]: v}))} width={104} isIntegerOnly /><Text weight="medium" textWrap="nowrap">{vnd((qty[r.slug] ?? 0) * r.price)}</Text></VStack>},
              ]} />
            </Card>
          }
          side={
            <Card padding={5}><VStack gap={3}><Heading level={3}>Đơn sỉ</Heading><HStack justify="between"><Text color="secondary">Số mặt hàng</Text><Text>{Object.values(qty).filter(Boolean).length}</Text></HStack><HStack justify="between" align="center"><Text type="large" weight="semibold">Tạm tính</Text><Text type="large" weight="bold" color="accent">{vnd(total)}</Text></HStack><Text type="supporting" color="secondary">Ghi vào công nợ. Giá chốt theo cân thực tế.</Text><Button label="Gửi đơn sỉ" variant="primary" size="lg" width="100%" /></VStack></Card>
          }
        />
      )}
    </Container>
  );
}
