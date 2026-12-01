// M12 Thiết lập giá (tab So sánh, Đổi giá có công thức), M13 Bảng giá có công thức (đề xuất).
import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Token } from "@astryxdesign/core/Token";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Banner } from "@astryxdesign/core/Banner";
import { List, ListItem } from "@astryxdesign/core/List";
import { Icon } from "@astryxdesign/core/Icon";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Card } from "@astryxdesign/core/Card";
import { Download, Upload, Search, AlertTriangle, Sigma } from "lucide-react";
import { Page, Top, Note, Panel, Dot, Num, useNarrow, SideSheet } from "./kit";
import { ErpFrame } from "../../frame/ErpFrame";
import { PRODUCTS, fmtVnd, margin, pct } from "./data";
import type { Product } from "./data";

const LISTS = [
  { value: "retail", label: "Giá chung (lẻ)" }, { value: "ws", label: "Giá sỉ công ty" }, { value: "online", label: "Giá online" }, { value: "vip", label: "Sỉ VIP (KH-0007)" }, { value: "event", label: "Giá lễ Tết" },
];
const r1000 = (n: number) => Math.round(n / 1000) * 1000;
function priceOf(p: Product, l: string) {
  if (l === "retail") return p.price;
  if (l === "ws") return p.id === "p5" ? 120000 : p.wholesale;
  if (l === "online") return r1000(p.price * 1.03);
  if (l === "vip") return p.id === "p3" ? 62000 : r1000(p.wholesale * 0.96);
  return r1000(p.price * 1.12);
}
const PROD = PRODUCTS.filter((p) => p.active).slice(0, 10);

function Cell({ p, l, edit }: { p: Product; l: string; edit?: boolean }) {
  const v = priceOf(p, l);
  const m = margin(v, p.cost);
  const bad = v <= p.cost || m < 8;
  if (edit) return <VStack gap={0.5}><NumberInput label="Giá" isLabelHidden size="sm" value={v} onChange={() => {}} /><Num size="xsm" tone="orange">{`Biên ${pct(m)}`}</Num></VStack>;
  return (
    <VStack gap={0} hAlign="end">
      <Num tone={bad ? (v <= p.cost ? "red" : "orange") : undefined}>{fmtVnd(v)}</Num>
      <Text type="supporting" size="xsm">{bad ? "Biên " + pct(m) + (v <= p.cost ? " · dưới vốn" : " · thấp") : "Biên " + pct(m)}</Text>
    </VStack>
  );
}

const TABS = (v: string) => (
  <TabList value={v} onChange={() => {}} hasDivider overflow="scroll">
    <Tab value="change" label="Đổi giá" /><Tab value="lists" label="Bảng giá" /><Tab value="hist" label="Lịch sử" /><Tab value="cmp" label="So sánh" />
  </TabList>
);

