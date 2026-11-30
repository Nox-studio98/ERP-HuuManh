// Kho (M14–M18): tab Lô – HSD, báo cáo hao hụt, gộp/sao chép phiếu kiểm kê, đếm theo nhóm, ảnh chứng từ xuất huỷ.
import { useEffect, useRef, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Table, pixel, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Icon } from "@astryxdesign/core/Icon";
import { Camera, Copy, Merge, Search, Trash2 } from "lucide-react";
import { ApiError, del, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { useCan } from "../../store";
import { navigate } from "../../router";
import { fmtDate, fmtDateTime, todayVN, unitLabel } from "../../format";
import { Dot, Modal, Num, Stat, StatRow, dayBadge, nf, pctBp, qty, vnd, type Group } from "./kit";
import { groupOptions } from "./ProductForm";

const SUGGEST: Record<string, { label: string; v: "error" | "warning" | "success" | "accent" }> = {
  waste: { label: "Xuất huỷ", v: "error" }, clearance: { label: "Giảm giá xả cuối ngày", v: "warning" }, sell_first: { label: "Bán trước (FEFO)", v: "success" }, review: { label: "Kiểm tra lô cách ly", v: "accent" },
};

/** M14. Tab Lô – HSD: lô theo FEFO, màu theo mức khẩn, gợi ý xử lý; chọn nhiều để xuất huỷ / khuyến mãi. */
export function ExpiryTab({ onWaste }: { onWaste: () => void }) {
  const can = useCan();
  const [days, setDays] = useState("5"), [q, setQ] = useState("");
  const [d, setD] = useState<any>(null), [err, setErr] = useState(false), [rev, setRev] = useState(0);
  useEffect(() => {
    setD(null); setErr(false);
    const t = setTimeout(() => get("/stock/expiry", { days, q: q.trim() || undefined }, { silent: true }).then(setD).catch(() => setErr(true)), 250);
    return () => clearTimeout(t);
  }, [days, q, rev]);
  const costOk = can("prices.view_cost");
  return (
    <VStack gap={4}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <TextInput label="Tìm hàng / lô" startIcon={Search} hasClear value={q} onChange={setQ} placeholder="Tên, mã hàng, mã lô" />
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
        : !d.items.length ? <EmptyState title="Kho đang ổn" description="Không có lô nào sắp hết hạn hoặc đang cách ly trong cửa sổ đã chọn." />
        : (<>
          {d.kpi.expired > 0 ? <Banner status="error" title={`Có ${d.kpi.expired} lô đã hết hạn`} description="Chỉ được xuất bằng phiếu Huỷ hàng." endContent={can("inventory.write") ? <Button size="sm" label="Lập phiếu huỷ" onClick={onWaste} /> : undefined} container="section" collapsible={false} /> : null}
          <Table<any> data={d.items} idKey="lotId" density="balanced" hasHover columns={[
            { key: "name", header: "Hàng", width: proportional(3, { minWidth: 170 }), renderCell: (l) => <VStack gap={0}><Text weight="semibold">{l.productName}</Text><Text type="supporting" size="sm">{l.sku}</Text></VStack> },
            { key: "lot", header: "Lô", width: pixel(130), renderCell: (l) => <VStack gap={0}><Text>{l.lotCode}</Text><Text type="supporting" size="sm">{`Nhập ${fmtDate(l.receivedAt)}`}</Text></VStack> },
            { key: "days", header: "HSD", width: pixel(130), renderCell: (l) => (l.status === "quarantine" ? <Dot variant="error" label="Cách ly" /> : <VStack gap={0}>{dayBadge(l.daysLeft)}<Text type="supporting" size="xsm">{l.expiresAt ? fmtDate(l.expiresAt) : ""}</Text></VStack>) },
            { key: "qty", header: "Còn", align: "end", width: pixel(90), renderCell: (l) => nf(l.qtyOnHandMilli / 1000) },
            { key: "loc", header: "Vị trí", width: pixel(120), renderCell: (l) => l.locationName },
            { key: "waste", header: "Đã hao", align: "end", width: pixel(80), renderCell: (l) => <Num tone={l.wastePctBp >= 500 ? "orange" : undefined}>{pctBp(l.wastePctBp)}</Num> },
            ...(costOk ? [{ key: "value", header: "Giá trị vốn", align: "end", width: pixel(110), renderCell: (l: any) => vnd(l.valueAtCost) }] as TableColumn<any>[] : []),
            { key: "sug", header: "Đề xuất", width: pixel(180), renderCell: (l) => <Dot variant={(SUGGEST[l.suggestion] ?? SUGGEST.sell_first).v} label={(SUGGEST[l.suggestion] ?? SUGGEST.sell_first).label} /> },
            { key: "act", header: "", width: pixel(110), renderCell: (l) => <Button size="sm" variant="ghost" label="Truy vết" onClick={() => navigate(`/inventory?trace=${encodeURIComponent(l.lotCode)}`)} /> },
          ]} />
        </>)}
    </VStack>
  );
}

