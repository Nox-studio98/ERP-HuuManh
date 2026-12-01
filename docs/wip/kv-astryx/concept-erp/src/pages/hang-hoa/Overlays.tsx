// M3 sửa hàng, M4 dịch vụ (đề xuất), M5 nhóm hàng (đề xuất), M6 ngừng bán/xoá, M8 in tem, M10 xuất Excel.
import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { TreeList } from "@astryxdesign/core/TreeList";
import { Icon } from "@astryxdesign/core/Icon";
import { Divider } from "@astryxdesign/core/Divider";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Printer, Copy, Merge, Ban, Camera, Plus, Trash2, GripVertical, FileSpreadsheet, Download, AlertTriangle, Info, Lock } from "lucide-react";
import { PRODUCTS, LOTS, fmtVnd, fmtNum, fmtQty, margin, pct } from "./data";
import type { Product } from "./data";
import { Modal, SideSheet, Dot } from "./kit";

const P1 = PRODUCTS[0];
const groupOpts = ["Trái cây Việt", "Trái cây nhập khẩu", "Táo – Lê", "Cam – Quýt – Bưởi"].map((g) => ({ value: g, label: g }));

/** M3. Thêm / sửa / sao chép hàng hoá. */
export function ProductForm({ mode = "edit", errors = false }: { mode?: "edit" | "new" | "copy"; errors?: boolean }) {
  const p = P1;
  const isNew = mode === "new";
  const [tab, setTab] = useState("info");
  const [weigh, setWeigh] = useState(p.byWeight);
  const [lot, setLot] = useState(p.lot);
  const [active, setActive] = useState(true);
  const [name, setName] = useState(isNew ? "" : mode === "copy" ? p.name + " (bản sao)" : p.name);
  const title = isNew ? "Thêm hàng hoá" : mode === "copy" ? "Sao chép hàng hoá" : `Sửa hàng hoá · ${p.sku}`;
  return (
    <SideSheet title={title} subtitle={isNew ? "SKU để trống sẽ tự sinh (SP000015)" : `Phiên bản dữ liệu v7 · cập nhật 29/11/2026 17:02`}
      footer={<>
        {!isNew ? <><Button label="Sao chép" icon={<Icon icon={Copy} />} variant="ghost" /><Button label="Gộp mã trùng" icon={<Icon icon={Merge} />} variant="ghost" /><Button label="Ngừng bán" icon={<Icon icon={Ban} />} variant="ghost" /></> : null}
        <Button label="Bỏ qua" /><Button label="Lưu" variant="primary" /></>}>
      <TabList value={tab} onChange={setTab} hasDivider><Tab value="info" label="Thông tin" /><Tab value="online" label="Bán online" /></TabList>
      {errors ? <Banner status="error" title="Chưa lưu được" description="SKU SP000001 đã có ở hàng khác; mã vạch 2000001000007 trùng với Táo Envy NZ." container="section" collapsible={false} /> : null}
      <Grid columns={{ minWidth: 200 }} gap={3}>
        <TextInput label="Tên hàng (bắt buộc)" value={name} onChange={setName} placeholder="Ví dụ: Táo Envy NZ" status={isNew && errors ? { type: "error", message: "Nhập tên hàng" } : undefined} />
        <TextInput label="SKU" value={isNew || mode === "copy" ? "" : p.sku} onChange={() => {}} placeholder="Để trống: tự sinh" status={errors ? { type: "error", message: "SKU đã tồn tại" } : undefined} />
        <Selector label="Nhóm hàng" hasClear value={isNew ? null : p.group} onChange={() => {}} options={[...groupOpts, { value: "__new", label: "+ Tạo nhóm mới" }]} hasSearch />
        <TextInput label="Xuất xứ" value={isNew ? "" : p.origin} onChange={() => {}} />
        <Selector label="Đơn vị chính" value={p.unit} onChange={() => {}} isDisabled={!isNew} disabledMessage="Đơn vị chính bị khoá khi hàng đã có lô tồn" options={[{ value: "kg", label: "kg" }, { value: "hộp", label: "hộp" }, { value: "quả", label: "quả" }]} />
        <TextInput label="Mã vạch" value={isNew ? "" : p.barcode} onChange={() => {}} placeholder="Quét hoặc để trống" status={errors ? { type: "error", message: "Mã vạch trùng Táo Envy NZ" } : undefined} />
        <NumberInput label="Hạn dùng mặc định (ngày)" value={isNew ? undefined : 14} onChange={() => {}} />
        <NumberInput label="Tồn tối thiểu (kg)" value={isNew ? undefined : p.min / 1000} onChange={() => {}} />
        <Selector label="Thuế GTGT" value="5" onChange={() => {}} options={[{ value: "0", label: "0%" }, { value: "5", label: "5%" }, { value: "8", label: "8%" }, { value: "10", label: "10%" }]} />
        <Selector label="Vị trí mặc định" hasClear value={isNew ? null : p.loc} onChange={() => {}} options={["Quầy – Kệ A1", "Kho lạnh – Ngăn 2", "Kho thường – Pallet 2"].map((x) => ({ value: x, label: x }))} />
      </Grid>
      <HStack gap={6} wrap="wrap">
        <Switch label="Bán theo cân" value={weigh} onChange={setWeigh} />
        <Switch label="Quản lý lô – HSD" value={lot} onChange={setLot} />
        <Switch label="Đang bán" value={active} onChange={setActive} />
      </HStack>
      <Banner status="info" title="Tồn đầu kỳ nhập qua phiếu nhập" description="Biểu mẫu này không có ô tồn kho / giá vốn. Muốn có tồn đầu, tạo phiếu nhập hoặc phiếu kiểm kê." container="section" collapsible={false} />
      <VStack gap={2}>
        <Heading level={4}>Ảnh sản phẩm</Heading>
        <HStack gap={2} vAlign="center">
          <Thumbnail label={isNew ? "Chưa có ảnh" : "Ảnh chính"} alt="Ảnh chính" />
          <Thumbnail label="Ảnh phụ 1" alt="Ảnh phụ 1" />
          <Thumbnail label="Ảnh phụ 2" alt="Ảnh phụ 2" />
          <Button label="Thêm ảnh" icon={<Icon icon={Camera} />} />
        </HStack>
      </VStack>
      <VStack gap={2}>
        <HStack hAlign="between" vAlign="center"><Heading level={4}>Đơn vị quy đổi</Heading><Button size="sm" label="Thêm đơn vị" icon={<Icon icon={Plus} />} /></HStack>
        <Table<{ id: string; unit: string; f: string; code: string; price: number }> density="compact" idKey="id"
          data={[{ id: "1", unit: "kg", f: "1,000", code: p.barcode, price: p.price }, { id: "2", unit: "Khay 500 g", f: "0,500", code: "2000001500004", price: 77000 }]}
          columns={[
            { key: "unit", header: "Đơn vị", width: proportional(2, { minWidth: 110 }) },
            { key: "f", header: "Hệ số (kg)", align: "end", width: pixel(96) },
            { key: "code", header: "Mã vạch", width: pixel(140) },
            { key: "price", header: "Giá riêng", align: "end", width: pixel(100), renderCell: (r) => fmtVnd(r.price) },
          ]} />
        <Text type="supporting">Ví dụ: 1 khay 500 g = 0,500 kg → bán 3 khay trừ 1,500 kg khỏi kho.</Text>
      </VStack>
      <TextArea label="Mô tả" value="Táo Envy nhập New Zealand, ngọt giòn, ruột vàng kem." onChange={() => {}} />
    </SideSheet>
  );
}

