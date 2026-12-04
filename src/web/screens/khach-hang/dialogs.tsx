// Hộp thoại Khách hàng (Astryx): Thêm / Sửa khách, Thu tiền, Điều chỉnh công nợ, Thu nợ QR, Điều chỉnh điểm, Nhập / Xuất / Cột, Xác nhận có lý do.
import { useEffect, useMemo, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Table } from "@astryxdesign/core/Table";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Plus, Trash2, CheckCircle2, Download } from "lucide-react";
import { api, get, post, put, items } from "../../api";
import { toast } from "../../components/toast";
import { QrImage } from "../../components/QrImage";
import { downloadFile } from "../../download";
import { navigate } from "../../router";
import { useAuth, useCan } from "../../store";
import { uuid } from "../../format";
import { Modal, errCode, errText, useCompact, vnd, ymd, useLoad } from "./kit";
import { getGroups, getUsers, filterQuery, type Filters } from "./data";

type OpenDlg = { isOpen: boolean; onOpenChange: (o: boolean) => void };
const digits = (s: string) => s.replace(/\D/g, "");

/** Kiểm trùng SĐT / MST khi gõ (GET /customers/check-duplicate), trả về cảnh báo đầu tiên. */
function useDuplicate(phone: string, taxCode: string, type: "retail" | "b2b", excludeId?: number) {
  const [hit, setHit] = useState<{ id: number; code: string; name: string; type: string; reason: string } | null>(null);
  useEffect(() => {
    const p = digits(phone), t = taxCode.replace(/\s/g, "");
    if (p.length < 8 && t.length < 8) { setHit(null); return; }
    let live = true;
    const h = setTimeout(() => {
      get<any>("/customers/check-duplicate", { phone: p.length >= 8 ? p : undefined, taxCode: t.length >= 8 ? t : undefined, excludeId }, { silent: true })
        .then((r) => { if (live) setHit(r.matches?.find((m: any) => (type === "retail" ? m.type === "retail" : m.reason === "tax_code" || m.type === "b2b")) ?? r.matches?.[0] ?? null); })
        .catch(() => {});
    }, 350);
    return () => { live = false; clearTimeout(h); };
  }, [phone, taxCode, type, excludeId]);
  return hit;
}

/** Cảnh báo trùng MST: một công ty thường chỉ có một MST; chi nhánh nên thêm vào hồ sơ đã có thay vì tạo khách mới. */
function TrungMst({ dup, onOpen }: { dup: { id: number; code: string; name: string; reason: string } | null; onOpen?: () => void }) {
  if (!dup || dup.reason !== "tax_code") return null;
  return (
    <Banner status="warning" collapsible={false} title={`MST này đã có ở khách ${dup.code} · ${dup.name}`}
      description="Một công ty thường chỉ có một MST. Nếu đây là chi nhánh mới, hãy thêm cơ sở vào hồ sơ đã có để công nợ và hạn mức gộp chung."
      endContent={<Button label={`Mở ${dup.code}`} size="sm" onClick={() => { onOpen?.(); navigate(`/khach-hang/${dup.id}`); }} />} />
  );
}

// ---------------------------------------------------------------- Thêm khách
type BranchRow = { code: string; label: string; address: string; recvName: string; recvPhone: string };
const newBranch = (): BranchRow => ({ code: "", label: "Cơ sở chính", address: "", recvName: "", recvPhone: "" });

const useOwners = () => {
  const me = useAuth().user?.id;
  return useLoad(async () => { try { const r: any = await getUsers(); return ((r.items ?? []) as any[]).map((u) => ({ value: String(u.id), label: u.id === me ? `${u.fullName} (tôi)` : u.fullName })); } catch { return []; } }, [me]);
};

const HONORIFICS = [{ value: "", label: "Quý khách (mặc định)" }, { value: "anh", label: "Anh" }, { value: "chị", label: "Chị" }, { value: "cô", label: "Cô" }, { value: "chú", label: "Chú" }, { value: "bác", label: "Bác" }, { value: "anh/chị", label: "Anh/chị" }];