/** M12 tab So sánh. */
export function PriceCompare({ state = "ok" }: { state?: "ok" | "limit" | "empty" }) {
  const narrow = useNarrow();
  const [sel, setSel] = useState(["retail", "ws", "online", "vip"]);
  const [flt, setFlt] = useState("all");
  const rows = state === "empty" ? [] : PROD.filter((p) => flt === "all" || (flt === "cost" && sel.some((l) => priceOf(p, l) <= p.cost)) || (flt === "buy" && sel.some((l) => priceOf(p, l) <= p.lastBuy)));
  const cols = sel.map((l) => LISTS.find((x) => x.value === l)!);
  return (
    <Page active="/prices" padding={narrow ? 4 : 6}>
      <Top note={<Note kind="MỚI" base="/prices (3 tab Đổi giá / Bảng giá / Lịch sử)" change="tab So sánh: nhiều bảng giá cạnh nhau, biên lãi dưới mỗi giá, lọc rà soát, sửa tại ô, xuất/nhập Excel" />}
        title="Thiết lập giá" subtitle="Mọi thay đổi giá vẫn gửi qua duyệt" actions={<><Button label="Nhập Excel" icon={<Icon icon={Upload} />} /><Button label="Xuất Excel" icon={<Icon icon={Download} />} /></>} />
      {TABS("cmp")}
      <HStack gap={3} wrap="wrap" vAlign="end">
        <MultiSelector label="Bảng giá so sánh (tối đa 5)" options={LISTS} value={sel} onChange={(v) => setSel(v.slice(0, 5))} triggerDisplay="count" formatValue={(items) => `${items.length} bảng giá`} placeholder="Chọn bảng giá" searchPlaceholder="Tìm bảng giá" size="md" />
        <SegmentedControl label="Rà soát" value={flt} onChange={setFlt}>
          <SegmentedControlItem value="all" label="Tất cả" /><SegmentedControlItem value="cost" label="Giá bán ≤ giá vốn" /><SegmentedControlItem value="buy" label="≤ giá nhập cuối" />
        </SegmentedControl>
      </HStack>
      <HStack gap={2} wrap="wrap">{cols.map((c) => <Token key={c.value} label={c.label} onRemove={() => setSel(sel.filter((x) => x !== c.value))} />)}</HStack>
      {state === "limit" ? <Banner status="warning" title="Chỉ so sánh tối đa 5 bảng giá" description="Bỏ bớt một bảng giá trước khi thêm bảng khác." container="section" collapsible={false} /> : null}
      {rows.length === 0 ? <EmptyState title="Không có hàng nào chạm giá vốn" description="Các bảng giá đang chọn đều có biên lãi an toàn. Bỏ bộ lọc để xem toàn bộ." actions={<Button label="Xem tất cả" onClick={() => setFlt("all")} />} /> : narrow ? (
        <List hasDividers>
          {rows.map((p) => (
            <ListItem key={p.id} itemKey={p.id} startContent={<Text size="2xl">{p.thumb}</Text>} label={p.name} description={`Vốn ${fmtVnd(p.cost)} · nhập cuối ${fmtVnd(p.lastBuy)}`}
              endContent={<VStack gap={0.5} hAlign="end"><Text weight="semibold">{fmtVnd(priceOf(p, "retail"))}</Text><Text size="xsm" color="secondary">{`Sỉ ${fmtVnd(priceOf(p, "ws"))}`}</Text><Text size="xsm" color="secondary">{`Biên ${pct(margin(priceOf(p, "retail"), p.cost))}`}</Text></VStack>} />
          ))}
        </List>
      ) : (
        <Table<Product> data={rows} idKey="id" density="balanced" hasHover
          emptyState={<VStack padding={6} hAlign="center"><Text>Không có hàng nào có giá bán chạm giá vốn.</Text></VStack>}
          columns={[
            { key: "name", header: "Hàng hoá", width: proportional(2, { minWidth: 200 }), renderCell: (p) => <HStack gap={2} vAlign="center"><Text size="xl">{p.thumb}</Text><VStack gap={0}><Text weight="medium">{p.name}</Text><Text type="supporting" size="xsm">{p.sku}</Text></VStack></HStack> },
            { key: "cost", header: "Giá vốn BQ", align: "end", width: pixel(120), renderCell: (p) => fmtVnd(p.cost) },
            { key: "buy", header: "Giá nhập cuối", align: "end", width: pixel(130), renderCell: (p) => fmtVnd(p.lastBuy) },
            ...cols.map((c) => ({ key: c.value, header: c.label, align: "end" as const, width: pixel(150), renderCell: (p: Product) => <Cell p={p} l={c.value} edit={p.id === "p2" && c.value === "ws"} /> })),
          ]} />
      )}
      <Text type="supporting">Ô đỏ: biên dưới 8% hoặc chạm giá vốn. Bấm vào ô để sửa; thay đổi được gom lại và gửi duyệt một lần.</Text>
    </Page>
  );
}

