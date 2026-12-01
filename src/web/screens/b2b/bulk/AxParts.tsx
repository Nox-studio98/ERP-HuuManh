// Thành phần Astryx dùng chung trong luồng nhập hàng loạt: chọn hàng hoá, hộp thoại lý do. Giữ nguyên API / nghiệp vụ của bản cũ.
import { useEffect, useState, type ReactNode } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Card } from "@astryxdesign/core/Card";
import { get, items } from "../../../api";
import { q3 } from "../kit";
import { useDebounced } from "../../../components/ui";
import { unitLabel } from "../../../format";
import { FormDialog, HStack, VStack } from "../../donsi/kit";
import type { ProductLite } from "../kit";

/** Hộp thoại chọn hàng hoá (tìm theo tên/mã). `open` false thì không dựng. */
export function ProductPickDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (p: ProductLite) => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [rows, setRows] = useState<ProductLite[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    get("/products", { q: dq, limit: 30, active: 1 }, { silent: true }).then((r) => live && setRows(items(r))).catch(() => live && setRows([]));
    return () => { live = false; };
  }, [dq, open]);
  if (!open) return null;
  return (
    <FormDialog title="Chọn hàng hoá" onClose={onClose} width={520} footer={<HStack justify="end"><Button label="Đóng" variant="ghost" onClick={onClose} /></HStack>}>
      <VStack gap={2}>
        <TextInput label="Tìm hàng" startIcon="search" hasClear value={q} onChange={setQ} placeholder="Tên hoặc mã hàng…" hasAutoFocus />
        {rows === null ? <Text type="supporting">Đang tải…</Text> : rows.map((p) => (
          <Card key={p.id} padding={3} onClick={() => { onPick(p); onClose(); }} aria-label={`Chọn ${p.name}`}>
            <VStack gap={0}>
              <HStack justify="between" gap={2}><Text weight="semibold">{p.name}</Text><Text type="supporting" size="xsm">{p.sku}</Text></HStack>
              <Text type="supporting" size="xsm">Đơn vị: {unitLabel(p.baseUnit)}{p.availableMilli != null ? ` · Tồn khả dụng ${q3(p.availableMilli / 1000)}` : ""}</Text>
            </VStack>
          </Card>
        ))}
        {rows && !rows.length && <Text type="supporting">Không có hàng phù hợp.</Text>}
      </VStack>
    </FormDialog>
  );
}

/** Hộp thoại nhập lý do rồi xác nhận (huỷ lô…). */
export function ReasonDialog({ title, label = "Lý do", confirm, danger, onClose, onSubmit, minLen = 3, children }: { title: string; label?: string; confirm: string; danger?: boolean; onClose: () => void; onSubmit: (reason: string) => Promise<void>; minLen?: number; children?: ReactNode }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  return (
    <FormDialog title={title} onClose={onClose} width={460}
      footer={<HStack gap={2} justify="end"><Button label="Bỏ qua" variant="ghost" onClick={onClose} /><Button label={confirm} variant={danger ? "destructive" : "primary"} isLoading={busy} isDisabled={reason.trim().length < minLen}
        onClick={async () => { setBusy(true); try { await onSubmit(reason.trim()); } catch { /* đã báo lỗi */ } finally { setBusy(false); } }} /></HStack>}>
      <VStack gap={3}>{children}<TextInput label={label} value={reason} onChange={setReason} hasAutoFocus /></VStack>
    </FormDialog>
  );
}
