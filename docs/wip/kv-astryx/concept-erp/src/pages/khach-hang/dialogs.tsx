// Hộp thoại nhóm khách hàng: Thu tiền / Điều chỉnh / QR (màn 5), Thêm khách (6), Nhập / Xuất / Cột (7).
import { useState } from "react";
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { DateInput } from "@astryxdesign/core/DateInput";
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
import { Link } from "@astryxdesign/core/Link";
import { Download, Plus, CheckCircle2 } from "lucide-react";
import { HOA_DON_NO, NHOM_OPTIONS } from "./data";
import { useCompact, vnd } from "./kit";

const qr = stylex.create({
  on: { backgroundColor: colorVars["--color-background-inverted"] },
  off: { backgroundColor: colorVars["--color-background-surface"] },
  sticky: { position: "sticky", bottom: "calc(-1 * var(--container-padding-block-end, 0px))", backgroundColor: colorVars["--color-background-surface"], zIndex: 1 },
  bleed: {
    marginInlineStart: "calc(-1 * var(--container-padding-inline-start, 0px))",
    marginInlineEnd: "calc(-1 * var(--container-padding-inline-end, 0px))",
    marginBlockStart: "calc(-1 * var(--container-padding-block-start, 0px))",
  },
});

export function Modal({ isOpen, onOpenChange, title, subtitle, width = 560, footer, children }: { isOpen: boolean; onOpenChange: (o: boolean) => void; title: string; subtitle?: string; width?: number; footer?: ReactNode; children: ReactNode }) {
  const compact = useCompact();
  if (compact)
    return (
      <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange} label={title} height="tall" padding={4} purpose="form">
        <VStack gap={4}>
          <VStack gap={0.5}><Heading level={2}>{title}</Heading>{subtitle ? <Text type="supporting">{subtitle}</Text> : null}</VStack>
          {children}
          <VStack gap={0} paddingBlock={3} xstyle={qr.sticky}><HStack gap={2} justify="end" wrap="wrap">{footer}</HStack></VStack>
        </VStack>
      </BottomSheet>
    );
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} purpose="form" width={width} maxHeight="90dvh">
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} xstyle={qr.bleed} />
      <Section variant="transparent" padding={4}><VStack gap={4}>{children}</VStack></Section>
      <Section variant="transparent" padding={4} dividers={["top"]} xstyle={qr.sticky}><HStack gap={2} justify="end" wrap="wrap">{footer}</HStack></Section>
    </Dialog>
  );
}

const HINH_THUC = [{ value: "ck", label: "Chuyển khoản" }, { value: "tm", label: "Tiền mặt" }, { value: "the", label: "Quẹt thẻ" }];
const QUY = [{ value: "q1", label: "Tài khoản ngân hàng chính" }, { value: "q2", label: "Quỹ tiền mặt cửa hàng" }];

