import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Token } from "@astryxdesign/core/Token";
import { Grid } from "@astryxdesign/core/Grid";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { DateInput } from "@astryxdesign/core/DateInput";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Trash2, Copy, ImageUp, FileText, ListPlus, Plus, X } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { todayVN, uuid, unitLabel, fmtDay } from "../../format";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync, useDebounced } from "../../components/ui";
import { gridAmount, gridPrice, gridTotals, lineFor, VAT_OPTIONS, type GridLine } from "../b2b/OrderLines";
import type { ProductLite } from "../b2b/kit";
import Nguon from "./Nguon";
import { FormDialog, HStack, VStack, Tien, Trang, useNarrow, vnd } from "./kit";

type FLine = GridLine & { disc: number; note: string };
type Tab = {
  key: string; orderId?: number; status?: string; customerId: string; addressId: string; date: string; window: string; quoteId?: number; note: string; discount: number; discountReason: string; lines: FLine[]; uuid: string;
};
const newTab = (over: Partial<Tab> = {}): Tab => ({ key: Math.random().toString(36).slice(2, 8), customerId: "", addressId: "", date: todayVN(1), window: "", note: "", discount: 0, discountReason: "", lines: [], uuid: uuid(), ...over });

const factor = (l: GridLine) => (l.unit === l.product.baseUnit ? 1000 : l.product.units?.find((u) => u.unit === l.unit)?.factorMilli ?? 1000);
const lineNet = (l: FLine) => gridAmount(l) - Math.round((gridAmount(l) * l.disc) / 10000);

/** Tổng đơn như máy chủ: chiết khấu dòng, chiết khấu cả đơn chia theo tỷ lệ (dòng cuối nhận phần dư), thuế sau chiết khấu, làm tròn từng dòng. */
function tong(lines: FLine[], orderDiscount: number) {
  const net = lines.map(lineNet);
  const base = net.reduce((s, x) => s + x, 0);
  let left = Math.min(orderDiscount, base);
  const cut = net.map((n, i) => { const sh = i === net.length - 1 ? left : Math.min(left, Math.round(((orderDiscount || 0) * n) / (base || 1))); left -= sh; return sh; });
  let goods = 0, vat = 0;
  lines.forEach((l, i) => { const a = net[i] - cut[i]; goods += a; vat += l.vatRateBp > 0 ? Math.round((a * l.vatRateBp) / 10000) : 0; });
  const lineDisc = lines.reduce((s, l) => s + (gridAmount(l) - lineNet(l)), 0);
  return { goods, vat, total: goods + vat, discount: lineDisc + Math.min(orderDiscount, base) };
}

