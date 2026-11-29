import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Icon} from '@astryxdesign/core/Icon';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {Divider} from '@astryxdesign/core/Divider';
import {Center} from '@astryxdesign/core/Center';
import {Stepper, Step} from '@astryxdesign/core/Stepper';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {ClipboardDocumentIcon, CheckCircleIcon, ClockIcon, ExclamationTriangleIcon} from '@heroicons/react/24/outline';
import {Container, PageHead, TwoCol, DataTable} from '../shell';
import {QrArt} from '../qr';
import {vnd} from '../data';
import {href} from '../router';

function Copy({label, value}: {label: string; value: string}) {
  const [ok, setOk] = useState(false);
  return (
    <HStack justify="between" align="center" gap={3}>
      <VStack gap={0.5}><Text type="supporting" color="secondary">{label}</Text><Text type="label" weight="semibold" hasTabularNumbers>{value}</Text></VStack>
      <IconButton label={ok ? 'Đã sao chép' : `Sao chép ${label.toLowerCase()}`} tooltip={ok ? 'Đã sao chép' : 'Sao chép'} variant="ghost" icon={<Icon icon={ok ? CheckCircleIcon : ClipboardDocumentIcon} size="sm" />} onClick={() => { setOk(true); setTimeout(() => setOk(false), 1500); }} />
    </HStack>
  );
}

export function VietQrPage() {
  return (
    <Container gap={6} narrow={960}>
      <PageHead title="Chuyển khoản để hoàn tất đơn" sub="Đơn RHH-241129-018 · quét mã bằng ứng dụng ngân hàng hoặc chuyển thủ công" />
      <Banner status="info" icon={<Icon icon={ClockIcon} size="sm" />} title="Đơn được giữ trong 14:32" description="Quá thời gian này mà chưa nhận được tiền, đơn sẽ tự huỷ." />
      <Grid columns={{minWidth: 300, max: 2}} gap={6} align="start">
        <Card padding={5}>
          <VStack gap={3} hAlign="center">
            <QrArt />
            <Text type="supporting" color="secondary">VietQR · napas 24/7 · mã minh hoạ</Text>
            <HStack gap={2} align="center"><Badge variant="warning" label="Đang chờ chuyển khoản" /></HStack>
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={2}>
            <Copy label="Ngân hàng" value="Vietcombank" />
            <Divider />
            <Copy label="Số tài khoản" value="0123 456 789" />
            <Divider />
            <Copy label="Chủ tài khoản" value="CONG TY RAU HUY HUNG" />
            <Divider />
            <Copy label="Số tiền" value="612.500đ" />
            <Divider />
            <Copy label="Nội dung" value="RHH241129018" />
            <Banner status="warning" title="Giữ nguyên nội dung và đúng số tiền" description="Đơn được xác nhận tự động trong vài giây sau khi nhận tiền (SePay)." />
          </VStack>
        </Card>
      </Grid>
      <HStack gap={3} wrap="wrap"><Button size="lg" label="Theo dõi đơn hàng" variant="primary" href={href('/track/k9x2-demo')} /><Button label="Về trang chủ" variant="ghost" href={href('/trang-chu')} /></HStack>
    </Container>
  );
}

export function SuccessPage() {
  return (
    <Container gap={6} narrow={720}>
      <Center axis="horizontal">
        <VStack gap={4} hAlign="center">
          <Icon icon={CheckCircleIcon} size="lg" color="success" />
          <Heading level={1} justify="center">Đặt hàng thành công</Heading>
          <Text type="large" color="secondary" justify="center">Cảm ơn bạn! Mã đơn <Text weight="bold" color="primary">RHH-241129-018</Text>. Chúng tôi sẽ gọi xác nhận và giao trong khung 14:00 – 16:00 hôm nay.</Text>
        </VStack>
      </Center>
      <Card padding={5}>
        <MetadataList>
          <MetadataListItem label="Giao đến">Số 12 ngõ 34 Trần Thái Tông, Cầu Giấy, Hà Nội</MetadataListItem>
          <MetadataListItem label="Thanh toán">Khi nhận hàng (COD)</MetadataListItem>
          <MetadataListItem label="Tạm tính">{vnd(612500)} — chốt theo cân thực tế</MetadataListItem>
          <MetadataListItem label="Điểm sẽ nhận">+612 điểm sau khi hoàn tất</MetadataListItem>
        </MetadataList>
      </Card>
      <Banner status="info" title="Lưu đường dẫn theo dõi đơn" description="Bạn có thể xem trạng thái đơn bất cứ lúc nào, không cần đăng nhập." collapsible={false}><Button label="Theo dõi đơn" size="lg" href={href('/track/k9x2-demo')} /></Banner>
      <HStack gap={3} wrap="wrap" justify="center"><Button size="lg" label="Tiếp tục mua sắm" variant="primary" href={href('/san-pham')} /><Button label="Về trang chủ" variant="ghost" href={href('/trang-chu')} /></HStack>
    </Container>
  );
}