export function ThemKhachDialog({ isOpen, onOpenChange, initialType = "retail", onCreated }: OpenDlg & { initialType?: "retail" | "b2b"; onCreated: (c: any) => void }) {
  const can = useCan();
  const groups = useLoad(async () => (await getGroups()).items, []);
  const owners = useOwners();
  const [type, setType] = useState<"retail" | "b2b">(initialType);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: "", phone: "", email: "", birthday: "", gender: "", area: "", address: "", note: "", groupId: "", consent: false, taxCode: "", billing: "", limit: 0, terms: 15, reason: "", code: "", owner: "", honorific: "" });
  const [branches, setBranches] = useState<BranchRow[]>([newBranch()]);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEffect(() => { if (isOpen) { setType(initialType); } }, [isOpen, initialType]);
  const dup = useDuplicate(f.phone, type === "b2b" ? f.taxCode : "", type);
  const blocked = !!dup && (type === "retail" ? dup.type === "retail" : dup.reason === "tax_code" && false);
  const opts = (groups.data ?? []).filter((g) => g.appliesTo === "all" || g.appliesTo === type).map((g) => ({ value: String(g.id), label: g.name }));
  const canSave = f.name.trim() && (type === "retail" ? true : f.groupId && branches.every((b) => b.address.trim().length >= 3 && b.recvName.trim()) && f.billing.trim().length >= 0);
  const reset = () => { setF({ name: "", phone: "", email: "", birthday: "", gender: "", area: "", address: "", note: "", groupId: "", consent: false, taxCode: "", billing: "", limit: 0, terms: 15, reason: "", code: "", owner: "", honorific: "" }); setBranches([newBranch()]); };
  const save = async (again: boolean) => {
    setBusy(true);
    try {
      const body: any = type === "retail"
        ? { type: "retail", name: f.name.trim(), phone: f.phone.trim() || undefined, email: f.email.trim() || undefined, birthday: f.birthday || undefined, gender: f.gender || undefined, area: f.area || undefined, address: f.address.trim() || undefined, note: f.note.trim() || undefined, customerGroupId: f.groupId ? Number(f.groupId) : undefined, ownerUserId: f.owner ? Number(f.owner) : undefined, marketingConsent: f.consent ? { source: "store" } : undefined }
        : {
            type: "b2b", ...(f.code.trim() ? { code: f.code.trim().toUpperCase() } : {}), name: f.name.trim(), taxCode: f.taxCode.trim() || undefined, phone: f.phone.trim() || undefined, email: f.email.trim() || undefined, billingAddress: f.billing.trim() || undefined, honorific: f.honorific || undefined, note: f.note.trim() || undefined,
            customerGroupId: Number(f.groupId), ownerUserId: f.owner ? Number(f.owner) : undefined, creditLimit: f.limit, paymentTermsDays: f.terms, creditReason: f.reason.trim() || undefined,
            contacts: branches.map((b) => ({ name: b.recvName.trim(), phone: b.recvPhone.trim() || undefined, role: "Nhận hàng", isReceiver: true })),
            addresses: branches.map((b, i) => ({ ...(b.code.trim() ? { code: b.code.trim().toUpperCase() } : {}), label: b.label.trim() || `Chi nhánh ${i + 1}`, address: b.address.trim(), receiverContactIndex: i, isDefault: i === 0 })),
          };
      const r = await post<any>("/customers", body);
      toast(r.creditApprovalPending ? `Đã tạo ${r.code}; hạn mức vượt ngưỡng đang chờ chủ duyệt` : `Đã tạo khách ${r.code}`, "ok");
      onCreated(r);
      if (again) reset(); else onOpenChange(false);
    } catch { /* toast do api hiển thị */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={760} title="Thêm khách hàng" subtitle="Lẻ: cá nhân. Sỉ: công ty mẹ + chi nhánh giao. Biểu mẫu đổi theo loại."
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu và thêm tiếp" isDisabled={!canSave || blocked || busy} onClick={() => save(true)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!canSave || blocked} onClick={() => save(false)} /></>}>
      {can("b2b.write") ? null : <Banner status="error" title="Bạn không có quyền thêm khách" collapsible={false} />}
      <SegmentedControl label="Loại khách" value={type} onChange={(v) => setType(v as "retail" | "b2b")} layout="fill">
        <SegmentedControlItem value="retail" label="Khách lẻ" />
        <SegmentedControlItem value="b2b" label="Khách sỉ" />
      </SegmentedControl>
      {type === "retail" ? (
        <VStack gap={4}>
          <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
            <TextInput label="Họ tên" isRequired value={f.name} onChange={(v) => set({ name: v })} placeholder="Ví dụ: Phạm Quỳnh Anh" />
            <TextInput label="Số điện thoại" type="tel" value={f.phone} onChange={(v) => set({ phone: v })}
              status={dup ? { type: blocked ? "error" : "warning", message: `Trùng ${dup.type === "b2b" ? "khách sỉ" : "khách"} ${dup.code} ${dup.name}${blocked ? ". Mở hồ sơ đó thay vì tạo mới." : ". Có thể là cùng một người, dùng Liên kết sau khi tạo."}` } : undefined} />
            <TextInput label="Ngày sinh" isOptional value={f.birthday} onChange={(v) => set({ birthday: v })} placeholder="YYYY-MM-DD hoặc MM-DD" />
            <Selector label="Giới tính" isOptional value={f.gender} onChange={(v) => set({ gender: v })} placeholder="Chọn" options={[{ value: "female", label: "Nữ" }, { value: "male", label: "Nam" }, { value: "other", label: "Khác" }]} />
            <TextInput label="Email" isOptional type="email" value={f.email} onChange={(v) => set({ email: v })} />
            <TextInput label="Khu vực (quận)" isOptional value={f.area} onChange={(v) => set({ area: v })} placeholder="Ví dụ: Hoàn Kiếm" />
            <Selector label="Nhóm khách" isOptional value={f.groupId} onChange={(v) => set({ groupId: v })} placeholder="Mặc định: Khách lẻ" options={opts} />
            {(owners.data ?? []).length ? <Selector label="Nhân viên phụ trách" isOptional value={f.owner} onChange={(v) => set({ owner: v })} placeholder="Chưa gán" options={owners.data ?? []} /> : null}
          </Grid>
          <TextInput label="Địa chỉ" isOptional value={f.address} onChange={(v) => set({ address: v })} />
          <Switch label="Khách đồng ý nhận ưu đãi" value={f.consent} onChange={(v) => set({ consent: v })} description="Chỉ bật khi khách đã đồng ý (NĐ 13). Hệ thống ghi thời điểm và nguồn đồng ý." />
        </VStack>
      ) : (
        <VStack gap={4}>
          <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
            <TextInput label="Tên công ty" isRequired value={f.name} onChange={(v) => set({ name: v })} placeholder="Ví dụ: Nhà hàng Sen Hồ Tây" />
            <TextInput label="Mã khách" isOptional value={f.code} onChange={(v) => set({ code: v })} description="Để trống: hệ thống tự sinh KH-xxxx." />
            <TextInput label="Mã số thuế" value={f.taxCode} onChange={(v) => set({ taxCode: v })} description="Dùng để xuất hoá đơn GTGT."
              status={dup && dup.reason === "tax_code" ? { type: "warning", message: `Trùng MST của ${dup.code} ${dup.name}` } : undefined} />
            <TextInput label="Số điện thoại" type="tel" value={f.phone} onChange={(v) => set({ phone: v })} status={dup && dup.reason === "phone" ? { type: "warning", message: `Trùng SĐT của ${dup.code} ${dup.name}` } : undefined} />
            <TextInput label="Email nhận hoá đơn" type="email" value={f.email} onChange={(v) => set({ email: v })} />
            <Selector label="Nhóm giá" isRequired value={f.groupId} onChange={(v) => set({ groupId: v })} placeholder="Chọn nhóm" options={opts} />
            <Selector label="Ngôn xưng trong tin nhắn" isOptional value={f.honorific} onChange={(v) => set({ honorific: v })} options={HONORIFICS} description="Dùng cho biến {xung_ho} trong mẫu tin Zalo." />
            {(owners.data ?? []).length ? <Selector label="Nhân viên phụ trách" isOptional value={f.owner} onChange={(v) => set({ owner: v })} placeholder="Chưa gán" options={owners.data ?? []} /> : null}
            <NumberInput label="Hạn mức nợ chung" value={f.limit} onChange={(v) => set({ limit: v ?? 0 })} units="₫" min={0} step={1000000} formatValue={(v) => v.toLocaleString("vi-VN")} description="Áp dụng cho toàn bộ chi nhánh." />
            <NumberInput label="Kỳ hạn thanh toán" value={f.terms} onChange={(v) => set({ terms: v ?? 0 })} units="ngày" min={0} />
          </Grid>
          <TrungMst dup={dup} onOpen={() => onOpenChange(false)} />
          <TextInput label="Địa chỉ xuất hoá đơn" isOptional value={f.billing} onChange={(v) => set({ billing: v })} />
          <VStack gap={2}>
            <HStack justify="between" vAlign="center"><Heading level={4}>Chi nhánh giao (tối thiểu 1)</Heading><Button label="Thêm chi nhánh" size="sm" icon={<Icon icon={Plus} />} onClick={() => setBranches([...branches, { ...newBranch(), label: `Chi nhánh ${branches.length + 1}` }])} /></HStack>
            {branches.map((b, i) => (
              <VStack key={i} gap={2} padding={3}>
                <Grid columns={{ minWidth: 200, max: 4 }} gap={2}>
                  <TextInput label="Mã chi nhánh" size="sm" isOptional value={b.code} onChange={(v) => setBranches(branches.map((x, j) => (j === i ? { ...x, code: v } : x)))} />
                  <TextInput label="Tên chi nhánh" size="sm" value={b.label} onChange={(v) => setBranches(branches.map((x, j) => (j === i ? { ...x, label: v } : x)))} />
                  <TextInput label="Người nhận hàng" size="sm" isRequired value={b.recvName} onChange={(v) => setBranches(branches.map((x, j) => (j === i ? { ...x, recvName: v } : x)))} />
                  <TextInput label="SĐT người nhận" size="sm" type="tel" value={b.recvPhone} onChange={(v) => setBranches(branches.map((x, j) => (j === i ? { ...x, recvPhone: v } : x)))} />
                  <TextInput label="Địa chỉ giao" size="sm" isRequired value={b.address} onChange={(v) => setBranches(branches.map((x, j) => (j === i ? { ...x, address: v } : x)))} />
                </Grid>
                {branches.length > 1 ? <HStack><IconButton label={`Bỏ chi nhánh ${i + 1}`} tooltip="Bỏ chi nhánh" icon={<Icon icon={Trash2} />} size="sm" variant="ghost" onClick={() => setBranches(branches.filter((_, j) => j !== i))} /></HStack> : null}
              </VStack>
            ))}
            <Text type="supporting">Mã chi nhánh tự sinh dạng KH-xxxx-CNxx; hạn mức và công nợ dùng chung ở công ty mẹ.</Text>
          </VStack>
          {f.limit > 0 ? <TextArea label="Lý do đề nghị hạn mức" isOptional rows={2} value={f.reason} onChange={(v) => set({ reason: v })} description="Bắt buộc khi hạn mức hoặc kỳ hạn vượt ngưỡng của quản lý (hồ sơ gửi chủ duyệt)." /> : null}
        </VStack>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- Sửa khách (thông tin chung)
export function SuaKhachDialog({ isOpen, onOpenChange, c, onDone }: OpenDlg & { c: any; onDone: () => void }) {
  const owners = useOwners();
  const groups = useLoad(async () => (await getGroups()).items, []);
  const retail = c.type === "retail";
  const r = c.retail ?? {};
  const can = useCan();
  const [f, setF] = useState({ code: c.code as string, renameBranches: false, name: c.name, phone: c.phone ?? "", email: c.email ?? "", taxCode: c.taxCode ?? "", billing: c.billingAddress ?? "", note: c.note ?? "", area: c.area ?? "", birthday: r.birthday ?? c.birthday ?? "", gender: r.gender ?? c.gender ?? "", address: r.address ?? c.address ?? "", groupId: c.customerGroupId ? String(c.customerGroupId) : "", consent: !!c.marketingConsentAt, owner: c.ownerUserId ? String(c.ownerUserId) : "", honorific: c.honorific ?? "" });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const dup = useDuplicate(f.phone, retail ? "" : f.taxCode, c.type, c.id);
  const opts = (groups.data ?? []).filter((g) => g.appliesTo === "all" || g.appliesTo === c.type).map((g) => ({ value: String(g.id), label: g.name }));
  const save = async () => {
    setBusy(true);
    try {
      if (retail) {
        const body: any = { version: c.version, name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, area: f.area.trim() || null, birthday: f.birthday.trim() || null, gender: f.gender || null, address: f.address.trim() || null, note: f.note.trim() || null };
        if (f.groupId && Number(f.groupId) !== c.customerGroupId) body.customerGroupId = Number(f.groupId);
        if ((f.owner || "") !== (c.ownerUserId ? String(c.ownerUserId) : "")) body.ownerUserId = f.owner ? Number(f.owner) : null;
        if (f.consent !== !!c.marketingConsentAt) body.marketingConsent = f.consent ? { source: "store" } : null;
        await api(`/retail-customers/${c.id}`, { method: "PATCH", body });
      } else {
        const body: any = { version: c.version, name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, taxCode: f.taxCode.trim() || null, billingAddress: f.billing.trim() || null, honorific: f.honorific || null, note: f.note.trim() || null };
        if (f.groupId && Number(f.groupId) !== c.customerGroupId) body.customerGroupId = Number(f.groupId);
        if ((f.owner || "") !== (c.ownerUserId ? String(c.ownerUserId) : "")) body.ownerUserId = f.owner ? Number(f.owner) : null;
        if (f.code.trim().toUpperCase() !== c.code) Object.assign(body, { code: f.code.trim().toUpperCase(), renameBranches: f.renameBranches });
        await put(`/customers/${c.id}`, body);
      }
      toast("Đã lưu thông tin khách", "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={700} title="Sửa thông tin khách" subtitle={`${c.name} · ${c.code}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!f.name.trim()} onClick={save} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <TextInput label={retail ? "Họ tên" : "Tên công ty"} isRequired value={f.name} onChange={(v) => set({ name: v })} />
        <TextInput label="Số điện thoại" type="tel" value={f.phone} onChange={(v) => set({ phone: v })} status={dup && dup.id !== c.id && dup.reason === "phone" ? { type: "warning", message: `Trùng SĐT của ${dup.code} ${dup.name}` } : undefined} />
        <TextInput label="Email" type="email" value={f.email} onChange={(v) => set({ email: v })} />
        {retail ? <TextInput label="Khu vực (quận)" isOptional value={f.area} onChange={(v) => set({ area: v })} /> : <TextInput label="Mã số thuế" value={f.taxCode} onChange={(v) => set({ taxCode: v })} status={dup && dup.reason === "tax_code" ? { type: "warning", message: `Trùng MST của ${dup.code} ${dup.name}` } : undefined} />}
        {retail ? <TextInput label="Ngày sinh" isOptional value={f.birthday} onChange={(v) => set({ birthday: v })} placeholder="YYYY-MM-DD hoặc MM-DD" /> : null}
        {retail ? <Selector label="Giới tính" isOptional value={f.gender} onChange={(v) => set({ gender: v })} placeholder="Chọn" options={[{ value: "female", label: "Nữ" }, { value: "male", label: "Nam" }, { value: "other", label: "Khác" }]} /> : null}
        <Selector label="Nhóm khách" value={f.groupId} onChange={(v) => set({ groupId: v })} options={opts} />
        {retail ? null : <Selector label="Ngôn xưng trong tin nhắn" value={f.honorific} onChange={(v) => set({ honorific: v })} options={HONORIFICS} />}
        {(owners.data ?? []).length ? <Selector label="Nhân viên phụ trách" isOptional value={f.owner} onChange={(v) => set({ owner: v })} placeholder="Chưa gán" options={[{ value: "", label: "Chưa gán" }, ...(owners.data ?? [])]} /> : null}
      </Grid>
      {retail ? null : <TrungMst dup={dup} onOpen={() => onOpenChange(false)} />}
      {retail ? <TextInput label="Địa chỉ" isOptional value={f.address} onChange={(v) => set({ address: v })} /> : <TextInput label="Địa chỉ xuất hoá đơn" isOptional value={f.billing} onChange={(v) => set({ billing: v })} />}
      {!retail && can("b2b.approve") ? (
        <VStack gap={2}>
          <TextInput label="Mã khách" value={f.code} onChange={(v) => set({ code: v })} description="Đổi mã cần quyền duyệt." />
          {f.code.trim().toUpperCase() !== c.code ? (
            <VStack gap={2}>
              <Banner status="warning" title="Mã chi nhánh cũ không tự đổi" description="Hoá đơn và PDF đã phát hành vẫn mang mã cũ. Bật bên dưới để đổi tiền tố mã chi nhánh theo mã mới." collapsible={false} />
              <Switch label="Đổi luôn mã chi nhánh theo mã khách mới" value={f.renameBranches} onChange={(v) => set({ renameBranches: v })} />
            </VStack>
          ) : null}
        </VStack>
      ) : null}
      <TextArea label="Ghi chú" isOptional rows={2} value={f.note} onChange={(v) => set({ note: v })} />
      {retail ? <Switch label="Khách đồng ý nhận ưu đãi" value={f.consent} onChange={(v) => set({ consent: v })} /> : null}
    </Modal>
  );
}

// ---------------------------------------------------------------- Hạn mức nợ / kỳ hạn
export function HanMucDialog({ isOpen, onOpenChange, c, onDone }: OpenDlg & { c: any; onDone: () => void }) {
  const [limit, setLimit] = useState<number | null>(c.creditLimit ?? 0);
  const [terms, setTerms] = useState<number | null>(c.paymentTermsDays ?? 0);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r: any = c.type === "retail"
        ? await put(`/retail-customers/${c.id}/credit`, { version: c.version, creditLimit: limit ?? 0, paymentTermsDays: terms ?? 0, reason: why.trim() })
        : await put(`/customers/${c.id}`, { version: c.version, creditLimit: limit ?? 0, paymentTermsDays: terms ?? 0, creditReason: why.trim() });
      toast(r.creditApprovalPending ? "Phần vượt ngưỡng đã gửi chủ duyệt" : "Đã lưu hạn mức", "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={480} title="Hạn mức nợ và kỳ hạn" subtitle={`${c.name} · ${c.code}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={why.trim().length < 3} onClick={save} /></>}>
      <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
        <NumberInput label="Hạn mức nợ" value={limit} onChange={setLimit} units="₫" min={0} step={500000} formatValue={(v) => v.toLocaleString("vi-VN")} />
        <NumberInput label="Kỳ hạn thanh toán" value={terms} onChange={setTerms} units="ngày" min={0} />
      </Grid>
      <TextArea label="Lý do" isRequired rows={2} value={why} onChange={setWhy} />
      <Banner status="info" title="Hạn mức vượt ngưỡng của quản lý cần chủ duyệt" description="Phần vượt ngưỡng được gửi duyệt; số hiện tại giữ nguyên cho tới khi được duyệt." collapsible={false} />
    </Modal>
  );
}

// ---------------------------------------------------------------- Thu tiền công nợ
type OpenInv = { id: number; code: string; dueDate: string; outstanding: number; overdueDays: number };
const useOpenInvoices = (customerId: number, enabled: boolean) =>
  useLoad(async (): Promise<OpenInv[]> => (enabled ? items<any>(await get("/invoices", { customerId, status: "open", limit: 200 })).filter((x) => x.outstanding > 0) : []), [customerId, enabled]);

export function ThuTienDialog({ isOpen, onOpenChange, c, presetInvoiceIds, onDone }: OpenDlg & { c: { id: number; name: string; code: string }; presetInvoiceIds?: number[]; onDone: () => void }) {
  const funds = useLoad(async () => items<any>(await get("/funds", undefined, { silent: true }).catch(() => [])).filter((f) => f.active && ["cash", "bank"].includes(f.type)), []);
  const invs = useOpenInvoices(c.id, isOpen);
  const [amount, setAmount] = useState<number | null>(0);
  const [method, setMethod] = useState("cash");
  const [fund, setFund] = useState("");
  const [mode, setMode] = useState("auto");
  const [alloc, setAlloc] = useState<Record<number, number>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [key] = useState(() => uuid());
  const list = invs.data ?? [];
  const totalOut = list.reduce((s, d) => s + d.outstanding, 0);
  useEffect(() => {
    if (!isOpen) return;
    setRes(null); setMode(presetInvoiceIds?.length ? "hand" : "auto");
    const pre = list.filter((d) => presetInvoiceIds?.includes(d.id));
    if (pre.length) { setAlloc(Object.fromEntries(pre.map((d) => [d.id, d.outstanding]))); setAmount(pre.reduce((s, d) => s + d.outstanding, 0)); }
    else if (!amount) setAmount(totalOut);
  }, [isOpen, invs.data]); // eslint-disable-line
  const fid = fund || String((funds.data ?? []).find((f: any) => (method === "transfer" ? f.type === "bank" : f.type === "cash"))?.id ?? funds.data?.[0]?.id ?? "");
  const hand = mode === "hand";
  const allocSum = Object.values(alloc).reduce((s, v) => s + v, 0);
  const rest = hand ? (amount ?? 0) - allocSum : Math.max(0, (amount ?? 0) - totalOut);
  const bad = hand && (allocSum > (amount ?? 0) || list.some((d) => (alloc[d.id] ?? 0) > d.outstanding));
  // Xem trước phân bổ tự động: hoá đơn cũ trước
  const autoRows = useMemo(() => { let left = amount ?? 0; return [...list].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((d) => { const t = Math.min(left, d.outstanding); left -= t; return { ...d, t }; }); }, [list, amount]);
  const submit = async () => {
    setBusy(true);
    try {
      const allocations = hand ? list.filter((d) => (alloc[d.id] ?? 0) > 0).map((d) => ({ invoiceId: d.id, amount: alloc[d.id] })) : undefined;
      const r = await post<any>("/debts/payments", { direction: "in", partnerType: "customer", partnerId: c.id, fundId: Number(fid), amount: amount ?? 0, method, note: note.trim() || undefined, idempotencyKey: key, ...(allocations?.length ? { allocations } : {}) });
      setRes(r);
      toast(r.payment?.status === "pending_approval" ? "Phiếu thu chờ chủ duyệt" : "Đã ghi phiếu thu", "ok");
    } catch { /* toast */ } finally { setBusy(false); }
  };
  if (res)
    return (
      <Modal isOpen={isOpen} onOpenChange={(o) => { onOpenChange(o); if (!o) onDone(); }} width={560} title="Đã ghi phiếu thu" subtitle={`${c.name} · ${c.code}`} footer={<Button label="Xong" variant="primary" onClick={() => { onOpenChange(false); onDone(); }} />}>
        <Banner status={res.payment?.status === "pending_approval" ? "warning" : "success"} title={`Phiếu ${res.payment?.code}: ${vnd(res.payment?.amount)}`} description={res.payment?.status === "pending_approval" ? "Số tiền lớn nên chờ chủ duyệt; công nợ chưa đổi cho tới khi duyệt." : `Phần dư chưa gạch: ${vnd(res.unapplied ?? 0)}`} collapsible={false} />
        {(res.allocations ?? []).length ? (
          <Table density="compact" idKey="id" data={res.allocations} columns={[{ key: "d", header: "Đã gạch vào", renderCell: (a: any) => <Text>{a.invoiceId ? `Hoá đơn #${a.invoiceId}` : `Hoá đơn mua #${a.billId}`}</Text> }, { key: "a", header: "Số tiền", align: "end", renderCell: (a: any) => <Text hasTabularNumbers>{vnd(a.amount)}</Text> }]} />
        ) : null}
      </Modal>
    );
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={640} title="Thu tiền công nợ" subtitle={`${c.name} · ${c.code} · còn nợ ${vnd(totalOut)}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu phiếu thu" variant="primary" isLoading={busy} isDisabled={!(amount && amount > 0) || !fid || bad} onClick={submit} /></>}>
      {!(funds.data ?? []).length && !funds.loading ? <Banner status="warning" title="Chưa có quỹ để ghi phiếu thu" description="Cần quyền xem quỹ hoặc tạo quỹ tiền mặt / ngân hàng trong màn Thu chi." collapsible={false} /> : null}
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <NumberInput label="Số tiền thu" value={amount} onChange={setAmount} units="₫" min={0} step={10000} formatValue={(v) => v.toLocaleString("vi-VN")} isRequired />
        <Selector label="Hình thức" value={method} onChange={(v) => { setMethod(v); setFund(""); }} options={[{ value: "cash", label: "Tiền mặt" }, { value: "transfer", label: "Chuyển khoản" }]} />
        <Selector label="Vào quỹ" value={fid} onChange={setFund} options={(funds.data ?? []).map((f: any) => ({ value: String(f.id), label: f.name }))} />
      </Grid>
      <VStack gap={2}>
        <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
          <Heading level={4}>Phân bổ vào hoá đơn</Heading>
          <SegmentedControl label="Cách phân bổ" size="sm" value={mode} onChange={(v) => { setMode(v); setAlloc({}); }}>
            <SegmentedControlItem value="auto" label="Tự động: cũ trước" />
            <SegmentedControlItem value="hand" label="Chọn tay" />
          </SegmentedControl>
        </HStack>
        {invs.loading ? <Spinner label="Đang tải hoá đơn" /> : list.length === 0 ? <Text type="supporting">Khách không còn hoá đơn nợ: số tiền ghi thành tiền trả trước.</Text> : (
          <Table density="compact" idKey="id" data={hand ? list : autoRows} columns={[
            { key: "code", header: "Hoá đơn", renderCell: (r: any) => <VStack gap={0}><Text weight="medium">{r.code}</Text><Text type="supporting">hạn {ymd(r.dueDate)}{r.overdueDays > 0 ? ` · quá ${r.overdueDays} ngày` : ""}</Text></VStack> },
            { key: "left", header: "Còn nợ", align: "end", renderCell: (r: any) => <Text hasTabularNumbers>{vnd(r.outstanding)}</Text> },
            { key: "t", header: "Gạch lần này", align: "end", renderCell: (r: any) => hand
              ? <NumberInput label="Gạch" isLabelHidden size="sm" width={130} value={alloc[r.id] ?? 0} onChange={(v) => setAlloc({ ...alloc, [r.id]: v ?? 0 })} min={0} formatValue={(v) => v.toLocaleString("vi-VN")} />
              : <Text hasTabularNumbers weight="semibold">{vnd(r.t)}</Text> },
          ]} />
        )}
        {bad ? <Banner status="error" title="Số gạch vượt số thu hoặc vượt số còn nợ của hoá đơn" collapsible={false} /> : <Text type="supporting">{rest > 0 ? `Dư ${vnd(rest)} chưa gạch: ghi thành tiền trả trước.` : "Đã gạch đủ số tiền thu."}</Text>}
      </VStack>
      <TextArea label="Ghi chú" isOptional rows={2} value={note} onChange={setNote} />
    </Modal>
  );
}

// ---------------------------------------------------------------- Điều chỉnh công nợ
const ADJ = [{ value: "discount", label: "Chiết khấu thanh toán" }, { value: "write_off", label: "Xoá nợ" }, { value: "offset", label: "Cấn trừ nhà cung cấp" }, { value: "return_credit", label: "Hàng trả trừ nợ" }];
export function DieuChinhDialog({ isOpen, onOpenChange, c, onDone }: OpenDlg & { c: { id: number; name: string; code: string }; onDone: () => void }) {
  const invs = useOpenInvoices(c.id, isOpen);
  const [type, setType] = useState("discount");
  const [amount, setAmount] = useState<number | null>(0);
  const [inv, setInv] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  useEffect(() => { if (isOpen) setRes(null); }, [isOpen]);
  const submit = async () => {
    setBusy(true);
    try {
      setRes(await post<any>("/debts/adjustments", { type, partnerType: "customer", partnerId: c.id, amount: amount ?? 0, reason: why.trim(), ...(inv && type !== "offset" ? { invoiceId: Number(inv) } : {}) }));
    } catch { /* toast */ } finally { setBusy(false); }
  };
  if (res)
    return (
      <Modal isOpen={isOpen} onOpenChange={(o) => { onOpenChange(o); if (!o) onDone(); }} width={520} title="Điều chỉnh công nợ" subtitle={`${c.name} · ${c.code}`} footer={<Button label="Xong" variant="primary" onClick={() => { onOpenChange(false); onDone(); }} />}>
        {res.status === "pending_approval"
          ? <Banner status="warning" title="Điều chỉnh vượt ngưỡng nên chờ chủ duyệt" description={`Yêu cầu #${res.approvalId}. Công nợ chưa đổi cho tới khi được duyệt.`} collapsible={false} />
          : <Banner status="success" title={`Đã ghi điều chỉnh ${vnd(amount)}`} description="Công nợ đã được gạch." collapsible={false} />}
      </Modal>
    );
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={600} title="Điều chỉnh công nợ" subtitle={`${c.name} · ${c.code} · công nợ ở cấp khách`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Tạo phiếu điều chỉnh" variant="primary" isLoading={busy} isDisabled={!(amount && amount > 0) || why.trim().length < 3} onClick={submit} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <Selector label="Loại điều chỉnh" value={type} onChange={setType} options={ADJ} />
        <NumberInput label="Số tiền" value={amount} onChange={setAmount} units="₫" min={0} step={10000} formatValue={(x) => x.toLocaleString("vi-VN")} isRequired />
        {type !== "offset" ? <Selector label="Hoá đơn liên quan" value={inv} onChange={setInv} placeholder="Tất cả (cũ nhất trước)" options={[{ value: "", label: "Tất cả (cũ nhất trước)" }, ...(invs.data ?? []).map((i) => ({ value: String(i.id), label: `${i.code} · còn ${vnd(i.outstanding)}` }))]} /> : null}
      </Grid>
      <TextArea label="Lý do" isRequired rows={2} value={why} onChange={setWhy} placeholder="Ví dụ: chiết khấu thanh toán sớm theo thoả thuận" status={why.trim().length >= 3 ? undefined : { type: "error", message: "Bắt buộc nhập lý do" }} />
      {type === "offset" ? <Banner status="info" title="Cấn trừ cần khách đã liên kết với nhà cung cấp" collapsible={false} /> : null}
      <Banner status="info" title="Xoá nợ / chiết khấu vượt ngưỡng cần chủ duyệt" description="Chứng từ đã phát hành không sửa; mọi thay đổi tạo phiếu điều chỉnh mới và ghi nhật ký." collapsible={false} />
    </Modal>
  );
}

// ---------------------------------------------------------------- Thu nợ qua QR (API của nhóm đơn sỉ: /debts/collect-requests)
export function QrDialog({ isOpen, onOpenChange, c, branches, invoiceIds, onDone, onManual }: OpenDlg & { c: { id: number; name: string; code: string }; branches?: { addressId: number; code: string; label: string }[]; invoiceIds?: number[]; onDone: () => void; onManual: () => void }) {
  const [req, setReq] = useState<any>(null);
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => { if (isOpen) { setReq(null); setErr(""); setUnavailable(false); } }, [isOpen]);
  const create = async () => {
    setBusy(true); setErr("");
    try {
      const body: any = invoiceIds?.length ? { customerId: c.id, mode: "selected", items: invoiceIds.map((invoiceId) => ({ invoiceId })) } : { customerId: c.id, mode: "oldest", ...(addr ? { addressId: Number(addr) } : {}) };
      setReq(await post<any>("/debts/collect-requests", body, { silent: true }));
    } catch (e: any) {
      if (e?.status === 404) setUnavailable(true); else setErr(errText(e));
    } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!req || req.status !== "pending") return;
    const h = setInterval(async () => {
      try { const r = await get<any>(`/debts/collect-requests/${req.id}`, undefined, { silent: true }); setReq(r); if (r.status !== "pending") onDone(); } catch { /* thử lại lần sau */ }
    }, 4000);
    return () => clearInterval(h);
  }, [req?.id, req?.status]); // eslint-disable-line
  const cancel = async () => { try { setReq(await post<any>(`/debts/collect-requests/${req.id}/cancel`, {})); } catch { /* toast */ } };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={560} title="Thu nợ qua mã QR" subtitle="VietQR · chờ SePay báo có để tự xác nhận"
      footer={<><Button label="Đóng" variant="ghost" onClick={() => onOpenChange(false)} />{req?.status === "pending" ? <Button label="Huỷ mã" onClick={cancel} /> : null}<Button label="Ghi nhận thu tay" variant={err || unavailable ? "primary" : "secondary"} onClick={() => { onOpenChange(false); onManual(); }} /></>}>
      {unavailable ? <Banner status="warning" title="Chưa có thu nợ qua QR trên máy chủ này" description="Dùng Ghi nhận thu tay để lập phiếu thu." collapsible={false} /> : null}
      {err ? <Banner status="warning" title="Không tạo được mã QR" description={`${err}. Nếu đã nhận tiền, bấm Ghi nhận thu tay.`} collapsible={false} /> : null}
      {!req ? (
        <VStack gap={3}>
          <Text>{invoiceIds?.length ? `Tạo mã QR cho ${invoiceIds.length} hoá đơn đã chọn.` : "Tạo mã QR cho các hoá đơn còn nợ, gạch cũ trước."}</Text>
          {!invoiceIds?.length && branches?.length ? <Selector label="Chỉ chi nhánh" isOptional value={addr} onChange={setAddr} placeholder="Tất cả chi nhánh" options={[{ value: "", label: "Tất cả chi nhánh" }, ...branches.map((b) => ({ value: String(b.addressId), label: `${b.code} · ${b.label}` }))]} /> : null}
          <HStack><Button label="Tạo mã QR" variant="primary" isLoading={busy} onClick={create} /></HStack>
        </VStack>
      ) : (
        <HStack gap={5} wrap="wrap" vAlign="center" hAlign="center">
          {req.qrPayload ? <QrImage value={req.qrPayload} size={200} label={`QR thu nợ ${req.code}`} /> : null}
          <VStack gap={2} maxWidth={260}>
            <VStack gap={0}><Text type="supporting">Số tiền</Text><Text type="large" weight="semibold" hasTabularNumbers>{vnd(req.amount)}</Text></VStack>
            <VStack gap={0}><Text type="supporting">Nội dung chuyển khoản</Text><Text weight="medium">{req.code}</Text></VStack>
            {req.bank ? <VStack gap={0}><Text type="supporting">Tài khoản nhận</Text><Text>{req.bank.name ?? req.bank.bin} · {req.bank.account}</Text></VStack> : null}
            <HStack gap={2} vAlign="center">
              {req.status === "paid" ? <><Icon icon={CheckCircle2} color="success" /><Text>Đã nhận {vnd(req.paidAmount)}{req.shortfall ? `, thiếu ${vnd(req.shortfall)}` : ""}{req.unapplied ? `, dư ${vnd(req.unapplied)}` : ""}</Text></>
                : req.status === "pending" ? <><Spinner size="sm" label="Đang chờ" /><Text type="supporting">Đang chờ khách chuyển khoản (hết hạn {req.expiresAt ? new Date(req.expiresAt).toLocaleString("vi-VN") : ""})</Text></>
                : <Badge label={req.status === "expired" ? "Mã đã hết hạn" : "Đã huỷ"} variant="warning" />}
            </HStack>
          </VStack>
        </HStack>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- Điều chỉnh điểm
export function DieuChinhDiemDialog({ isOpen, onOpenChange, c, onDone }: OpenDlg & { c: { id: number; name: string; code: string; points: number }; onDone: () => void }) {
  const [v, setV] = useState<number | null>(50);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await post(`/customers/${c.id}/loyalty/adjust`, { points: v, note: why.trim() }); toast("Đã ghi bút toán điểm", "ok"); onDone(); onOpenChange(false); } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={460} title="Điều chỉnh điểm" subtitle={`${c.name} · ${c.code} · hiện có ${c.points.toLocaleString("vi-VN")} điểm`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Ghi bút toán" variant="primary" isLoading={busy} isDisabled={!v || why.trim().length < 3} onClick={save} /></>}>
      <NumberInput label="Số điểm (âm là trừ)" value={v} onChange={setV} isIntegerOnly />
      <TextArea label="Lý do" isRequired rows={2} value={why} onChange={setWhy} />
      <Text type="supporting">Sổ điểm bất biến: ghi thêm một dòng, không sửa dòng cũ. Cần quyền điều chỉnh điểm.</Text>
    </Modal>
  );
}

// ---------------------------------------------------------------- Xác nhận có lý do (ngừng, ẩn danh…)
export function LyDoDialog({ isOpen, onOpenChange, title, subtitle, confirm, danger, minLen = 3, onSubmit, children }: OpenDlg & { title: string; subtitle?: string; confirm: string; danger?: boolean; minLen?: number; onSubmit: (reason: string) => Promise<void>; children?: React.ReactNode }) {
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isOpen) setWhy(""); }, [isOpen]);
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={480} title={title} subtitle={subtitle}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label={confirm} variant={danger ? "destructive" : "primary"} isLoading={busy} isDisabled={why.trim().length < minLen} onClick={async () => { setBusy(true); try { await onSubmit(why.trim()); onOpenChange(false); } catch { /* toast */ } finally { setBusy(false); } }} /></>}>
      {children}
      <TextArea label="Lý do" isRequired rows={2} value={why} onChange={setWhy} />
    </Modal>
  );
}

