// M14 Lô – HSD toàn kho, M15 chứng từ kiểm kê (gộp, sao chép), M16 phiếu kiểm kê, M17 chuyển kho, M18 xuất huỷ + báo cáo hao hụt.
import { useState } from "react";
import type { ReactNode } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState } from "@astryxdesign/core/Table";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Section } from "@astryxdesign/core/Section";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { Trash2, Lock, Tag, Copy, Merge, Plus, ScanLine, Search, FileSpreadsheet, Save, Send, Camera, Minus, ArrowRight, Truck, CheckCircle2, ShieldAlert, Download } from "lucide-react";
import { Page, Top, Note, Stat, StatRow, Dot, Num, Panel, dayBadge, useNarrow, SideSheet } from "./kit";
import { ErpFrame } from "../../frame/ErpFrame";
import { LOTS, PRODUCTS, fmtVnd, fmtNum, fmtQty } from "./data";
import type { Lot } from "./data";
import { lotSuggest } from "./QuickView";

const pname = (pid: string) => PRODUCTS.find((p) => p.id === pid)?.name ?? "";
const InvTabs = ({ v }: { v: string }) => (
  <TabList value={v} onChange={() => {}} hasDivider overflow="scroll">
    <Tab value="alerts" label="Cảnh báo" /><Tab value="docs" label="Chứng từ" /><Tab value="trace" label="Truy vết lô" /><Tab value="lots" label="Lô – HSD" />
  </TabList>
);
const suggestDot = (l: Lot) => { const s = lotSuggest(l); if (!s) return <Text type="supporting">—</Text>; return <Dot variant={l.hold ? "neutral" : l.days <= 0 ? "error" : l.days <= 2 ? "warning" : "accent"} label={s} />; };

