import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Link} from '@astryxdesign/core/Link';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Divider} from '@astryxdesign/core/Divider';
import {List, ListItem} from '@astryxdesign/core/List';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {TextInput} from '@astryxdesign/core/TextInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Stepper, Step} from '@astryxdesign/core/Stepper';
import {MapPinIcon, PlusIcon, StarIcon} from '@heroicons/react/24/outline';
import {Container, PageHead, TwoCol, DataTable} from '../shell';
import {ORDERS, vnd} from '../data';
import {go, href} from '../router';

const TABS: [string, string][] = [['tong-quan', 'Tổng quan'], ['don-hang', 'Đơn hàng'], ['dia-chi', 'Địa chỉ'], ['diem', 'Điểm'], ['ho-so', 'Hồ sơ']];

function Overview() {
  return (
    <VStack gap={5}>
      <Grid columns={{minWidth: 100, max: 3}} gap={3}>
        <Card variant="green" padding={3}><VStack gap={0.5}><Text type="supporting" color="secondary">Điểm tích luỹ</Text><Text type="large" weight="bold">1.240</Text></VStack></Card>
        <Card variant="muted" padding={3}><VStack gap={0.5}><Text type="supporting" color="secondary">Đang xử lý</Text><Text type="large" weight="bold">1 đơn</Text></VStack></Card>
        <Card variant="muted" padding={3}><VStack gap={0.5}><Text type="supporting" color="secondary">Đã mua năm nay</Text><Text type="large" weight="bold">9,8tr</Text></VStack></Card>
      </Grid>
      <Card padding={5}>
        <VStack gap={3}>
          <HStack justify="between" align="center"><Heading level={3}>Đơn gần đây</Heading><Button label="Xem tất cả" variant="ghost" size="sm" href={href('/tai-khoan/don-hang')} /></HStack>
          <List hasDividers>
            {ORDERS.slice(0, 3).map(o => <ListItem key={o.code} label={o.code} description={`${o.date} · ${o.status}`} href={href(`/tai-khoan/don-hang/${o.code}`)} endContent={<Text weight="medium">{vnd(o.total)}</Text>} />)}
          </List>
        </VStack>
      </Card>
    </VStack>
  );
}

function OrdersTable({rows}: {rows: typeof ORDERS}) {
  return (
    <DataTable data={rows} idKey="code" hasHover columns={[
      {key: 'code', header: 'Mã đơn', width: 170, renderCell: (r: typeof ORDERS[number]) => <Link href={href(`/tai-khoan/don-hang/${r.code}`)}><Text textWrap="nowrap" weight="medium">{r.code}</Text></Link>},
      {key: 'date', header: 'Ngày đặt'},
      {key: 'status', header: 'Trạng thái', renderCell: (r: typeof ORDERS[number]) => <Badge variant={r.tone} label={r.status} />},
      {key: 'total', header: 'Tổng tiền', align: 'end', renderCell: (r: typeof ORDERS[number]) => <Text weight="medium">{vnd(r.total)}</Text>},
    ]} />
  );
}

function Orders() {
  return <Card padding={5}><VStack gap={3}><Heading level={3}>Lịch sử đơn hàng</Heading><OrdersTable rows={ORDERS} /></VStack></Card>;
}

