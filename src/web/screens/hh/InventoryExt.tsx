// Kho (M14–M18): tab Lô – HSD, báo cáo hao hụt, đếm theo nhóm, ảnh chứng từ xuất huỷ.
import { useEffect, useRef, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, type TableColumn } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { createSwipe } from "@astryxdesign/core/Swipe";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Switch } from "@astryxdesign/core/Switch";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Icon } from "@astryxdesign/core/Icon";
import { Camera, CheckCircle2, Search, ShieldAlert, Tag, Trash2 } from "lucide-react";
import { ApiError, del, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { useCan } from "../../store";
import { useUnitMap } from "../../units";
import { navigate } from "../../router";
import { fmtDate, fmtDateTime, todayVN, unitLabel } from "../../format";
import { Dot, Modal, Num, Stat, StatRow, StickyBar, dayBadge, nf, pctBp, useNarrow, vnd, type Group } from "./kit";
import { groupOptions } from "./ProductForm";

const SUGGEST: Record<string, { label: string; v: "error" | "warning" | "success" | "accent" }> = {
  waste: { label: "Xuất huỷ", v: "error" }, clearance: { label: "Giảm giá xả cuối ngày", v: "warning" }, sell_first: { label: "Bán trước (FEFO)", v: "success" }, review: { label: "Kiểm tra lô cách ly", v: "accent" },
};

/** M14. Tab Lô – HSD: lô theo FEFO, màu theo mức khẩn, gợi ý xử lý; chọn nhiều để lập phiếu huỷ (nháp). */
export function ExpiryTab({ onOpenDoc }: { onOpenDoc: (id: number) => void }) {
  const can = useCan();
  const narrow = useNarrow();
  const pmap = useUnitMap();
  const [days, setDays] = useState("5"), [q, setQ] = useState("");
  const [d, setD] = useState<any>(null), [err, setErr] = useState(false), [rev, setRev] = useState(0);
  const [sel, setSel] = useState<Set<any>>(new Set()), [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false); // điện thoại: chế độ chọn nhiều
  const [dlg, setDlg] = useState<"quarantine" | "clearance" | null>(null);
  useEffect(() => {
    setD(null); setErr(false); setSel(new Set());
    const t = setTimeout(() => get("/stock/expiry", { days, q: q.trim() || undefined }, { silent: true }).then(setD).catch(() => setErr(true)), 250);
    return () => clearTimeout(t);
  }, [days, q, rev]);
  const costOk = can("prices.view_cost"), writer = can("inventory.write");
  const rows: any[] = d?.items ?? [];
  const { selectionConfig } = useTableSelectionState({ data: rows, idKey: "lotId", selectedKeys: sel, setSelectedKeys: setSel });
  const selection = useTableSelection<any>({ ...selectionConfig, getRowLabel: (l: any) => l.lotCode });
  const picked = rows.filter((l) => sel.has(l.lotId) || sel.has(String(l.lotId)) || sel.has(Number(l.lotId)));
  const pickedActive = picked.filter((l) => l.status === "active");
  const promoOk = can("promotions.write");
  /** Lập phiếu huỷ nháp cho các lô (mỗi vị trí một phiếu), lý do hết hạn / dập, số lượng = toàn bộ tồn; mở phiếu đầu tiên để xem ảnh và ghi sổ. */
  const makeWaste = async (lots: any[]) => {
    if (!lots.length) return;
    setBusy(true);
    try {
      const byLoc = new Map<number, any[]>();
      for (const l of lots) byLoc.set(l.locationId, [...(byLoc.get(l.locationId) ?? []), l]);
      let first: number | null = null;
      for (const [locationId, ls] of byLoc) {
        const doc: any = await post("/stock-docs", { type: "waste", locationId, note: "Lập từ tab Lô – HSD" }, { silent: true });
        for (const l of ls) await post(`/stock-docs/${doc.id}/lines`, { lotId: l.lotId, qty: l.qtyOnHandMilli / 1000, unit: pmap?.get(l.productId)?.baseUnit ?? "kg", reason: l.expired ? "het_han" : "dap" }, { silent: true });
        first ??= doc.id;
      }
      toast(`Đã lập ${byLoc.size} phiếu huỷ nháp`, "ok");
      if (first) onOpenDoc(first);
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không lập được phiếu huỷ", "error"); } finally { setBusy(false); }
  };
  const bulkButtons = (<>
    <Button size="sm" variant="destructive" icon={<Icon icon={Trash2} />} label="Lập phiếu huỷ" isLoading={busy} isDisabled={!picked.length} onClick={() => makeWaste(picked)} />
    <Button size="sm" icon={<Icon icon={ShieldAlert} />} label="Cách ly" isDisabled={!pickedActive.length} onClick={() => setDlg("quarantine")} />
    {promoOk ? <Button size="sm" icon={<Icon icon={Tag} />} label="Tạo khuyến mãi xả" isDisabled={!pickedActive.length} onClick={() => setDlg("clearance")} /> : null}
  </>);
  const toggle = (id: number) => setSel((s0) => { const n = new Set([...s0].map(Number)); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = rows.length > 0 && picked.length === rows.length;
  const sug = (l: any) => SUGGEST[l.suggestion] ?? SUGGEST.sell_first;
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <TextInput label="Tìm hàng / lô" startIcon={Search} hasClear value={q} onChange={setQ} placeholder="Tên, mã hàng, mã lô" width={narrow ? "100%" : 280} />
        <SegmentedControl label="Cửa sổ hạn dùng" value={days} onChange={setDays}><SegmentedControlItem value="2" label="≤ 2 ngày" /><SegmentedControlItem value="5" label="≤ 5 ngày" /><SegmentedControlItem value="14" label="≤ 14 ngày" /></SegmentedControl>
      </HStack>
      {d ? <StatRow>
        <Stat label="Đã hết hạn" value={String(d.kpi.expired)} tone={d.kpi.expired ? "error" : "neutral"} />
        <Stat label="Còn ≤ 2 ngày" value={String(d.kpi.le2)} tone={d.kpi.le2 ? "warning" : "neutral"} />
        <Stat label="Còn ≤ 5 ngày" value={String(d.kpi.le5)} />
        <Stat label="Đang cách ly" value={String(d.kpi.quarantined)} tone={d.kpi.quarantined ? "error" : "neutral"} />
      </StatRow> : null}
      {err ? <Banner status="error" title="Không tải được danh sách lô" endContent={<Button size="sm" label="Thử lại" onClick={() => setRev((x) => x + 1)} />} container="section" collapsible={false} />
        : d === null ? <VStack gap={2}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={44} index={i} />)}</VStack>
        : !rows.length ? <EmptyState title="Kho đang ổn" description="Không có lô nào sắp hết hạn hoặc đang cách ly trong cửa sổ đã chọn." icon={<Icon icon={CheckCircle2} size="lg" />} />
        : (<>
          {d.kpi.expired > 0 ? <Banner status="error" title={`Có ${d.kpi.expired} lô đã hết hạn`} description="Chỉ được xuất bằng phiếu Huỷ hàng." endContent={writer ? <Button size="sm" label="Huỷ các lô hết hạn" isLoading={busy} onClick={() => makeWaste(rows.filter((l) => l.expired && l.status !== "quarantine"))} /> : undefined} container="section" collapsible={false} /> : null}
          {picked.length && !narrow ? (
            <HStack gap={2} vAlign="center" wrap="wrap"><Text weight="semibold">{`Đã chọn ${picked.length} lô`}</Text>
              {bulkButtons}
              <Button size="sm" variant="ghost" label="Bỏ chọn" onClick={() => setSel(new Set())} /></HStack>
          ) : null}
          {narrow && writer ? (
            <HStack gap={2} vAlign="center" hAlign="between">
              <Text type="supporting">{picking ? "Chạm lô để chọn nhiều" : "Vuốt trái để huỷ từng lô"}</Text>
              <Button size="sm" variant={picking ? "secondary" : "primary"} label={picking ? "Xong" : "Chọn"} onClick={() => { setPicking(!picking); setSel(new Set()); }} />
            </HStack>
          ) : null}
          {narrow ? (
            <List hasDividers>{rows.map((l) => (
              <ListItem key={l.lotId} itemKey={String(l.lotId)} label={l.productName} description={<Text type="supporting" size="sm">{`${l.lotCode} · còn ${nf(l.qtyOnHandMilli / 1000)} · ${l.locationName}`}</Text>}
                {...(picking ? { onClick: () => toggle(Number(l.lotId)), isSelected: sel.has(Number(l.lotId)), startContent: <CheckboxInput label={`Chọn lô ${l.lotCode}`} isLabelHidden value={sel.has(Number(l.lotId))} onChange={() => toggle(Number(l.lotId))} /> } : {})}
                endContent={<VStack gap={0.5} hAlign="end">{l.status === "quarantine" ? <Dot variant="error" label="Cách ly" /> : dayBadge(l.daysLeft)}<Text type="supporting" size="xsm">{sug(l).label}</Text></VStack>}
                swipe={writer && l.status !== "quarantine" ? createSwipe({ trailing: [{ id: "huy", label: "Xuất huỷ", icon: <Icon icon={Trash2} />, onActivate: () => makeWaste([l]), variant: "destructive" }] }) : undefined} />
            ))}</List>
          ) : (
            <Table<any> data={rows} idKey="lotId" density="balanced" hasHover plugins={writer ? { selection } : undefined} columns={[
              { key: "name", header: "Hàng", width: proportional(3, { minWidth: 170 }), renderCell: (l) => <VStack gap={0}><Text weight="semibold">{l.productName}</Text><Text type="supporting" size="sm">{l.sku}</Text></VStack> },
              { key: "lot", header: "Lô", width: pixel(140), renderCell: (l) => <VStack gap={0}><Text>{l.lotCode}</Text><Text type="supporting" size="sm">{`Nhập ${fmtDate(l.receivedAt)}`}</Text></VStack> },
              { key: "days", header: "HSD", width: pixel(130), renderCell: (l) => (l.status === "quarantine" ? <Dot variant="error" label="Cách ly" /> : <VStack gap={0}>{dayBadge(l.daysLeft)}<Text type="supporting" size="xsm">{l.expiresAt ? fmtDate(l.expiresAt) : ""}</Text></VStack>) },
              { key: "qty", header: "Còn", align: "end", width: pixel(90), renderCell: (l) => nf(l.qtyOnHandMilli / 1000) },
              { key: "loc", header: "Vị trí", width: pixel(120), renderCell: (l) => l.locationName },
              { key: "waste", header: "Đã hao", align: "end", width: pixel(80), renderCell: (l) => <Num tone={l.wastePctBp >= 500 ? "orange" : undefined}>{pctBp(l.wastePctBp)}</Num> },
              ...(costOk ? [{ key: "value", header: "Giá trị vốn", align: "end", width: pixel(110), renderCell: (l: any) => vnd(l.valueAtCost) }] as TableColumn<any>[] : []),
              { key: "sug", header: "Đề xuất", width: pixel(190), renderCell: (l) => <Dot variant={sug(l).v} label={sug(l).label} /> },
              { key: "act", header: "", width: pixel(100), renderCell: (l) => <Button size="sm" variant="ghost" label="Truy vết" onClick={() => navigate(`/inventory?trace=${encodeURIComponent(l.lotCode)}`)} /> },
            ]} />
          )}
          {narrow && picking ? (
            <StickyBar label="Thao tác với các lô đã chọn">
              <HStack hAlign="between" vAlign="center" gap={2}>
                <CheckboxInput label={picked.length ? `Đã chọn ${picked.length} lô` : "Chọn tất cả"} value={allOn ? true : picked.length ? "indeterminate" : false} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((l) => Number(l.lotId))))} />
                <Button size="sm" variant="ghost" label="Bỏ chọn" isDisabled={!picked.length} onClick={() => setSel(new Set())} />
              </HStack>
              <HStack gap={2} wrap="wrap">{bulkButtons}</HStack>
            </StickyBar>
          ) : null}
        </>)}
      {dlg === "quarantine" ? <BulkQuarantineDialog lots={pickedActive} onClose={() => setDlg(null)} onDone={() => { setDlg(null); setRev((x) => x + 1); }} /> : null}
      {dlg === "clearance" ? <ClearanceDialog lots={pickedActive} onClose={() => setDlg(null)} onDone={() => { setDlg(null); setRev((x) => x + 1); }} /> : null}
    </VStack>
  );
}