/** M14. Kho: tab Lô – HSD. */
export function LotsPage({ state = "ok", noCost = false }: { state?: "ok" | "empty" | "noperm"; noCost?: boolean }) {
  const narrow = useNarrow();
  const [flt, setFlt] = useState("all");
  const [sel, setSel] = useState<Set<string>>(new Set(state === "ok" && !narrow ? [] : []));
  const base = state === "empty" ? [] : [...LOTS].sort((a, b) => a.days - b.days);
  const rows = base.filter((l) => flt === "all" || (flt === "2" && l.days <= 2 && !l.hold) || (flt === "5" && l.days <= 5 && !l.hold) || (flt === "hold" && l.hold));
  const { selectionConfig } = useTableSelectionState({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel });
  const selection = useTableSelection<Lot>({ ...selectionConfig, getRowLabel: (l: Lot) => l.code });
  let body: ReactNode;
  if (state === "noperm") body = <EmptyState title="Bạn chưa có quyền" description="Cần quyền xem kho (inventory.view) để xem lô và hạn dùng." icon={<Icon icon={Lock} size="lg" />} />;
  else if (rows.length === 0) body = <EmptyState title="Kho đang ổn" description="Không có lô nào sắp hết hạn trong 5 ngày tới." icon={<Icon icon={CheckCircle2} size="lg" />} />;
  else if (narrow) body = (
    <List hasDividers>
      {rows.map((l) => (
        <ListItem key={l.id} itemKey={l.id} label={`${pname(l.pid)} · ${l.code}`} description={`Còn ${fmtNum(l.qty)} · ${l.loc}`}
          endContent={<VStack gap={0.5} hAlign="end">{dayBadge(l.days)}<Text type="supporting" size="xsm">{lotSuggest(l) || "Bình thường"}</Text></VStack>}
          swipeActions={{ trailing: [{ id: "huy", label: "Xuất huỷ", icon: <Icon icon={Trash2} />, onActivate: () => {}, variant: "destructive" }] }} />
      ))}
    </List>);
  else body = (
    <Table<Lot> data={rows} idKey="id" hasHover density="balanced" plugins={{ selection }} columns={[
      { key: "p", header: "Hàng hoá", width: proportional(2, { minWidth: 170 }), renderCell: (l) => pname(l.pid) },
      { key: "code", header: "Lô", width: pixel(140) },
      { key: "inDate", header: "Nhập", width: pixel(100) },
      { key: "days", header: "HSD còn", width: pixel(120), renderCell: (l) => l.hold ? <Dot variant="neutral" label="Cách ly" /> : dayBadge(l.days) },
      { key: "qty", header: "Còn", align: "end", width: pixel(100), renderCell: (l) => fmtNum(l.qty) },
      { key: "loc", header: "Vị trí", width: pixel(170) },
      ...(noCost ? [] : [{ key: "cost", header: "Giá vốn lô", align: "end" as const, width: pixel(110), renderCell: (l: Lot) => fmtVnd(l.cost) }]),
      { key: "sug", header: "Đề xuất", width: pixel(210), renderCell: suggestDot },
    ]} />);
  return (
    <Page active="/inventory" padding={narrow ? 4 : 6}>
      <Top note={<Note kind="MỚI" base="/inventory (Cảnh báo / Chứng từ / Truy vết lô)" change="tab thứ 4 Lô – HSD: mọi lô theo FEFO, đề xuất xử lý, chọn nhiều để huỷ / cách ly / khuyến mãi xả" />} title="Kho" subtitle="Lô – hạn sử dụng toàn kho" />
      <InvTabs v="lots" />
      {state !== "noperm" ? (<>
        <StatRow>
          <Stat label="Đã hết hạn" value="1" tone="error" onClick={() => setFlt("hold")} />
          <Stat label="Hết hạn ≤ 2 ngày" value="3" tone="error" onClick={() => setFlt("2")} isActive={flt === "2"} />
          <Stat label="Hết hạn ≤ 5 ngày" value="9" tone="warning" onClick={() => setFlt("5")} isActive={flt === "5"} />
          <Stat label="Đang cách ly" value="1" onClick={() => setFlt("hold")} isActive={flt === "hold"} />
        </StatRow>
        <HStack gap={3} wrap="wrap" vAlign="center" hAlign="between">
          <SegmentedControl label="Lọc theo hạn" value={flt} onChange={setFlt}><SegmentedControlItem value="all" label="Tất cả lô" /><SegmentedControlItem value="2" label="≤ 2 ngày" /><SegmentedControlItem value="5" label="≤ 5 ngày" /><SegmentedControlItem value="hold" label="Cách ly" /></SegmentedControl>
          {sel.size > 0 && !narrow ? <HStack gap={2} wrap="wrap" vAlign="center"><Text weight="semibold">{`Đã chọn ${sel.size} lô`}</Text><Button size="sm" variant="destructive" icon={<Icon icon={Trash2} />} label="Xuất huỷ" /><Button size="sm" icon={<Icon icon={Lock} />} label="Cách ly" /><Button size="sm" icon={<Icon icon={Tag} />} label="Tạo khuyến mãi xả" /></HStack> : null}
        </HStack>
      </>) : null}
      {body}
    </Page>
  );
}

type Doc = { id: string; code: string; kind: string; st: "draft" | "wait" | "done" | "moving"; date: string; val: number; note: string };
const DOCS: Doc[] = [
  { id: "d1", code: "KK000014", kind: "Kiểm kê", st: "draft", date: "30/11/2026", val: -1254000, note: "Kệ A1 – Quầy" },
  { id: "d2", code: "KK000013", kind: "Kiểm kê", st: "done", date: "25/11/2026", val: -118000, note: "Kho lạnh – Ngăn 1" },
  { id: "d3", code: "KK000015", kind: "Kiểm kê", st: "draft", date: "30/11/2026", val: 0, note: "Kho lạnh – Ngăn 2" },
  { id: "d4", code: "CK000031", kind: "Chuyển kho", st: "moving", date: "30/11/2026", val: 14300000, note: "Kho lạnh → Quầy" },
  { id: "d5", code: "XH000010", kind: "Xuất huỷ", st: "wait", date: "30/11/2026", val: -2970000, note: "Dâu tây Đà Lạt hộp 250g: hết hạn" },
  { id: "d6", code: "XH000009", kind: "Xuất huỷ", st: "done", date: "26/11/2026", val: -64000, note: "Táo Envy NZ: dập" },
];
const docSt = (s: Doc["st"]) => s === "draft" ? <Dot variant="neutral" label="Nháp" /> : s === "wait" ? <Dot variant="warning" label="Chờ duyệt" /> : s === "moving" ? <Dot variant="accent" label="Đang chuyển" /> : <Dot variant="success" label="Hoàn thành" />;