/** M4. Form Dịch vụ (đề xuất, chờ duyệt). */
export function ServiceForm() {
  return (
    <SideSheet width={560} title="Thêm dịch vụ (đề xuất, chờ duyệt)" subtitle="Loại dịch vụ không có tồn kho, lô, HSD"
      footer={<><Button label="Bỏ qua" /><Button label="Lưu" variant="primary" /></>}>
      <Banner status="info" title="Đề xuất nghiệp vụ mới, chờ chủ duyệt" description="Hiện phí giao hàng, túi, công cắt gọt chưa là mặt hàng. Loại Dịch vụ cho phép bán trực tiếp ở POS và đơn sỉ." container="section" collapsible={false} />
      <Grid columns={{ minWidth: 200 }} gap={3}>
        <TextInput label="Tên dịch vụ (bắt buộc)" value="Công cắt gọt, gọt vỏ" onChange={() => {}} />
        <TextInput label="Mã (để trống tự sinh)" value="DV000001" onChange={() => {}} />
        <Selector label="Nhóm" value="Dịch vụ" onChange={() => {}} options={[{ value: "Dịch vụ", label: "Dịch vụ" }]} />
        <Selector label="Đơn vị" value="lần" onChange={() => {}} options={[{ value: "lần", label: "lần" }, { value: "kg", label: "kg" }]} />
        <NumberInput label="Giá bán (₫)" value={15000} onChange={() => {}} />
        <Selector label="Thuế GTGT" value="8" onChange={() => {}} options={[{ value: "5", label: "5%" }, { value: "8", label: "8%" }, { value: "10", label: "10%" }]} />
      </Grid>
      <Switch label="Bán trực tiếp ở POS" value onChange={() => {}} />
      <Text type="supporting">Đã ẩn: tồn kho, giá vốn, lô – HSD, vị trí, mã vạch cân.</Text>
    </SideSheet>
  );
}

