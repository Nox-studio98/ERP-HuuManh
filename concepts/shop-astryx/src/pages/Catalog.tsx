import {useMemo, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Token} from '@astryxdesign/core/Token';
import {MagnifyingGlassIcon, FunnelIcon} from '@heroicons/react/24/outline';
import {Container, PageHead, ProductCard} from '../shell';
import {GROUPS, ORIGINS, PRODUCTS} from '../data';
import {useQuery} from '../router';

export function Catalog({empty}: {empty?: boolean}) {
  const q0 = useQuery();
  const [q, setQ] = useState(empty ? 'sầu riêng vàng' : (q0.get('q') ?? ''));
  const [group, setGroup] = useState<string | null>(q0.get('nhom'));
  const [origin, setOrigin] = useState<string | null>(null);
  const [price, setPrice] = useState('all');
  const [sort, setSort] = useState('noi-bat');

  const list = useMemo(() => {
    let l = PRODUCTS.filter(p => (!group || p.group === group) && (!origin || p.origin === origin) && p.name.toLowerCase().includes(q.trim().toLowerCase()));
    if (price === 'lt100') l = l.filter(p => p.pricePerKg < 100000);
    if (price === '100-200') l = l.filter(p => p.pricePerKg >= 100000 && p.pricePerKg <= 200000);
    if (price === 'gt200') l = l.filter(p => p.pricePerKg > 200000);
    if (sort === 'gia-tang') l = [...l].sort((a, b) => a.pricePerKg - b.pricePerKg);
    if (sort === 'gia-giam') l = [...l].sort((a, b) => b.pricePerKg - a.pricePerKg);
    return l;
  }, [q, group, origin, price, sort]);
  const reset = () => { setQ(''); setGroup(null); setOrigin(null); setPrice('all'); setSort('noi-bat'); };
  const active = [group, origin, price !== 'all' ? price : null, q || null].filter(Boolean).length;

  return (
    <Container gap={6}>
      <PageHead title="Tất cả trái cây" sub={`${list.length} sản phẩm · giao trong ngày tại Hà Nội`} crumbs={[['Trang chủ', '/trang-chu'], ['Sản phẩm']]} />
      <Card variant="muted">
        <VStack gap={4}>
          <TextInput label="Tìm trái cây" isLabelHidden placeholder="Tìm táo, cam, sầu riêng…" value={q} onChange={setQ} startIcon={<Icon icon={MagnifyingGlassIcon} size="sm" />} hasClear type="search" />
          <Grid columns={{minWidth: 170, max: 4}} gap={3}>
            <Selector label="Nhóm" placeholder="Tất cả nhóm" hasClear value={group} onChange={setGroup} options={GROUPS.map(g => ({value: g, label: g}))} />
            <Selector label="Xuất xứ" placeholder="Mọi xuất xứ" hasClear value={origin} onChange={setOrigin} options={ORIGINS.map(g => ({value: g, label: g}))} />
            <Selector label="Giá mỗi ký" value={price} onChange={v => setPrice(v ?? 'all')} options={[{value: 'all', label: 'Mọi mức giá'}, {value: 'lt100', label: 'Dưới 100.000đ'}, {value: '100-200', label: '100.000đ – 200.000đ'}, {value: 'gt200', label: 'Trên 200.000đ'}]} />
            <Selector label="Sắp xếp" value={sort} onChange={v => setSort(v ?? 'noi-bat')} options={[{value: 'noi-bat', label: 'Nổi bật'}, {value: 'gia-tang', label: 'Giá thấp đến cao'}, {value: 'gia-giam', label: 'Giá cao đến thấp'}]} />
          </Grid>
          {active > 0 && (
            <HStack gap={2} wrap="wrap" align="center">
              <Icon icon={FunnelIcon} size="sm" color="secondary" />
              {group && <Token label={group} onRemove={() => setGroup(null)} />}
              {origin && <Token label={origin} onRemove={() => setOrigin(null)} />}
              {q && <Token label={`“${q}”`} onRemove={() => setQ('')} />}
              <Button label="Xoá bộ lọc" variant="ghost" size="sm" onClick={reset} />
            </HStack>
          )}
        </VStack>
      </Card>
      {list.length === 0 ? (
        <EmptyState icon={<Icon icon={MagnifyingGlassIcon} size="lg" />} title="Không tìm thấy sản phẩm phù hợp" description={`Chưa có kết quả cho “${q || 'bộ lọc hiện tại'}”. Hãy thử từ khoá khác hoặc bỏ bớt bộ lọc.`} actions={<Button size="lg" label="Xoá bộ lọc" variant="primary" onClick={reset} />} />
      ) : (
        <Grid columns={{minWidth: 220, max: 4}} gap={4}>{list.map(p => <ProductCard key={p.slug} p={p} />)}</Grid>
      )}
    </Container>
  );
}
