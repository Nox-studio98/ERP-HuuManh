import {useState, type ReactNode} from 'react';
import {Stack, VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Link} from '@astryxdesign/core/Link';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {AppShell} from '@astryxdesign/core/AppShell';
import {TopNav, TopNavHeading, TopNavItem} from '@astryxdesign/core/TopNav';
import {TextInput} from '@astryxdesign/core/TextInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {DateInput} from '@astryxdesign/core/DateInput';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {LogoMark} from '../art';
import {Container, PageHead, TwoCol, DataTable, H1, Dash, Metrics, Notice} from '../shell';
import {NCC_LINES, NCC_ORDERS, vnd} from '../data';
import * as stylex from '@stylexjs/stylex';

import {href, usePath} from '../router';

const {hdr, mx, row, fill} = stylex.create({
  hdr: {backgroundColor: 'var(--color-background-surface)', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--color-border)'},
  mx: {width: '100%', maxWidth: 1200, marginInline: 'auto', boxSizing: 'border-box'},
  row: {minHeight: 56},
  fill: {flex: 1, minWidth: 0},
});

export function NccFrame({children}: {children: ReactNode}) {
  return (
    <VStack minHeight="100dvh">
      <Stack as="header" xstyle={hdr}>
        <HStack paddingInline={4} xstyle={[mx, row]} align="center" justify="between">
          <Link href={href('/ncc')} color="primary" aria-label="Cổng nhà cung cấp">
            <HStack gap={2} align="center"><LogoMark size={32} /><VStack gap={0}><Text type="label" weight="semibold" color="primary">Cổng nhà cung cấp</Text><Text type="supporting" color="secondary">Rau Huy Hùng</Text></VStack></HStack>
          </Link>
          <Button label="Đăng xuất" variant="ghost" size="sm" href={href('/ncc/dang-nhap')} />
        </HStack>
      </Stack>
      <VStack xstyle={fill}>{children}</VStack>
    </VStack>
  );
}

export function NccLogin() {
  const [u, setU] = useState('');
  return (
    <Container narrow={460} gap={6}>
      <Card padding={6}>
        <VStack gap={5}>
          <VStack gap={1}><H1>Đăng nhập nhà cung cấp</H1><Text color="secondary">Xem đơn đặt hàng, công nợ và thanh toán với Rau Huy Hùng.</Text></VStack>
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
    <NccPage active="don">
      <PageHead title="Đơn đặt hàng" sub="Các đơn Rau Huy Hùng đã gửi cho bạn — xác nhận số lượng và ngày giao." />
      <Notice status="warning" title="Có 1 đơn đang chờ bạn xác nhận" description="PO-2611-014 cần giao trước 30/11/2026."><Button label="Xem đơn" size="lg" href={href('/ncc/don/PO-2611-014')} /></Notice>
      <Card padding={4}>
        <DataTable data={NCC_ORDERS} idKey="code" hasHover columns={[
          {key: 'code', header: 'Mã đơn', width: 140, renderCell: (r: typeof NCC_ORDERS[number]) => <Link href={href(`/ncc/don/${r.code}`)}><Text textWrap="nowrap" weight="medium">{r.code}</Text></Link>},
          {key: 'date', header: 'Ngày đặt'},
          {key: 'due', header: 'Cần giao'},
          {key: 'status', header: 'Trạng thái', renderCell: (r: typeof NCC_ORDERS[number]) => <Badge variant={r.tone} label={r.status} />},
          {key: 'total', header: 'Giá trị', align: 'end', renderCell: (r: typeof NCC_ORDERS[number]) => <Text weight="medium">{vnd(r.total)}</Text>},
        ]} />
      </Card>
    </NccPage>
  );
}

export function NccDetail({code}: {code: string}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const total = NCC_LINES.reduce((a, l) => a + l.qty * l.price, 0);
  return (
    <NccPage active="don">
      <PageHead title={`Đơn ${code}`} crumbs={[['Đơn đặt hàng', '/ncc'], [code]]} end={<Badge variant={done ? 'blue' : 'orange'} label={done ? 'Đã xác nhận' : 'Chờ xác nhận'} />} />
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
          <HStack gap={3} justify="end"><Button label="Đóng" onClick={() => setOpen(false)} /><Button size="lg" label="Xác nhận" variant="primary" onClick={() => { setDone(true); setOpen(false); }} /></HStack>
        </VStack>
      </Dialog>
    </NccPage>
  );
}

