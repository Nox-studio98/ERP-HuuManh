import { useEffect, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { Avatar } from "@astryxdesign/core/Avatar";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Item } from "@astryxdesign/core/Item";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Dialog } from "@astryxdesign/core/Dialog";
import { ChevronRight, Plus, MapPin, Package, Leaf, Gift, KeyRound, RotateCcw, UserRound, Store, ShieldAlert } from "lucide-react";
import { api, ApiError, errMsg, type Address, type Me, type OrderView } from "../lib/api";
import { PROVINCE, useDistricts } from "../lib/geo";
import { fmtDateTime, money, num } from "../lib/format";
import { RouterLink, match, navigate, usePageMeta } from "../lib/router";
import { announce, LOGGED_FLAG, ls, useAuth } from "../lib/store";
import { reorder } from "../lib/reorder";
import { Crumbs, Empty, ErrorBox, Page, s, useAsync, useMobile } from "../kit";
import { Notice } from "../kit-more";
import { MyOrderPage } from "./Track";
import { SkList, SkListPage } from "../kit-skeleton";

const STATUS_BADGE: Record<string, "success" | "warning" | "error" | "info" | "neutral"> = { completed: "success", cancelled: "neutral", returned: "neutral", delivery_failed: "error", awaiting_payment: "warning", shipping: "info" };

/* ---------- đơn hàng ---------- */
function Orders() {
  usePageMeta("Đơn hàng của tôi");
  const mobile = useMobile();
  const { data, error, loading, reload } = useAsync(() => api<OrderView[]>("/me/orders"), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (loading) return <SkList rows={4} label="Đang tải đơn hàng" />;
  if (error || !data) return <ErrorBox error={error} onRetry={reload} />;
  if (!data.length) return <Card padding={6} xstyle={s.catCard}><Empty title="Bạn chưa có đơn hàng nào" actions={<Button label="Bắt đầu mua sắm" variant="primary" href="/san-pham" />}>Đơn hàng của bạn sẽ hiện ở đây.</Empty></Card>;
  const open = data.filter((o) => !["completed", "cancelled", "returned"].includes(o.status)).length;
  const paid = data.filter((o) => o.status === "completed").reduce((t, o) => t + o.total, 0);
  const doReorder = async (code: string) => {
    setBusy(code); setErr(null);
    try { const n = await reorder(code); if (n) navigate("/gio-hang"); else setErr("Các sản phẩm trong đơn này hiện không còn bán hoặc đã hết hàng."); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(null); }
  };
  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center"><Heading level={2}>Đơn hàng của tôi</Heading><Badge label={`${data.length} đơn`} variant="neutral" /></HStack>
      <Grid columns={{ minWidth: 160, max: 3 }} gap={4}>
        <Card padding={4} xstyle={s.catCard}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Tổng số đơn</Text><Text type="large" weight="bold" hasTabularNumbers>{data.length}</Text></VStack></Card>
        <Card padding={4} xstyle={s.catCard}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Đang xử lý</Text><Text type="large" weight="bold" hasTabularNumbers>{open}</Text></VStack></Card>
        <Card padding={4} xstyle={s.catCard}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Đã mua (hoàn tất)</Text><Text type="large" weight="bold" hasTabularNumbers>{money(paid)}</Text></VStack></Card>
      </Grid>
      {err && <Notice kind="err">{err}</Notice>}
      <Card padding={0} xstyle={s.catCard}>
        <VStack gap={0} data-testid="orders">
          {data.map((o, i) => (
            <VStack key={o.code} gap={0}>
              {i > 0 && <Divider />}
              <Item
                href={`/tai-khoan/don-hang/${encodeURIComponent(o.code)}`}
                density="spacious"
                startContent={<div {...stylex.props(s.catIconBox)}><Icon icon={Package} size="sm" color="inherit" /></div>}
                label={<Text weight="semibold">{o.code}</Text>}
                description={`${fmtDateTime(o.createdAt)} · ${o.lines.length} sản phẩm${mobile ? "" : ` · ${o.lines.slice(0, 3).map((l) => l.name).join(", ")}${o.lines.length > 3 ? "…" : ""}`}`}
                endContent={
                  <HStack gap={3} vAlign="center">
                    <VStack gap={1} hAlign="end" align="end"><Text weight="bold" hasTabularNumbers>{money(o.total)}</Text><Badge variant={STATUS_BADGE[o.status] ?? "info"} label={o.statusLabel} /></VStack>
                    <Icon icon={ChevronRight} color="secondary" />
                  </HStack>
                }
              />
              <HStack paddingInline={4} paddingBlockEnd={3} hAlign="end">
                <Button label={`Mua lại đơn ${o.code}`} variant="secondary" size="sm" icon={<Icon icon={RotateCcw} />} isLoading={busy === o.code} onClick={() => doReorder(o.code)}>Mua lại</Button>
              </HStack>
            </VStack>
          ))}
        </VStack>
      </Card>
    </VStack>
  );
}