/** M5. Quản lý nhóm hàng (đề xuất, chờ duyệt: cần parent_id). */
export function GroupDialog({ empty = false }: { empty?: boolean }) {
  const items = empty ? [] : [
    { id: "g1", label: "Trái cây Việt", startContent: <Icon icon={GripVertical} size="sm" />, endContent: <Text type="supporting">6 hàng</Text>, children: [
      { id: "g1a", label: "Miền Nam", endContent: <Text type="supporting">3 hàng</Text> }, { id: "g1b", label: "Miền Bắc", endContent: <Text type="supporting">3 hàng</Text> } ] },
    { id: "g2", label: "Trái cây nhập khẩu", startContent: <Icon icon={GripVertical} size="sm" />, endContent: <Text type="supporting">3 hàng</Text> },
    { id: "g3", label: "Táo – Lê", startContent: <Icon icon={GripVertical} size="sm" />, endContent: <Text type="supporting">2 hàng</Text> },
    { id: "g4", label: "Cam – Quýt – Bưởi", startContent: <Icon icon={GripVertical} size="sm" />, endContent: <Text type="supporting">2 hàng</Text> },
  ];
  return (
    <Modal width={760} title="Quản lý nhóm hàng (đề xuất, chờ duyệt)" subtitle="Nhóm hai cấp, kéo thả để sắp xếp" footer={<><Button label="Đóng" /><Button label="Lưu" variant="primary" /></>}>
      <Banner status="info" title="Cần thêm cột parent_id vào nhóm hàng" description="Hiện nhóm hàng là nhãn phẳng. Chủ chốt có làm 2 cấp hay không ở câu hỏi số 2." container="section" collapsible={false} />
      <Grid columns={{ minWidth: 280 }} gap={4}>
        <VStack gap={2}>
          <HStack hAlign="between" vAlign="center"><Heading level={4}>Cây nhóm</Heading><Button size="sm" icon={<Icon icon={Plus} />} label="Nhóm mới" /></HStack>
          {empty ? <Text type="supporting">Chưa có nhóm nào. Bấm Nhóm mới để tạo nhóm đầu tiên.</Text> : <TreeList items={items} density="compact" />}
        </VStack>
        <VStack gap={3}>
          <Heading level={4}>Chi tiết nhóm</Heading>
          <TextInput label="Tên nhóm" value={empty ? "" : "Miền Nam"} onChange={() => {}} />
          <Selector label="Nhóm cha" value={empty ? null : "Trái cây Việt"} onChange={() => {}} hasClear options={groupOpts} placeholder="Không (nhóm gốc)" />
          <Button variant="destructive" label="Xoá nhóm" icon={<Icon icon={Trash2} />} isDisabled />
          {empty ? null : <Text type="supporting">Nhóm Miền Nam còn 3 hàng nên chưa xoá được.</Text>}
        </VStack>
      </Grid>
    </Modal>
  );
}