export default function OrderForm({ editId }: { editId?: number }) {
  const can = useCan();
  const nho = useNarrow();
  const search = new URLSearchParams(location.search);
  const [tabs, setTabs] = useState<Tab[]>([newTab({ customerId: search.get("customerId") ?? "", date: search.get("date") || todayVN(1) })]);
  const [cur, setCur] = useState(0);
  const t = tabs[cur];
  const set = useCallback((p: Partial<Tab>) => setTabs((a) => a.map((x, i) => (i === cur ? { ...x, ...p } : x))), [cur]);
  const [tim, setTim] = useState("");
  const dtim = useDebounced(tim, 200);
  const [picker, setPicker] = useState(false);
  const [nguon, setNguon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [block, setBlock] = useState<any>(null);
  const [err, setErr] = useState("");
  const loaded = useRef(false);

  const custs = useAsync(() => get("/customers", { type: "b2b", limit: 200 }, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), []);
  const cd = useAsync(() => (t.customerId ? get(`/customers/${t.customerId}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [t.customerId]);
  const wins = useAsync(() => get("/b2b/delivery-windows", undefined, { silent: true }).then((r: any) => r.windows as string[]).catch(() => [] as string[]), []);
  const cust: any = (custs.data ?? []).find((c: any) => String(c.id) === t.customerId);
  const addrs: any[] = (cd.data as any)?.addresses ?? [];

  // chọn khách → chi nhánh mặc định
  useEffect(() => { if (addrs.length && !addrs.some((a) => String(a.id) === t.addressId)) set({ addressId: String((addrs.find((a) => a.isDefault) ?? addrs[0]).id) }); }, [cd.data]); // eslint-disable-line

  // sửa đơn có sẵn / sao chép đơn
  useEffect(() => {
    if (loaded.current) return;
    const copy = Number(search.get("copy")) || 0;
    const id = editId ?? copy;
    if (!id) return;
    loaded.current = true;
    (async () => {
      const o: any = await get(`/b2b/orders/${id}`);
      const lines: FLine[] = [];
      for (const l of o.lines) {
        let p: ProductLite = { id: l.productId, name: l.productName, baseUnit: l.unit };
        try { const pr: any = await get(`/products/${l.productId}`, undefined, { silent: true }); p = { id: pr.id, name: pr.name, baseUnit: pr.baseUnit, units: pr.units, vatRateBp: pr.vatRateBp, availableMilli: pr.availableMilli, kind: pr.kind }; } catch { /* dùng tối thiểu */ }
        const g = await lineFor(p, { customerId: o.customerId }, { qty: l.qty, unit: l.unit, vat: l.vatRateBp });
        lines.push({ ...g, unitPrice: l.unitPrice, disc: 0, note: l.note ?? "" });
      }
      setTabs([newTab({ customerId: String(o.customerId), addressId: String(o.addressId), date: editId ? o.deliveryDate : todayVN(1), window: o.deliveryWindow ?? "", note: o.note ?? "", lines, ...(editId ? { orderId: o.id, status: o.status, uuid: "" } : {}) })]);
    })().catch(() => toast("Không tải được đơn", "error"));
  }, []); // eslint-disable-line

  const so = useMemo(() => tong(t.lines, t.discount), [t.lines, t.discount]);
  const prev = useAsync(
    () => (t.customerId ? get("/b2b/credit-preview", { customerId: t.customerId, amount: so.total, excludeOrderId: t.orderId }, { silent: true }).catch(() => null) : Promise.resolve(null)),
    [t.customerId, so.total, t.orderId],
  );
  const cp: any = prev.data;
  const pt = cp?.creditLimit ? Math.round((cp.projected / cp.creditLimit) * 100) : 0;
  const vuot = !!cp && (cp.overBy > 0 || cp.overdueCount > 0);
  const dup = useAsync(
    () => (t.customerId && t.addressId && t.date && !t.orderId ? get("/b2b/duplicate-check", { customerId: t.customerId, addressId: t.addressId, deliveryDate: t.date }, { silent: true }).then((r: any) => r.duplicates as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])),
    [t.customerId, t.addressId, t.date, t.orderId],
  );
  const freq = useAsync(() => (t.customerId ? get(`/b2b/customers/${t.customerId}/frequent-items`, undefined, { silent: true }).then((r: any) => r.items as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])), [t.customerId]);
  const recent = useAsync(() => (t.customerId ? get("/b2b/orders", { customerId: t.customerId, limit: 3 }, { silent: true }).then((r: any) => r.items as any[]).catch(() => [] as any[]) : Promise.resolve([] as any[])), [t.customerId]);
  const found = useAsync(() => (dtim.trim() ? get("/products", { q: dtim, limit: 8, active: 1 }, { silent: true }).then((r) => items<ProductLite>(r)).catch(() => [] as ProductLite[]) : Promise.resolve([] as ProductLite[])), [dtim]);
  const lastP = useAsync(
    () => (t.customerId && t.lines.length ? get(`/b2b/customers/${t.customerId}/last-prices`, { productIds: t.lines.map((l) => l.product.id).join(",") }, { silent: true }).then((r: any) => r.prices as Record<string, any>).catch(() => ({} as Record<string, any>)) : Promise.resolve({} as Record<string, any>)),
    [t.customerId, t.lines.map((l) => l.product.id).join(",")],
  );

  const addProduct = async (p: ProductLite, qty = 0) => {
    const g = await lineFor(p, { groupId: cust?.customerGroupId, customerId: cust?.id }, { qty });
    if (g.source === "suggested" && g.sug) g.unitPrice = g.sug.suggested; // hàng chưa có bảng giá: dùng giá gợi ý từ giá nhập
    setTabs((a) => a.map((x, i) => (i === cur ? { ...x, lines: [...x.lines, { ...g, disc: 0, note: "" }] } : x)));
  };
  const focusFrom = useRef<number | null>(null);
  /** Thêm nhiều hàng một lượt (bỏ hàng đã có / trùng), rồi đưa con trỏ vào ô số lượng dòng đầu tiên vừa thêm. */
  const addMany = async (ps: ProductLite[]) => {
    const have = new Set(t.lines.map((l) => Number(l.product.id)));
    const moi = ps.filter((p) => { if (have.has(Number(p.id))) return false; have.add(Number(p.id)); return true; });
    if (!moi.length) { toast("Các hàng đã chọn đều có trong đơn", "info"); return; }
    const gs: FLine[] = [];
    for (const p of moi) {
      const g = await lineFor(p, { groupId: cust?.customerGroupId, customerId: cust?.id }, { qty: 0 });
      if (g.source === "suggested" && g.sug) g.unitPrice = g.sug.suggested;
      gs.push({ ...g, disc: 0, note: "" });
    }
    focusFrom.current = t.lines.length;
    setTabs((a) => a.map((x, i) => (i === cur ? { ...x, lines: [...x.lines, ...gs] } : x)));
  };
  useEffect(() => {
    if (focusFrom.current == null) return;
    const n = focusFrom.current; focusFrom.current = null;
    // hộp thoại trả focus về nút mở khi đóng → thử lại vài lần cho tới khi ô số lượng nhận focus
    const qty = () => [...document.querySelectorAll<HTMLInputElement>("main input, #main input")].filter((el) => el.labels?.[0]?.textContent?.trim() === "Số lượng" || el.getAttribute("aria-label") === "Số lượng");
    let k = 0;
    const id = setInterval(() => { const el = qty()[n]; el?.focus(); if ((el && document.activeElement === el) || ++k > 12) clearInterval(id); }, 120);
  }, [t.lines.length]);
  const dat = (i: number, p: Partial<FLine>) => set({ lines: t.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const bo = (i: number) => set({ lines: t.lines.filter((_, k) => k !== i) });

  const hopLe = () => {
    if (!t.customerId) return "Chọn khách hàng";
    if (!t.addressId) return "Chọn chi nhánh giao";
    if (!t.lines.length) return "Chưa có hàng trong đơn";
    if (t.lines.some((l) => !(l.qty > 0))) return "Có dòng chưa nhập số lượng";
    if ((t.lines.some((l) => l.disc > 0) || t.discount > 0) && t.discountReason.trim().length < 3) return "Chiết khấu cần ghi lý do";
    return "";
  };
  const body = () => ({
    customerId: Number(t.customerId), addressId: Number(t.addressId), deliveryDate: t.date, ...(t.quoteId ? { quoteId: t.quoteId } : {}), deliveryWindow: t.window || undefined, note: t.note || undefined,
    lines: t.lines.map((l) => ({ productId: l.product.id, unit: l.unit, qty: l.qty, vatRateBp: l.vatRateBp < 0 ? null : l.vatRateBp, ...(l.unitPrice > 0 || l.source === "suggested" ? { unitPrice: gridPrice(l) } : {}), ...(l.disc ? { discountBp: l.disc } : {}), ...(l.note ? { note: l.note } : {}) })),
    ...(t.discount > 0 ? { orderDiscount: t.discount } : {}), ...(t.discountReason ? { discountReason: t.discountReason } : {}),
  });
  const luu = async (draft: boolean) => {
    const e = hopLe(); setErr(e);
    if (e) return;
    setBusy(true);
    try {
      let o: any;
      if (t.orderId) {
        o = await put(`/b2b/orders/${t.orderId}`, body(), { silent: true });
        if (!draft && t.status === "draft") o = await post(`/b2b/orders/${t.orderId}/confirm`, {}, { silent: true });
      } else o = await post("/b2b/orders", { ...body(), clientUuid: t.uuid, ...(draft ? { draft: true } : {}) }, { silent: true });
      toast(draft ? `Đã lưu nháp ${o.code}` : `Đã lưu đơn ${o.code}`, "ok");
      if (tabs.length > 1) { setTabs((a) => a.filter((_, i) => i !== cur)); setCur(0); } else navigate(`/b2b-orders/${o.id}`);
    } catch (x) {
      if (x instanceof ApiError && x.code === "credit_blocked") setBlock(x.details ?? {});
      else toast((x as Error).message || "Không lưu được đơn", "error");
    } finally { setBusy(false); }
  };

  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "F9") { e.preventDefault(); luu(false); } if (e.key === "F2") { e.preventDefault(); document.querySelector<HTMLInputElement>("input[aria-label='Tìm hàng']")?.focus(); } };
    window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f);
  });

  const rows = t.lines.map((l, i) => ({ i, l }));
  type R = typeof rows[number] & Record<string, unknown>;
  const cols: TableColumn<R>[] = [
    { key: "i", header: "#", width: pixel(36), renderCell: (r) => <Text>{r.i + 1}</Text> },
    { key: "ten", header: "Hàng", width: proportional(3, { minWidth: 150 }), renderCell: (r) => {
      const lp = lastP.data?.[String(r.l.product.id)]; const g = gridPrice(r.l); const lech = lp && g && Math.abs(g - lp.unitPrice) / lp.unitPrice > 0.15;
      return (
        <VStack gap={0.5} width="100%">
          <Text weight="semibold">{r.l.product.name}</Text>
          <Text type="supporting" size="xsm">{[r.l.product.sku, r.l.product.kind === "service" ? "Dịch vụ" : r.l.product.availableMilli != null ? `tồn ${r.l.product.availableMilli / 1000}` : "", lp ? `lần trước ${vnd(lp.unitPrice)} (${fmtDay(lp.date).slice(0, 5)})${lech ? " · lệch >15%" : ""}` : ""].filter(Boolean).join(" · ")}</Text>
          <TextInput label="Ghi chú dòng" isLabelHidden size="sm" value={r.l.note} onChange={(v) => dat(r.i, { note: v })} placeholder="Ghi chú (chín vừa…)" width="100%" />
        </VStack>); } },
    { key: "sl", header: "Số lượng", align: "end", width: pixel(168), renderCell: (r) => (
      <HStack gap={1} align="center" justify="end" wrap="nowrap"><NumberInput label="Số lượng" isLabelHidden size="sm" value={r.l.qty || undefined} min={0} step={0.5} onChange={(v: number) => dat(r.i, { qty: v || 0 })} width={80} />
        {(r.l.product.units?.length ?? 0) > 0 ? <Selector label="Đơn vị" isLabelHidden size="sm" value={r.l.unit} onChange={(v) => dat(r.i, { unit: v })} options={[r.l.product.baseUnit, ...(r.l.product.units ?? []).map((u) => u.unit)].map((u) => ({ value: u, label: unitLabel(u) }))} width={76} /> : <Text type="supporting">{unitLabel(r.l.unit)}</Text>}</HStack>) },
    { key: "gia", header: "Đơn giá", align: "end", width: pixel(108), renderCell: (r) => (
      <VStack gap={0.5} align="end"><Text hasTabularNumbers>{vnd(gridPrice(r.l))}</Text>{r.l.source === "suggested" ? <Badge variant="warning" label="Giá gợi ý" /> : null}</VStack>) },
    { key: "ck", header: "CK %", align: "end", width: pixel(80), renderCell: (r) => <NumberInput label="Chiết khấu %" isLabelHidden size="sm" value={r.l.disc / 100 || undefined} min={0} max={100} step={0.5} onChange={(v: number) => dat(r.i, { disc: Math.round((v || 0) * 100) })} width={68} /> },
    { key: "thue", header: "Thuế", align: "end", width: pixel(92), renderCell: (r) => <Selector label="Thuế" isLabelHidden size="sm" value={String(r.l.vatRateBp)} onChange={(v) => dat(r.i, { vatRateBp: Number(v) })} options={VAT_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))} width={80} /> },
    { key: "tt", header: "Thành tiền", align: "end", width: pixel(104), renderCell: (r) => <Tien v={vnd(lineNet(r.l))} bold /> },
    { key: "x", header: "", width: pixel(36), renderCell: (r) => <IconButton label="Xoá dòng" size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => bo(r.i)} /> },
  ];

  const phai = (
    <VStack gap={4}>
      <VStack gap={2}>
        <Heading level={5}>Đơn gần đây của khách</Heading>
        {(recent.data ?? []).length ? recent.data!.map((d: any) => (
          <Card key={d.id} padding={3}><VStack gap={1}>
            <HStack justify="between"><Text weight="semibold" size="sm">{d.code}</Text><Text size="sm" hasTabularNumbers>{vnd(d.total)}</Text></HStack>
            <Text type="supporting" size="xsm">{d.addressLabel} · {fmtDay(d.deliveryDate)}</Text>
            <Button label="Sao chép đơn này" size="sm" icon={<Copy size={14} />} onClick={() => navigate(`/b2b-orders/moi?copy=${d.id}`)} />
          </VStack></Card>)) : <Text type="supporting" size="xsm">{t.customerId ? "Khách chưa có đơn nào." : "Chọn khách để xem đơn gần đây."}</Text>}
      </VStack>
      <VStack gap={2}>
        <Heading level={5}>Khách hay đặt</Heading>
        <HStack gap={1} wrap="wrap">{(freq.data ?? []).map((f: any) => <Token key={f.productId} label={f.name} size="sm" icon={<Plus size={12} />} onClick={() => addProduct({ id: f.productId, name: f.name, baseUnit: f.baseUnit }, 1)} />)}</HStack>
        <Text type="supporting" size="xsm">Theo 90 ngày gần nhất. Bấm để thêm vào đơn.</Text>
      </VStack>
    </VStack>
  );

  const chan = (
    <HStack justify="between" align="center" gap={3} wrap="wrap">
      <VStack gap={0.5}>
        <Text type="supporting" size="xsm">Tổng cộng ({t.lines.length} dòng{so.discount ? `, chiết khấu ${vnd(so.discount)}` : ""}, thuế {vnd(so.vat)})</Text>
        <Heading level={3}>{vnd(so.total)}</Heading>
      </VStack>
      <HStack gap={2} wrap="wrap">
        <Button label="Huỷ" variant="ghost" onClick={() => navigate("/b2b-orders")} />
        {(!t.orderId || t.status === "draft") && <Button label="Lưu nháp" onClick={() => luu(true)} isDisabled={busy} />}
        <Button label={t.orderId && t.status !== "draft" ? "Lưu thay đổi" : "Lưu và giữ hàng"} variant="primary" onClick={() => luu(false)} isDisabled={busy} endContent={nho ? undefined : <Kbd keys="F9" />} />
      </HStack>
    </HStack>
  );

  return (
    <Trang title={t.orderId ? `Sửa đơn sỉ` : "Tạo đơn bán sỉ"} hint="Mỗi chi nhánh một đơn; hạn mức tính chung cho công ty mẹ." phai={phai} phaiRong={320} footer={chan}>
      <VStack gap={4}>
        <HStack gap={1} align="center" wrap="wrap">
          <TabList value={String(cur)} onChange={(v) => setCur(Number(v))} size="sm">
            {tabs.map((x, i) => <Tab key={x.key} value={String(i)} label={`Đơn ${i + 1}${x.customerId ? " · " + ((custs.data ?? []).find((c: any) => String(c.id) === x.customerId)?.name ?? "").slice(0, 18) : ""}`} />)}
          </TabList>
          {!t.orderId && <Button label="Đơn mới" size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => { setTabs((a) => [...a, newTab()]); setCur(tabs.length); }} />}
          {tabs.length > 1 && <IconButton label="Đóng đơn này" size="sm" variant="ghost" icon={<X size={14} />} onClick={() => { setTabs((a) => a.filter((_, i) => i !== cur)); setCur(0); }} />}
        </HStack>
        {err ? <Banner status="error" title={err} /> : null}
        <Grid columns={{ minWidth: nho ? 240 : 200, repeat: "fit" }} gap={3}>
          <Selector label="Khách mẹ" hasSearch value={t.customerId} onChange={(v) => set({ customerId: v, addressId: "" })} placeholder="Chọn khách" isDisabled={!!t.orderId} options={(custs.data ?? []).map((c: any) => ({ value: String(c.id), label: `${c.code} · ${c.name}` }))} />
          <Selector label="Chi nhánh giao" value={t.addressId} onChange={(v) => set({ addressId: v })} options={addrs.map((a) => ({ value: String(a.id), label: a.label }))} placeholder="Chọn chi nhánh" />
          <DateInput label="Ngày giao" value={t.date as any} onChange={(v: any) => v && set({ date: v })} />
          <Selector label="Khung giờ giao" value={t.window} onChange={(v) => set({ window: v })} options={[{ value: "", label: "Không chọn" }, ...(wins.data ?? []).map((w) => ({ value: w, label: w }))]} />
        </Grid>
        {(dup.data ?? []).length > 0 && (
          <Banner status="warning" title={`Chi nhánh này đã có đơn giao ${fmtDay(t.date)}`}
            description={dup.data!.map((d: any) => `${d.code} (${d.lines} dòng, ${d.minutesAgo} phút trước)`).join("; ")}
            endContent={<Button label="Mở đơn đó" size="sm" onClick={() => navigate(`/b2b-orders/${dup.data![0].id}${dup.data![0].editable ? "/sua" : ""}`)} />} />
        )}
        {cp && (
          <Card padding={3} variant={vuot ? "red" : pt > 85 ? "orange" : "muted"}>
            <VStack gap={2}>
              <HStack justify="between" align="center" wrap="wrap" gap={2}>
                <Text weight="semibold">Hạn mức công ty mẹ {cust?.code ?? ""}</Text>
                <Text size="sm" hasTabularNumbers>{vnd(cp.projected)} / {vnd(cp.creditLimit)}</Text>
              </HStack>
              <ProgressBar label="Hạn mức đã dùng" isLabelHidden value={Math.min(pt, 100)} variant={vuot ? "error" : pt > 85 ? "warning" : "success"} />
              <Text type="supporting" size="xsm">Dư nợ {vnd(cp.balance)} + đơn đang mở {vnd(cp.openOrders)} + đơn này {vnd(cp.thisOrder)}. {cp.overBy > 0 ? `Vượt ${vnd(cp.overBy)}: lưu sẽ bị chặn, cần thu bớt nợ hoặc chủ duyệt.` : cp.overdueCount > 0 ? `Có ${cp.overdueCount} hoá đơn quá hạn (${vnd(cp.overdueAmount)}): lưu sẽ cần chủ duyệt.` : `Còn ${vnd(cp.available)}.`}</Text>
              {vuot && cp.branches?.length ? <Text type="supporting" size="xsm">Theo chi nhánh: {cp.branches.map((b: any) => `${b.code ?? b.label} ${vnd(b.outstanding)}${b.overdue ? ` (quá hạn ${vnd(b.overdue)})` : ""}`).join(" · ")}</Text> : null}
              {vuot && can("debt.write") ? <HStack gap={2} wrap="wrap"><Button label="Thu bớt nợ bằng QR" size="sm" onClick={() => navigate(`/debts?customer=${t.customerId}&qr=1`)} /></HStack> : null}
            </VStack>
          </Card>
        )}
        <HStack gap={2} wrap="wrap" align="center">
          <VStack width="100%" maxWidth={560}>
            <TextInput label="Tìm hàng" isLabelHidden startIcon="search" value={tim} onChange={setTim} width="100%" placeholder="Gõ mã hoặc tên hàng (F2), bấm hàng để thêm" />
          </VStack>
          <Button label="Chọn nhiều" icon={<ListPlus size={16} />} onClick={() => setPicker(true)} />
        </HStack>
        {tim.trim() && (found.data ?? []).length > 0 && (
          <Card padding={2}><VStack gap={1}>{found.data!.map((p) => <Button key={p.id} variant="ghost" label={`${p.name}${p.sku ? " · " + p.sku : ""}`} onClick={() => { addProduct(p); setTim(""); }} />)}</VStack></Card>
        )}
        <HStack gap={2} wrap="wrap">
          <Button label="Nhập từ ảnh · Zalo · Excel" size="sm" icon={<ImageUp size={16} />} onClick={() => navigate(`/b2b-orders/bulk?customerId=${t.customerId}&date=${t.date}`)} />
          <Button label="Từ báo giá · sao chép · đơn lặp" size="sm" icon={<FileText size={16} />} onClick={() => setNguon(true)} />
        </HStack>
        {nho ? (
          <VStack gap={2}>{rows.map((r) => (
            <Card key={r.l.key} padding={3}><VStack gap={2}>
              <HStack justify="between"><Text weight="semibold">{r.l.product.name}</Text><IconButton label="Xoá" size="sm" variant="ghost" icon={<Trash2 size={16} />} onClick={() => bo(r.i)} /></HStack>
              <Text type="supporting" size="xsm">{vnd(gridPrice(r.l))}/{unitLabel(r.l.unit)} · thuế {VAT_OPTIONS.find((o) => o.v === r.l.vatRateBp)?.label}</Text>
              <HStack gap={2} align="end"><NumberInput label="Số lượng" size="sm" value={r.l.qty || undefined} min={0} step={0.5} onChange={(v: number) => dat(r.i, { qty: v || 0 })} width={150} /><Text hasTabularNumbers weight="semibold">{vnd(lineNet(r.l))}</Text></HStack>
            </VStack></Card>))}</VStack>
        ) : <Table<R> data={rows as R[]} columns={cols} idKey="i" density="compact" emptyState={<Text>Chưa có hàng. Gõ mã hoặc tên hàng ở ô trên.</Text>} />}
        <Grid columns={{ minWidth: 220, repeat: "fit" }} gap={3}>
          <NumberInput label="Chiết khấu cả đơn (₫)" value={t.discount || undefined} min={0} step={1000} onChange={(v: number) => set({ discount: Math.round(v || 0) })} />
          <TextInput label="Lý do chiết khấu" value={t.discountReason} onChange={(v) => set({ discountReason: v })} placeholder="Bắt buộc khi có chiết khấu" />
          <TextInput label="Ghi chú đơn" value={t.note} onChange={(v) => set({ note: v })} />
        </Grid>
      </VStack>
      <PickMany open={picker} onClose={() => setPicker(false)} have={new Set(t.lines.map((l) => l.product.id))} onAdd={addMany} />
      {nguon && <Nguon customerId={t.customerId} onClose={() => setNguon(false)} onApply={(ls, ex) => set({ lines: [...t.lines, ...ls.map((l) => ({ ...l, disc: 0, note: "" }))], ...(ex.quoteId ? { quoteId: ex.quoteId } : {}), ...(ex.note && !t.note ? { note: ex.note } : {}) })} />}
      <Blocked info={block} onClose={() => setBlock(null)} customerId={t.customerId} cp={cp} />
    </Trang>
  );
}

function PickMany({ open, onClose, onAdd, have }: { open: boolean; onClose: () => void; onAdd: (p: ProductLite[]) => unknown; have: Set<number> }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [sel, setSel] = useState<string[]>([]);
  const [hoi, setHoi] = useState(false); // đang hỏi "Thêm N hàng đã chọn?"
  const known = useRef(new Map<string, ProductLite>()); // nhớ hàng đã thấy để chọn xuyên qua nhiều lần tìm
  const r = useAsync(() => (open ? get("/products", { q: dq, limit: 40, active: 1 }, { silent: true }).then((x) => items<ProductLite>(x)).catch(() => [] as ProductLite[]) : Promise.resolve([] as ProductLite[])), [dq, open]);
  useEffect(() => { if (open) { setSel([]); setQ(""); setHoi(false); known.current.clear(); } }, [open]);
  (r.data ?? []).forEach((p) => known.current.set(String(p.id), p));
  const shown = new Map((r.data ?? []).map((p) => [String(p.id), p] as const));
  for (const k of sel) if (!shown.has(k) && known.current.has(k)) shown.set(k, known.current.get(k)!);
  if (!open) return null;
  // Astryx trả khoá dạng chuỗi: luôn so/ tra bằng String()
  const chon = () => sel.map((k) => known.current.get(String(k))).filter((p): p is ProductLite => !!p);
  const them = () => { const ps = chon(); onClose(); void onAdd(ps); };
  const dong = () => { if (sel.length) setHoi(true); else onClose(); };
  const chan = hoi ? (
    <VStack gap={2}>
      <Text weight="semibold">Thêm {sel.length} hàng đã chọn vào đơn?</Text>
      <HStack gap={2} justify="end" wrap="wrap">
        <Button label="Quay lại chọn" variant="ghost" onClick={() => setHoi(false)} />
        <Button label="Bỏ, không thêm" onClick={onClose} />
        <Button label={`Thêm ${sel.length} hàng`} variant="primary" onClick={them} />
      </HStack>
    </VStack>
  ) : (
    <HStack gap={2} justify="between" align="center" wrap="wrap">
      <Text type="supporting" size="sm">Đã chọn {sel.length} hàng</Text>
      <HStack gap={2}>
        <Button label="Huỷ" variant="ghost" onClick={dong} />
        <Button label={sel.length ? `Thêm ${sel.length} hàng vào đơn` : "Thêm hàng vào đơn"} variant="primary" isDisabled={!sel.length} onClick={them} />
      </HStack>
    </HStack>
  );
  return (
    <FormDialog title="Chọn hàng cho đơn" subtitle="Tick nhiều hàng rồi bấm Thêm. Số lượng nhập ngay trên đơn." onClose={dong} footer={chan} tall width={560}>
      <VStack gap={3}>
        <TextInput label="Tìm hàng" isLabelHidden startIcon="search" value={q} onChange={setQ} placeholder="Tên hoặc mã hàng…" width="100%" />
        <CheckboxList label="Hàng" isLabelHidden value={sel} onChange={(v: string[]) => setSel(v.map(String))}>
          {[...shown.values()].map((p) => <CheckboxListItem key={p.id} value={String(p.id)} label={`${p.name}${p.sku ? " · " + p.sku : ""}${have.has(Number(p.id)) ? " (đã có trong đơn)" : ""}`} />)}
        </CheckboxList>
      </VStack>
    </FormDialog>
  );
}

function Blocked({ info, onClose, customerId, cp }: { info: any; onClose: () => void; customerId: string; cp: any }) {
  const nho = useNarrow();
  if (!info) return null;
  const noi = (
    <VStack gap={3} data-testid="credit-blocked">
      <Heading level={4}>Đơn đã lưu nhưng chưa giữ hàng</Heading>
      <Banner status="error" title="Vượt hạn mức hoặc có nợ quá hạn" description={`Đơn đã gửi chủ duyệt${info.approvalId ? ` (yêu cầu #${info.approvalId})` : ""}. Sau khi chủ duyệt, mở đơn và bấm “Giữ hàng lại”.`} />
      {cp?.branches?.length ? <Text type="supporting" size="xsm">Dư nợ theo chi nhánh: {cp.branches.map((b: any) => `${b.code ?? b.label} ${vnd(b.outstanding)}`).join(" · ")}</Text> : null}
      <HStack gap={2} wrap="wrap">
        <Button label="Thu bớt nợ bằng QR" variant="primary" onClick={() => navigate(`/debts?customer=${customerId}&qr=1`)} />
        {info.orderId ? <Button label="Mở đơn" onClick={() => navigate(`/b2b-orders/${info.orderId}`)} /> : null}
        <Button label="Đóng" variant="ghost" onClick={onClose} />
      </HStack>
    </VStack>
  );
  return nho ? <BottomSheet isOpen onOpenChange={(o) => !o && onClose()} label="Vượt hạn mức" height="tall" padding={4}>{noi}</BottomSheet> : <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={560}>{noi}</Dialog>;
}
