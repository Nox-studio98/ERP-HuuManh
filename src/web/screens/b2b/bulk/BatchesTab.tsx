import { useEffect, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { get, post } from "../../../api";
import { useAsync } from "../../../components/ui";
import { usePagedList } from "../../../components/list";
import { toast } from "../../../components/toast";
import { fmtDateTime, money } from "../../../format";
import { useCan } from "../../../store";
import { navigate } from "../../../router";
import { ymd } from "../kit";
import { StatusBadge, Tien, FormDialog, Gate, HStack, VStack, useNarrow } from "../../donsi/kit";
import { ReasonDialog } from "./AxParts";
import { SkeletonRows } from "../../../components/skeleton";

const SOURCE: Record<string, string> = { sheet: "Bảng Excel", image: "Ảnh bảng", chat: "Tin nhắn" };
const STATUS: Record<string, string> = { created: "Đã tạo", pending_approval: "Chờ duyệt hạn mức", cancelled: "Đã huỷ" };
const tone = (s: string) => (s === "created" ? "success" : s === "pending_approval" ? "warning" : "error") as "success" | "warning" | "error";

export interface BatchesTabProps {
  /** chỉ xem lô của một khách (bỏ trống = tất cả khách) */
  customerId?: number;
  /** mã lô mở sẵn */
  openId?: string;
  /** đóng hộp chi tiết lô: khung bỏ mã lô đang mở (để đổi bộ lọc không mở lại) */
  onDetailClosed?: () => void;
}

/** Thẻ "Lô đã nhập": danh sách lô nhiều chi nhánh, chi tiết lô, huỷ cả lô. */
export default function BatchesTab({ customerId, openId, onDetailClosed }: BatchesTabProps) {
  const can = useCan();
  const nho = useNarrow();
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState<string | null>(openId ?? null);
  useEffect(() => { if (openId) setSel(openId); }, [openId]);
  const list = usePagedList<any>("/bulk-import/batches", { customerId, status, limit: 50 }, [customerId, status]);
  const stBadge = (b: any) => (
    <HStack gap={1} wrap="wrap" align="center">
      <Badge variant={tone(b.status)} label={STATUS[b.status] ?? b.status} />
      {b.shippedCount > 0 && b.status !== "cancelled" && <Badge variant="info" label={`${b.doneCount}/${b.orderCount} đã giao`} />}
    </HStack>
  );
  const cols = [
    { key: "id", header: "Mã lô", width: pixel(130), renderCell: (b: any) => <Button label={b.id} variant="ghost" size="sm" onClick={() => setSel(b.id)} /> },
    { key: "status", header: "Trạng thái", width: proportional(2, { minWidth: 170 }), renderCell: stBadge },
    { key: "deliveryDate", header: "Ngày giao", width: pixel(100), renderCell: (b: any) => <Text>{ymd(b.deliveryDate)}</Text> },
    { key: "customerName", header: "Khách", width: proportional(2, { minWidth: 120 }) },
    { key: "source", header: "Nguồn", width: pixel(100), renderCell: (b: any) => <Text>{SOURCE[b.source] ?? b.source}</Text> },
    { key: "orderCount", header: "Số đơn", align: "end", width: pixel(100), renderCell: (b: any) => <Text hasTabularNumbers justify="end" display="block">{b.orderCount}{b.cancelledCount > 0 && b.status !== "cancelled" ? ` (${b.cancelledCount} huỷ)` : ""}</Text> },
    { key: "total", header: "Tổng", align: "end", width: pixel(120), renderCell: (b: any) => <Tien v={money(b.total)} /> },
    { key: "createdAt", header: "Tạo lúc", width: pixel(140), renderCell: (b: any) => <Text size="sm">{fmtDateTime(b.createdAt)}</Text> },
  ];
  return (
    <VStack gap={3}>
      <HStack gap={2} align="end" wrap="wrap">
        <Selector label="Trạng thái" value={status} onChange={setStatus} width={220} options={[{ value: "", label: "Tất cả trạng thái" }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))]} />
        {status && <Button label="Bỏ lọc" variant="ghost" size="sm" onClick={() => setStatus("")} />}
      </HStack>
      <Gate loading={list.loading} error={list.error} onRetry={list.reload} empty={!list.rows.length} emptyTitle="Chưa có lô đơn nào" emptyHint="Lô tạo từ bảng nhiều chi nhánh (dán Excel, ảnh bảng) sẽ hiện ở đây.">
        {nho ? (
          <VStack gap={2} data-testid="batch-cards">
            {list.rows.map((b) => (
              <Card key={b.id} padding={3} onClick={() => setSel(b.id)}>
                <VStack gap={1}>
                  <HStack justify="between" align="center"><Text weight="semibold">{b.id}</Text>{stBadge(b)}</HStack>
                  <Text type="supporting" size="xsm">{b.customerName} · giao {ymd(b.deliveryDate)} · {SOURCE[b.source] ?? b.source}</Text>
                  <HStack justify="between"><Text size="sm">{b.orderCount} đơn</Text><Text size="sm" hasTabularNumbers>{money(b.total)}</Text></HStack>
                </VStack>
              </Card>
            ))}
          </VStack>
        ) : <Table data={list.rows} columns={cols as any} idKey="id" density="compact" hasHover />}
        <HStack justify="between" align="center">
          <Text type="supporting" size="xsm">Đang hiển thị {list.rows.length} lô</Text>
          {list.hasMore && <Button label="Tải thêm" size="sm" isLoading={list.loadingMore} onClick={list.loadMore} />}
        </HStack>
      </Gate>
      {sel != null && <BatchDetail id={sel} canWrite={can("b2b.write")} onClose={() => { setSel(null); onDetailClosed?.(); }} onChanged={list.reload} />}
    </VStack>
  );
}

