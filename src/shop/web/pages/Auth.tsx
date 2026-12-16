import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Link } from "@astryxdesign/core/Link";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Scale, Truck, RotateCcw, Gift, Leaf } from "lucide-react";
import { api, errMsg, type Me } from "../lib/api";
import { navigate, useQuery, usePageMeta } from "../lib/router";
import { announce, useAuth } from "../lib/store";
import { useTurnstile } from "../lib/turnstile";
import { Loading, Page, s, useMobile } from "../kit";
import { Notice } from "../kit-more";

/**
 * Astryx Login Split — giao diện xác thực khách hàng bán lẻ (tách biệt hoàn toàn với Login Card của ERP):
 * 50/50 Split với form thoáng bên trái và không gian hình ảnh nông sản tươi + hộp quyền lợi glassmorphism bên phải.
 */
function SplitVisualPanel() {
  return (
    <div {...stylex.props(s.authPhotoPane)}>
      <img src="/hero-produce.svg" alt="" aria-hidden="true" {...stylex.props(s.authPhotoImg)} />
      <div {...stylex.props(s.authPhotoScrim)} aria-hidden="true" />
      <VStack gap={4} padding={8} xstyle={s.authPhotoBody}>
        <HStack gap={3} vAlign="center">
          <img src="/logo-light-256.webp" width={52} height={52} alt="" />
          <VStack gap={0}>
            <Text weight="bold" color="inherit">Rau Huy Hùng</Text>
            <Text type="supporting" size="sm" color="inherit" xstyle={s.onAccentSoft}>Nông sản tươi mỗi sáng tại Hà Nội</Text>
          </VStack>
        </HStack>
      </VStack>
      <VStack gap={5} padding={8} xstyle={s.authPhotoBody}>
        <VStack gap={2}>
          <Heading level={2} type="display-3" color="inherit" textWrap="balance">
            Rau củ quả tươi mỗi sáng, cân đúng ký từng đơn
          </Heading>
          <Text color="inherit" xstyle={s.onAccentSoft}>
            Tài khoản thành viên giúp bạn đặt lại rau quen trong vài giây, lưu nhiều địa chỉ giao và tích điểm đổi ưu đãi.
          </Text>
        </VStack>
        <div {...stylex.props(s.authGlassBox)}>
          <VStack gap={3}>
            {[
              [Scale, "Theo dõi tiến trình & khối lượng cân thực tế rõ ràng"],
              [Truck, "Lưu sổ địa chỉ nhà riêng, văn phòng — mua lại 1 chạm"],
              [Gift, "Tích điểm thành viên tự động cho mỗi đơn hoàn tất"],
              [RotateCcw, "Hỗ trợ đổi trả trong ngày nếu rau quả không tươi"],
            ].map(([I, t]: any) => (
              <HStack key={t} gap={3} vAlign="start">
                <Icon icon={I} size="sm" color="inherit" />
                <Text type="supporting" size="sm" color="inherit">{t}</Text>
              </HStack>
            ))}
          </VStack>
        </div>
      </VStack>
    </div>
  );
}

function Shell({ title, sub, children, brand, narrow }: { title: string; sub?: string; children: ReactNode; brand?: boolean; narrow?: boolean }) {
  const mobile = useMobile();
  const form = (
    <VStack gap={5} padding={brand ? (mobile ? 5 : 8) : 6}>
      <VStack gap={2}>
        <HStack>
          <span {...stylex.props(s.authPill)}>
            <Icon icon={Leaf} size="xsm" color="inherit" />
            <span>Khách hàng Rau Huy Hùng</span>
          </span>
        </HStack>
        <Heading level={1} type="display-3">{title}</Heading>
        {sub && <Text color="secondary">{sub}</Text>}
      </VStack>
      {children}
    </VStack>
  );
  if (!brand) {
    return (
      <Page width={narrow ? 500 : 540} gap={6}>
        <Card padding={0} elevation="low" xstyle={s.authSplitCard}>{form}</Card>
      </Page>
    );
  }
  return (
    <Page width={1080} gap={6}>
      <div {...stylex.props(s.authSplitCard)}>
        {mobile && (
          <VStack gap={2} padding={4} xstyle={s.heroSplit}>
            <HStack gap={2.5} vAlign="center">
              <img src="/logo-light-256.webp" width={36} height={36} alt="" />
              <VStack gap={0}>
                <Text weight="bold" color="inherit">Rau Huy Hùng</Text>
                <Text type="supporting" size="xsm" color="inherit" xstyle={s.onAccentSoft}>Rau củ quả tươi mỗi sáng · Cân đúng ký</Text>
              </VStack>
            </HStack>
          </VStack>
        )}
        <Grid columns={mobile ? 1 : 2} gap={0} xstyle={mobile ? undefined : s.authSplitCols}>
          {form}
          {!mobile && <SplitVisualPanel />}
        </Grid>
      </div>
    </Page>
  );
}

