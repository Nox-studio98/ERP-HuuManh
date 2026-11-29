import {useState, type ReactNode} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Banner} from '@astryxdesign/core/Banner';
import {Link} from '@astryxdesign/core/Link';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Center} from '@astryxdesign/core/Center';
import {EnvelopeIcon, CheckCircleIcon, LockClosedIcon, StarIcon, MapPinIcon, ClockIcon} from '@heroicons/react/24/outline';
import * as stylex from '@stylexjs/stylex';
import {Grid} from '@astryxdesign/core/Grid';
import {Stack} from '@astryxdesign/core/Stack';
import {Art, Container, H1} from '../shell';

const st = stylex.create({art: {display: {default: 'block', '@media (max-width: 767px)': 'none'}}, side: {borderInlineStartWidth: 1, borderInlineStartStyle: 'solid', borderInlineStartColor: 'var(--color-border)'}});
import {href} from '../router';

export function AuthCard({title, sub, children, foot}: {title: string; sub?: string; children: ReactNode; foot?: ReactNode}) {
  return (
    <Container narrow={960} gap={6}>
      <Card padding={0}>
        <Grid columns={{minWidth: 300, max: 2}} gap={0} align="stretch">
          <VStack gap={5} padding={6}>
            <VStack gap={1}><H1>{title}</H1>{sub && <Text color="secondary">{sub}</Text>}</VStack>
            {children}
            {foot && <Center axis="horizontal"><Text type="supporting" color="secondary">{foot}</Text></Center>}
          </VStack>
          <Stack xstyle={st.art}>
            <VStack gap={4} padding={6} vAlign="center" height="100%" xstyle={st.side}>
              <Text type="label" weight="semibold">Tài khoản Rau Huy Hùng</Text>
              {[[StarIcon, 'Tích điểm mỗi đơn, đổi thành giảm giá'], [MapPinIcon, 'Lưu sổ địa chỉ giao hàng'], [ClockIcon, 'Theo dõi và mua lại đơn nhanh']].map(([ic, t]) => (
                <HStack key={String(t)} gap={2} align="start"><Icon icon={ic as typeof StarIcon} size="sm" color="accent" /><Text type="supporting" color="secondary">{String(t)}</Text></HStack>
              ))}
            </VStack>
          </Stack>
        </Grid>
      </Card>
    </Container>
  );
}

export function LoginPage() {
  const [e, setE] = useState('');
  const [p, setP] = useState('');
  return (
    <AuthCard title="Đăng nhập" sub="Xem đơn hàng, điểm tích luỹ và đặt lại nhanh hơn." foot={<>Chưa có tài khoản? <Link href={href('/dang-ky')}>Tạo tài khoản</Link></>}>
      <FormLayout>
        <TextInput label="Email hoặc số điện thoại" value={e} onChange={setE} autoComplete="username" placeholder="ban@example.com" />
        <TextInput label="Mật khẩu" type="password" value={p} onChange={setP} autoComplete="current-password" />
        <Link href={href('/quen-mat-khau')}>Quên mật khẩu?</Link>
        <Button label="Đăng nhập" variant="primary" size="lg" width="100%" href={href('/tai-khoan')} />
      </FormLayout>
    </AuthCard>
  );
}

export function RegisterPage() {
  const [f, setF] = useState({name: '', phone: '', email: '', pw: ''});
  const [nd13, setNd13] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF(s => ({...s, [k]: v}));
  return (
    <AuthCard title="Tạo tài khoản" sub="Tích điểm mỗi đơn và lưu địa chỉ giao hàng." foot={<>Đã có tài khoản? <Link href={href('/dang-nhap')}>Đăng nhập</Link></>}>
      <FormLayout>
        <TextInput label="Họ và tên" isRequired value={f.name} onChange={set('name')} autoComplete="name" />
        <TextInput label="Số điện thoại" isRequired type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" />
        <TextInput label="Email" isRequired type="email" value={f.email} onChange={set('email')} autoComplete="email" />
        <TextInput label="Mật khẩu" isRequired type="password" value={f.pw} onChange={set('pw')} description="Tối thiểu 8 ký tự." autoComplete="new-password" />
        <CheckboxInput label="Tôi đồng ý để Rau Huy Hùng xử lý dữ liệu cá nhân (họ tên, điện thoại, địa chỉ, email) cho mục đích giao hàng, chăm sóc khách hàng và tích điểm, theo Nghị định 13/2023/NĐ-CP." value={nd13} onChange={setNd13} />
        <Link href={href('/bai-viet/bao-mat')}>Đọc chính sách bảo mật dữ liệu</Link>
        <Button label="Tạo tài khoản" variant="primary" size="lg" width="100%" isDisabled={!nd13} href={href('/xac-thuc-email')} />
      </FormLayout>
    </AuthCard>
  );
}

export function ForgotPage() {
  const [sent, setSent] = useState(false);
  const [e, setE] = useState('');
  return (
    <AuthCard title="Quên mật khẩu" sub="Nhập email đã đăng ký, chúng tôi gửi liên kết đặt lại mật khẩu." foot={<Link href={href('/dang-nhap')}>Quay lại đăng nhập</Link>}>
      {sent ? <Banner status="success" title="Đã gửi email" description={`Nếu ${e || 'email'} tồn tại trong hệ thống, bạn sẽ nhận được liên kết trong vài phút. Kiểm tra cả thư mục spam.`} /> : (
        <FormLayout>
          <TextInput label="Email" type="email" value={e} onChange={setE} startIcon={<Icon icon={EnvelopeIcon} size="sm" />} />
          <Button label="Gửi liên kết đặt lại" variant="primary" size="lg" width="100%" onClick={() => setSent(true)} />
        </FormLayout>
      )}
    </AuthCard>
  );
}

export function ResetPage() {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const mismatch = b.length > 0 && a !== b;
  return (
    <AuthCard title="Đặt lại mật khẩu" sub="Chọn mật khẩu mới cho tài khoản của bạn.">
      <FormLayout>
        <TextInput label="Mật khẩu mới" type="password" value={a} onChange={setA} startIcon={<Icon icon={LockClosedIcon} size="sm" />} description="Tối thiểu 8 ký tự." />
        <TextInput label="Nhập lại mật khẩu" type="password" value={b} onChange={setB} status={mismatch ? {type: 'error', message: 'Hai mật khẩu chưa khớp.'} : undefined} />
        <Button label="Lưu mật khẩu mới" variant="primary" size="lg" width="100%" isDisabled={!a || mismatch} href={href('/dang-nhap')} />
      </FormLayout>
    </AuthCard>
  );
}

export function VerifyPage() {
  return (
    <AuthCard title="Xác thực email">
      <VStack gap={4} hAlign="center">
        <Icon icon={CheckCircleIcon} size="lg" color="success" />
        <Banner status="success" title="Email của bạn đã được xác thực" description="Tài khoản đã sẵn sàng. Bạn có thể đăng nhập và bắt đầu tích điểm." />
        <HStack gap={3} wrap="wrap"><Button size="lg" label="Đăng nhập" variant="primary" href={href('/dang-nhap')} /><Button label="Gửi lại email xác thực" variant="ghost" /></HStack>
      </VStack>
    </AuthCard>
  );
}