/** M6. Ngừng bán / xoá có kiểm tra. */
export function StopDeleteDialog({ kind = "stop" }: { kind?: "stop" | "delete" }) {
  const p = P1;
  if (kind === "stop") return (
    <Modal width={560} title={`Ngừng bán ${p.name}?`} subtitle={p.sku} footer={<><Button label="Bỏ qua" /><Button label="Ngừng bán" variant="destructive" icon={<Icon icon={Ban} />} /></>}>
      <Banner status="warning" title="Hàng còn tồn và đang được dùng" description="Ngừng bán chỉ ẩn khỏi POS và website, không xoá dữ liệu. Bật lại bất cứ lúc nào." container="section" collapsible={false} />
      <VStack gap={2}>
        <HStack hAlign="between"><Text>Tồn kho hiện tại</Text><Text weight="semibold">{fmtQty(p.stock)}</Text></HStack>
        <HStack hAlign="between"><Text>Số lô còn tồn</Text><Text weight="semibold">3 lô</Text></HStack>
        <HStack hAlign="between"><Text>Đơn sỉ đang giữ hàng</Text><Text weight="semibold">2 đơn (DS000041, DS000044)</Text></HStack>
        <HStack hAlign="between"><Text>Đang hiện trên website</Text><Text weight="semibold">Có</Text></HStack>
      </VStack>
      <Switch label="Cũng ẩn khỏi website rauhuyhung.com" value onChange={() => {}} />
    </Modal>
  );
  return (
    <Modal width={600} title={`Xoá ${p.name}? (đề xuất, chờ duyệt)`} subtitle="Xoá hẳn là nghiệp vụ mới; Ngừng bán là cờ active hiện có" footer={<><Button label="Bỏ qua" /><Button label="Ngừng bán thay thế" variant="primary" icon={<Icon icon={Ban} />} /><Button label="Xoá" variant="destructive" isDisabled /></>}>
      <Banner status="error" title="Không thể xoá: hàng đã có chứng từ" description="Chứng từ đã phát hành là bất biến, nên không xoá mặt hàng đã dùng trong đó." container="section" collapsible={false} />
      <VStack gap={2}>
        <HStack hAlign="between"><Text>Hoá đơn bán lẻ</Text><Text weight="semibold">1.284 dòng</Text></HStack>
        <HStack hAlign="between"><Text>Phiếu nhập / đơn sỉ</Text><Text weight="semibold">72 dòng</Text></HStack>
        <HStack hAlign="between"><Text>Tồn kho</Text><Text weight="semibold">{fmtQty(p.stock)}</Text></HStack>
      </VStack>
      <Banner status="info" title="Gợi ý" description="Đề xuất Ngừng bán. Nếu cần dọn tồn, tạo phiếu xuất huỷ hoặc phiếu kiểm kê đưa về 0 trước." container="section" collapsible={false} />
    </Modal>
  );
}