const safeNext = (n: string | null) => (n && /^\/(?![\/\\])/.test(n) ? n : "/tai-khoan");
const nextQ = (next: string) => (next !== "/tai-khoan" ? `?next=${encodeURIComponent(next)}` : "");

export function LoginPage() {
  usePageMeta("Đăng nhập");
  const { setMe, me } = useAuth();
  const qs = useQuery();
  const next = safeNext(qs.get("next"));
  const ts = useTurnstile();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (me) navigate(next, true); }, [me, next]);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (!email.trim() || !pw) { setErr("Vui lòng nhập email và mật khẩu."); return; }
    setBusy(true);
    try {
      const r = await api<{ account: Me }>("/auth/login", { body: { email: email.trim(), password: pw }, turnstile: ts.token });
      setMe(r.account);
      announce("Đăng nhập thành công");
      navigate(next, true);
    } catch (x) { setErr(errMsg(x)); ts.reset(); } finally { setBusy(false); }
  };
  return (
    <Shell title="Đăng nhập" sub="Chào mừng bạn quay lại. Xem đơn hàng, sổ địa chỉ và mua lại rau củ nhanh hơn." brand>
      <form onSubmit={submit} noValidate>
        <VStack gap={4}>
          <TextInput label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} onEnter={() => submit()} />
          <TextInput label="Mật khẩu" type="password" autoComplete="current-password" value={pw} onChange={setPw} onEnter={() => submit()} />
          <HStack hAlign="end"><Link href="/quen-mat-khau" isStandalone>Quên mật khẩu?</Link></HStack>
          {ts.node}
          {err && <Notice kind="err">{err}</Notice>}
          <Button type="submit" label={busy ? "Đang đăng nhập…" : "Đăng nhập"} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!ts.ready} />
        </VStack>
      </form>
      <Divider />
      <VStack gap={2}>
        <Text color="secondary">Chưa có tài khoản? <Link href={`/dang-ky${nextQ(next)}`}>Đăng ký</Link></Text>
        <Text color="secondary">Bạn là nhà hàng, quán ăn, đại lý? <Link href="/si">Mua sỉ</Link></Text>
      </VStack>
    </Shell>
  );
}

export function RegisterPage() {
  usePageMeta("Đăng ký tài khoản");
  const qs = useQuery();
  const next = safeNext(qs.get("next"));
  const ts = useTurnstile();
  const [f, setF] = useState({ fullName: "", email: "", phone: "", password: "", marketingOptIn: false });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const set = (k: "fullName" | "email" | "phone" | "password") => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const st = (k: string) => (errs[k] ? { type: "error" as const, message: errs[k] } : undefined);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const v: Record<string, string> = {};
    if (!f.fullName.trim()) v.fullName = "Vui lòng nhập họ tên";
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) v.email = "Email chưa hợp lệ";
    if (!/^(\+?84|0)[\d\s.\-()]{8,12}$/.test(f.phone.trim())) v.phone = "Số điện thoại chưa hợp lệ";
    if (f.password.length < 8) v.password = "Mật khẩu tối thiểu 8 ký tự";
    setErrs(v);
    setErr(null);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      await api("/auth/register", { body: { fullName: f.fullName.trim(), email: f.email.trim(), phone: f.phone.trim(), password: f.password, marketingOptIn: f.marketingOptIn }, turnstile: ts.token });
      setDone(true);
    } catch (x) { setErr(errMsg(x)); ts.reset(); } finally { setBusy(false); }
  };
  if (done)
    return (
      <Shell title="Kiểm tra email của bạn">
        <Notice kind="ok">Nếu thông tin hợp lệ, chúng tôi đã gửi email xác minh tới {f.email}. Bạn có thể đăng nhập ngay bây giờ.</Notice>
        <Button label="Đăng nhập" variant="primary" size="lg" width="100%" href={`/dang-nhap${nextQ(next)}`} />
      </Shell>
    );
  return (
    <Shell title="Tạo tài khoản" sub="Miễn phí, chỉ mất một phút để lưu địa chỉ và tích điểm mỗi đơn." brand>
      <form onSubmit={submit} noValidate>
        <VStack gap={4}>
          <TextInput label="Họ và tên" autoComplete="name" value={f.fullName} onChange={set("fullName")} status={st("fullName")} />
          <TextInput label="Email" type="email" autoComplete="email" value={f.email} onChange={set("email")} status={st("email")} />
          <TextInput label="Số điện thoại" type="tel" inputMode="tel" autoComplete="tel" description="Để cửa hàng gọi khi giao hàng." value={f.phone} onChange={set("phone")} status={st("phone")} />
          <TextInput label="Mật khẩu" type="password" autoComplete="new-password" description="Tối thiểu 8 ký tự." value={f.password} onChange={set("password")} status={st("password")} />
          <Text type="supporting" size="sm" color="secondary" data-testid="nd13">Theo Nghị định 13/2023/NĐ-CP, chúng tôi chỉ dùng họ tên, email, số điện thoại của bạn để quản lý tài khoản và giao hàng. Bạn có thể yêu cầu xoá dữ liệu bất cứ lúc nào trong mục Tài khoản.</Text>
          <CheckboxInput label="Nhận thông tin khuyến mãi qua email" value={f.marketingOptIn} onChange={(v: boolean) => setF((x) => ({ ...x, marketingOptIn: v }))} />
          {ts.node}
          {err && <Notice kind="err">{err}</Notice>}
          <Button type="submit" label={busy ? "Đang tạo tài khoản…" : "Đăng ký"} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!ts.ready} />
        </VStack>
      </form>
      <Divider />
      <Text color="secondary">Đã có tài khoản? <Link href={`/dang-nhap${nextQ(next)}`}>Đăng nhập</Link></Text>
    </Shell>
  );
}

