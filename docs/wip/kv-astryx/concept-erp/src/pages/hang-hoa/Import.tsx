// M9. Nhập Excel hàng hoá (có tuỳ chọn, trạng thái "Có thể trùng").
import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Banner } from "@astryxdesign/core/Banner";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Download, FileSpreadsheet, CheckCircle2 } from "lucide-react";
import { Page, Top, Note, Stat, StatRow, Dot, Panel, useNarrow } from "./kit";

type Row = { id: string; line: number; sku: string; name: string; group: string; price: string; st: "new" | "upd" | "dup" | "err"; msg: string };
const ROWS: Row[] = [
  { id: "1", line: 2, sku: "SP000001", name: "Táo Envy NZ", group: "Táo – Lê", price: "154.000", st: "upd", msg: "Cập nhật giá bán, nhóm" },
  { id: "2", line: 3, sku: "", name: "Quýt đường Bắc Kạn", group: "Cam – Quýt – Bưởi", price: "72.000", st: "new", msg: "Tạo mới, SKU tự sinh SP000015" },
  { id: "3", line: 4, sku: "", name: "Cam Mỹ loại 1", group: "Cam – Quýt – Bưởi", price: "86.000", st: "dup", msg: "Tên gần giống Cam Mỹ (SP000003)" },
  { id: "4", line: 5, sku: "SP000020", name: "Lựu đỏ Ai Cập", group: "Trái cây nhập khẩu", price: "119.000", st: "new", msg: "Tạo mới" },
  { id: "5", line: 6, sku: "SP000009", name: "Dâu tây Đà Lạt hộp 250g", group: "Trái cây Việt", price: "55.000", st: "dup", msg: "Mã vạch 8938500000011 trùng SP000009" },
  { id: "6", line: 7, sku: "", name: "", group: "Trái cây Việt", price: "abc", st: "err", msg: "Thiếu tên hàng; giá bán không phải số. Dòng này không ghi." },
  { id: "7", line: 8, sku: "SP000011", name: "Kiwi vàng Zespri", group: "Trái cây nhập khẩu", price: "199.000", st: "upd", msg: "Không đổi" },
];
const stDot = (s: Row["st"]) => s === "new" ? <Dot variant="success" label="Tạo mới" /> : s === "upd" ? <Dot variant="accent" label="Cập nhật" /> : s === "dup" ? <Dot variant="warning" label="Có thể trùng" /> : <Dot variant="error" label="Lỗi" />;