export function ThuTienDialog({ isOpen, onOpenChange, mode, locked = false }: { isOpen: boolean; onOpenChange: (o: boolean) => void; mode: "si" | "le"; locked?: boolean }) {
  const [amount, setAmount] = useState<number | null>(mode === "si" ? 4000000 : 320000);
  const [alloc, setAlloc] = useState("auto");
  const [ht, setHt] = useState("ck");
  const [quy, setQuy] = useState("q1");
  const rows = mode === "si" ? HOA_DON_NO : [{ code: "HD000127", branch: "—", date: "27/11/2026", due: "04/12/2026", total: 320000, paid: 0, left: 320000, late: 0 }];
  let rest = amount ?? 0;
  const alloced = [...rows].sort((a, b) => a.date.split("/").reverse().join("").localeCompare(b.date.split("/").reverse().join(""))).map((r) => { const t = Math.min(rest, r.left); rest -= t; return { ...r, t }; });
  const over = (amount ?? 0) >= 20000000;
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={640} title="Thu tiền công nợ" subtitle={mode === "si" ? "Nhà hàng Sen Hồ Tây · KH-0007 · dư nợ 6.215.000 ₫" : "Trần Quốc Bảo · KL-0128 · dư nợ 320.000 ₫"}
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu phiếu thu" variant="primary" isDisabled={locked || !amount} onClick={() => onOpenChange(false)} /></>}>
      {locked ? <Banner status="error" title="Kỳ 11/2026 đã khoá sổ" description="Chọn ngày thu thuộc kỳ đang mở (từ 01/12/2026) hoặc nhờ chủ mở khoá kỳ." collapsible={false} /> : null}
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <NumberInput label="Số tiền thu" value={amount} onChange={setAmount} units="₫" min={0} step={10000} formatValue={(v) => v.toLocaleString("vi-VN")} isRequired />
        <DateInput label="Ngày thu" value={locked ? "2026-11-30" : "2026-11-30"} onChange={() => {}} format="date" status={locked ? { type: "error", message: "Ngày thuộc kỳ đã khoá" } : undefined} />
        <Selector label="Hình thức" options={HINH_THUC} value={ht} onChange={setHt} />
        <Selector label="Vào quỹ" options={QUY} value={quy} onChange={setQuy} />
      </Grid>
      {mode === "si" ? (
        <VStack gap={2}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={4}>Phân bổ vào hoá đơn</Heading>
            <SegmentedControl label="Cách phân bổ" size="sm" value={alloc} onChange={setAlloc}>
              <SegmentedControlItem value="auto" label="Tự động: cũ trước" />
              <SegmentedControlItem value="hand" label="Chọn tay" />
            </SegmentedControl>
          </HStack>
          <Table density="compact" idKey="code" data={alloced} columns={[
            { key: "code", header: "Hoá đơn", renderCell: (r) => <VStack gap={0}><Text weight="medium">{r.code}</Text><Text type="supporting">{String(r.branch).slice(-4)} · hạn {r.due}</Text></VStack> },
            { key: "left", header: "Còn nợ", align: "end", renderCell: (r) => <Text hasTabularNumbers>{vnd(r.left as number)}</Text> },
            { key: "t", header: "Gạch lần này", align: "end", renderCell: (r) => alloc === "hand" ? <NumberInput label="Gạch" isLabelHidden size="sm" width={130} value={r.t as number} onChange={() => {}} min={0} formatValue={(v) => v.toLocaleString("vi-VN")} /> : <Text hasTabularNumbers weight="semibold">{vnd(r.t as number)}</Text> },
          ]} />
          <Text type="supporting">{rest > 0 ? `Dư ${vnd(rest)} chưa gạch: ghi thành tiền trả trước.` : "Đã gạch đủ số tiền thu."}</Text>
        </VStack>
      ) : null}
      {over ? <Banner status="warning" title="Phiếu thu lớn cần chủ duyệt" description="Từ 20.000.000 ₫, phiếu thu chuyển sang trạng thái chờ duyệt." collapsible={false} /> : null}
      <TextArea label="Ghi chú" isOptional rows={2} value="" onChange={() => {}} placeholder="Ví dụ: khách chuyển khoản theo sao kê tháng 11" />
    </Modal>
  );
}

export function DieuChinhDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (o: boolean) => void }) {
  const [loai, setLoai] = useState("discount");
  const [v, setV] = useState<number | null>(150000);
  const [why, setWhy] = useState("");
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={600} title="Điều chỉnh công nợ" subtitle="Nhà hàng Sen Hồ Tây · KH-0007 · công nợ ở cấp công ty mẹ"
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Tạo phiếu điều chỉnh" variant="primary" isDisabled={!why} onClick={() => onOpenChange(false)} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <Selector label="Loại điều chỉnh" value={loai} onChange={setLoai} options={[
          { value: "inc", label: "Tăng nợ" }, { value: "dec", label: "Giảm nợ" }, { value: "discount", label: "Chiết khấu thanh toán" },
          { value: "write_off", label: "Xoá nợ" }, { value: "offset", label: "Cấn trừ nhà cung cấp" }, { value: "return_credit", label: "Hàng trả trừ nợ" },
        ]} />
        <NumberInput label="Số tiền" value={v} onChange={setV} units="₫" min={0} step={10000} formatValue={(x) => x.toLocaleString("vi-VN")} isRequired />
        <Selector label="Hoá đơn liên quan" value="HD000123" onChange={() => {}} options={HOA_DON_NO.map((i) => ({ value: i.code, label: `${i.code} · ${i.branch.slice(-4)} · còn ${vnd(i.left)}` }))} />
        <DateInput label="Ngày chứng từ" value="2026-11-30" onChange={() => {}} format="date" />
      </Grid>
      <TextArea label="Lý do" isRequired rows={2} value={why} onChange={setWhy} placeholder="Ví dụ: chiết khấu thanh toán sớm 10% theo thoả thuận" status={why ? undefined : { type: "error", message: "Bắt buộc nhập lý do" }} />
      <Banner status="info" title="Điều chỉnh trên 500.000 ₫ cần chủ duyệt" description="Chứng từ đã phát hành không sửa; mọi thay đổi tạo phiếu điều chỉnh mới và ghi nhật ký." collapsible={false} />
    </Modal>
  );
}