/* ---------- sổ địa chỉ ---------- */
const EMPTY = { label: "", receiverName: "", receiverPhone: "", addressLine: "", ward: "", district: "", province: PROVINCE, isDefault: false };

function AddressForm({ init, onClose, onSaved }: { init: Address | null; onClose: () => void; onSaved: () => void }) {
  const districts = useDistricts();
  const [f, setF] = useState(init ? { label: init.label ?? "", receiverName: init.receiverName, receiverPhone: init.receiverPhone, addressLine: init.addressLine, ward: init.ward ?? "", district: init.district, province: init.province, isDefault: init.isDefault } : EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: "label" | "receiverName" | "receiverPhone" | "addressLine" | "ward" | "district" | "province") => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const st = (k: string) => (errs[k] ? { type: "error" as const, message: errs[k] } : undefined);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const v: Record<string, string> = {};
    if (!f.receiverName.trim()) v.receiverName = "Vui lòng nhập họ tên người nhận";
    if (!/^(\+?84|0)[\d\s.\-()]{8,12}$/.test(f.receiverPhone.trim())) v.receiverPhone = "Số điện thoại chưa hợp lệ";
    if (!f.addressLine.trim()) v.addressLine = "Vui lòng nhập số nhà, tên đường";
    if (!f.district) v.district = "Vui lòng chọn quận/huyện";
    setErrs(v); setErr(null);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      const body = { label: f.label.trim() || null, receiverName: f.receiverName.trim(), receiverPhone: f.receiverPhone.trim(), addressLine: f.addressLine.trim(), ward: f.ward.trim() || null, district: f.district, province: f.province.trim() || PROVINCE, isDefault: f.isDefault };
      await api(init ? `/me/addresses/${init.id}` : "/me/addresses", { method: init ? "PUT" : "POST", body });
      onSaved();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} noValidate>
      <VStack gap={4}>
        <TextInput label="Tên gợi nhớ (Nhà, Công ty…)" value={f.label} onChange={set("label")} />
        <TextInput label="Họ tên người nhận" autoComplete="name" value={f.receiverName} onChange={set("receiverName")} status={st("receiverName")} />
        <TextInput label="Số điện thoại" type="tel" autoComplete="tel" value={f.receiverPhone} onChange={set("receiverPhone")} status={st("receiverPhone")} />
        <TextInput label="Số nhà, tên đường" value={f.addressLine} onChange={set("addressLine")} status={st("addressLine")} />
        <TextInput label="Phường/xã" value={f.ward} onChange={set("ward")} />
        <Selector label="Quận/huyện" placeholder="Chọn quận/huyện…" value={f.district || undefined} onChange={(v) => set("district")(v ?? "")} options={districts.map((d) => ({ value: d, label: d }))} status={st("district")} />
        <TextInput label="Tỉnh/thành phố" value={f.province} onChange={set("province")} />
        <CheckboxInput label="Đặt làm địa chỉ mặc định" value={f.isDefault} onChange={(v: boolean) => setF((x) => ({ ...x, isDefault: v }))} />
        {err && <Notice kind="err">{err}</Notice>}
        <HStack gap={2} hAlign="end"><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button type="submit" label="Lưu địa chỉ" variant="primary" isLoading={busy} /></HStack>
      </VStack>
    </form>
  );
}