// ---------------------------------------------------------------- Nhập / Xuất / Cột
export const ALL_COLS: [string, string][] = [["code", "Mã khách"], ["name", "Tên khách"], ["phone", "Điện thoại"], ["group", "Nhóm khách"], ["area", "Khu vực"], ["owner", "Phụ trách"], ["debt", "Nợ hiện tại"], ["sales", "Tổng bán"], ["last", "Mua gần nhất"], ["points", "Điểm"], ["status", "Trạng thái"]];
export const DEFAULT_COLS = ["code", "name", "phone", "group", "debt", "sales", "points"];
const LS = "hm_kh_cols";
export const loadCols = (): string[] => { try { const v = JSON.parse(localStorage.getItem(LS) ?? ""); return Array.isArray(v) && v.length ? v : DEFAULT_COLS; } catch { return DEFAULT_COLS; } };
const saveCols = (c: string[]) => { try { localStorage.setItem(LS, JSON.stringify(c)); } catch { /* bộ nhớ bị chặn */ } };
const EXPORT_KEYS: Record<string, string> = { code: "code", name: "name", group: "group", phone: "phone", area: "area", owner: "owner", sales: "spend", debt: "debt", last: "lastPurchase", points: "points", status: "active" };

export function CotDialog({ isOpen, onOpenChange, cols, setCols, canDebt }: OpenDlg & { cols: string[]; setCols: (c: string[]) => void; canDebt: boolean }) {
  const list = ALL_COLS.filter(([k]) => canDebt || k !== "debt");
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={440} title="Cột hiển thị" subtitle="Lưu theo máy này; cột Tên luôn hiện"
      footer={<><Button label="Mặc định" variant="ghost" onClick={() => { setCols(DEFAULT_COLS); saveCols(DEFAULT_COLS); }} /><Button label="Xong" variant="primary" onClick={() => onOpenChange(false)} /></>}>
      <CheckboxList label="Cột hiển thị" isLabelHidden value={cols} onChange={(v) => { const n = v.includes("name") ? v : ["name", ...v]; setCols(n); saveCols(n); }}>
        {list.map(([v, l]) => <CheckboxListItem key={v} value={v} label={l} isDisabled={v === "name"} />)}
      </CheckboxList>
    </Modal>
  );
}

