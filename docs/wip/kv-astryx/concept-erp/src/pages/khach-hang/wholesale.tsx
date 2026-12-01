// Chi tiết khách sỉ (màn 3, 4): công ty mẹ + chi nhánh giao + công nợ gom theo chi nhánh.
import { useMemo, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel, useTableSelection, useTableSelectionState, useTableSortable } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Grid } from "@astryxdesign/core/Grid";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Link } from "@astryxdesign/core/Link";
import { LayoutFooter } from "@astryxdesign/core/Layout";
import { ArrowLeft, FileText, ShoppingCart, HandCoins, QrCode, BellRing, Pencil, Plus, Download, Scale, Percent, PhoneCall } from "lucide-react";
import { CHI_NHANH, HOA_DON_NO, DON_SI, SO_NO_SI, KHACH } from "./data";
import type { Branch, Inv, Ord } from "./data";
import { Kpi, KpiRow, Page, PageTitle, vnd, useCompact, StatusBadge } from "./kit";
import { PhanTich } from "./analysis";
import { ThuTienDialog, DieuChinhDialog, QrDialog } from "./dialogs";

type Row = Record<string, unknown>;
const TOTAL = { debt: 6215000, overdue: 2140000, limit: 30000000 };

export function CongNoSi({ onThu, onAdj, onQr, noDebt = false, locked = false, initialMode = "branch" }: { onThu: () => void; onAdj: () => void; onQr: () => void; noDebt?: boolean; locked?: boolean; initialMode?: string }) {
  const compact = useCompact();
  const [mode, setMode] = useState(initialMode);
  const [sel, setSel] = useState<Set<string>>(new Set(["HD000104"]));
  const { selectionConfig } = useTableSelectionState<Inv>({ data: HOA_DON_NO, idKey: "code", selectedKeys: sel, setSelectedKeys: setSel });
  const selection = useTableSelection<Inv>({ ...selectionConfig, getRowLabel: (i: Inv) => i.code });
  const picked = HOA_DON_NO.filter((i) => sel.has(i.code));
  const pickedSum = picked.reduce((s, i) => s + i.left, 0);
  const brRows = useMemo(() => [...CHI_NHANH.map((b) => ({ ...b, total: false })), { code: "Chưa gán chi nhánh", name: "Đơn cũ chưa có địa chỉ giao", debt: 0, overdue: 0, orders: 0, recv: "", phone: "", addr: "", total: false }, { code: "Tổng công ty mẹ", name: "Hạn mức chung 30.000.000 ₫", debt: TOTAL.debt, overdue: TOTAL.overdue, orders: 132, recv: "", phone: "", addr: "", total: true }] as (Branch & { total: boolean })[], []);
  const brCols: TableColumn<Branch & { total: boolean }>[] = [
    { key: "code", header: "Chi nhánh giao", renderCell: (b) => <VStack gap={0}><Text weight={b.total ? "bold" : "medium"}>{b.code}</Text><Text type="supporting">{b.name}</Text></VStack> },
    ...(compact ? [] : [{ key: "orders", header: "Số đơn", align: "end" } as TableColumn<Branch & { total: boolean }>]),
    { key: "debt", header: "Dư nợ", align: "end", renderCell: (b) => <Text hasTabularNumbers weight={b.total ? "bold" : "normal"}>{vnd(b.debt)}</Text> },
    { key: "overdue", header: "Quá hạn", align: "end", renderCell: (b) => b.overdue ? <Badge variant="error" label={vnd(b.overdue)} /> : <Text hasTabularNumbers color="secondary">0 ₫</Text> },
  ];
  const invCols: TableColumn<Inv>[] = compact ? [
    { key: "code", header: "Hoá đơn", renderCell: (i: Inv) => <VStack gap={0}><Text weight="medium">{i.code}</Text><Text type="supporting">{i.branch.slice(-4)} · hạn {i.due.slice(0, 5)}</Text></VStack> },
    { key: "left", header: "Còn nợ", align: "end", width: pixel(118), renderCell: (i: Inv) => i.late ? <Badge variant="error" label={vnd(i.left)} /> : <Text hasTabularNumbers>{vnd(i.left)}</Text> },
  ] : [
    { key: "code", header: "Hoá đơn", renderCell: (i: Inv) => <Text weight="medium">{i.code}</Text> },
    { key: "branch", header: "Chi nhánh", renderCell: (i: Inv) => <Text type="supporting">{i.branch.slice(-4)}</Text> },
    { key: "date", header: "Ngày" } as TableColumn<Inv>, { key: "due", header: "Hạn thanh toán" } as TableColumn<Inv>,
    { key: "left", header: "Còn nợ", align: "end", renderCell: (i: Inv) => <Text hasTabularNumbers>{vnd(i.left)}</Text> },
    { key: "late", header: "Quá hạn", renderCell: (i: Inv) => i.late ? <Badge variant="error" label={`${i.late} ngày`} /> : <Text color="secondary">Trong hạn</Text> },
  ];
  const ledgerCols: TableColumn<Row>[] = compact ? [
    { key: "why", header: "Nội dung", renderCell: (r: Row) => <VStack gap={0}><Text>{String(r.why)}</Text><Text type="supporting">{String(r.date)}</Text></VStack> },
    { key: "chg", header: "Biến động", align: "end", width: pixel(108), renderCell: (r: Row) => <Text hasTabularNumbers>{r.inc ? `+${vnd(r.inc as number)}` : `-${vnd(r.dec as number)}`}</Text> },
    { key: "bal", header: "Dư", align: "end", width: pixel(108), renderCell: (r: Row) => <Text hasTabularNumbers weight="semibold">{vnd(r.bal as number)}</Text> },
  ] : [
    { key: "date", header: "Ngày" }, { key: "why", header: "Nội dung" },
    { key: "inc", header: "Tăng", align: "end", renderCell: (r: Row) => <Text hasTabularNumbers>{r.inc ? vnd(r.inc as number) : "—"}</Text> },
    { key: "dec", header: "Giảm", align: "end", renderCell: (r: Row) => <Text hasTabularNumbers>{r.dec ? vnd(r.dec as number) : "—"}</Text> },
    { key: "bal", header: "Dư sau dòng", align: "end", renderCell: (r: Row) => <Text hasTabularNumbers weight="semibold">{vnd(r.bal as number)}</Text> },
  ];
  if (locked) return null;
  if (noDebt) return <EmptyState isCompact title="Khách chưa có nợ" description="Công ty mẹ không còn hoá đơn mở. Khi bán nợ, công nợ hiện ở đây, gom theo chi nhánh giao." actions={<Button label="Tạo đơn sỉ" variant="primary" icon={<Icon icon={ShoppingCart} />} />} />;
  return (
    <VStack gap={3}>
      <HStack gap={2} wrap="wrap" justify="between" vAlign="center">
        <SegmentedControl label="Cách xem công nợ" value={mode} onChange={setMode} size="sm">
          <SegmentedControlItem value="branch" label="Theo chi nhánh" />
          <SegmentedControlItem value="invoice" label="Theo hoá đơn" />
          <SegmentedControlItem value="ledger" label="Sổ nợ" />
        </SegmentedControl>
        <HStack gap={2} wrap="wrap">
          <Button label="Thu tiền" variant="primary" size="sm" icon={<Icon icon={HandCoins} />} onClick={onThu} />
          <Button label="Điều chỉnh" size="sm" icon={<Icon icon={Scale} />} onClick={onAdj} />
          <Button label="Tạo QR" size="sm" icon={<Icon icon={QrCode} />} onClick={onQr} />
          <Button label="Nhắc nợ" size="sm" icon={<Icon icon={BellRing} />} />
          <Button label="Xem sao kê" size="sm" variant="ghost" icon={<Icon icon={FileText} />} href="#" />
        </HStack>
      </HStack>
      {mode === "branch" ? (
        <VStack gap={2}>
          <Table<Branch & { total: boolean }> data={brRows} columns={brCols} idKey="code" density="compact" />
          <Text type="supporting">Công nợ và hạn mức tính ở công ty mẹ; bảng này chỉ chia nợ theo địa chỉ giao của từng hoá đơn.</Text>
        </VStack>
      ) : null}
      {mode === "invoice" ? (
        <VStack gap={2}>
          <Table<Inv> data={HOA_DON_NO} columns={invCols} idKey="code" density="compact" plugins={{ selection }} hasHover />
          <HStack gap={3} justify="between" vAlign="center" wrap="wrap">
            <Text>{picked.length ? `Đã chọn ${picked.length} hoá đơn: ${vnd(pickedSum)}` : "Chọn hoá đơn để gạch nợ tay; không chọn thì gạch hoá đơn cũ trước."}</Text>
            <Button label={picked.length ? `Thu ${vnd(pickedSum)}` : "Thu tiền"} variant="primary" size="sm" onClick={onThu} />
          </HStack>
        </VStack>
      ) : null}
      {mode === "ledger" ? (
        <Table<Row> data={SO_NO_SI as Row[]} idKey="date" density="compact" columns={ledgerCols} />
      ) : null}
    </VStack>
  );
}

