// M18–M20: mở/đóng ca (đếm mệnh giá), thu/chi két, sổ quỹ.
import { useMemo, useState } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional, useTableRowExpansion } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Link } from "@astryxdesign/core/Link";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { Download, Lock, Plus, Printer, Search, Share2, Undo2, ArrowLeftRight } from "lucide-react";
import { PosScreen } from "./pos";
import { Kv, MenuBtn, Money, Note, PageTop, SplitLeft, StateBar, StateGate, StatusBadge, viewOptions, useNarrow } from "./kit";
import type { ViewState } from "./kit";
import { menhGia, num, vnd } from "./data";

// ---------- M18 Mở / đóng ca ----------
type CaMode = "mo" | "dong";
type DongState = "khop" | "lech" | "lon" | "offline" | "daong" | "quyen";
const dongStates: { v: DongState; label: string }[] = [
  { v: "khop", label: "Khớp" }, { v: "lech", label: "Lệch nhẹ" }, { v: "lon", label: "Lệch lớn" }, { v: "offline", label: "Còn đơn offline" }, { v: "daong", label: "Ca đã đóng" }, { v: "quyen", label: "Không quyền" },
];
const countsMo = [2, 3, 4, 2, 1, 3, 0, 0, 0];
const countsKhop = [6, 8, 14, 12, 1, 1, 1, 0, 0];
const counts = (s: DongState) => (s === "lech" ? [6, 8, 14, 12, 0, 0, 1, 0, 0] : s === "lon" ? [6, 6, 14, 12, 1, 1, 1, 0, 0] : countsKhop);
const sum = (c: number[]) => c.reduce((s, n, i) => s + n * menhGia[i], 0);

function CountTable({ c, readOnly }: { c: number[]; readOnly?: boolean }) {
  type R = { m: number; i: number };
  const rows: R[] = menhGia.map((m, i) => ({ m, i }));
  const cols: TableColumn<R>[] = [
    { key: "m", header: "Mệnh giá", width: pixel(110), renderCell: (r) => <Text weight="medium" hasTabularNumbers>{num(r.m)} ₫</Text> },
    { key: "n", header: "Số tờ", align: "end", width: pixel(140), renderCell: (r) => <NumberInput label={`Số tờ ${num(r.m)}`} isLabelHidden size="sm" value={c[r.i]} onChange={() => {}} min={0} isIntegerOnly hasNumberSteppers isReadOnly={readOnly} /> },
    { key: "t", header: "Thành tiền", align: "end", width: proportional(1, { minWidth: 110 }), renderCell: (r) => <Text hasTabularNumbers weight="semibold">{num(c[r.i] * r.m)}</Text> },
  ];
  return <Table data={rows} columns={cols} idKey="m" density="compact" />;
}

