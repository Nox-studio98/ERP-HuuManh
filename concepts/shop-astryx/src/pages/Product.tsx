import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Badge} from '@astryxdesign/core/Badge';
import {Icon} from '@astryxdesign/core/Icon';
import {Banner} from '@astryxdesign/core/Banner';
import {Divider} from '@astryxdesign/core/Divider';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Collapsible, CollapsibleGroup} from '@astryxdesign/core/Collapsible';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {BellAlertIcon, ShoppingCartIcon, TruckIcon} from '@heroicons/react/24/outline';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Art, Container, PageHead, ProductCard, SectionHead, StickyBuy} from '../shell';
import {bySlug, kg, lineTotal, PRODUCTS, priceLabel, vnd} from '../data';
import {href} from '../router';

export function ProductPage({slug}: {slug: string}) {
  const p = bySlug(slug);
  const out = p.stock === 'het';
  const [g, setG] = useState(p.byWeight ? 1000 : 1);
  const [added, setAdded] = useState(false);
  const total = lineTotal(p, g);
  const narrow = useMediaQuery('(max-width: 767px)');
  return (
    <Container gap={8}>
      <PageHead title={p.name} crumbs={[['Trang chủ', '/trang-chu'], ['Sản phẩm', '/san-pham'], [p.group, `/san-pham?nhom=${encodeURIComponent(p.group)}`], [p.name]]} />
      <Grid columns={{minWidth: 320, max: 2}} gap={6} align="start">
        <Card padding={0}><Art kind={p.kind} ratio={narrow ? 1.8 : 1} /></Card>
        <VStack gap={5}>
          {!narrow && <HStack gap={2} wrap="wrap">
            {p.badge && <Badge variant="green" label={p.badge} />}
            <Badge variant="neutral" label={`Xuất xứ ${p.origin}`} />
            {p.stock === 'sap-het' && <Badge variant="warning" label="Sắp hết" />}
            {out && <Badge variant="neutral" label="Hết hàng" />}
          </HStack>}
          <VStack gap={1}>
            <Text type="display-3" weight="bold" color="accent">{priceLabel(p)}</Text>
            {p.byWeight && <Text type="supporting" color="secondary">{narrow ? `${p.origin} · cân theo ký, giá chốt theo cân thực tế` : 'Cân theo ký — giá cuối tính theo cân thực tế khi đóng gói.'}</Text>}
          </VStack>
          {!narrow && <Divider />}
          {out ? (
            <VStack gap={3}>
              <Banner status="warning" title="Sản phẩm tạm hết hàng" description="Dự kiến về hàng cuối tuần. Để lại số điện thoại, chúng tôi nhắn bạn ngay khi có hàng." />
              <HStack gap={3} wrap="wrap">
                <Button label="Báo tôi khi có hàng" variant="primary" size="lg" icon={<Icon icon={BellAlertIcon} size="lg" />} />
                <Button label="Xem trái cây khác" size="lg" href={href('/san-pham')} />
              </HStack>
            </VStack>
          ) : (
            <VStack gap={4}>
              {p.byWeight ? (
                <VStack gap={3}>
                  {!narrow && <Text type="label" weight="semibold">Chọn khối lượng</Text>}
                  <SegmentedControl label="Khối lượng" value={String(g)} onChange={v => setG(Number(v))}>
                    {[500, 1000, 2000, 3000].map(x => <SegmentedControlItem key={x} label={kg(x)} value={String(x)} />)}
                  </SegmentedControl>
                  <NumberInput label="Hoặc nhập số gram" value={g} onChange={setG} min={100} step={100} units="g" isIntegerOnly hasNumberSteppers width={200} />
                </VStack>
              ) : (
                <NumberInput label={`Số lượng (${p.unitLabel})`} value={g} onChange={setG} min={1} max={20} hasNumberSteppers width={200} />
              )}
              <Card variant="muted" padding={3}>
                <HStack justify="between" align="center">
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">{p.byWeight ? 'Tạm tính' : 'Thành tiền'}</Text>
                    <Text type="large" weight="bold">{vnd(total)}</Text>
                  </VStack>
                  {p.byWeight && <Badge variant="neutral" label="Cân thực tế có thể lệch ±5%" />}
                </HStack>
              </Card>
              {added && <Banner status="success" title="Đã thêm vào giỏ hàng" isDismissable onDismiss={() => setAdded(false)} />}
              <HStack gap={3} wrap="wrap">
                <Button label="Thêm vào giỏ" variant="primary" size="lg" icon={<Icon icon={ShoppingCartIcon} size="lg" />} onClick={() => setAdded(true)} />
                <Button label="Mua ngay" size="lg" href={href('/thanh-toan')} />
              </HStack>
            </VStack>
          )}
          <HStack gap={2} align="center"><Icon icon={TruckIcon} size="sm" color="secondary" /><Text type="supporting" color="secondary">Đặt trước 16:00 — nhận hàng trong ngày tại 12 quận nội thành.</Text></HStack>
          <Text type="body" color="secondary">{p.desc}</Text>
          <CollapsibleGroup>
            <Collapsible value="a" trigger={<Text type="label" weight="semibold">Thông tin sản phẩm</Text>} defaultIsOpen>
              <MetadataList>
                <MetadataListItem label="Xuất xứ">{p.origin}</MetadataListItem>
                <MetadataListItem label="Nhóm">{p.group}</MetadataListItem>
                <MetadataListItem label="Đơn vị bán">{p.byWeight ? 'Cân theo ký' : p.unitLabel}</MetadataListItem>
              </MetadataList>
            </Collapsible>
            <Collapsible value="b" trigger={<Text type="label" weight="semibold">Bảo quản</Text>}><Text type="body" color="secondary">Để nơi thoáng mát; trái mềm nên ăn trong 2–3 ngày, có thể bảo quản ngăn mát tủ lạnh.</Text></Collapsible>
            <Collapsible value="c" trigger={<Text type="label" weight="semibold">Giao hàng và đổi trả</Text>}><Text type="body" color="secondary">Báo trong 2 giờ nếu hàng dập, hỏng. Đổi sản phẩm mới hoặc hoàn tiền phần hàng lỗi.</Text></Collapsible>
          </CollapsibleGroup>
        </VStack>
      </Grid>
      {!out && <StickyBuy><VStack gap={0}><Text type="supporting" color="secondary">{p.byWeight ? `Tạm tính · ${kg(g)}` : 'Thành tiền'}</Text><Text type="large" weight="bold" color="accent">{vnd(total)}</Text></VStack><Button label="Thêm vào giỏ" variant="primary" size="lg" icon={<Icon icon={ShoppingCartIcon} size="lg" />} onClick={() => setAdded(true)} /></StickyBuy>}
      <VStack gap={4}>
        <SectionHead title="Sản phẩm liên quan" />
        <Grid columns={{minWidth: 220, max: 4}} gap={4}>
          {PRODUCTS.filter(x => x.slug !== p.slug && x.group === p.group || x.slug === 'cam-vinh').filter(x => x.slug !== p.slug).slice(0, 4).map(x => <ProductCard key={x.slug} p={x} />)}
        </Grid>
      </VStack>
    </Container>
  );
}
