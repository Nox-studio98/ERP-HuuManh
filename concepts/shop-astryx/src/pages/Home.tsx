import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Badge} from '@astryxdesign/core/Badge';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {TruckIcon, ScaleIcon, ShieldCheckIcon, SparklesIcon, GiftIcon, ArrowRightIcon} from '@heroicons/react/24/outline';
import {Art, Container, ProductCard, SectionHead} from '../shell';
import {GIFTS, GROUPS, GROUP_KIND, PRODUCTS, vnd} from '../data';
import {href} from '../router';

const PROMISES = [
  {icon: TruckIcon, t: 'Giao trong ngày', d: 'Chọn khung giờ 2 tiếng, 12 quận nội thành Hà Nội.'},
  {icon: ScaleIcon, t: 'Cân theo ký, minh bạch', d: 'Giá cuối tính theo cân thực tế, chênh bao nhiêu hiện rõ bấy nhiêu.'},
  {icon: ShieldCheckIcon, t: 'Đổi trả trong 2 giờ', d: 'Dập, hỏng hay không đúng mô tả: đổi mới hoặc hoàn tiền.'},
  {icon: SparklesIcon, t: 'Tích điểm mỗi đơn', d: 'Quy đổi điểm thành giảm giá cho lần mua sau.'},
];

export function Home() {
  return (
    <Container gap={10}>
      <Card variant="green" padding={0}>
        <Grid columns={{minWidth: 320, max: 2}} gap={0} align="stretch">
          <VStack gap={4} padding={6} hAlign="start">
            <Badge variant="green" label="Mùa cherry và nho mẫu đơn" />
            <Heading level={1} type="display-3">Trái cây tươi, cân đúng ký, giao ngay trong ngày</Heading>
            <Text type="large" color="secondary">Tuyển chọn từ nhà vườn Việt Nam và nhập khẩu chính ngạch. Đặt trước 16:00, nhận hàng trong ngày.</Text>
            <HStack gap={3} wrap="wrap">
              <Button label="Mua trái cây" variant="primary" size="lg" href={href('/san-pham')} endContent={<Icon icon={ArrowRightIcon} color="inherit" />} />
              <Button label="Xem giỏ quà" size="lg" href={href('/gio-qua')} icon={<Icon icon={GiftIcon} size="lg" />} />
            </HStack>
          </VStack>
          <Card padding={0} variant="transparent"><Art kind="tao" ratio={5 / 4} /></Card>
        </Grid>
      </Card>

      <VStack gap={4}>
        <SectionHead title="Danh mục" to="/san-pham" />
        <Grid columns={{minWidth: 150, max: 5}} gap={3}>
          {GROUPS.map(g => (
            <ClickableCard key={g} label={g} href={href(`/san-pham?nhom=${encodeURIComponent(g)}`)} padding={0}>
              <VStack gap={0}>
                <Art kind={GROUP_KIND[g]} ratio={3 / 2} />
                <VStack padding={3}><Text type="label" weight="semibold">{g}</Text></VStack>
              </VStack>
            </ClickableCard>
          ))}
        </Grid>
      </VStack>

      <VStack gap={4}>
        <SectionHead title="Sản phẩm nổi bật" sub="Được khách chọn nhiều nhất tuần này" to="/san-pham" />
        <Grid columns={{minWidth: 220, max: 4}} gap={4}>
          {PRODUCTS.slice(0, 8).map(p => <ProductCard key={p.slug} p={p} />)}
        </Grid>
      </VStack>

      <Grid columns={{minWidth: 240, max: 4}} gap={4}>
        {PROMISES.map(x => (
          <Card key={x.t} variant="muted">
            <VStack gap={2}>
              <Icon icon={x.icon} size="lg" color="accent" />
              <Heading level={3}>{x.t}</Heading>
              <Text type="body" color="secondary">{x.d}</Text>
            </VStack>
          </Card>
        ))}
      </Grid>

      <VStack gap={4}>
        <SectionHead title="Giỏ quà biếu tặng" sub="Đóng gói sẵn, kèm thiệp, giao đúng giờ" to="/gio-qua" />
        <Grid columns={{minWidth: 260, max: 4}} gap={4}>
          {GIFTS.map(g => (
            <ClickableCard key={g.slug} label={g.name} href={href(`/gio-qua/${g.slug}`)} padding={0}>
              <VStack gap={0}>
                <Art kind={g.kind} />
                <VStack gap={1} padding={3}>
                  <Text type="label" weight="semibold">{g.name}</Text>
                  <Text type="large" weight="bold" color="accent">{vnd(g.price)}</Text>
                </VStack>
              </VStack>
            </ClickableCard>
          ))}
        </Grid>
      </VStack>
    </Container>
  );
}
