// N1: QR quầy nhận thiếu (thu nốt / huỷ) và xác nhận thủ công khi SePay chậm.
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ApiError, post } from "../../api";
import { toast } from "../../components/toast";
import { money } from "../../format";
import { useCan } from "../../store";
import { Dlg } from "./kit";
import { usePinApprovers } from "./PinApproval";

/** Mã QR đã nhận thiếu: chốt theo số đã nhận (thu nốt tiền mặt / ghi nợ) hoặc huỷ mã (tiền ở lại khoản chờ để hoàn khách). */
export function QrPartialPanel({ id, amount, received, onSettled, onCancelled }: { id: number; amount: number; received: number; onSettled: (received: number, shortfall: number) => void; onCancelled: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (action: "settle" | "cancel") => {
    setBusy(true);
    try {
      const r = await post(`/pos/qr-requests/${id}/resolve`, { action });
      if (action === "settle") onSettled(r.amount, r.shortfall); else onCancelled();
    } catch {} finally { setBusy(false); }
  };
  return (
    <VStack gap={3} data-testid="pos-qr-partial">
      <Banner status="warning" title={`Mới nhận ${money(received)} / ${money(amount)}`} description={`Còn thiếu ${money(amount - received)}. Khách có thể chuyển thêm, hoặc chốt theo số đã nhận và thu nốt phần còn lại.`} />
      <HStack gap={2} wrap="wrap">
        <Button label={`Chốt theo ${money(received)} và thu nốt ${money(amount - received)}`} variant="primary" size="sm" isLoading={busy} onClick={() => act("settle")} />
        <Button label="Huỷ mã (hoàn tiền khách)" size="sm" isDisabled={busy} onClick={() => act("cancel")} />
      </HStack>
    </VStack>
  );
}

export function QrManualDialog({ qrId, amount, isOpen, setOpen, onConfirmed }: { qrId: number; amount: number; isOpen: boolean; setOpen: (v: boolean) => void; onConfirmed: () => void }) {
  const can = useCan();
  const ap = usePinApprovers();
  const isMgr = can("approvals.decide");
  const [reason, setReason] = useState(""), [bankRef, setBankRef] = useState(""), [approver, setApprover] = useState(""), [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await post(`/pos/qr-requests/${qrId}/manual-confirm`, { reason, bankRef, ...(!isMgr ? { approverId: Number(approver), pin } : {}) }, { silent: true });
      toast("Đã xác nhận thủ công — sẽ tự khớp khi giao dịch thật về", "ok"); setOpen(false); onConfirmed();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không xác nhận được"); setPin(""); } finally { setBusy(false); }
  };
  const noApprover = !isMgr && !(ap.data?.enabled && ap.data.items.length);
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title="Xác nhận VietQR thủ công" subtitle={`${money(amount)} · chỉ dùng khi SePay báo chậm`}
      footer={<><Button label="Đóng" onClick={() => setOpen(false)} /><Button label="Xác nhận đã nhận tiền" variant="primary" isLoading={busy} isDisabled={reason.trim().length < 3 || bankRef.trim().length < 3 || (!isMgr && (!approver || pin.length < 4))} onClick={submit} /></>}>
      <Text color="secondary">Mở app ngân hàng, kiểm tra tiền đã vào tài khoản rồi nhập mã tham chiếu của giao dịch.</Text>
      <TextInput label="Mã tham chiếu ngân hàng" value={bankRef} onChange={setBankRef} />
      <TextInput label="Lý do" value={reason} onChange={setReason} />
      {!isMgr && !noApprover ? (
        <HStack gap={3} wrap="wrap">
          <Selector label="Quản lý duyệt" value={approver} onChange={(v) => setApprover(String(v ?? ""))} options={(ap.data?.items ?? []).map((u: any) => ({ value: String(u.id), label: u.name }))} />
          <TextInput label="PIN quản lý" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(v) => setPin(v.replace(/\D/g, "").slice(0, 8))} />
        </HStack>
      ) : null}
      {noApprover ? <Banner status="warning" title="Cần quản lý đặt PIN hoặc tự xác nhận" /> : null}
      {err ? <Banner status="error" title={err} /> : null}
    </Dlg>
  );
}
