// Báo giá sỉ (Astryx): danh sách có lọc, tạo báo giá, chi tiết, gửi tin, gia hạn, huỷ, chuyển thành đơn (so giá báo với giá hiện tại).
import { useEffect, useMemo, useState } from "react";
import { pixel, proportional } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Grid } from "@astryxdesign/core/Grid";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Plus, FileDown, FileSpreadsheet, Send, Copy, Layers, ListChecks, CopyPlus, ExternalLink } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { downloadHref, fmtDay, todayVN, unitLabel, num } from "../../format";
import { navigate, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { toast } from "../../components/toast";
import { usePagedList } from "../../components/list";
import { useAsync, useDebounced } from "../../components/ui";
import { shareOrCopy, copyToClipboard } from "../../lib/share-text";
import { quoteMessage, type ShopInfo } from "../../lib/message-templates";
import { QUOTE_STATUS, qtyU, qparam } from "../b2b/kit";
import { gridPayload, gridPricePerUnit, gridTotals, linesFor, productsByIds, vatLabel, type GridLine } from "../b2b/OrderLines";
import { BangDT, FormDialog, Gate, HStack, Kpi, KpiRow, Nhom, Tien, Trang, VStack, vnd, useNarrow } from "./kit";
import { LinesEditor } from "./Lines";
import { QuoteAddGoods } from "./QuoteAddGoods";
import { QuoteImportDialog } from "./QuoteImportDialog";
import type { Group } from "../hh/kit";
import { SkeletonRows } from "../../components/skeleton";
import { CustomerPicker } from "../../components/pickers";

const TT: Record<string, "neutral" | "info" | "success" | "warning" | "error"> = { draft: "neutral", pending_approval: "warning", sent: "info", accepted: "success", expired: "warning", cancelled: "neutral" };
export const QuoteBadge = ({ s }: { s: string }) => <Badge variant={TT[s] ?? "neutral"} label={QUOTE_STATUS[s] ?? s} />;
const PERIODS: Record<string, () => { from?: string; to?: string }> = {
  month: () => ({ from: todayVN().slice(0, 8) + "01", to: todayVN() }), week: () => ({ from: todayVN(-6), to: todayVN() }), today: () => ({ from: todayVN(), to: todayVN() }), all: () => ({}),
};
/** Dòng gợi ý bước tiếp theo dưới nhãn trạng thái ở danh sách. */
const daysLeft = (until: string) => Math.round((Date.parse(until.slice(0, 10)) - Date.parse(todayVN())) / 86400000);
export const nextHint = (r: any) => {
  switch (r.status) {
    case "draft": return "Chưa gửi khách";
    case "pending_approval": return "Chờ chủ duyệt";
    case "sent": { const d = daysLeft(r.validUntil); return d <= 0 ? "Hết hạn hôm nay" : `Chờ khách · còn ${d} ngày`; }
    case "accepted": return r.orderCode ? `Đã lên đơn ${r.orderCode}` : "Đã chốt đơn";
    case "expired": return "Hết hạn — gia hạn hoặc sao chép";
    default: return "";
  }
};
const quoteVat = (lines: any[]) => {
  const m = new Map<number, number>();
  for (const l of lines) if (l.vatRateBp > 0) m.set(l.vatRateBp, (m.get(l.vatRateBp) ?? 0) + l.vatAmount);
  return [...m].sort((a, b) => a[0] - b[0]);
};

export default function Quotes() {
  const can = useCan();
  const nho = useNarrow();
  const [copyOf, setCopyOf] = useState<any>(null); // báo giá nguồn khi "Sao chép báo giá"
  const [autoMsg, setAutoMsg] = useState(false);
  const [pre, setPre] = useState(() => qparam("new"));
  const [period, setPeriod] = useState("month");
  const [status, setStatus] = useState("");
  const [cust, setCust] = useState(qparam("customerId") ?? "");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300); // gõ xong 300 ms mới tải lại danh sách
  const [sel, setSel] = useState<number | null>(() => Number(qparam("id")) || null);
  const [creating, setCreating] = useState<boolean>(!!pre);
  const closeForm = () => { setCreating(false); setCopyOf(null); };
  // ?new= / ?customerId= / ?id= mới trong lúc màn đang mở (màn không còn dựng lại khi chỉ đổi query)
  useSearchChange((p, changed) => {
    if (changed("new") && p.get("new")) { setPre(p.get("new")); setCreating(true); }
    if (changed("customerId") && p.get("customerId")) setCust(p.get("customerId")!);
    if (changed("id") && Number(p.get("id"))) setSel(Number(p.get("id")));
  });
  const range = PERIODS[period]();
  const list = usePagedList<any>("/quotes", { status, customerId: cust, q: dq, from: range.from, to: range.to, limit: 50 }, [status, cust, dq, period]);
  const sum = list.extra?.summary;
  const by = (k: string) => sum?.byStatus?.[k] ?? { count: 0, total: 0 };
  const dirty = !!(status || cust || q);
  const reset = () => { setStatus(""); setCust(""); setQ(""); };

  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Thời gian"><Selector label="Thời gian" isLabelHidden value={period} onChange={setPeriod} options={[{ value: "month", label: "Tháng này" }, { value: "week", label: "7 ngày qua" }, { value: "today", label: "Hôm nay" }, { value: "all", label: "Tất cả" }]} /></Nhom>
      <Nhom tieuDe="Trạng thái"><Selector label="Trạng thái" isLabelHidden value={status} onChange={setStatus} options={[{ value: "", label: "Mọi trạng thái" }, ...Object.entries(QUOTE_STATUS).map(([v, label]) => ({ value: v, label }))]} /></Nhom>
      <Nhom tieuDe="Khách hàng"><CustomerPicker label="Khách hàng" isLabelHidden placeholder="Tất cả khách" value={cust} onChange={(v) => setCust(v)} /></Nhom>
      {dirty ? <Button label="Xoá lọc" variant="ghost" size="sm" onClick={reset} /> : null}
    </VStack>
  );
  const cols = [
    { key: "code", header: "Mã", width: pixel(200), renderCell: (r: any) => <Button label={r.code} variant="ghost" size="sm" onClick={() => setSel(r.id)} /> },
    { key: "customerName", header: "Khách hàng", width: proportional(2, { minWidth: 150 }), renderCell: (r: any) => <Text maxLines={1}>{r.customerName}</Text> },
    { key: "status", header: "Trạng thái", width: pixel(175), renderCell: (r: any) => <VStack gap={0.5} align="start"><QuoteBadge s={r.status} /><Text type="supporting" size="xsm">{nextHint(r)}</Text></VStack> },
    { key: "createdAt", header: "Ngày tạo", width: pixel(106), renderCell: (r: any) => <Text>{fmtDay(r.createdAt)}</Text> },
    { key: "validUntil", header: "Hiệu lực đến", width: pixel(110), renderCell: (r: any) => <Text>{fmtDay(r.validUntil)}</Text> },
    { key: "total", header: "Tổng có thuế", align: "end", width: pixel(120), renderCell: (r: any) => <Tien v={vnd(r.total ?? r.subtotal)} bold /> },
  ];
  return (
    <>
      <Trang title="Báo giá" hint={sum ? `${sum.count} báo giá` : "Báo giá gửi khách sỉ, sau đó chuyển thành đơn giữ hàng."} loc={loc}
        actions={can("b2b.write") ? <Button label="Tạo báo giá" variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)} /> : undefined}>
        <VStack gap={4}>
          <KpiRow min={140}>
            <Kpi nhan="Số báo giá" gia={sum ? String(sum.count) : "—"} ghi={sum ? `${by("draft").count} nháp` : undefined} />
            <Kpi nhan="Tổng giá trị" gia={sum ? vnd(sum.total) : "—"} />
            <Kpi nhan="Đang chờ khách" gia={sum ? String(by("sent").count) : "—"} ghi={sum ? vnd(by("sent").total) : undefined} />
            <Kpi nhan="Đã chốt đơn" gia={sum ? String(by("accepted").count) : "—"} ghi={sum ? vnd(by("accepted").total) : undefined} />
          </KpiRow>
          {!nho ? (
            <SegmentedControl label="Lọc theo trạng thái" size="sm" value={status} onChange={setStatus}>
              <SegmentedControlItem value="" label={`Tất cả${sum ? ` (${sum.count})` : ""}`} />
              {(["draft", "pending_approval", "sent", "accepted", "expired"] as const).map((k) => <SegmentedControlItem key={k} value={k} label={`${QUOTE_STATUS[k]}${sum ? ` (${by(k).count})` : ""}`} />)}
            </SegmentedControl>
          ) : null}
          <TextInput label="Tìm báo giá" isLabelHidden startIcon="search" value={q} onChange={setQ} width="100%" placeholder="Mã báo giá, tên khách…" />
          <Gate loading={list.loading} error={list.error} onRetry={list.reload} empty={!list.rows.length}
            emptyTitle={dirty ? "Không có báo giá nào khớp bộ lọc" : "Chưa có báo giá trong khoảng này"} emptyHint="Báo giá gửi khách sỉ, sau đó chuyển thành đơn giữ hàng."
            emptyAction={<HStack gap={2}>{dirty ? <Button label="Xoá lọc" onClick={reset} /> : null}{can("b2b.write") ? <Button label="Tạo báo giá" variant="primary" onClick={() => setCreating(true)} /> : null}</HStack>}>
            <BangDT data={list.rows} columns={cols} idKey="id" hasHover onRowClick={(r) => setSel(r.id)} />
            {list.hasMore ? <HStack justify="center"><Button label="Xem thêm" onClick={list.loadMore} isLoading={list.loadingMore} /></HStack> : null}
          </Gate>
        </VStack>
      </Trang>
      {creating && <QuoteForm key={pre ?? ""} presetCustomerId={pre ? Number(pre) : copyOf?.customerId ?? undefined} copyOf={copyOf} onClose={() => { closeForm(); if (pre) { history.replaceState({}, "", "/quotes"); setPre(null); } }}
        onSaved={(x, opts) => { closeForm(); if (pre) { history.replaceState({}, "", "/quotes"); setPre(null); } list.reload(); setAutoMsg(!!opts?.openMsg); setSel(x.id); }} />}
      {sel != null && <QuoteDetail id={sel} autoMsg={autoMsg} onClose={() => { setSel(null); setAutoMsg(false); }} onChanged={list.reload} onCopy={(q) => { setSel(null); setAutoMsg(false); setCopyOf(q); setCreating(true); }} />}
    </>
  );
}