export function MoDongCa({ initial = "mo" as CaMode }) {
  const [mode, setMode] = useState<CaMode>(initial);
  const [st, setSt] = useState<DongState>("lech");
  const narrow = useNarrow();
  const c = counts(st);
  const thuc = sum(c);
  const duKien = 2150000 + 4320000 + 500000 - 120000 - 215000;
  const lech = thuc - duKien;
  const ro = st === "daong" || st === "quyen";
  const chan = st === "offline" || st === "quyen";
  const tone = lech === 0 ? "success" : Math.abs(lech) > 100000 ? "error" : "warning";
  return (
    <ErpFrame active="/pos">
      <Layout
        header={<PageTop note={<Note route="/pos (chưa mở ca) · /shift-close (ShiftClose.tsx)" change="SỬA: đếm tiền theo mệnh giá ở cả mở/đóng ca, công thức két rõ từng dòng, chênh lệch cam/đỏ, phiếu bàn giao in A4/80 mm; nộp về quỹ là đề xuất (chờ duyệt)" />}
          title={mode === "mo" ? "Mở ca bán hàng" : "Đóng ca & kiểm két"}
          actions={<HStack gap={3} wrap="wrap" vAlign="center"><SegmentedControl label="Mở hay đóng ca" value={mode} onChange={(v) => setMode(v as CaMode)}><SegmentedControlItem value="mo" label="Mở ca" /><SegmentedControlItem value="dong" label="Đóng ca" /></SegmentedControl>{mode === "dong" ? <StateBar value={st} onChange={setSt} options={dongStates} /> : null}</HStack>} />}
        content={
          <LayoutContent padding={4}>
            {mode === "mo" ? (
              <Grid columns={{ minWidth: 340, max: 2 }} gap={6}>
                <VStack gap={3}>
                  <Text type="label">Đếm tiền đầu ca theo mệnh giá</Text>
                  <CountTable c={countsMo} />
                </VStack>
                <VStack gap={3}>
                  <Card variant="muted" padding={4}><VStack gap={2}>
                    <Kv k="Ca" v="Ca sáng 30/11 · thu ngân Lan" />
                    <Kv k="Giờ mở" v="07:02 30/11/2026" />
                    <Kv k="Két cuối ca trước (Minh, ca tối 29/11)" v={vnd(2150000)} />
                    <Divider />
                    <Kv strong k="Tiền đầu ca đã đếm" v={<Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(sum(countsMo))}</Text>} />
                    <Text type="supporting" color="secondary">Khớp số ca trước giữ lại. Nếu khác, bắt buộc ghi lý do.</Text>
                  </VStack></Card>
                  <Button label="Mở ca" variant="primary" size="lg" width="100%" />
                </VStack>
              </Grid>
            ) : (
              <VStack gap={4}>
                {st === "offline" ? <Banner status="warning" icon={<Icon icon={Lock} />} title="Còn 3 đơn offline chờ đồng bộ" description="Chưa thể chốt ca. Kết nối mạng để đẩy đơn lên, hoặc xuất danh sách đơn chờ." endContent={<Button label="Đồng bộ ngay" size="sm" />} /> : null}
                {st === "daong" ? <Banner status="info" title="Ca đã đóng lúc 13:05" description="Chỉ xem và in lại phiếu bàn giao. Muốn sửa phải tạo phiếu điều chỉnh két." endContent={<Button label="In lại phiếu" size="sm" icon={<Icon icon={Printer} />} />} /> : null}
                {st === "quyen" ? <Banner status="warning" title="Bạn không có quyền đóng ca (pos.shift)" description="Chỉ xem số liệu. Nhờ quản lý hoặc thu ngân ca đóng két." /> : null}
                <Grid columns={{ minWidth: 340, max: 3 }} gap={6}>
                  <VStack gap={3}>
                    <Text type="label">Thông tin ca</Text>
                    <Kv k="Ca" v="Ca sáng 30/11" /><Kv k="Thu ngân" v="Lan" /><Kv k="Mở lúc" v="07:02" /><Kv k="Số hoá đơn" v="42" />
                    <Divider />
                    <Text type="label">Bán theo hình thức thanh toán</Text>
                    <Kv k="Tiền mặt" v={vnd(4320000)} /><Kv k="Chuyển khoản / VietQR" v={vnd(1884000)} /><Kv k="Thẻ" v={vnd(968000)} /><Kv k="Ghi nợ" v={vnd(300000)} />
                    <Kv strong k="Tổng doanh thu ca" v={vnd(7472000)} />
                  </VStack>
                  <VStack gap={3}>
                    <Text type="label">Công thức két</Text>
                    <Kv k="Tiền đầu ca" v={vnd(2150000)} /><Kv k="+ Tiền mặt bán hàng" v={vnd(4320000)} /><Kv k="+ Thu khác (thu nợ…)" v={vnd(500000)} /><Kv k="− Chi két (lặt vặt)" v={vnd(-120000)} /><Kv k="− Hoàn tiền trả hàng" v={vnd(-215000)} />
                    <Divider />
                    <Kv strong k="Két dự kiến" v={vnd(duKien)} />
                    <Kv k="Đếm thực tế" v={vnd(thuc)} />
                    <Kv strong k="Chênh lệch" v={<HStack gap={2} vAlign="center"><Badge variant={tone} label={lech === 0 ? "Khớp" : lech < 0 ? "Thiếu" : "Thừa"} /><Text type="large" weight="semibold" hasTabularNumbers>{vnd(lech)}</Text></HStack>} />
                    {lech !== 0 ? <TextArea label={`Lý do chênh lệch *${Math.abs(lech) > 100000 ? " (cần quản lý duyệt)" : ""}`} rows={2} value={Math.abs(lech) > 100000 ? "" : "Trả nhầm tiền thừa 30.000 ₫ cho khách."} onChange={() => {}} isDisabled={ro} status={Math.abs(lech) > 100000 ? { type: "error", message: "Chênh lệch trên 100.000 ₫ bắt buộc nhập lý do" } : undefined} /> : null}
                  </VStack>
                  <VStack gap={3}>
                    <Text type="label">Đếm tiền thực tế</Text>
                    <CountTable c={c} readOnly={ro} />
                  </VStack>
                </Grid>
                <Divider />
                <Grid columns={{ minWidth: 300, max: 3 }} gap={5}>
                  <Selector label="Giữ lại trong két" value="2m" onChange={() => {}} isDisabled={ro} options={[{ value: "2m", label: "2.000.000 ₫ (làm tiền đầu ca sau)" }, { value: "all", label: "Giữ toàn bộ" }]} />
                  <Selector label="Phần còn lại (đề xuất, chờ duyệt)" value="quy" onChange={() => {}} isDisabled={ro} options={[{ value: "quy", label: `Nộp về quỹ tiền mặt: ${vnd(Math.max(0, thuc - 2000000))}` }, { value: "tay", label: "Chủ cửa hàng nhận trực tiếp" }]} />
                  <HStack gap={2} vAlign="end" wrap="wrap"><Button label="In A4" icon={<Icon icon={Printer} />} /><Button label="In 80 mm" icon={<Icon icon={Printer} />} /><Button label="Chốt ca & đóng két" variant="primary" isDisabled={chan || ro} /></HStack>
                </Grid>
                {narrow ? null : <Text type="supporting" color="secondary">Phiếu bàn giao có chữ ký thu ngân và người nhận; hoá đơn offline chưa đồng bộ chặn chốt ca.</Text>}
              </VStack>
            )}
          </LayoutContent>}
      />
    </ErpFrame>
  );
}

