import "./bulk-sheet.css";
import { useState } from "react";
import { api, get, put } from "../../../api";
import { Badge, Button, Card, DataTable, EmptyState, Spinner, useAsync } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { fmtDateTime } from "../../../format";
import { useCan } from "../../../store";

export interface ColumnMapTabProps {
  customerId: number;
  /** tên khách để hiển thị tiêu đề (tuỳ chọn) */
  customerName?: string;
}

/**
 * Thẻ "Mẫu bảng khách" — phần ghép cột ↔ chi nhánh: xem / sửa bảng nhớ của khách (customer_column_map).
 * (Phần vạch toạ độ cột cho ảnh bảng làm sau.)
 */
export default function ColumnMapTab({ customerId, customerName }: ColumnMapTabProps) {
  const can = useCan();
  const a = useAsync(() => get<any>("/bulk-import/column-map", { customerId }), [customerId]);
  const [busy, setBusy] = useState<string | null>(null);
  const write = can("b2b.write");
  const save = async (column: string, addressId: number | null) => {
    setBusy(column);
    try { await put("/bulk-import/column-map", { customerId, column, addressId }); toast("Đã lưu ghép cột", "ok"); a.reload(); } catch { /* đã báo lỗi */ } finally { setBusy(null); }
  };
  const remove = async (norm: string) => {
    setBusy(norm);
    try { await api(`/bulk-import/column-map?customerId=${customerId}&columnNorm=${encodeURIComponent(norm)}`, { method: "DELETE" }); toast("Đã xoá ghép cột — lần sau cột này sẽ hỏi lại", "ok"); a.reload(); } catch { /* đã báo lỗi */ } finally { setBusy(null); }
  };
  if (!a.data) return <Spinner />;
  const addresses: { id: number; label: string }[] = a.data.addresses;
  const rows: any[] = a.data.items;
  return (
    <div className="stack">
      <Card title={`Ghép cột ↔ chi nhánh${customerName ? " · " + customerName : ""}`}>
        <p className="hint" style={{ margin: 0 }}>Hệ thống ghép cột theo <b>tên cột</b> (bỏ dấu), không theo vị trí — khách thêm, bớt hay đổi thứ tự cột vẫn đúng. Cột mới chưa gặp sẽ được hỏi khi nhập bảng và nhớ lại ở đây.</p>
      </Card>
      <DataTable rows={rows} rowKey={(r) => r.columnNorm}
        emptyState={<EmptyState title="Chưa nhớ cột nào" hint="Sau lần nhập bảng đầu tiên, các cột đã ghép (hoặc đã bỏ) sẽ lưu ở đây." />}
        cols={[
          { key: "c", label: "Tên cột khách ghi", title: true, sort: (r) => r.columnLabel, render: (r) => <b>{r.columnLabel}</b> },
          { key: "a", label: "Giao tới chi nhánh", render: (r) => write ? (
            <select className="input" style={{ minHeight: 36, maxWidth: 260 }} aria-label={`Chi nhánh cho cột ${r.columnLabel}`} disabled={busy === r.columnNorm} value={r.skipped ? "skip" : String(r.addressId ?? "")}
              onChange={(e) => save(r.columnLabel, e.target.value === "skip" ? null : Number(e.target.value))}>
              {r.addressId != null && !addresses.some((x) => x.id === r.addressId) && <option value={r.addressId}>{r.addressLabel ?? `#${r.addressId}`} (đã ngừng)</option>}
              {addresses.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              <option value="skip">Bỏ cột này</option>
            </select>
          ) : r.skipped ? <Badge>Bỏ cột</Badge> : r.addressLabel ?? "—" },
          { key: "u", label: "Cập nhật", hideBelow: 1280, render: (r) => fmtDateTime(r.updatedAt) },
          ...(write ? [{ key: "x", label: "", render: (r: any) => <Button size="sm" variant="ghost" loading={busy === r.columnNorm} onClick={() => remove(r.columnNorm)}>Xoá</Button> }] : []),
        ]} />
      <div className="hint">Ghi chú: vạch toạ độ cột trên ảnh bảng sẽ bổ sung ở thẻ này khi làm phần đọc ảnh.</div>
    </div>
  );
}