/** Cộng/trừ số ngày vào chuỗi YYYY-MM-DD (UTC thuần, không lệch múi giờ). */
const shiftYmd = (ymd: string, deltaDays: number) => {
  const ms = Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(ms)) return todayVN(deltaDays);
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
};
const spanDays = (from: string, until: string) => Math.round((Date.parse(`${until.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

function QuoteForm({ presetCustomerId, copyOf, onClose, onSaved }: { presetCustomerId?: number; copyOf?: any; onClose: () => void; onSaved: (q: any, opts?: { openMsg?: boolean }) => void }) {
  const can = useCan();
  const [cid, setCid] = useState(presetCustomerId ? String(presetCustomerId) : "");
  // khách mở sẵn từ hồ sơ (?new=1&customerId=) → tải hồ sơ theo id; chọn trong ô tìm → dùng ngay bản ghi tìm được
  const [picked, setPicked] = useState<any>(null);
  const preset = useAsync(() => (presetCustomerId ? get(`/customers/${presetCustomerId}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [presetCustomerId]);
  const groupsQ = useAsync(() => get("/product-groups", undefined, { silent: true }).then((r) => items<Group>(r)).catch(() => [] as Group[]), []);
  const [lines, setLines] = useState<GridLine[]>([]);
  const [validFrom, setValidFrom] = useState(() => todayVN());
  const [validUntil, setValidUntil] = useState(() => todayVN(7));
  const [note, setNote] = useState(copyOf?.note ?? ""), [busy, setBusy] = useState(""), [adding, setAdding] = useState<false | "nhom" | "hang" | "file">(false);
  const cust: any = picked && String(picked.id) === cid ? picked : (preset.data as any)?.id && String((preset.data as any).id) === cid ? preset.data : null;
  const tong = useMemo(() => gridTotals(lines), [lines]);
  const thieu = lines.filter((l) => !(l.qty > 0)).length;
  const canPrice = can("b2b.approve");
  const validityDays = spanDays(validFrom, validUntil);
  const validityBad = !validFrom || !validUntil || validityDays < 0 || validityDays > 365;
  const setFromDate = (nextFrom: string) => {
    if (!nextFrom) return;
    const prevSpan = Math.max(1, Math.min(365, spanDays(validFrom, validUntil) || 7));
    setValidFrom(nextFrom);
    if (validUntil < nextFrom) setValidUntil(shiftYmd(nextFrom, prevSpan));
  };
  // Sao chép báo giá: dựng lại dòng theo bảng giá hiện tại của khách (giữ số lượng, đơn vị, thuế); hàng ngừng bán bị bỏ
  const [copyNote, setCopyNote] = useState("");
  useEffect(() => {
    if (!copyOf || !cust) return;
    let live = true;
    (async () => {
      const src: any[] = copyOf.lines ?? [];
      const pm = await productsByIds(src.map((l) => l.productId));
      const rows = src.filter((l) => pm.get(l.productId)?.active !== false && pm.has(l.productId));
      const built = await linesFor(rows.map((l) => pm.get(l.productId)!), { groupId: cust.customerGroupId, customerId: cust.id }, rows.map((l) => ({ qty: l.qty ?? undefined, unit: l.unit, vat: l.vatRateBp })));
      built.forEach((g, idx) => {
        if (g.source === "suggested" && g.sug) g.unitPrice = g.sug.suggested;
        // Hàng chưa có bảng giá (hoặc giá bảng = 0đ như Trứng Gà) khi sao chép báo giá: giữ lại đơn giá báo cũ theo đúng đơn vị bán
        if (gridPricePerUnit(g) <= 0 && rows[idx]?.unitPrice > 0) {
          g.unitPrice = rows[idx].unitPrice;
          if (rows[idx].priceShown > 0) g.unitPricePerUnit = rows[idx].priceShown;
        }
      });
      if (!live) return;
      setLines(built);
      const skipped = src.length - rows.length, noPrice = built.filter((g) => gridPricePerUnit(g) <= 0).length;
      setCopyNote([skipped ? `${skipped} hàng đã ngừng bán nên không chép` : "", noPrice ? `${noPrice} hàng chưa có giá — xoá hoặc đặt giá` : ""].filter(Boolean).join("; "));
    })();
    return () => { live = false; };
  }, [copyOf, cust?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (send: boolean) => {
    if (!cust || validityBad) return;
    setBusy(send ? "send" : "save");
    try {
      let q = await post("/quotes", { customerId: cust.id, validFrom, validUntil, note: note || undefined, lines: gridPayload(lines, canPrice) });
      toast(q.status === "pending_approval" ? "Báo giá giảm sâu / dưới giá vốn — đã gửi chủ duyệt" : `Đã tạo báo giá ${q.code}`, q.status === "pending_approval" ? "info" : "ok");
      let sent = false;
      if (send && q.status === "draft") { try { await post(`/quotes/${q.id}/send`); sent = true; } catch { /* đã báo lỗi; vẫn mở báo giá nháp */ } }
      onSaved(q, { openMsg: sent });
    } catch { /* đã báo lỗi */ } finally { setBusy(""); }
  };
  const invalid = !cust || validityBad || !lines.length || lines.some((l) => !(l.qty > 0) || gridPricePerUnit(l) <= 0);
  const footer = (
    <HStack justify="between" align="center" gap={3} wrap="wrap">
      <VStack gap={0}>
        {thieu ? <Text size="sm" data-testid="missing-count">Còn {thieu} dòng chưa có số lượng</Text> : <Text type="supporting" size="xsm">{lines.length} hàng</Text>}
        <Text weight="semibold">Tổng có thuế {vnd(tong.total)}</Text>
      </VStack>
      <HStack gap={2} wrap="wrap"><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label="Lưu báo giá" isLoading={busy === "save"} isDisabled={!!busy || invalid} onClick={() => void submit(false)} /><Button label="Lưu & gửi khách" variant="primary" isLoading={busy === "send"} isDisabled={!!busy || invalid} onClick={() => void submit(true)} /></HStack>
    </HStack>
  );
  const mergeImported = (incoming: GridLine[], mode: "append" | "replace") => {
    if (mode === "replace") {
      setLines(incoming.slice(0, 200));
      return;
    }
    setLines((prev) => {
      const next = prev.map((x) => ({ ...x }));
      for (const l of incoming) {
        const idx = next.findIndex((x) => x.product.id === l.product.id && x.unit === l.unit);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            qty: Math.round(((next[idx].qty || 0) + (l.qty || 0)) * 1000) / 1000,
            ...(l.unitPrice > 0 ? { unitPrice: l.unitPrice } : {}),
            ...(l.unitPricePerUnit && l.unitPricePerUnit > 0 ? { unitPricePerUnit: l.unitPricePerUnit } : {}),
          };
        } else if (next.length < 200) {
          next.push(l);
        }
      }
      return next;
    });
  };
  const tools = (
    <>
      <Button label="Chọn nhiều hàng" size="sm" icon={<ListChecks size={14} />} onClick={() => setAdding("hang")} />
      <Button label="Thêm theo nhóm hàng" size="sm" icon={<Layers size={14} />} onClick={() => setAdding("nhom")} />
      <Button label="Nhập từ file" size="sm" icon={<FileSpreadsheet size={14} />} onClick={() => setAdding("file")} data-testid="quote-import-open" />
    </>
  );
  return (
    <FormDialog title={copyOf ? `Sao chép ${copyOf.code}` : "Tạo báo giá"} subtitle={cust?.name} onClose={onClose} footer={footer} width={960} tall>
      <VStack gap={4} width="100%">
        <Grid columns={{ minWidth: 200, repeat: "fit" }} gap={3}>
          <CustomerPicker label="Khách hàng" value={cid} onChange={(v, c) => { setCid(v); setPicked(c); if (!copyOf) setLines([]); }} placeholder="Tìm khách theo tên, mã, SĐT, MST" />
          <DateInput label="Hiệu lực từ ngày" value={validFrom as any} onChange={(v: any) => v && setFromDate(String(v))} />
          <DateInput label="Hiệu lực đến ngày" value={validUntil as any} onChange={(v: any) => v && setValidUntil(String(v))} />
        </Grid>
        <HStack gap={2} align="center" wrap="wrap">
          <Text type="supporting" size="xsm">Chọn nhanh hiệu lực:</Text>
          {[7, 15, 30].map((d) => (
            <Button key={d} size="sm" variant={validityDays === d ? "secondary" : "ghost"} label={`${d} ngày`} onClick={() => setValidUntil(shiftYmd(validFrom, d))} />
          ))}
          {validityBad ? (
            <Text size="xsm" type="supporting">Ngày hết hiệu lực phải từ ngày bắt đầu trở đi (tối đa 365 ngày).</Text>
          ) : (
            <Text type="supporting" size="xsm">({validityDays} ngày · {fmtDay(validFrom)} → {fmtDay(validUntil)})</Text>
          )}
        </HStack>
        {copyOf ? <Banner status="info" title={`Chép từ ${copyOf.code}`} description={`Giá được lấy lại theo bảng giá hiện tại của khách${copyNote ? ` — ${copyNote}` : ""}. Đổi khách ở trên để chép cho khách khác.`} /> : null}
        {cust ? (
          <>
            <LinesEditor lines={lines} setLines={(f) => setLines(f)} customer={cust} canEditPrice={canPrice} groups={groupsQ.data ?? []} tools={tools} />
            <VStack gap={1.5} width="100%">
              <TextArea label="Ghi chú" width="100%" value={note} onChange={setNote} rows={2} placeholder="Ví dụ: Điều kiện giao hàng, thời gian báo giá, lưu ý cho khách…" />
              <Text type="supporting" size="xsm">Giảm giá sâu so với bảng giá hoặc bán dưới giá vốn sẽ cần chủ duyệt trước khi gửi khách.</Text>
            </VStack>
          </>
        ) : <Text type="supporting" size="sm">Chọn khách để thêm hàng và lấy giá bảng đúng nhóm khách.</Text>}
      </VStack>
      {(adding === "nhom" || adding === "hang") && cust ? <QuoteAddGoods initialTab={adding} customer={cust} groups={groupsQ.data ?? []} have={new Set(lines.map((l) => l.product.id))} onClose={() => setAdding(false)} onAdd={(ls) => setLines((a) => [...a, ...ls])} /> : null}
      {adding === "file" && cust ? (
        <QuoteImportDialog
          customer={cust}
          groups={groupsQ.data ?? []}
          canEditPrice={canPrice}
          existingCount={lines.length}
          onClose={() => setAdding(false)}
          onImport={(ls, mode) => { mergeImported(ls, mode); setAdding(false); }}
        />
      ) : null}
    </FormDialog>
  );
}

function QuoteDetail({ id, autoMsg, onClose, onChanged, onCopy }: { id: number; autoMsg?: boolean; onClose: () => void; onChanged: () => void; onCopy: (q: any) => void }) {
  const can = useCan();
  const nho = useNarrow();
  const qd = useAsync(() => get(`/quotes/${id}`), [id]);
  const [mode, setMode] = useState<"" | "cancel" | "extend" | "convert" | "msg">("");
  const [busy, setBusy] = useState(false);
  const q: any = qd.data;
  const reload = () => { qd.reload(); onChanged(); };
  // vừa "Lưu & gửi khách" xong: mở luôn khung tin nhắn / Zalo (một lần)
  const [auto, setAuto] = useState(!!autoMsg);
  useEffect(() => { if (auto && q?.status === "sent") { setAuto(false); setMode("msg"); } }, [auto, q?.status]);
  const send = async () => {
    setBusy(true);
    try { const r: any = await post(`/quotes/${id}/send`); toast(r.pdf === false ? "Đã gửi — PDF chưa tạo được, thử mở lại sau" : "Đã gửi báo giá", "ok"); reload(); } catch { /* đã báo */ } finally { setBusy(false); }
  };
  const showCost = q?.lines?.some((l: any) => l.marginBp != null);
  const cols = q ? [
    { key: "n", header: "Hàng", width: proportional(2, { minWidth: 150 }), renderCell: (l: any) => <VStack gap={0}><Text weight="semibold">{l.productName}</Text>{l.groupName ? <Text type="supporting" size="xsm">{l.groupName}</Text> : null}</VStack> },
    { key: "q", header: "SL", align: "end", width: pixel(100), renderCell: (l: any) => (l.qty != null ? <Text hasTabularNumbers>{qtyU(l.qty, l.unit)}</Text> : <Text type="supporting">chưa có</Text>) },
    ...(q.lines.every((l: any) => (l.priceShown ?? l.unitPrice) >= (l.listPriceShown ?? l.listPrice)) ? [] : [{ key: "lp", header: "Giá bảng", align: "end", width: pixel(100), renderCell: (l: any) => <Tien v={vnd(l.listPriceShown ?? l.listPrice)} /> }]),
    { key: "up", header: "Giá báo", align: "end", width: pixel(110), renderCell: (l: any) => <Tien v={vnd(l.priceShown ?? l.unitPrice)} bold /> },
    ...(q.vatByLine ? [{ key: "v", header: "Thuế", width: pixel(70), renderCell: (l: any) => <Text>{vatLabel(l.vatRateBp)}</Text> }] : []),
    ...(showCost ? [{ key: "m", header: "Biên", align: "end", width: pixel(110), renderCell: (l: any) => (l.marginBp == null ? <Text>—</Text> : <Badge variant={l.marginBp < 0 ? "error" : l.marginBp < 1000 ? "warning" : "success"} label={`${l.marginBp < 0 ? "Dưới vốn " : ""}${(l.marginBp / 100).toFixed(1)}%`} />) }] : []),
  ] : [];
  const st = q?.status as string | undefined;
  const canConvert = ["draft", "sent"].includes(st ?? "") && can("b2b.write");
  const footer = q ? (
    <HStack gap={2} wrap="wrap" justify={nho ? "start" : "end"}>
      <Button label="Mở PDF báo giá" icon={<FileDown size={16} />} href={downloadHref(`/quotes/${q.id}/pdf`)} target="_blank" rel="noreferrer" />
      {q.status !== "cancelled" && <Button label="Gửi tin nhắn" data-testid="msg-open" icon={<Send size={16} />} onClick={() => setMode("msg")} />}
      {can("b2b.write") && <Button label="Sao chép" icon={<CopyPlus size={16} />} onClick={() => onCopy(q)} />}
      {["draft", "sent", "expired"].includes(q.status) && can("b2b.approve") && <Button label={q.status === "expired" ? "Gia hạn" : "Sửa hiệu lực"} variant="ghost" onClick={() => setMode("extend")} />}
      {["draft", "pending_approval", "sent"].includes(q.status) && can("b2b.write") && <Button label="Huỷ báo giá" variant="ghost" onClick={() => setMode("cancel")} />}
      {q.status === "draft" && can("b2b.write") && <Button label="Chuyển thành đơn" onClick={() => setMode("convert")} />}
      {q.status === "draft" && can("b2b.write") && <Button label="Gửi khách" variant="primary" isLoading={busy} onClick={send} />}
      {q.status === "sent" && canConvert && <Button label="Chuyển thành đơn" variant="primary" onClick={() => setMode("convert")} />}
      {q.status === "accepted" && q.orderId && <Button label={`Mở đơn ${q.orderCode}`} variant="primary" icon={<ExternalLink size={16} />} onClick={() => navigate(`/b2b-orders/${q.orderId}`)} />}
    </HStack>
  ) : <Button label="Đóng" onClick={onClose} />;
  return (
    <>
      <FormDialog title={q ? `Báo giá ${q.code}` : "Báo giá"} subtitle={q ? `${q.customerName} · hiệu lực ${fmtDay(q.validFrom)} đến ${fmtDay(q.validUntil)}` : undefined} onClose={onClose} footer={footer} width={820} tall>
        <Gate loading={qd.loading && !q} error={!!qd.err && !q} onRetry={qd.reload}>
          {q && (
            <VStack gap={3}>
              <HStack gap={2} align="center"><QuoteBadge s={q.status} /><Text type="supporting" size="sm">{nextHint(q)}</Text></HStack>
              {q.status === "draft" && <Banner status="info" title="Bước tiếp theo: gửi khách" description="Bấm “Gửi khách” để chốt báo giá và tạo PDF, rồi gửi tin nhắn / Zalo cho khách." />}
              {q.status === "sent" && <Banner status="info" title="Đã gửi — chờ khách phản hồi" description="Khách đồng ý thì bấm “Chuyển thành đơn”. Cần gửi lại tin thì bấm “Gửi tin nhắn”." />}
              {q.status === "pending_approval" && <Banner status="warning" title="Báo giá đang chờ chủ duyệt" description={`Yêu cầu${q.approvalId ? " #" + q.approvalId : ""}: chưa gửi khách được.`} />}
              {q.status === "expired" && <Banner status="warning" title="Báo giá đã hết hạn" description={can("b2b.approve") ? "Gia hạn để tiếp tục dùng." : "Nhờ chủ hoặc quản lý gia hạn."} />}
              {q.extendedReason && <Text type="supporting" size="sm">Đã gia hạn: {q.extendedReason}</Text>}
              <BangDT data={q.lines} columns={cols} idKey="id" />
              {q.vatByLine ? (
                <VStack gap={0.5} align="end" data-testid="quote-totals">
                  <Text size="sm">Tổng tiền hàng: {vnd(q.subtotal)}</Text>
                  {quoteVat(q.lines).map(([bp, v]) => <Text key={bp} size="sm">Thuế GTGT {bp / 100}%: {vnd(v)}</Text>)}
                  <Text weight="semibold">Tổng thanh toán: {vnd(q.total)}</Text>
                </VStack>
              ) : <HStack justify="end"><Text weight="semibold">Tạm tính: {vnd(q.subtotal)}</Text></HStack>}
              {q.note && <Text type="supporting" size="sm">Ghi chú: {q.note}</Text>}
              {q.status === "sent" && <Text type="supporting" size="xsm">Link PDF gửi khách: {downloadHref(`/quotes/${q.id}/pdf`)}</Text>}
            </VStack>
          )}
        </Gate>
      </FormDialog>
      {mode === "msg" && q && <QuoteMsg q={q} onClose={() => setMode("")} />}
      {mode === "cancel" && <ReasonBox title="Huỷ báo giá" confirm="Huỷ báo giá" onClose={() => setMode("")} onSubmit={async (reason) => { await post(`/quotes/${id}/cancel`, { reason }); toast("Đã huỷ báo giá", "ok"); setMode(""); reload(); }} />}
      {mode === "extend" && q && <ExtendBox q={q} onClose={() => setMode("")} onDone={() => { setMode(""); reload(); }} />}
      {mode === "convert" && q && <ConvertDialog q={q} onClose={() => setMode("")} onDone={() => { setMode(""); reload(); }} onExtend={() => setMode("extend")} />}
    </>
  );
}

function QuoteMsg({ q, onClose }: { q: any; onClose: () => void }) {
  const shop = useAsync(() => get("/shop-info", undefined, { silent: true }).catch(() => null), []);
  const [txt, setTxt] = useState("");
  const [ready, setReady] = useState(false);
  if (!shop.loading && !ready) { setReady(true); setTxt(quoteMessage(q, (shop.data ?? null) as ShopInfo | null)); }
  return (
    <FormDialog title={`Gửi báo giá ${q.code}`} onClose={onClose} width={620}
      footer={<HStack gap={2} justify="end" wrap="wrap">
        <Button label="Xong" variant="ghost" onClick={onClose} />
        <Button label="Sao chép" icon={<Copy size={16} />} onClick={async () => toast((await copyToClipboard(txt)) ? "Đã sao chép tin nhắn" : "Không sao chép được", "ok")} />
        <Button label="Chia sẻ qua Zalo" data-testid="msg-send" variant="primary" icon={<Send size={16} />} isDisabled={!txt.trim()} onClick={() => shareOrCopy(`Báo giá ${q.code}`, txt)} />
      </HStack>}>
      <TextArea label="Nội dung tin nhắn (sửa được trước khi gửi)" data-testid="msg-text" value={txt} onChange={setTxt} rows={12} />
    </FormDialog>
  );
}

function ReasonBox({ title, confirm, children, onClose, onSubmit }: { title: string; confirm: string; children?: React.ReactNode; onClose: () => void; onSubmit: (r: string) => Promise<void> }) {
  const [r, setR] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <FormDialog title={title} onClose={onClose} width={460}
      footer={<HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label={confirm} variant="primary" isLoading={busy} isDisabled={busy || r.trim().length < 3} onClick={async () => { setBusy(true); try { await onSubmit(r.trim()); } catch { /* đã báo */ } finally { setBusy(false); } }} /></HStack>}>
      <VStack gap={3}>{children}<TextInput label="Lý do" value={r} onChange={setR} /></VStack>
    </FormDialog>
  );
}