const REASON_LABEL: Record<string, string> = { dap: "Dập", heo: "Héo", het_han: "Hết hạn", hao_can: "Hao cân", khac: "Khác" };

/** N17. Báo cáo hao hụt: tổng, theo lý do, theo ngày, top hàng và % so lượng nhập. */
export function WasteReport() {
  const [days, setDays] = useState("30");
  const [d, setD] = useState<any>(null), [err, setErr] = useState(false);
  useEffect(() => { setD(null); setErr(false); get("/stock/waste-report", { from: todayVN(-(Number(days) - 1)), to: todayVN() }, { silent: true }).then(setD).catch(() => setErr(true)); }, [days]);
  const max = Math.max(1, ...((d?.byDay ?? []) as any[]).map((x) => x.qtyMilli));
  return (
    <VStack gap={4}>
      <SegmentedControl label="Khoảng thời gian" value={days} onChange={setDays}><SegmentedControlItem value="7" label="7 ngày" /><SegmentedControlItem value="30" label="30 ngày" /><SegmentedControlItem value="90" label="90 ngày" /></SegmentedControl>
      {err ? <Banner status="error" title="Không tải được báo cáo hao hụt" container="section" collapsible={false} /> : !d ? <Skeleton height={160} index={0} /> : !d.byProduct.length ? <EmptyState title="Chưa có hao hụt trong kỳ" description="Hao hụt từ phiếu huỷ hàng và nhận chuyển kho thiếu sẽ hiện ở đây." /> : (<>
        <StatRow>
          <Stat label="Tổng hao hụt" value={nf(d.totalQtyMilli / 1000)} hint="đơn vị chính" tone="warning" />
          {d.totalValue != null ? <Stat label="Giá trị theo giá vốn" value={vnd(d.totalValue)} tone="error" /> : null}
          <Stat label="Số lý do" value={String(d.byReason.length)} />
        </StatRow>
        <Grid columns={{ minWidth: 320 }} gap={4}>
          <VStack gap={1}><Heading level={4}>Theo lý do</Heading>
            <Table<any> data={d.byReason} idKey="reason" density="compact" columns={[
              { key: "reason", header: "Lý do", width: proportional(2, { minWidth: 120 }), renderCell: (r) => REASON_LABEL[r.reason] ?? r.reason },
              { key: "qtyMilli", header: "Số lượng", align: "end", width: pixel(100), renderCell: (r) => nf(r.qtyMilli / 1000) },
              ...(d.totalValue != null ? [{ key: "value", header: "Giá trị", align: "end", width: pixel(110), renderCell: (r: any) => vnd(r.value) }] as TableColumn<any>[] : []),
            ]} /></VStack>
          <VStack gap={1}><Heading level={4}>Theo ngày</Heading>
            {(d.byDay as any[]).map((x) => <HStack key={x.day} gap={2} vAlign="center"><Text size="sm" type="supporting">{fmtDate(x.day)}</Text><div style={{ height: 10, borderRadius: 4, background: "var(--hm-warn, #e08a00)", width: `${Math.max(2, (x.qtyMilli / max) * 60)}%` }} /><Text size="sm">{nf(x.qtyMilli / 1000)}</Text></HStack>)}
          </VStack>
        </Grid>
        <VStack gap={1}><Heading level={4}>Hàng hao hụt nhiều nhất</Heading>
          <Table<any> data={d.byProduct} idKey="productId" density="compact" columns={[
            { key: "name", header: "Hàng", width: proportional(3, { minWidth: 160 }) },
            { key: "qtyMilli", header: "Hao hụt", align: "end", width: pixel(100), renderCell: (r) => nf(r.qtyMilli / 1000) },
            { key: "receivedMilli", header: "Nhập trong kỳ", align: "end", width: pixel(120), renderCell: (r) => nf(r.receivedMilli / 1000) },
            { key: "pct", header: "% so lượng nhập", align: "end", width: pixel(130), renderCell: (r) => (r.wastePctBp == null ? "—" : <Num tone={r.wastePctBp >= 500 ? "red" : undefined}>{pctBp(r.wastePctBp)}</Num>) },
            ...(d.totalValue != null ? [{ key: "value", header: "Giá trị", align: "end", width: pixel(110), renderCell: (r: any) => vnd(r.value) }] as TableColumn<any>[] : []),
          ]} /></VStack>
      </>)}
    </VStack>
  );
}