export default function ImportProducts({ stage = "preview" }: { stage?: "start" | "preview" | "done" | "toolong" | "badformat" }) {
  const narrow = useNarrow();
  const [kind, setKind] = useState("products");
  const [mode, setMode] = useState("update");
  const [cols, setCols] = useState(["name", "group", "price"]);
  const [filter, setFilter] = useState("all");
  const rows = ROWS.filter((r) => filter === "all" || r.st === filter);
  return (
    <Page active="/import" padding={narrow ? 4 : 6}>
      <Top note={<Note base="/import?kind=products" change="thêm khối tuỳ chọn (bỏ qua/cập nhật, chọn cột ghi đè, cảnh báo trùng) và trạng thái Có thể trùng" />}
        title="Nhập từ Excel" subtitle="Hàng hoá · tối đa 1.000 dòng một lần · không có tuỳ chọn tồn kho hay giá vốn" />
      <TabList value={kind} onChange={setKind} hasDivider overflow="scroll">
        <Tab value="products" label="Hàng hoá" /><Tab value="customers" label="Khách hàng" /><Tab value="suppliers" label="Nhà cung cấp" /><Tab value="prices" label="Bảng giá" />
      </TabList>
      <Grid columns={{ minWidth: 320 }} gap={4}>
        <Panel title="Bước 1 · Tải file mẫu">
          <Text type="supporting">Cột: Mã hàng, Tên hàng, Nhóm, Xuất xứ, Đơn vị, Mã vạch, Giá bán, Thuế GTGT, Tồn tối thiểu, HSD mặc định.</Text>
          <HStack><Button label="Tải mẫu hang-hoa.xlsx" icon={<Icon icon={Download} />} /></HStack>
        </Panel>
        <Panel title="Bước 2 · Chọn file">
          <Card variant="muted" padding={5}>
            <VStack gap={2} hAlign="center">
              <Icon icon={FileSpreadsheet} size="lg" />
              <Text weight="semibold">{stage === "start" ? "Kéo thả file .xlsx vào đây" : stage === "badformat" ? "danh-sach.pdf" : stage === "toolong" ? "hang-hoa-1250-dong.xlsx" : "hang-hoa-thang-12.xlsx"}</Text>
              <Text type="supporting">{stage === "start" ? "hoặc bấm Chọn file" : "Đã chọn"}</Text>
              <Button label={stage === "start" ? "Chọn file" : "Đổi file"} variant="secondary" />
            </VStack>
          </Card>
        </Panel>
      </Grid>
      <Panel title="Tuỳ chọn khi nhập">
        <Grid columns={{ minWidth: 300 }} gap={4}>
          <RadioList label="Hàng đã có (trùng mã hàng)" value={mode} onChange={setMode}>
            <RadioListItem value="skip" label="Bỏ qua" description="Giữ nguyên dữ liệu hiện có" />
            <RadioListItem value="update" label="Cập nhật" description="Ghi đè các cột được chọn bên cạnh" />
          </RadioList>
          <CheckboxList label="Cột được ghi đè khi cập nhật" value={cols} onChange={setCols} density="compact" isDisabled={mode === "skip"}>
            <CheckboxListItem value="name" label="Tên hàng" /><CheckboxListItem value="group" label="Nhóm hàng" /><CheckboxListItem value="price" label="Giá bán (qua duyệt)" /><CheckboxListItem value="barcode" label="Mã vạch" /><CheckboxListItem value="min" label="Tồn tối thiểu" />
          </CheckboxList>
        </Grid>
        <Collapsible defaultIsOpen={false} trigger={<Text weight="semibold">Cảnh báo trùng</Text>}>
          <CheckboxList label="Cảnh báo trùng" isLabelHidden value={["name", "barcode"]} onChange={() => {}} density="compact">
            <CheckboxListItem value="name" label="Tên gần giống hàng đã có" /><CheckboxListItem value="barcode" label="Mã vạch đã có ở hàng khác" />
          </CheckboxList>
        </Collapsible>
      </Panel>
      {stage === "start" ? <Banner status="info" title="Chưa chọn file" description="Chọn file Excel theo mẫu để xem trước kết quả. Chưa ghi gì vào kho." container="section" collapsible={false} /> : null}
      {stage === "toolong" ? <Banner status="error" title="File có 1.250 dòng, vượt giới hạn 1.000 dòng" description="Tách thành hai file rồi nhập lần lượt." container="section" collapsible={false} endContent={<Button label="Chọn file khác" />} /> : null}
      {stage === "badformat" ? <Banner status="error" title="Sai định dạng file" description="Chỉ nhận .xlsx hoặc .csv theo mẫu. Tải lại file mẫu ở Bước 1." container="section" collapsible={false} /> : null}
      {stage === "done" ? <Banner status="success" title="Đã nhập xong" description="Tạo mới 2 · Cập nhật 2 · Bỏ qua 2 (1 dòng lỗi không ghi, 2 dòng có thể trùng đã bỏ qua)." container="section" collapsible={false} icon={<Icon icon={CheckCircle2} />} /> : null}
      {stage === "preview" || stage === "done" ? (<>
        <StatRow>
          <Stat label="Dòng trong file" value="7" /><Stat label="Tạo mới" value="2" tone="success" /><Stat label="Cập nhật" value="2" /><Stat label="Có thể trùng" value="2" tone="warning" /><Stat label="Lỗi" value="1" tone="error" hint="không ghi" />
        </StatRow>
        <SegmentedControl label="Lọc kết quả" value={filter} onChange={setFilter}>
          <SegmentedControlItem value="all" label="Tất cả" /><SegmentedControlItem value="new" label="Mới" /><SegmentedControlItem value="upd" label="Cập nhật" /><SegmentedControlItem value="dup" label="Có thể trùng" /><SegmentedControlItem value="err" label="Lỗi" />
        </SegmentedControl>
        <Table<Row> data={rows} idKey="id" density="compact" hasHover columns={[
          { key: "line", header: "Dòng", width: pixel(80) },
          { key: "sku", header: "Mã hàng", width: pixel(110), renderCell: (r) => r.sku || "(tự sinh)" },
          { key: "name", header: "Tên hàng", width: proportional(2, { minWidth: 180 }), renderCell: (r) => r.name || "—" },
          { key: "group", header: "Nhóm", width: pixel(170) },
          { key: "price", header: "Giá bán", align: "end", width: pixel(100) },
          { key: "st", header: "Kết quả", width: pixel(140), renderCell: (r) => stDot(r.st) },
          { key: "msg", header: "Ghi chú", width: proportional(3, { minWidth: 260 }) },
        ]} />
        <HStack gap={2} hAlign="end"><Button label="Bỏ qua" /><Button variant="primary" label={stage === "done" ? "Xong" : "Nhập 4 dòng hợp lệ"} /></HStack>
      </>) : null}
    </Page>
  );
}