function ExtendBox({ q, onClose, onDone }: { q: any; onClose: () => void; onDone: () => void }) {
  const [validFrom, setValidFrom] = useState<string>(() => String(q.validFrom ?? todayVN()).slice(0, 10));
  const [validUntil, setValidUntil] = useState<string>(() => String(q.validUntil ?? todayVN(7)).slice(0, 10));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const days = spanDays(validFrom, validUntil);
  const bad = !validFrom || !validUntil || days < 0 || days > 365;
  const submit = async () => {
    if (bad || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await post(`/quotes/${q.id}/extend`, { validFrom, validUntil, reason: reason.trim() });
      toast("Đã cập nhật hiệu lực báo giá", "ok");
      onDone();
    } catch { /* đã báo */ } finally { setBusy(false); }
  };
  return (
    <FormDialog
      title={q.status === "expired" ? "Gia hạn báo giá" : "Sửa hiệu lực báo giá"}
      subtitle={q.code}
      onClose={onClose}
      width={500}
      footer={
        <HStack gap={2} justify="end">
          <Button label="Bỏ qua" variant="ghost" onClick={onClose} />
          <Button label="Lưu hiệu lực" variant="primary" isLoading={busy} isDisabled={busy || bad || reason.trim().length < 3} onClick={() => void submit()} />
        </HStack>
      }
    >
      <VStack gap={3} width="100%">
        <Grid columns={{ minWidth: 180, repeat: "fit" }} gap={3}>
          <DateInput label="Hiệu lực từ ngày" value={validFrom as any} onChange={(v: any) => { if (!v) return; const nf = String(v); setValidFrom(nf); if (validUntil < nf) setValidUntil(shiftYmd(nf, Math.max(1, days || 7))); }} />
          <DateInput label="Hiệu lực đến ngày" value={validUntil as any} onChange={(v: any) => v && setValidUntil(String(v))} />
        </Grid>
        <HStack gap={1.5} align="center" wrap="wrap">
          <Text type="supporting" size="xsm">Nhanh:</Text>
          {[7, 15, 30].map((d) => (
            <Button key={d} size="sm" variant={days === d ? "secondary" : "ghost"} label={`${d} ngày`} onClick={() => setValidUntil(shiftYmd(validFrom, d))} />
          ))}
        </HStack>
        {bad ? <Text size="xsm" type="supporting">Ngày hết hiệu lực phải từ ngày bắt đầu trở đi (tối đa 365 ngày).</Text> : null}
        <TextInput label="Lý do (bắt buộc)" value={reason} onChange={setReason} placeholder="Ví dụ: Điều chỉnh thời gian áp dụng báo giá theo tháng mới" />
      </VStack>
    </FormDialog>
  );
}