/** M14. Cách ly nhiều lô: gọi tuần tự API cách ly từng lô (mỗi lô một batch kèm audit và lý do), báo số lô thành công / lỗi. */
function BulkQuarantineDialog({ lots, onClose, onDone }: { lots: any[]; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const ok = reason.trim().length >= 3;
  const run = async () => {
    setBusy(true);
    let done = 0, swapped = 0; const failed: string[] = [];
    for (const l of lots) {
      try { const r: any = await post(`/lots/${l.lotId}/quarantine`, { reason: reason.trim() }, { silent: true }); done++; swapped += r.swappedOrders ?? 0; } catch (e) { failed.push(`${l.lotCode}: ${e instanceof ApiError ? e.message : "lỗi"}`); }
    }
    setBusy(false);
    if (done) toast(`Đã cách ly ${done} lô${swapped ? `, chuyển giữ hàng của ${swapped} đơn sang lô khác` : ""}`, "ok");
    if (failed.length) toast(`${failed.length} lô không cách ly được — ${failed[0]}`, "error");
    onDone();
  };
  return (
    <Modal onClose={onClose} width={480} title={`Cách ly ${lots.length} lô`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="destructive" label="Cách ly" isLoading={busy} isDisabled={!ok} onClick={run} /></>}>
      <Text type="supporting">Lô cách ly không bán và không xuất được; phần giữ cho đơn hàng sẽ chuyển sang lô tốt khác. Chỉ người có quyền duyệt kho mới nhả được.</Text>
      <List hasDividers>{lots.slice(0, 6).map((l) => <ListItem key={l.lotId} itemKey={String(l.lotId)} label={l.productName} description={<Text type="supporting" size="sm">{`${l.lotCode} · còn ${nf(l.qtyOnHandMilli / 1000)}`}</Text>} />)}</List>
      {lots.length > 6 ? <Text type="supporting" size="sm">{`và ${lots.length - 6} lô khác`}</Text> : null}
      <TextInput label="Lý do cách ly" value={reason} onChange={setReason} placeholder="Ví dụ: dập nát, nghi hỏng" isRequired description="Ít nhất 3 ký tự" />
    </Modal>
  );
}

/** M14. Khuyến mãi xả cho các mặt hàng của lô đã chọn: tạo nháp qua /promotions/clearance rồi gửi duyệt; server chặn giá ≤ vốn / dưới biên tối thiểu. */
function ClearanceDialog({ lots, onClose, onDone }: { lots: any[]; onClose: () => void; onDone: () => void }) {
  const can = useCan();
  const earliest = lots.map((l) => l.expiresAt as string | null).filter((x): x is string => !!x).sort()[0] ?? null;
  const defEnd = earliest ? earliest.slice(0, 10) : undefined;
  const [pct, setPct] = useState<number | undefined>(20), [end, setEnd] = useState<string | undefined>(defEnd);
  const [override, setOverride] = useState(false), [reason, setReason] = useState("");
  const [chan, setChan] = useState("both");
  const [blocked, setBlocked] = useState<any[] | null>(null), [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const products = new Set(lots.map((l) => l.productId)).size;
  const canOverride = can("prices.approve"), costOk = can("prices.view_cost");
  const valid = !!pct && pct >= 1 && pct <= 90 && (!override || reason.trim().length >= 3);
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const body: any = { lotIds: lots.map((l) => l.lotId), pctBp: Math.round((pct ?? 0) * 100), channels: chan === "pos" ? ["pos"] : chan === "online" ? ["online"] : ["pos", "online"], ...(end && end !== defEnd ? { endsAt: end } : {}), ...(override ? { overrideMargin: true, reason: reason.trim() } : {}) };
      const p: any = await post("/promotions/clearance", body, { silent: true });
      const s: any = await post(`/promotions/${p.id}/submit`, {}, { silent: true });
      toast(s.status === "active" ? `Đã bật ${p.code}: giảm ${pct}% cho ${products} mặt hàng` : `Đã tạo ${p.code}, chờ quản lý duyệt`, "ok");
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === "below_min_margin") { setBlocked(e.details?.items ?? []); setMsg(e.message); } else setMsg(e instanceof ApiError ? e.message : "Không tạo được khuyến mãi");
    } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} width={520} title="Tạo khuyến mãi xả" subtitle={`${products} mặt hàng từ ${lots.length} lô đã chọn`}
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Tạo khuyến mãi" isLoading={busy} isDisabled={!valid} onClick={run} /></>}>
      <HStack gap={3} wrap="wrap" vAlign="start">
        <NumberInput label="Giảm giá (%)" value={pct} onChange={(v: number | undefined) => { setPct(v); setBlocked(null); setMsg(null); }} min={1} max={90} width={160} />
        <DateInput label="Hết hạn khuyến mãi" value={end as never} onChange={(v) => setEnd(v as string | undefined)} min={todayVN() as never} />
      </HStack>
      <Text weight="semibold">Áp dụng cho kênh</Text>
      <SegmentedControl label="Áp dụng cho kênh" value={chan} onChange={(v) => { setChan(v); setBlocked(null); setMsg(null); }} layout="fill">
        <SegmentedControlItem value="both" label="Cả hai" /><SegmentedControlItem value="pos" label="Quầy" /><SegmentedControlItem value="online" label="Online" />
      </SegmentedControl>
      <Text type="supporting" size="sm">{earliest ? `Mặc định hết hạn theo HSD sớm nhất của lô chọn (${fmtDate(earliest)}). Khuyến mãi gửi duyệt ngay sau khi tạo; chọn "Chỉ quầy" để giữ giá website, "Chỉ online" để giữ giá tại quầy.` : "Các lô không có HSD, hãy chọn ngày hết hạn khuyến mãi."}</Text>
      {msg ? <Banner status="error" title={msg} container="section" collapsible={false}
        description={blocked?.length ? blocked.slice(0, 5).map((b) => `${b.name}: giá sau giảm ${vnd(b.priceAfter)}${costOk && b.avgCost != null ? `, vốn ${vnd(b.avgCost)}` : ""}`).join(" · ") : undefined} /> : null}
      {blocked && canOverride ? (<>
        <Switch label="Vẫn tạo, bỏ qua biên lãi tối thiểu" value={override} onChange={setOverride} />
        {override ? <TextInput label="Lý do bỏ qua" value={reason} onChange={setReason} placeholder="Ví dụ: xả hết trong ngày" isRequired /> : null}
      </>) : blocked ? <Text type="supporting" size="sm">Giảm ít hơn, hoặc nhờ người có quyền duyệt giá tạo khuyến mãi này.</Text> : null}
    </Modal>
  );
}

