import "./bulk-sheet.css";
import { useState } from "react";
import { get, post } from "../../../api";
import { Badge, Banner, Button, DataTable, EmptyState, Spinner, useAsync } from "../../../components/ui";
import { DetailPanel, FilterBar, FilterSelect, SplitLayout, usePagedList } from "../../../components/list";
import { toast } from "../../../components/toast";
import { ORDER_STATUS, fmtDateTime, money } from "../../../format";
import { useCan } from "../../../store";
import { Lnk, ReasonSheet, orderTone, ymd } from "../kit";

const SOURCE: Record<string, string> = { sheet: "Bảng Excel", image: "Ảnh bảng", chat: "Tin nhắn" };
const STATUS: Record<string, string> = { created: "Đã tạo", pending_approval: "Chờ duyệt hạn mức", cancelled: "Đã huỷ" };
const tone = (s: string) => (s === "created" ? "ok" : s === "pending_approval" ? "warn" : "danger") as "ok" | "warn" | "danger";

export interface BatchesTabProps {
  /** chỉ xem lô của một khách (bỏ trống = tất cả khách) */
  customerId?: number;
  /** mã lô mở sẵn */
  openId?: string;
}

/** Thẻ "Lô đã nhập": danh sách lô nhiều chi nhánh, chi tiết lô, huỷ cả lô. */
export default function BatchesTab({ customerId, openId }: BatchesTabProps) {
  const can = useCan();
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState<string | null>(openId ?? null);
  const list = usePagedList<any>("/bulk-import/batches", { customerId, status, limit: 50 }, [customerId, status]);
  const open = (id: string | null) => setSel(id);
  return (
    <div className="stack">
      <FilterBar dirty={!!status} onReset={() => setStatus("")}>
        <FilterSelect label="Trạng thái" value={status} onChange={setStatus} options={Object.entries(STATUS).map(([v, label]) => ({ v, label }))} />
      </FilterBar>
      <SplitLayout open={sel != null} panel={sel != null ? <BatchDetail id={sel} canWrite={can("b2b.write")} onClose={() => open(null)} onChanged={list.reload} /> : null}>
        {list.loading ? <Spinner /> : (
          <DataTable rows={list.rows} rowKey={(b) => b.id} onRowClick={(b) => open(b.id)} selectedKey={sel} hasMore={list.hasMore} loadingMore={list.loadingMore} onLoadMore={list.loadMore}
            footer={`Đang hiển thị ${list.rows.length} lô`}
            emptyState={<EmptyState title="Chưa có lô đơn nào" hint="Lô tạo từ bảng nhiều chi nhánh (dán Excel, ảnh bảng) sẽ hiện ở đây." />}
            cols={[
              { key: "id", label: "Mã lô", title: true, sort: (b) => b.id, render: (b) => <b className="nw">{b.id}</b> },
              { key: "st", label: "Trạng thái", sort: (b) => b.status, render: (b) => <span className="row wrap" style={{ gap: 4 }}><Badge tone={tone(b.status)}>{STATUS[b.status] ?? b.status}</Badge>{b.shippedCount > 0 && b.status !== "cancelled" && <Badge tone="info">{b.doneCount}/{b.orderCount} đã giao</Badge>}</span> },
              { key: "d", label: "Ngày giao", sort: (b) => b.deliveryDate, render: (b) => ymd(b.deliveryDate) },
              { key: "c", label: "Khách", hideBelow: 1600, sort: (b) => b.customerName, render: (b) => b.customerName },
              { key: "s", label: "Nguồn", hideBelow: 1280, render: (b) => SOURCE[b.source] ?? b.source },
              { key: "n", label: "Số đơn", num: true, sort: (b) => b.orderCount, render: (b) => <>{b.orderCount}{b.cancelledCount > 0 && b.status !== "cancelled" && <span className="muted small"> ({b.cancelledCount} huỷ)</span>}</> },
              { key: "t", label: "Tổng", num: true, sort: (b) => b.total, render: (b) => <span className="money">{money(b.total)}</span> },
              { key: "cr", label: "Tạo lúc", hideBelow: 1440, sort: (b) => b.createdAt, render: (b) => fmtDateTime(b.createdAt) },
            ]} />
        )}
      </SplitLayout>
    </div>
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
  return (
    <DetailPanel title={`Lô ${id}`} onClose={onClose}>
      {!b ? <Spinner /> : (
        <div className="stack">
          <div className="row wrap" style={{ gap: 6 }}><Badge tone={tone(b.status)}>{STATUS[b.status] ?? b.status}</Badge><Badge>{SOURCE[b.source] ?? b.source}</Badge></div>
          <div className="stack" style={{ gap: 2 }}>
            <div className="row between"><span className="muted">Khách</span><b>{b.customerName}</b></div>
            <div className="row between"><span className="muted">Ngày giao</span><b>{ymd(b.deliveryDate)}</b></div>
            <div className="row between"><span className="muted">Tổng lô</span><b className="money">{money(b.status === "cancelled" ? b.total : b.liveTotal)}</b></div>
            <div className="row between"><span className="muted">Tạo bởi</span><span>{b.createdByName ?? "—"} · {fmtDateTime(b.createdAt)}</span></div>
          </div>
          {b.status === "pending_approval" && (
            <Banner tone="info">{approved
              ? "Chủ cửa hàng đã duyệt vượt hạn mức. Bấm “Giữ hàng cả lô” để giữ hàng các đơn."
              : b.approvalStatus === "rejected" ? "Chủ cửa hàng đã từ chối duyệt hạn mức — huỷ lô hoặc giảm hàng." : `Đang chờ chủ cửa hàng duyệt vượt hạn mức (yêu cầu #${b.approvalId}).`}</Banner>
          )}
          <div className="bs-detail-orders">
            {b.orders.map((o: any) => (
              <div key={o.id}>
                <span><Lnk to={`/b2b-orders/${o.id}`}><b>{o.code}</b></Lnk><span className="muted small" style={{ display: "block" }}>{o.addressLabel ?? "—"} · {o.lineCount} mặt hàng</span></span>
                <span className="row" style={{ gap: 8 }}><Badge tone={orderTone(o.status)}>{ORDER_STATUS[o.status] ?? o.status}</Badge><span className="num">{money(o.total)}</span></span>
              </div>
            ))}
          </div>
          {canWrite && b.status !== "cancelled" && (
            <div className="row wrap">
              {b.status === "pending_approval" && <Button disabled={!approved} loading={busy} onClick={confirm}>Giữ hàng cả lô</Button>}
              <Button variant="danger" onClick={() => setCancel(true)}>Huỷ cả lô</Button>
            </div>
          )}
          {cancel && (
            <ReasonSheet title={`Huỷ cả lô ${id}`} confirm="Huỷ cả lô" danger onClose={() => setCancel(false)}
              onSubmit={async (reason) => { await post(`/bulk-import/batches/${id}/cancel`, { reason }); toast("Đã huỷ cả lô", "ok"); setCancel(false); a.reload(); onChanged(); }}>
              <p style={{ margin: 0 }}>Huỷ {b.orders.filter((o: any) => o.status !== "cancelled").length} đơn chưa giao trong lô, nhả hàng đã giữ. Không huỷ được nếu có đơn đang giao hoặc đã giao.</p>
            </ReasonSheet>
          )}
        </div>
      )}
    </DetailPanel>
  );
}