function DocsBase({ children, kind = "all" }: { children?: ReactNode; kind?: string }) {
  const narrow = useNarrow();
  const [k, setK] = useState(kind);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const rows = DOCS.filter((d) => k === "all" || (k === "count" && d.kind === "Kiểm kê") || (k === "waste" && d.kind === "Xuất huỷ") || (k === "move" && d.kind === "Chuyển kho"));
  const { selectionConfig } = useTableSelectionState({ data: rows, idKey: "id", selectedKeys: sel, setSelectedKeys: setSel, getIsItemSelectable: (d: Doc) => d.st === "draft" });
  const selection = useTableSelection<Doc>({ ...selectionConfig, getRowLabel: (d: Doc) => d.code });
  return (
    <ErpFrame active="/inventory" padding={narrow ? 4 : 6}>
      <VStack gap={4}>
        <Top note={<Note base="/inventory tab Chứng từ" change="thêm tick phiếu nháp để Gộp phiếu, nút Sao chép trên phiếu, lọc loại Kiểm kê" />} title="Kho" subtitle="Chứng từ kho: kiểm kê, chuyển kho, xuất huỷ"
          actions={<><Button label="Tạo phiếu" variant="primary" icon={<Icon icon={Plus} />} /></>} />
        <InvTabs v="docs" />
        <HStack gap={3} wrap="wrap" vAlign="center" hAlign="between">
          <SegmentedControl label="Loại phiếu" value={k} onChange={setK}><SegmentedControlItem value="all" label="Tất cả" /><SegmentedControlItem value="count" label="Kiểm kê" /><SegmentedControlItem value="move" label="Chuyển kho" /><SegmentedControlItem value="waste" label="Xuất huỷ" /></SegmentedControl>
          {sel.size > 0 ? <HStack gap={2} vAlign="center"><Text weight="semibold">{`Đã chọn ${sel.size} phiếu nháp`}</Text><Button size="sm" icon={<Icon icon={Merge} />} label="Gộp phiếu" isDisabled={sel.size < 2} /></HStack> : <Text type="supporting">Tick các phiếu nháp cùng loại để gộp.</Text>}
        </HStack>
        {narrow ? (
          <List hasDividers>{rows.map((d) => <ListItem key={d.id} itemKey={d.id} label={`${d.code} · ${d.kind}`} description={`${d.date} · ${d.note}`} endContent={<VStack gap={0.5} hAlign="end">{docSt(d.st)}<Text size="xsm">{fmtVnd(d.val)}</Text></VStack>} />)}</List>
        ) : (
          <Table<Doc> data={rows} idKey="id" hasHover plugins={{ selection }} columns={[
            { key: "code", header: "Mã phiếu", width: pixel(120) },
            { key: "kind", header: "Loại", width: pixel(120) },
            { key: "st", header: "Trạng thái", width: pixel(140), renderCell: (d) => docSt(d.st) },
            { key: "date", header: "Ngày", width: pixel(110) },
            { key: "note", header: "Ghi chú", width: proportional(2, { minWidth: 200 }) },
            { key: "val", header: "Giá trị", align: "end", width: pixel(130), renderCell: (d) => <Num tone={d.val < 0 ? "red" : undefined}>{fmtVnd(d.val)}</Num> },
            { key: "act", header: "", width: pixel(140), renderCell: () => <Button size="sm" variant="ghost" icon={<Icon icon={Copy} />} label="Sao chép" /> },
          ]} />
        )}
      </VStack>
      {children}
    </ErpFrame>
  );
}
export const DocsPage = () => <DocsBase />;
export const DocsCountOnly = () => <DocsBase kind="count" />;

type CountRow = { id: string; p: string; lot: string; loc: string; sys: number; real: number | null };
const CROWS: CountRow[] = [
  { id: "1", p: "Táo Envy NZ", lot: "L240-TAO-01", loc: "Quầy – Kệ A1", sys: 4200, real: 4080 },
  { id: "2", p: "Táo Envy NZ", lot: "L244-TAO-02", loc: "Kho thường – Pallet 2", sys: 9800, real: 9800 },
  { id: "3", p: "Lê Hàn Quốc", lot: "L236-LE-01", loc: "Quầy – Kệ A2", sys: 800, real: 650 },
  { id: "4", p: "Xoài cát Hoà Lộc", lot: "L245-XOA-01", loc: "Quầy – Kệ B2", sys: 5400, real: 5520 },
  { id: "5", p: "Cherry Mỹ", lot: "L246-CHE-01", loc: "Kho lạnh – Ngăn 2", sys: 1200, real: null },
];
const costOf = (p: string) => PRODUCTS.find((x) => x.name === p)?.cost ?? 0;