export function SiDetail({ initialTab = "info", initialDialog, state = "normal", debtMode = "branch" }: { debtMode?: string; initialTab?: string; initialDialog?: "thu" | "adj" | "qr"; state?: "normal" | "no-debt" | "no-perm" | "no-branch" | "locked" }) {
  const compact = useCompact();
  const [tab, setTab] = useState(initialTab);
  const [dlg, setDlg] = useState<"thu" | "adj" | "qr" | null>(initialDialog ?? null);
  const k = KHACH[0];
  const noPerm = state === "no-perm";
  const noDebt = state === "no-debt";
  const used = noDebt ? 0 : TOTAL.debt;
  const branches = state === "no-branch" ? [] : CHI_NHANH;
  const brCols: TableColumn<Branch>[] = compact ? [
    { key: "code", header: "Chi nhánh giao", renderCell: (b: Branch) => <VStack gap={0}><Text weight="medium">{b.code}</Text><Text>{b.name}</Text><Text type="supporting">{b.recv} · {b.phone}</Text></VStack> },
    { key: "act", header: "", align: "end", width: pixel(64), renderCell: () => <IconButton label="Sửa chi nhánh" tooltip="Sửa" icon={<Icon icon={Pencil} />} size="sm" variant="ghost" /> },
  ] : [
    { key: "code", header: "Mã chi nhánh", renderCell: (b: Branch) => <Text weight="medium">{b.code}</Text> },
    { key: "name", header: "Tên / người nhận", renderCell: (b: Branch) => <VStack gap={0}><Text>{b.name}</Text><Text type="supporting">{b.recv} · {b.phone}</Text></VStack> },
    { key: "addr", header: "Địa chỉ giao" } as TableColumn<Branch>, { key: "orders", header: "Số đơn", align: "end" } as TableColumn<Branch>,
    { key: "act", header: "", align: "end", renderCell: () => <Button label="Sửa" size="sm" variant="ghost" icon={<Icon icon={Pencil} />} /> },
  ];
  const ordCols: TableColumn<Ord>[] = [
    { key: "code", header: "Mã hoá đơn", renderCell: (o: Ord) => <Text weight="medium">{o.code}</Text> },
    { key: "date", header: "Ngày" },
    { key: "branch", header: "Chi nhánh giao" },
    { key: "total", header: "Tổng (gồm GTGT)", align: "end", renderCell: (o: Ord) => <Text hasTabularNumbers>{vnd(o.total)}</Text> },
    { key: "status", header: "Trạng thái", renderCell: (o: Ord) => <Badge label={o.status} variant={o.status === "Đã thu đủ" ? "success" : "warning"} /> },
  ];
  const priceRows = [
    { name: "Táo Envy NZ", base: 154000, own: 148000 }, { name: "Cherry Mỹ", base: 484000, own: 470000 },
    { name: "Sầu riêng Ri6", base: 164000, own: 158000 }, { name: "Xoài cát Hoà Lộc", base: 63000, own: 60000 },
  ];
  const tabs = (
    <TabList value={tab} onChange={setTab} hasDivider size="sm">
      <Tab value="info" label="Thông tin" />
      <Tab value="history" label="Lịch sử mua" />
      {noPerm ? null : <Tab value="debt" label="Công nợ" />}
      <Tab value="branches" label="Chi nhánh giao" endContent={<Badge label={String(branches.length)} />} />
      <Tab value="prices" label="Giá riêng" />
      <Tab value="analysis" label="Phân tích" />
    </TabList>
  );
  return (
    <Page
      header={
        <PageTitle
          back={<Link href="#khach-hang-danh-sach"><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Tất cả khách</Text></HStack></Link>}
          title={`${k.name}`}
          dep="/customers/:id (khách sỉ) · SỬA: công nợ gom theo chi nhánh, thu tiền/QR, hạn mức chung công ty mẹ"
          actions={compact ? undefined : <>
            <Button label="Tạo báo giá" size="sm" icon={<Icon icon={FileText} />} />
            <Button label="Tạo đơn" size="sm" icon={<Icon icon={ShoppingCart} />} />
            {noPerm ? null : <Button label="Thu tiền" size="sm" variant="primary" icon={<Icon icon={HandCoins} />} isDisabled={noDebt} onClick={() => setDlg("thu")} />}
            <Button label="Sửa" size="sm" icon={<Icon icon={Pencil} />} />
          </>}
        />
      }
      footer={compact && !noPerm ? (
        <LayoutFooter hasDivider label="Thao tác nhanh">
          <HStack gap={2}>
            <Button label="Thu tiền" variant="primary" icon={<Icon icon={HandCoins} />} onClick={() => setDlg("thu")} />
            <Button label="QR" icon={<Icon icon={QrCode} />} onClick={() => setDlg("qr")} />
            <Button label="Nhắc nợ" icon={<Icon icon={PhoneCall} />} />
          </HStack>
        </LayoutFooter>
      ) : undefined}>
      <VStack gap={4}>
        <HStack gap={2} wrap="wrap" vAlign="center">
          <Text type="supporting">{k.code} · MST 0108 765 432</Text>
          <Badge label="Sỉ cấp 1" variant="purple" />
          <StatusBadge s="Đang hoạt động" />
          <Badge label="Cũng là nhà cung cấp" variant="blue" />
        </HStack>
        {state === "locked" ? <Banner status="warning" title="Kỳ 11/2026 đã khoá sổ" description="Không ghi được phiếu thu hay điều chỉnh có ngày trong kỳ đã khoá. Chọn ngày thuộc kỳ đang mở." collapsible={false} /> : null}
        {noPerm ? (
          <Banner status="info" title="Bạn chưa có quyền xem công nợ (debt.view)" description="Các thẻ nợ, hạn mức và tab Công nợ được ẩn. Liên hệ chủ cửa hàng để cấp quyền." collapsible={false} />
        ) : (
          <VStack gap={3}>
            <KpiRow>
              <Kpi label="Công nợ công ty mẹ" value={vnd(used)} sub="Gồm 3 chi nhánh" tone={used ? "warning" : undefined} />
              <Kpi label="Quá hạn" value={vnd(noDebt ? 0 : TOTAL.overdue)} sub={noDebt ? "Không có" : "HD000104 · quá 18 ngày"} tone={noDebt ? undefined : "error"} />
              {compact ? null : <Kpi label="Hạn mức chung" value={vnd(TOTAL.limit)} sub="Kỳ hạn 15 ngày" />}
              {compact ? null : <Kpi label="Còn được nợ" value={vnd(TOTAL.limit - used)} sub={`Đã dùng ${Math.round((used / TOTAL.limit) * 100)}%`} />}
              {compact ? null : <Kpi label="Tổng bán 12 tháng" value={vnd(k.sales)} sub="132 đơn, đã trừ trả" />}
            </KpiRow>
            <ProgressBar label={compact ? `Hạn mức chung ${vnd(TOTAL.limit)}, còn ${vnd(TOTAL.limit - used)}` : "Hạn mức đã dùng"} value={used} max={TOTAL.limit} variant={used / TOTAL.limit > 0.8 ? "warning" : "accent"} />
          </VStack>
        )}
        {tabs}
        {tab === "info" ? (
          <Grid columns={{ minWidth: 340, max: 2 }} gap={6}>
            <VStack gap={3}>
              <Heading level={3}>Công ty mẹ</Heading>
              <MetadataList columns={1} label={{ width: 150 }}>
                <MetadataListItem label="Tên công ty">Nhà hàng Sen Hồ Tây</MetadataListItem>
                <MetadataListItem label="Mã số thuế">0108 765 432</MetadataListItem>
                <MetadataListItem label="Địa chỉ xuất hoá đơn">18 Thuỵ Khuê, Tây Hồ, Hà Nội</MetadataListItem>
                <MetadataListItem label="Email nhận hoá đơn">ketoan@senhotay.example</MetadataListItem>
                <MetadataListItem label="Nhóm giá">Sỉ cấp 1</MetadataListItem>
                <MetadataListItem label="Người phụ trách">Phạm Văn Quý</MetadataListItem>
              </MetadataList>
            </VStack>
            <VStack gap={3}>
              <Heading level={3}>Liên hệ</Heading>
              <Table density="compact" idKey="name" data={[
                { name: "Chị Phạm Thu Trang", role: "Nhận hàng · CN01", phone: "0912 220 xxx" },
                { name: "Anh Đỗ Văn Hải", role: "Nhận hàng · CN02", phone: "0983 411 xxx" },
                { name: "Chị Lê Hồng Nhung", role: "Kế toán", phone: "0243 719 0xxx" },
              ]} columns={[{ key: "name", header: "Họ tên" }, { key: "role", header: "Vai trò" }, { key: "phone", header: "SĐT" }]} />
              <Text type="supporting">Phải có ít nhất 1 người nhận hàng cho mỗi chi nhánh giao.</Text>
            </VStack>
          </Grid>
        ) : null}
        {tab === "history" ? (
          <VStack gap={3}>
            <HStack gap={2} wrap="wrap" justify="between" vAlign="center">
              <Selector label="Chi nhánh" isLabelHidden size="sm" width={200} value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả chi nhánh" }, { value: "1", label: "CN01 Tây Hồ" }, { value: "2", label: "CN02 Cầu Giấy" }, { value: "3", label: "CN03 Ba Đình" }]} />
              <Button label="Xuất file" size="sm" icon={<Icon icon={Download} />} />
            </HStack>
            <Table<Ord> data={DON_SI} columns={ordCols} idKey="code" density="compact" hasHover />
            <Text type="supporting">Mỗi chi nhánh có hoá đơn riêng; thuế GTGT tính theo từng dòng hàng.</Text>
          </VStack>
        ) : null}
        {tab === "debt" && !noPerm ? <CongNoSi onThu={() => setDlg("thu")} onAdj={() => setDlg("adj")} onQr={() => setDlg("qr")} noDebt={noDebt} locked={false} initialMode={debtMode} /> : null}
        {tab === "branches" ? (
          branches.length === 0 ? <EmptyState isCompact title="Chưa có chi nhánh giao" description="Khách sỉ cần ít nhất 1 chi nhánh (mã KH-0007-CN01) để tạo đơn." actions={<Button label="Thêm chi nhánh" variant="primary" icon={<Icon icon={Plus} />} />} /> :
          <VStack gap={3}>
            <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting">Hạn mức và công nợ ở công ty mẹ; chi nhánh chỉ là địa chỉ giao và người nhận riêng.</Text>
              <Button label="Thêm chi nhánh" size="sm" icon={<Icon icon={Plus} />} />
            </HStack>
            <Table<Branch> data={branches} columns={brCols} idKey="code" density="compact" hasHover />
          </VStack>
        ) : null}
        {tab === "prices" ? (
          <VStack gap={3}>
            <Banner status="info" title="Giá riêng ưu tiên hơn bảng giá Sỉ cấp 1" description="Mặt hàng không có giá riêng dùng bảng giá nhóm." collapsible={false} />
            <Table density="compact" idKey="name" data={priceRows} columns={[
              { key: "name", header: "Mặt hàng" },
              { key: "base", header: "Bảng giá Sỉ cấp 1", align: "end", renderCell: (r: Row) => <Text hasTabularNumbers color="secondary">{vnd(r.base as number)}/kg</Text> },
              { key: "own", header: "Giá riêng", align: "end", renderCell: (r: Row) => <Text hasTabularNumbers weight="semibold">{vnd(r.own as number)}/kg</Text> },
              { key: "diff", header: "Chênh", align: "end", renderCell: (r: Row) => <Badge variant="success" label={`-${((((r.base as number) - (r.own as number)) / (r.base as number)) * 100).toFixed(1).replace(".", ",")}%`} icon={<Icon icon={Percent} size="xsm" />} /> },
            ]} />
          </VStack>
        ) : null}
        {tab === "analysis" ? <PhanTich si /> : null}
        <Text type="supporting">Hoá đơn đã phát hành không sửa được; sai sót xử lý bằng chứng từ điều chỉnh.</Text>
      </VStack>
      <ThuTienDialog isOpen={dlg === "thu"} onOpenChange={(o) => setDlg(o ? "thu" : null)} mode="si" locked={state === "locked"} />
      <DieuChinhDialog isOpen={dlg === "adj"} onOpenChange={(o) => setDlg(o ? "adj" : null)} />
      <QrDialog isOpen={dlg === "qr"} onOpenChange={(o) => setDlg(o ? "qr" : null)} />
    </Page>
  );
}