function QrBlock({ size = 25 }: { size?: number }) {
  const cells: boolean[] = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const finder = (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
    const edge = (a: number, b: number) => a === 0 || a === 6 || b === 0 || b === 6 || (a >= 2 && a <= 4 && b >= 2 && b <= 4);
    let on: boolean;
    if (finder) { const fx = x < 7 ? x : x - (size - 7); const fy = y < 7 ? y : y - (size - 7); on = edge(fx, fy); }
    else on = ((x * 7 + y * 13 + x * y) % 5) < 2;
    cells.push(on);
  }
  return (
    <Grid columns={size} rowHeight={7} gap={0} width={size * 7}>
      {cells.map((c, i) => <VStack key={i} gap={0} xstyle={c ? qr.on : qr.off} />)}
    </Grid>
  );
}

export function QrDialog({ isOpen, onOpenChange, expired = false }: { isOpen: boolean; onOpenChange: (o: boolean) => void; expired?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={520} title="Thu nợ qua mã QR" subtitle="VietQR · chờ SePay báo có để tự xác nhận"
      footer={<><Button label="Đóng" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Xác nhận tay đã nhận tiền" isDisabled={done} onClick={() => setDone(true)} variant={expired ? "primary" : "secondary"} /></>}>
      {expired ? <Banner status="warning" title="Không lấy được trạng thái từ SePay" description="Mã đã hết hạn hoặc SePay chưa phản hồi. Nếu đã nhận tiền, bấm Xác nhận tay." collapsible={false} /> : null}
      <HStack gap={5} wrap="wrap" vAlign="center" hAlign="center">
        <QrBlock />
        <VStack gap={2} maxWidth={240}>
          <VStack gap={0}><Text type="supporting">Số tiền</Text><Text type="large" weight="semibold" hasTabularNumbers>{vnd(2140000)}</Text></VStack>
          <VStack gap={0}><Text type="supporting">Nội dung chuyển khoản</Text><Text weight="medium">HM KH0007 PT000413</Text></VStack>
          <VStack gap={0}><Text type="supporting">Tài khoản nhận</Text><Text>Ngân hàng chính · 0123 456 789</Text></VStack>
          <HStack gap={2} vAlign="center">{done ? <><Icon icon={CheckCircle2} color="success" /><Text>Đã xác nhận thu</Text></> : <><Spinner size="sm" /><Text type="supporting">Đang chờ khách chuyển khoản (hết hạn sau 14:32)</Text></>}</HStack>
        </VStack>
      </HStack>
    </Modal>
  );
}

export function DieuChinhDiemDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState<number | null>(50);
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={460} title="Điều chỉnh điểm" subtitle="Nguyễn Thị Hương · KL-0132 · hiện có 842 điểm"
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Ghi bút toán" variant="primary" onClick={() => onOpenChange(false)} /></>}>
      <NumberInput label="Số điểm (âm là trừ)" value={v} onChange={setV} isIntegerOnly />
      <TextArea label="Lý do" isRequired rows={2} value="Tặng điểm xin lỗi đơn giao chậm HD000118" onChange={() => {}} />
      <Text type="supporting">Sổ điểm bất biến: ghi thêm một dòng, không sửa dòng cũ. Cần quyền loyalty.adjust.</Text>
    </Modal>
  );
}