function NccPage({active, children}: {active: string; children: ReactNode}) {
  return <Container gap={5}><Dash items={NCC_MENU} active={active}>{children}</Dash></Container>;
}

const NCC_MENU = [{key: 'don', label: 'Đơn đặt hàng', to: '/ncc'}, {key: 'cong-no', label: 'Công nợ', to: '/ncc/cong-no'}, {key: 'thanh-toan', label: 'Thanh toán', to: '/ncc/thanh-toan'}];

const STATEMENT = [
  {date: '28/11/2026', doc: 'PO-2611-014', note: 'Đơn đặt hàng (chờ giao)', debit: 0, credit: 18750000, bal: 18750000},
  {date: '25/11/2026', doc: 'PO-2611-012', note: 'Đơn đặt hàng', debit: 0, credit: 9240000, bal: 9240000 + 0},
  {date: '24/11/2026', doc: 'TT-2611-031', note: 'Thanh toán chuyển khoản', debit: 12600000, credit: 0, bal: 0},
  {date: '22/11/2026', doc: 'PO-2611-009', note: 'Đơn đặt hàng (đã nhận)', debit: 0, credit: 12600000, bal: 12600000},
];

export function NccDebt() {
  return (
    <NccPage active="cong-no">
      <PageHead title="Công nợ" sub="Số tiền Rau Huy Hùng còn phải trả bạn, khớp sổ công nợ phải trả." />
      <Metrics items={[{label: 'Còn phải trả', value: '28tr'}, {label: 'Đến hạn tuần này', value: '9,24tr'}, {label: 'Đã trả tháng này', value: '12,6tr'}]} />
      <Card padding={4}>
        <DataTable data={STATEMENT} idKey="doc" columns={[
          {key: 'date', header: 'Ngày', renderCell: (r: typeof STATEMENT[number]) => <Text textWrap="nowrap">{r.date}</Text>},
          {key: 'doc', header: 'Chứng từ', renderCell: (r: typeof STATEMENT[number]) => <Text textWrap="nowrap">{r.doc}</Text>},
          {key: 'note', header: 'Nội dung'},
          {key: 'credit', header: 'Phát sinh', align: 'end', renderCell: (r: typeof STATEMENT[number]) => r.credit ? vnd(r.credit) : '—'},
          {key: 'debit', header: 'Đã trả', align: 'end', renderCell: (r: typeof STATEMENT[number]) => r.debit ? vnd(r.debit) : '—'},
        ]} />
      </Card>
    </NccPage>
  );
}

const PAYS = [
  {date: '24/11/2026', code: 'TT-2611-031', method: 'Chuyển khoản', amount: 12600000, to: 'PO-2611-009'},
  {date: '10/11/2026', code: 'TT-2611-018', method: 'Chuyển khoản', amount: 8300000, to: 'PO-2610-041'},
  {date: '31/10/2026', code: 'TT-2610-044', method: 'Tiền mặt', amount: 4150000, to: 'PO-2610-038'},
];

export function NccPayments() {
  return (
    <NccPage active="thanh-toan">
      <PageHead title="Thanh toán" sub="Các lần Rau Huy Hùng đã thanh toán cho bạn." />
      <Card padding={4}>
        <DataTable data={PAYS} idKey="code" columns={[
          {key: 'date', header: 'Ngày', renderCell: (r: typeof PAYS[number]) => <Text textWrap="nowrap">{r.date}</Text>},
          {key: 'code', header: 'Số phiếu', renderCell: (r: typeof PAYS[number]) => <Text textWrap="nowrap">{r.code}</Text>},
          {key: 'method', header: 'Phương thức', renderCell: (r: typeof PAYS[number]) => <Badge variant="neutral" label={r.method} />},
          {key: 'to', header: 'Cho đơn'},
          {key: 'amount', header: 'Số tiền', align: 'end', renderCell: (r: typeof PAYS[number]) => <Text weight="medium">{vnd(r.amount)}</Text>},
        ]} />
      </Card>
    </NccPage>
  );
}