function Addresses() {
  usePageMeta("Sổ địa chỉ");
  const { data, error, loading, reload } = useAsync(() => api<{ items: Address[] }>("/me/addresses"), []);
  const [edit, setEdit] = useState<Address | "new" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (loading) return <SkList rows={3} label="Đang tải sổ địa chỉ" />;
  if (error || !data) return <ErrorBox error={error} onRetry={reload} />;
  const del = async (a: Address) => {
    setErr(null);
    try { await api(`/me/addresses/${a.id}`, { method: "DELETE" }); announce("Đã xoá địa chỉ"); reload(); } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
        <Heading level={2}>Sổ địa chỉ</Heading>
        <Button label="Thêm địa chỉ" variant="primary" icon={<Icon icon={Plus} />} onClick={() => setEdit("new")} />
      </HStack>
      {err && <Notice kind="err">{err}</Notice>}
      {data.items.length === 0 ? <Card padding={6} xstyle={s.catCard}><Empty title="Chưa có địa chỉ nào">Lưu địa chỉ để đặt hàng nhanh hơn.</Empty></Card> : (
        <Grid columns={{ minWidth: 280, max: 2 }} gap={4} data-testid="addresses">
          {data.items.map((a) => (
            <Card key={a.id} padding={5} xstyle={s.catCard}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center">
                  <HStack gap={2} vAlign="center"><Icon icon={MapPin} color="accent" /><Text weight="semibold">{a.label || a.receiverName}</Text></HStack>
                  {a.isDefault && <Badge variant="success" label="Mặc định" />}
                </HStack>
                <VStack gap={0.5}>
                  <Text weight="semibold">{a.receiverName} · <Text type="inherit" hasTabularNumbers>{a.receiverPhone}</Text></Text>
                  <Text color="secondary">{[a.addressLine, a.ward, a.district, a.province].filter(Boolean).join(", ")}</Text>
                </VStack>
                <HStack gap={2} wrap="wrap">
                  <Button label="Sửa" variant="secondary" size="sm" onClick={() => setEdit(a)} />
                  <Button label={`Xoá địa chỉ ${a.label || a.addressLine}`} variant="ghost" size="sm" onClick={() => del(a)}>Xoá</Button>
                </HStack>
              </VStack>
            </Card>
          ))}
        </Grid>
      )}
      <Dialog isOpen={!!edit} onOpenChange={(o) => !o && setEdit(null)} width={480} purpose="form">
        <VStack gap={4}>
          <Heading level={2}>{edit === "new" ? "Thêm địa chỉ" : "Sửa địa chỉ"}</Heading>
          {edit && <AddressForm init={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); announce("Đã lưu địa chỉ"); reload(); }} />}
        </VStack>
      </Dialog>
    </VStack>
  );
}

/* ---------- điểm thưởng ---------- */
interface PointRow { id: number; kind: "earn" | "redeem" | "reverse" | "expire" | "adjust"; points: number; note: string | null; orderCode: string | null; createdAt: string }
const KIND: Record<PointRow["kind"], string> = { earn: "Tích điểm", redeem: "Dùng điểm", reverse: "Hoàn điểm", expire: "Điểm hết hạn", adjust: "Điều chỉnh" };

