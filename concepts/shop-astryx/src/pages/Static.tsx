import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Item} from '@astryxdesign/core/Item';
import {List, ListItem} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Center} from '@astryxdesign/core/Center';
import {PhoneIcon, MapPinIcon, ClockIcon, ExclamationTriangleIcon, MagnifyingGlassIcon, CheckIcon, GiftIcon} from '@heroicons/react/24/outline';
import {Art, Container, PageHead, TwoCol} from '../shell';
import {GIFTS, POSTS, vnd} from '../data';
import {href} from '../router';

export function GiftList() {
  return (
    <Container gap={6}>
      <PageHead title="Giỏ quà trái cây" sub="Đóng gói sẵn, kèm thiệp viết tay, giao đúng giờ" crumbs={[['Trang chủ', '/trang-chu'], ['Giỏ quà']]} />
      <Grid columns={{minWidth: 260, max: 3}} gap={4}>
        {GIFTS.map(g => (
          <ClickableCard key={g.slug} label={g.name} href={href(`/gio-qua/${g.slug}`)} padding={0}>
            <VStack gap={0}>
              <Art kind={g.kind} />
              <VStack gap={2} padding={4}>
                <Text type="label" weight="semibold">{g.name}</Text>
                <Text type="supporting" color="secondary" maxLines={2}>{g.desc}</Text>
                <HStack justify="between" align="center"><Text type="large" weight="bold" color="accent">{vnd(g.price)}</Text><Badge variant="neutral" label={`${g.items.length} loại quả`} /></HStack>
              </VStack>
            </VStack>
          </ClickableCard>
        ))}
      </Grid>
    </Container>
  );
}

export function GiftDetail({slug}: {slug: string}) {
  const g = GIFTS.find(x => x.slug === slug) ?? GIFTS[0];
  return (
    <Container gap={6}>
      <PageHead title={g.name} crumbs={[['Trang chủ', '/trang-chu'], ['Giỏ quà', '/gio-qua'], [g.name]]} />
      <Grid columns={{minWidth: 320, max: 2}} gap={6} align="start">
        <Card padding={0}><Art kind={g.kind} ratio={1} /></Card>
        <VStack gap={4}>
          <Text type="display-3" weight="bold" color="accent">{vnd(g.price)}</Text>
          <Text color="secondary">{g.desc}</Text>
          <Card variant="muted" padding={4}>
            <VStack gap={2}>
              <Text type="label" weight="semibold">Thành phần trong giỏ</Text>
              <List hasDividers density="compact">
                {g.items.map(([n, q]) => <ListItem key={n} label={n} startContent={<Icon icon={CheckIcon} size="sm" color="accent" />} endContent={<Text color="secondary">{q}</Text>} />)}
              </List>
            </VStack>
          </Card>
          <TextArea label="Lời chúc trên thiệp" isOptional value="Chúc gia đình sức khoẻ và bình an!" onChange={() => {}} rows={2} />
          <HStack gap={3} wrap="wrap"><Button label="Thêm vào giỏ" variant="primary" size="lg" icon={<Icon icon={GiftIcon} size="lg" />} /><Button label="Mua ngay" size="lg" href={href('/thanh-toan')} /></HStack>
          <Banner status="info" title="Có thể đổi thành phần" description="Nhắn cửa hàng nếu muốn đổi loại quả hoặc tăng giảm ngân sách." />
        </VStack>
      </Grid>
    </Container>
  );
}

export function PostPage({slug}: {slug: string}) {
  const p = POSTS[slug] ?? POSTS['giao-hang'];
  return (
    <Container narrow={760} gap={5}>
      <PageHead title={p.title} crumbs={[['Trang chủ', '/trang-chu'], ['Chính sách'], [p.title]]} sub="Cập nhật lần cuối 15/11/2026" />
      <Divider />
      <VStack gap={4}>{p.body.map((t, i) => <Text key={i} type="large" color="secondary">{t}</Text>)}</VStack>
      <Divider />
      <HStack gap={3} wrap="wrap">
        {Object.entries(POSTS).filter(([k]) => k !== slug).map(([k, v]) => <Button key={k} label={v.title} variant="secondary" href={href(`/bai-viet/${k}`)} />)}
      </HStack>
    </Container>
  );
}