const REASON_LABEL: Record<string, string> = { dap: "Dập", heo: "Héo", het_han: "Hết hạn", hao_can: "Hao cân", khac: "Khác" };

/** N17. Báo cáo hao hụt: tổng, theo lý do, theo ngày, top hàng và % so lượng nhập. */
export function WasteReport() {
  const narrow = useNarrow();
  const [days, setDays] = useState("30");
  const [d, setD] = useState<any>(null), [err, setErr] = useState(false);
  useEffect(() => { setD(null); setErr(false); get("/stock/waste-report", { from: todayVN(-(Number(days) - 1)), to: todayVN() }, { silent: true }).then(setD).catch(() => setErr(true)); }, [days]);
  const byDay = (d?.byDay ?? []) as any[], byReason = (d?.byReason ?? []) as any[], top = (d?.byProduct ?? []) as any[];
  const maxDay = Math.max(1, ...byDay.map((x) => x.qtyMilli)), maxReason = Math.max(1, ...byReason.map((x) => x.qtyMilli));
  const hasVal = d?.totalValue != null;
  return (
    <VStack gap={4}>
      <SegmentedControl label="Khoảng thời gian" value={days} onChange={setDays}><SegmentedControlItem value="7" label="7 ngày" /><SegmentedControlItem value="30" label="30 ngày" /><SegmentedControlItem value="90" label="90 ngày" /></SegmentedControl>
      {err ? <Banner status="error" title="Không tải được báo cáo hao hụt" container="section" collapsible={false} /> : !d ? <Skeleton height={160} index={0} /> : !top.length ? <EmptyState title="Chưa có hao hụt trong kỳ" description="Hao hụt từ phiếu huỷ hàng và nhận chuyển kho thiếu sẽ hiện ở đây." /> : (<>
        <StatRow>
          <Stat label="Tổng hao hụt" value={nf(d.totalQtyMilli / 1000)} hint="đơn vị chính" tone="warning" />
          {hasVal ? <Stat label="Giá trị theo giá vốn" value={vnd(d.totalValue)} tone="error" w={200} /> : null}
          <Stat label="Số lý do" value={String(byReason.length)} />
        </StatRow>
        <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
          <VStack gap={2}><Heading level={4}>Theo lý do</Heading>
            {byReason.map((r) => <ProgressBar key={r.reason} label={REASON_LABEL[r.reason] ?? r.reason} value={r.qtyMilli} max={maxReason} variant={r.reason === "het_han" ? "warning" : "accent"} hasValueLabel formatValueLabel={() => (hasVal ? `${nf(r.qtyMilli / 1000)} · ${vnd(r.value)}` : nf(r.qtyMilli / 1000))} />)}
          </VStack>
          <VStack gap={2}><Heading level={4}>Theo ngày</Heading>
            {byDay.map((x) => <ProgressBar key={x.day} label={fmtDate(x.day)} value={x.qtyMilli} max={maxDay} variant="warning" hasValueLabel formatValueLabel={() => nf(x.qtyMilli / 1000)} />)}
          </VStack>
        </Grid>
        <VStack gap={2}><Heading level={4}>Hàng hao hụt nhiều nhất</Heading>
          {narrow ? (
            <List hasDividers>{top.map((r) => (
              <ListItem key={r.productId} itemKey={String(r.productId)} label={r.name} description={<Text type="supporting" size="sm">{`Nhập trong kỳ ${nf(r.receivedMilli / 1000)}`}</Text>}
                endContent={<VStack gap={0.5} hAlign="end"><Text weight="semibold">{nf(r.qtyMilli / 1000)}</Text>{r.wastePctBp == null ? null : <Num tone={r.wastePctBp >= 500 ? "red" : undefined}>{pctBp(r.wastePctBp)}</Num>}</VStack>} />
            ))}</List>
          ) : (
            <Table<any> data={top} idKey="productId" density="compact" columns={[
              { key: "name", header: "Hàng", width: proportional(3, { minWidth: 160 }) },
              { key: "qtyMilli", header: "Hao hụt", align: "end", width: pixel(100), renderCell: (r) => nf(r.qtyMilli / 1000) },
              { key: "receivedMilli", header: "Nhập trong kỳ", align: "end", width: pixel(120), renderCell: (r) => nf(r.receivedMilli / 1000) },
              { key: "pct", header: "% so lượng nhập", align: "end", width: pixel(130), renderCell: (r) => (r.wastePctBp == null ? "—" : <Num tone={r.wastePctBp >= 500 ? "red" : undefined}>{pctBp(r.wastePctBp)}</Num>) },
              ...(hasVal ? [{ key: "value", header: "Giá trị", align: "end", width: pixel(110), renderCell: (r: any) => vnd(r.value) }] as TableColumn<any>[] : []),
            ]} />
          )}
        </VStack>
      </>)}
    </VStack>
  );
}

