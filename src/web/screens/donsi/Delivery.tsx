import { useMemo, useRef, useState } from "react";
import { vatSummary } from "../../../worker/lib/customer-vat";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Grid } from "@astryxdesign/core/Grid";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { DateInput } from "@astryxdesign/core/DateInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { StackItem } from "@astryxdesign/core/Layout";
import { Printer } from "lucide-react";
import { ApiError, get, post } from "../../api";
import { fmtDay, todayVN, unitLabel, num } from "../../format";
import { navigate, usePath, useSearch, setQuery, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { useAsync, useAutoRefresh, useDebounced } from "../../components/ui";
import { usePagedList } from "../../components/list";
import { LoadingBar } from "../../components/skeleton";
import { Scanner } from "../../components/Scanner";
import { DELIVERY_STATUS, REJECT_REASONS, REJECT_LABEL, q3, round3 } from "../b2b/kit";
import { HStack, VStack, Gate, Tien, Trang, useNarrow, vnd, Nhom } from "./kit";
import { Modal } from "./OrderDetail";
import { MoneyBox } from "../../components/money-box";
import { htmlBreak, printA4Window } from "../../components/print-kit";

export default function Delivery() {
  const path = usePath();
  const m = path.match(/^\/deliveries\/(\d+)/);
  return m ? <DeliveryDetail id={Number(m[1])} /> : <DeliveryList />;
}

const blocked = () => toast("Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi thử lại", "error");

type Col3 = "confirmed" | "preparing" | "shipping";
const COLS: { v: Col3; label: string; hint: string; cta: string }[] = [
  { v: "confirmed", label: "Cần soạn", hint: "Không có đơn cần soạn", cta: "Soạn" },
  { v: "preparing", label: "Đang soạn", hint: "Không có phiếu đang soạn", cta: "Mở phiếu" },
  { v: "shipping", label: "Đang giao", hint: "Không có phiếu đang giao", cta: "Mở phiếu" },
];

const PAGE = 30;
/** Một cột của bảng việc: đơn theo trạng thái, lọc ngày giao / khung giờ / tìm ở máy chủ, phân trang theo con trỏ. */
function useCol(status: Col3, f: { date: string; win: string; q: string }) {
  const list = usePagedList<any>("/b2b/orders", { status, limit: PAGE, deliveryDate: f.date || undefined, deliveryWindow: f.win || undefined, q: f.q || undefined }, [f.date, f.win, f.q]);
  const [ready, setReady] = useState(false);
  if (!ready && !list.loading) setReady(true);
  const sorted = useMemo(() => [...list.rows].sort((a, b) => String(a.deliveryDate + (a.deliveryWindow ?? "99")).localeCompare(b.deliveryDate + (b.deliveryWindow ?? "99"))), [list.rows]);
  return { ...list, rows: sorted, ready, count: (list.extra?.summary?.count as number | undefined) ?? list.rows.length };
}
const reqId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `pick-${Date.now()}-${Math.random().toString(36).slice(2)}`);