/** M8. In tem mã vạch và tem cân. */
export function LabelDialog({ state = "ok" }: { state?: "ok" | "nobarcode" | "noprinter" }) {
  const [kind, setKind] = useState("weigh");
  const [paper, setPaper] = useState("50x30");
  const [src, setSrc] = useState("stock");
  const rows = [PRODUCTS[0], PRODUCTS[1], PRODUCTS[3]];
  return (
    <Modal width={1000} title="In tem mã vạch" subtitle="3 hàng · 24 tem" footer={<><Button label="Xuất Excel" icon={<Icon icon={FileSpreadsheet} />} variant="ghost" /><Button label="Bỏ qua" /><Button label={state === "noprinter" ? "In ra PDF" : "In 24 tem"} variant="primary" icon={<Icon icon={Printer} />} /></>}>
      {state === "nobarcode" ? <Banner status="warning" title="Cherry Mỹ chưa có mã vạch" description="Hệ thống sẽ tự sinh mã nội bộ (EAN-13 bắt đầu bằng 20) khi in. Thiếu giá thì tem không in được." container="section" collapsible={false} /> : null}
      {state === "noprinter" ? <Banner status="info" title="Chưa kết nối máy in" description="Xem trước và in ra PDF; nối máy in tem rồi in lại." container="section" collapsible={false} /> : null}
      <HStack gap={6} wrap="wrap" vAlign="start">
        <VStack gap={3} width={460}>
          <SegmentedControl label="Loại tem" value={kind} onChange={setKind} layout="fill">
            <SegmentedControlItem value="product" label="Sản phẩm" /><SegmentedControlItem value="weigh" label="Tem cân" /><SegmentedControlItem value="lot" label="Lô – HSD" />
          </SegmentedControl>
          <Table<Product> density="compact" idKey="id" data={rows} columns={[
            { key: "name", header: "Hàng", width: proportional(2, { minWidth: 130 }) },
            { key: "n", header: "Số tem", align: "end", width: pixel(90), renderCell: (p) => <NumberInput label="Số tem" isLabelHidden size="sm" value={p.id === "p1" ? 12 : 6} onChange={() => {}} /> },
            { key: "price", header: "Giá", align: "end", width: pixel(100), renderCell: (p) => fmtVnd(p.price) },
          ]} />
          <RadioList label="Số tem lấy theo" value={src} onChange={setSrc} orientation="horizontal" size="sm">
            <RadioListItem value="stock" label="Theo tồn" /><RadioListItem value="lot" label="Lô vừa nhập" /><RadioListItem value="manual" label="Nhập tay" />
          </RadioList>
          <Grid columns={2} gap={3}>
            <Selector label="Khổ giấy" value={paper} onChange={(v) => setPaper(v ?? "50x30")} options={[{ value: "50x30", label: "Cuộn 50×30" }, { value: "72x22", label: "Cuộn 72×22" }, { value: "a4", label: "A4 · 65 tem" }]} />
            <Selector label="Máy in" hasClear value={state === "noprinter" ? null : "tsc"} onChange={() => {}} placeholder="Chưa kết nối" options={[{ value: "tsc", label: "TSC TE210 (quầy)" }]} />
          </Grid>
          <CheckboxList label="Hiển thị trên tem" value={["price", "shop", "origin", "ean2"]} onChange={() => {}} density="compact">
            <CheckboxListItem value="price" label="Giá kèm /kg" /><CheckboxListItem value="shop" label="Tên cửa hàng" /><CheckboxListItem value="origin" label="Xuất xứ" />
            <CheckboxListItem value="date" label="Ngày đóng gói / HSD" /><CheckboxListItem value="ean2" label="EAN-2 cân (khớp POS)" />
          </CheckboxList>
          <Text type="supporting">Giá vốn không bao giờ in lên tem.</Text>
        </VStack>
        <VStack gap={3} width={400}>
          <Heading level={4}>Xem trước</Heading>
          <VStack gap={3}>
            <Card variant="muted" padding={3}><VStack gap={1}><Text type="supporting" size="xsm">Tem cân</Text><Text weight="bold">Rau Huy Hùng</Text><Text>Táo Envy NZ · New Zealand</Text><Text size="xl" weight="bold">154.000 ₫/kg</Text><Text type="supporting">Cân 1,250 kg · Thành tiền 192.500 ₫</Text><Text type="supporting" size="xsm">2 154000 0192500 3 (EAN-13)</Text></VStack></Card>
            <Card variant="muted" padding={3}><VStack gap={1}><Text type="supporting" size="xsm">Tem sản phẩm</Text><Text weight="bold">Táo Envy NZ</Text><Text>{P1.sku}</Text><Text size="xl" weight="bold">154.000 ₫/kg</Text><Text type="supporting" size="xsm">{P1.barcode}</Text></VStack></Card>
            <Card variant="muted" padding={3}><VStack gap={1}><Text type="supporting" size="xsm">Tem lô – HSD</Text><Text weight="bold">Táo Envy NZ</Text><Text>Lô L247-TAO-03</Text><Text>Nhập 27/11/2026</Text><Text weight="bold">HSD 14/12/2026</Text></VStack></Card>
          </VStack>
          <Text type="supporting">Tem cân dùng cùng EAN-2 với POS nên quét ra đúng giá; tem lô dùng để truy vết.</Text>
        </VStack>
      </HStack>
    </Modal>
  );
}