export function SiTomTat({ onClose }: { onClose: () => void }) {
  return (
    <VStack gap={4} padding={4}>
      <HStack justify="between" vAlign="start" gap={2} wrap="wrap">
        <VStack gap={0.5}>
          <Heading level={2}>Nhà hàng Sen Hồ Tây</Heading>
          <HStack gap={2} wrap="wrap"><Text type="supporting">KH-0007 · MST 0108 765 432</Text><Badge label="Sỉ cấp 1" variant="purple" /></HStack>
        </VStack>
        <HStack gap={1}><Button label="Mở trang đầy đủ" size="sm" href="#khach-hang-chi-tiet-si" /><Button label="Đóng" size="sm" variant="ghost" onClick={onClose} /></HStack>
      </HStack>
      <KpiRow>
        <Kpi label="Công nợ" value={vnd(6215000)} tone="warning" sub="Quá hạn 2.140.000 ₫" />
        <Kpi label="Hạn mức chung" value={vnd(30000000)} sub="Còn 23.785.000 ₫" />
      </KpiRow>
      <ProgressBar label="Hạn mức đã dùng" value={6215000} max={30000000} />
      <Heading level={3}>Nợ theo chi nhánh</Heading>
      <Table density="compact" idKey="code" data={CHI_NHANH} columns={[
        { key: "code", header: "Chi nhánh", renderCell: (b: Branch) => <Text>{b.code.slice(-4)} {b.name.replace("Sen ", "")}</Text> },
        { key: "debt", header: "Dư nợ", align: "end", renderCell: (b: Branch) => <Text hasTabularNumbers>{vnd(b.debt)}</Text> },
      ]} />
      <HStack gap={2}><Button label="Thu tiền" variant="primary" size="sm" href="#khach-hang-thu-tien" /><Button label="Tạo đơn" size="sm" /></HStack>
    </VStack>
  );
}
