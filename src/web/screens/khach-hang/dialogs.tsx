// Hộp thoại Khách hàng (Astryx): Thêm / Sửa khách, Thu tiền, Điều chỉnh công nợ, Thu nợ QR, Điều chỉnh điểm, Nhập / Xuất / Cột, Xác nhận có lý do.
import { TAX_TYPES, TAX_TYPE_LABEL, guessTaxType, vatBpForTaxType, vatRateText, type TaxType } from "../../../worker/lib/customer-vat";
import { useEffect, useMemo, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DateInput } from "@astryxdesign/core/DateInput";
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
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Plus, Trash2, CheckCircle2, Download } from "lucide-react";
import { api, get, post, put, items } from "../../api";
import { toast } from "../../components/toast";
import { FormWizardDialog } from "../../components/FormWizardDialog";
import { QrImage } from "../../components/QrImage";
import { downloadFile } from "../../download";
import { navigate } from "../../router";
import { useAuth, useCan } from "../../store";
import { uuid, NUM_LOCALE, todayVN } from "../../format";
import { Modal, errCode, errText, useCompact, vnd, ymd, useLoad } from "./kit";
import { getGroups, getUsers, filterQuery, type Filters } from "./data";
import { SkeletonRows } from "../../components/skeleton";
import { MoneyBox } from "../../components/money-box";

type OpenDlg = { isOpen: boolean; onOpenChange: (o: boolean) => void };
const digits = (s: string) => s.replace(/\D/g, "");
const shiftYmd = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86400_000).toISOString().slice(0, 10);

export type OpeningDebtEntry = {
  kind: "invoice" | "adjustment";
  id: number;
  code: string;
  amount: number;
  absAmount: number;
  issueDate: string;
  dueDate: string | null;
  note: string;
  editable: boolean;
  lockReason: string | null;
  usedAmount: number;
};

/** Trạng thái khoá sổ số dư đầu kỳ (chỉ tải khi người dùng có quyền debt.write và hộp thoại đang mở). */
function useOpeningLock(enabled: boolean) {
  return useLoad(async () => (enabled ? await get<{ locked: boolean }>("/debts/opening-balances/status", undefined, { silent: true }).catch(() => ({ locked: false })) : { locked: true }), [enabled]);
}

/** Khối nhập số dư nợ đầu kỳ 2 chiều (1 ô MoneyBox nhận trực tiếp số âm/dương, đúng quy ước: âm = khách nợ, dương = mình nợ khách). */
function OpeningDebtFields({
  amount, onAmount, issueDate, onIssueDate, dueDate, onDueDate, note, onNote,
  isOptional = true, showCancelReason = false, cancelReason = "", onCancelReason,
}: {
  amount: number | null;
  onAmount: (v: number | null) => void;
  issueDate: string;
  onIssueDate: (v: string) => void;
  dueDate: string;
  onDueDate: (v: string) => void;
  note: string;
  onNote: (v: string) => void;
  isOptional?: boolean;
  showCancelReason?: boolean;
  cancelReason?: string;
  onCancelReason?: (v: string) => void;
}) {
  const n = amount ?? 0;
  const status = n < 0
    ? { type: "error" as const, message: `Khách đang nợ cửa hàng ${vnd(-n)}` }
    : n > 0
      ? { type: "success" as const, message: `Cửa hàng đang nợ khách (dư có) ${vnd(n)}` }
      : undefined;
  return (
    <VStack gap={3}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <MoneyBox
          label="Số dư nợ đầu kỳ"
          isOptional={isOptional}
          allowEmpty
          allowNegative
          value={amount}
          onChange={onAmount}
          placeholder="0"
          status={status}
          description={status ? undefined : "Âm (-) = khách đang nợ; dương (+) = cửa hàng nợ khách."}
        />
        {n !== 0 ? (
          <DateInput label="Ngày chốt nợ" value={issueDate as any} onChange={(v: any) => v && onIssueDate(String(v).slice(0, 10))} />
        ) : null}
      </Grid>
      {n !== 0 ? (
        <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
          {n < 0 ? (
            <DateInput label="Hạn thanh toán" value={dueDate as any} onChange={(v: any) => v && onDueDate(String(v).slice(0, 10))} />
          ) : null}
          <TextInput label="Ghi chú đầu kỳ" isOptional value={note} onChange={onNote} placeholder={n < 0 ? "Số dư nợ đầu kỳ" : "Số dư có đầu kỳ"} />
        </Grid>
      ) : null}
      {showCancelReason ? (
        <TextInput
          label="Lý do huỷ số dư đầu kỳ"
          isRequired
          value={cancelReason}
          onChange={(v) => onCancelReason?.(v)}
          placeholder="Ví dụ: nhập nhầm khách, đã đối soát lại"
          status={cancelReason.trim().length >= 3 ? undefined : { type: "error", message: "Nhập tối thiểu 3 ký tự để huỷ khoản đầu kỳ" }}
        />
      ) : null}
    </VStack>
  );
}

/** Kiểm trùng SĐT / MST khi gõ trên MỌI khách (GET /customers/check-duplicate) — chỉ cảnh báo; ưu tiên trùng MST rồi trùng SĐT. */
function useDuplicate(phone: string, taxCode: string, excludeId?: number) {
  const [hit, setHit] = useState<{ id: number; code: string; name: string; type: string; active: boolean; hasTaxCode?: boolean; reason: string } | null>(null);
  useEffect(() => {
    const p = digits(phone), t = taxCode.replace(/\s/g, "");
    if (p.length < 8 && t.length < 8) { setHit(null); return; }
    let live = true;
    const h = setTimeout(() => {
      get<any>("/customers/check-duplicate", { phone: p.length >= 8 ? p : undefined, taxCode: t.length >= 8 ? t : undefined, excludeId }, { silent: true })
        .then((r) => { if (live) setHit(r.matches?.find((m: any) => m.reason === "tax_code") ?? r.matches?.find((m: any) => m.active) ?? r.matches?.[0] ?? null); })
        .catch(() => {});
    }, 350);
    return () => { live = false; clearTimeout(h); };
  }, [phone, taxCode, excludeId]);
  return hit;
}

/** Cảnh báo trùng MST: một công ty thường chỉ có một MST; chi nhánh nên thêm vào hồ sơ đã có thay vì tạo khách mới. */
function TrungMst({ dup, onOpen }: { dup: { id: number; code: string; name: string; reason: string } | null; onOpen?: () => void }) {
  if (!dup || dup.reason !== "tax_code") return null;
  return (
    <Banner status="warning" collapsible={false} title={`MST này đã có ở khách ${dup.code} · ${dup.name}`}
      description="Một công ty thường chỉ có một MST. Nếu đây là chi nhánh mới, hãy thêm cơ sở vào hồ sơ đã có để công nợ gộp chung."
      endContent={<Button label={`Mở ${dup.code}`} size="sm" onClick={() => { onOpen?.(); navigate(`/khach-hang/${dup.id}`); }} />} />
  );
}

// ---------------------------------------------------------------- Thêm khách (một biểu mẫu cho mọi khách)
type BranchRow = { code: string; label: string; address: string; recvName: string; recvPhone: string };
const newBranch = (n: number): BranchRow => ({ code: "", label: n === 0 ? "Cơ sở chính" : `Chi nhánh ${n + 1}`, address: "", recvName: "", recvPhone: "" });

