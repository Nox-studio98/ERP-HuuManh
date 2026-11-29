import {useState} from 'react';
import * as stylex from '@stylexjs/stylex';
import {VStack, HStack, Stack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Badge} from '@astryxdesign/core/Badge';
import {Icon} from '@astryxdesign/core/Icon';
import {Banner} from '@astryxdesign/core/Banner';
import {Divider} from '@astryxdesign/core/Divider';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {BellAlertIcon, ShoppingCartIcon, TruckIcon, ScaleIcon, ArrowPathIcon} from '@heroicons/react/24/outline';
import {Art, Container, H1, PageHead, ProductCard, SectionHead, StickyBuy, onlyDesktop} from '../shell';
import {bySlug, kg, lineTotal, PRODUCTS, priceLabel, vnd} from '../data';
import {href} from '../router';
import {useMediaQuery} from '@astryxdesign/core/hooks';

const s = stylex.create({
  cols: {display: 'grid', alignItems: 'start', gap: 'var(--spacing-6)', gridTemplateColumns: {default: 'minmax(0, 1fr) minmax(0, 1fr)', '@media (max-width: 767px)': 'minmax(0, 1fr)'}},
  buy: {position: {default: 'sticky', '@media (max-width: 767px)': 'static'}, top: 140},
  gram: {width: 128, flexShrink: 0},
});

