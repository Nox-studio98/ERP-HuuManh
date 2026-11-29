import {VStack, HStack, Stack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Badge} from '@astryxdesign/core/Badge';
import {Divider} from '@astryxdesign/core/Divider';
import {Center} from '@astryxdesign/core/Center';
import * as stylex from '@stylexjs/stylex';
import {TruckIcon, ScaleIcon, ArrowPathIcon, BanknotesIcon, PhotoIcon} from '@heroicons/react/24/outline';
import {onlyDesktop, Art as Art2, Container, CatChip, H1, ProductCard, SectionHead} from '../shell';
import {GIFTS, GROUPS, GROUP_KIND, PRODUCTS, vnd} from '../data';
import {href} from '../router';

const s = stylex.create({
  banner: {minHeight: {default: 280, '@media (max-width: 767px)': 0}},
  ph: {minHeight: {default: 280, '@media (max-width: 767px)': 120}, width: '100%'},
});

const BENEFITS = [
  {icon: TruckIcon, t: 'Giao trong ngày tại Hà Nội', d: 'Khung giờ 2 tiếng, 12 quận nội thành'},
  {icon: ScaleIcon, t: 'Cân đúng, hoàn tiền chênh', d: 'Giá cuối tính theo cân thực tế'},
  {icon: ArrowPathIcon, t: 'Đổi trả trong 24 giờ', d: 'Hàng dập, hỏng được đổi hoặc hoàn tiền'},
  {icon: BanknotesIcon, t: 'COD hoặc chuyển khoản', d: 'COD đến 2.000.000đ, VietQR tự xác nhận'},
];

export function Home() {
  return (
    <Container gap={8}>
      <Card padding={0}>
        <Grid columns={{minWidth: 320, max: 2}} gap={0} align="stretch">
          <VStack gap={3} padding={6} hAlign="start" vAlign="center" xstyle={s.banner}>
            <Badge variant="neutral" label="Cherry Mỹ vào mùa" />
            <H1>Trái cây tươi, giao trong ngày tại Hà Nội</H1>
            <Text type="body" color="secondary">Đặt trước 16:00, nhận hàng trong ngày. Hàng cân theo ký, giá chốt theo cân thực tế.</Text>
            <HStack gap={3} wrap="wrap">
              <Button label="Mua hàng" variant="primary" size="lg" href={href("/san-pham")} />
              <Button label="Giỏ quà" size="lg" href={href('/gio-qua')} />
            </HStack>
          </VStack>
          <Card padding={0} variant="transparent" xstyle={s.ph}>
            <Center axis="both" height="100%" minHeight={120}>
              <VStack gap={1} hAlign="center">
                <Icon icon={PhotoIcon} size="lg" color="secondary" />
                <Text type="supporting" color="secondary">Ảnh banner 1600×600 (giữ chỗ)</Text>
              </VStack>
            </Center>
          </Card>
        </Grid>
      </Card>

      <Card padding={3}>
        <Grid columns={{minWidth: 150, max: 4}} gap={4}>
          {BENEFITS.map(b => (
            <HStack key={b.t} gap={3} align="start">
              <Icon icon={b.icon} size="md" color="accent" />
              <VStack gap={0.5}><Text type="label" weight="semibold">{b.t}</Text><Stack xstyle={onlyDesktop}><Text type="supporting" color="secondary">{b.d}</Text></Stack></VStack>
            </HStack>
          ))}
        </Grid>
      </Card>

      <VStack gap={3}>
        <SectionHead title="Danh mục" />
        <Grid columns={{minWidth: 150, max: 5}} gap={2}>
          {GROUPS.map(g => <CatChip key={g} kind={GROUP_KIND[g]} label={g} to={`/san-pham?nhom=${encodeURIComponent(g)}`} />)}
        </Grid>
      </VStack>

      <VStack gap={4}>
        <SectionHead title="Sản phẩm nổi bật" sub="Được chọn nhiều trong tuần" to="/san-pham" />
        <Grid columns={{minWidth: 160, max: 5}} gap={3}>
          {PRODUCTS.slice(0, 10).map(p => <ProductCard key={p.slug} p={p} />)}
        </Grid>
      </VStack>

      <VStack gap={4}>
        <SectionHead title="Giỏ quà biếu tặng" sub="Đóng gói sẵn, kèm thiệp, giao đúng giờ" to="/gio-qua" />
        <Grid columns={{minWidth: 160, max: 4}} gap={3}>
          {GIFTS.map(g => (
            <Card key={g.slug} padding={0}>
              <VStack gap={0}>
                <Stack><Art2 kind={g.kind} /></Stack>
                <VStack gap={1} padding={3}>
                  <Text type="label" weight="medium" maxLines={2}>{g.name}</Text>
                  <Text type="large" weight="semibold" color="accent" hasTabularNumbers>{vnd(g.price)}</Text>
                  <Button label="Xem chi tiết" variant="secondary" width="100%" href={href(`/gio-qua/${g.slug}`)} />
                </VStack>
              </VStack>
            </Card>
          ))}
        </Grid>
      </VStack>
      <Divider />
    </Container>
  );
}