function Points({ me }: { me: Me }) {
  usePageMeta("Điểm thưởng");
  const mobile = useMobile();
  const hist = useAsync(() => api<{ balance: number; items: PointRow[] }>("/me/points"), []);
  const what = (r: PointRow) => `${KIND[r.kind]}${r.orderCode ? ` · đơn ${r.orderCode}` : ""}${r.note && r.kind === "adjust" ? ` · ${r.note}` : ""}`;
  return (
    <VStack gap={5}>
      <Heading level={2}>Điểm thưởng</Heading>
      <Grid columns={{ minWidth: 220, max: 3 }} gap={4}>
        <Card variant="green" padding={5}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Điểm hiện có</Text><Text type="display-2" weight="bold" hasTabularNumbers data-testid="points-balance">{num(me.points ?? 0)}</Text><Text type="supporting" size="sm" color="secondary">Dùng khi thanh toán</Text></VStack></Card>
        {me.pointValueVnd ? <Card padding={5} xstyle={s.catCard}><VStack gap={1}><Text type="supporting" size="sm" color="secondary">Giá trị quy đổi</Text><Text type="display-2" weight="bold" hasTabularNumbers>{money((me.points ?? 0) * me.pointValueVnd)}</Text><Text type="supporting" size="sm" color="secondary">1 điểm = {money(me.pointValueVnd)}</Text></VStack></Card> : null}
        <Card padding={5} xstyle={s.catCard}><VStack gap={2}><Text type="supporting" size="sm" color="secondary">Cách tích điểm</Text><HStack gap={2} vAlign="start"><Icon icon={Leaf} color="success" size="sm" /><Text type="supporting" size="sm">Mỗi đơn hoàn tất được cộng điểm theo giá trị đơn.</Text></HStack><HStack gap={2} vAlign="start"><Icon icon={Gift} color="success" size="sm" /><Text type="supporting" size="sm">Dùng điểm ở bước thanh toán, tối đa theo giá trị đơn.</Text></HStack></VStack></Card>
      </Grid>
      <VStack gap={3}>
        <Heading level={3}>Lịch sử điểm</Heading>
        {hist.loading && !hist.data ? <SkList rows={4} label="Đang tải lịch sử điểm" /> : hist.error || !hist.data ? <ErrorBox error={hist.error} onRetry={hist.reload} /> : !hist.data.items.length ? <Text color="secondary">Chưa có giao dịch điểm nào.</Text> : (
          <Card padding={0} xstyle={s.catCard}>
            <VStack gap={0} data-testid="points-history">
              {hist.data.items.map((r, i) => (
                <VStack key={r.id} gap={0}>
                  {i > 0 && <Divider />}
                  <HStack hAlign="between" vAlign="center" gap={3} padding={4}>
                    <VStack gap={0}><Text weight="semibold">{what(r)}</Text><Text type="supporting" size="sm" color="secondary">{fmtDateTime(r.createdAt)}</Text></VStack>
                    <Text weight="bold" hasTabularNumbers color={r.points > 0 ? "accent" : "primary"}>{r.points > 0 ? `+${num(r.points)}` : num(r.points)}{mobile ? "" : " điểm"}</Text>
                  </HStack>
                </VStack>
              ))}
            </VStack>
          </Card>
        )}
      </VStack>
    </VStack>
  );
}

/* ---------- hồ sơ (Settings Panels Cards) ---------- */
function ChangePassword() {
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<{ k: "ok" | "err"; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setMsg(null);
    if (pw.length < 8) { setMsg({ k: "err", t: "Mật khẩu mới tối thiểu 8 ký tự." }); return; }
    if (pw !== pw2) { setMsg({ k: "err", t: "Hai mật khẩu mới chưa giống nhau." }); return; }
    setBusy(true);
    try {
      await api("/me/password", { body: { currentPassword: cur, newPassword: pw } });
      setCur(""); setPw(""); setPw2(""); setMsg({ k: "ok", t: "Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất." }); announce("Đã đổi mật khẩu");
    } catch (x) { setMsg({ k: "err", t: errMsg(x) }); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} noValidate>
      <VStack gap={4}>
        <TextInput label="Mật khẩu hiện tại" type="password" autoComplete="current-password" value={cur} onChange={setCur} />
        <TextInput label="Mật khẩu mới" type="password" autoComplete="new-password" description="Tối thiểu 8 ký tự. Đổi mật khẩu sẽ đăng xuất các thiết bị khác." value={pw} onChange={setPw} />
        <TextInput label="Nhập lại mật khẩu mới" type="password" autoComplete="new-password" value={pw2} onChange={setPw2} />
        {msg && <Notice kind={msg.k}>{msg.t}</Notice>}
        <HStack><Button type="submit" label="Đổi mật khẩu" variant="secondary" icon={<Icon icon={KeyRound} />} isLoading={busy} isDisabled={!cur || !pw} /></HStack>
      </VStack>
    </form>
  );
}