/** N15. Gộp nhiều phiếu kiểm kê nháp thành một: cùng một lô không cộng dồn, lấy số của phiếu lập sau. */
export function MergeCountDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [docs, setDocs] = useState<any[] | null>(null), [sel, setSel] = useState<string[]>([]), [busy, setBusy] = useState(false), [res, setRes] = useState<any>(null);
  useEffect(() => { get("/stock-docs", { type: "count", status: "draft", limit: 50 }, { silent: true }).then((r) => setDocs(items<any>(r).filter((x) => !x.mergedInto))).catch(() => setDocs([])); }, []);
  return (
    <Modal onClose={res ? onDone : onClose} width={560} title="Gộp phiếu kiểm kê" subtitle="Chỉ gộp được phiếu kiểm kê nháp chưa gộp"
      footer={res ? <Button variant="primary" label="Xong" onClick={onDone} /> : <><Button label="Bỏ qua" onClick={onClose} /><Button variant="primary" label={`Gộp ${sel.length} phiếu`} icon={<Icon icon={Merge} />} isLoading={busy} isDisabled={sel.length < 2} onClick={async () => {
        setBusy(true);
        try { setRes(await post("/stock-docs/merge-count", { ids: sel.map(Number) }, { silent: true })); } catch (e) { toast(e instanceof ApiError ? e.message : "Không gộp được", "error"); } finally { setBusy(false); }
      }} /></>}>
      {res ? (<>
        <Banner status="success" title={`Đã tạo phiếu ${res.code} từ ${res.merged.join(", ")}`} description={`${res.lines.length} dòng. Phiếu gốc giữ nguyên nhưng không ghi sổ được nữa.`} container="section" collapsible={false} />
        {res.conflicts.length ? <Banner status="warning" title={`${res.conflicts.length} lô được đếm ở nhiều phiếu với số khác nhau`} description="Hệ thống lấy số của phiếu lập sau cùng, không cộng dồn. Kiểm tra lại các lô này trước khi ghi sổ." container="section" collapsible={false} /> : null}
      </>) : docs === null ? <Skeleton height={100} index={0} /> : !docs.length ? <EmptyState isCompact title="Không có phiếu kiểm kê nháp" description="Tạo ít nhất hai phiếu kiểm kê nháp để gộp." /> : (
        <CheckboxList label="Phiếu kiểm kê nháp" value={sel} onChange={setSel} density="compact">
          {docs.map((x) => <CheckboxListItem key={x.id} value={String(x.id)} label={x.code} description={`${fmtDateTime(x.createdAt)}${x.lockLots ? " · khoá lô" : ""}`} />)}
        </CheckboxList>
      )}
    </Modal>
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

/** Sao chép phiếu (kiểm kê chụp lại số hệ thống lúc sao chép). */
export function CopyDocButton({ docId, onCopied }: { docId: number; onCopied: (id: number) => void }) {
  const [busy, setBusy] = useState(false);
  return <Button size="sm" label="Sao chép phiếu" icon={<Icon icon={Copy} />} isLoading={busy} onClick={async () => {
    setBusy(true);
    try { const r: any = await post(`/stock-docs/${docId}/copy`, {}, { silent: true }); toast(`Đã tạo phiếu ${r.code}${r.skipped?.length ? ` (bỏ ${r.skipped.length} dòng không còn hợp lệ)` : ""}`, "ok"); onCopied(r.id); } catch (e) { toast(e instanceof ApiError ? e.message : "Không sao chép được", "error"); } finally { setBusy(false); }
  }} />;
}

/** N17. Ảnh chứng từ phiếu huỷ: tải lên (chụp bằng điện thoại), xem, xoá khi chưa ghi sổ. */
export function AttachmentsPanel({ docId, editable, attachments, onChanged }: { docId: number; editable: boolean; attachments: any[]; onChanged: () => void }) {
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
          {attachments.map((a) => (
            <VStack key={a.id} gap={1} hAlign="center">
              <a href={`/api/v1/stock-docs/${docId}/attachments/${a.id}`} target="_blank" rel="noreferrer"><img src={`/api/v1/stock-docs/${docId}/attachments/${a.id}`} alt="Ảnh chứng từ" width={96} height={96} style={{ objectFit: "cover", borderRadius: 8 }} /></a>
              {editable ? <Button size="sm" variant="ghost" isIconOnly label="Xoá ảnh" icon={<Icon icon={Trash2} />} onClick={async () => { try { await del(`/stock-docs/${docId}/attachments/${a.id}`, undefined, { silent: true }); onChanged(); } catch (e) { toast(e instanceof ApiError ? e.message : "Không xoá được", "error"); } }} /> : null}
            </VStack>
          ))}
        </HStack>
      ) : <Text type="supporting">Chưa có ảnh. Huỷ giá trị từ 500.000 ₫ hoặc huỷ lô cách ly bắt buộc có ảnh trước khi ghi sổ.</Text>}
    </VStack>
  );
}
