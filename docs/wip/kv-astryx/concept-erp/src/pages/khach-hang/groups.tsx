// Màn 8, 9, 10: nhóm khách hàng (danh sách, tạo/sửa, chi tiết).
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Token } from "@astryxdesign/core/Token";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Item } from "@astryxdesign/core/Item";
import { List } from "@astryxdesign/core/List";
import { Plus, Trash2, Search, ArrowLeft, Sparkles, Tag, RotateCcw, UserMinus, UserPlus, Users } from "lucide-react";
import { NHOM, KHACH } from "./data";
import type { Group, Kh } from "./data";
import { Page, PageTitle, TypeBadge, useCompact, vnd } from "./kit";
import { Modal } from "./dialogs";

type Row = Record<string, unknown>;

export function NhomList({ empty = false, initialDialog = false, dialogErrors = false }: { empty?: boolean; initialDialog?: boolean; dialogErrors?: boolean }) {
  const compact = useCompact();
  const [q, setQ] = useState("");
  const [dlg, setDlg] = useState(initialDialog);
  const data = empty ? NHOM.filter((g) => !g.auto) : NHOM;
  const rows = data.filter((g) => g.name.toLowerCase().includes(q.toLowerCase()));
  const cols: TableColumn<Group>[] = [
    { key: "name", header: "Tên nhóm", width: proportional(2, { minWidth: 180 }), renderCell: (g: Group) => <Link href="#khach-hang-nhom-chi-tiet"><Text weight="medium">{g.name}</Text></Link> },
    { key: "scope", header: "Áp dụng cho", width: pixel(120), renderCell: (g: Group) => <Badge label={g.scope} variant={g.scope === "Khách sỉ" ? "purple" : "teal"} /> },
    { key: "rule", header: "Điều kiện", width: proportional(3, { minWidth: 260 }), renderCell: (g: Group) => <HStack gap={2} vAlign="center">{g.auto ? <Badge label="Tự động" variant="info" /> : null}<Text>{g.rule}</Text></HStack> },
    { key: "updated", header: "Cập nhật", width: pixel(140), renderCell: (g: Group) => <Text type="supporting">{g.updated}</Text> },
    { key: "members", header: "Số khách", align: "end", width: pixel(90), renderCell: (g: Group) => <Link href="#khach-hang-danh-sach"><Text hasTabularNumbers>{g.members.toLocaleString("vi-VN")}</Text></Link> },
    { key: "price", header: "Giá / giảm giá", width: pixel(140) },
    { key: "del", header: "", width: pixel(56), align: "end", renderCell: (g: Group) => <IconButton label={`Xoá nhóm ${g.name}`} tooltip={g.members ? "Không xoá được nhóm còn khách" : "Xoá nhóm"} icon={<Icon icon={Trash2} />} variant="ghost" size="sm" isDisabled={g.members > 0} /> },
  ];
  return (
    <Page header={<PageTitle title="Nhóm khách hàng" dep="/customer-groups (chỉ có API GET, chưa có màn) · MỚI: màn quản lý nhóm, nhóm tự động, đếm khách trước khi tạo"
      actions={<Button label="Nhóm khách hàng" variant="primary" size="sm" icon={<Icon icon={Plus} />} onClick={() => setDlg(true)} />} />}>
      <VStack gap={4}>
        <HStack gap={2} wrap="wrap" vAlign="center">
          <VStack width={compact ? "100%" : 340}><TextInput label="Tìm nhóm" isLabelHidden size="sm" type="search" startIcon={<Icon icon={Search} />} value={q} onChange={setQ} placeholder="Tìm theo tên nhóm" hasClear /></VStack>
        </HStack>
        <VStack gap={1}>
          <HStack gap={1} vAlign="center"><Icon icon={Sparkles} size="sm" color="accent" /><Text type="supporting">Gợi ý tạo nhanh (đã đếm số khách):</Text></HStack>
          <HStack gap={2} wrap="wrap">
            <Token label="Chi tiêu cao · 49 khách" size="sm" onClick={() => setDlg(true)} />
            <Token label="Sinh nhật tháng này · 12 khách" size="sm" onClick={() => setDlg(true)} />
            <Token label="Lâu không mua · 86 khách" size="sm" onClick={() => setDlg(true)} />
            <Token label="Nợ quá hạn · 3 khách" size="sm" onClick={() => setDlg(true)} />
          </HStack>
        </VStack>
        {empty ? <Banner status="info" title="Chưa có nhóm tự động" description="Nhóm tự động chạy trong tác vụ đêm 02:00 và chuyển khách theo điều kiện. Hãy bắt đầu từ một gợi ý ở trên." collapsible={false} /> : null}
        {rows.length === 0 ? <EmptyState icon={<Icon icon={Users} size="lg" />} title="Không tìm thấy nhóm" actions={<Button label="Xoá tìm kiếm" onClick={() => setQ("")} />} /> : compact ? (
          <List hasDividers edge="bleed">
            {rows.map((g) => <Item key={g.id} label={g.name} description={`${g.scope} · ${g.members.toLocaleString("vi-VN")} khách · ${g.price}`} endContent={g.auto ? <Badge label="Tự động" variant="info" /> : undefined} href="#khach-hang-nhom-chi-tiet" />)}
          </List>
        ) : <Table<Group> data={rows} columns={cols} idKey="id" density="compact" hasHover />}
        {compact ? <Text type="supporting">Tạo và sửa nhóm làm trên máy tính.</Text> : null}
        <Text type="supporting">Mỗi khách thuộc một nhóm; nhóm quyết định bảng giá (nhóm sỉ chỉ dùng bảng giá, không giảm %). Không xoá được nhóm còn khách.</Text>
      </VStack>
      <NhomTaoDialog isOpen={dlg} onOpenChange={setDlg} errors={dialogErrors} />
    </Page>
  );
}