export function MyOrderDetail({code}: {code: string}) {
  return (
    <VStack gap={4}>
      <HStack gap={3} align="center" wrap="wrap"><Button label="Đơn hàng" variant="ghost" size="sm" href={href('/tai-khoan/don-hang')} /><Heading level={2}>{code}</Heading><Badge variant="info" label="Đang giao" /></HStack>
      <Card padding={5}>
        <Stepper activeStep={3} label="Tiến trình đơn" density="compact">
          <Step step={0} label="Đặt hàng" /><Step step={1} label="Xác nhận" /><Step step={2} label="Chuẩn bị" /><Step step={3} label="Đang giao" /><Step step={4} label="Hoàn tất" />
        </Stepper>
      </Card>
      <Card padding={5}>
        <VStack gap={3}>
          <MetadataList columns="multi">
            <MetadataListItem label="Ngày đặt">29/11/2026 · 09:12</MetadataListItem>
            <MetadataListItem label="Giao đến">12 ngõ 34 Trần Thái Tông, Cầu Giấy</MetadataListItem>
            <MetadataListItem label="Thanh toán">COD</MetadataListItem>
            <MetadataListItem label="Khung giờ">14:00 – 16:00</MetadataListItem>
          </MetadataList>
          <Divider />
          <HStack justify="between"><Text color="secondary">Tổng (theo cân thực tế)</Text><Text type="large" weight="bold" color="accent">{vnd(593200)}</Text></HStack>
          <HStack gap={3} wrap="wrap"><Button size="lg" label="Theo dõi đơn" variant="primary" href={href('/track/k9x2-demo')} /><Button label="Mua lại" /><Button size="lg" label="Huỷ đơn" variant="destructive" /></HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

function Addresses() {
  const [open, setOpen] = useState(false);
  return (
    <VStack gap={4}>
      <HStack justify="between" align="center"><Heading level={3}>Sổ địa chỉ</Heading><Button label="Thêm địa chỉ" icon={<Icon icon={PlusIcon} size="lg" />} onClick={() => setOpen(true)} /></HStack>
      <Grid columns={{minWidth: 280, max: 2}} gap={4}>
        {[['Nhà riêng', '12 ngõ 34 Trần Thái Tông, Cầu Giấy', true], ['Văn phòng', 'Tầng 8, 68 Triệu Việt Vương, Hai Bà Trưng', false]].map(([l, a, d]) => (
          <Card key={String(l)} padding={4}>
            <VStack gap={3}>
              <HStack gap={2} align="center"><Icon icon={MapPinIcon} size="sm" color="accent" /><Text type="label" weight="semibold">{l}</Text>{d && <Badge variant="green" label="Mặc định" />}</HStack>
              <Text color="secondary">{a}</Text>
              <HStack gap={2}><Button label="Sửa" size="lg" /><Button label="Xoá" size="sm" variant="ghost" /></HStack>
            </VStack>
          </Card>
        ))}
      </Grid>
      <Dialog isOpen={open} onOpenChange={setOpen} width={480}>
        <DialogHeader title="Thêm địa chỉ" />
        <VStack gap={4} padding={4}>
          <FormLayout><TextInput label="Tên gợi nhớ" value="" onChange={() => {}} /><TextInput label="Địa chỉ" value="" onChange={() => {}} /></FormLayout>
          <Button size="lg" label="Lưu địa chỉ" variant="primary" onClick={() => setOpen(false)} />
        </VStack>
      </Dialog>
    </VStack>
  );
}

function Points() {
  const rows = [{d: '29/11', t: 'Đơn RHH-241129-018 (chờ hoàn tất)', p: '+612'}, {d: '22/11', t: 'Đơn RHH-241122-007', p: '+328'}, {d: '15/11', t: 'Dùng điểm cho đơn RHH-241115-004', p: '−200'}, {d: '10/11', t: 'Đơn RHH-241110-031', p: '+904'}];
  return (
    <VStack gap={4}>
      <Card variant="green" padding={5}>
        <VStack gap={3}>
          <HStack gap={2} align="center"><Icon icon={StarIcon} color="accent" /><Text type="label" weight="semibold">Hạng Thân thiết</Text></HStack>
          <Text type="display-2" weight="bold">1.240 điểm</Text>
          <ProgressBar label="Tiến độ lên hạng Vàng" value={1240} max={2000} hasValueLabel formatValueLabel={(v, m) => `${v}/${m} điểm`} />
          <Text type="supporting" color="secondary">Còn 760 điểm để lên hạng Vàng. 1 điểm = 100đ giảm giá khi thanh toán.</Text>
        </VStack>
      </Card>
      <Card padding={5}><VStack gap={3}><Heading level={3}>Lịch sử điểm</Heading>
        <DataTable data={rows} idKey="t" columns={[{key: 'd', header: 'Ngày'}, {key: 't', header: 'Nội dung'}, {key: 'p', header: 'Điểm', align: 'end', renderCell: (r: typeof rows[number]) => <Text weight="semibold" color={r.p.startsWith('+') ? 'accent' : 'primary'}>{r.p}</Text>}]} />
      </VStack></Card>
    </VStack>
  );
}

function Profile() {
  const [name, setName] = useState('Nguyễn Thu Hà');
  const [del, setDel] = useState(false);
  return (
    <VStack gap={4}>
      <Card padding={5}>
        <VStack gap={4}>
          <HStack gap={3} align="center"><Avatar name="Nguyễn Thu Hà" size="lg" /><VStack gap={0.5}><Text type="label" weight="semibold">Nguyễn Thu Hà</Text><Text type="supporting" color="secondary">ha.nguyen@example.com</Text></VStack></HStack>
          <FormLayout>
            <TextInput label="Họ và tên" value={name} onChange={setName} />
            <TextInput label="Số điện thoại" value="0912 345 678" onChange={() => {}} type="tel" />
            <TextInput label="Email" value="ha.nguyen@example.com" onChange={() => {}} isReadOnly description="Email đã xác thực." />
          </FormLayout>
          <Button size="lg" label="Lưu thay đổi" variant="primary" />
        </VStack>
      </Card>
      <Card padding={5}>
        <VStack gap={3}>
          <Heading level={3}>Xoá tài khoản</Heading>
          <Text color="secondary">Theo Nghị định 13/2023/NĐ-CP, bạn có quyền yêu cầu xoá dữ liệu cá nhân. Lịch sử đơn được ẩn danh để phục vụ kế toán; điểm tích luỹ sẽ mất.</Text>
          <HStack><Button size="lg" label="Xoá tài khoản của tôi" variant="destructive" onClick={() => setDel(true)} /></HStack>
        </VStack>
      </Card>
      <Dialog isOpen={del} onOpenChange={setDel} width={440}>
        <DialogHeader title="Xoá tài khoản?" />
        <VStack gap={4} padding={4}>
          <Banner status="error" title="Không thể hoàn tác" description="Nhập mật khẩu để xác nhận xoá vĩnh viễn tài khoản." />
          <TextInput label="Mật khẩu" type="password" value="" onChange={() => {}} />
          <HStack gap={3} justify="end"><Button label="Giữ tài khoản" onClick={() => setDel(false)} /><Button size="lg" label="Xoá vĩnh viễn" variant="destructive" onClick={() => setDel(false)} /></HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}

export function AccountPage({tab, code}: {tab: string; code?: string}) {
  return (
    <Container gap={5}>
      <PageHead title="Tài khoản của tôi" sub="Xin chào, Thu Hà" crumbs={[['Trang chủ', '/trang-chu'], ['Tài khoản']]} />
      <TabList aria-label="Tài khoản" value={tab} onChange={v => go(`/tai-khoan/${v}`)} hasDivider isFullBleed>
        {TABS.map(([v, l]) => <Tab key={v} value={v} label={l} />)}
      </TabList>
      {code ? <MyOrderDetail code={code} /> : tab === 'don-hang' ? <Orders /> : tab === 'dia-chi' ? <Addresses /> : tab === 'diem' ? <Points /> : tab === 'ho-so' ? <Profile /> : <Overview />}
    </Container>
  );
}
