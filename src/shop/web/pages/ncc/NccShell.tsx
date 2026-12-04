import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { LogOut } from "lucide-react";
import { api, errMsg } from "../../lib/api";
import { match, navigate, useLocation, usePageMeta } from "../../lib/router";
import { NccAuthContext, nccApi, useNcc, useNoIndex, type NccMe } from "../../lib/ncc";
import { announce } from "../../lib/store";
import { useTurnstile } from "../../lib/turnstile";
import { Empty, Loading, Page, s, useMobile } from "../../kit";
import { Notice } from "../../kit-more";
import { NccOrderDetailPage, NccOrdersPage } from "./NccOrders";
import { NccDebtPage, NccPaymentsPage } from "./NccMoney";
import { NccAccountPage } from "./NccAccount";
import { SkList } from "../../kit-skeleton";

/** Cổng nhà cung cấp /ncc — vỏ ứng dụng, đăng nhập, đặt mật khẩu từ link mời. Phiên riêng (cookie __Host-ncc), không dùng chung phiên khách. */

const TABS = [
  { to: "/ncc", k: "orders", t: "Đơn đặt hàng", on: (p: string) => p === "/ncc" || p.startsWith("/ncc/don") },
  { to: "/ncc/cong-no", k: "debt", t: "Công nợ", on: (p: string) => p.startsWith("/ncc/cong-no") },
  { to: "/ncc/thanh-toan", k: "pay", t: "Thanh toán", on: (p: string) => p.startsWith("/ncc/thanh-toan") },
  { to: "/ncc/tai-khoan", k: "acc", t: "Tài khoản", on: (p: string) => p.startsWith("/ncc/tai-khoan") },
];

const safeNext = (n: string | null) => (n && /^\/ncc(\/|$|\?)/.test(n) && !/^\/ncc\/(dang-nhap|dat-mat-khau)/.test(n) ? n : "/ncc");

function NccTop({ end }: { end?: ReactNode }) {
  return (
    <TopNav
      label="Cổng nhà cung cấp"
      xstyle={s.navInset}
      heading={<TopNavHeading logo={<img src="/logo-256.webp" width={40} height={40} alt="" />} heading="Rau Huy Hùng · Cổng nhà cung cấp" headingHref="/ncc" />}
      endContent={end}
    />
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { me, setMe } = useNcc();
  const mobile = useMobile();
  const path = useLocation().split("?")[0].replace(/\/+$/, "") || "/ncc";
  const [busy, setBusy] = useState(false);
  const logout = async () => {
    setBusy(true);
    try { await api("/ncc/auth/logout", { body: {} }); } catch { /* vẫn thoát ở máy này */ }
    setMe(null);
    navigate("/ncc/dang-nhap", true);
  };
  const cur = TABS.find((t) => t.on(path))?.k ?? "orders";
  return (
    <AppShell height="auto" variant="section" contentPadding={0}
      topNav={<NccTop end={
        <HStack gap={2} vAlign="center">
          {!mobile && <VStack gap={0} hAlign="end" align="end"><Text weight="semibold">{me?.supplier.name}</Text><Text type="supporting" size="sm" color="secondary">{me?.fullName}</Text></VStack>}
          <Button label="Đăng xuất" variant="ghost" size="sm" icon={<Icon icon={LogOut} />} isIconOnly={mobile} isLoading={busy} onClick={logout}>{mobile ? undefined : "Đăng xuất"}</Button>
        </HStack>
      } />}>
      <Page width={1100} gap={5}>
        <TabList value={cur} onChange={() => {}} hasDivider overflow="scroll">
          {TABS.map((t) => <Tab key={t.k} value={t.k} label={t.t} href={t.to} />)}
        </TabList>
        {children}
      </Page>
    </AppShell>
  );
}

function AuthShell({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <AppShell height="auto" variant="section" contentPadding={0} topNav={<NccTop />}>
      <Page width={520} gap={5}>
        <VStack gap={1}>
          <Heading level={1}>{title}</Heading>
          {sub && <Text color="secondary">{sub}</Text>}
        </VStack>
        <Card padding={5}><VStack gap={4}>{children}</VStack></Card>
        <Text type="supporting" size="sm" color="secondary">Cổng dành riêng cho nhà cung cấp của Rau Huy Hùng. Chưa có tài khoản? Vui lòng liên hệ cửa hàng để được mời.</Text>
      </Page>
    </AppShell>
  );
}

function LoginPage() {
  usePageMeta("Đăng nhập nhà cung cấp");
  const { setMe, me } = useNcc();
  const next = safeNext(new URLSearchParams(location.search).get("next"));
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
      const r = await api<{ account: NccMe }>("/ncc/auth/login", { body: { email: email.trim(), password: pw }, turnstile: ts.token });
      setMe(r.account);
      announce("Đăng nhập thành công");
      navigate(next, true);
    } catch (x) { setErr(errMsg(x)); ts.reset(); } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Đăng nhập" sub="Xem đơn đặt hàng, công nợ và thanh toán với Rau Huy Hùng.">
      <form onSubmit={submit} noValidate>
        <VStack gap={4}>
          <TextInput label="Email" type="email" autoComplete="username" value={email} onChange={setEmail} onEnter={() => submit()} />
          <TextInput label="Mật khẩu" type="password" autoComplete="current-password" value={pw} onChange={setPw} onEnter={() => submit()} />
          {ts.node}
          {err && <Notice kind="err">{err}</Notice>}
          <Button type="submit" label={busy ? "Đang đăng nhập…" : "Đăng nhập"} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!ts.ready} />
          <Text type="supporting" size="sm" color="secondary">Quên mật khẩu? Liên hệ cửa hàng để nhận link đặt lại.</Text>
        </VStack>
      </form>
    </AuthShell>
  );
}