export function XuatDialog({ isOpen, onOpenChange, filters, sort, total, selected, canDebt }: OpenDlg & { filters: Filters; sort: string; total: number; selected: number[]; canDebt: boolean }) {
  const [scope, setScope] = useState(selected.length ? "sel" : "filter");
  const [fmt, setFmt] = useState("xlsx");
  const [cols, setCols] = useState<string[]>(["code", "name", "group", "phone", "sales", "debt", "last"]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isOpen) setScope(selected.length ? "sel" : "filter"); }, [isOpen, selected.length]);
  const run = async () => {
    setBusy(true);
    const base = scope === "all" ? { status: "all" } : filterQuery(filters);
    const ok = await downloadFile("/customers/export", { ...base, sort, format: fmt, cols: cols.map((k) => EXPORT_KEYS[k]).filter((k) => canDebt || k !== "debt").join(","), ids: scope === "sel" ? selected.join(",") : undefined }, `khach-hang.${fmt}`);
    setBusy(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={560} title="Xuất danh sách khách" subtitle="Xuất toàn bộ kết quả lọc từ máy chủ, không chỉ các dòng đã tải"
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Xuất file" variant="primary" isLoading={busy} icon={<Icon icon={Download} />} onClick={run} /></>}>
      <RadioList label="Phạm vi" value={scope} onChange={setScope}>
        <RadioListItem value="filter" label="Theo bộ lọc hiện tại" description={`${total.toLocaleString("vi-VN")} khách`} />
        <RadioListItem value="sel" label="Các dòng đã chọn" description={`${selected.length} khách`} isDisabled={!selected.length} />
        <RadioListItem value="all" label="Toàn bộ khách, kể cả ngừng hoạt động" />
      </RadioList>
      <SegmentedControl label="Định dạng" size="sm" value={fmt} onChange={setFmt}><SegmentedControlItem value="xlsx" label=".xlsx" /><SegmentedControlItem value="csv" label=".csv" /></SegmentedControl>
      <CheckboxList label="Cột xuất" value={cols} onChange={setCols}>
        {ALL_COLS.filter(([k]) => canDebt || k !== "debt").map(([v, l]) => <CheckboxListItem key={v} value={v} label={l} />)}
      </CheckboxList>
      <Banner status="info" title="SĐT và email che theo quyền" description="Thiếu quyền xem thông tin cá nhân thì cột Điện thoại xuất dạng đã che; cột công nợ chỉ có khi bạn được xem công nợ." collapsible={false} />
    </Modal>
  );
}

