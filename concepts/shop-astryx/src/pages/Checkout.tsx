import {useState} from 'react';
import {VStack, HStack, Stack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Banner} from '@astryxdesign/core/Banner';
import {Divider} from '@astryxdesign/core/Divider';
import {Stepper, Step} from '@astryxdesign/core/Stepper';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Switch} from '@astryxdesign/core/Switch';
import {Badge} from '@astryxdesign/core/Badge';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {ArrowLeftIcon, ArrowRightIcon} from '@heroicons/react/24/outline';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Art, Container, PageHead, TwoCol, grow, H2, onlyDesktop, onlyMobile, Notice} from '../shell';
import {SummaryRows} from './Cart';
import {bySlug, CART, COD_LIMIT, DISTRICTS, kg, lineTotal, SLOTS, vnd} from '../data';
import {go, href, useQuery} from '../router';

export function CheckoutPage() {
  const q = useQuery();
  const loi = q.get('loi');
  const [step, setStep] = useState(Number(q.get('b') ?? (loi === 'cod' ? 2 : loi === 'khu-vuc' ? 0 : 0)));
  const [name, setName] = useState('Nguyễn Thu Hà');
  const [phone, setPhone] = useState('0912 345 678');
  const [email, setEmail] = useState('');
  const [addr, setAddr] = useState('Số 12 ngõ 34 Trần Thái Tông');
  const [dist, setDist] = useState<string | null>(loi === 'khu-vuc' ? 'Gia Lâm' : 'Cầu Giấy');
  const [day, setDay] = useState('hom-nay');
  const [slot, setSlot] = useState('14-16');
  const [pay, setPay] = useState(loi === 'cod' ? 'cod' : 'vietqr');
  const [points, setPoints] = useState(false);
  const bad = dist !== null && !DISTRICTS.includes(dist);
  const big = loi === 'cod';
  const lines = big ? [...CART, {slug: 'sau-rieng-ri6', grams: 12000}] : CART;
  const total = lines.reduce((a, l) => a + lineTotal(bySlug(l.slug), l.grams), 0);
  const codBlocked = pay === 'cod' && (big || total > COD_LIMIT);
  const next = () => setStep(s => Math.min(3, s + 1));
  const blocked = (step === 0 && bad) || (step === 2 && codBlocked);

  const districts = [...DISTRICTS.map(d => ({value: d, label: d})), ...(loi === 'khu-vuc' ? [{value: 'Gia Lâm', label: 'Gia Lâm'}] : [])];
  const bodies = [
    <FormLayout key="0">
      <Notice status="info" title="Bạn đang đặt hàng không cần tài khoản" description="Đăng nhập để dùng sổ địa chỉ, tích điểm và xem lịch sử đơn."><Button label="Đăng nhập" size="lg" href={href('/dang-nhap')} /></Notice>
      <Grid columns={{minWidth: 220, max: 2}} gap={4}>
        <TextInput label="Họ và tên" isRequired value={name} onChange={setName} autoComplete="name" />
        <TextInput label="Số điện thoại" isRequired type="tel" inputMode="tel" value={phone} onChange={setPhone} autoComplete="tel" />
      </Grid>
      <TextInput label="Email" isOptional type="email" value={email} onChange={setEmail} description="Để nhận biên nhận. Không bắt buộc." />
      <TextInput label="Địa chỉ giao hàng" isRequired value={addr} onChange={setAddr} placeholder="Số nhà, ngõ, đường" />
      <Selector label="Quận / huyện" isRequired placeholder="Chọn quận/huyện…" options={districts} value={dist ?? undefined} onChange={v => setDist(v)} status={bad ? {type: 'error', message: 'Rất tiếc, Gia Lâm chưa nằm trong khu vực giao hàng. Chúng tôi giao 12 quận nội thành.'} : undefined} />
      {bad && <Banner status="error" title="Khu vực chưa được hỗ trợ" description="Bạn có thể đổi sang địa chỉ khác trong 12 quận: Ba Đình, Hoàn Kiếm, Tây Hồ, Long Biên, Cầu Giấy, Đống Đa, Hai Bà Trưng, Hoàng Mai, Thanh Xuân, Nam Từ Liêm, Bắc Từ Liêm, Hà Đông." />}
      <TextArea label="Ghi chú cho người giao" isOptional value="" onChange={() => {}} rows={2} />
    </FormLayout>,
    <VStack gap={5} key="1">
      <SegmentedControl label="Ngày giao" layout="fill" value={day} onChange={setDay}>
        <SegmentedControlItem value="hom-nay" label="Hôm nay" />
        <SegmentedControlItem value="ngay-mai" label="Ngày mai" />
        <SegmentedControlItem value="ngay-kia" label="01/12" />
      </SegmentedControl>
      <RadioList label="Khung giờ giao" isLabelHidden value={slot} onChange={setSlot}>
        {SLOTS.map(x => <RadioListItem key={x.v} value={x.v} label={x.label} isDisabled={x.note === 'Đã đầy'} endContent={<Badge variant={x.note === 'Còn chỗ' ? 'green' : x.note === 'Sắp đầy' ? 'orange' : 'neutral'} label={x.note} />} />)}
      </RadioList>
      <Text type="supporting" color="secondary">Giao tới quận {dist}. Shipper gọi trước 15 phút khi gần đến.</Text>
    </VStack>,
    <VStack gap={5} key="2">
      <RadioList label="Phương thức thanh toán" isLabelHidden value={pay} onChange={setPay}>
        <RadioListItem value="vietqr" label="Chuyển khoản VietQR (khuyên dùng)" description="Quét mã bằng ứng dụng ngân hàng, xác nhận tự động trong vài giây." />
        <RadioListItem value="cod" label="Thanh toán khi nhận hàng (COD)" description={`Áp dụng cho đơn đến ${vnd(COD_LIMIT)}.`} />
      </RadioList>
      {codBlocked && <Notice status="error" title="Đơn vượt hạn mức COD" description={`Đơn từ ${vnd(COD_LIMIT)} trở lên chỉ thanh toán bằng chuyển khoản VietQR.`}><Button label="Chuyển sang VietQR" size="lg" onClick={() => setPay('vietqr')} /></Notice>}
      <Divider />
      <Switch label="Dùng 120 điểm thành viên (giảm 12.000đ)" description="Đăng nhập để sử dụng điểm tích luỹ." value={points} onChange={setPoints} isDisabled />
    </VStack>,
    <VStack gap={4} key="3">
      <MetadataList title="Người nhận" columns="single">
        <MetadataListItem label="Họ tên">{name}</MetadataListItem>
        <MetadataListItem label="Điện thoại">{phone}</MetadataListItem>
        <MetadataListItem label="Địa chỉ">{addr}, {dist}, Hà Nội</MetadataListItem>
        <MetadataListItem label="Giao hàng">{SLOTS.find(x => x.v === slot)?.label}, {day === 'hom-nay' ? 'hôm nay 29/11' : 'ngày mai 30/11'}</MetadataListItem>
        <MetadataListItem label="Thanh toán">{pay === 'cod' ? 'Thanh toán khi nhận hàng' : 'Chuyển khoản VietQR'}</MetadataListItem>
      </MetadataList>
      <Banner status="info" title="Giá hàng cân theo ký là tạm tính" description="Sau khi cân, nếu tổng chênh hơn 5% chúng tôi sẽ nhờ bạn xác nhận lại giá trước khi giao." />
      <Text type="supporting" color="secondary">Khi đặt hàng, bạn đồng ý để Rau Huy Hùng xử lý dữ liệu cá nhân nhằm giao hàng theo Nghị định 13/2023/NĐ-CP.</Text>
    </VStack>,
  ];

  const sum = lines.reduce((a, l) => a + lineTotal(bySlug(l.slug), l.grams), 0);
  const orderBox = (
    <VStack gap={4}>
      {lines.map(l => {
        const p = bySlug(l.slug);
        return (
          <HStack key={l.slug} gap={3} align="center">
            <VStack width={48}><Card padding={0}><Art kind={p.kind} ratio={1} /></Card></VStack>
            <VStack gap={0.5} xstyle={grow}><Text type="label" maxLines={1}>{p.name}</Text><Text type="supporting" color="secondary">{p.byWeight ? kg(l.grams) : `${l.grams} ${p.unitLabel}`}</Text></VStack>
            <Text weight="medium" hasTabularNumbers>{vnd(lineTotal(p, l.grams))}</Text>
          </HStack>
        );
      })}
      <Divider />
      <SummaryRows lines={lines} />
    </VStack>
  );
  return (
    <Container gap={5}>
      <PageHead title="Thanh toán" crumbs={[['Trang chủ', '/trang-chu'], ['Giỏ hàng', '/gio-hang'], ['Thanh toán']]} />
      <Stepper activeStep={step} density="compact" label="Các bước thanh toán" onStepClick={i => i < step && setStep(i)}>
        <Step step={0} label="Thông tin" />
        <Step step={1} label="Khung giờ giao" />
        <Step step={2} label="Thanh toán" />
        <Step step={3} label="Xác nhận" />
      </Stepper>
      <Stack xstyle={onlyMobile}>
        <Card padding={3}>
          <Collapsible defaultIsOpen={false} trigger={<Text type="label" weight="semibold">{`Đơn hàng (${lines.length}) · ${vnd(sum)}`}</Text>}>{orderBox}</Collapsible>
        </Card>
      </Stack>
      <TwoCol
        main={
          <Card padding={4}>
            <VStack gap={4}>
              <H2>{['Thông tin nhận hàng', 'Chọn khung giờ giao', 'Phương thức thanh toán', 'Xem lại và đặt hàng'][step]}</H2>
              {bodies[step]}
              <HStack justify="between" gap={3}>
                <Button label="Quay lại" variant="ghost" icon={<Icon icon={ArrowLeftIcon} size="sm" />} isDisabled={step === 0} onClick={() => setStep(s => Math.max(0, s - 1))} />
                {step < 3 ? (
                  <Button label="Tiếp tục" variant="primary" size="lg" isDisabled={blocked} endContent={<Icon icon={ArrowRightIcon} color="inherit" />} onClick={next} />
                ) : (
                  <Button label="Đặt hàng" variant="primary" size="lg" onClick={() => go(pay === 'cod' ? '/dat-hang/thanh-cong' : '/dat-hang/vietqr')} />
                )}
              </HStack>
            </VStack>
          </Card>
        }
        side={<Stack xstyle={onlyDesktop}><Card padding={4}><VStack gap={3}><Heading level={3}>Đơn hàng</Heading>{orderBox}</VStack></Card></Stack>}
      />
    </Container>
  );
}