function Profile({ me }: { me: Me }) {
  usePageMeta("Hồ sơ của tôi");
  const { setMe } = useAuth();
  const [name, setName] = useState(me.fullName);
  const [phone, setPhone] = useState(me.phone ?? "");
  const [mk, setMk] = useState(me.marketingOptIn);
  const [msg, setMsg] = useState<{ k: "ok" | "err"; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const [pw, setPw] = useState("");
  const [delErr, setDelErr] = useState<string | null>(null);
  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setMsg(null);
    try { const m = await api<Me>("/me", { method: "PUT", body: { fullName: name.trim(), phone: phone.trim() || undefined, marketingOptIn: mk } }); setMe(m); setMsg({ k: "ok", t: "Đã lưu thay đổi." }); }
    catch (x) { setMsg({ k: "err", t: errMsg(x) }); } finally { setBusy(false); }
  };
  const logout = async () => {
    try { await api("/auth/logout", { body: {} }); } catch { /* vẫn đăng xuất phía client */ }
    setMe(null); announce("Đã đăng xuất"); navigate("/");
  };
  const remove = async (e?: FormEvent) => {
    e?.preventDefault();
    setDelErr(null); setBusy(true);
    try {
      await api("/me", { method: "DELETE", body: { password: pw } });
      ls.del(LOGGED_FLAG); setMe(null); setDel(false); announce("Tài khoản đã được xoá"); navigate("/");
    } catch (x) { setDelErr(x instanceof ApiError && x.code === "active_orders" ? "Bạn còn đơn hàng đang xử lý. Vui lòng chờ đơn hoàn tất hoặc huỷ đơn trước khi xoá tài khoản." : errMsg(x)); }
    finally { setBusy(false); }
  };
  return (
    <VStack gap={5}>
      <Card padding={5} xstyle={s.catCard}>
        <VStack gap={4}>
          <Heading level={2}>Thông tin cá nhân</Heading>
          <form onSubmit={save} noValidate>
            <VStack gap={4}>
              <TextInput label="Email" description="Email đăng nhập không thể thay đổi." value={me.email} onChange={() => {}} isReadOnly />
              <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
                <TextInput label="Họ và tên" value={name} onChange={setName} />
                <TextInput label="Số điện thoại" type="tel" value={phone} onChange={setPhone} />
              </Grid>
              <CheckboxInput label="Nhận thông tin khuyến mãi qua email" value={mk} onChange={(v: boolean) => setMk(v)} />
              {msg && <Notice kind={msg.k}>{msg.t}</Notice>}
              <HStack gap={2} wrap="wrap"><Button type="submit" label="Lưu thay đổi" variant="primary" isLoading={busy} /><Button label="Đăng xuất" variant="secondary" onClick={logout} /></HStack>
            </VStack>
          </form>
        </VStack>
      </Card>

      <Card padding={5} xstyle={s.catCard}>
        <VStack gap={4}>
          <Heading level={3}>Đổi mật khẩu</Heading>
          <ChangePassword />
        </VStack>
      </Card>

      <Card padding={5} xstyle={s.dangerCard}>
        <VStack gap={3}>
          <HStack gap={2} vAlign="center"><Icon icon={ShieldAlert} color="error" /><Heading level={3}>Xoá tài khoản</Heading></HStack>
          <Text color="secondary">Theo Nghị định 13/2023/NĐ-CP, bạn có quyền yêu cầu xoá dữ liệu cá nhân. Tên, email, số điện thoại và địa chỉ đã lưu sẽ được ẩn danh hoá; chứng từ đơn hàng được giữ lại theo quy định kế toán.</Text>
          <HStack><Button label="Xoá tài khoản của tôi" variant="destructive" onClick={() => { setDel(true); setPw(""); setDelErr(null); }} /></HStack>
        </VStack>
      </Card>

      <Dialog isOpen={del} onOpenChange={setDel} width={440} purpose="form">
        <form onSubmit={remove} noValidate>
          <VStack gap={4}>
            <Heading level={2}>Xoá tài khoản?</Heading>
            <Text>Thao tác này không thể hoàn tác. Nhập mật khẩu để xác nhận.</Text>
            <TextInput label="Mật khẩu" type="password" autoComplete="current-password" value={pw} onChange={setPw} />
            {delErr && <Notice kind="err">{delErr}</Notice>}
            <HStack gap={2} hAlign="end"><Button label="Giữ tài khoản" variant="ghost" onClick={() => setDel(false)} /><Button type="submit" label="Xoá vĩnh viễn" variant="destructive" isLoading={busy} isDisabled={!pw} /></HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}

export function AccountPage({ path }: { path: string }) {
  const mobile = useMobile();
  const { me, ready } = useAuth();
  usePageMeta("Tài khoản");
  useEffect(() => { if (ready && !me) navigate(`/dang-nhap?next=${encodeURIComponent(path)}`, true); }, [ready, me, path]);
  if (!ready || !me) return <SkListPage label="Đang tải tài khoản" />;
  const m = match("/tai-khoan/don-hang/:code", path);
  const tab = path.startsWith("/tai-khoan/don-hang") ? "orders" : path.startsWith("/tai-khoan/dia-chi") ? "addr" : path.startsWith("/tai-khoan/diem") ? "points" : "profile";
  const b2bLabel = me.kind === "b2b" && me.b2bStatus === "approved" ? "Đặt hàng sỉ" : "Mua sỉ";

  const navItems = [
    { key: "orders", label: "Đơn hàng", href: "/tai-khoan/don-hang", icon: Package },
    { key: "addr", label: "Sổ địa chỉ", href: "/tai-khoan/dia-chi", icon: MapPin },
    ...(me.points != null ? [{ key: "points", label: "Điểm thưởng", href: "/tai-khoan/diem", icon: Gift }] : []),
    { key: "profile", label: "Hồ sơ", href: "/tai-khoan", icon: UserRound },
    { key: "b2b", label: b2bLabel, href: "/si", icon: Store },
  ];

  const mainView = m ? <MyOrderPage code={m.code} /> : tab === "orders" ? <Orders /> : tab === "addr" ? <Addresses /> : tab === "points" ? <Points me={me} /> : <Profile me={me} />;

  return (
    <Page gap={6}>
      <Crumbs items={m ? [{ label: "Tài khoản", href: "/tai-khoan" }, { label: "Đơn hàng", href: "/tai-khoan/don-hang" }, { label: m.code }] : [{ label: "Trang chủ", href: "/" }, { label: "Tài khoản" }]} />
      <Card padding={mobile ? 4 : 5} xstyle={s.catCard}>
        <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
          <HStack gap={4} vAlign="center">
            <Avatar name={me.fullName} size={mobile ? 56 : 68} />
            <VStack gap={0.5}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={1}>Xin chào, {me.fullName}</Heading>
                <Badge label={me.kind === "b2b" && me.b2bStatus === "approved" ? "Khách sỉ" : "Thành viên"} variant={me.kind === "b2b" && me.b2bStatus === "approved" ? "success" : "neutral"} />
              </HStack>
              <Text color="secondary">{me.email}</Text>
            </VStack>
          </HStack>
          {me.points != null && (
            <Card variant="green" padding={3}>
              <Text type="supporting" size="sm" color="secondary" data-testid="points-header">
                <b>{num(me.points)}</b> điểm thành viên{me.pointValueVnd ? ` (1 điểm = ${money(me.pointValueVnd)})` : ""}
              </Text>
            </Card>
          )}
        </HStack>
      </Card>

      {mobile ? (
        <VStack gap={5}>
          <TabList value={tab} onChange={() => {}} hasDivider>
            <Tab value="orders" label="Đơn hàng" href="/tai-khoan/don-hang" />
            <Tab value="addr" label="Sổ địa chỉ" href="/tai-khoan/dia-chi" />
            {me.points != null && <Tab value="points" label="Điểm thưởng" href="/tai-khoan/diem" />}
            <Tab value="profile" label="Hồ sơ" href="/tai-khoan" />
            <Tab value="b2b" label={b2bLabel} href="/si" />
          </TabList>
          {mainView}
        </VStack>
      ) : (
        <Grid columns={2} gap={6} xstyle={s.accountCols} align="start">
          <VStack gap={0} xstyle={s.sticky} role="navigation" aria-label="Điều hướng tài khoản">
            <Card padding={2} xstyle={s.catCard}>
              <VStack gap={1}>
                {navItems.map((n) => (
                  <RouterLink
                    key={n.key}
                    href={n.href}
                    aria-current={tab === n.key ? "page" : undefined}
                    {...stylex.props(s.sideNavLink, tab === n.key && s.sideNavActive)}
                  >
                    <Icon icon={n.icon} size="sm" color={tab === n.key ? "accent" : "secondary"} />
                    <span>{n.label}</span>
                  </RouterLink>
                ))}
              </VStack>
            </Card>
          </VStack>
          <VStack gap={5}>{mainView}</VStack>
        </Grid>
      )}
    </Page>
  );
}