/** M16. Phiếu kiểm kê. */
export function CountSheet({ noCost = false }: { noCost?: boolean }) {
  const narrow = useNarrow();
  return (
    <DocsBase kind="count">
      <SideSheet width={980} title="Phiếu kiểm kê KK000014" subtitle="Nháp · Kệ A1 – Quầy · chụp số liệu hệ thống lúc 08:00 30/11/2026"
        footer={<><Button label="Lưu tạm" icon={<Icon icon={Save} />} /><Button label="Gửi duyệt" variant="primary" icon={<Icon icon={Send} />} /></>}>
        <Banner status="warning" title="Táo Envy NZ L240-TAO-01 đã bán thêm 2,350 kg sau khi chụp số liệu" description="Chênh lệch tính trên số hệ thống lúc chụp; kiểm tra lại trước khi gửi duyệt." container="section" collapsible={false} icon={<Icon icon={ShieldAlert} />} />
        <HStack gap={2} wrap="wrap" vAlign="end">
          <TextInput label="Thêm hàng" isLabelHidden placeholder="Tìm hàng hoặc quét mã vạch" startIcon={Search} value="" onChange={() => {}} width={300} />
          <Button label="Quét mã" icon={<Icon icon={ScanLine} />} /><Button label="Theo nhóm" /><Button label="Nhập từ Excel" icon={<Icon icon={FileSpreadsheet} />} />
        </HStack>
        {narrow ? (
          <List hasDividers>
            {CROWS.map((r) => (
              <ListItem key={r.id} itemKey={r.id} label={r.p} description={`${r.lot} · Hệ thống ${fmtNum(r.sys)}`}
                endContent={<VStack gap={0.5} hAlign="end"><NumberInput label="Thực tế" isLabelHidden size="sm" value={r.real === null ? undefined : r.real / 1000} onChange={() => {}} placeholder="Nhập" />{r.real === null ? null : <Num size="xsm" tone={r.real < r.sys ? "red" : r.real > r.sys ? "green" : undefined}>{(r.real - r.sys > 0 ? "+" : "") + fmtNum(r.real - r.sys)}</Num>}</VStack>} />
            ))}
          </List>
        ) : (
        <Table<CountRow> data={CROWS} idKey="id" density="balanced" hasHover columns={[
          { key: "p", header: "Hàng", width: proportional(2, { minWidth: 150 }) },
          { key: "lot", header: "Lô", width: pixel(130) },
          { key: "loc", header: "Vị trí", width: pixel(160) },
          { key: "sys", header: "Hệ thống", align: "end", width: pixel(100), renderCell: (r) => fmtNum(r.sys) },
          { key: "real", header: "Thực tế", align: "end", width: pixel(130), renderCell: (r) => <NumberInput label="Thực tế" isLabelHidden size="sm" value={r.real === null ? undefined : r.real / 1000} onChange={() => {}} placeholder="Nhập" /> },
          { key: "diff", header: "Chênh lệch", align: "end", width: pixel(110), renderCell: (r) => r.real === null ? "—" : <Num tone={r.real < r.sys ? "red" : r.real > r.sys ? "green" : undefined}>{(r.real - r.sys > 0 ? "+" : "") + fmtNum(r.real - r.sys)}</Num> },
          ...(noCost ? [] : [{ key: "val", header: "Thành tiền chênh", align: "end" as const, width: pixel(140), renderCell: (r: CountRow) => r.real === null ? "—" : <Num tone={r.real < r.sys ? "red" : r.real > r.sys ? "green" : undefined}>{fmtVnd(Math.round(((r.real - r.sys) / 1000) * costOf(r.p)))}</Num> }]),
        ]} />
        )}
        <HStack hAlign="between" wrap="wrap"><Text type="supporting">4 / 5 dòng đã nhập thực tế</Text>{noCost ? null : <Text weight="semibold">Tổng chênh lệch: <Num tone="red">{fmtVnd(-1254000)}</Num></Text>}</HStack>
      </SideSheet>
    </DocsBase>
  );
}