export function ContactPage() {
  const [sent, setSent] = useState(false);
  return (
    <Container gap={6}>
      <PageHead title="Liên hệ" sub="Chúng tôi trả lời trong vòng 30 phút trong giờ mở cửa." crumbs={[['Trang chủ', '/trang-chu'], ['Liên hệ']]} />
      <TwoCol
        main={
          <Card padding={5}>
            {sent ? <Banner status="success" title="Đã gửi tin nhắn" description="Cảm ơn bạn! Cửa hàng sẽ liên hệ lại sớm." /> : (
              <FormLayout>
                <Grid columns={{minWidth: 220, max: 2}} gap={4}>
                  <TextInput label="Họ và tên" isRequired value="" onChange={() => {}} />
                  <TextInput label="Số điện thoại" isRequired type="tel" value="" onChange={() => {}} />
                </Grid>
                <TextArea label="Nội dung" isRequired value="" onChange={() => {}} rows={5} />
                <HStack><Button label="Gửi tin nhắn" variant="primary" size="lg" onClick={() => setSent(true)} /></HStack>
              </FormLayout>
            )}
          </Card>
        }
        side={
          <Card padding={5} variant="muted">
            <VStack gap={4}>
              <Item startContent={<Icon icon={PhoneIcon} color="accent" />} label="Hotline" description="0912 345 678 (Zalo)" />
              <Item startContent={<Icon icon={MapPinIcon} color="accent" />} label="Cửa hàng" description="68 Triệu Việt Vương, Hai Bà Trưng, Hà Nội" />
              <Item startContent={<Icon icon={ClockIcon} color="accent" />} label="Giờ mở cửa" description="07:00 – 21:00 hằng ngày" />
            </VStack>
          </Card>
        }
      />
    </Container>
  );
}

export function NotFound() {
  return (
    <Container gap={6}>
      <EmptyState icon={<Icon icon={MagnifyingGlassIcon} size="lg" />} title="404 — Không tìm thấy trang" description="Đường dẫn này không tồn tại hoặc sản phẩm đã ngừng bán." actions={<HStack gap={3}><Button size="lg" label="Về trang chủ" variant="primary" href={href('/trang-chu')} /><Button label="Xem sản phẩm" href={href('/san-pham')} /></HStack>} />
    </Container>
  );
}

export function ErrorState() {
  return (
    <Container gap={6}>
      <PageHead title="Trạng thái lỗi" sub="Các thông báo lỗi dùng chung trên website" />
      <Banner status="error" title="Không tải được danh sách sản phẩm" description="Kết nối mạng không ổn định. Vui lòng thử lại." collapsible={false}><Button label="Thử lại" size="lg" /></Banner>
      <Banner status="warning" icon={<Icon icon={ExclamationTriangleIcon} size="sm" />} title="Một số mặt hàng trong giỏ đã thay đổi giá" description="Giá mới đã được cập nhật. Xem lại giỏ hàng trước khi thanh toán." />
      <EmptyState icon={<Icon icon={ExclamationTriangleIcon} size="lg" />} title="Đã có lỗi xảy ra" description="Chúng tôi chưa thể xử lý yêu cầu của bạn. Mã lỗi: E-5003." actions={<Button size="lg" label="Tải lại trang" variant="primary" />} />
    </Container>
  );
}

export function LoadingState() {
  return (
    <Container gap={6}>
      <PageHead title="Trạng thái đang tải" sub="Khung xương hiển thị trong lúc dữ liệu về" />
      <Center axis="horizontal"><Spinner size="lg" label="Đang tải sản phẩm…" /></Center>
      <Grid columns={{minWidth: 220, max: 4}} gap={4}>
        {Array.from({length: 8}).map((_, i) => (
          <VStack key={i} gap={2}><Skeleton width="100%" height={160} index={i} /><Skeleton width="70%" height={16} index={i} /><Skeleton width="40%" height={16} index={i} /></VStack>
        ))}
      </Grid>
    </Container>
  );
}