/** M12 tab Đổi giá có công thức. */
export function PriceFormula({ state = "ok" }: { state?: "ok" | "warn" }) {
  const narrow = useNarrow();
  const [base, setBase] = useState("retail");
  const [pctv, setPctv] = useState(state === "warn" ? -22 : 5);
  const [round, setRound] = useState("1000");
  const [minM, setMinM] = useState(true);
  const rd = Number(round);
  const calc = (p: Product) => Math.round((priceOf(p, base) * (1 + pctv / 100)) / rd) * rd;
  return (
    <Page active="/prices" padding={narrow ? 4 : 6}>
      <Top note={<Note base="/prices tab Đổi giá" change="thêm khối Công thức (bảng gốc ± %, làm tròn, giữ biên tối thiểu) điền sẵn ô Giá mới; áp dụng và duyệt như hiện nay" />}
        title="Thiết lập giá" subtitle="Đổi giá hàng loạt cho hàng đang hiện" actions={<Button label="Xem lịch sử" />} />
      {TABS("change")}
      <Panel title="Công thức">
        <Grid columns={{ minWidth: 200 }} gap={3}>
          <Selector label="Áp cho" value="shown" onChange={() => {}} options={[{ value: "shown", label: "Hàng đang hiện (10)" }, { value: "group", label: "Cả nhóm Trái cây nhập khẩu" }, { value: "selected", label: "Hàng đã chọn" }]} />
          <Selector label="Bảng gốc" value={base} onChange={(v) => setBase(v ?? "retail")} options={LISTS.slice(0, 4)} />
          <NumberInput label="Điều chỉnh (%)" value={pctv} onChange={setPctv} />
          <Selector label="Làm tròn" value={round} onChange={(v) => setRound(v ?? "1000")} options={[{ value: "500", label: "Tới 500 ₫" }, { value: "1000", label: "Tới 1.000 ₫" }, { value: "5000", label: "Tới 5.000 ₫" }]} />
        </Grid>
        <HStack gap={4} vAlign="center" wrap="wrap"><Switch label="Giữ biên tối thiểu 8%" value={minM} onChange={setMinM} /><Button label="Áp công thức vào ô Giá mới" icon={<Icon icon={Sigma} />} variant="primary" /></HStack>
      </Panel>
      {state === "warn" ? <Banner status="warning" title="3 hàng chạm giá vốn sau làm tròn" description="Cam Mỹ, Sầu riêng Ri6 và Lê Hàn Quốc có biên dưới 8%. Hệ thống giữ giá cũ cho các dòng này nếu bật 'Giữ biên tối thiểu'." container="section" collapsible={false} icon={<Icon icon={AlertTriangle} />} /> : null}
      {narrow ? (
        <List hasDividers>{PROD.slice(0, 6).map((p) => <ListItem key={p.id} itemKey={p.id} label={p.name} description={`Hiện ${fmtVnd(priceOf(p, base))} · biên ${pct(margin(calc(p), p.cost))}`} endContent={<Text weight="semibold">{fmtVnd(calc(p))}</Text>} />)}</List>
      ) : (
        <Table<Product> data={PROD} idKey="id" density="balanced" hasHover columns={[
          { key: "name", header: "Hàng hoá", width: proportional(2, { minWidth: 200 }) },
          { key: "cost", header: "Giá vốn BQ", align: "end", width: pixel(120), renderCell: (p) => fmtVnd(p.cost) },
          { key: "cur", header: "Giá hiện tại", align: "end", width: pixel(130), renderCell: (p) => fmtVnd(priceOf(p, base)) },
          { key: "new", header: "Giá mới", align: "end", width: pixel(150), renderCell: (p) => <NumberInput label="Giá mới" isLabelHidden size="sm" value={calc(p)} onChange={() => {}} /> },
          { key: "m", header: "Biên mới", align: "end", width: pixel(110), renderCell: (p) => { const m = margin(calc(p), p.cost); return <Num tone={m < 8 ? "orange" : undefined}>{pct(m)}</Num>; } },
          { key: "w", header: "Cảnh báo", width: pixel(170), renderCell: (p) => margin(calc(p), p.cost) < 8 ? <Dot variant={calc(p) <= p.cost ? "error" : "warning"} label={calc(p) <= p.cost ? "Dưới giá vốn" : "Biên thấp"} /> : <Text type="supporting">—</Text> },
        ]} />
      )}
      <HStack gap={2} hAlign="end" wrap="wrap"><Button label="Bỏ qua" /><Button variant="primary" label="Gửi duyệt 10 thay đổi" /></HStack>
    </Page>
  );
}