function BatchDetail({ id, canWrite, onClose, onChanged }: { id: string; canWrite: boolean; onClose: () => void; onChanged: () => void }) {
  const a = useAsync(() => get<any>(`/bulk-import/batches/${id}`), [id]);
  const [cancel, setCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const b = a.data;
  const approved = b?.approvalStatus === "approved";
  const confirm = async () => {
    setBusy(true);
    try { await post(`/bulk-import/batches/${id}/confirm`, {}); toast("Đã giữ hàng cả lô", "ok"); a.reload(); onChanged(); } catch { /* đã báo lỗi */ } finally { setBusy(false); }
  };
  const row = (k: string, v: React.ReactNode) => <HStack justify="between" gap={3}><Text type="supporting">{k}</Text><Text weight="semibold">{v}</Text></HStack>;
  return (
    <>
      <FormDialog title={`Lô ${id}`} onClose={onClose} width={560} tall
        footer={<HStack gap={2} justify="between" wrap="wrap">
          <HStack gap={2} wrap="wrap">
            {b && canWrite && b.status === "pending_approval" && <Button label="Giữ hàng cả lô" variant="primary" isDisabled={!approved} isLoading={busy} onClick={confirm} />}
            {b && canWrite && b.status !== "cancelled" && <Button label="Huỷ cả lô" variant="destructive" onClick={() => setCancel(true)} />}
          </HStack>
          <Button label="Đóng" variant="ghost" onClick={onClose} />
        </HStack>}>
        {!b ? <SkeletonRows rows={5} height={40} /> : (
          <VStack gap={3}>
            <HStack gap={1} wrap="wrap"><Badge variant={tone(b.status)} label={STATUS[b.status] ?? b.status} /><Badge variant="neutral" label={SOURCE[b.source] ?? b.source} /></HStack>
            <VStack gap={1}>
              {row("Khách", b.customerName)}
              {row("Ngày giao", ymd(b.deliveryDate))}
              {row("Tổng lô", money(b.status === "cancelled" ? b.total : b.liveTotal))}
              {row("Tạo bởi", `${b.createdByName ?? "—"} · ${fmtDateTime(b.createdAt)}`)}
            </VStack>
            {b.status === "pending_approval" && (
              <Banner status="info" title={approved
                ? "Chủ cửa hàng đã duyệt vượt hạn mức. Bấm “Giữ hàng cả lô” để giữ hàng các đơn."
                : b.approvalStatus === "rejected" ? "Chủ cửa hàng đã từ chối duyệt hạn mức — huỷ lô hoặc giảm hàng." : `Đang chờ chủ cửa hàng duyệt vượt hạn mức (yêu cầu #${b.approvalId}).`} />
            )}
            <VStack gap={2} data-testid="batch-orders">
              {b.orders.map((o: any) => (
                <Card key={o.id} padding={3}>
                  <HStack justify="between" align="center" gap={3} wrap="wrap">
                    <VStack gap={0}>
                      <Button label={o.code} variant="ghost" size="sm" onClick={() => navigate(`/b2b-orders/${o.id}`)} />
                      <Text type="supporting" size="xsm">{o.addressLabel ?? "—"} · {o.lineCount} mặt hàng</Text>
                    </VStack>
                    <HStack gap={2} align="center"><StatusBadge status={o.status} /><Text hasTabularNumbers>{money(o.total)}</Text></HStack>
                  </HStack>
                </Card>
              ))}
            </VStack>
          </VStack>
        )}
      </FormDialog>
      {cancel && b && (
        <ReasonDialog title={`Huỷ cả lô ${id}`} confirm="Huỷ cả lô" danger onClose={() => setCancel(false)}
          onSubmit={async (reason) => { await post(`/bulk-import/batches/${id}/cancel`, { reason }); toast("Đã huỷ cả lô", "ok"); setCancel(false); a.reload(); onChanged(); }}>
          <Text>Huỷ {b.orders.filter((o: any) => o.status !== "cancelled").length} đơn chưa giao trong lô, nhả hàng đã giữ. Không huỷ được nếu có đơn đang giao hoặc đã giao.</Text>
        </ReasonDialog>
      )}
    </>
  );
}