/** N15. Thêm vào phiếu kiểm kê mọi lô của một nhóm hàng tại vị trí kiểm. */
export function BulkCountDialog({ docId, onClose, onDone }: { docId: number; onClose: () => void; onDone: () => void }) {
  const [groups, setGroups] = useState<Group[]>([]), [g, setG] = useState<string | null>(null), [fill, setFill] = useState("system"), [busy, setBusy] = useState(false);
  useEffect(() => { get("/product-groups", undefined, { silent: true }).then((r) => setGroups(items<Group>(r))).catch(() => {}); }, []);
  return (
    <Modal onClose={onClose} width={480} title="Thêm hàng theo nhóm vào phiếu kiểm kê"
      footer={<><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label="Thêm vào phiếu" isLoading={busy} isDisabled={!g} onClick={async () => {
        setBusy(true);
        try { const r: any = await post(`/stock-docs/${docId}/lines/bulk-count`, { groupId: Number(g), fill }, { silent: true }); toast(r.added ? `Đã thêm ${r.added} lô` : "Không có lô nào cần thêm", "ok"); onDone(); } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được", "error"); } finally { setBusy(false); }
      }} /></>}>
      <Selector label="Nhóm hàng" hasClear hasSearch value={g} onChange={setG} options={groupOptions(groups)} placeholder="Chọn nhóm" />
      <SegmentedControl label="Số đếm ban đầu" value={fill} onChange={setFill}><SegmentedControlItem value="system" label="Bằng số hệ thống" /><SegmentedControlItem value="zero" label="Bằng 0 (đếm từ đầu)" /></SegmentedControl>
      <Text type="supporting">Chỉ thêm lô còn tồn ở vị trí của phiếu và chưa có trong phiếu. Sửa số đếm từng dòng trước khi ghi sổ.</Text>
    </Modal>
  );
}

