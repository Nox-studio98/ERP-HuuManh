// Xem trước đơn lặp N ngày tới (Astryx): đơn sẽ sinh, dự báo thiếu hàng theo tồn khả dụng, bỏ qua / bỏ bỏ qua từng ngày.
import { useState } from "react";
import { pixel, proportional } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { TextInput } from "@astryxdesign/core/TextInput";
import { del, get, post } from "../../api";
import { fmtDay } from "../../format";
import { toast } from "../../components/toast";
import { useAsync } from "../../components/ui";
import { qtyU } from "../b2b/kit";
import { BangDT, FormDialog, Gate, HStack, Kpi, KpiRow, VStack } from "./kit";

const THU = ["", "T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const mil = (m: number, unit: string) => qtyU(Math.round(m) / 1000, unit);

export default function RecurringPreview({ recurringId, title, onClose, onChanged }: { recurringId?: number; title?: string; onClose: () => void; onChanged?: () => void }) {
  const [days, setDays] = useState("7");
  const pv = useAsync(() => get(`/b2b/recurring/preview`, { days: Number(days), recurringId }), [days, recurringId]);
  const [skip, setSkip] = useState<any | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const data: any = pv.data;
  const runs: any[] = (data?.runs ?? []).map((r: any) => ({ ...r, id: `${r.recurringId}|${r.date}` }));
  const doSkip = async () => {
    setBusy(true);
    try { await post(`/b2b/recurring/${skip.recurringId}/skips`, { date: skip.date, reason: reason.trim() || undefined }); toast(`Đã bỏ qua ${fmtDay(skip.date)}`, "ok"); setSkip(null); setReason(""); pv.reload(); onChanged?.(); } catch { /* đã báo */ } finally { setBusy(false); }
  };
  const undo = async (r: any) => {
    setBusy(true);
    try { await del(`/b2b/recurring/${r.recurringId}/skips/${r.date}`); toast(`Đã bỏ đánh dấu bỏ qua ${fmtDay(r.date)}`, "ok"); pv.reload(); onChanged?.(); } catch { /* đã báo */ } finally { setBusy(false); }
  };
  const tinhTrang = (r: any) => r.skipped ? <Badge variant="neutral" label={r.skipReason ? `Bỏ qua · ${r.skipReason}` : "Bỏ qua"} />
    : r.generated ? <Badge variant="success" label={`Đã có đơn ${r.orderCode}`} />
    : r.shortCount > 0 ? <Badge variant="error" label={`Thiếu ${r.shortCount} mặt hàng`} /> : <Badge variant="info" label="Sẽ sinh, đủ hàng" />;
  const hang = (r: any) => r.lines.map((l: any) => `${l.productName ?? "#" + l.productId} ${qtyU(l.qty, l.unit)}${l.shortMilli > 0 ? ` (thiếu ${mil(l.shortMilli, l.unit)})` : ""}`).join(" · ");
  const cols = [
    { key: "date", header: "Ngày giao", width: pixel(120), renderCell: (r: any) => <Text weight="semibold">{THU[r.weekday]} {fmtDay(r.date)}</Text> },
    { key: "customerName", header: "Khách / Chi nhánh", width: proportional(2, { minWidth: 140 }), renderCell: (r: any) => <VStack gap={0}><Text maxLines={1}>{r.customerName}</Text><Text type="supporting" size="xsm" maxLines={1}>{r.addressLabel ?? ""}</Text></VStack> },
    { key: "lines", header: "Hàng", width: proportional(3, { minWidth: 200 }), renderCell: (r: any) => <Text size="sm" type={r.shortCount ? "body" : "supporting"} maxLines={3}>{hang(r)}</Text> },
    { key: "tt", header: "Tình trạng", width: pixel(210), renderCell: tinhTrang },
    { key: "act", header: "", width: pixel(130), renderCell: (r: any) => r.generated ? null : r.skipped ? <Button label="Bỏ đánh dấu" size="sm" isDisabled={busy} onClick={() => undo(r)} /> : <Button label="Bỏ qua ngày này" size="sm" isDisabled={busy} onClick={() => { setSkip(r); setReason(""); }} /> },
  ];
  return (
    <>
      <FormDialog title="Xem trước đơn lặp" subtitle={title ?? "Các đơn sẽ tự sinh trong những ngày tới"} onClose={onClose} width={1000} tall
        footer={<HStack justify="end"><Button label="Đóng" variant="primary" onClick={onClose} /></HStack>}>
        <VStack gap={3} data-testid="recurring-preview">
          <SegmentedControl label="Số ngày" value={days} onChange={setDays} size="sm">
            <SegmentedControlItem value="3" label="3 ngày" /><SegmentedControlItem value="7" label="7 ngày" /><SegmentedControlItem value="14" label="14 ngày" /><SegmentedControlItem value="30" label="30 ngày" />
          </SegmentedControl>
          {data && <KpiRow min={150}>
            <Kpi nhan="Đơn sẽ sinh" gia={String(runs.filter((r) => !r.skipped && !r.generated).length)} />
            <Kpi nhan="Đã bỏ qua" gia={String(runs.filter((r) => r.skipped).length)} />
            <Kpi nhan="Dòng thiếu hàng" gia={String(data.shortTotal)} ghi="theo tồn khả dụng, chưa tính hàng về" />
          </KpiRow>}
          {data?.shortTotal > 0 && <Banner status="warning" title="Có ngày thiếu hàng" description="Dự báo theo tồn khả dụng hiện tại (tồn trừ phần đã giữ), đơn trước trừ vào đơn sau. Đặt thêm hàng từ nhà cung cấp hoặc bỏ qua ngày đó." />}
          <Gate loading={pv.loading} error={!!pv.err && !data} onRetry={pv.reload} empty={!runs.length} emptyTitle="Không có đơn lặp nào trong khoảng này" emptyHint="Mẫu đang tắt hoặc không rơi vào các thứ đã chọn.">
            <BangDT data={runs} columns={cols} idKey="id" />
          </Gate>
        </VStack>
      </FormDialog>
      {skip && (
        <FormDialog title="Bỏ qua một ngày" subtitle={`${skip.customerName} · ${THU[skip.weekday]} ${fmtDay(skip.date)}`} onClose={() => setSkip(null)} width={460}
          footer={<HStack gap={2} justify="end"><Button label="Huỷ" variant="ghost" onClick={() => setSkip(null)} /><Button label="Bỏ qua ngày này" variant="primary" isLoading={busy} onClick={doSkip} /></HStack>}>
          <VStack gap={2}>
            <TextInput label="Lý do (không bắt buộc)" value={reason} onChange={setReason} placeholder="Nghỉ lễ, khách báo không lấy…" />
            <Text type="supporting" size="xsm">Hệ thống không sinh đơn cho ngày này; các ngày khác vẫn chạy bình thường.</Text>
          </VStack>
        </FormDialog>
      )}
    </>
  );
}