function DeliveryList() {
  const nho = useNarrow();
  const can = useCan();
  const canPick = can("b2b.deliver");
  const search = useSearch();
  const sp = new URLSearchParams(search);
  const [view, setView] = useState(sp.get("tab") === "gop" ? "gop" : "bang");
  // Ngày giao đang chọn: lọc cả bảng việc (máy chủ) lẫn phiếu soạn gộp. Bỏ trống ở bảng việc = mọi ngày.
  const [date, setDateState] = useState(sp.get("date") ?? "");
  const setDate = (d: string) => { setDateState(d); setQuery({ date: d || undefined }); };
  useSearchChange((p, changed) => {
    if (changed("tab")) setView(p.get("tab") === "gop" ? "gop" : "bang");
    if (changed("date")) setDateState(p.get("date") ?? "");
  });
  const [win, setWin] = useState("");
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 300);
  const [tab, setTab] = useState<Col3>("confirmed");
  const wins = useAsync(() => get("/b2b/delivery-windows", undefined, { silent: true }).then((r: any) => r.windows as string[]).catch(() => [] as string[]), []);
  const f = { date, win, q: dq };
  const l1 = useCol("confirmed", f), l2 = useCol("preparing", f), l3 = useCol("shipping", f);
  const lists: Record<Col3, typeof l1> = { confirmed: l1, preparing: l2, shipping: l3 };
  const [busy, setBusy] = useState<number | null>(null);
  // Chọn nhiều đơn "Cần soạn" → tạo phiếu soạn một lần (hỏi xác nhận trước)
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [ask, setAsk] = useState<{ ids: number[]; requestId: string } | null>(null);
  const [making, setMaking] = useState(false);
  const pickable = l1.rows;
  const chosen = pickable.filter((o) => picked.has(o.id));
  const toggle = (oid: number) => setPicked((s) => { const n = new Set(s); if (n.has(oid)) n.delete(oid); else n.add(oid); return n; });
  const allOn = pickable.length > 0 && chosen.length === pickable.length;
  // Làm mới tại chỗ: giữ dữ liệu + số dòng đã "Tải thêm", chỉ hiện thanh tải mảnh
  const reload = () => { l1.refresh(); l2.refresh(); l3.refresh(); };
  // Tab trình duyệt hiện lại → làm mới (thủ kho quay lại sau khi in phiếu / quét ở máy khác)
  useAutoRefresh(reload);
  const open = async (o: any, col: Col3) => {
    if (col !== "confirmed") {
      if (o.activeDeliveryId) { navigate(`/deliveries/${o.activeDeliveryId}`); return; }
      toast("Đơn chưa có phiếu giao đang xử lý", "error"); return;
    }
    setBusy(o.id);
    try { const r: any = await post(`/b2b/orders/${o.id}/pick`); toast("Đã tạo phiếu soạn", "ok"); navigate(`/deliveries/${r.deliveryId}`); }
    catch { /* toast */ } finally { setBusy(null); }
  };
  const pickMany = async () => {
    if (!ask) return;
    setMaking(true);
    try {
      const r: any = await post("/b2b/orders/pick-batch", { orderIds: ask.ids, requestId: ask.requestId });
      toast(`Đã tạo ${r.items.length} phiếu soạn`, "ok");
      setAsk(null); setPicked(new Set()); reload();
    } catch { reload(); } finally { setMaking(false); }
  };
  const card = (o: any, col: Col3, cta: string) => {
    const sel = col === "confirmed" && canPick;
    return (
      <Card key={o.id} padding={3} variant={sel && picked.has(o.id) ? "blue" : undefined} onClick={(e: any) => { if (e?.target?.closest?.("input,label")) return; open(o, col); }}>
        <HStack gap={2} align="start">
          {sel && <CheckboxInput label={`Chọn đơn ${o.code}`} isLabelHidden value={picked.has(o.id)} onChange={() => toggle(o.id)} />}
          <StackItem size="fill">
            <VStack gap={1}>
              <HStack justify="between" gap={2}><Text weight="semibold" maxLines={1}>{o.code}</Text><Text hasTabularNumbers maxLines={1}>{vnd(o.total)}</Text></HStack>
              <Text maxLines={1}>{o.customerName}</Text>
              <HStack justify="between" align="center" gap={2}><Text type="supporting" size="xsm" maxLines={1}>{[o.addressLabel, date ? null : fmtDay(o.deliveryDate), o.deliveryWindow].filter(Boolean).join(" · ")}</Text><Badge variant="info" label={busy === o.id ? "…" : cta} /></HStack>
            </VStack>
          </StackItem>
        </HStack>
      </Card>
    );
  };
  const firstLoad = !l1.ready || !l2.ready || !l3.ready;
  const refreshing = !firstLoad && (l1.loading || l2.loading || l3.loading);
  const total = COLS.reduce((a, c) => a + lists[c.v].count, 0);
  const filtered = !!(date || win || dq);

  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Ngày giao"><DateInput label="Ngày giao" isLabelHidden hasClear value={(date || undefined) as any} onChange={(v: any) => setDate(v ?? "")} format="date_weekday" /></Nhom>
      <Nhom tieuDe="Khung giờ giao"><Selector label="Khung giờ" isLabelHidden value={win} onChange={setWin} options={[{ value: "", label: "Mọi khung giờ" }, ...(wins.data ?? []).map((w) => ({ value: w, label: w }))]} /></Nhom>
      <Nhom tieuDe="Tìm phiếu"><TextInput label="Tìm phiếu" isLabelHidden hasClear startIcon="search" value={q} onChange={setQ} placeholder="Mã đơn, khách, chi nhánh" /></Nhom>
    </VStack>
  );
  const pickBar = canPick && pickable.length > 0 && (
    <HStack gap={2} align="center" justify="between" wrap="wrap">
      <CheckboxInput label={chosen.length ? `Đã chọn ${chosen.length}` : "Chọn tất cả"} size="sm" value={allOn ? true : chosen.length ? "indeterminate" : false} onChange={() => setPicked(allOn ? new Set() : new Set(pickable.map((o) => o.id)))} />
      <Button label={`Soạn các đơn đã chọn${chosen.length ? ` (${chosen.length})` : ""}`} size="sm" variant="primary" isDisabled={!chosen.length} onClick={() => setAsk({ ids: chosen.map((o) => o.id), requestId: reqId() })} />
    </HStack>
  );
  return (
    <Trang title="Soạn & giao" hint="Việc của thủ kho: soạn hàng theo lô rồi giao, nhóm theo khung giờ và chi nhánh." loc={loc} actions={<HStack gap={2}><SegmentedControl label="Cách xem" value={view} onChange={(v) => { setView(v); setQuery({ tab: v === "gop" ? "gop" : undefined }); }} size="sm"><SegmentedControlItem value="bang" label="Bảng việc" /><SegmentedControlItem value="gop" label="Soạn gộp" /></SegmentedControl><Button label="Tải lại" variant="ghost" onClick={reload} /></HStack>}>
      {view === "gop" ? <PickList date={date || todayVN(1)} setDate={setDate} win={win} /> : (
        <Gate loading={firstLoad} empty={total === 0 && !refreshing} emptyTitle={filtered ? "Không có đơn khớp bộ lọc" : "Không có đơn nào cần soạn hoặc giao"} emptyHint={filtered ? "Thử chọn ngày giao khác hoặc bỏ bớt bộ lọc." : "Đơn sỉ đã giữ hàng sẽ hiện ở đây."} emptyAction={filtered ? <Button label="Bỏ lọc" onClick={() => { setDate(""); setWin(""); setQ(""); }} /> : <Button label="Mở đơn sỉ" onClick={() => navigate("/b2b-orders")} />}>
          <VStack gap={3}>
            {refreshing && <LoadingBar />}
            {date && <HStack gap={2} align="center" wrap="wrap"><Text type="supporting" size="sm">Ngày giao {fmtDay(date)}</Text><Button label="Mọi ngày" size="sm" variant="ghost" onClick={() => setDate("")} /></HStack>}
            {nho && <SegmentedControl label="Cột" value={tab} onChange={(v) => setTab(v as Col3)} size="sm" layout="fill">{COLS.map((c) => <SegmentedControlItem key={c.v} value={c.v} label={`${c.label.replace("Cần soạn", "Chờ soạn")} ${lists[c.v].count}`} />)}</SegmentedControl>}
            <Grid columns={nho ? 1 : 3} gap={4}>
              {COLS.filter((c) => !nho || c.v === tab).map((c) => {
                const l = lists[c.v];
                return (
                  <VStack key={c.v} gap={2}>
                    <HStack justify="between" align="center"><Heading level={5}>{c.label}</Heading><Badge variant={c.v === "confirmed" && l.count ? "warning" : "neutral"} label={String(l.count)} /></HStack>
                    {c.v === "confirmed" && pickBar}
                    {l.rows.length ? l.rows.map((o) => card(o, c.v, c.cta)) : <Text type="supporting" size="sm">{c.hint}</Text>}
                    {l.hasMore && <Button label={`Tải thêm (còn ${Math.max(0, l.count - l.rows.length)})`} variant="ghost" size="sm" isDisabled={l.loadingMore} onClick={l.loadMore} />}
                  </VStack>
                );
              })}
            </Grid>
          </VStack>
        </Gate>
      )}
      <Modal open={!!ask} onClose={() => !making && setAsk(null)} width={520} height="hug">
        {ask && (
          <VStack gap={3}>
            <Heading level={4}>Soạn {ask.ids.length} đơn đã chọn?</Heading>
            <Text type="supporting" size="sm">Mỗi đơn được tạo một phiếu soạn và chuyển sang “Đang soạn”. Hàng đã giữ theo lô giữ nguyên, thủ kho quét lô trên từng phiếu.</Text>
            <VStack gap={1}>
              {pickable.filter((o) => ask.ids.includes(o.id)).slice(0, 8).map((o) => (
                <HStack key={o.id} justify="between" align="center" gap={3}>
                  <VStack gap={0}><Text size="sm" weight="semibold">{o.code}</Text><Text size="xsm" type="supporting" maxLines={1}>{[o.customerName, o.addressLabel].filter(Boolean).join(" · ")}</Text></VStack>
                  <VStack gap={0} align="end"><Text size="sm">{fmtDay(o.deliveryDate)}</Text>{o.deliveryWindow ? <Text size="xsm" type="supporting">{o.deliveryWindow}</Text> : null}</VStack>
                </HStack>
              ))}
              {ask.ids.length > 8 && <Text type="supporting" size="xsm">… và {ask.ids.length - 8} đơn khác</Text>}
            </VStack>
            <HStack justify="end" gap={2}><Button label="Bỏ qua" variant="ghost" isDisabled={making} onClick={() => setAsk(null)} /><Button label={making ? "Đang tạo phiếu…" : `Tạo ${ask.ids.length} phiếu soạn`} variant="primary" isDisabled={making} onClick={pickMany} /></HStack>
          </VStack>
        )}
      </Modal>
    </Trang>
  );
}