/** M18. Ngưỡng huỷ hàng đang áp dụng (ảnh chứng từ từ giá trị, hao hụt cần duyệt) đọc từ cài đặt thật; 0 = tắt. Chỉ để nhắc trước, server quyết định. */
export function useWasteThresholds(on: boolean) {
  const [t, setT] = useState<{ photoVnd: number; wasteBp: number }>({ photoVnd: 0, wasteBp: 0 });
  useEffect(() => {
    if (!on) return;
    let live = true;
    get("/stock/waste-thresholds", undefined, { silent: true }).then((r: any) => { if (live) setT({ photoVnd: r.photoRequiredVnd ?? 0, wasteBp: r.wastePctBp ?? 0 }); }).catch(() => {});
    return () => { live = false; };
  }, [on]);
  return t;
}

/** N17. Ảnh chứng từ phiếu huỷ: tải lên (chụp bằng điện thoại), xem, xoá khi chưa ghi sổ. */
export function AttachmentsPanel({ docId, editable, attachments, onChanged, photoVnd, wasteBp }: { docId: number; editable: boolean; attachments: any[]; onChanged: () => void; photoVnd: number; wasteBp: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const up = async (f: File) => {
    setBusy(true);
    try { const fd = new FormData(); fd.append("file", f); await (await import("../../api")).api(`/stock-docs/${docId}/attachments`, { method: "POST", body: fd }); toast("Đã đính kèm ảnh", "ok"); onChanged(); } catch { /* api đã báo lỗi */ } finally { setBusy(false); }
  };
  return (
    <VStack gap={2}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}><Heading level={4}>Ảnh chứng từ</Heading>
        {editable ? <><input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) up(f); e.target.value = ""; }} /><Button size="sm" label="Chụp / thêm ảnh" icon={<Icon icon={Camera} />} isLoading={busy} onClick={() => input.current?.click()} /></> : null}</HStack>
      {attachments.length ? (
        <HStack gap={2} wrap="wrap">
          {attachments.map((a) => {
            const url = `/api/v1/stock-docs/${docId}/attachments/${a.id}`;
            return <Thumbnail key={a.id} src={url} alt="Ảnh chứng từ" label="Ảnh chứng từ" showRemoveOn="always" onClick={() => window.open(url, "_blank", "noopener")}
              onRemove={editable ? async (e) => { e.stopPropagation(); try { await del(`/stock-docs/${docId}/attachments/${a.id}`, undefined, { silent: true }); onChanged(); } catch (er) { toast(er instanceof ApiError ? er.message : "Không xoá được", "error"); } } : undefined} />;
          })}
        </HStack>
      ) : <Text type="supporting">{`Chưa có ảnh. ${photoVnd > 0 ? `Huỷ giá trị từ ${vnd(photoVnd)} hoặc huỷ` : "Huỷ"} lô cách ly bắt buộc có ảnh trước khi ghi sổ.${wasteBp > 0 ? ` Hao hụt lũy kế của lô vượt ${pctBp(wasteBp)} lượng nhập cần quản lý duyệt.` : ""}`}</Text>}
    </VStack>
  );
}
