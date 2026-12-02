import { useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { api, get, put } from "../../../api";
import { useAsync } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { fmtDateTime } from "../../../format";
import { useCan } from "../../../store";
import { BangDT, Gate, HStack, VStack } from "../../donsi/kit";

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
  const addresses: { id: number; label: string }[] = a.data?.addresses ?? [];
  const rows: any[] = a.data?.items ?? [];
  const options = (r: any) => [
    ...(r.addressId != null && !addresses.some((x) => x.id === r.addressId) ? [{ value: String(r.addressId), label: `${r.addressLabel ?? `#${r.addressId}`} (đã ngừng)` }] : []),
    ...addresses.map((x) => ({ value: String(x.id), label: x.label })), { value: "skip", label: "Bỏ cột này" },
  ];
  const cols = [
    { key: "columnLabel", header: "Tên cột khách ghi", width: proportional(2, { minWidth: 140 }), renderCell: (r: any) => <Text weight="semibold">{r.columnLabel}</Text> },
    { key: "a", header: "Giao tới chi nhánh", width: proportional(2, { minWidth: 200 }), renderCell: (r: any) => write
      ? <Selector label={`Chi nhánh cho cột ${r.columnLabel}`} isLabelHidden isDisabled={busy === r.columnNorm} value={r.skipped ? "skip" : String(r.addressId ?? "")} options={options(r)} width={260}
          onChange={(v: string) => save(r.columnLabel, v === "skip" ? null : Number(v))} />
      : r.skipped ? <Badge variant="neutral" label="Bỏ cột" /> : <Text>{r.addressLabel ?? "—"}</Text> },
    { key: "updatedAt", header: "Cập nhật", width: pixel(150), renderCell: (r: any) => <Text size="sm">{fmtDateTime(r.updatedAt)}</Text> },
    ...(write ? [{ key: "x", header: "", width: pixel(80), renderCell: (r: any) => <Button label="Xoá" size="sm" variant="ghost" isLoading={busy === r.columnNorm} onClick={() => remove(r.columnNorm)} /> }] : []),
  ];
  return (
    <VStack gap={3}>
      <Card padding={3}><VStack gap={1}>
        <Text weight="semibold">Ghép cột ↔ chi nhánh{customerName ? ` · ${customerName}` : ""}</Text>
        <Text type="supporting" size="sm">Hệ thống ghép cột theo <Text weight="semibold">tên cột</Text> (bỏ dấu), không theo vị trí — khách thêm, bớt hay đổi thứ tự cột vẫn đúng. Cột mới chưa gặp sẽ được hỏi khi nhập bảng và nhớ lại ở đây.</Text>
      </VStack></Card>
      <Gate loading={a.loading && !a.data} error={!!a.err && !a.data} onRetry={a.reload} empty={!rows.length} emptyTitle="Chưa nhớ cột nào" emptyHint="Sau lần nhập bảng đầu tiên, các cột đã ghép (hoặc đã bỏ) sẽ lưu ở đây.">
        <BangDT data={rows.map((r) => ({ ...r, k: r.columnNorm }))} idKey="k" columns={cols} />
      </Gate>
      <Text type="supporting" size="xsm">Ghi chú: vạch toạ độ cột trên ảnh bảng sẽ bổ sung ở thẻ này khi làm phần đọc ảnh.</Text>
    </VStack>
  );
}
