import {useState, type ReactNode} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {AppShell} from '@astryxdesign/core/AppShell';
import {TopNav, TopNavHeading, TopNavItem} from '@astryxdesign/core/TopNav';
import {NavIcon} from '@astryxdesign/core/NavIcon';
import {TextInput} from '@astryxdesign/core/TextInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {DateInput} from '@astryxdesign/core/DateInput';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {TruckIcon} from '@heroicons/react/24/outline';
import {Container, PageHead, TwoCol, DataTable} from '../shell';
import {NCC_LINES, NCC_ORDERS, vnd} from '../data';
import {href, usePath} from '../router';

export function NccFrame({children}: {children: ReactNode}) {
  const path = usePath();
  return (
    <AppShell variant="wash" topNav={
      <TopNav label="Cổng nhà cung cấp"
        heading={<TopNavHeading heading="Cổng nhà cung cấp" subheading="Rau Huy Hùng" logo={<NavIcon icon={<Icon icon={TruckIcon} size="sm" />} />} headingHref={href('/ncc')} />}
        centerContent={<><TopNavItem label="Đơn đặt hàng" href={href('/ncc')} isSelected={path === '/ncc' || path.startsWith('/ncc/don')} /><TopNavItem label="Công nợ" href={href('/ncc')} /><TopNavItem label="Thanh toán" href={href('/ncc')} /></>}
        endContent={<Button label="Đăng xuất" variant="ghost" href={href('/ncc/dang-nhap')} />} />}>
      {children}
    </AppShell>
  );
}

export function NccLogin() {
  const [u, setU] = useState('');
  return (
    <Container narrow={460} gap={6}>
      <Card padding={6} elevation="low">
        <VStack gap={5}>
          <VStack gap={1}><Heading level={1}>Đăng nhập nhà cung cấp</Heading><Text color="secondary">Xem đơn đặt hàng, công nợ và thanh toán với Rau Huy Hùng.</Text></VStack>
          <FormLayout>
            <TextInput label="Tài khoản" value={u} onChange={setU} autoComplete="username" />
            <TextInput label="Mật khẩu" type="password" value="" onChange={() => {}} autoComplete="current-password" />
            <Button label="Đăng nhập" variant="primary" size="lg" width="100%" href={href('/ncc')} />
          </FormLayout>
        </VStack>
      </Card>
    </Container>
  );
}

export function NccOrders() {
  return (
    <Container gap={6}>
      <PageHead title="Đơn đặt hàng" sub="Các đơn Rau Huy Hùng đã gửi cho bạn — xác nhận số lượng và ngày giao." />
      <Banner status="warning" title="Có 1 đơn đang chờ bạn xác nhận" description="PO-2611-014 cần giao trước 30/11/2026." collapsible={false}><Button label="Xem đơn" size="sm" href={href('/ncc/don/PO-2611-014')} /></Banner>
      <Card padding={4}>
        <DataTable data={NCC_ORDERS} idKey="code" hasHover columns={[
          {key: 'code', header: 'Mã đơn', renderCell: (r: typeof NCC_ORDERS[number]) => <Button label={r.code} variant="ghost" size="sm" href={href(`/ncc/don/${r.code}`)} />},
          {key: 'date', header: 'Ngày đặt'},
          {key: 'due', header: 'Cần giao'},
          {key: 'status', header: 'Trạng thái', renderCell: (r: typeof NCC_ORDERS[number]) => <Badge variant={r.tone} label={r.status} />},
          {key: 'total', header: 'Giá trị', align: 'end', renderCell: (r: typeof NCC_ORDERS[number]) => <Text weight="medium">{vnd(r.total)}</Text>},
        ]} />
      </Card>
    </Container>
  );
}

export function NccDetail({code}: {code: string}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const total = NCC_LINES.reduce((a, l) => a + l.qty * l.price, 0);
  return (
    <Container gap={6}>
      <PageHead title={`Đơn ${code}`} crumbs={[['Đơn đặt hàng', '/ncc'], [code]]} end={<Badge variant={done ? 'info' : 'warning'} label={done ? 'Đã xác nhận' : 'Chờ xác nhận'} />} />
      <TwoCol
        main={
          <Card padding={4}>
            <DataTable data={NCC_LINES} idKey="name" columns={[
              {key: 'name', header: 'Mặt hàng'},
              {key: 'qty', header: 'Số lượng', align: 'end', renderCell: (r: typeof NCC_LINES[number]) => `${r.qty} ${r.unit}`},
              {key: 'price', header: 'Đơn giá', align: 'end', renderCell: (r: typeof NCC_LINES[number]) => vnd(r.price)},
              {key: 'sum', header: 'Thành tiền', align: 'end', renderCell: (r: typeof NCC_LINES[number]) => <Text weight="medium">{vnd(r.qty * r.price)}</Text>},
            ]} />
          </Card>
        }
        side={
          <Card padding={5}>
            <VStack gap={4}>
              <MetadataList>
                <MetadataListItem label="Ngày đặt">28/11/2026</MetadataListItem>
                <MetadataListItem label="Cần giao">30/11/2026</MetadataListItem>
                <MetadataListItem label="Địa điểm">Kho Rau Huy Hùng, Hoàng Mai</MetadataListItem>
              </MetadataList>
              <Divider />
              <HStack justify="between" align="center"><Text type="large" weight="semibold">Tổng đơn</Text><Text type="large" weight="bold" color="accent">{vnd(total)}</Text></HStack>
              {done ? <Banner status="success" title="Bạn đã xác nhận giao 30/11" /> : (
                <VStack gap={2}>
                  <Text type="supporting" color="secondary">Xác nhận nếu giao đủ theo số lượng và giá trên đơn. Nếu cần đổi, hãy đề xuất lại.</Text>
                  <Button label="Xác nhận đơn" variant="primary" size="lg" width="100%" onClick={() => setOpen(true)} />
                  <Button label="Đề xuất thay đổi" width="100%" />
                </VStack>
              )}
            </VStack>
          </Card>
        }
      />
      <Dialog isOpen={open} onOpenChange={setOpen} width={440}>
        <DialogHeader title={`Xác nhận đơn ${code}`} />
        <VStack gap={4} padding={4}>
          <DateInput label="Ngày giao dự kiến" isOptional value={undefined} onChange={() => {}} />
          <HStack gap={3} justify="end"><Button label="Đóng" onClick={() => setOpen(false)} /><Button label="Xác nhận" variant="primary" onClick={() => { setDone(true); setOpen(false); }} /></HStack>
        </VStack>
      </Dialog>
    </Container>
  );
}