/** M16 điện thoại: đếm bằng quét mã. */
export function CountMobile() {
  const [n, setN] = useState(4080);
  return (
    <ErpFrame active="/inventory" padding={4}>
      <VStack gap={4}>
        <Note kind="SỬA" base="phiếu kiểm kê" change="đếm bằng quét mã, nút ± lớn, bàn phím số 3 chữ số thập phân" />
        <Heading level={2}>Kiểm kê KK000014</Heading>
        <Button label="Quét mã vạch" icon={<Icon icon={ScanLine} />} variant="primary" size="lg" width="100%" />
        <Card padding={4}>
          <VStack gap={3}>
            <HStack gap={3} vAlign="center"><Text size="3xl">🍎</Text><VStack gap={0.5}><Heading level={3}>Táo Envy NZ</Heading><Text type="supporting">Lô L240-TAO-01 · Quầy – Kệ A1</Text></VStack></HStack>
            <HStack hAlign="between"><Text>Hệ thống</Text><Text weight="semibold">4,200 kg</Text></HStack>
            <HStack gap={3} vAlign="center" hAlign="center">
              <IconButton label="Giảm 0,100 kg" icon={<Icon icon={Minus} size="lg" />} size="lg" onClick={() => setN(n - 100)} />
              <NumberInput label="Thực tế (kg)" isLabelHidden size="lg" value={n / 1000} onChange={(v) => setN(Math.round(v * 1000))} />
              <IconButton label="Tăng 0,100 kg" icon={<Icon icon={Plus} size="lg" />} size="lg" onClick={() => setN(n + 100)} />
            </HStack>
            <HStack hAlign="between"><Text>Chênh lệch</Text><Num tone="red" bold>{fmtQty(n - 4200 > 0 ? n - 4200 : n - 4200)}</Num></HStack>
            <Button label="Xác nhận dòng" variant="primary" width="100%" />
          </VStack>
        </Card>
        <ProgressBar label="Tiến độ kiểm kê" value={4} max={5} hasValueLabel formatValueLabel={(v, m) => `${v}/${m} dòng`} />
      </VStack>
    </ErpFrame>
  );
}

/** M17. Chuyển kho lạnh sang quầy (gửi / nhận). */
export function TransferSheet({ receive = false }: { receive?: boolean }) {
  const narrow = useNarrow();
  const rows = [{ id: "1", p: "Cherry Mỹ", lot: "L248-CHE-02", q: 2000, r: 1950 }, { id: "2", p: "Nho xanh Úc", lot: "L242-NHO-01", q: 3000, r: 3000 }, { id: "3", p: "Dâu tây Đà Lạt hộp 250g", lot: "L251-DAU-02", q: 12000, r: 11800 }];
  return (
    <DocsBase kind="move">
      <SideSheet width={900} title={receive ? "Nhận hàng chuyển CK000031" : "Phiếu chuyển kho CK000032"} subtitle={receive ? "Đang chuyển · gửi 08:40 30/11/2026" : "Nháp"}
        footer={receive ? <><Button label="Để sau" /><Button label="Xác nhận đã nhận" variant="primary" icon={<Icon icon={CheckCircle2} />} /></> : <><Button label="Lưu tạm" /><Button label="Xuất chuyển" variant="primary" icon={<Icon icon={Truck} />} /></>}>
        <Stepper activeStep={receive ? 1 : 0} label="Tiến trình chuyển kho"><Step step={0} label="Nháp" /><Step step={1} label="Chuyển" /><Step step={2} label="Đã nhận" /></Stepper>
        <Grid columns={{ minWidth: 240 }} gap={3}>
          <Selector label="Kho đi" value="cold" onChange={() => {}} isDisabled={receive} options={[{ value: "cold", label: "Kho lạnh – Ngăn 2" }]} />
          <Selector label="Kho nhận" value="shop" onChange={() => {}} isDisabled={receive} options={[{ value: "shop", label: "Quầy – Kệ A1/B2" }]} />
        </Grid>
        {narrow ? (
          <List hasDividers>{rows.map((r) => <ListItem key={r.id} itemKey={r.id} label={r.p} description={`${r.lot} · chuyển ${fmtNum(r.q)}`} endContent={receive ? <VStack gap={0.5} hAlign="end"><NumberInput label="SL nhận" isLabelHidden size="sm" value={r.r / 1000} onChange={() => {}} />{r.q === r.r ? null : <Num size="xsm" tone="orange">{"Hao " + fmtNum(r.q - r.r)}</Num>}</VStack> : undefined} />)}</List>
        ) : (
        <Table<(typeof rows)[number]> data={rows} idKey="id" density="balanced" columns={[
          { key: "p", header: "Hàng", width: proportional(2, { minWidth: 160 }) }, { key: "lot", header: "Lô", width: pixel(130) },
          { key: "q", header: "SL chuyển", align: "end", width: pixel(110), renderCell: (r) => fmtNum(r.q) },
          ...(receive ? [
            { key: "r", header: "SL nhận", align: "end" as const, width: pixel(130), renderCell: (r: (typeof rows)[number]) => <NumberInput label="SL nhận" isLabelHidden size="sm" value={r.r / 1000} onChange={() => {}} /> },
            { key: "d", header: "Hao hụt khi chuyển", align: "end" as const, width: pixel(150), renderCell: (r: (typeof rows)[number]) => r.q === r.r ? "—" : <Num tone="orange">{fmtNum(r.q - r.r) + " kg"}</Num> },
          ] : []),
        ]} />
        )}
        {receive ? <TextArea label="Ghi chú nhận" value="Thùng cherry 1 hộp dập khi vận chuyển." onChange={() => {}} /> : <TextArea label="Ghi chú" value="" onChange={() => {}} placeholder="Ví dụ: chuyển ra quầy cho ca chiều" />}
        {receive ? <Banner status="info" title="Hao hụt khi chuyển (đề xuất, chờ duyệt)" description="Chênh giữa SL chuyển và SL nhận sẽ tạo phiếu xuất huỷ riêng, lý do 'hao khi chuyển'." container="section" collapsible={false} /> : null}
      </SideSheet>
    </DocsBase>
  );
}