export function ProductPage({slug}: {slug: string}) {
  const p = bySlug(slug);
  const out = p.stock === 'het';
  const narrow = useMediaQuery('(max-width: 767px)');
  const [g, setG] = useState(p.byWeight ? 1000 : 1);
  const [added, setAdded] = useState(false);
  const [tab, setTab] = useState('mo-ta');
  const total = lineTotal(p, g);
  const tag = out ? <Badge variant="neutral" label="Hết hàng" /> : p.stock === 'sap-het' ? <Badge variant="orange" label="Sắp hết" /> : p.badge ? <Badge variant="green" label={p.badge} /> : null;
  return (
    <Container gap={6}>
      <PageHead title="" crumbs={[['Trang chủ', '/trang-chu'], ['Sản phẩm', '/san-pham'], [p.group, `/san-pham?nhom=${encodeURIComponent(p.group)}`], [p.name]]} />
      <Stack xstyle={s.cols}>
        <Card padding={0}><Art kind={p.kind} ratio={narrow ? 1.5 : 1} /></Card>
        <VStack gap={4} xstyle={s.buy}>
          <VStack gap={2}>
            <HStack gap={2} align="center" wrap="wrap">{tag}<Text type="supporting" color="secondary">{p.origin} · {p.group}</Text></HStack>
            <H1>{p.name}</H1>
          </VStack>
          <VStack gap={0.5}>
            <Text type="large" weight="semibold" color="accent" hasTabularNumbers>{priceLabel(p)}</Text>
            {p.byWeight && <Text type="supporting" color="secondary">Cân theo ký, giá chốt theo cân thực tế</Text>}
          </VStack>
          {out ? (
            <VStack gap={3}>
              <Banner status="warning" title="Sản phẩm tạm hết hàng" description="Dự kiến về hàng cuối tuần. Để lại số điện thoại để nhận thông báo khi có hàng." />
              <HStack gap={3} wrap="wrap">
                <Button label="Báo khi có hàng" variant="primary" size="lg" icon={<Icon icon={BellAlertIcon} size="sm" />} />
                <Button label="Xem sản phẩm khác" size="lg" href={href('/san-pham')} />
              </HStack>
            </VStack>
          ) : (
            <VStack gap={3}>
              {p.byWeight ? (
                <HStack gap={2} align="end">
                  <SegmentedControl label="Khối lượng" size="sm" value={String(g)} onChange={v => setG(Number(v))}>
                    {[500, 1000, 2000].map(x => <SegmentedControlItem key={x} label={kg(x)} value={String(x)} />)}
                  </SegmentedControl>
                  <Stack xstyle={s.gram}><NumberInput label="Số gram" isLabelHidden value={g} onChange={setG} min={100} step={100} units="g" isIntegerOnly hasNumberSteppers /></Stack>
                </HStack>
              ) : (
                <NumberInput label={`Số lượng (${p.unitLabel})`} value={g} onChange={setG} min={1} max={20} hasNumberSteppers width={160} />
              )}
              <HStack justify="between" align="center">
                <Text type="supporting" color="secondary">{p.byWeight ? `Tạm tính cho ${kg(g)}` : 'Thành tiền'}</Text>
                <Text type="large" weight="semibold" hasTabularNumbers>{vnd(total)}</Text>
              </HStack>
              {added && <Banner status="success" title="Đã thêm vào giỏ hàng" isDismissable onDismiss={() => setAdded(false)} />}
              <Stack xstyle={onlyDesktop}>
                <HStack gap={3}>
                  <Button label="Thêm vào giỏ" variant="primary" size="lg" icon={<Icon icon={ShoppingCartIcon} size="sm" />} onClick={() => setAdded(true)} />
                  <Button label="Mua ngay" size="lg" href={href('/thanh-toan')} />
                </HStack>
              </Stack>
            </VStack>
          )}
          <Divider />
          <VStack gap={2}>
            {[[TruckIcon, 'Đặt trước 16:00, nhận trong ngày tại 12 quận nội thành Hà Nội'], [ScaleIcon, 'Cân lại khi đóng gói, hoàn phần chênh nếu cân nhẹ hơn'], [ArrowPathIcon, 'Đổi trả trong 24 giờ nếu hàng dập hoặc hỏng']].map(([ic, t]) => (
              <HStack key={String(t)} gap={2} align="start"><Icon icon={ic as typeof TruckIcon} size="sm" color="secondary" /><Text type="supporting" color="secondary">{String(t)}</Text></HStack>
            ))}
          </VStack>
        </VStack>
      </Stack>
      <VStack gap={3}>
        <TabList aria-label="Thông tin sản phẩm" value={tab} onChange={setTab} hasDivider isFullBleed>
          <Tab value="mo-ta" label="Mô tả" /><Tab value="bao-quan" label="Bảo quản" /><Tab value="giao-hang" label="Giao hàng" />
        </TabList>
        {tab === 'mo-ta' && (
          <VStack gap={3}>
            <Text type="body" color="secondary">{p.desc}</Text>
            <MetadataList columns="multi">
              <MetadataListItem label="Xuất xứ">{p.origin}</MetadataListItem>
              <MetadataListItem label="Nhóm">{p.group}</MetadataListItem>
              <MetadataListItem label="Đơn vị bán">{p.byWeight ? 'Cân theo ký' : p.unitLabel}</MetadataListItem>
            </MetadataList>
          </VStack>
        )}
        {tab === 'bao-quan' && <Text type="body" color="secondary">Để nơi thoáng mát; trái mềm nên dùng trong 2–3 ngày, có thể bảo quản ngăn mát tủ lạnh.</Text>}
        {tab === 'giao-hang' && <Text type="body" color="secondary">Giao trong ngày theo khung giờ chọn. Báo trong 2 giờ nếu hàng dập hoặc hỏng; đổi sản phẩm mới hoặc hoàn tiền phần hàng lỗi.</Text>}
      </VStack>
      {!out && <StickyBuy><VStack gap={0}><Text type="supporting" color="secondary">{p.byWeight ? `Tạm tính · ${kg(g)}` : 'Thành tiền'}</Text><Text type="large" weight="semibold" color="accent" hasTabularNumbers>{vnd(total)}</Text></VStack><Button label="Thêm vào giỏ" variant="primary" size="lg" icon={<Icon icon={ShoppingCartIcon} size="sm" />} onClick={() => setAdded(true)} /></StickyBuy>}
      <VStack gap={3}>
        <SectionHead title="Sản phẩm liên quan" />
        <Grid columns={{minWidth: 160, max: 5}} gap={3}>
          {PRODUCTS.filter(x => x.slug !== p.slug && (x.group === p.group || x.slug === 'cam-vinh' || x.slug === 'tao-fuji-han')).slice(0, 5).map(x => <ProductCard key={x.slug} p={x} />)}
        </Grid>
      </VStack>
    </Container>
  );
}
