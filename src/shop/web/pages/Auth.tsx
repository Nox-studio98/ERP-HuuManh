import { useEffect, useState, type FormEvent, type ReactNode } from "react";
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
import { Scale, Truck, RotateCcw, Gift } from "lucide-react";
import { api, errMsg, type Me } from "../lib/api";
import { navigate, useQuery, usePageMeta } from "../lib/router";
import { announce, useAuth } from "../lib/store";
import { useTurnstile } from "../lib/turnstile";
import { Loading, Page, s, useMobile } from "../kit";
import { Notice } from "../kit-more";

function BrandPanel() {
  return (
    <Card padding={8} xstyle={s.hero}>
      <VStack gap={6}>
        <img src="/logo-light-256.webp" width={72} height={72} alt="" />
        <VStack gap={2}>
          <Heading level={2} type="display-3" color="inherit">Rau củ quả tươi, cân đúng ký</Heading>
          <Text color="inherit" xstyle={s.onAccentSoft}>Tài khoản giúp bạn theo dõi đơn, lưu địa chỉ giao hàng và tích điểm cho mỗi đơn.</Text>
        </VStack>
        <VStack gap={3}>
          {[[Scale, "Theo dõi đơn từng bước, cân thực tế rõ ràng"], [Truck, "Lưu địa chỉ, mua lại nhanh"], [RotateCcw, "Đổi trả nếu không hài lòng"], [Gift, "Tích điểm thành viên, dùng giảm cho đơn sau"]].map(([I, t]: any) => (
            <HStack key={t} gap={3} vAlign="center"><Icon icon={I} color="inherit" /><Text color="inherit">{t}</Text></HStack>
          ))}
        </VStack>
      </VStack>
    </Card>
  );
}

function Shell({ title, sub, children, brand, narrow }: { title: string; sub?: string; children: ReactNode; brand?: boolean; narrow?: boolean }) {
  const mobile = useMobile();
  const form = (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={1}>{title}</Heading>
        {sub && <Text color="secondary">{sub}</Text>}
      </VStack>
      {children}
    </VStack>
  );
  if (!brand) return <Page width={narrow ? 520 : 560} gap={6}>{form}</Page>;
  return (
    <Page width={1100} gap={6}>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} align="center">
        {form}
        {!mobile && <BrandPanel />}
      </Grid>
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
    <Shell title="Đăng nhập" sub="Chào mừng bạn quay lại. Xem đơn hàng, lưu địa chỉ và mua lại nhanh hơn." brand>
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
        <Text color="secondary">Bạn là nhà hàng, đại lý? <Link href="/si">Mua sỉ</Link></Text>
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
    <Shell title="Tạo tài khoản" sub="Miễn phí, chỉ mất một phút. Bạn có thể đặt hàng ngay sau đó." brand>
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