/** M10. Xuất Excel. */
export function ExportDialog({ noCost = false }: { noCost?: boolean }) {
  const [scope, setScope] = useState("filter");
  const [fmt, setFmt] = useState("xlsx");
  const [cols, setCols] = useState(["sku", "name", "group", "unit", "price", "stock"]);
  const opts = [["sku", "Mã hàng"], ["name", "Tên hàng"], ["group", "Nhóm hàng"], ["origin", "Xuất xứ"], ["unit", "Đơn vị"], ["barcode", "Mã vạch"], ["price", "Giá bán"], ["wholesale", "Giá sỉ"], ["stock", "Tồn kho"], ["min", "Tồn tối thiểu"], ["loc", "Vị trí"], ["supplier", "Nhà cung cấp"], ["tax", "Thuế GTGT"], ["cost", "Giá vốn"]];
  return (
    <Modal width={680} title="Xuất file hàng hoá" subtitle="Theo quyền xuất file (products.export)" footer={<><Button label="Bỏ qua" /><Button label={fmt === "xlsx" ? "Xuất .xlsx" : "Xuất .csv"} variant="primary" icon={<Icon icon={Download} />} /></>}>
      <RadioList label="Phạm vi" value={scope} onChange={setScope} orientation="horizontal">
        <RadioListItem value="sel" label="Đang chọn (3)" /><RadioListItem value="filter" label="Đang lọc (13)" /><RadioListItem value="all" label="Tất cả (14)" />
      </RadioList>
      <CheckboxList label="Cột cần xuất" value={cols} onChange={setCols} density="compact">
        {opts.filter(([k]) => !(noCost && k === "cost")).map(([k, l]) => <CheckboxListItem key={k} value={k} label={l} />)}
      </CheckboxList>
      {noCost ? <HStack gap={2} vAlign="center"><Icon icon={Lock} size="sm" /><Text type="supporting">Cột Giá vốn đã khoá vì tài khoản chưa có quyền xem giá vốn.</Text></HStack>
        : <HStack gap={2} vAlign="center"><Icon icon={Info} size="sm" /><Text type="supporting">Cột Giá vốn chỉ xuất được khi có quyền xem giá vốn (prices.view_cost).</Text></HStack>}
      <SegmentedControl label="Định dạng" value={fmt} onChange={setFmt}><SegmentedControlItem value="xlsx" label="Excel .xlsx" /><SegmentedControlItem value="csv" label="CSV" /></SegmentedControl>
    </Modal>
  );
}