function SetPasswordPage() {
  usePageMeta("Đặt mật khẩu nhà cung cấp");
  const { setMe } = useNcc();
  const ts = useTurnstile();
  // token nằm ở phần #fragment (không gửi lên máy chủ / Referer); đọc xong xoá khỏi thanh địa chỉ
  const [token] = useState(() => {
    const t = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (t) history.replaceState({}, "", location.pathname);
    return t;
  });
  const [info, setInfo] = useState<{ fullName: string; email: string; supplierName: string; firstTime: boolean } | null>(null);
  const [bad, setBad] = useState<string | null>(token ? null : "Liên kết không đầy đủ. Hãy mở lại đúng đường dẫn cửa hàng đã gửi cho bạn.");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!token) return;
    api<typeof info>("/ncc/auth/invite", { body: { token } }).then(setInfo, (e) => setBad(errMsg(e)));
  }, [token]);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (pw.length < 10) { setErr("Mật khẩu tối thiểu 10 ký tự."); return; }
    if (pw !== pw2) { setErr("Hai mật khẩu chưa giống nhau."); return; }
    setBusy(true);
    try {
      const r = await api<{ account: NccMe }>("/ncc/auth/accept", { body: { token, password: pw }, turnstile: ts.token });
      setMe(r.account);
      announce("Đã đặt mật khẩu");
      navigate("/ncc", true);
    } catch (x) { setErr(errMsg(x)); ts.reset(); } finally { setBusy(false); }
  };
  if (bad) return <AuthShell title="Liên kết không dùng được"><Notice kind="err">{bad}</Notice><Button label="Về trang đăng nhập" variant="secondary" href="/ncc/dang-nhap" /></AuthShell>;
  if (!info) return <AuthShell title="Đang kiểm tra liên kết…"><Loading /></AuthShell>;
  return (
    <AuthShell title={info.firstTime ? "Chào mừng bạn" : "Đặt lại mật khẩu"} sub={`${info.fullName} · ${info.supplierName}`}>
      <form onSubmit={submit} noValidate>
        <VStack gap={4}>
          <Text type="supporting" size="sm" color="secondary">Tên đăng nhập của bạn là <b>{info.email}</b>.</Text>
          <TextInput label="Mật khẩu mới" type="password" autoComplete="new-password" description="Tối thiểu 10 ký tự." value={pw} onChange={setPw} />
          <TextInput label="Nhập lại mật khẩu" type="password" autoComplete="new-password" value={pw2} onChange={setPw2} />
          {ts.node}
          {err && <Notice kind="err">{err}</Notice>}
          <Button type="submit" label={busy ? "Đang lưu…" : info.firstTime ? "Đặt mật khẩu và vào cổng" : "Lưu mật khẩu mới"} variant="primary" size="lg" width="100%" isLoading={busy} isDisabled={!ts.ready} />
        </VStack>
      </form>
    </AuthShell>
  );
}

function NotFound() {
  usePageMeta("Không tìm thấy trang");
  return <Empty title="Không tìm thấy trang" actions={<Button label="Về đơn đặt hàng" variant="primary" href="/ncc" />} />;
}

export default function NccApp() {
  useNoIndex();
  const loc = useLocation();
  const path = loc.split("?")[0].replace(/\/+$/, "") || "/ncc";
  const [me, setMeState] = useState<NccMe | null>(null);
  const [ready, setReady] = useState(false);
  const setMe = useCallback((m: NccMe | null) => { setMeState(m); setReady(true); }, []);
  useEffect(() => {
    nccApi<{ account: NccMe }>("/me").then((r) => setMe(r.account), () => setMe(null));
  }, [setMe]);
  useEffect(() => {
    const f = () => setMe(null);
    window.addEventListener("ncc:unauth", f);
    return () => window.removeEventListener("ncc:unauth", f);
  }, [setMe]);
  const ctx = useMemo(() => ({ me, ready, setMe }), [me, ready, setMe]);
  const isAuthPage = path === "/ncc/dang-nhap" || path === "/ncc/dat-mat-khau";
  // chưa đăng nhập → về trang đăng nhập (giữ đường dẫn để quay lại)
  useEffect(() => {
    if (ready && !me && !isAuthPage) navigate(`/ncc/dang-nhap?next=${encodeURIComponent(loc)}`, true);
  }, [ready, me, isAuthPage, loc]);

  let body: ReactNode;
  let m: Record<string, string> | null;
  if (path === "/ncc/dat-mat-khau") body = <SetPasswordPage />;
  else if (path === "/ncc/dang-nhap") body = <LoginPage />;
  else if (!ready || !me) body = <SkList rows={5} label="Đang tải cổng nhà cung cấp" />;
  else {
    let page: ReactNode;
    if (path === "/ncc") page = <NccOrdersPage />;
    else if ((m = match("/ncc/don/:id", path))) page = <NccOrderDetailPage key={m.id} id={Number(m.id)} />;
    else if (path === "/ncc/cong-no") page = <NccDebtPage />;
    else if (path === "/ncc/thanh-toan") page = <NccPaymentsPage />;
    else if (path === "/ncc/tai-khoan") page = <NccAccountPage />;
    else page = <NotFound />;
    body = <Frame>{page}</Frame>;
  }
  return <NccAuthContext.Provider value={ctx}>{body}</NccAuthContext.Provider>;
}