export function NhomTaoDialog({ isOpen, onOpenChange, errors = false }: { isOpen: boolean; onOpenChange: (o: boolean) => void; errors?: boolean }) {
  const [scope, setScope] = useState("retail");
  const [mau, setMau] = useState("spend");
  const [upd, setUpd] = useState("auto");
  const [now, setNow] = useState(true);
  const [name, setName] = useState(errors ? "" : "Khách chi tiêu cao");
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} width={720} title="Tạo nhóm khách hàng" subtitle="MỚI: điều kiện tự động, đếm trước số khách"
      footer={<><Button label="Bỏ qua" variant="ghost" onClick={() => onOpenChange(false)} /><Button label="Lưu nhóm" variant="primary" isDisabled={!name} onClick={() => onOpenChange(false)} /></>}>
      <Selector label="Bắt đầu từ mẫu" value={mau} onChange={setMau} options={[
        { value: "spend", label: "Chi tiêu cao", description: "Tổng bán lớn trong 12 tháng" }, { value: "bday", label: "Sinh nhật tháng này" },
        { value: "idle", label: "Lâu không mua" }, { value: "debt", label: "Nợ quá hạn" }, { value: "own", label: "Tự tạo điều kiện" }]} />
      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <TextInput label="Tên nhóm" isRequired value={name} onChange={setName} status={!name ? { type: "error", message: "Nhập tên nhóm" } : undefined} />
        <NumberInput label="Giảm giá mặc định" value={5} onChange={() => {}} units="%" min={0} max={100} description="Chỉ cho nhóm khách lẻ" />
        <VStack gap={1}><Text type="label">Áp dụng cho</Text>
          <SegmentedControl label="Áp dụng cho" size="sm" value={scope} onChange={setScope}><SegmentedControlItem value="retail" label="Khách lẻ" /><SegmentedControlItem value="b2b" label="Khách sỉ" /><SegmentedControlItem value="both" label="Cả hai" /></SegmentedControl></VStack>
        <Selector label="Người phụ trách" value="o" onChange={() => {}} options={[{ value: "o", label: "Chủ cửa hàng" }, { value: "q", label: "Phạm Văn Quý" }]} />
      </Grid>
      <VStack gap={2}>
        <Heading level={4}>Điều kiện (khách phải thoả tất cả)</Heading>
        <Grid columns={{ minWidth: 160, max: 3 }} gap={2}>
          <Selector label="Tiêu chí" size="sm" value="sales" onChange={() => {}} options={[{ value: "sales", label: "Tổng bán" }, { value: "count", label: "Số lần mua" }, { value: "debt", label: "Công nợ" }, { value: "points", label: "Điểm" }, { value: "month", label: "Tháng sinh" }, { value: "area", label: "Khu vực" }]} />
          <Selector label="Toán tử" size="sm" value="gte" onChange={() => {}} options={[{ value: "gte", label: "Lớn hơn hoặc bằng" }, { value: "lt", label: "Nhỏ hơn" }, { value: "eq", label: "Bằng" }]} />
          <NumberInput label="Giá trị" size="sm" value={errors ? null : 20000000} onChange={() => {}} units="₫" formatValue={(v) => v.toLocaleString("vi-VN")} status={errors ? { type: "error", message: "Chưa nhập giá trị" } : undefined} />
          <Selector label="Tiêu chí" size="sm" value="count" onChange={() => {}} options={[{ value: "count", label: "Số lần mua" }]} />
          <Selector label="Toán tử" size="sm" value="gte" onChange={() => {}} options={[{ value: "gte", label: "Lớn hơn hoặc bằng" }]} />
          <NumberInput label="Giá trị" size="sm" value={6} onChange={() => {}} units="lần" />
        </Grid>
        <HStack gap={2} wrap="wrap" vAlign="center">
          <Button label="Thêm điều kiện" size="sm" variant="ghost" icon={<Icon icon={Plus} />} />
          <Selector label="Thời gian" isLabelHidden size="sm" width={200} value="12m" onChange={() => {}} options={[{ value: "12m", label: "Trong 12 tháng gần nhất" }, { value: "6m", label: "Trong 6 tháng" }, { value: "all", label: "Từ trước đến nay" }]} />
        </HStack>
        {errors ? <Banner status="warning" title="Không lấy được số khách" description="Điều kiện chưa đủ giá trị nên chưa đếm được. Điền đủ điều kiện rồi bấm Đếm lại." endContent={<Button label="Đếm lại" size="sm" />} collapsible={false} /> : <Banner status="success" title="Có 49 khách đáp ứng điều kiện" description="Gồm 41 đang ở nhóm Khách thân thiết và 8 ở nhóm Khách lẻ." collapsible={false} />}
      </VStack>
      <HStack gap={3} wrap="wrap" vAlign="center" justify="between">
        <VStack gap={1}><Text type="label">Cơ chế cập nhật</Text>
          <SegmentedControl label="Cơ chế cập nhật" size="sm" value={upd} onChange={setUpd}><SegmentedControlItem value="auto" label="Tự động mỗi đêm 02:00" /><SegmentedControlItem value="manual" label="Chỉ khi bấm Cập nhật" /></SegmentedControl></VStack>
        <Switch label="Chuyển ngay khách thoả điều kiện vào nhóm" value={now} onChange={setNow} />
      </HStack>
      <Text type="supporting">Nhóm tự động chạy trong tác vụ định kỳ hiện có (không thêm cron). Khách đổi nhóm thì bảng giá đổi từ đơn sau.</Text>
    </Modal>
  );
}

