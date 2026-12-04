// Thành phần Astryx dùng chung trong luồng nhập hàng loạt: chọn hàng hoá, hộp thoại lý do. Giữ nguyên API / nghiệp vụ của bản cũ.
import { useEffect, useState, type ReactNode } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { Grid } from "@astryxdesign/core/Grid";
import { get, items } from "../../../api";
import { q3 } from "../kit";
import { useDebounced } from "../../../components/ui";
import { money, unitLabel } from "../../../format";
import { FormDialog, HStack, Kpi, VStack } from "../../donsi/kit";
import { CREDIT_REASON, type ProductLite } from "../kit";
import { SkeletonRows } from "../../../components/skeleton";

/** Hộp thoại chọn hàng hoá (tìm theo tên/mã). `open` false thì không dựng. */
export function ProductPickDialog({ open, onClose, onPick, title = "Chọn hàng hoá" }: { open: boolean; onClose: () => void; onPick: (p: ProductLite) => void; title?: string }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 200);
  const [rows, setRows] = useState<ProductLite[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    get("/products", { sort: "relevance", q: dq, limit: 30, active: 1 }, { silent: true }).then((r) => live && setRows(items(r))).catch(() => live && setRows([]));
    return () => { live = false; };
  }, [dq, open]);
  if (!open) return null;
  return (
    <FormDialog title={title} onClose={onClose} width={520} footer={<HStack justify="end"><Button label="Đóng" variant="ghost" onClick={onClose} /></HStack>}>
      <VStack gap={2}>
        <TextInput label="Tìm hàng" startIcon="search" hasClear value={q} onChange={setQ} placeholder="Tên hoặc mã hàng…" hasAutoFocus />
        {rows === null ? <SkeletonRows rows={4} height={44} /> : rows.map((p) => (
          <Button key={p.id} label={`Chọn ${p.name}`} variant="secondary" width="100%" onClick={() => { onPick(p); onClose(); }}>
            <VStack gap={0} align="start">
              <Text weight="semibold">{p.name}{p.sku ? ` · ${p.sku}` : ""}</Text>
              <Text type="supporting" size="xsm">Đơn vị: {unitLabel(p.baseUnit)}{p.availableMilli != null ? ` · Tồn khả dụng ${q3(p.availableMilli / 1000)}` : ""}</Text>
            </VStack>
          </Button>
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

/** Gợi ý thêm đơn vị khi ĐVT khách ghi chưa quy đổi được (1 <đơn vị> = ? <đơn vị chính>). */
export function UnitFixAx({ text, unitText, baseUnit, canUnit, onAdd }: { text: string; unitText: string; baseUnit: string; canUnit: boolean; onAdd: (f: number) => void }) {
  const [v, setV] = useState<number | null>(null);
  return (
    <VStack gap={1}>
      <Text size="xsm" weight="semibold">{text}</Text>
      {canUnit ? (
        <HStack gap={2} wrap="wrap" align="end">
          <NumberInput label={`1 ${unitText} = ? ${unitLabel(baseUnit)}`} hasClear value={v ?? undefined} onChange={(x: number | null) => setV(x)} min={0} step={0.1} width={160} />
          <Button size="sm" label="Thêm đơn vị" isDisabled={!(Number(v) > 0)} onClick={() => onAdd(Number(v))} />
        </HStack>
      ) : <Text type="supporting" size="xsm">Nhờ quản lý thêm đơn vị, hoặc bỏ dòng / chọn sản phẩm khác.</Text>}
    </VStack>
  );
}

/** Đơn bị chặn công nợ (gửi chủ duyệt) — bản Astryx của CreditBlocked. */
export function CreditBlockedAx({ details, orderLink }: { details: any; orderLink?: ReactNode }) {
  const st = details?.status ?? {};
  return (
    <VStack gap={3} data-testid="credit-blocked">
      <Banner status="error" title="Đơn bị chặn công nợ" description={(details?.reasons ?? []).map((r: string) => CREDIT_REASON[r] ?? r).join("; ")} />
      <Grid columns={{ minWidth: 150, repeat: "fit" }} gap={2}>
        {details?.orderAmount != null && <Kpi nhan="Giá trị đơn này" gia={money(details.orderAmount)} />}
        <Kpi nhan="Công nợ hiện tại" gia={money(st.balance)} />
        <Kpi nhan="Quá hạn" gia={money(st.overdueAmount)} />
        <Kpi nhan="Hạn mức" gia={money(st.creditLimit)} />
        <Kpi nhan="Còn được nợ" gia={money(st.available)} />
      </Grid>
      <Banner status="info" title={`Đã gửi chủ duyệt${details?.approvalId ? ` — yêu cầu #${details.approvalId}` : ""}`} description="Sau khi chủ duyệt, bấm “Giữ hàng lại” trên đơn để giữ tồn." />
      {orderLink}
    </VStack>
  );
}