/** M13 Bảng giá có công thức (đề xuất, chờ duyệt). */
export function PriceListSheet() {
  const [auto, setAuto] = useState(false);
  return (
    <ErpFrame active="/prices" padding={6}>
      <VStack gap={4}>
        <Top note={<Note kind="MỚI" base="/prices tab Bảng giá" change="thêm khối Công thức và cột Công thức trong danh sách (đề xuất, chờ duyệt)" />} title="Thiết lập giá" subtitle="Bảng giá (đề xuất, chờ duyệt)" actions={<Button variant="primary" label="Thêm bảng giá" />} />
        {TABS("lists")}
        <Table<{ id: string; n: string; ch: string; f: string; pr: number }> idKey="id" density="balanced" hasHover data={[
          { id: "1", n: "Giá chung (lẻ)", ch: "POS", f: "—", pr: 1 }, { id: "2", n: "Giá sỉ công ty", ch: "Sỉ", f: "Giá chung −10%, làm tròn 1.000", pr: 2 }, { id: "3", n: "Sỉ VIP (KH-0007)", ch: "Sỉ", f: "Giá sỉ công ty −4%", pr: 3 }, { id: "4", n: "Giá online", ch: "Website", f: "Giá chung +3%", pr: 4 }]}
          columns={[{ key: "n", header: "Tên bảng giá", width: proportional(2, { minWidth: 170 }) }, { key: "ch", header: "Kênh", width: pixel(100) }, { key: "f", header: "Công thức", width: proportional(3, { minWidth: 240 }) }, { key: "pr", header: "Ưu tiên", align: "end", width: pixel(90) }]} />
      </VStack>
      <SideSheet width={560} title="Sửa bảng giá · Sỉ VIP (KH-0007)" subtitle="Đề xuất, chờ duyệt: bảng giá tính từ bảng gốc" footer={<><Button label="Bỏ qua" /><Button variant="primary" label="Lưu" /></>}>
        <Grid columns={{ minWidth: 200 }} gap={3}>
          <TextInput label="Tên" value="Sỉ VIP (KH-0007)" onChange={() => {}} />
          <Selector label="Kênh" value="ws" onChange={() => {}} options={[{ value: "ws", label: "Sỉ" }]} />
          <Selector label="Loại" value="cust" onChange={() => {}} options={[{ value: "cust", label: "Khách riêng" }]} />
          <Selector label="Khách riêng" value="KH-0007" onChange={() => {}} options={[{ value: "KH-0007", label: "KH-0007 (công ty mẹ, mọi chi nhánh)" }]} />
          <NumberInput label="Ưu tiên" value={3} onChange={() => {}} />
        </Grid>
        <Heading level={4}>Công thức</Heading>
        <Grid columns={{ minWidth: 200 }} gap={3}>
          <Selector label="Bảng gốc" value="ws" onChange={() => {}} options={[{ value: "ws", label: "Giá sỉ công ty" }]} />
          <NumberInput label="Điều chỉnh (%)" value={-4} onChange={() => {}} />
          <Selector label="Làm tròn" value="1000" onChange={() => {}} options={[{ value: "1000", label: "Tới 1.000 ₫" }]} />
          <Selector label="Hàng chưa có giá" value="skip" onChange={() => {}} options={[{ value: "skip", label: "Bỏ trống" }, { value: "base", label: "Lấy giá bảng gốc" }]} />
        </Grid>
        <Switch label="Tự cập nhật khi bảng gốc đổi" description="Mặc định tắt; khi bật, thay đổi vẫn gửi duyệt" value={auto} onChange={setAuto} />
        <Switch label="Thêm sẵn mọi hàng đang bán" value onChange={() => {}} />
      </SideSheet>
    </ErpFrame>
  );
}
