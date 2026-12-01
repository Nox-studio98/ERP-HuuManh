// N6: duyệt tại quầy bằng PIN của quản lý (thay cho chờ duyệt từ xa).
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ApiError, get, post } from "../../api";
import { useAsync } from "../../components/ui";
import { toast } from "../../components/toast";

/** Danh sách người duyệt có PIN; ẩn hẳn nếu tắt cài đặt. */
export function usePinApprovers() {
  return useAsync(async () => { try { return await get("/pos/pin-approvers", undefined, { silent: true }); } catch { return { enabled: false, items: [] }; } }, []);
}

/** Khối "Duyệt bằng PIN tại quầy" cho yêu cầu duyệt `approvalId` của chính thu ngân. Duyệt xong gọi `onApproved`. */
export function PinApprovalPanel({ approvalId, onApproved }: { approvalId: number; onApproved: () => void }) {
  const ap = usePinApprovers();
  const [approver, setApprover] = useState<string>(""), [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  if (ap.loading || !ap.data?.enabled || !ap.data.items.length) return null;
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await post(`/approvals/${approvalId}/pin-decide`, { approverId: Number(approver), pin }, { silent: true });
      toast("Quản lý đã duyệt tại quầy", "ok"); setPin(""); onApproved();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không duyệt được"); setPin(""); } finally { setBusy(false); }
  };
  return (
    <VStack gap={3} data-testid="pin-approval">
      <Text type="label">Hoặc quản lý nhập PIN ngay tại quầy</Text>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector label="Người duyệt" size="sm" value={approver} onChange={(v) => setApprover(String(v ?? ""))} options={ap.data.items.map((u: any) => ({ value: String(u.id), label: u.name }))} />
        <TextInput label="PIN" type="password" size="sm" inputMode="numeric" autoComplete="off" value={pin} onChange={(v) => setPin(v.replace(/\D/g, "").slice(0, 8))} onEnter={() => approver && pin.length >= 4 && submit()} />
        <Button label="Duyệt bằng PIN" variant="primary" size="sm" isLoading={busy} isDisabled={!approver || pin.length < 4} onClick={submit} />
      </HStack>
      {err ? <Banner status="error" title={err} /> : null}
    </VStack>
  );
}