// ---------- M19 Thu / chi két ----------
type TcState = "ok" | "thieu" | "quyen";
function ThuChiDialog({ isOpen, setOpen }: { isOpen: boolean; setOpen: (v: boolean) => void }) {
  const [st, setSt] = useState<TcState>("ok");
  const [loai, setLoai] = useState("lat");
  const tien = st === "thieu" ? 9000000 : 120000;
  const ket = 6635000;
  return (
    <Dialog isOpen={isOpen} onOpenChange={setOpen} width={640}>
      <DialogHeader title="Thu / chi két trong ca" subtitle="Đề xuất N9 (chờ duyệt) · Ca sáng 30/11 · Lan" onOpenChange={setOpen} />
      <VStack gap={4} paddingBlockStart={4} paddingInline={4} paddingBlockEnd={4}>
        <StateBar value={st} onChange={setSt} options={[{ v: "ok", label: "Bình thường" }, { v: "thieu", label: "Két không đủ" }, { v: "quyen", label: "Không quyền" }]} />
        {st === "thieu" ? <Banner status="error" title="Két không đủ tiền" description={`Két dự kiến ${vnd(ket)}, không chi được ${vnd(tien)}. Giảm số tiền hoặc đổi sang chi từ quỹ ngân hàng.`} /> : null}
        {st === "quyen" ? <Banner status="warning" title="Bạn không có quyền thu/chi két" description="Cần quyền pos.cashmove. Nhờ quản lý lập phiếu." /> : null}
        <RadioList label="Loại phiếu" value={loai} onChange={setLoai} orientation="horizontal">
          <RadioListItem value="ung" label="Tạm ứng" /><RadioListItem value="lat" label="Chi lặt vặt" /><RadioListItem value="nop" label="Nộp két giữa ca" />
        </RadioList>
        <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
          <NumberInput label="Số tiền *" value={tien} onChange={() => {}} units="₫" formatValue={num} isDisabled={st === "quyen"} />
          <Selector label="Người nhận / đối tượng" value="lan" onChange={() => {}} isDisabled={st === "quyen"} options={[{ value: "lan", label: "Lan (thu ngân)" }, { value: "hai", label: "Hải" }, { value: "ncc", label: "Nhà cung cấp" }]} />
        </Grid>
        <TextArea label="Lý do *" rows={2} value="Mua túi nilon và băng keo" onChange={() => {}} isDisabled={st === "quyen"} />
        <Card variant="muted" padding={3}><VStack gap={2}>
          <Kv k="Két dự kiến hiện tại" v={vnd(ket)} />
          <Kv k={loai === "nop" || loai === "lat" || loai === "ung" ? "− Số tiền phiếu" : "+ Số tiền phiếu"} v={vnd(-tien)} />
          <Divider />
          <Kv strong k="Két dự kiến sau phiếu" v={<Text type="large" weight="semibold" color="accent" hasTabularNumbers>{vnd(ket - tien)}</Text>} />
        </VStack></Card>
        <HStack gap={2} hAlign="end"><Button label="Huỷ" onClick={() => setOpen(false)} /><Button label="Lập phiếu chi" variant="primary" isDisabled={st !== "ok"} /></HStack>
      </VStack>
    </Dialog>
  );
}
export const ThuChiKet = () => <PosScreen mode="nhanh" route="/pos (menu ca) · /finance" change="MỚI (đề xuất N9, chờ duyệt): thu/chi két giữa ca — tạm ứng, chi lặt vặt, nộp két; hiện két dự kiến sau phiếu" reopenLabel="Mở thu/chi két" overlay={(c) => <ThuChiDialog {...c} />} />;

