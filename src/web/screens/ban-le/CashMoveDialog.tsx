// N9: thu/chi két trong ca.
import { useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { ApiError, get, post } from "../../api";
import { useAsync } from "../../components/ui";
import { toast } from "../../components/toast";
import { money } from "../../format";
import { Dlg } from "./kit";
import { usePinApprovers } from "./PinApproval";
import { MoneyBox } from "../../components/money-box";

export function CashMoveDialog({ shiftId, isOpen, setOpen, onDone }: { shiftId: number; isOpen: boolean; setOpen: (v: boolean) => void; onDone?: () => void }) {
  const list = useAsync(() => (isOpen ? get(`/shifts/${shiftId}/cash-moves`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [isOpen, shiftId]);
  const ap = usePinApprovers();
  const [kind, setKind] = useState("petty"), [amount, setAmount] = useState(0), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const [needApproval, setNeedApproval] = useState(false), [approver, setApprover] = useState(""), [pin, setPin] = useState(""), [err, setErr] = useState("");
  const kinds: { kind: string; direction: string; label: string }[] = list.data?.kinds ?? [];
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      const r = await post(`/shifts/${shiftId}/cash-moves`, { kind, amount, reason, ...(needApproval && approver && pin ? { approverId: Number(approver), pin } : {}) }, { silent: true });
      toast(`Đã ghi ${r.code}. Tiền mặt dự kiến trong két: ${money(r.expectedCash)}`, "ok");
      setAmount(0); setReason(""); setPin(""); setNeedApproval(false); list.reload(); onDone?.();
    } catch (e) {
      if (e instanceof ApiError && e.code === "approval_required") setNeedApproval(true);
      setErr(e instanceof ApiError ? e.message : "Không ghi được");
      setPin("");
    } finally { setBusy(false); }
  };
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title="Thu / chi két trong ca" subtitle={`Ca #${shiftId}`} footer={<><Button label="Đóng" onClick={() => setOpen(false)} /><Button label="Ghi phiếu" variant="primary" isLoading={busy} isDisabled={amount <= 0 || reason.trim().length < 3 || (needApproval && (!approver || pin.length < 4))} onClick={submit} /></>}>
      <Selector label="Loại" value={kind} onChange={(v) => setKind(String(v ?? "petty"))} options={kinds.map((k) => ({ value: k.kind, label: `${k.direction === "in" ? "Thu" : "Chi"} · ${k.label}` }))} />
      <MoneyBox label="Số tiền (₫)" min={0} value={amount} onChange={(n) => setAmount(n || 0)} />
      <TextInput label="Lý do" value={reason} onChange={setReason} />
      {err ? <Banner status={needApproval ? "warning" : "error"} title={err} /> : null}
      {needApproval ? (
        ap.data?.enabled && ap.data.items.length ? (
          <>
            <Selector label="Quản lý duyệt" value={approver} onChange={(v) => setApprover(String(v ?? ""))} options={ap.data.items.map((u: any) => ({ value: String(u.id), label: u.name }))} />
            <TextInput label="PIN quản lý" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(v) => setPin(v.replace(/\D/g, "").slice(0, 8))} />
          </>
        ) : <Text color="secondary">Chưa có quản lý nào đặt PIN — nhờ quản lý tự ghi phiếu này.</Text>
      ) : null}
      {(list.data?.items ?? []).length > 0 && (
        <Text type="supporting" color="secondary">Đã ghi trong ca: {(list.data.items as any[]).map((i) => `${i.direction === "in" ? "+" : "−"}${money(i.amount)}`).join(", ")}</Text>
      )}
    </Dlg>
  );
}