const useOwners = () => {
  const me = useAuth().user?.id;
  return useLoad(async () => { try { const r: any = await getUsers(); return ((r.items ?? []) as any[]).map((u) => ({ value: String(u.id), label: u.id === me ? `${u.fullName} (tôi)` : u.fullName })); } catch { return []; } }, [me]);
};

const HONORIFICS = [{ value: "", label: "Quý khách (mặc định)" }, { value: "anh", label: "Anh" }, { value: "chị", label: "Chị" }, { value: "cô", label: "Cô" }, { value: "chú", label: "Chú" }, { value: "bác", label: "Bác" }, { value: "anh/chị", label: "Anh/chị" }];
const GENDERS = [{ value: "female", label: "Nữ" }, { value: "male", label: "Nam" }, { value: "other", label: "Khác" }];

const EMPTY_FORM = { name: "", phone: "", email: "", birthday: "", gender: "", area: "", address: "", note: "", groupId: "", consent: false, taxCode: "", taxType: "", billing: "", terms: 15, code: "", owner: "", honorific: "" };

export function ThemKhachDialog({ isOpen, onOpenChange, onCreated }: OpenDlg & { onCreated: (c: any) => void }) {
  const can = useCan();
  const compact = useCompact();
  const groups = useLoad(async () => (await getGroups()).items, []);
  const owners = useOwners();
  const openLock = useOpeningLock(can("debt.write") && isOpen);
  const showOpening = can("debt.write") && !openLock.loading && !openLock.data?.locked;
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [more, setMore] = useState(false);
  const [f, setF] = useState(EMPTY_FORM);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [openAmt, setOpenAmt] = useState<number | null>(null);
  const [openIssue, setOpenIssue] = useState(() => todayVN());
  const [openDue, setOpenDue] = useState(() => todayVN(15));
  const [openDueTouched, setOpenDueTouched] = useState(false);
  const [openNote, setOpenNote] = useState("");
  useEffect(() => { if (isOpen) setStep(0); }, [isOpen]);
  const set = (p: Partial<typeof f>) => {
    setF((x) => {
      const next = { ...x, ...p };
      if (p.terms !== undefined && !openDueTouched) setOpenDue(shiftYmd(openIssue, Math.max(0, next.terms)));
      return next;
    });
  };
  const setBr = (i: number, p: Partial<BranchRow>) => setBranches(branches.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const dup = useDuplicate(f.phone, f.taxCode);
  // PR 4b: hai khách cùng KHÔNG có MST không dùng chung SĐT (máy chủ từ chối, gợi ý gộp) → khoá Lưu sớm; có MST thì chỉ cảnh báo
  const blocked = !!dup && dup.reason === "phone" && dup.active && !dup.hasTaxCode && !f.taxCode.trim();
  // PR 4b: mọi nhóm dùng được cho mọi khách; bỏ trống → máy chủ chọn nhóm mặc định (có MST / chi nhánh → Sỉ cấp 1, còn lại Khách lẻ)
  const opts = (groups.data ?? []).map((g) => ({ value: String(g.id), label: g.name }));
  const canSave = !!f.name.trim() && branches.every((b) => b.address.trim().length >= 3) && !blocked;
  const reset = () => {
    setF(EMPTY_FORM); setBranches([]); setMore(false); setStep(0);
    const t = todayVN(); setOpenAmt(null); setOpenIssue(t); setOpenDue(shiftYmd(t, EMPTY_FORM.terms)); setOpenDueTouched(false); setOpenNote("");
  };
  const save = async (again: boolean) => {
    setBusy(true);
    try {
      const contacts: any[] = [];
      const addresses = branches.map((b, i) => {
        let idx: number | undefined;
        if (b.recvName.trim()) { idx = contacts.length; contacts.push({ name: b.recvName.trim(), phone: b.recvPhone.trim() || undefined, role: "Nhận hàng", isReceiver: true }); }
        return { ...(b.code.trim() ? { code: b.code.trim().toUpperCase() } : {}), label: b.label.trim() || `Chi nhánh ${i + 1}`, address: b.address.trim(), ...(idx !== undefined ? { receiverContactIndex: idx } : {}), isDefault: i === 0 };
      });
      const opt = (v: string) => v.trim() || undefined;
      const body: any = {
        name: f.name.trim(), phone: opt(f.phone), email: opt(f.email), taxCode: opt(f.taxCode), taxType: (f.taxType || guessTaxType(f.name, f.taxCode)) as TaxType, billingAddress: opt(f.billing), honorific: f.honorific || undefined, note: opt(f.note),
        birthday: opt(f.birthday), gender: f.gender || undefined, area: opt(f.area), address: opt(f.address), ...(f.code.trim() ? { code: f.code.trim().toUpperCase() } : {}),
        customerGroupId: f.groupId ? Number(f.groupId) : undefined, ownerUserId: f.owner ? Number(f.owner) : undefined, marketingConsent: f.consent ? { source: "store" } : undefined,
        paymentTermsDays: f.terms,
        contacts, addresses,
        ...(showOpening && openAmt && openAmt !== 0
          ? { openingDebt: { amount: openAmt, issueDate: openIssue || undefined, ...(openAmt < 0 && openDue ? { dueDate: openDue } : {}), ...(opt(openNote) ? { note: opt(openNote) } : {}) } }
          : {}),
      };
      const r = await post<any>("/customers", body);
      toast(`Đã tạo khách ${r.code}`, "ok");
      onCreated(r);
      if (again) reset(); else { reset(); onOpenChange(false); }
    } catch { /* toast do api hiển thị */ } finally { setBusy(false); }
  };
  const resolvedTax = (f.taxType || guessTaxType(f.name, f.taxCode)) as TaxType;
  const debtSummary = !showOpening || !openAmt
    ? "0 ₫ (chưa ghi nhận)"
    : openAmt < 0
      ? `Khách nợ cửa hàng ${vnd(-openAmt)}`
      : `Cửa hàng nợ khách (dư có) ${vnd(openAmt)}`;
  const validateStep = (idx: number) => {
    if (idx === 0) {
      if (!f.name.trim()) return "Nhập tên khách hàng trước khi tiếp tục.";
      if (blocked) return `SĐT trùng khách ${dup?.code ?? ""} đang hoạt động.`;
    }
    if (idx === 2 && !branches.every((b) => b.address.trim().length >= 3)) {
      return "Mỗi chi nhánh cần địa chỉ giao từ 3 ký tự trở lên.";
    }
    return null;
  };
  const sub = (t: string) => <Heading level={4}>{t}</Heading>;
  return (
    <FormWizardDialog
      isOpen={isOpen}
      onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}
      width={620}
      title="Thêm khách hàng"
      subtitle="Chỉ cần tên và SĐT ở Bước 1 — có thể bấm Lưu ngay hoặc Tiếp tục để nhập công nợ đầu kỳ & chi nhánh."
      step={step}
      onStepChange={setStep}
      onValidateStep={validateStep}
      submitLabel="Lưu"
      submitDisabled={!canSave}
      isSubmitting={busy}
      onSubmit={() => void save(false)}
      extraActions={
        step < 2 ? (
          <Button label="Lưu" variant="secondary" isLoading={busy} isDisabled={!canSave || busy} onClick={() => void save(false)} />
        ) : (
          <Button label="Lưu và thêm tiếp" variant="secondary" isDisabled={!canSave || busy} onClick={() => void save(true)} />
        )
      }
      steps={[
        {
          key: "info",
          label: "Thông tin",
          content: (
            <>
              {can("b2b.write") ? null : <Banner status="error" title="Bạn không có quyền thêm khách" collapsible={false} />}
              <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                <TextInput label="Tên khách hàng" isRequired value={f.name} onChange={(v) => set({ name: v })} placeholder="Ví dụ: Chị Quỳnh Anh, Nhà hàng Sen Hồ Tây" />
                <TextInput label="Số điện thoại" type="tel" value={f.phone} onChange={(v) => set({ phone: v })}
                  status={dup && dup.reason === "phone" ? { type: blocked ? "error" : "warning", message: `Trùng khách ${dup.code} ${dup.name}${blocked ? ". Mở hồ sơ đó thay vì tạo mới." : ". Kiểm tra lại trước khi lưu."}` } : undefined} />
                <Selector label="Nhóm khách" value={f.groupId} onChange={(v) => set({ groupId: v })} placeholder={f.taxCode.trim() || branches.length > 0 ? "Mặc định: Sỉ cấp 1" : "Mặc định: Khách lẻ"} options={opts} description="Nhóm quyết định bảng giá và tích điểm." />
                <TaxTypeField value={resolvedTax} auto={!f.taxType} onChange={(v) => set({ taxType: v })} />
                <TextInput label="Mã số thuế" value={f.taxCode} onChange={(v) => set({ taxCode: v })} description="Dùng để xuất hoá đơn GTGT."
                  status={dup && dup.reason === "tax_code" ? { type: "warning", message: `Trùng MST của ${dup.code} ${dup.name}` } : undefined} />
                <TextInput label="Email" type="email" value={f.email} onChange={(v) => set({ email: v })} description="Nhận hoá đơn điện tử." />
              </Grid>
              <TrungMst dup={dup} onOpen={() => onOpenChange(false)} />
            </>
          ),
        },
        {
          key: "debt",
          label: "Công nợ đầu kỳ",
          isOptional: true,
          content: (
            <>
              {showOpening ? (
                <OpeningDebtFields
                  amount={openAmt}
                  onAmount={setOpenAmt}
                  issueDate={openIssue}
                  onIssueDate={(d) => { setOpenIssue(d); if (!openDueTouched) setOpenDue(shiftYmd(d, Math.max(0, f.terms))); }}
                  dueDate={openDue}
                  onDueDate={(d) => { setOpenDue(d); setOpenDueTouched(true); }}
                  note={openNote}
                  onNote={setOpenNote}
                />
              ) : (
                <Banner status="info" collapsible={false} title="Không áp dụng nhập số dư đầu kỳ" description={can("debt.write") ? "Sổ số dư đầu kỳ đã khoá — bạn vẫn đặt kỳ hạn thanh toán bên dưới." : "Tài khoản chưa có quyền ghi công nợ."} />
              )}
              <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                <NumberInput label="Kỳ hạn thanh toán" value={f.terms} onChange={(v) => set({ terms: v ?? 0 })} units="ngày" min={0} />
                <TextInput label="Địa chỉ xuất hoá đơn" value={f.billing} onChange={(v) => set({ billing: v })} />
              </Grid>
            </>
          ),
        },
        {
          key: "branches",
          label: "Chi nhánh & Lưu",
          isOptional: true,
          content: (
            <>
              <VStack gap={3}>
                <HStack justify="between" vAlign="center" gap={2} wrap="wrap">{sub("Chi nhánh / địa chỉ giao")}<Button label="Thêm chi nhánh" size="sm" icon={<Icon icon={Plus} />} onClick={() => setBranches([...branches, newBranch(branches.length)])} /></HStack>
                {branches.length === 0 ? <Text type="supporting">Chưa có. Thêm khi khách có nhiều nơi nhận hàng; mã tự sinh dạng KH-xxxx-CN01.</Text> : null}
                {branches.map((b, i) => (
                  <Card key={i} variant="muted" padding={3}>
                    <VStack gap={2}>
                      <HStack justify="between" vAlign="center"><Text weight="semibold">{b.label.trim() || `Chi nhánh ${i + 1}`}</Text><IconButton label={`Bỏ chi nhánh ${i + 1}`} tooltip="Bỏ chi nhánh" icon={<Icon icon={Trash2} />} size="sm" variant="ghost" onClick={() => setBranches(branches.filter((_, j) => j !== i))} /></HStack>
                      <Grid columns={{ minWidth: 180, max: compact ? 1 : 2 }} gap={2}>
                        <TextInput label="Tên chi nhánh" size="sm" value={b.label} onChange={(v) => setBr(i, { label: v })} />
                        <TextInput label="Mã chi nhánh" size="sm" value={b.code} onChange={(v) => setBr(i, { code: v })} />
                        <TextInput label="Địa chỉ giao" size="sm" isRequired value={b.address} onChange={(v) => setBr(i, { address: v })} />
                        <TextInput label="Người nhận hàng" size="sm" value={b.recvName} onChange={(v) => setBr(i, { recvName: v })} />
                        <TextInput label="SĐT người nhận" size="sm" type="tel" value={b.recvPhone} onChange={(v) => setBr(i, { recvPhone: v })} />
                      </Grid>
                    </VStack>
                  </Card>
                ))}
              </VStack>
              <Collapsible isOpen={more} onOpenChange={setMore} chevronPosition="start" trigger={<Text weight="semibold">Thông tin cá nhân &amp; phụ trách (mã khách, ngày sinh, ghi chú)</Text>}>
                <VStack gap={3} paddingBlockStart={3}>
                  <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                    {(owners.data ?? []).length ? <Selector label="Nhân viên phụ trách" value={f.owner} onChange={(v) => set({ owner: v })} placeholder="Chưa gán" options={owners.data ?? []} /> : null}
                    <TextInput label="Mã khách" value={f.code} onChange={(v) => set({ code: v })} description="Để trống: hệ thống tự sinh KH-xxxx." />
                    <Selector label="Ngôn xưng trong tin nhắn" value={f.honorific} onChange={(v) => set({ honorific: v })} options={HONORIFICS} />
                    <TextInput label="Ngày sinh" value={f.birthday} onChange={(v) => set({ birthday: v })} placeholder="YYYY-MM-DD hoặc MM-DD" />
                    <Selector label="Giới tính" value={f.gender} onChange={(v) => set({ gender: v })} placeholder="Chọn" options={GENDERS} />
                    <TextInput label="Khu vực (quận)" value={f.area} onChange={(v) => set({ area: v })} placeholder="Ví dụ: Hoàn Kiếm" />
                    <TextInput label="Địa chỉ" value={f.address} onChange={(v) => set({ address: v })} />
                  </Grid>
                  <Switch label="Khách đồng ý nhận ưu đãi" value={f.consent} onChange={(v) => set({ consent: v })} description="Chỉ bật khi khách đã đồng ý (NĐ 13). Hệ thống ghi thời điểm và nguồn đồng ý." />
                  <TextArea label="Ghi chú" rows={2} value={f.note} onChange={(v) => set({ note: v })} />
                </VStack>
              </Collapsible>
              <Divider />
              <MetadataList columns={1} label={{ width: 140 }}>
                <MetadataListItem label="Khách hàng">{f.name.trim() || "—"}{f.phone.trim() ? ` · ${f.phone.trim()}` : ""}</MetadataListItem>
                <MetadataListItem label="Thuế GTGT">{TAX_TYPE_LABEL[resolvedTax]} ({vatRateText(vatBpForTaxType(resolvedTax))})</MetadataListItem>
                <MetadataListItem label="Số dư đầu kỳ">{debtSummary}</MetadataListItem>
                <MetadataListItem label="Chi nhánh">{branches.length ? `${branches.length} chi nhánh` : "Mặc định"}</MetadataListItem>
              </MetadataList>
            </>
          ),
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Sửa khách (một biểu mẫu, PUT /customers/:id)
/** Loại khách theo thuế GTGT (góp ý khách 12/12/2026): quyết định thuế cả đơn — Công ty/HTX → KKKNT, Hộ kinh doanh / Cá nhân → 5%. */
function TaxTypeField({ value, auto, onChange }: { value: TaxType; auto?: boolean; onChange: (v: TaxType) => void }) {
  const bp = vatBpForTaxType(value);
  return (
    <Selector label="Loại khách (thuế)" value={value} onChange={(v) => v && onChange(v as TaxType)} data-testid="cust-tax-type"
      options={TAX_TYPES.map((t) => ({ value: t, label: TAX_TYPE_LABEL[t] }))}
      description={`${auto ? "Tự đoán theo tên và MST. " : ""}Thuế GTGT trên đơn: ${vatRateText(bp)}${bp === -2 ? " (không kê khai, tính nộp thuế GTGT)" : ""}.`} />
  );
}

export function SuaKhachDialog({ isOpen, onOpenChange, c, onDone }: OpenDlg & { c: any; onDone: () => void }) {
  const owners = useOwners();
  const groups = useLoad(async () => (await getGroups()).items, []);
  const can = useCan();
  const init = { code: c.code as string, renameBranches: false, name: c.name, phone: c.phone ?? "", email: c.email ?? "", taxCode: c.taxCode ?? "", taxType: (c.taxType ?? "personal") as string, billing: c.billingAddress ?? "", note: c.note ?? "", area: c.area ?? "", birthday: c.birthday ?? "", gender: c.gender ?? "", address: c.address ?? "", groupId: c.customerGroupId ? String(c.customerGroupId) : "", consent: !!c.marketingConsentAt, owner: c.ownerUserId ? String(c.ownerUserId) : "", honorific: c.honorific ?? "" };
  const [f, setF] = useState(init);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isOpen) setStep(0); }, [isOpen]);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const dup = useDuplicate(f.phone, f.taxCode, c.id);
  const opts = (groups.data ?? []).map((g) => ({ value: String(g.id), label: g.name }));
  const masked = (s: string) => s.includes("*");

  // Số dư nợ đầu kỳ của khách có sẵn (chỉ hiện khi có quyền debt.write và chưa khoá đầu kỳ)
  const odInfo = c.openingDebts as { locked: boolean; entries: OpeningDebtEntry[] } | undefined;
  const odEntries = odInfo?.entries ?? [];
  const single = odEntries.length === 1 ? odEntries[0] : null;
  const canEditOpening = can("debt.write") && !!odInfo && !odInfo.locked;
  const editableInline = canEditOpening && (odEntries.length === 0 || !!single?.editable);
  const defTerms = Math.max(0, Number(c.paymentTermsDays ?? 15));
  const initOpenAmt = single ? single.amount : null;
  const initOpenIssue = single?.issueDate ?? todayVN();
  const initOpenDue = single?.dueDate ?? shiftYmd(initOpenIssue, defTerms);
  const initOpenNote = single?.note ?? "";
  const [openAmt, setOpenAmt] = useState<number | null>(initOpenAmt);
  const [openIssue, setOpenIssue] = useState(initOpenIssue);
  const [openDue, setOpenDue] = useState(initOpenDue);
  const [openNote, setOpenNote] = useState(initOpenNote);
  const [cancelReason, setCancelReason] = useState("");
  const curAmt = openAmt ?? 0;
  const cancellingOpening = editableInline && !!single && curAmt === 0;
  const openingChanged = editableInline && (
    curAmt !== (initOpenAmt ?? 0) ||
    (curAmt !== 0 && (openIssue !== initOpenIssue || (curAmt < 0 && openDue !== initOpenDue) || openNote.trim() !== initOpenNote.trim()))
  );
  const canSave = !!f.name.trim() && (!cancellingOpening || cancelReason.trim().length >= 3);

  const save = async () => {
    setBusy(true);
    try {
      const body: any = { version: c.version };
      const str = (k: keyof typeof f, key: string) => { const v = String(f[k]).trim(); if (v !== String(init[k]).trim() && !masked(String(init[k]))) body[key] = v || null; };
      str("name", "name"); str("phone", "phone"); str("email", "email"); str("taxCode", "taxCode"); str("billing", "billingAddress"); str("note", "note"); str("area", "area"); str("birthday", "birthday"); str("address", "address");
      if (body.name === null) delete body.name;
      if (f.taxType !== init.taxType) body.taxType = f.taxType;
      if (f.gender !== init.gender) body.gender = f.gender || null;
      if (f.honorific !== init.honorific) body.honorific = f.honorific || null;
      if (f.groupId && f.groupId !== init.groupId) body.customerGroupId = Number(f.groupId);
      if (f.owner !== init.owner) body.ownerUserId = f.owner ? Number(f.owner) : null;
      if (f.consent !== init.consent) body.marketingConsent = f.consent ? { source: "store" } : null;
      if (f.code.trim().toUpperCase() !== c.code) Object.assign(body, { code: f.code.trim().toUpperCase(), renameBranches: f.renameBranches });
      if (Object.keys(body).length > 1 || !openingChanged) {
        await put(`/customers/${c.id}`, body);
      }
      if (openingChanged) {
        if (!single && curAmt !== 0) {
          await post(`/customers/${c.id}/opening-debt`, {
            amount: curAmt, issueDate: openIssue || undefined,
            ...(curAmt < 0 && openDue ? { dueDate: openDue } : {}),
            ...(openNote.trim() ? { note: openNote.trim() } : {}),
          });
        } else if (single && curAmt !== 0) {
          await api(`/customers/${c.id}/opening-debt/${single.kind}/${single.id}`, {
            method: "PATCH",
            body: {
              amount: curAmt, issueDate: openIssue || undefined,
              ...(curAmt < 0 && openDue ? { dueDate: openDue } : {}),
              note: openNote.trim(),
            },
          });
        } else if (single && curAmt === 0) {
          await api(`/customers/${c.id}/opening-debt/${single.kind}/${single.id}`, {
            method: "DELETE",
            body: { reason: cancelReason.trim() },
          });
        }
      }
      toast("Đã lưu thông tin khách", "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const validateStep = (idx: number) => {
    if (idx === 0 && !f.name.trim()) return "Nhập tên khách hàng trước khi tiếp tục.";
    if (idx === 1 && cancellingOpening && cancelReason.trim().length < 3) return "Nhập lý do tối thiểu 3 ký tự để huỷ số dư đầu kỳ.";
    return null;
  };
  const openingSummary = !canEditOpening
    ? "Theo sổ công nợ"
    : !editableInline
      ? (single ? `${single.code} (đã phát sinh giao dịch)` : `${odEntries.length} chứng từ đầu kỳ`)
      : curAmt < 0
        ? `Khách nợ cửa hàng ${vnd(-curAmt)}`
        : curAmt > 0
          ? `Cửa hàng nợ khách ${vnd(curAmt)}`
          : single
            ? "Huỷ số dư đầu kỳ về 0 ₫"
            : "0 ₫";
  return (
    <FormWizardDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={620}
      title="Sửa thông tin khách"
      subtitle={`${c.name} · ${c.code}`}
      step={step}
      onStepChange={setStep}
      allowStepClick
      onValidateStep={validateStep}
      submitLabel="Lưu"
      submitDisabled={!canSave}
      isSubmitting={busy}
      onSubmit={() => void save()}
      extraActions={step < 2 ? <Button label="Lưu" variant="secondary" isLoading={busy} isDisabled={!canSave || busy} onClick={() => void save()} /> : undefined}
      steps={[
        {
          key: "info",
          label: "Thông tin",
          content: (
            <>
              <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                <TextInput label="Tên khách hàng" isRequired value={f.name} onChange={(v) => set({ name: v })} />
                <TextInput label="Số điện thoại" type="tel" value={f.phone} onChange={(v) => set({ phone: v })} status={dup && dup.reason === "phone" ? { type: "warning", message: `Trùng SĐT của ${dup.code} ${dup.name}` } : undefined} />
                <TextInput label="Mã số thuế" value={f.taxCode} onChange={(v) => set({ taxCode: v })} status={dup && dup.reason === "tax_code" ? { type: "warning", message: `Trùng MST của ${dup.code} ${dup.name}` } : undefined} />
                <TaxTypeField value={f.taxType as TaxType} onChange={(v) => set({ taxType: v })} />
                <TextInput label="Email" type="email" value={f.email} onChange={(v) => set({ email: v })} />
                <Selector label="Nhóm khách" value={f.groupId} onChange={(v) => set({ groupId: v })} options={opts} />
                {(owners.data ?? []).length ? <Selector label="Nhân viên phụ trách" value={f.owner} onChange={(v) => set({ owner: v })} placeholder="Chưa gán" options={[{ value: "", label: "Chưa gán" }, ...(owners.data ?? [])]} /> : null}
              </Grid>
              <TrungMst dup={dup} onOpen={() => onOpenChange(false)} />
            </>
          ),
        },
        {
          key: "debt",
          label: "Công nợ đầu kỳ",
          status: cancellingOpening && cancelReason.trim().length < 3 ? "error" : undefined,
          content: (
            <>
              {canEditOpening ? (
                <VStack gap={3}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Heading level={4}>Số dư nợ đầu kỳ</Heading>
                    {single ? <Badge label={`${single.code} · Đầu kỳ`} variant="info" /> : null}
                  </HStack>
                  {editableInline ? (
                    <OpeningDebtFields
                      amount={openAmt}
                      onAmount={setOpenAmt}
                      issueDate={openIssue}
                      onIssueDate={(d) => { setOpenIssue(d); if (!single?.dueDate) setOpenDue(shiftYmd(d, defTerms)); }}
                      dueDate={openDue}
                      onDueDate={setOpenDue}
                      note={openNote}
                      onNote={setOpenNote}
                      showCancelReason={cancellingOpening}
                      cancelReason={cancelReason}
                      onCancelReason={setCancelReason}
                    />
                  ) : (
                    <Banner
                      status="info"
                      collapsible={false}
                      title={single ? `Chứng từ đầu kỳ ${single.code} (${vnd(single.absAmount)}) đã phát sinh giao dịch` : `Khách có ${odEntries.length} chứng từ số dư đầu kỳ`}
                      description={single?.lockReason ? `${single.lockReason}. Xem hoặc xử lý tiếp tại tab Công nợ.` : "Xem chi tiết hoặc sửa từng khoản tại tab Công nợ."}
                    />
                  )}
                </VStack>
              ) : (
                <Banner status="info" collapsible={false} title="Không chỉnh sửa số dư đầu kỳ" description="Số dư đầu kỳ đã khoá hoặc tài khoản chưa có quyền cập nhật công nợ." />
              )}
              <TextInput label="Địa chỉ xuất hoá đơn" value={f.billing} onChange={(v) => set({ billing: v })} />
            </>
          ),
        },
        {
          key: "extra",
          label: "Địa chỉ & Khác",
          content: (
            <>
              <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                <TextInput label="Địa chỉ" value={f.address} onChange={(v) => set({ address: v })} />
                <TextInput label="Khu vực (quận)" value={f.area} onChange={(v) => set({ area: v })} />
                <TextInput label="Ngày sinh" value={f.birthday} onChange={(v) => set({ birthday: v })} placeholder="YYYY-MM-DD hoặc MM-DD" />
                <Selector label="Giới tính" value={f.gender} onChange={(v) => set({ gender: v })} placeholder="Chọn" options={GENDERS} />
                <Selector label="Ngôn xưng trong tin nhắn" value={f.honorific} onChange={(v) => set({ honorific: v })} options={HONORIFICS} />
              </Grid>
              {can("b2b.approve") ? (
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
              <TextArea label="Ghi chú" rows={2} value={f.note} onChange={(v) => set({ note: v })} />
              <Switch label="Khách đồng ý nhận ưu đãi" value={f.consent} onChange={(v) => set({ consent: v })} />
              <Divider />
              <MetadataList columns={1} label={{ width: 140 }}>
                <MetadataListItem label="Khách hàng">{f.name.trim()} · {f.code.trim().toUpperCase()}</MetadataListItem>
                <MetadataListItem label="Thuế GTGT">{TAX_TYPE_LABEL[f.taxType as TaxType] ?? f.taxType}</MetadataListItem>
                <MetadataListItem label="Số dư đầu kỳ">{openingSummary}</MetadataListItem>
              </MetadataList>
            </>
          ),
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Xoá khách (chỉ khi chưa có lịch sử; có lịch sử → Ngừng hoạt động / Ẩn danh)
export function XoaKhachDialog({ isOpen, onOpenChange, c, onDeleted, onChanged }: OpenDlg & { c: any; onDeleted: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ message: string; suggestions: string[] } | null>(null);
  const [why, setWhy] = useState("");
  useEffect(() => { if (isOpen) { setBlocked(null); setWhy(""); } }, [isOpen]);
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } finally { setBusy(null); } };
  const del = () => run("del", async () => {
    try {
      await api(`/customers/${c.id}`, { method: "DELETE", body: { version: c.version, reason: why.trim() || undefined }, silent: true });
      toast(`Đã xoá khách ${c.code}`, "ok");
      onOpenChange(false); onDeleted();
    } catch (e) {
      if (errCode(e) === "customer_has_history") setBlocked({ message: errText(e), suggestions: (e as any).details?.suggestions ?? [] });
      else toast(errText(e), "error");
    }
  });
  const off = () => run("off", async () => {
    try {
      try { await put(`/customers/${c.id}`, { version: c.version, active: false }, { silent: true }); }
      catch (e) { if (errCode(e) === "has_open_b2b_documents") await put(`/customers/${c.id}`, { version: c.version, active: false, confirmOpenDocs: true }); else throw e; }
      toast("Đã ngừng hoạt động khách", "ok"); onOpenChange(false); onChanged();
    } catch (e) { toast(errText(e), "error"); }
  });
  const anon = () => run("anon", async () => {
    try { await post(`/customers/${c.id}/anonymize`, { version: c.version, reason: why.trim() }); toast("Đã ẩn danh hồ sơ", "ok"); onOpenChange(false); onChanged(); } catch { /* toast */ }
  });
  const can = (k: string) => blocked?.suggestions.includes(k);
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={520} title={blocked ? "Không xoá được khách này" : "Xoá khách hàng"} subtitle={`${c.name} · ${c.code}`}
      footer={blocked ? (
        <>
          <Button label="Đóng" variant="ghost" onClick={() => onOpenChange(false)} />
          {can("anonymize") ? <Button label="Ẩn danh NĐ 13" variant="destructive" isLoading={busy === "anon"} isDisabled={why.trim().length < 3 || !!busy} onClick={anon} /> : null}
          {can("deactivate") ? <Button label="Ngừng hoạt động" variant="primary" isLoading={busy === "off"} isDisabled={!!busy} onClick={off} /> : null}
        </>
      ) : (
        <><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Xoá khách hàng" variant="destructive" isLoading={busy === "del"} onClick={del} /></>
      )}>
      {blocked ? (
        <VStack gap={3}>
          <Banner status="warning" title="Khách đã có lịch sử giao dịch" description={blocked.message} collapsible={false} />
          {can("deactivate") ? <Text><Text weight="semibold">Ngừng hoạt động:</Text> ẩn khách khỏi bán hàng và danh sách mặc định, giữ nguyên đơn, hoá đơn, công nợ. Kích hoạt lại được.</Text> : null}
          {can("anonymize") ? (
            <VStack gap={2}>
              <Text><Text weight="semibold">Ẩn danh NĐ 13:</Text> xoá tên, SĐT, email, địa chỉ theo yêu cầu của khách; huỷ điểm còn lại; lịch sử đơn giữ để đối soát. Không hoàn tác.</Text>
              <TextArea label="Lý do ẩn danh" rows={2} value={why} onChange={setWhy} description="Cần nhập khi chọn Ẩn danh (tối thiểu 3 ký tự)." placeholder="Ví dụ: khách yêu cầu xoá dữ liệu qua điện thoại" />
            </VStack>
          ) : null}
          {!blocked.suggestions.length ? <Text type="supporting">Hồ sơ đã ngừng hoạt động; không còn thao tác nào khác.</Text> : null}
        </VStack>
      ) : (
        <VStack gap={3}>
          <Banner status="error" title="Xoá hẳn, không hoàn tác" description="Chỉ xoá được khách chưa có đơn, hoá đơn, báo giá, điểm, phiếu thu hay công nợ. Liên hệ, chi nhánh và giá riêng của khách bị xoá cùng." collapsible={false} />
          <TextArea label="Lý do" isOptional rows={2} value={why} onChange={setWhy} placeholder="Ví dụ: tạo nhầm, trùng hồ sơ" />
        </VStack>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- Kỳ hạn nợ
export function HanMucDialog({ isOpen, onOpenChange, c, onDone }: OpenDlg & { c: any; onDone: () => void }) {
  const [terms, setTerms] = useState<number | null>(c.paymentTermsDays ?? 0);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await put(`/customers/${c.id}`, { version: c.version, paymentTermsDays: terms ?? 0 });
      toast("Đã lưu kỳ hạn nợ", "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={420} title="Đổi kỳ hạn nợ" subtitle={`${c.name} · ${c.code}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} onClick={save} /></>}>
      <NumberInput label="Kỳ hạn thanh toán" value={terms} onChange={setTerms} units="ngày" min={0} />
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
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [key] = useState(() => uuid());
  const list = invs.data ?? [];
  const totalOut = list.reduce((s, d) => s + d.outstanding, 0);
  useEffect(() => {
    if (!isOpen) return;
    setRes(null); setStep(0); setMode(presetInvoiceIds?.length ? "hand" : "auto");
    const pre = list.filter((d) => presetInvoiceIds?.includes(d.id));
    if (pre.length) { setAlloc(Object.fromEntries(pre.map((d) => [d.id, d.outstanding]))); setAmount(pre.reduce((s, d) => s + d.outstanding, 0)); }
    else if (!amount) setAmount(totalOut);
  }, [isOpen, invs.data]); // eslint-disable-line
  const fid = fund || String((funds.data ?? []).find((f: any) => (method === "transfer" ? f.type === "bank" : f.type === "cash"))?.id ?? funds.data?.[0]?.id ?? "");
  const fundName = (funds.data ?? []).find((f: any) => String(f.id) === fid)?.name ?? "—";
  const hand = mode === "hand";
  const allocSum = Object.values(alloc).reduce((s, v) => s + v, 0);
  const rest = hand ? (amount ?? 0) - allocSum : Math.max(0, (amount ?? 0) - totalOut);
  const bad = hand && (allocSum > (amount ?? 0) || list.some((d) => (alloc[d.id] ?? 0) > d.outstanding));
  const canPay = !!(amount && amount > 0) && !!fid && !bad;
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
  const validateStep = (idx: number) => {
    if (idx === 0) {
      if (!(amount && amount > 0)) return "Nhập số tiền thu lớn hơn 0.";
      if (!fid) return "Chọn quỹ để ghi phiếu thu.";
    }
    if (idx === 1 && bad) return "Số gạch vượt số thu hoặc vượt số còn nợ của hoá đơn.";
    return null;
  };
  return (
    <FormWizardDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={620}
      title="Thu tiền công nợ"
      subtitle={`${c.name} · ${c.code} · còn nợ ${vnd(totalOut)}`}
      step={step}
      onStepChange={setStep}
      onValidateStep={validateStep}
      submitLabel="Lưu phiếu thu"
      submitDisabled={!canPay}
      isSubmitting={busy}
      onSubmit={() => void submit()}
      extraActions={step === 0 ? <Button label="Lưu phiếu thu" variant="secondary" isLoading={busy} isDisabled={!canPay || busy} onClick={() => void submit()} /> : undefined}
      steps={[
        {
          key: "amount",
          label: "Số tiền & Quỹ",
          content: (
            <>
              {!(funds.data ?? []).length && !funds.loading ? <Banner status="warning" title="Chưa có quỹ để ghi phiếu thu" description="Cần quyền xem quỹ hoặc tạo quỹ tiền mặt / ngân hàng trong màn Tiền mặt." collapsible={false} /> : null}
              <MoneyBox label="Số tiền thu" value={amount} onChange={setAmount} min={0} isRequired />
              <SegmentedControl label="Hình thức" value={method} onChange={(v) => { setMethod(v); setFund(""); }}>
                <SegmentedControlItem value="cash" label="Tiền mặt" />
                <SegmentedControlItem value="transfer" label="Chuyển khoản" />
              </SegmentedControl>
              <Selector label="Vào quỹ" value={fid} onChange={setFund} options={(funds.data ?? []).map((f: any) => ({ value: String(f.id), label: f.name }))} />
              <TextArea label="Ghi chú" rows={2} value={note} onChange={setNote} />
              <Banner status="info" collapsible={false} title={list.length ? `Còn ${list.length} hoá đơn mở (${vnd(totalOut)})` : "Khách không còn hoá đơn nợ"} description={list.length ? "Mặc định tự động gạch hoá đơn cũ nhất trước. Bấm Tiếp tục nếu muốn xem hoặc chọn tay từng hoá đơn." : "Số tiền thu sẽ ghi thành tiền trả trước (dư có)."} />
            </>
          ),
        },
        {
          key: "alloc",
          label: "Phân bổ & Lưu",
          content: (
            <>
              <VStack gap={2}>
                <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
                  <Heading level={4}>Phân bổ vào hoá đơn</Heading>
                  <SegmentedControl label="Cách phân bổ" size="sm" value={mode} onChange={(v) => { setMode(v); setAlloc({}); }}>
                    <SegmentedControlItem value="auto" label="Tự động: cũ trước" />
                    <SegmentedControlItem value="hand" label="Chọn tay" />
                  </SegmentedControl>
                </HStack>
                {invs.loading ? <SkeletonRows rows={3} height={44} label="Đang tải hoá đơn" /> : list.length === 0 ? <Text type="supporting">Khách không còn hoá đơn nợ: số tiền ghi thành tiền trả trước.</Text> : (
                  <Table density="compact" idKey="id" data={hand ? list : autoRows} columns={[
                    { key: "code", header: "Hoá đơn", renderCell: (r: any) => <VStack gap={0}><Text weight="medium">{r.code}</Text><Text type="supporting">hạn {ymd(r.dueDate)}{r.overdueDays > 0 ? ` · quá ${r.overdueDays} ngày` : ""}</Text></VStack> },
                    { key: "left", header: "Còn nợ", align: "end", renderCell: (r: any) => <Text hasTabularNumbers>{vnd(r.outstanding)}</Text> },
                    { key: "t", header: "Gạch lần này", align: "end", renderCell: (r: any) => hand
                      ? <MoneyBox label="Gạch" isLabelHidden size="sm" width={130} value={alloc[r.id] ?? 0} onChange={(v) => setAlloc({ ...alloc, [r.id]: v ?? 0 })} min={0} />
                      : <Text hasTabularNumbers weight="semibold">{vnd(r.t)}</Text> },
                  ]} />
                )}
                {bad ? <Banner status="error" title="Số gạch vượt số thu hoặc vượt số còn nợ của hoá đơn" collapsible={false} /> : <Text type="supporting">{rest > 0 ? `Dư ${vnd(rest)} chưa gạch: ghi thành tiền trả trước.` : "Đã gạch đủ số tiền thu."}</Text>}
              </VStack>
              <Divider />
              <MetadataList columns={1} label={{ width: 130 }}>
                <MetadataListItem label="Khách hàng">{c.name} · {c.code}</MetadataListItem>
                <MetadataListItem label="Số tiền thu">{vnd(amount ?? 0)}</MetadataListItem>
                <MetadataListItem label="Hình thức">{method === "transfer" ? "Chuyển khoản" : "Tiền mặt"} · {fundName}</MetadataListItem>
              </MetadataList>
            </>
          ),
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Nhập / Sửa số dư nợ đầu kỳ (Hồ sơ khách → Công nợ)
export function SoDuDauKyDialog({ isOpen, onOpenChange, c, entry, onDone }: OpenDlg & { c: { id: number; name: string; code: string; paymentTermsDays?: number }; entry?: OpeningDebtEntry | null; onDone: () => void }) {
  const defTerms = Math.max(0, Number(c.paymentTermsDays ?? 15));
  const [amount, setAmount] = useState<number | null>(entry ? entry.amount : null);
  const [issueDate, setIssueDate] = useState(() => entry?.issueDate ?? todayVN());
  const [dueDate, setDueDate] = useState(() => entry?.dueDate ?? shiftYmd(entry?.issueDate ?? todayVN(), defTerms));
  const [dueTouched, setDueTouched] = useState(!!entry?.dueDate);
  const [note, setNote] = useState(entry?.note ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    const t = entry?.issueDate ?? todayVN();
    setAmount(entry ? entry.amount : null);
    setIssueDate(t);
    setDueDate(entry?.dueDate ?? shiftYmd(t, defTerms));
    setDueTouched(!!entry?.dueDate);
    setNote(entry?.note ?? "");
  }, [isOpen, entry?.id, entry?.kind]); // eslint-disable-line
  const valid = !!(amount && amount !== 0);
  const save = async () => {
    if (!amount) return;
    setBusy(true);
    try {
      const payload = {
        amount,
        issueDate: issueDate || undefined,
        ...(amount < 0 && dueDate ? { dueDate } : {}),
        ...(note.trim() || entry ? { note: note.trim() } : {}),
      };
      if (entry) {
        await api(`/customers/${c.id}/opening-debt/${entry.kind}/${entry.id}`, { method: "PATCH", body: payload });
        toast("Đã cập nhật số dư nợ đầu kỳ", "ok");
      } else {
        await post(`/customers/${c.id}/opening-debt`, payload);
        toast("Đã ghi nhận số dư nợ đầu kỳ", "ok");
      }
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={560} title={entry ? `Sửa số dư đầu kỳ · ${entry.code}` : "Nhập số dư nợ đầu kỳ"} subtitle={`${c.name} · ${c.code}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu" variant="primary" isLoading={busy} isDisabled={!valid} onClick={save} /></>}>
      <OpeningDebtFields
        amount={amount}
        onAmount={setAmount}
        issueDate={issueDate}
        onIssueDate={(d) => { setIssueDate(d); if (!dueTouched) setDueDate(shiftYmd(d, defTerms)); }}
        dueDate={dueDate}
        onDueDate={(d) => { setDueDate(d); setDueTouched(true); }}
        note={note}
        onNote={setNote}
        isOptional={false}
      />
    </Modal>
  );
}

// ---------------------------------------------------------------- Hoàn tiền dư có cho khách (direction = 'out')
export function HoanTienDialog({ isOpen, onOpenChange, c, maxCredit, onDone }: OpenDlg & { c: { id: number; name: string; code: string }; maxCredit: number; onDone: () => void }) {
  const funds = useLoad(async () => items<any>(await get("/funds", undefined, { silent: true }).catch(() => [])).filter((f) => f.active && ["cash", "bank"].includes(f.type)), []);
  const [amount, setAmount] = useState<number | null>(maxCredit);
  const [method, setMethod] = useState("cash");
  const [fund, setFund] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => uuid());
  useEffect(() => { if (isOpen) { setAmount(maxCredit); setNote(""); setKey(uuid()); } }, [isOpen, maxCredit]);
  const fid = fund || String((funds.data ?? []).find((f: any) => (method === "transfer" ? f.type === "bank" : f.type === "cash"))?.id ?? funds.data?.[0]?.id ?? "");
  const valid = !!(amount && amount > 0 && amount <= maxCredit && fid);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await post<any>("/debts/payments", {
        direction: "out", partnerType: "customer", partnerId: c.id, fundId: Number(fid),
        amount: amount ?? 0, method, note: note.trim() || `Hoàn tiền dư có ${c.name}`, idempotencyKey: key,
      });
      toast(r.payment?.status === "pending_approval" ? "Phiếu hoàn tiền chờ chủ duyệt" : `Đã hoàn ${vnd(amount)} cho khách`, "ok");
      onDone(); onOpenChange(false);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={540} title="Hoàn tiền dư có cho khách" subtitle={`${c.name} · ${c.code} · dư có khả dụng ${vnd(maxCredit)}`}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu phiếu hoàn tiền" variant="primary" isLoading={busy} isDisabled={!valid} onClick={submit} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <MoneyBox label="Số tiền hoàn" value={amount} onChange={setAmount} min={0} max={maxCredit} isRequired description={`Tối đa ${vnd(maxCredit)}`} />
        <Selector label="Hình thức" value={method} onChange={(v) => { setMethod(v); setFund(""); }} options={[{ value: "cash", label: "Tiền mặt" }, { value: "transfer", label: "Chuyển khoản" }]} />
        <Selector label="Từ quỹ" value={fid} onChange={setFund} options={(funds.data ?? []).map((f: any) => ({ value: String(f.id), label: f.name }))} />
      </Grid>
      <TextArea label="Ghi chú" isOptional rows={2} value={note} onChange={setNote} placeholder="Ví dụ: hoàn lại tiền ứng trước đầu kỳ" />
    </Modal>
  );
}

// ---------------------------------------------------------------- Điều chỉnh công nợ
const ADJ = [{ value: "discount", label: "Chiết khấu thanh toán" }, { value: "write_off", label: "Xoá nợ" }, { value: "offset", label: "Cấn trừ nhà cung cấp" }, { value: "return_credit", label: "Cấn trừ dư có vào hoá đơn" }];
export function DieuChinhDialog({ isOpen, onOpenChange, c, defaultType, defaultAmount, onDone }: OpenDlg & { c: { id: number; name: string; code: string }; defaultType?: string; defaultAmount?: number; onDone: () => void }) {
  const invs = useOpenInvoices(c.id, isOpen);
  const [type, setType] = useState(defaultType ?? "discount");
  const [amount, setAmount] = useState<number | null>(defaultAmount ?? 0);
  const [inv, setInv] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  useEffect(() => { if (isOpen) { setRes(null); setType(defaultType ?? "discount"); setAmount(defaultAmount ?? 0); setWhy(defaultType === "return_credit" ? "Cấn trừ dư có vào hoá đơn" : ""); } }, [isOpen, defaultType, defaultAmount]);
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
        <MoneyBox label="Số tiền" value={amount} onChange={setAmount} min={0} isRequired />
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
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={460} title="Điều chỉnh điểm" subtitle={`${c.name} · ${c.code} · hiện có ${c.points.toLocaleString(NUM_LOCALE)} điểm`}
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
        <RadioListItem value="filter" label="Theo bộ lọc hiện tại" description={`${total.toLocaleString(NUM_LOCALE)} khách`} />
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
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const f = Array.isArray(file) ? file[0] : file;
  useEffect(() => { if (isOpen) { setFile(null); setPv(null); setStep(0); } }, [isOpen]);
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
  const readyCount = s ? s.create + (mode === "update" ? s.exists : 0) : 0;
  const errors = (pv?.rows ?? []).filter((r: any) => r.errors.length);
  return (
    <FormWizardDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={620}
      title="Nhập khách từ file Excel"
      subtitle="Tối đa 1,000 dòng mỗi lần; dùng lúc chuyển đổi dữ liệu để nhập khách và điểm đầu kỳ"
      step={step}
      onStepChange={setStep}
      onValidateStep={(idx) => (idx === 0 && !s ? "Chọn file Excel và chờ kiểm tra xong trước khi tiếp tục." : null)}
      nextDisabled={busy || !s}
      submitLabel={s ? `Nhập ${readyCount} dòng hợp lệ` : "Nhập"}
      submitDisabled={!s || readyCount === 0}
      isSubmitting={busy}
      onSubmit={() => void commit()}
      steps={[
        {
          key: "upload",
          label: "Chọn file",
          content: (
            <>
              <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                <Selector label="Mẫu file" value={kind} onChange={setKind} options={[{ value: "retail_customers", label: "Khách cá nhân (kèm điểm đầu kỳ)" }, { value: "customers", label: "Khách có MST, chi nhánh" }]} />
                <Selector label="Dòng trùng khách đã có" value={mode} onChange={setMode} options={[{ value: "skip", label: "Bỏ qua" }, { value: "update", label: "Cập nhật" }]} />
              </Grid>
              <HStack gap={3} wrap="wrap">
                <Button label="Tải file mẫu .xlsx" size="sm" variant="ghost" icon={<Icon icon={Download} />} onClick={() => downloadFile(`/imports/${kind}/template.xlsx`, {}, "mau-nhap-khach.xlsx")} />
              </HStack>
              <FileInput label="File Excel" mode="dropzone" accept=".xlsx,.csv" value={file} onChange={setFile} placeholder="Kéo thả file vào đây hoặc bấm để chọn" />
              {busy && !pv ? <Spinner label="Đang kiểm tra file" /> : null}
              {s ? <Banner status="success" collapsible={false} title={`Đã đọc xong: ${readyCount} dòng sẵn sàng nhập`} description={`${s.create} mới · ${s.exists} trùng · ${s.error} lỗi. Bấm Tiếp tục để xem chi tiết và xác nhận nhập.`} /> : <Text type="supporting">Chưa chọn file. Quá 1,000 dòng hoặc sai định dạng sẽ báo lỗi ở đây.</Text>}
            </>
          ),
        },
        {
          key: "review",
          label: "Kiểm tra & Nhập",
          content: s ? (
            <>
              <Table density="compact" idKey="k" data={[
                { k: "ok", label: "Khách mới, hợp lệ", n: s.create, v: "success" },
                { k: "dup", label: mode === "update" ? "Trùng khách đã có (sẽ cập nhật)" : "Trùng khách đã có (bỏ qua)", n: s.exists, v: "warning" },
                { k: "err", label: "Lỗi (thiếu tên, SĐT sai…)", n: s.error, v: "error" },
              ]} columns={[{ key: "label", header: "Nhóm dòng" }, { key: "n", header: "Số dòng", align: "end", renderCell: (r: any) => <Badge label={String(r.n)} variant={r.v} /> }]} />
              {errors.length ? <Table density="compact" idKey="line" data={errors.slice(0, 8)} columns={[{ key: "line", header: "Dòng" }, { key: "label", header: "Khách" }, { key: "errors", header: "Lỗi", renderCell: (r: any) => <Text type="supporting">{r.errors.join("; ")}</Text> }]} /> : null}
              <Divider />
              <MetadataList columns={1} label={{ width: 130 }}>
                <MetadataListItem label="Tệp nguồn">{f?.name ?? "—"}</MetadataListItem>
                <MetadataListItem label="Mẫu dữ liệu">{kind === "retail_customers" ? "Khách cá nhân" : "Khách có MST, chi nhánh"}</MetadataListItem>
                <MetadataListItem label="Dòng trùng">{mode === "update" ? "Cập nhật đè" : "Bỏ qua"}</MetadataListItem>
              </MetadataList>
            </>
          ) : <Text type="supporting">Quay lại bước 1 để chọn file Excel.</Text>,
        },
      ]}
    />
  );
}

export { navigate, errCode, useCompact };
