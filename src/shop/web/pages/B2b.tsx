import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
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
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Table } from "@astryxdesign/core/Table";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Store, Search } from "lucide-react";
import { api, ApiError, errMsg, type Card as ProductData, type OrderView } from "../lib/api";
import { money, parseDec, todayVN, unitName, uuid } from "../lib/format";
import { usePageMeta } from "../lib/router";
import { announce, useAuth } from "../lib/store";
import { Empty, ErrorBox, MoneyRow, Page, s, useAsync, useMobile } from "../kit";
import { Notice } from "../kit-more";
import { SkFormPage, SkList } from "../kit-skeleton";

interface Credit { creditLimit: number; balance: number; available: number; overdueAmount: number; overdue: boolean }
interface B2bAddr { id: number; label: string | null; address: string; isDefault: boolean }

function LinkRequest() {
  const { refresh } = useAuth();
  const [f, setF] = useState({ companyName: "", taxCode: "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (!f.companyName.trim()) { setErr("Vui lòng nhập tên công ty / cửa hàng."); return; }
    if (!/^[0-9-]{8,20}$/.test(f.taxCode.trim())) { setErr("Mã số thuế chưa hợp lệ (8–20 chữ số)."); return; }
    setBusy(true);
    try { await api("/b2b/link-request", { body: { companyName: f.companyName.trim(), taxCode: f.taxCode.trim(), note: f.note.trim() || undefined } }); announce("Đã gửi yêu cầu liên kết khách sỉ"); await refresh(); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} noValidate>
      <Card padding={5}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>Đăng ký tài khoản mua sỉ</Heading>
            <Text color="secondary">Dành cho nhà hàng, quán ăn, cửa hàng. Gửi thông tin để cửa hàng liên kết tài khoản với hồ sơ khách sỉ và áp bảng giá sỉ.</Text>
          </VStack>
          <TextInput label="Tên công ty / cửa hàng" autoComplete="organization" value={f.companyName} onChange={(v) => setF({ ...f, companyName: v })} />
          <TextInput label="Mã số thuế" inputMode="numeric" value={f.taxCode} onChange={(v) => setF({ ...f, taxCode: v })} />
          <TextArea label="Ghi chú (không bắt buộc)" rows={2} maxLength={500} value={f.note} onChange={(v) => setF({ ...f, note: v })} />
          {err && <Notice kind="err">{err}</Notice>}
          <Button type="submit" label="Gửi yêu cầu" variant="primary" size="lg" width="100%" isLoading={busy} />
        </VStack>
      </Card>
    </form>
  );
}

/** Giá trị trễ `ms` sau lần đổi cuối (gõ ô tìm không gọi máy chủ mỗi phím). */
function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

function QuickOrder() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  const cat = useAsync(() => api<{ items: ProductData[]; nextCursor: string | null; creditStatus: Credit }>(`/b2b/catalog${dq ? `?q=${encodeURIComponent(dq)}` : ""}`), [dq]);
  // Nhớ mọi mặt hàng đã thấy: số lượng đã gõ giữ nguyên khi đổi từ khoá tìm (đơn = mọi hàng có số lượng, không chỉ hàng đang hiện)
  const seen = useRef(new Map<number, ProductData>());
  for (const c of cat.data?.items ?? []) seen.current.set(c.id, c);
  const [onlyEntered, setOnlyEntered] = useState(false);
  const addrs = useAsync(() => api<{ items: B2bAddr[] }>("/b2b/addresses"), []);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [addr, setAddr] = useState<number | "">("");
  const [date, setDate] = useState(todayVN(1));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; blocked?: boolean } | null>(null);
  const [done, setDone] = useState<OrderView | null>(null);
  const [uid, setUid] = useState(uuid());
  useEffect(() => { if (addr === "" && addrs.data?.items.length) setAddr((addrs.data.items.find((a) => a.isDefault) ?? addrs.data.items[0]).id); }, [addrs.data, addr]);

  const lines = useMemo(() => {
    const out: { c: ProductData; qty: number }[] = [];
    for (const [id, raw] of Object.entries(qty)) { const c = seen.current.get(Number(id)); const v = parseDec(raw ?? ""); if (c && v > 0) out.push({ c, qty: v }); }
    return out;
  }, [cat.data, qty]);
  const rows = onlyEntered ? lines.map((l) => l.c) : cat.data?.items ?? [];
  // Thuế GTGT theo dòng (cùng công thức máy chủ: làm tròn từng dòng); -1 = không chịu thuế
  const taxed = lines.map((l) => { const amt = Math.round(l.c.price * l.qty); const bp = l.c.vatRateBp ?? 0; return { amt, bp, vat: bp > 0 ? Math.round((amt * bp) / 10000) : 0 }; });
  const subtotal = taxed.reduce((s, l) => s + l.amt, 0);
  const vatTotal = taxed.reduce((s, l) => s + l.vat, 0);
  const vatRows = [...new Set(taxed.filter((l) => l.bp > 0).map((l) => l.bp))].sort((a, b) => a - b).map((bp) => ({ bp, vat: taxed.filter((l) => l.bp === bp).reduce((s, l) => s + l.vat, 0) }));
  const total = subtotal + vatTotal;
  const credit = cat.data?.creditStatus;
  const overLimit = !!credit && credit.creditLimit > 0 && total > Math.max(0, credit.available);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setErr(null);
    if (!lines.length) { setErr({ msg: "Vui lòng nhập số lượng cho ít nhất một mặt hàng." }); return; }
    if (addr === "") { setErr({ msg: "Vui lòng chọn địa chỉ giao hàng." }); return; }
    setBusy(true);
    try {
      const o = await api<OrderView>("/b2b/orders", { body: { clientUuid: uid, addressId: addr, deliveryDate: date, note: note.trim() || undefined, lines: lines.map((l) => ({ productId: l.c.id, unit: l.c.baseUnit, qty: l.qty })) } });
      setDone(o); setQty({}); setUid(uuid()); announce(`Đã tạo đơn ${o.code}`); cat.reload();
    } catch (x) {
      const a = x as ApiError;
      if (a.status !== 0 && a.status < 500) setUid(uuid());
      setErr({ msg: a.code === "credit_blocked" ? `Đơn bị chặn do công nợ: ${a.message}` : a.message, blocked: a.code === "credit_blocked" });
      cat.reload();
    } finally { setBusy(false); }
  };

  const mobile = useMobile();
  return (
    <VStack gap={5}>
      {credit && (
        <Card variant={credit.overdue ? "orange" : "green"} padding={5} data-testid="credit">
          <VStack gap={3}>
            <Heading level={2}>Công nợ của bạn</Heading>
            <Grid columns={{ minWidth: 180, max: 4 }} gap={4}>
              <VStack gap={0}><Text type="supporting" size="sm" color="secondary">Hạn mức</Text><Text weight="bold" hasTabularNumbers>{money(credit.creditLimit)}</Text></VStack>
              <VStack gap={0}><Text type="supporting" size="sm" color="secondary">Dư nợ hiện tại</Text><Text weight="bold" hasTabularNumbers>{money(credit.balance)}</Text></VStack>
              <VStack gap={0}><Text type="supporting" size="sm" color="secondary">Còn có thể đặt</Text><Text weight="bold" hasTabularNumbers color="accent" xstyle={credit.available <= 0 ? s.errorText : undefined}>{money(Math.max(0, credit.available))}</Text></VStack>
              {credit.overdue && <VStack gap={0}><Text type="supporting" size="sm" color="secondary">Quá hạn</Text><Text weight="bold" hasTabularNumbers xstyle={s.errorText}>{money(credit.overdueAmount)}</Text></VStack>}
            </Grid>
            {credit.overdue && <Text type="supporting" size="sm" xstyle={s.errorText}>Bạn có công nợ quá hạn; đơn mới có thể bị chặn đến khi thanh toán.</Text>}
          </VStack>
        </Card>
      )}
      {done && <Notice kind="ok" title={`Đã tạo đơn ${done.code}`}>{`Tổng thanh toán ${money(done.total)}${done.vatByLine ? ` = tiền hàng ${money(done.subtotal)} + thuế GTGT ${money(done.vatAmount ?? 0)}` : ""}. Xem đơn trong mục Tài khoản › Đơn hàng.`}</Notice>}
      <form onSubmit={submit} noValidate>
        <VStack gap={5}>
          <HStack gap={4} vAlign="center" wrap="wrap">
            <TextInput label="Tìm hàng" isLabelHidden type="search" placeholder="Tìm mặt hàng…" startIcon={<Icon icon={Search} />} value={q} onChange={setQ} hasClear width={mobile ? "100%" : 360} />
            <Switch label={`Chỉ hiện dòng đã nhập (${lines.length})`} value={onlyEntered} onChange={setOnlyEntered} />
          </HStack>
          {!onlyEntered && cat.loading && !cat.data ? <SkList rows={6} label="Đang tải bảng hàng" /> : !onlyEntered && cat.error ? <ErrorBox error={cat.error} onRetry={cat.reload} /> : rows.length === 0 ? <Empty title={onlyEntered ? "Chưa nhập số lượng mặt hàng nào" : "Không có mặt hàng phù hợp"} /> : (
            <Card padding={0}>
              <Table
                data={rows as any} idKey="id" density="balanced"
                columns={[
                  { key: "n", header: "Mặt hàng", renderCell: (c: ProductData) => <VStack gap={0}><Text weight="semibold">{c.name}</Text>{c.origin && <Text type="supporting" size="sm" color="secondary">{c.origin}</Text>}</VStack> },
                  { key: "p", header: "Giá sỉ", align: "end", renderCell: (c: ProductData) => <VStack gap={0} hAlign="end" align="end"><Text hasTabularNumbers>{money(c.price)} / {unitName(c.baseUnit)}</Text>{(c.vatRateBp ?? 0) > 0 && <Text type="supporting" size="sm" color="secondary">+ GTGT {c.vatRateBp! / 100}%</Text>}</VStack> },
                  { key: "q", header: "Số lượng", align: "end", width: 130, renderCell: (c: ProductData) => <TextInput label={`Số lượng ${c.name} (${unitName(c.baseUnit)})`} isLabelHidden inputMode="decimal" placeholder="0" value={qty[c.id] ?? ""} onChange={(v) => setQty({ ...qty, [c.id]: v })} /> },
                  { key: "t", header: "Thành tiền", align: "end", renderCell: (c: ProductData) => { const v = parseDec(qty[c.id] ?? ""); return <Text weight="semibold" hasTabularNumbers>{v > 0 ? money(Math.round(c.price * v)) : "—"}</Text>; } },
                ] as any}
              />
            </Card>
          )}
          <Card padding={5}>
            <VStack gap={4}>
              <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
                <Selector label="Địa chỉ giao hàng" placeholder="Chọn địa chỉ…" value={addr === "" ? undefined : String(addr)} onChange={(v) => setAddr(v ? Number(v) : "")} options={(addrs.data?.items ?? []).map((a) => ({ value: String(a.id), label: `${a.label ? `${a.label} — ` : ""}${a.address}` }))} />
                <DateInput label="Ngày giao" value={date as any} min={todayVN(0) as any} onChange={(v) => v && setDate(v)} />
              </Grid>
              <TextInput label="Ghi chú" value={note} onChange={setNote} />
              {addrs.data && addrs.data.items.length === 0 && <Notice kind="warn">Hồ sơ của bạn chưa có địa chỉ giao hàng. Vui lòng liên hệ cửa hàng để bổ sung.</Notice>}
              {err && <Notice kind="err">{err.msg}</Notice>}
              {lines.length > 0 && (
                <VStack gap={2} data-testid="b2b-totals">
                  <MoneyRow label="Tổng tiền hàng" value={money(subtotal)} valueTestId="b2b-subtotal" />
                  {vatRows.map((v) => <MoneyRow key={v.bp} label={`Thuế GTGT ${v.bp / 100}%`} value={money(v.vat)} />)}
                  <Divider />
                  <MoneyRow label="Tổng thanh toán" value={money(total)} strong valueTestId="b2b-total" />
                </VStack>
              )}
              {overLimit && <Notice kind="warn">Tổng thanh toán (đã gồm thuế) {money(total)} vượt phần còn có thể đặt {money(Math.max(0, credit!.available))}. Đơn có thể bị chặn do công nợ.</Notice>}
              <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                <Text>{lines.length} mặt hàng · <b>{money(total)}</b>{vatTotal > 0 && <Text type="inherit" color="secondary"> đã gồm thuế</Text>}</Text>
                <Button type="submit" label={busy ? "Đang gửi…" : "Đặt hàng sỉ"} variant="primary" size="lg" isLoading={busy} />
              </HStack>
            </VStack>
          </Card>
        </VStack>
      </form>
    </VStack>
  );
}