/** M18. Phiếu xuất huỷ. */
export function WasteSheet({ state = "ok" }: { state?: "ok" | "over5" }) {
  const big = state === "over5";
  return (
    <DocsBase kind="waste">
      <SideSheet width={760} title="Phiếu xuất huỷ XH000011" subtitle="Nháp" footer={<><Button label="Lưu tạm" /><Button label={big ? "Gửi duyệt" : "Ghi sổ huỷ"} variant="primary" icon={<Icon icon={Trash2} />} /></>}>
        {big ? <Banner status="warning" title="Hao hụt 6,4% lượng nhập của lô, cần duyệt" description="Vượt ngưỡng 5%; phiếu sẽ chuyển chủ duyệt trước khi trừ kho. Giá trị 2.970.000 ₫ vượt 500.000 ₫ nên bắt buộc có ảnh (đề xuất)." container="section" collapsible={false} /> : null}
        <Grid columns={{ minWidth: 220 }} gap={3}>
          <Selector label="Lô" value="l6" onChange={() => {}} options={[{ value: "l6", label: "Dâu tây Đà Lạt hộp 250g · L250-DAU-01" }, { value: "l1", label: "Táo Envy NZ · L240-TAO-01" }]} />
          <NumberInput label="Số lượng huỷ (hộp)" value={big ? 54 : 6} onChange={() => {}} />
          <Selector label="Lý do" value="exp" onChange={() => {}} options={[{ value: "dam", label: "Dập" }, { value: "wilt", label: "Héo" }, { value: "exp", label: "Hết hạn" }, { value: "wt", label: "Hao cân" }, { value: "other", label: "Khác" }]} />
        </Grid>
        <HStack hAlign="between" wrap="wrap"><Text>Hao hụt của lô</Text><Num tone={big ? "orange" : undefined} bold>{big ? "54 / 840 hộp = 6,4%" : "6 / 840 hộp = 0,7%"}</Num></HStack>
        <VStack gap={2}><Heading level={4}>Ảnh chứng từ (đề xuất)</Heading><HStack gap={2} vAlign="center"><Thumbnail label="Ảnh 1" alt="Ảnh hộp dâu hỏng" /><Button label="Chụp / thêm ảnh" icon={<Icon icon={Camera} />} /></HStack></VStack>
        <TextArea label="Ghi chú" value="Hộp dâu nhũn, mốc cuối ngày." onChange={() => {}} />
      </SideSheet>
    </DocsBase>
  );
}