/** Chuyển thành đơn: chọn chi nhánh + ngày, điền SL còn thiếu, so giá báo với giá bảng hiện tại (đơn giữ giá báo). */
function ConvertDialog({ q, onClose, onDone, onExtend }: { q: any; onClose: () => void; onDone: () => void; onExtend: () => void }) {
  const can = useCan();
  const cu = useAsync(() => get(`/customers/${q.customerId}`), [q.customerId]);
  const cur = useAsync(async () => {
    // một lệnh báo giá nhiều hàng (nhóm khách máy chủ tự lấy theo hồ sơ khách)
    const m: Record<number, number | null> = {};
    for (const g of await linesFor(q.lines.map((l: any) => ({ id: l.productId, name: l.productName, baseUnit: l.unit })), { customerId: q.customerId })) m[g.product.id] = g.listPrice;
    return m;
  }, [q.id]);
  const [addr, setAddr] = useState(""), [date, setDate] = useState(todayVN(1)), [note, setNote] = useState("");
  const [qtys, setQtys] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ kind: "ok" | "expired" | "stock"; data?: any } | null>(null);
  const addrs = ((cu.data as any)?.addresses ?? []).filter((a: any) => a.active);
  const addrId = addr || String(addrs.find((a: any) => a.isDefault)?.id ?? addrs[0]?.id ?? "");
  const missing = q.lines.filter((l: any) => l.qty == null && !(qtys[l.productId] > 0));
  const submit = async () => {
    setBusy(true);
    try {
      const r = await post(`/quotes/${q.id}/convert`, { addressId: Number(addrId), deliveryDate: date, note: note || undefined, clientUuid: `quote-${q.id}-${Date.now()}`, ...(Object.keys(qtys).length ? { lines: Object.entries(qtys).filter(([, v]) => v > 0).map(([k, v]) => ({ productId: Number(k), qty: v })) } : {}) }, { silent: true });
      setRes({ kind: "ok", data: r });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "quote_expired") setRes({ kind: "expired", data: e.details });
        else if (e.code === "insufficient_stock") setRes({ kind: "stock", data: e.details });
        else toast(e.message, "error");
      }
    } finally { setBusy(false); }
  };
  const warn = res?.data?.warnings ?? [];
  const pname = (pid: number) => q.lines.find((l: any) => l.productId === pid)?.productName ?? `#${pid}`;
  const curPerUnit = (l: any) => {
    const b = cur.data?.[l.productId];
    if (b == null) return null;
    const f = Number(l.factor ?? 1000);
    return f === 1000 ? b : Math.round((b * f) / 1000);
  };
  const cols = [
    { key: "n", header: "Hàng", width: proportional(2, { minWidth: 140 }), renderCell: (l: any) => <Text>{l.productName}</Text> },
    { key: "gb", header: "Giá báo", align: "end", width: pixel(100), renderCell: (l: any) => <Tien v={vnd(l.priceShown ?? l.unitPrice)} /> },
    { key: "gh", header: "Giá hiện tại", align: "end", width: pixel(100), renderCell: (l: any) => { const h = curPerUnit(l); return <Tien v={h != null ? vnd(h) : "—"} />; } },
    { key: "c", header: "Chênh", width: pixel(110), renderCell: (l: any) => { const h = curPerUnit(l); const p = l.priceShown ?? l.unitPrice; return h == null ? <Text>—</Text> : h === p ? <Badge variant="neutral" label="Như cũ" /> : <Badge variant={h > p ? "warning" : "success"} label={`${h > p ? "+" : ""}${vnd(h - p)}`} />; } },
    { key: "sl", header: "Số lượng", align: "end", width: pixel(150), renderCell: (l: any) => l.qty != null ? <Text hasTabularNumbers>{qtyU(l.qty, l.unit)}</Text> : (
      <NumberInput label={`Số lượng ${l.productName}`} isLabelHidden size="sm" hasClear formatValue={num} value={qtys[l.productId] || undefined} min={0} step={0.5} onChange={(v: number | null) => setQtys({ ...qtys, [l.productId]: v || 0 })} width={110} status={!(qtys[l.productId] > 0) ? { type: "error" } : undefined} />) },
  ];
  const footer = !res
    ? <HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label="Tạo đơn & giữ hàng" variant="primary" isLoading={busy} isDisabled={busy || !addrId || !date || missing.length > 0} onClick={submit} /></HStack>
    : <HStack gap={2} justify="end"><Button label="Đóng" onClick={res.kind === "ok" ? onDone : onClose} /></HStack>;
  return (
    <FormDialog title={`Chuyển ${q.code} thành đơn`} onClose={onClose} footer={footer} width={760} tall>
      {cu.loading ? <SkeletonRows rows={4} height={44} /> : res?.kind === "ok" ? (
        <VStack gap={3}>
          <Banner status="success" title={`Đã tạo đơn ${res.data.code}`} description={`Trạng thái: ${res.data.status === "confirmed" ? "đã giữ hàng" : res.data.status}.`} />
          {warn.length > 0 && <Banner status="warning" title="Biên lợi nhuận âm theo giá vốn hiện tại" description={`${warn.map((w: any) => `${pname(w.productId)} (${(w.marginBp / 100).toFixed(1)}%)`).join("; ")}. Giá báo vẫn được giữ.`} />}
          <HStack><Button label={`Mở đơn ${res.data.code}`} variant="primary" onClick={() => navigate(`/b2b-orders/${res.data.id}`)} /></HStack>
        </VStack>
      ) : res?.kind === "expired" ? (
        <VStack gap={3}><Banner status="error" title="Báo giá đã hết hạn" description={`Hết hạn ${fmtDay(res.data?.validUntil)}. Không chuyển thành đơn được.`} />{can("b2b.approve") ? <HStack><Button label="Gia hạn báo giá" variant="primary" onClick={onExtend} /></HStack> : <Text type="supporting" size="sm">Nhờ chủ hoặc quản lý gia hạn, hoặc tạo báo giá mới.</Text>}</VStack>
      ) : res?.kind === "stock" ? (
        <VStack gap={3}><Banner status="warning" title="Đơn đã tạo nhưng không đủ tồn để giữ hàng" description="Mở đơn sỉ, nhập hàng rồi bấm “Giữ hàng lại”." /><HStack><Button label="Mở đơn sỉ" onClick={() => navigate("/b2b-orders")} /></HStack></VStack>
      ) : (
        <VStack gap={3}>
          <Grid columns={{ minWidth: 220, repeat: "fit" }} gap={3}>
            <Selector label="Địa chỉ giao" value={addrId} onChange={setAddr} options={addrs.map((a: any) => ({ value: String(a.id), label: `${a.label}${a.address ? " — " + a.address : ""}` }))} />
            <DateInput label="Ngày giao" value={date as any} onChange={(v: any) => v && setDate(v)} />
          </Grid>
          {missing.length > 0 && <Banner status="info" title={`${missing.length} dòng chưa có số lượng`} description="Báo giá chỉ ghi giá. Điền số lượng để tạo đơn." />}
          <Heading level={6}>So sánh giá báo với giá bảng hiện tại</Heading>
          <BangDT data={q.lines} columns={cols} idKey="id" />
          <TextInput label="Ghi chú đơn" value={note} onChange={setNote} />
          <Card variant="muted" padding={3}><Text size="sm">Đơn giữ giá báo. Hệ thống giữ tồn theo lô; nếu khách có nợ quá hạn thì chỉ nhắc, không chặn.</Text></Card>
        </VStack>
      )}
    </FormDialog>
  );
}