const TIMELINE = [
  ['Đã đặt hàng', '29/11 · 09:12'],
  ['Đã xác nhận', '29/11 · 09:20'],
  ['Đang chuẩn bị và cân hàng', '29/11 · 11:05'],
  ['Đang giao', 'Dự kiến 14:00 – 16:00'],
  ['Hoàn tất', ''],
];

const ROWS = [
  {name: 'Táo Envy New Zealand', ordered: '1,5 kg', actual: '1,58 kg', diff: 12320},
  {name: 'Cherry Mỹ', ordered: '500 g', actual: '0,46 kg', diff: -31120},
  {name: 'Việt quất Mỹ (hộp 125g)', ordered: '2 hộp', actual: '2 hộp', diff: 0},
];

export function TrackPage({token}: {token: string}) {
  const [decided, setDecided] = useState(false);
  return (
    <Container gap={6}>
      <PageHead title="Theo dõi đơn RHH-241129-018" sub={`Mã theo dõi ${token} · Cập nhật lúc 11:05`} end={<Badge variant="info" label="Chuẩn bị" />} />
      {!decided ? (
        <Banner status="warning" icon={<Icon icon={ExclamationTriangleIcon} size="sm" />} title="Cân thực tế chênh 2,3% so với tạm tính" description="Tổng mới là 593.200đ (giảm 19.300đ). Bạn xác nhận để chúng tôi giao hàng." collapsible={false}><HStack gap={2}><Button label="Đồng ý giá mới" variant="primary" size="lg" onClick={() => setDecided(true)} /><Button label="Huỷ đơn" size="lg" /></HStack></Banner>
      ) : <Banner status="success" title="Bạn đã xác nhận giá theo cân thực tế" />}
      <TwoCol
        main={
          <>
            <Card padding={5}>
              <VStack gap={4}>
                <Heading level={2}>Trạng thái đơn hàng</Heading>
                <Stepper orientation="vertical" activeStep={decided ? 3 : 2} label="Tiến trình đơn hàng">
                  {TIMELINE.map(([t, d], i) => <Step key={t} step={i} label={t} description={d || undefined} />)}
                </Stepper>
              </VStack>
            </Card>
            <Card padding={5}>
              <VStack gap={4}>
                <Heading level={2}>Sản phẩm và cân thực tế</Heading>
                <DataTable data={ROWS} idKey="name" density="balanced" columns={[
                  {key: 'name', header: 'Sản phẩm'},
                  {key: 'ordered', header: 'Đặt', align: 'end'},
                  {key: 'actual', header: 'Cân thực tế', align: 'end'},
                  {key: 'diff', header: 'Chênh lệch', align: 'end', renderCell: (r: typeof ROWS[number]) => <Text color={r.diff < 0 ? 'accent' : 'primary'} weight="medium">{r.diff === 0 ? '—' : `${r.diff > 0 ? '+' : '−'}${vnd(Math.abs(r.diff))}`}</Text>},
                ]} />
              </VStack>
            </Card>
          </>
        }
        side={
          <Card padding={5}>
            <VStack gap={3}>
              <Heading level={3}>Thanh toán</Heading>
              <HStack justify="between"><Text color="secondary">Tạm tính ban đầu</Text><Text>{vnd(612500)}</Text></HStack>
              <HStack justify="between"><Text color="secondary">Chênh lệch cân</Text><Text>−{vnd(19300)}</Text></HStack>
              <HStack justify="between"><Text color="secondary">Phí giao</Text><Text>Miễn phí</Text></HStack>
              <Divider />
              <HStack justify="between" align="center"><Text type="large" weight="semibold">Tổng cuối</Text><Text type="large" weight="bold" color="accent">{vnd(593200)}</Text></HStack>
              <Text type="supporting" color="secondary">Thanh toán khi nhận hàng. Giao đến Cầu Giấy, 14:00 – 16:00.</Text>
            </VStack>
          </Card>
        }
      />
    </Container>
  );
}