// ---------- M20 Sổ quỹ ----------
type Phieu = { ma: string; gio: string; loai: string; doiTuong: string; nguoi: string; quy: "Tiền mặt" | "Ngân hàng" | "Ví"; thu: number; chi: number; tt: "Đã thanh toán" | "Chờ duyệt" | "Đã đảo"; khoa?: boolean; cap?: string; soDu: number };
const goc: Omit<Phieu, "soDu">[] = [
  { ma: "PC000210", gio: "29/11/2026 20:30", loai: "Chi điện nước", doiTuong: "Tiền điện tháng 11", nguoi: "Minh", quy: "Ngân hàng", thu: 0, chi: 2350000, tt: "Đã thanh toán", khoa: true },
  { ma: "PT000339", gio: "29/11/2026 21:10", loai: "Thu tiền khách trả", doiTuong: "Anh Dũng (KH-0188)", nguoi: "Minh", quy: "Tiền mặt", thu: 500000, chi: 0, tt: "Đã đảo", khoa: true },
  { ma: "CQ000009-A", gio: "30/11/2026 08:05", loai: "Chuyển quỹ (đi)", doiTuong: "Tiền mặt → Ngân hàng", nguoi: "Hải", quy: "Tiền mặt", thu: 0, chi: 3000000, tt: "Đã thanh toán", cap: "CQ000009-B" },
  { ma: "CQ000009-B", gio: "30/11/2026 08:05", loai: "Chuyển quỹ (đến)", doiTuong: "Tiền mặt → Ngân hàng", nguoi: "Hải", quy: "Ngân hàng", thu: 3000000, chi: 0, tt: "Đã thanh toán", cap: "CQ000009-A" },
  { ma: "PC000211", gio: "30/11/2026 08:40", loai: "Chi trả nhà cung cấp", doiTuong: "Vựa Hoà Lộc", nguoi: "Hải", quy: "Tiền mặt", thu: 0, chi: 4200000, tt: "Chờ duyệt" },
  { ma: "PT000340", gio: "30/11/2026 09:15", loai: "Thu tiền khách trả", doiTuong: "Khách lẻ · HD000122", nguoi: "Lan", quy: "Ngân hàng", thu: 154000, chi: 0, tt: "Đã thanh toán" },
  { ma: "PC000212", gio: "30/11/2026 09:20", loai: "Chi lặt vặt", doiTuong: "Mua túi nilon", nguoi: "Lan", quy: "Tiền mặt", thu: 0, chi: 120000, tt: "Đã thanh toán" },
  { ma: "PT000341", gio: "30/11/2026 09:42", loai: "Thu tiền khách trả", doiTuong: "Chị Hương · HD000123", nguoi: "Lan", quy: "Tiền mặt", thu: 653800, chi: 0, tt: "Đã thanh toán" },
];
const dauKy: Record<string, number> = { all: 24000000, tm: 20000000, nh: 4000000, vi: 0 };