export function ThemKhachDialog({ isOpen, onOpenChange, initialType = "retail", dupDemo = false }: { isOpen: boolean; onOpenChange: (o: boolean) => void; initialType?: string; dupDemo?: boolean }) {
  const [type, setType] = useState(initialType);
  const [phone, setPhone] = useState(dupDemo ? "0912 345 678" : "");
  const [limit, setLimit] = useState<number | null>(initialType === "b2b" ? 60000000 : 0);
  const [nợ, setNo] = useState(false);
  const [ncc, setNcc] = useState(false);
  const dup = phone.replace(/\s/g, "") === "0912345678";
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={760} title="Thêm khách hàng" subtitle="Lẻ: cá nhân. Sỉ: công ty mẹ + chi nhánh giao. Biểu mẫu đổi theo loại."
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu và thêm tiếp" /><Button label="Lưu" variant="primary" isDisabled={dup} onClick={() => onOpenChange(false)} /></>}>
      <SegmentedControl label="Loại khách" value={type} onChange={setType} layout="fill">
        <SegmentedControlItem value="retail" label="Khách lẻ" />
        <SegmentedControlItem value="b2b" label="Khách sỉ" />
      </SegmentedControl>
      {type === "retail" ? (
        <VStack gap={4}>
          <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
            <TextInput label="Họ tên" isRequired value="" onChange={() => {}} placeholder="Ví dụ: Phạm Quỳnh Anh" />
            <TextInput label="Số điện thoại" isRequired type="tel" value={phone} onChange={setPhone} status={dup ? { type: "warning", message: "Trùng khách KL-0132 Nguyễn Thị Hương. Mở hồ sơ đó?" } : undefined} />
            <DateInput label="Ngày sinh" isOptional value={undefined} onChange={() => {}} format="date" placeholder="Chọn ngày" />
            <Selector label="Giới tính" isOptional value="" onChange={() => {}} placeholder="Chọn" options={[{ value: "f", label: "Nữ" }, { value: "m", label: "Nam" }, { value: "o", label: "Khác" }]} />
            <TextInput label="Email" isOptional type="email" value="" onChange={() => {}} />
            <Selector label="Khu vực (quận)" isOptional value="" onChange={() => {}} placeholder="Chọn quận" options={["Ba Đình", "Hoàn Kiếm", "Tây Hồ", "Cầu Giấy", "Đống Đa", "Hai Bà Trưng"].map((v) => ({ value: v, label: v }))} />
            <Selector label="Nhóm khách" value="Khách lẻ" onChange={() => {}} options={NHOM_OPTIONS.slice(0, 3).map((v) => ({ value: v, label: v }))} />
            <Selector label="Người phụ trách" value="o" onChange={() => {}} options={[{ value: "o", label: "Chủ cửa hàng" }, { value: "q", label: "Phạm Văn Quý" }]} />
          </Grid>
          <TextInput label="Địa chỉ" isOptional value="" onChange={() => {}} />
          <Switch label="Khách đồng ý nhận ưu đãi qua Zalo/SMS" value={true} onChange={() => {}} description="Bắt buộc ghi đồng ý trước khi gửi ưu đãi." />
          <Switch label="Cho phép mua nợ" value={nợ} onChange={setNo} description="Đặt hạn mức nợ lẻ; thu nợ tại màn chi tiết." />
          {nợ ? <NumberInput label="Hạn mức nợ" value={500000} onChange={() => {}} units="₫" /> : null}
        </VStack>
      ) : (
        <VStack gap={4}>
          <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
            <TextInput label="Tên công ty" isRequired value="" onChange={() => {}} placeholder="Ví dụ: Nhà hàng Sen Hồ Tây" />
            <TextInput label="Mã khách" value="KH-0023 (tự sinh)" onChange={() => {}} isReadOnly />
            <TextInput label="Mã số thuế" isRequired value="" onChange={() => {}} description="Dùng để xuất hoá đơn GTGT; báo trùng MST giữa khách sỉ." />
            <TextInput label="Số điện thoại" type="tel" value="" onChange={() => {}} />
            <TextInput label="Email nhận hoá đơn" type="email" value="" onChange={() => {}} />
            <Selector label="Nhóm giá" value="Sỉ cấp 1" onChange={() => {}} options={NHOM_OPTIONS.slice(3).map((v) => ({ value: v, label: v }))} />
            <NumberInput label="Hạn mức nợ chung" value={limit} onChange={setLimit} units="₫" step={1000000} formatValue={(v) => v.toLocaleString("vi-VN")} description="Áp dụng cho toàn bộ chi nhánh." />
            <NumberInput label="Kỳ hạn thanh toán" value={15} onChange={() => {}} units="ngày" />
            <Selector label="Người phụ trách" value="q" onChange={() => {}} options={[{ value: "q", label: "Phạm Văn Quý" }, { value: "c", label: "Lê Minh Châu" }]} />
          </Grid>
          {(limit ?? 0) > 50000000 ? <Banner status="warning" title="Hạn mức vượt ngưỡng quản lý (50.000.000 ₫)" description="Hồ sơ sẽ gửi chủ duyệt. Cần ghi lý do bên dưới." collapsible={false} /> : null}
          <TextInput label="Địa chỉ xuất hoá đơn" isRequired value="" onChange={() => {}} />
          <VStack gap={2}>
            <HStack justify="between" vAlign="center"><Heading level={4}>Chi nhánh giao (tối thiểu 1)</Heading><Button label="Thêm chi nhánh" size="sm" icon={<Icon icon={Plus} />} /></HStack>
            <Table density="compact" idKey="c" data={[{ c: "KH-0023-CN01", n: "Cơ sở chính", r: "Người nhận hàng: (nhập)", a: "(địa chỉ giao)" }]} columns={[{ key: "c", header: "Mã chi nhánh" }, { key: "n", header: "Tên" }, { key: "r", header: "Người nhận" }, { key: "a", header: "Địa chỉ giao" }]} />
            <Text type="supporting">Mã chi nhánh tự sinh dạng KH-xxxx-CNxx; bill, người nhận và địa chỉ giao riêng, hạn mức dùng chung.</Text>
          </VStack>
          <Switch label="Khách này cũng là nhà cung cấp" value={ncc} onChange={setNcc} description="Cho phép cấn trừ công nợ hai chiều." />
          {(limit ?? 0) > 50000000 ? <TextArea label="Lý do đề nghị hạn mức" isRequired rows={2} value="" onChange={() => {}} status={{ type: "error", message: "Bắt buộc khi vượt ngưỡng" }} /> : null}
        </VStack>
      )}
    </Modal>
  );
}