/** Phiếu soạn gộp: mỗi mặt hàng tổng cần lấy trong ngày giao, chia theo chi nhánh/đơn, kèm lô và ghi chú dòng. */
function PickList({ date, setDate, win }: { date: string; setDate: (d: string) => void; win: string }) {
  const r = useAsync(() => get("/b2b/pick-list", { date, ...(win ? { window: win } : {}) }), [date, win]);
  const d: any = r.data;
  const inPhieu = () => {
    const items: any[] = d?.items ?? [];
    const ok = printA4Window({
      title: "Phiếu soạn hàng gộp",
      meta: [`Ngày giao: ${fmtDay(date)}`, ...(win ? [`Khung giờ: ${win}`] : [])],
      sub: [`${items.length} mặt hàng · ${new Set(items.flatMap((i) => i.orders.map((o: any) => o.orderId ?? o.orderCode))).size} đơn`],
      cols: [{ h: "STT", align: "c", w: "7%" }, { h: "Mặt hàng" , w: "24%" }, { h: "Tổng cần lấy", align: "r", w: "13%" }, { h: "Chia theo chi nhánh / đơn" }, { h: "Lô", w: "13%" }, { h: "Đã lấy", align: "c", w: "8%" }],
      rows: items.map((i, k) => [
        k + 1, i.productName, `${num(i.totalMilli / 1000)} ${unitLabel(i.unit)}`,
        htmlBreak(i.orders.flatMap((o: any) => [`${o.printTitle ?? o.branchLabel ?? o.customerName}${o.deliveryWindow ? " (" + o.deliveryWindow + ")" : ""}: ${num(o.qtyMilli / 1000)}${o.note ? " — " + o.note : ""}`, ...(o.printNote ? [`  Lưu ý: ${o.printNote}`] : [])])),
        [...new Set(i.orders.flatMap((o: any) => o.lots.map((l: any) => l.lotCode)))].join(", "), "☐",
      ]),
      signatures: ["Người soạn hàng", "Người kiểm tra"],
    });
    if (!ok) blocked();
  };
  return (
    <VStack gap={3}>
      <HStack gap={3} align="end" wrap="wrap">
        <DateInput label="Ngày giao" value={date as any} onChange={(v: any) => v && setDate(v)} />
        <Button label="In phiếu soạn gộp" icon={<Printer size={16} />} onClick={inPhieu} isDisabled={!d?.items?.length} />
        {d && <Text type="supporting" size="sm">{d.orderCount} đơn · {d.items.length} mặt hàng</Text>}
      </HStack>
      <Gate loading={r.loading} error={!!r.err} onRetry={r.reload} empty={!d?.items?.length} emptyTitle="Không có đơn đã giữ hàng cho ngày này" emptyHint="Chỉ đơn đã xác nhận hoặc đang soạn mới vào phiếu soạn gộp.">
        <VStack gap={2}>
          {(d?.items ?? []).map((i: any) => (
            <Card key={i.productId} padding={3}>
              <VStack gap={2}>
                <HStack justify="between" align="center"><Heading level={5}>{i.productName}</Heading><Text weight="semibold" hasTabularNumbers>{q3(i.totalMilli / 1000)} {unitLabel(i.unit)}</Text></HStack>
                {i.orders.map((o: any) => (
                  <HStack key={o.orderId} justify="between" align="start" gap={3} wrap="wrap">
                    <VStack gap={0}><Text size="sm">{o.printTitle ?? o.branchLabel ?? o.customerName} · {o.orderCode}</Text><Text type="supporting" size="xsm">{o.customerName}{o.deliveryWindow ? ` · ${o.deliveryWindow}` : ""}{o.note ? ` · ${o.note}` : ""}</Text>{o.printNote ? <Text size="xsm" weight="semibold">Lưu ý: {o.printNote}</Text> : null}</VStack>
                    <VStack gap={0} align="end"><Text size="sm" hasTabularNumbers>{q3(o.qtyMilli / 1000)} {unitLabel(i.unit)}</Text><Text type="supporting" size="xsm">{o.lots.map((l: any) => `${l.lotCode} (${q3(l.qtyMilli / 1000)})`).join(", ")}</Text></VStack>
                  </HStack>
                ))}
              </VStack>
            </Card>
          ))}
        </VStack>
      </Gate>
    </VStack>
  );
}