export function ForgotPage() {
  usePageMeta("Quên mật khẩu");
  const ts = useTurnstile();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setErr("Email chưa hợp lệ"); return; }
    setBusy(true);
    try { const r = await api<{ message: string }>("/auth/forgot", { body: { email: email.trim() }, turnstile: ts.token }); setMsg(r.message); }
    catch (x) { setErr(errMsg(x)); ts.reset(); } finally { setBusy(false); }
  };
  return (
    <Shell title="Quên mật khẩu" sub="Nhập email đăng ký, chúng tôi sẽ gửi liên kết đặt lại mật khẩu.">
      {msg ? <Notice kind="ok">{msg}</Notice> : (
        <form onSubmit={submit} noValidate>
          <VStack gap={4}>
            <TextInput label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} onEnter={() => submit()} />
            {ts.node}
            {err && <Notice kind="err">{err}</Notice>}
            <Button type="submit" label="Gửi liên kết" variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!ts.ready} />
          </VStack>
        </form>
      )}
      <Link href="/dang-nhap" isStandalone>Quay lại đăng nhập</Link>
    </Shell>
  );
}

export function ResetPage() {
  usePageMeta("Đặt lại mật khẩu");
  const token = useQuery().get("token") ?? "";
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (pw.length < 8) { setErr("Mật khẩu tối thiểu 8 ký tự"); return; }
    if (pw !== pw2) { setErr("Mật khẩu nhập lại không khớp"); return; }
    setBusy(true);
    try { await api("/auth/reset", { body: { token, password: pw } }); setOk(true); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  if (!token) return <Shell title="Đặt lại mật khẩu"><Notice kind="err">Liên kết không hợp lệ. Vui lòng yêu cầu gửi lại email.</Notice><Button label="Gửi lại liên kết" variant="primary" href="/quen-mat-khau" /></Shell>;
  return (
    <Shell title="Đặt mật khẩu mới">
      {ok ? <VStack gap={4}><Notice kind="ok">Đã đặt lại mật khẩu. Vui lòng đăng nhập bằng mật khẩu mới.</Notice><Button label="Đăng nhập" variant="primary" size="lg" href="/dang-nhap" /></VStack> : (
        <form onSubmit={submit} noValidate>
          <VStack gap={4}>
            <TextInput label="Mật khẩu mới" type="password" autoComplete="new-password" description="Tối thiểu 8 ký tự." value={pw} onChange={setPw} />
            <TextInput label="Nhập lại mật khẩu mới" type="password" autoComplete="new-password" value={pw2} onChange={setPw2} />
            {err && <Notice kind="err">{err}</Notice>}
            <Button type="submit" label="Đặt lại mật khẩu" variant="primary" size="lg" width="100%" isLoading={busy} />
          </VStack>
        </form>
      )}
    </Shell>
  );
}

export function VerifyEmailPage() {
  usePageMeta("Xác minh email");
  const token = useQuery().get("token") ?? "";
  const [st, setSt] = useState<"loading" | "ok" | "err">(token ? "loading" : "err");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!token) return;
    api("/auth/verify-email", { body: { token } }).then(() => setSt("ok"), (e) => { setMsg(errMsg(e)); setSt("err"); });
  }, [token]);
  return (
    <Shell title="Xác minh email">
      {st === "loading" ? <Loading label="Đang xác minh…" /> : st === "ok" ? <VStack gap={4}><Notice kind="ok">Email của bạn đã được xác minh. Cảm ơn bạn!</Notice><Button label="Vào tài khoản" variant="primary" size="lg" href="/tai-khoan" /></VStack> : <Notice kind="err">{msg || "Liên kết không hợp lệ hoặc đã hết hạn."}</Notice>}
    </Shell>
  );
}

/** Điểm vào duy nhất để App tải trang đăng nhập/đăng ký theo yêu cầu (một chunk). */
export default function AuthPages({ which }: { which: "login" | "register" | "forgot" | "reset" | "verify" }) {
  if (which === "login") return <LoginPage />;
  if (which === "register") return <RegisterPage />;
  if (which === "forgot") return <ForgotPage />;
  if (which === "reset") return <ResetPage />;
  return <VerifyEmailPage />;
}