export function NhomChiTiet() {
  const compact = useCompact();
  const [tab, setTab] = useState("members");
  const [mem, setMem] = useState("ok");
  const members = KHACH.filter((k) => k.type === "retail" && k.sales >= 5000000).slice(0, 5);
  return (
    <Page header={<PageTitle
      back={<Link href="#khach-hang-nhom"><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Nhóm khách hàng</Text></HStack></Link>}
      title="Khách thân thiết" dep="/customer-groups/:id · MỚI: thành viên đủ điều kiện/thêm tay/đã loại, nối khuyến mãi"
      actions={<><Button label="Cập nhật ngay" size="sm" icon={<Icon icon={RotateCcw} />} /><Button label="Sửa nhóm" size="sm" /></>} />}>
      <VStack gap={4}>
        <HStack gap={2} wrap="wrap"><Badge label="Khách lẻ" variant="teal" /><Badge label="Tự động" variant="info" /><Text type="supporting">138 khách · cập nhật 30/11/2026 02:00</Text></HStack>
        <TabList value={tab} onChange={setTab} size="sm" hasDivider>
          <Tab value="info" label="Thông tin" /><Tab value="members" label="Danh sách khách" /><Tab value="perks" label="Ưu đãi" /><Tab value="promo" label="Khuyến mãi" />
        </TabList>
        {tab === "info" ? (
          <Grid columns={{ minWidth: 320, max: 2 }} gap={6}>
            <MetadataList columns={1} label={{ width: 150 }}>
              <MetadataListItem label="Tên nhóm">Khách thân thiết</MetadataListItem>
              <MetadataListItem label="Áp dụng cho">Khách lẻ</MetadataListItem>
              <MetadataListItem label="Giảm giá mặc định">3%</MetadataListItem>
              <MetadataListItem label="Người phụ trách">Chủ cửa hàng</MetadataListItem>
              <MetadataListItem label="Cơ chế cập nhật">Tự động mỗi đêm 02:00</MetadataListItem>
            </MetadataList>
            <VStack gap={2}><Heading level={4}>Điều kiện</Heading>
              <Table density="compact" idKey="c" data={[{ c: "Tổng bán ≥ 5.000.000 ₫", t: "12 tháng gần nhất" }, { c: "Số lần mua ≥ 4 lần", t: "12 tháng gần nhất" }]} columns={[{ key: "c", header: "Điều kiện" }, { key: "t", header: "Thời gian" }]} /></VStack>
          </Grid>
        ) : null}
        {tab === "members" ? (
          <VStack gap={3}>
            <HStack justify="between" gap={2} wrap="wrap" vAlign="center">
              <SegmentedControl label="Loại thành viên" size="sm" value={mem} onChange={setMem}>
                <SegmentedControlItem value="ok" label="Đủ điều kiện (135)" /><SegmentedControlItem value="hand" label="Thêm thủ công (3)" /><SegmentedControlItem value="out" label="Đã loại (2)" />
              </SegmentedControl>
              <Button label="Thêm khách vào nhóm" size="sm" icon={<Icon icon={UserPlus} />} />
            </HStack>
            {mem === "out" ? <Banner status="info" title="Khách đã loại sẽ không tự quay lại nhóm" description="Bấm Khôi phục để cho họ xét lại theo điều kiện." collapsible={false} /> : null}
            <Table<Kh> data={mem === "out" ? members.slice(0, 2) : mem === "hand" ? members.slice(2, 5) : members} idKey="id" density="compact" hasHover columns={[
              { key: "name", header: "Khách", renderCell: (k: Kh) => <HStack gap={2} vAlign="center"><Text weight="medium">{k.name}</Text>{compact ? null : <TypeBadge type={k.type} />}</HStack> },
              ...(compact ? [] : [{ key: "code", header: "Mã" } as TableColumn<Kh>]),
              { key: "sales", header: "Tổng bán", align: "end", renderCell: (k: Kh) => <Text hasTabularNumbers>{vnd(k.sales)}</Text> },
              { key: "act", header: "", align: "end", width: pixel(compact ? 64 : 150), renderCell: () => compact
                ? <IconButton label={mem === "out" ? "Khôi phục" : "Bỏ khỏi nhóm"} tooltip={mem === "out" ? "Khôi phục" : "Bỏ khỏi nhóm"} icon={<Icon icon={mem === "out" ? RotateCcw : UserMinus} />} size="sm" variant="ghost" />
                : mem === "out" ? <Button label="Khôi phục" size="sm" variant="ghost" icon={<Icon icon={RotateCcw} />} /> : <Button label="Bỏ khỏi nhóm" size="sm" variant="ghost" icon={<Icon icon={UserMinus} />} /> },
            ]} />
            <Text type="supporting">Hiển thị {mem === "out" ? 2 : mem === "hand" ? 3 : 4} khách đầu tiên; cuộn để tải thêm.</Text>
          </VStack>
        ) : null}
        {tab === "perks" ? (
          <VStack gap={3}>
            <MetadataList columns={1} label={{ width: 170 }}>
              <MetadataListItem label="Giảm giá hoá đơn">3% (tối đa 200.000 ₫ mỗi đơn)</MetadataListItem>
              <MetadataListItem label="Bảng giá">Giá bán lẻ</MetadataListItem>
              <MetadataListItem label="Hệ số tích điểm">x1,5</MetadataListItem>
            </MetadataList>
            <Text type="supporting">Nhóm sỉ chỉ dùng bảng giá, không có giảm % (đề xuất chờ chủ duyệt).</Text>
          </VStack>
        ) : null}
        {tab === "promo" ? (
          <VStack gap={3}>
            <HStack justify="between" vAlign="center" wrap="wrap" gap={2}><Text type="supporting">Khuyến mãi đang áp dụng riêng cho nhóm này</Text><Button label="Tạo khuyến mãi cho nhóm" variant="primary" size="sm" icon={<Icon icon={Tag} />} href="#" /></HStack>
            <Table density="compact" idKey="n" data={[{ n: "Tặng 100 điểm sinh nhật", t: "Hằng tháng", s: "Đang chạy" }, { n: "Giảm 10% Cherry Mỹ cuối tuần", t: "29/11 đến 06/12/2026", s: "Đang chạy" }]} columns={[{ key: "n", header: "Chương trình" }, { key: "t", header: "Thời gian" }, { key: "s", header: "Trạng thái", renderCell: (r: Row) => <Badge variant="success" label={String(r.s)} /> }]} />
          </VStack>
        ) : null}
        <Text type="supporting">Khách đổi nhóm làm đổi bảng giá từ đơn tiếp theo; đơn đã phát hành giữ nguyên.</Text>
      </VStack>
    </Page>
  );
}
