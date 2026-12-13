// Tạo đơn từ nguồn có sẵn: báo giá (so giá báo với giá hiện tại, điền SL thiếu) · sao chép đơn gần đây · mẫu đơn lặp.
import { useState } from "react";
import { pixel, proportional } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { get, items } from "../../api";
import { fmtDay, num } from "../../format";
import { navigate } from "../../router";
import { useAsync } from "../../components/ui";
import { linesFor, productsByIds, type GridLine } from "../b2b/OrderLines";
import { qtyU } from "../b2b/kit";
import { BangDT, FormDialog, HStack, Tien, VStack, vnd } from "./kit";
import { QuoteBadge } from "./Quotes";

const WD = ["", "T2", "T3", "T4", "T5", "T6", "T7", "CN"];

export default function Nguon({ customerId, onClose, onApply }: { customerId: string; onClose: () => void; onApply: (lines: GridLine[], extra: { quoteId?: number; note?: string }) => void }) {
  const [n, setN] = useState("bg");
  const [bg, setBg] = useState<number | null>(null);
  const [lap, setLap] = useState<number | null>(null);
  const [qtys, setQtys] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const cd = useAsync(() => (customerId ? get(`/customers/${customerId}`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [customerId]);
  const quotes = useAsync(() => (customerId ? get("/quotes", { customerId, limit: 20 }, { silent: true }).then((r: any) => (r.items as any[]).filter((x) => ["draft", "sent", "expired"].includes(x.status))).catch(() => [] as any[]) : Promise.resolve([] as any[])), [customerId]);
  const recent = useAsync(() => (customerId ? get("/orders", { customerId, kind: "sale", limit: 10 }, { silent: true }).then((r: any) => (r.items as any[]).filter((x) => x.status !== "draft" && x.status !== "cancelled")).catch(() => [] as any[]) : Promise.resolve([] as any[])), [customerId]);
  const recur = useAsync(() => get("/b2b/recurring", undefined, { silent: true }).then((r) => items<any>(r).filter((x) => String(x.customerId) === customerId)).catch(() => [] as any[]), [customerId]);
  const qd = useAsync(() => (bg ? get(`/quotes/${bg}`, undefined, { silent: true }) : Promise.resolve(null)), [bg]);
  const q: any = qd.data;
  // giá hiện tại của cả báo giá: một lệnh báo giá nhiều hàng
  const cur = useAsync(async () => {
    const m: Record<number, number | null> = {};
    if (!q) return m;
    const gs = await linesFor(q.lines.map((l: any) => ({ id: l.productId, name: l.productName, baseUnit: l.unit })), { groupId: (cd.data as any)?.customerGroupId, customerId: Number(customerId) });
    for (const g of gs) m[g.product.id] = g.listPrice;
    return m;
  }, [q?.id, cd.data]);
  const het = q?.status === "expired";
  const thieu = q ? q.lines.filter((l: any) => l.qty == null && !(qtys[l.productId] > 0)).length : 0;

  const ap = async () => {
    setBusy(true);
    try {
      const cg = { groupId: (cd.data as any)?.customerGroupId, customerId: Number(customerId) };
      // 2 lệnh cho cả nguồn (thông tin hàng + báo giá nhiều hàng), không lặp theo từng dòng
      const lay = async (ls: any[], init: (l: any) => { qty?: number; unit?: string; vat?: number }) => {
        const pm = await productsByIds(ls.map((l) => l.productId));
        return linesFor(ls.map((l) => pm.get(l.productId) ?? { id: l.productId, name: l.productName, baseUnit: l.unit }), cg, ls.map(init));
      };
      if (n === "bg" && q) {
        const gs = await lay(q.lines, (l) => ({ qty: l.qty ?? qtys[l.productId] ?? 0, unit: l.unit, vat: l.vatRateBp }));
        onApply(gs.map((g, i): GridLine => ({ ...g, unitPrice: q.lines[i].unitPrice })), { quoteId: q.id });
      } else if (n === "lap") {
        const t = (recur.data ?? []).find((x: any) => x.id === lap);
        const ls: any[] = t?.lines ?? [];
        onApply(await lay(ls, (l) => ({ qty: l.qty, unit: l.unit, ...(l.vatRateBp != null ? { vat: l.vatRateBp } : {}) })), { note: "Từ mẫu đơn lặp" });
      }
      onClose();
    } finally { setBusy(false); }
  };
  const copyOrder = async (orderId: number) => {
    setBusy(true);
    try {
      const o: any = await get(`/orders/${orderId}`, undefined, { silent: true });
      const ls: any[] = o?.lines ?? [];
      if (!ls.length) return;
      const cg = { groupId: (cd.data as any)?.customerGroupId, customerId: Number(customerId) };
      const pm = await productsByIds(ls.map((l) => l.productId));
      const gs = await linesFor(
        ls.map((l) => pm.get(l.productId) ?? { id: l.productId, name: l.productName, baseUnit: l.unit }),
        cg,
        ls.map((l) => {
          const p = pm.get(l.productId);
          const f = !p || l.unit === p.baseUnit ? 1000 : p.units?.find((u: any) => u.unit === l.unit)?.factorMilli ?? 1000;
          const raw = (l.qtyMilli ?? 0) / f;
          const qty = (p as any)?.sellByWeight ? Math.round(raw * 1000) / 1000 : Math.max(1, Math.round(raw));
          return { qty, unit: l.unit };
        }),
      );
      onApply(gs, {});
      onClose();
    } finally { setBusy(false); }
  };
  const cols = [
    { key: "n", header: "Hàng", width: proportional(2, { minWidth: 130 }), renderCell: (l: any) => <Text>{l.productName}</Text> },
    { key: "gb", header: "Giá báo", align: "end", width: pixel(100), renderCell: (l: any) => <Tien v={vnd(l.unitPrice)} /> },
    { key: "gh", header: "Giá hiện tại", align: "end", width: pixel(100), renderCell: (l: any) => <Tien v={cur.data?.[l.productId] != null ? vnd(cur.data[l.productId]!) : "—"} /> },
    { key: "c", header: "Chênh", width: pixel(110), renderCell: (l: any) => { const h = cur.data?.[l.productId]; return h == null ? <Text>—</Text> : h === l.unitPrice ? <Badge variant="neutral" label="Như cũ" /> : <Badge variant={h > l.unitPrice ? "warning" : "success"} label={`${h > l.unitPrice ? "+" : ""}${vnd(h - l.unitPrice)}`} />; } },
    { key: "sl", header: "Số lượng", align: "end", width: pixel(140), renderCell: (l: any) => l.qty != null ? <Text hasTabularNumbers>{qtyU(l.qty, l.unit)}</Text> : <NumberInput label={`SL ${l.productName}`} isLabelHidden size="sm" hasClear formatValue={num} value={qtys[l.productId] || undefined} min={0} step={0.5} onChange={(v: number | null) => setQtys({ ...qtys, [l.productId]: v || 0 })} width={110} status={!(qtys[l.productId] > 0) ? { type: "error" } : undefined} /> },
  ];
  const ok = n === "bg" ? !!q && !het && thieu === 0 : n === "lap" ? !!lap : false;
  const footer = (
    <HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} />{n !== "cp" ? <Button label="Dùng nguồn này" variant="primary" isLoading={busy} isDisabled={!ok || busy} onClick={ap} /> : null}</HStack>
  );
  return (
    <FormDialog title="Tạo đơn từ nguồn có sẵn" subtitle={(cd.data as any)?.name} onClose={onClose} footer={footer} width={760} tall>
      {!customerId ? <Banner status="info" title="Chọn khách trước" description="Nguồn đơn lấy theo khách đang chọn ở màn tạo đơn." /> : (
        <VStack gap={3}>
          <SegmentedControl label="Nguồn đơn" value={n} onChange={setN} size="sm">
            <SegmentedControlItem value="bg" label="Từ báo giá" /><SegmentedControlItem value="cp" label="Sao chép đơn" /><SegmentedControlItem value="lap" label="Từ đơn lặp" />
          </SegmentedControl>
          {n === "bg" && (
            <VStack gap={3}>
              {(quotes.data ?? []).length === 0 ? <Banner status="info" title="Khách chưa có báo giá còn hiệu lực" description="Tạo báo giá mới ở màn Báo giá." endContent={<Button label="Mở Báo giá" size="sm" onClick={() => navigate(`/quotes?customerId=${customerId}`)} />} /> : (
                <VStack gap={2}>{(quotes.data ?? []).map((x: any) => (
                  <SelectableCard key={x.id} label={x.code} isSelected={bg === x.id} onChange={() => { setBg(x.id); setQtys({}); }}>
                    <HStack justify="between" align="center" wrap="wrap" gap={2}><VStack gap={0}><Text weight="semibold">{x.code}</Text><Text type="supporting" size="xsm">hạn {fmtDay(x.validUntil)} · {vnd(x.total ?? x.subtotal)}</Text></VStack><QuoteBadge s={x.status} /></HStack>
                  </SelectableCard>))}</VStack>
              )}
              {het ? <Banner status="warning" title="Báo giá đã hết hạn" description="Không dùng được. Nhờ chủ hoặc quản lý gia hạn ở màn Báo giá." /> : null}
              {q && !het ? (<>
                {thieu > 0 ? <Banner status="info" title={`${thieu} dòng chưa có số lượng`} description="Báo giá chỉ ghi giá. Điền số lượng để dùng." /> : null}
                <BangDT data={q.lines} columns={cols} idKey="id" />
                <Text type="supporting" size="xsm">Đơn giữ giá báo; cột giá hiện tại chỉ để tham khảo.</Text>
              </>) : null}
            </VStack>
          )}
          {n === "cp" && (
            <VStack gap={2}>
              {(recent.data ?? []).length === 0 ? <Text type="supporting">Khách chưa có đơn nào.</Text> : (recent.data ?? []).map((d: any) => (
                <SelectableCard key={d.id} label={d.code} isSelected={false} onChange={() => { if (!busy) void copyOrder(d.id); }}>
                  <HStack justify="between" wrap="wrap" gap={2}><VStack gap={0}><Text weight="semibold">{d.code}{d.addressLabel ? ` · ${d.addressLabel}` : ""}</Text><Text type="supporting" size="xsm">{fmtDay(d.createdAt)} · giá lấy lại theo bảng giá hiện tại</Text></VStack><Text hasTabularNumbers>{vnd(d.total)}</Text></HStack>
                </SelectableCard>))}
              <Text type="supporting" size="xsm">Bấm một đơn để nạp vào giỏ: số lượng giữ nguyên, giá lấy lại theo bảng giá hiện tại.</Text>
            </VStack>
          )}
          {n === "lap" && (
            <VStack gap={2}>
              {(recur.data ?? []).length === 0 ? <Text type="supporting">Khách chưa có mẫu đơn lặp.</Text> : (recur.data ?? []).map((t: any) => (
                <SelectableCard key={t.id} label={`Mẫu ${t.id}`} isSelected={lap === t.id} onChange={() => setLap(t.id)}>
                  <VStack gap={0}><Text weight="semibold">{t.weekdays.map((w: number) => WD[w]).join(", ")} · {t.lines.length} dòng</Text><Text type="supporting" size="xsm" maxLines={2}>{t.lines.map((l: any) => `${l.productName ?? ""} ${qtyU(l.qty, l.unit)}`).join(" · ")}</Text></VStack>
                </SelectableCard>))}
            </VStack>
          )}
        </VStack>
      )}
    </FormDialog>
  );
}