export function B2bPage() {
  usePageMeta("Mua sỉ", "Đặt hàng sỉ rau củ quả cho nhà hàng, quán ăn, cửa hàng — giá sỉ, giao đúng ngày, công nợ cho khách được duyệt.");
  const { me, ready } = useAuth();
  if (!ready) return <SkFormPage label="Đang tải trang đặt sỉ" />;
  return (
    <Page width={1000} gap={6}>
      <Heading level={1}>Mua sỉ</Heading>
      {!me ? (
        <Card padding={6}>
          <VStack gap={4}>
            <HStack gap={3} vAlign="center"><Icon icon={Store} color="accent" /><Text type="large">Giá sỉ, công nợ và đặt nhanh theo bảng dành cho nhà hàng, quán ăn, cửa hàng.</Text></HStack>
            <Text color="secondary">Đăng nhập (hoặc tạo tài khoản) để gửi yêu cầu liên kết khách sỉ.</Text>
            <HStack gap={3} wrap="wrap"><Button label="Đăng nhập" variant="primary" href="/dang-nhap?next=/si" /><Button label="Tạo tài khoản" variant="secondary" href="/dang-ky?next=/si" /></HStack>
          </VStack>
        </Card>
      ) : me.kind === "b2b" && me.b2bStatus === "approved" ? <QuickOrder /> : me.b2bStatus === "pending" ? (
        <Notice kind="info">Yêu cầu liên kết khách sỉ của bạn đang chờ cửa hàng duyệt. Chúng tôi sẽ liên hệ khi có kết quả.</Notice>
      ) : (
        <VStack gap={4}>
          {me.b2bStatus === "rejected" && <Notice kind="warn">Yêu cầu trước đó chưa được duyệt. Bạn có thể gửi lại với thông tin chính xác hơn.</Notice>}
          <LinkRequest />
        </VStack>
      )}
    </Page>
  );
}