const SCAN_MSG: Record<string, string> = {
  not_in_doc: "Sai hàng: mặt hàng này không thuộc đơn.", wrong_lot: "Sai lô: lô này không được giữ cho đơn. Lấy đúng lô theo phiếu.", duplicate_scan: "Quét trùng: lô này đã được quét rồi.",
  unknown_code: "Mã không tồn tại trong hệ thống.", over_pick: "Đã soạn đủ số lượng cho mặt hàng này.", unknown_unit: "Đơn vị không hợp lệ.",
};

function DeliveryDetail({ id }: { id: number }) {
  const can = useCan();
  const d = useAsync(() => get(`/deliveries/${id}`), [id]);
  const [data, setData] = useState<any>(null);
  const del: any = data ?? d.data;
  const [flash, setFlash] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [log, setLog] = useState<{ code: string; ok: boolean; msg: string }[]>([]);
  const [mode, setMode] = useState<"" | "confirm" | "fail" | "ship" | "ready">("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [reason, setReason] = useState("");
  const [shipper, setShipper] = useState("");
  const busyScan = useRef(false);
  const order = useAsync(() => (del?.orderId ? get(`/b2b/orders/${del.orderId}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [del?.orderId]);
  if (d.loading && !del) return <Trang title="Phiếu giao"><Gate loading>{null}</Gate></Trang>;
  if (!del) return <Trang title="Phiếu giao" actions={<Button label="Soạn & giao" onClick={() => navigate("/deliveries")} />}><Gate empty emptyTitle="Không tìm thấy phiếu giao">{null}</Gate></Trang>;

  const toU = (l: any, milli: number) => (l.qtyMilli > 0 ? round3((milli * l.qty) / l.qtyMilli) : 0);
  const picking = del.status === "picking";
  const mismatch = del.lines.some((l: any) => l.pickedMilli !== l.qtyMilli);
  const totalOrdered = del.lines.reduce((s: number, l: any) => s + l.qtyMilli, 0);
  const totalPicked = del.lines.reduce((s: number, l: any) => s + Math.min(l.pickedMilli, l.qtyMilli), 0);
  const pct = totalOrdered ? Math.round((totalPicked / totalOrdered) * 100) : 0;

  const onCode = async (code: string) => {
    if (!picking || busyScan.current) return;
    busyScan.current = true;
    try {
      const r = await post(`/deliveries/${id}/scan`, { code }, { silent: true });
      setData(r); setFlash({ kind: "ok", text: `Đã nhận ${code}` }); setLog((x) => [{ code, ok: true, msg: "Đã nhận" }, ...x].slice(0, 6)); navigator.vibrate?.(40);
    } catch (e) {
      const msg = e instanceof ApiError ? SCAN_MSG[e.code] ?? e.message : "Lỗi quét";
      setFlash({ kind: "error", text: msg }); setLog((x) => [{ code, ok: false, msg }, ...x].slice(0, 6)); navigator.vibrate?.([80, 60, 80]);
    } finally { busyScan.current = false; }
  };
  const act = async (path: string, body: unknown, okMsg: string) => {
    setBusy(true);
    try { const r = await post(`/deliveries/${id}/${path}`, body, { silent: true }); if (path !== "confirm") setData(r); toast(okMsg, "ok"); setMode(""); return r; }
    catch (e) {
      if (e instanceof ApiError) { if (e.code === "reason_required") { setMode("ready"); toast("Số soạn lệch so với đơn: nhập lý do", "error"); } else toast(e.message, "error"); }
    } finally { setBusy(false); }
  };
  const inPhieu = (gia: boolean) => {
    const od: any = order.data ?? {};
    const rows = del.lines.map((l: any, k: number) => {
      const ol = od.lines?.find((x: any) => x.id === l.orderLineId);
      const price = ol?.unitPrice ?? null;
      return { cells: [k + 1, l.productName, unitLabel(l.unit), q3(l.qty), ...(gia ? [price == null ? "" : vnd(price), price == null ? "" : vnd(Math.round(price * l.qty))] : []), l.note ?? ""], amt: price == null ? 0 : Math.round(price * l.qty), qty: Number(l.qty ?? 0), vat: price == null || !(ol?.vatRateBp > 0) ? 0 : Math.round((Math.round(price * l.qty) * ol.vatRateBp) / 10000), bp: ol?.vatRateBp ?? 0 };
    });
    const sum = rows.reduce((a: number, r: any) => a + r.amt, 0);
    const totalQty = round3(rows.reduce((a: number, r: any) => a + r.qty, 0));
    // thuế GTGT cộng thêm theo từng dòng giao, gộp thành MỘT dòng cho cả phiếu, ghi thuế suất theo loại khách
    const vatSum = rows.reduce((a: number, r: any) => a + r.vat, 0);
    const vs = vatSummary(rows.map((r: any) => ({ vatRateBp: r.bp, vatAmount: r.vat })));
    const deliveryDate = od.deliveryDate ? `${fmtDay(od.deliveryDate)}${del.deliveryWindow ? ` · ${del.deliveryWindow}` : ""}` : "—";
    const branch = [od.addressPrintTitle, od.addressLabel].filter(Boolean).join(" — ");
    const receiver = [del.receiverName ?? od.receiverName, od.receiverPhone ?? od.customerPhone].filter(Boolean).join(" · ");
    const ok = printA4Window({
      title: "Phiếu giao hàng",
      code: del.code,
      sub: gia ? [] : ["(Bản không in giá)"],
      partyBox: {
        heading: "Thông tin khách hàng",
        items: [
          { label: "Khách hàng", value: od.customerName ?? "", bold: true, wide: !branch },
          ...(branch ? [{ label: "Chi nhánh", value: branch }] : []),
          ...(od.address ? [{ label: "Địa chỉ giao", value: od.address, wide: true }] : []),
          ...(receiver ? [{ label: "Người nhận", value: receiver, wide: !del.shipper }] : []),
          ...(del.shipper ? [{ label: "Người giao", value: del.shipper }] : []),
          ...(del.note ? [{ label: "Ghi chú", value: del.note, wide: true }] : []),
        ],
        warn: od.addressPrintNote ? `Lưu ý giao hàng: ${od.addressPrintNote}` : null,
      },
      docInfo: [
        { label: "Mã phiếu", value: del.code },
        { label: "Ngày giao", value: deliveryDate },
        { label: "Tổng số mặt hàng", value: String(del.lines.length), center: true },
        { label: "Tổng số lượng", value: q3(totalQty), center: true },
      ],
      cols: [{ h: "STT", align: "c", w: "7%" }, { h: "Tên hàng" }, { h: "ĐVT", align: "c", w: "9%" }, { h: gia ? "SL" : "Số lượng", align: "r", w: "11%" }, ...(gia ? [{ h: "Đơn giá", align: "r" as const, w: "13%" }, { h: "Thành tiền", align: "r" as const, w: "15%" }] : []), { h: "Ghi chú", w: "16%" }],
      rows: rows.map((r: any) => r.cells),
      footMerged: {
        mergeCols: 3,
        label: del.lines.length ? `TỔNG CỘNG (${del.lines.length} mặt hàng)` : "TỔNG CỘNG",
        cells: [q3(totalQty), ...(gia ? ["", vnd(sum)] : []), ""],
      },
      ...(gia ? { totals: (vs ? [["Cộng tiền hàng", sum], [vs.label, vatSum], ["TỔNG CỘNG", sum + vatSum]] : [["Cộng tiền hàng", sum], ["TỔNG CỘNG", sum]]) as [string, number][], ...(vs?.note ? { vatNote: vs.note } : {}), words: sum + vatSum } : {}),
      signatures: ["Người nhận hàng", "Người giao hàng", "Người lập phiếu"],
      customer: true,
    });
    if (!ok) blocked();
  };

  return (
    <Trang title={`Phiếu ${del.code}`} hint={`Đơn #${del.orderId}${del.shipper ? ` · Người giao: ${del.shipper}` : ""}${del.receiverName ? ` · Nhận: ${del.receiverName}` : ""}${del.deliveryWindow ? ` · ${del.deliveryWindow}` : ""}`}
      actions={<HStack gap={2} wrap="wrap"><Button label="Soạn & giao" variant="ghost" onClick={() => navigate("/deliveries")} /><Button label="In phiếu giao" icon={<Printer size={16} />} onClick={() => inPhieu(false)} /><Button label="In có giá" variant="ghost" onClick={() => inPhieu(true)} /><Badge variant={del.status === "delivered" ? "success" : del.status === "failed" ? "error" : "info"} label={DELIVERY_STATUS[del.status] ?? del.status} /></HStack>}>
      <VStack gap={4}>
        {(order.data as any)?.addressPrintNote && <Banner status="info" title={(order.data as any).addressPrintTitle ?? "Lưu ý giao hàng"} description={(order.data as any).addressPrintNote} />}
        <Card padding={3}><VStack gap={2}><HStack justify="between"><Text weight="semibold">Đã soạn {pct}%</Text><Text type="supporting" size="sm">{del.lines.filter((l: any) => l.pickedMilli >= l.qtyMilli).length}/{del.lines.length} mặt hàng đủ</Text></HStack><ProgressBar label="Tiến độ soạn" isLabelHidden value={pct} variant="success" /></VStack></Card>
        {picking && (
          <Card padding={3}><VStack gap={3}>
            <Heading level={5}>Quét lô để soạn</Heading>
            <Scanner continuous onCode={onCode} />
            {flash && <Banner data-testid="scan-flash" status={flash.kind === "error" ? "error" : "success"} title={flash.text} />}
            {log.length > 0 && <VStack gap={0.5}>{log.map((x, i) => <Text key={i} type="supporting" size="xsm">{x.ok ? "✓" : "✗"} {x.code}: {x.msg}</Text>)}</VStack>}
          </VStack></Card>
        )}
        <VStack gap={2} data-testid="pick-list">
          {del.lines.map((l: any) => {
            const full = l.pickedMilli >= l.qtyMilli;
            return (
              <Card key={l.orderLineId} padding={3} variant={full ? "green" : undefined}>
                <VStack gap={2}>
                  <HStack justify="between" wrap="wrap" gap={2}><VStack gap={0}><Text weight="semibold">{l.productName}</Text>{l.note ? <Text type="supporting" size="xsm">Ghi chú: {l.note}</Text> : null}</VStack><Badge variant={full ? "success" : l.pickedMilli > 0 ? "warning" : "info"} label={l.isService ? "Dịch vụ" : `Soạn ${q3(toU(l, l.pickedMilli))}/${q3(l.qty)} ${unitLabel(l.unit)}`} /></HStack>
                  {l.isService ? <Text type="supporting" size="sm">Dịch vụ: không cần soạn, không có lô.</Text> : l.lots.length ? <VStack gap={1}><Text type="supporting" size="xsm">Lấy theo lô (FEFO):</Text>{l.lots.map((x: any) => <HStack key={x.lotId} justify="between"><Text weight="semibold" hasTabularNumbers>{x.lotCode}</Text><Text size="sm">{q3(toU(l, x.qtyMilli))} {unitLabel(l.unit)}{x.expiresAt ? ` · HSD ${fmtDay(x.expiresAt)}` : ""}</Text></HStack>)}</VStack> : <Text type="supporting" size="sm">Không còn lô giữ (đã xuất hoặc đã nhả).</Text>}
                  {del.status === "delivered" && <Text size="sm">Đã giao {q3(toU(l, l.deliveredMilli))}{l.rejectedMilli ? ` · từ chối ${q3(toU(l, l.rejectedMilli))} (${REJECT_LABEL[l.rejectReason] ?? l.rejectReason})` : ""}</Text>}
                </VStack>
              </Card>
            );
          })}
        </VStack>
        {del.note && <Text type="supporting" size="sm">Ghi chú: {del.note}</Text>}
        <HStack gap={2} wrap="wrap">
          {picking && <Button label="Soạn xong" variant="primary" isDisabled={busy} onClick={() => (mismatch ? setMode("ready") : act("ready", {}, "Đã soạn xong"))} />}
          {del.status === "ready" && <Button label="Giao đi" variant="primary" onClick={() => setMode("ship")} />}
          {["ready", "shipping"].includes(del.status) && <Button label="Xác nhận đã giao" onClick={() => setMode("confirm")} />}
          {["picking", "ready", "shipping"].includes(del.status) && <Button label="Giao thất bại" variant="ghost" onClick={() => setMode("fail")} />}
          {del.status === "delivered" && <Button label="Xem đơn & hoá đơn" onClick={() => navigate(`/b2b-orders/${del.orderId}`)} />}
        </HStack>
      </VStack>
      <Modal open={mode === "ready"} onClose={() => setMode("")} width={460}>
        <VStack gap={3}><Heading level={4}>Soạn xong: có lệch số lượng</Heading>
          <Banner status="warning" title="Số soạn chưa khớp đơn" description={del.lines.filter((l: any) => l.pickedMilli !== l.qtyMilli).map((l: any) => `${l.productName} (${q3(toU(l, l.pickedMilli))}/${q3(l.qty)})`).join("; ")} />
          <TextArea label="Lý do lệch" value={reason} onChange={setReason} />
          <HStack justify="end" gap={2}><Button label="Bỏ qua" variant="ghost" onClick={() => setMode("")} /><Button label="Xác nhận soạn xong" variant="primary" isDisabled={busy || reason.trim().length < 3} onClick={() => act("ready", { reason: reason.trim() }, "Đã soạn xong")} /></HStack></VStack>
      </Modal>
      <Modal open={mode === "ship"} onClose={() => setMode("")} width={420}>
        <VStack gap={3}><Heading level={4}>Giao đi</Heading><TextInput label="Người giao / biển số xe (tuỳ chọn)" value={shipper} onChange={setShipper} />
          <HStack justify="end" gap={2}><Button label="Bỏ qua" variant="ghost" onClick={() => setMode("")} /><Button label="Xác nhận giao đi" variant="primary" isDisabled={busy} onClick={() => act("ship", shipper.trim() ? { shipper: shipper.trim() } : {}, "Đã giao đi")} /></HStack></VStack>
      </Modal>
      <Modal open={mode === "fail"} onClose={() => setMode("")} width={460}>
        <VStack gap={3}><Heading level={4}>Giao thất bại</Heading><Banner status="info" title="Hàng giữ sẽ được nhả" description="Đơn chuyển “Giao thất bại” và có thể giữ hàng lại để giao lần khác." /><TextArea label="Lý do" value={reason} onChange={setReason} />
          <HStack justify="end" gap={2}><Button label="Bỏ qua" variant="ghost" onClick={() => setMode("")} /><Button label="Ghi nhận giao thất bại" variant="primary" isDisabled={busy || reason.trim().length < 3} onClick={() => act("fail", { reason: reason.trim() }, "Đã ghi nhận giao thất bại")} /></HStack></VStack>
      </Modal>
      {mode === "confirm" && <ConfirmDialog del={del} toU={toU} busy={busy} canPay={can("debt.write")} onClose={() => setMode("")} onSubmit={async (body) => { const r = await act("confirm", body, "Đã xác nhận giao hàng"); if (r) { setDone(r); d.reload(); setData(null); } }} />}
      <Modal open={!!done} onClose={() => setDone(null)} width={480}>
        {done && <VStack gap={3}><Heading level={4}>Đã giao hàng</Heading>
          <Banner status="success" title="Đơn đã hoàn tất theo số thực giao" />
          {done.variance?.length ? <Banner status="info" title="Chênh lệch cân" description={done.variance.map((v: any) => `${v.productName}: đặt ${q3(v.orderedMilli / 1000)} · giao ${q3(v.deliveredMilli / 1000)} (${v.diffMilli > 0 ? "+" : ""}${q3(v.diffMilli / 1000)}, ${v.diffAmount > 0 ? "+" : ""}${vnd(v.diffAmount)})`).join("; ")} /> : null}
          {done.backorder && <Banner status="info" title={`Đã tạo đơn bổ sung ${done.backorder.code}`} description="Cho phần giao thiếu, chờ xác nhận." />}
          {done.invoice ? (<Card padding={3} data-testid="invoice-result"><VStack gap={1}><HStack justify="between"><Text weight="semibold">Hoá đơn {done.invoice.code}</Text><Badge variant="neutral" label={`HĐĐT: ${done.invoice.einvoiceStatus}`} /></HStack><HStack justify="between"><Text type="supporting">Tổng tiền</Text><Text weight="semibold">{vnd(done.invoice.total)}</Text></HStack><HStack justify="between"><Text type="supporting">Hạn thanh toán</Text><Text>{fmtDay(done.invoice.dueDate)}</Text></HStack>{done.paid ? <Text size="sm">Đã thu ngay {vnd(done.paid.amount)} ({done.paid.method === "cash" ? "tiền mặt" : "chuyển khoản"})</Text> : null}</VStack></Card>) : <Banner status="info" title="Không có hàng giao nên không lập hoá đơn" />}
          <HStack justify="end" gap={2}>{done.invoice && <Button label="Mở hoá đơn" variant="ghost" onClick={() => navigate(`/invoices?id=${done.invoice.id}`)} />}<Button label="Xem đơn" variant="primary" onClick={() => { setDone(null); navigate(`/b2b-orders/${del.orderId}`); }} /></HStack></VStack>}
      </Modal>
    </Trang>
  );
}

/** Xác nhận giao: thực giao / từ chối từng dòng, chênh cân + lý do, đơn bổ sung, khách trả ngay. */
function ConfirmDialog({ del, toU, busy, canPay, onClose, onSubmit }: { del: any; toU: (l: any, m: number) => number; busy: boolean; canPay: boolean; onClose: () => void; onSubmit: (b: any) => void }) {
  const [name, setName] = useState("");
  const [backorder, setBackorder] = useState<boolean>(!!del.backorderDefault);
  const [vr, setVr] = useState("");
  const [pay, setPay] = useState<"" | "cash" | "transfer">("");
  const [amount, setAmount] = useState(0);
  const [st, setSt] = useState<Record<number, { del: number; rej: number; reason: string }>>(() => Object.fromEntries(del.lines.map((l: any) => [l.orderLineId, { del: Math.min(toU(l, l.pickedMilli) || l.qty, l.qty), rej: 0, reason: "" }])));
  const set = (id: number, p: Partial<{ del: number; rej: number; reason: string }>) => setSt({ ...st, [id]: { ...st[id], ...p } });
  const shortLines = del.lines.filter((l: any) => { const s = st[l.orderLineId]; return l.qty - s.del - s.rej > 1e-9; });
  const invalid = del.lines.some((l: any) => { const s = st[l.orderLineId]; return s.del + s.rej > l.qty + 1e-9 || (s.rej > 0 && !s.reason); });
  // chênh cân (hàng bán theo cân): hiện số lượng, vượt dung sai thì bắt buộc lý do
  const tol = del.weightToleranceBp ?? 500;
  const diffs = del.lines.filter((l: any) => l.sellByWeight).map((l: any) => { const s = st[l.orderLineId]; return { l, diff: round3(s.del + s.rej - l.qty), bp: Math.round((Math.abs(s.del + s.rej - l.qty) * 10000) / (l.qty || 1)) }; }).filter((x: any) => x.diff !== 0);
  const needVr = diffs.some((x: any) => x.bp > tol);
  return (
    <Modal open onClose={onClose} width={640}>
      <VStack gap={3}>
        <Heading level={4}>Xác nhận giao hàng</Heading>
        <TextInput label="Người nhận hàng" value={name} onChange={setName} />
        <Text type="supporting" size="sm">Hoá đơn lập theo số thực giao. Hàng bị từ chối không xuất kho.</Text>
        {del.lines.map((l: any) => {
          const s = st[l.orderLineId]; const over = s.del + s.rej > l.qty + 1e-9;
          return (
            <Card key={l.orderLineId} padding={3}><VStack gap={2}>
              <HStack justify="between"><Text weight="semibold">{l.productName}</Text><Text type="supporting" size="sm">Đặt {q3(l.qty)} {unitLabel(l.unit)}</Text></HStack>
              <HStack gap={3} wrap="wrap"><NumberInput label={`Giao (${unitLabel(l.unit)})`} value={s.del} formatValue={num} min={0} step={0.5} onChange={(n: number) => set(l.orderLineId, { del: n || 0 })} width={150} /><NumberInput label="Từ chối" hasClear formatValue={num} value={s.rej || undefined} min={0} step={0.5} onChange={(n: number | null) => set(l.orderLineId, { rej: n || 0, ...(!n ? { reason: "" } : {}) })} width={130} /></HStack>
              {over && <Text size="sm">Giao + từ chối vượt số đặt.</Text>}
              {s.rej > 0 && <Selector label="Lý do từ chối" value={s.reason} onChange={(v) => set(l.orderLineId, { reason: v })} options={REJECT_REASONS.map(([k, v]) => ({ value: k, label: v }))} placeholder="Chọn lý do" />}
            </VStack></Card>
          );
        })}
        {diffs.length > 0 && <Banner status={needVr ? "warning" : "info"} title="Chênh lệch cân so với đặt" description={diffs.map((x: any) => `${x.l.productName}: ${x.diff > 0 ? "+" : ""}${x.diff} ${unitLabel(x.l.unit)} (${(x.bp / 100).toFixed(1)}%)`).join("; ")} />}
        {needVr && <TextInput label={`Lý do chênh lệch (quá ${tol / 100}%)`} value={vr} onChange={setVr} />}
        {shortLines.length > 0 && <Switch label={`Tạo đơn bổ sung cho phần thiếu: ${shortLines.map((l: any) => `${l.productName} ${q3(round3(l.qty - st[l.orderLineId].del - st[l.orderLineId].rej))}`).join(", ")}`} value={backorder} onChange={setBackorder} />}
        {canPay && (
          <VStack gap={2}>
            <SegmentedControl label="Khách trả ngay" value={pay} onChange={(v) => setPay(v as any)} size="sm"><SegmentedControlItem value="" label="Ghi nợ" /><SegmentedControlItem value="cash" label="Trả tiền mặt" /><SegmentedControlItem value="transfer" label="Chuyển khoản" /></SegmentedControl>
            {pay && <MoneyBox label="Số tiền thu ngay (₫)" hasClear value={amount || undefined} min={0} onChange={(n: number | null) => setAmount(Math.round(n || 0))} width={220} />}
          </VStack>
        )}
        <HStack justify="end" gap={2}><Button label="Bỏ qua" variant="ghost" onClick={onClose} />
          <Button label="Xác nhận đã giao" variant="primary" isDisabled={busy || !name.trim() || invalid || (needVr && vr.trim().length < 3) || (!!pay && amount <= 0)}
            onClick={() => onSubmit({ receiverName: name.trim(), ...(shortLines.length ? { backorder } : {}), ...(vr.trim() ? { varianceReason: vr.trim() } : {}), ...(pay ? { paid: { method: pay, amount } } : {}), lines: del.lines.map((l: any) => { const s = st[l.orderLineId]; return { orderLineId: l.orderLineId, deliveredQty: s.del, ...(s.rej ? { rejectedQty: s.rej, rejectReason: s.reason } : {}) }; }) })} /></HStack>
      </VStack>
    </Modal>
  );
}
void Tien;
