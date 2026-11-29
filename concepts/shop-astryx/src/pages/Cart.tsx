import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Icon} from '@astryxdesign/core/Icon';
import {Divider} from '@astryxdesign/core/Divider';
import {Banner} from '@astryxdesign/core/Banner';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Badge} from '@astryxdesign/core/Badge';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {ShoppingCartIcon, TrashIcon, ArrowRightIcon, TruckIcon} from '@heroicons/react/24/outline';
import {Art, Container, PageHead, TwoCol, grow, H2} from '../shell';
import {bySlug, CART, FREE_SHIP, kg, lineTotal, SHIP_FEE, vnd, type CartLine} from '../data';
import {href} from '../router';

export function SummaryRows({lines, extra}: {lines: CartLine[]; extra?: {label: string; value: string}[]}) {
  const sub = lines.reduce((a, l) => a + lineTotal(bySlug(l.slug), l.grams), 0);
  const ship = sub >= FREE_SHIP ? 0 : SHIP_FEE;
  return (
    <VStack gap={2}>
      <HStack justify="between"><Text color="secondary">Tạm tính ({lines.length} mặt hàng)</Text><Text weight="medium">{vnd(sub)}</Text></HStack>
      <HStack justify="between"><Text color="secondary">Phí giao hàng</Text><Text weight="medium">{ship ? vnd(ship) : 'Miễn phí'}</Text></HStack>
      {extra?.map(e => <HStack key={e.label} justify="between"><Text color="secondary">{e.label}</Text><Text weight="medium">{e.value}</Text></HStack>)}
      <Divider />
      <HStack justify="between" align="center"><Text type="large" weight="semibold">Tổng tạm tính</Text><Text type="large" weight="bold" color="accent">{vnd(sub + ship)}</Text></HStack>
      <Text type="supporting" color="secondary">Giá hàng cân theo ký là tạm tính, chốt theo cân thực tế.</Text>
    </VStack>
  );
}

export function CartPage({empty}: {empty?: boolean}) {
  const [lines, setLines] = useState<CartLine[]>(empty ? [] : CART);
  const sub = lines.reduce((a, l) => a + lineTotal(bySlug(l.slug), l.grams), 0);
  const set = (slug: string, grams: number) => setLines(ls => ls.map(l => (l.slug === slug ? {...l, grams} : l)));
  if (lines.length === 0)
    return (
      <Container gap={6}>
        <PageHead title="Giỏ hàng" />
        <EmptyState icon={<Icon icon={ShoppingCartIcon} size="lg" />} title="Giỏ hàng trống" description="Chọn sản phẩm để bắt đầu. Đơn từ 300.000đ được miễn phí giao hàng." actions={<Button size="lg" label="Mua trái cây" variant="primary" href={href('/san-pham')} />} />
      </Container>
    );
  return (
    <Container gap={6}>
      <PageHead title="Giỏ hàng" sub={`${lines.length} mặt hàng`} crumbs={[['Trang chủ', '/trang-chu'], ['Giỏ hàng']]} />
      <TwoCol main={<>
          {sub < FREE_SHIP ? (
            <Card padding={4}><VStack gap={2}><Text type="label" weight="semibold">Mua thêm {vnd(FREE_SHIP - sub)} để được miễn phí giao hàng</Text><ProgressBar label="Tiến độ miễn phí giao" isLabelHidden value={sub} max={FREE_SHIP} /></VStack></Card>
          ) : <HStack gap={2} align="center"><Icon icon={TruckIcon} size="sm" color="accent" /><Text type="supporting" color="secondary">Đơn của bạn được miễn phí giao hàng</Text></HStack>}
          {lines.map(l => {
            const p = bySlug(l.slug);
            return (
              <Card key={l.slug} padding={3}>
                <HStack gap={4} align="start">
                  <VStack width={72}><Card padding={0}><Art kind={p.kind} ratio={1} /></Card></VStack>
                  <VStack gap={2} xstyle={grow}>
                    <HStack justify="between" align="start" gap={2}>
                      <VStack gap={0.5}><Text type="label" weight="semibold">{p.name}</Text><Text type="supporting" color="secondary">{p.byWeight ? `${vnd(p.pricePerKg)}/kg · ${kg(l.grams)}` : `${vnd(p.packPrice ?? 0)}/${p.unitLabel}`}</Text></VStack>
                      <IconButton label={`Xoá ${p.name}`} variant="ghost" size="sm" icon={<Icon icon={TrashIcon} size="sm" />} onClick={() => setLines(ls => ls.filter(x => x.slug !== l.slug))} />
                    </HStack>
                    {p.byWeight && <Text type="supporting" color="secondary">Cân theo ký, giá tạm tính</Text>}
                    <HStack justify="between" align="center" gap={3} wrap="wrap">
                      <NumberInput label={p.byWeight ? 'Số gram' : 'Số lượng'} isLabelHidden value={l.grams} onChange={v => set(l.slug, v)} min={p.byWeight ? 100 : 1} step={p.byWeight ? 100 : 1} units={p.byWeight ? 'g' : 'hộp'} isIntegerOnly hasNumberSteppers width={170} />
                      <Text type="large" weight="bold">{vnd(lineTotal(p, l.grams))}</Text>
                    </HStack>
                  </VStack>
                </HStack>
              </Card>
            );
          })}
        </>} side={
        <Card padding={5}>
          <VStack gap={4}>
            <H2>Tóm tắt đơn hàng</H2>
            <SummaryRows lines={lines} />
            <Button label="Thanh toán" variant="primary" size="lg" width="100%" href={href('/thanh-toan')} endContent={<Icon icon={ArrowRightIcon} color="inherit" />} />
            <Button label="Tiếp tục mua sắm" variant="ghost" width="100%" href={href('/san-pham')} />
          </VStack>
        </Card>} />
    </Container>
  );
}