export function NhapDialog({ isOpen, onOpenChange, onDone }: OpenDlg & { onDone: () => void }) {
  const [kind, setKind] = useState("retail_customers");
  const [file, setFile] = useState<File | File[] | null>(null);
  const [mode, setMode] = useState("skip");
  const [pv, setPv] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const f = Array.isArray(file) ? file[0] : file;
  useEffect(() => { if (isOpen) { setFile(null); setPv(null); } }, [isOpen]);
  useEffect(() => { setPv(null); if (!f) return; const fd = new FormData(); fd.append("file", f); fd.append("mode", mode); (async () => { setBusy(true); try { setPv(await api(`/imports/${kind}/preview`, { method: "POST", body: fd })); } catch { setFile(null); } finally { setBusy(false); } })(); }, [f, kind]); // eslint-disable-line
  const commit = async () => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append("file", f); fd.append("mode", mode);
      const r = await api<any>(`/imports/${kind}/commit`, { method: "POST", body: fd });
      toast(`Đã nhập ${r.created} khách mới${r.updated ? `, cập nhật ${r.updated}` : ""}`, "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const s = pv?.summary;
  const errors = (pv?.rows ?? []).filter((r: any) => r.errors.length);
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={640} title="Nhập khách từ file Excel" subtitle="Tối đa 1.000 dòng mỗi lần; dùng lúc go-live để nhập khách và điểm đầu kỳ"
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label={s ? `Nhập ${s.create + (mode === "update" ? s.exists : 0)} dòng hợp lệ` : "Nhập"} variant="primary" isLoading={busy} isDisabled={!s || s.create + (mode === "update" ? s.exists : 0) === 0} onClick={commit} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <Selector label="Loại khách trong file" value={kind} onChange={setKind} options={[{ value: "retail_customers", label: "Khách lẻ (kèm điểm đầu kỳ)" }, { value: "customers", label: "Khách sỉ (kèm địa chỉ giao)" }]} />
        <Selector label="Dòng trùng khách đã có" value={mode} onChange={setMode} options={[{ value: "skip", label: "Bỏ qua" }, { value: "update", label: "Cập nhật" }]} />
      </Grid>
      <HStack gap={3} wrap="wrap">
        <Button label="Tải file mẫu .xlsx" size="sm" variant="ghost" icon={<Icon icon={Download} />} onClick={() => downloadFile(`/imports/${kind}/template.xlsx`, {}, "mau-nhap-khach.xlsx")} />
      </HStack>
      <FileInput label="File Excel" mode="dropzone" accept=".xlsx,.csv" value={file} onChange={setFile} placeholder="Kéo thả file vào đây hoặc bấm để chọn" />
      {busy && !pv ? <Spinner label="Đang kiểm tra file" /> : null}
      {s ? (
        <VStack gap={2}>
          <Heading level={4}>Kết quả kiểm tra</Heading>
          <Table density="compact" idKey="k" data={[
            { k: "ok", label: "Khách mới, hợp lệ", n: s.create, v: "success" },
            { k: "dup", label: mode === "update" ? "Trùng khách đã có (sẽ cập nhật)" : "Trùng khách đã có (bỏ qua)", n: s.exists, v: "warning" },
            { k: "err", label: "Lỗi (thiếu tên, SĐT sai…)", n: s.error, v: "error" },
          ]} columns={[{ key: "label", header: "Nhóm dòng" }, { key: "n", header: "Số dòng", align: "end", renderCell: (r: any) => <Badge label={String(r.n)} variant={r.v} /> }]} />
          {errors.length ? <Table density="compact" idKey="line" data={errors.slice(0, 8)} columns={[{ key: "line", header: "Dòng" }, { key: "label", header: "Khách" }, { key: "errors", header: "Lỗi", renderCell: (r: any) => <Text type="supporting">{r.errors.join("; ")}</Text> }]} /> : null}
        </VStack>
      ) : <Text type="supporting">Chưa chọn file. Quá 1.000 dòng hoặc sai định dạng sẽ báo lỗi ở đây.</Text>}
    </Modal>
  );
}

export { navigate, errCode, useCompact };