export function SoQuy() {
  const narrow = useNarrow();
  const [tab, setTab] = useState("all");
  const [state, setState] = useState<ViewState>("ok");
  const [expanded, setExpanded] = useState<Set<string>>(new Set(["PT000341"]));
  const { rows, tongThu, tongChi, ton } = useMemo(() => {
    const quyName = tab === "tm" ? "Tiền mặt" : tab === "nh" ? "Ngân hàng" : tab === "vi" ? "Ví" : null;
    let bal = dauKy[tab];
    let thu = 0, chi = 0;
    const asc: Phieu[] = goc.filter((p) => !quyName || p.quy === quyName).map((p) => {
      if (p.tt === "Đã thanh toán") { bal += p.thu - p.chi; if (!(tab === "all" && p.cap)) { thu += p.thu; chi += p.chi; } }
      return { ...p, soDu: bal };
    });
    return { rows: asc.reverse(), tongThu: thu, tongChi: chi, ton: bal };
  }, [tab]);
  const expansion = useTableRowExpansion<Phieu>({
    expandedKeys: expanded, onToggle: (k) => setExpanded((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; }),
    getRowKey: (r) => r.ma, getRowLabel: (r) => r.ma, panelVariant: "muted",
    renderExpanded: (r) => (
      <VStack gap={3} padding={3}>
        <Grid columns={{ minWidth: 200, max: 4 }} gap={4}>
          <VStack gap={0}><Text type="supporting" color="secondary">Người nộp / nhận</Text><Text weight="medium">{r.doiTuong}</Text></VStack>
          <VStack gap={0}><Text type="supporting" color="secondary">Quỹ</Text><Text weight="medium">{r.quy}</Text></VStack>
          <VStack gap={0}><Text type="supporting" color="secondary">Người lập</Text><Text weight="medium">{r.nguoi}</Text></VStack>
          <VStack gap={0}><Text type="supporting" color="secondary">Chứng từ liên quan</Text><Text weight="medium">{r.cap ? `Cặp phiếu ${r.cap}` : r.doiTuong.includes("HD") ? "Hoá đơn gốc" : "—"}</Text></VStack>
        </Grid>
        {r.khoa ? <Text type="supporting" color="secondary">Kỳ đã khoá sổ — không đảo trực tiếp; tạo phiếu điều chỉnh ở kỳ đang mở.</Text> : null}
        <HStack gap={2} wrap="wrap">
          <Button label={r.cap ? "Đảo cả cặp phiếu" : "Đảo phiếu"} icon={<Icon icon={Undo2} />} isDisabled={r.tt === "Đã đảo" || !!r.khoa} />
          <Button label="In" icon={<Icon icon={Printer} />} />
          <Button label="Chia sẻ" icon={<Icon icon={Share2} />} />
        </HStack>
      </VStack>
    ),
  });
  const cols: TableColumn<Phieu>[] = [
    { key: "ma", header: "Mã phiếu", width: pixel(130), renderCell: (r) => <HStack gap={1} vAlign="center"><Text weight="semibold" hasStrikethrough={r.tt === "Đã đảo"}>{r.ma}</Text>{r.khoa ? <Icon icon={Lock} size="sm" color="secondary" label="Kỳ đã khoá" /> : null}</HStack> },
    { key: "gio", header: "Thời gian", width: pixel(120), renderCell: (r) => <Text hasTabularNumbers>{r.gio}</Text> },
    { key: "loai", header: "Loại thu chi", width: proportional(1, { minWidth: 150 }), renderCell: (r) => <VStack gap={0}><Text>{r.loai}</Text><Text type="supporting" color="secondary">{r.doiTuong}</Text></VStack> },
    { key: "tt", header: "Trạng thái", width: pixel(140), renderCell: (r) => <StatusBadge label={r.tt} /> },
    { key: "thu", header: "Thu", align: "end", width: pixel(110), renderCell: (r) => <Text hasTabularNumbers hasStrikethrough={r.tt === "Đã đảo"}>{r.thu ? num(r.thu) : ""}</Text> },
    { key: "chi", header: "Chi", align: "end", width: pixel(110), renderCell: (r) => <Text hasTabularNumbers hasStrikethrough={r.tt === "Đã đảo"}>{r.chi ? num(r.chi) : ""}</Text> },
    { key: "soDu", header: "Số dư luỹ kế", align: "end", width: pixel(130), renderCell: (r) => <Text hasTabularNumbers weight="semibold">{num(r.soDu)}</Text> },
  ];
  const left = (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center"><Text type="label">Bộ lọc</Text><Button label="Xoá lọc" variant="ghost" size="sm" /></HStack>
      <Collapsible trigger={<Text type="label">Thời gian</Text>}>
        <VStack paddingBlockStart={2}><RadioList label="Thời gian" isLabelHidden size="sm" value="tuan" onChange={() => {}}><RadioListItem value="homnay" label="Hôm nay" /><RadioListItem value="tuan" label="3 ngày gần đây" /><RadioListItem value="thang" label="Tháng này" /><RadioListItem value="tuychon" label="Tuỳ chọn" /></RadioList></VStack>
      </Collapsible>
      <Divider />
      <Collapsible trigger={<Text type="label">Loại thu chi</Text>}>
        <VStack paddingBlockStart={2}><CheckboxList label="Loại thu chi" isLabelHidden density="compact" value={["a", "b"]} onChange={() => {}}><CheckboxListItem value="a" label="Thu tiền khách trả" /><CheckboxListItem value="b" label="Chi trả nhà cung cấp" /><CheckboxListItem value="c" label="Chi lặt vặt / điện nước" /><CheckboxListItem value="d" label="Chuyển quỹ" /></CheckboxList></VStack>
      </Collapsible>
      <Divider />
      <Collapsible trigger={<Text type="label">Trạng thái</Text>}>
        <VStack paddingBlockStart={2}><CheckboxList label="Trạng thái" isLabelHidden density="compact" value={["a", "b", "c"]} onChange={() => {}}><CheckboxListItem value="a" label="Đã thanh toán" /><CheckboxListItem value="b" label="Chờ duyệt" /><CheckboxListItem value="c" label="Đã đảo" /></CheckboxList></VStack>
      </Collapsible>
      <Divider />
      <Selector label="Người tạo" size="sm" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả" }, { value: "lan", label: "Lan" }, { value: "hai", label: "Hải" }, { value: "minh", label: "Minh" }]} />
    </VStack>
  );
  const head = (
    <PageTop note={<Note route="/finance (Finance.tsx)" change="SỬA: tab quỹ + 4 số đầu, bộ lọc trái, số dư luỹ kế đối soát từng dòng; giữ chuyển quỹ theo cặp phiếu và đảo cả cặp (KiotViet không có)" />} title="Sổ quỹ" actions={<StateBar value={state} onChange={setState} options={viewOptions} />}>
      <HStack gap={3} vAlign="center" wrap="wrap" hAlign="between">
        <TabList value={tab} onChange={setTab} size="sm">
          <Tab value="all" label="Tổng quỹ" /><Tab value="tm" label="Tiền mặt" /><Tab value="nh" label="Ngân hàng" /><Tab value="vi" label="Ví" />
        </TabList>
        <HStack gap={2} wrap="wrap">
          <TextInput label="Tìm phiếu" isLabelHidden value="" onChange={() => {}} startIcon={<Icon icon={Search} />} placeholder="Mã phiếu, đối tượng…" width={narrow ? "100%" : 240} />
          <Button label="Phiếu thu" variant="primary" icon={<Icon icon={Plus} />} />
          <Button label="Phiếu chi" icon={<Icon icon={Plus} />} />
          <Button label="Chuyển quỹ" icon={<Icon icon={ArrowLeftRight} />} />
          <MenuBtn label="Xuất file" icon={<Icon icon={Download} />} items={["Xuất Excel", "Xuất PDF"]} />
        </HStack>
      </HStack>
    </PageTop>
  );
  const main = (
    <VStack gap={3}>
      <HStack gap={narrow ? 4 : 8} wrap="wrap" vAlign="start">
        <VStack gap={0}><Text type="supporting" color="secondary">Quỹ đầu kỳ</Text><Money value={dauKy[tab]} type="large" weight="semibold" /></VStack>
        <VStack gap={0}><Text type="supporting" color="secondary">Tổng thu</Text><Money value={tongThu} type="large" weight="semibold" /></VStack>
        <VStack gap={0}><Text type="supporting" color="secondary">Tổng chi</Text><Money value={tongChi} type="large" weight="semibold" /></VStack>
        <VStack gap={0}><Text type="supporting" color="secondary">Tồn quỹ</Text><Money value={ton} type="large" weight="semibold" color="accent" /></VStack>
      </HStack>
      {tab === "nh" ? <Banner status="warning" title="1 giao dịch ngân hàng chưa khớp phiếu" description="SePay báo có 154.000 ₫ lúc 09:15 chưa gắn hoá đơn. Mở màn đối soát để khớp." endContent={<Link href="#giao-dich-sepay">Đối soát SePay</Link>} /> : null}
      <Text type="supporting" color="secondary">Phiếu chờ duyệt và phiếu đã đảo không tính vào tồn quỹ; chuyển quỹ gồm hai phiếu liên kết.</Text>
      <StateGate state={state} rongTitle="Chưa có phiếu thu chi" rongDesc="Lập phiếu thu hoặc phiếu chi đầu tiên cho quỹ này." rongAction={<Button label="Lập phiếu thu" variant="primary" />} quyen="Cần quyền finance.view để xem sổ quỹ.">
        <Table data={rows} columns={cols} idKey="ma" density="balanced" hasHover plugins={{ expansion }} />
      </StateGate>
    </VStack>
  );
  return (
    <ErpFrame active="/finance">
      <SplitLeft header={head} left={left} main={main} />
    </ErpFrame>
  );
}