const COT = [["code", "Mã khách"], ["name", "Tên khách"], ["type", "Loại"], ["group", "Nhóm khách"], ["phone", "Điện thoại"], ["area", "Khu vực"], ["owner", "Phụ trách"], ["sales", "Tổng bán"], ["debt", "Nợ hiện tại"], ["limit", "Hạn mức nợ"], ["last", "Mua gần nhất"], ["points", "Điểm"], ["status", "Trạng thái"]] as const;

export function NhapXuatDialog({ kind, isOpen, onOpenChange }: { kind: "nhap" | "xuat" | "cot"; isOpen: boolean; onOpenChange: (o: boolean) => void }) {
  const [scope, setScope] = useState("filter");
  const [cols, setCols] = useState<string[]>(["code", "name", "group", "phone", "sales", "debt", "last"]);
  const [file, setFile] = useState<File | File[] | null>(null);
  const [loai, setLoai] = useState("retail");
  if (kind === "cot")
    return (
      <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={440} title="Cột hiển thị" subtitle="Lưu theo máy này; cột Mã, Tên luôn hiện"
        footer={<><Button label="Mặc định" variant="ghost" onClick={() => setCols(["code", "name", "group", "phone", "sales", "debt", "last"])} /><Button label="Xong" variant="primary" onClick={() => onOpenChange(false)} /></>}>
        <CheckboxList label="Cột hiển thị" isLabelHidden value={cols} onChange={setCols}>
          {COT.map(([v, l]) => <CheckboxListItem key={v} value={v} label={l} />)}
        </CheckboxList>
      </Modal>
    );
  if (kind === "xuat")
    return (
      <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={560} title="Xuất danh sách khách" subtitle="Xuất toàn bộ kết quả lọc từ máy chủ, không chỉ các dòng đã tải"
        footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Xuất file" variant="primary" icon={<Icon icon={Download} />} onClick={() => onOpenChange(false)} /></>}>
        <RadioList label="Phạm vi" value={scope} onChange={setScope}>
          <RadioListItem value="filter" label="Theo bộ lọc hiện tại" description="1.428 khách (Tất cả, chưa lọc)" />
          <RadioListItem value="sel" label="Các dòng đã chọn" description="3 khách" />
          <RadioListItem value="all" label="Toàn bộ khách, kể cả ngừng hoạt động" description="1.511 khách" />
        </RadioList>
        <SegmentedControl label="Định dạng" size="sm" value="xlsx" onChange={() => {}}>
          <SegmentedControlItem value="xlsx" label=".xlsx" /><SegmentedControlItem value="csv" label=".csv" />
        </SegmentedControl>
        <CheckboxList label="Cột xuất" value={cols} onChange={setCols}>
          {COT.slice(0, 9).map(([v, l]) => <CheckboxListItem key={v} value={v} label={l} />)}
        </CheckboxList>
        <Banner status="info" title="SĐT và email sẽ bị che" description="Bạn thiếu quyền customers.view_pii nên cột Điện thoại xuất dạng 0912 345 xxx." collapsible={false} />
      </Modal>
    );
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={620} title="Nhập khách từ file Excel" subtitle="Tối đa 1.000 dòng mỗi lần; dùng lúc go-live để nhập khách và điểm đầu kỳ"
      footer={<><Button label="Huỷ" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Nhập 212 dòng hợp lệ" variant="primary" isDisabled={!file} onClick={() => onOpenChange(false)} /></>}>
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <Selector label="Loại khách trong file" value={loai} onChange={setLoai} options={[{ value: "retail", label: "Khách lẻ (kèm điểm đầu kỳ)" }, { value: "b2b", label: "Khách sỉ (kèm chi nhánh giao)" }]} />
        <VStack gap={1} vAlign="end"><Link href="#"><HStack gap={1} vAlign="center"><Icon icon={Download} size="sm" /><Text>Tải file mẫu {loai === "retail" ? "khách lẻ" : "khách sỉ"}.xlsx</Text></HStack></Link></VStack>
      </Grid>
      <FileInput label="File Excel" mode="dropzone" accept=".xlsx,.csv" value={file} onChange={setFile} placeholder="Kéo thả file vào đây hoặc bấm để chọn" />
      {file ? (
        <VStack gap={2}>
          <Heading level={4}>Kết quả kiểm tra</Heading>
          <Table density="compact" idKey="k" data={[
            { k: "ok", label: "Hợp lệ, sẽ nhập", n: 212, v: "success" }, { k: "dup", label: "Trùng SĐT với khách đã có (bỏ qua)", n: 9, v: "warning" }, { k: "err", label: "Lỗi định dạng (thiếu tên, SĐT sai)", n: 3, v: "error" },
          ]} columns={[{ key: "label", header: "Nhóm dòng" }, { key: "n", header: "Số dòng", align: "end", renderCell: (r: Record<string, unknown>) => <Badge label={String(r.n)} variant={r.v as "success"} /> }]} />
          <HStack><Button label="Tải dòng lỗi" size="sm" variant="ghost" icon={<Icon icon={Download} />} /></HStack>
        </VStack>
      ) : <Text type="supporting">Chưa chọn file. Quá 1.000 dòng hoặc sai định dạng sẽ báo lỗi ở đây.</Text>}
    </Modal>
  );
}