/** M18 điện thoại: 3 chạm quét lô, chọn lý do, chụp ảnh. */
export function WasteMobile() {
  return (
    <ErpFrame active="/inventory" padding={4}>
      <VStack gap={4}>
        <Note kind="MỚI" base="phiếu xuất huỷ" change="luồng 3 chạm: quét lô → chọn lý do → chụp ảnh → Huỷ" />
        <Stepper activeStep={1} label="Các bước huỷ" density="compact"><Step step={0} label="Quét lô" /><Step step={1} label="Lý do" /><Step step={2} label="Ảnh" /></Stepper>
        <Card padding={4}><VStack gap={1}><Heading level={3}>Dâu tây Đà Lạt hộp 250g</Heading><Text type="supporting">Lô L250-DAU-01 · HSD 01/12 · còn 24,000 hộp</Text></VStack></Card>
        <NumberInput label="Số hộp huỷ" size="lg" value={6} onChange={() => {}} />
        <Heading level={4}>Lý do</Heading>
        <SegmentedControl label="Lý do huỷ" value="exp" onChange={() => {}} layout="fill"><SegmentedControlItem value="dam" label="Dập" /><SegmentedControlItem value="wilt" label="Héo" /><SegmentedControlItem value="exp" label="Hết hạn" /></SegmentedControl>
        <Button label="Chụp ảnh" icon={<Icon icon={Camera} />} size="lg" width="100%" />
        <Button label="Huỷ 6 hộp" variant="destructive" size="lg" width="100%" icon={<Icon icon={Trash2} />} />
      </VStack>
    </ErpFrame>
  );
}

/** M18. Báo cáo hao hụt. */
export function WasteReport({ state = "ok" }: { state?: "ok" | "empty" }) {
  const narrow = useNarrow();
  const reasons = [["Hết hạn", 4120000], ["Dập", 1890000], ["Héo", 1240000], ["Hao cân", 860000], ["Khác", 210000]] as [string, number][];
  const top = [{ id: "1", p: "Dâu tây Đà Lạt hộp 250g", q: 54000, pc: 6.4, v: 1980000 }, { id: "2", p: "Cherry Mỹ", q: 3250, pc: 3.1, v: 1142000 }, { id: "3", p: "Xoài cát Hoà Lộc", q: 5100, pc: 4.2, v: 214000 }, { id: "4", p: "Táo Envy NZ", q: 3200, pc: 0.9, v: 317000 }];
  return (
    <Page active="/reports" padding={narrow ? 4 : 6}>
      <Top note={<Note kind="MỚI" base="/reports" change="báo cáo hao hụt theo lý do, ngày, hàng; % so lượng nhập; top hàng hao hụt" />} title="Báo cáo hao hụt" subtitle="01/11 – 30/11/2026" actions={<><Button label="Xuất Excel" icon={<Icon icon={Download} />} /></>} />
      {state === "empty" ? <EmptyState title="Chưa có hao hụt trong kỳ" description="Phiếu xuất huỷ và chênh lệch kiểm kê sẽ hiện ở đây." /> : (<>
        <StatRow><Stat label="Tổng hao hụt" value={fmtVnd(8320000)} tone="warning" /><Stat label="% so lượng nhập" value="2,6%" /><Stat label="Số phiếu huỷ" value="11" /><Stat label="Lô cần duyệt" value="1" tone="error" hint="vượt 5%" /></StatRow>
        <Grid columns={{ minWidth: 380 }} gap={4}>
          <Panel title="Theo lý do"><VStack gap={1}>{reasons.map(([l, v]) => <ProgressBar key={l} label={l} value={v} max={4200000} hasValueLabel formatValueLabel={(x) => fmtVnd(x)} variant={l === "Hết hạn" ? "warning" : "accent"} />)}</VStack></Panel>
          <Panel title="Top hàng hao hụt">
            <Table<(typeof top)[number]> data={top} idKey="id" density="compact" columns={[{ key: "p", header: "Hàng", width: proportional(2, { minWidth: 150 }) }, { key: "q", header: "SL huỷ", align: "end", width: pixel(100), renderCell: (r) => fmtNum(r.q) }, { key: "pc", header: "% nhập", align: "end", width: pixel(80), renderCell: (r) => <Num tone={r.pc > 5 ? "red" : undefined}>{r.pc.toLocaleString("vi-VN") + "%"}</Num> }, { key: "v", header: "Giá trị", align: "end", width: pixel(110), renderCell: (r) => fmtVnd(r.v) }]} />
          </Panel>
        </Grid>
      </>)}
    </Page>
  );
}
