// M10 danh sách NCC, M11 chi tiết NCC, M12 thanh toán NCC, M14 cổng NCC, bản điện thoại.
import { useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { List } from "@astryxdesign/core/List";
import { Item } from "@astryxdesign/core/Item";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Plus, Phone, MessageCircle, QrCode, Printer, FileDown, Upload, Link2, Lock } from "lucide-react";
import { NCC, PHIEU, PO, DONG_PHIEU, vnd, kg } from "./data";
import type { Ncc, Phieu, Dong } from "./data";
import { ListScreen, PageShell, TtBadge, Money, FilterGroup, Check, Range, Note, Dx, KV, KpiRow, useCompact, DTable } from "./kit";

function NccDetail({ r }: { r: Ncc }) {
  return (
    <HStack gap={5} padding={3} wrap="wrap" vAlign="start">
      <MetadataList columns="single" label={{ width: 120 }}>
        <MetadataListItem label="Mã số thuế">{r.mst}</MetadataListItem><MetadataListItem label="Hạn thanh toán">{r.han ? `${r.han} ngày` : "Trả ngay"}</MetadataListItem>
        <MetadataListItem label="Nợ cần trả">{vnd(r.no)}</MetadataListItem><MetadataListItem label="Tổng mua kỳ">{vnd(r.tongMua)}</MetadataListItem>
      </MetadataList>
      <HStack gap={2} wrap="wrap"><Button label="Mở chi tiết" size="sm" variant="primary" /><Button label="Trả tiền" size="sm" variant="secondary" icon={<Icon icon={QrCode} />} /><Button label="Gọi" size="sm" variant="secondary" icon={<Icon icon={Phone} />} /><Button label="Zalo" size="sm" variant="secondary" icon={<Icon icon={MessageCircle} />} /></HStack>
    </HStack>
  );
}
export function NccList({ initial }: { initial?: "ok" | "empty" | "noperm" }) {
  return (
    <ListScreen<Ncc>
      active="/suppliers"
      title="Nhà cung cấp" note="Dựa trên: /suppliers · SỬA: lọc trái KiotViet, cột chọn được, chọn nhiều (xuất, ngừng, mời cổng). Cột đề xuất: nhóm NCC, tổng mua, lần nhập cuối, cổng (DX-14)"
      initial={initial}
      actions={<><Button label="Nhập Excel" icon={<Icon icon={Upload} />} variant="secondary" /><Button label="Nhà cung cấp" icon={<Icon icon={Plus} />} variant="primary" /></>}
      kpis={[{ label: "Đang giao dịch", value: "6 / 7" }, { label: "Tổng nợ cần trả", value: vnd(91_190_000) }, { label: "Nợ quá hạn", value: vnd(29_000_000), sub: "2 NCC" }, { label: "Cần trả tuần này", value: vnd(48_540_000), sub: "3 NCC đến hạn" }]}
      filters={<>
        <FilterGroup title="Nhóm NCC (đề xuất)"><Check label="Rau củ Đà Lạt" /><Check label="Chợ đầu mối" /><Check label="Nhập khẩu" /><Check label="Vườn trực tiếp" /></FilterGroup>
        <FilterGroup title="Tổng mua (từ – tới)"><Range a="Từ" b="Tới" /></FilterGroup>
        <FilterGroup title="Nợ hiện tại (từ – tới)"><Range a="Từ" b="Tới" /></FilterGroup>
        <FilterGroup title="Trạng thái"><Check label="Đang giao dịch" on /><Check label="Ngừng giao dịch" /></FilterGroup>
        <FilterGroup title="Cổng NCC"><Check label="Chưa mời" /><Check label="Đã mời" /><Check label="Hoạt động" /></FilterGroup></>}
      searchPh="Tìm theo tên, mã, SĐT hoặc MST" idKey="id" rows={NCC} detail={(r) => <NccDetail r={r} />} noperm="Cần quyền công nợ (debt.view) để xem cột nợ. Bạn vẫn xem được tên và liên hệ."
      bulk={<><Button label="Xuất file" variant="secondary" size="sm" /><Button label="Mời vào cổng" variant="secondary" size="sm" /><Button label="Ngừng hoạt động" variant="secondary" size="sm" /></>}
      cols={[
        { key: "id", header: "Mã NCC", width: 168, sort: (r) => r.id, render: (r) => <Text>{r.id}</Text> },
        { key: "ten", header: "Tên nhà cung cấp", fill: 1, sort: (r) => r.ten, render: (r) => <HStack gap={2}><Text weight="semibold" maxLines={1}>{r.ten}</Text>{r.ngung ? <Badge label="Ngừng" variant="neutral" /> : null}</HStack> },
        { key: "nhom", header: "Nhóm", width: 130, off: true, render: (r) => <Text>{r.nhom}</Text> },
        { key: "sdt", header: "SĐT", width: 124, render: (r) => <Text>{r.sdt}</Text> },
        { key: "han", header: "Hạn trả", width: 76, off: true, align: "end", render: (r) => <Text>{r.han ? `${r.han} ngày` : "Ngay"}</Text> },
        { key: "no", header: "Nợ cần trả", width: 120, align: "end", sort: (r) => r.no, render: (r) => <Money bold n={r.no} /> },
        { key: "qh", header: "Quá hạn", width: 132, align: "end", render: (r) => <Money n={r.quaHan} warn /> },
        { key: "tm", header: "Tổng mua kỳ", width: 130, align: "end", off: true, sort: (r) => r.tongMua, render: (r) => <Money n={r.tongMua} /> },
        { key: "lc", header: "Lần nhập cuối", width: 110, off: true, render: (r) => <Text>{r.lanCuoi}</Text> },
        { key: "cong", header: "Cổng", width: 110, off: true, render: (r) => <TtBadge tt={r.cong} /> },
      ]}
      card={(r) => ({ title: r.ten, desc: `${r.sdt} · nợ ${vnd(r.no)}${r.quaHan ? ` (quá hạn ${vnd(r.quaHan)})` : ""}`, end: r.ngung ? <Badge label="Ngừng" variant="neutral" /> : <HStack gap={1}><IconButton label="Gọi" icon={<Icon icon={Phone} />} variant="secondary" size="sm" /><IconButton label="Zalo" icon={<Icon icon={MessageCircle} />} variant="secondary" size="sm" /></HStack> })}
      fabLabel="+ Nhà cung cấp"
      empty={{ title: "Chưa có nhà cung cấp", description: "Thêm nhà cung cấp đầu tiên hoặc nhập từ file Excel.", action: "+ Nhà cung cấp" }} />
  );
}

// ---------- M11 ----------
export function NccChiTiet({ tab0 = "tt" }: { tab0?: string }) {
  const [tab, setTab] = useState(tab0);
  const compact = useCompact();
  const r = NCC[0];
  const body = tab === "tt" ? (
    <Grid columns={{ minWidth: 320 }} gap={4}>
      <Card padding={4}><VStack gap={3}><Heading level={4}>Liên hệ</Heading>
        <MetadataList columns="single" label={{ width: 130 }}><MetadataListItem label="Người liên hệ">Anh Tùng</MetadataListItem><MetadataListItem label="SĐT / Zalo">0903 118 245</MetadataListItem><MetadataListItem label="Địa chỉ">Đà Lạt, Lâm Đồng</MetadataListItem><MetadataListItem label="Mã số thuế">0312345678</MetadataListItem></MetadataList></VStack></Card>
      <Card padding={4}><VStack gap={3}><HStack gap={2}><Heading level={4}>Thanh toán & nhóm</Heading><Dx n="DX-14" /></HStack>
        <MetadataList columns="single" label={{ width: 130 }}><MetadataListItem label="Hạn thanh toán">7 ngày</MetadataListItem><MetadataListItem label="Nhóm NCC">Rau củ Đà Lạt</MetadataListItem><MetadataListItem label="Ngân hàng">Vietcombank · 0071 000 xxx 123</MetadataListItem><MetadataListItem label="Ghi chú">Giao sáng sớm, thanh toán chuyển khoản.</MetadataListItem></MetadataList></VStack></Card>
    </Grid>
  ) : tab === "hang" ? (
    <VStack gap={3}><Dx n="DX-6" />
      <DTable<Dong & { thap: number; lead: string; uu: boolean }> data={DONG_PHIEU.map((d, i) => ({ ...d, thap: d.gia - 4000 * (i % 2), lead: `${1 + (i % 2)} ngày`, uu: i === 0 }))} idKey="stt" density="compact" columns={[
        { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 150 }), renderCell: (d) => <Text weight="semibold">{d.ten}</Text> },
        { key: "g", header: "Giá nhập gần nhất", width: pixel(150), align: "end", renderCell: (d) => <Money n={d.gia} /> },
        { key: "t", header: "Thấp nhất", width: pixel(120), align: "end", renderCell: (d) => <Money n={d.thap} /> },
        { key: "l", header: "Giao trong", width: pixel(100), renderCell: (d) => <Text>{d.lead}</Text> },
        { key: "u", header: "Ưu tiên", width: pixel(100), renderCell: (d) => d.uu ? <Badge variant="success" label="NCC ưu tiên" /> : <Text color="secondary">—</Text> },
      ]} /></VStack>
  ) : tab === "ls" ? (
    <VStack gap={3}><HStack gap={2}><Dx n="DX-6" /><Button label="Xuất file" variant="secondary" size="sm" icon={<Icon icon={FileDown} />} /></HStack>
      <DTable<Phieu> data={PHIEU.slice(0, 3)} idKey="id" density="compact" columns={[
        { key: "id", header: "Chứng từ", width: pixel(170), renderCell: (p) => <Text weight="semibold">{p.id}</Text> },
        { key: "l", header: "Loại", width: pixel(100), renderCell: () => <Text>Nhập hàng</Text> },
        { key: "n", header: "Ngày", width: pixel(100), renderCell: (p) => <Text>{p.ngay.split(" ")[0]}</Text> },
        { key: "g", header: "Giá trị", width: proportional(1, { minWidth: 120 }), align: "end", renderCell: (p) => <Money n={p.canTra} /> },
        { key: "t", header: "Trạng thái", width: pixel(124), renderCell: (p) => <TtBadge tt={p.tt} /> },
      ]} /></VStack>
  ) : tab === "no" ? (
    <VStack gap={4}>
      <KpiRow items={[{ label: "Nợ cần trả", value: vnd(41_200_000) }, { label: "Quá hạn", value: vnd(19_000_000), sub: "PN-20261123-0002" }, { label: "Trả trước (dư có)", value: vnd(0) }]} />
      <HStack gap={2} wrap="wrap"><Button label="Trả tiền" variant="primary" icon={<Icon icon={QrCode} />} /><Button label="Chiết khấu thanh toán" variant="secondary" /><Dx n="DX-15" /><Button label="Điều chỉnh" variant="secondary" /><Button label="Sao kê" variant="secondary" icon={<Icon icon={Printer} />} /></HStack>
      <DTable<Phieu> data={PHIEU.filter((p) => p.conNo > 0).slice(0, 3)} idKey="id" density="compact" columns={[
        { key: "id", header: "Hoá đơn mua", width: pixel(170), renderCell: (p) => <Text weight="semibold">{p.id}</Text> },
        { key: "h", header: "Hạn", width: pixel(100), renderCell: () => <Text>07/12/2026</Text> },
        { key: "g", header: "Giá trị", width: pixel(120), align: "end", renderCell: (p) => <Money n={p.canTra} /> },
        { key: "d", header: "Đã trả", width: pixel(120), align: "end", renderCell: (p) => <Money n={p.daTra} /> },
        { key: "c", header: "Còn nợ", width: proportional(1, { minWidth: 120 }), align: "end", renderCell: (p) => <Money bold n={p.conNo} /> },
        { key: "t", header: "", width: pixel(130), renderCell: (p) => p.tamTinh ? <Button label="Chốt HĐ" size="sm" variant="secondary" /> : null },
      ]} />
      <Note>Phiếu chi đã trả hiện ở danh sách bên dưới; chứng từ đã phát hành không sửa, chỉ tạo phiếu điều chỉnh.</Note>
    </VStack>
  ) : tab === "cong" ? (
    <Card padding={4}><VStack gap={3}><HStack gap={2}><Heading level={4}>Cổng NCC</Heading><Badge variant="success" label="Hoạt động" /></HStack>
      <Note>NCC đăng nhập xem đơn đặt hàng, công nợ, thanh toán.</Note>
      <HStack gap={2} wrap="wrap"><Button label="Gửi lại lời mời" variant="secondary" icon={<Icon icon={Link2} />} /><Button label="Khoá cổng" variant="destructive" icon={<Icon icon={Lock} />} /></HStack>
      <TextInput label="Liên kết mời" value="https://rauhuyhung.com/ncc/moi/8f3a…" onChange={() => {}} isReadOnly /></VStack></Card>
  ) : (
    <VStack gap={3}><Dx n="DX-6" /><Grid columns={{ minWidth: 200 }} gap={3}>
      <Card padding={3} variant="muted"><KV k="Giao đúng hẹn" v="92%" bold /></Card><Card padding={3} variant="muted"><KV k="Tỉ lệ hàng trả" v="3,4%" bold /></Card>
      <Card padding={3} variant="muted"><KV k="Hao cân TB" v="1,9%" bold /></Card><Card padding={3} variant="muted"><KV k="Biến động giá 30 ngày" v="+4,2%" bold /></Card></Grid></VStack>
  );
  return (
    <PageShell active="/suppliers" title={r.ten} note="Dựa trên: panel chi tiết /suppliers · SỬA: nhiều tab kiểu KiotViet (thông tin, công nợ, cổng giữ nguyên); MỚI đề xuất: hàng cung cấp, lịch sử nhập/trả, chất lượng (DX-6, 14, 15)"
      actions={<><Button label="Trả tiền" variant="primary" icon={<Icon icon={QrCode} />} /><Button label="Nhập hàng" variant="secondary" /></>}>
      <VStack gap={4}>
        <HStack gap={2} wrap="wrap"><Badge variant="success" label="Đang giao dịch" /><Badge variant="info" label={`Mã ${r.id}`} /><Badge variant="warning" label="Nợ quá hạn 19.000.000 ₫" /></HStack>
        <TabList value={tab} onChange={setTab} hasDivider overflow="scroll">
          <Tab value="tt" label="Thông tin" /><Tab value="hang" label="Hàng cung cấp" /><Tab value="ls" label="Lịch sử nhập / trả" /><Tab value="no" label="Công nợ" /><Tab value="cong" label="Cổng NCC" /><Tab value="cl" label="Chất lượng" />
        </TabList>
        <KpiRow items={[{ label: "Nợ cần trả", value: vnd(r.no) }, { label: "Quá hạn", value: vnd(r.quaHan) }, { label: "Tổng mua kỳ", value: vnd(r.tongMua) }, { label: "Lần nhập cuối", value: r.lanCuoi }]} />
        {body}
        {compact ? <HStack padding={1} justify="end"><Button label="Trả tiền" variant="primary" size="lg" /></HStack> : null}
      </VStack>
    </PageShell>
  );
}

// ---------- M12 ----------
export function ThanhToanNcc() {
  const [auto, setAuto] = useState(true);
  const [ht, setHt] = useState("ck");
  const hd = PHIEU.filter((p) => p.conNo > 0).slice(0, 3);
  const total = auto ? 41_200_000 : 0;
  return (
    <PageShell active="/suppliers" width={940} title="Thanh toán công nợ NCC" note="Dựa trên: PaymentSheet trong /suppliers · SỬA: bố cục KiotViet (người chi, hình thức, nợ còn, bảng hoá đơn, Tạo phiếu chi & In); VietQR khi chuyển khoản là DX-14, chiết khấu là DX-15 (đề xuất, chờ duyệt)">
      <VStack gap={4}>
        <Card padding={4}><VStack gap={4}>
          <Heading level={3}>Nông sản Đà Lạt – anh Tùng · nợ 41.200.000 ₫</Heading>
          <Grid columns={{ minWidth: 220 }} gap={3}>
            <TextInput label="Thời gian" value="30/11/2026 09:10" onChange={() => {}} />
            <Selector label="Người chi" value="a" onChange={() => {}} options={[{ value: "a", label: "Thu Hà" }, { value: "b", label: "Minh Đức" }]} />
            <Selector label="Quỹ" value="q" onChange={() => {}} options={[{ value: "q", label: "Quỹ tiền mặt cửa hàng 1" }, { value: "vcb", label: "Tài khoản Vietcombank" }]} />
          </Grid>
          <RadioList label="Hình thức" orientation="horizontal" value={ht} onChange={setHt}><RadioListItem value="ck" label="Chuyển khoản" /><RadioListItem value="tm" label="Tiền mặt" /></RadioList>
          <Switch label="Gạch nợ tự động (cũ trước)" size="sm" value={auto} onChange={setAuto} />
          <DTable<Phieu> data={hd} idKey="id" density="compact" columns={[
            { key: "id", header: "Hoá đơn mua", width: pixel(170), renderCell: (p) => <Text weight="semibold">{p.id}</Text> },
            { key: "g", header: "Giá trị", width: pixel(120), align: "end", renderCell: (p) => <Money n={p.canTra} /> },
            { key: "d", header: "Đã trả", width: pixel(120), align: "end", renderCell: (p) => <Money n={p.daTra} /> },
            { key: "c", header: "Còn cần trả", width: pixel(130), align: "end", renderCell: (p) => <Money bold n={p.conNo} /> },
            { key: "t", header: "Tiền trả", width: proportional(1, { minWidth: 150 }), align: "end", renderCell: (p) => <NumberInput label="Tiền trả" isLabelHidden size="sm" isIntegerOnly isDisabled={auto} value={auto ? p.conNo : 0} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={() => {}} /> },
          ]} />
          <NumberInput label="Tổng tiền trả" isIntegerOnly value={total} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={() => {}} status={total > 41_200_000 ? { type: "warning", message: "Vượt nợ: phần dư ghi trả trước chưa gạch" } : undefined} />
          <KV k="Nợ còn lại sau khi trả" v={vnd(41_200_000 - total)} bold />
          <HStack gap={2} justify="end"><Button label="Huỷ" variant="secondary" /><Button label="Tạo phiếu chi & In" variant="primary" icon={<Icon icon={Printer} />} /></HStack>
        </VStack></Card>
        {ht === "ck" ? <Card padding={4} variant="muted"><HStack gap={4} vAlign="center" wrap="wrap"><Icon icon={QrCode} size="lg" />
          <VStack gap={1}><HStack gap={2}><Heading level={4}>VietQR chuyển khoản</Heading><Dx n="DX-14" /></HStack><Note>Quét bằng app ngân hàng: Vietcombank · 0071 000 xxx 123 · nội dung "TT PN-20261128-0003".</Note></VStack></HStack></Card> : null}
        <Card padding={4}><VStack gap={2}><HStack gap={2}><Heading level={4}>Chiết khấu thanh toán</Heading><Dx n="DX-15" /></HStack><Note>NCC giảm khi trả sớm: nhập số tiền hoặc % rồi trừ vào nợ, lập chứng từ điều chỉnh.</Note>
          <HStack gap={2}><NumberInput label="Số tiền chiết khấu" size="sm" isIntegerOnly value={200_000} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={() => {}} /><Button label="Áp dụng" variant="secondary" /></HStack></VStack></Card>
        <Banner status="warning" title="Trạng thái chặn" description="Kỳ đã khoá: không ghi ngày trong kỳ cũ. Khoản trả vượt ngưỡng 20.000.000 ₫ chuyển sang chờ duyệt." />
      </VStack>
    </PageShell>
  );
}

// ---------- M14 ----------
export function CongNcc() {
  const [st, setSt] = useState("ok");
  const [tab, setTab] = useState("po");
  const compact = useCompact();
  return (
    <VStack gap={0} minHeight="100%">
      <HStack gap={3} padding={3} vAlign="center" wrap="wrap">
        <img src="./logo.webp" width={36} height={36} alt="" />
        <StackItem size="fill"><VStack gap={0}><Text weight="semibold">Rau Huy Hùng · Cổng nhà cung cấp</Text><Note>Dựa trên: website /ncc (4 trang). Hiển thị riêng, không trong khung ERP. Anh Tùng · Nông sản Đà Lạt</Note></VStack></StackItem>
        <SegmentedControl label="Trạng thái cổng" size="sm" value={st} onChange={setSt}>
          <SegmentedControlItem value="ok" label="Đã đăng nhập" /><SegmentedControlItem value="het" label="Link mời hết hạn" /><SegmentedControlItem value="tat" label="Cổng tắt" /><SegmentedControlItem value="huy" label="PO đã huỷ" />
        </SegmentedControl>
      </HStack>
      <VStack gap={4} padding={4} maxWidth={1100}>
        {st === "het" ? <EmptyState icon={<Icon icon={Link2} size="lg" />} title="Liên kết mời đã hết hạn" description="Liên hệ cửa hàng Rau Huy Hùng để được gửi lại lời mời." actions={<Button label="Gọi cửa hàng" variant="primary" icon={<Icon icon={Phone} />} />} />
        : st === "tat" ? <EmptyState icon={<Icon icon={Lock} size="lg" />} title="Cổng nhà cung cấp đang tắt" description="Cửa hàng tạm ngưng cổng. Bạn vẫn nhận đơn qua điện thoại / Zalo." />
        : <>
          <TabList value={tab} onChange={setTab} hasDivider overflow="scroll"><Tab value="po" label="Đơn đặt hàng" /><Tab value="no" label="Công nợ" /><Tab value="tt" label="Thanh toán" /><Tab value="tk" label="Tài khoản" /><Tab value="gia" label="Bảng giá hôm nay (đề xuất)" /></TabList>
          {st === "huy" ? <Banner status="error" title="PO-20261128-0004 đã bị cửa hàng huỷ" description="Không cần giao đơn này. Xem đơn thay thế bên dưới." /> : null}
          {tab === "po" ? <>
            <HStack gap={2} wrap="wrap"><Selector label="Trạng thái" isLabelHidden size="sm" value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả trạng thái" }, { value: "g", label: "Đã gửi" }, { value: "x", label: "Đã xác nhận" }]} /><TextInput label="Tìm mã PO" isLabelHidden size="sm" placeholder="Tìm mã PO" value="" onChange={() => {}} /><Button label="Tải PDF PO" size="sm" variant="secondary" icon={<Icon icon={FileDown} />} /></HStack>
            {compact ? <List hasDividers edge="bleed">{PO.slice(0, 4).map((p) => <Item key={p.id} label={p.id} description={`Hẹn giao ${p.hen} · ${vnd(p.tong)}`} endContent={<TtBadge tt={p.tt} />} />)}</List>
            : <DTable<(typeof PO)[number]> data={PO.slice(0, 4)} idKey="id" density="balanced" columns={[
              { key: "id", header: "Mã PO", width: pixel(170), renderCell: (p) => <Text weight="semibold">{p.id}</Text> },
              { key: "h", header: "Hẹn giao", width: pixel(110), renderCell: (p) => <Text>{p.hen}</Text> },
              { key: "d", header: "Số dòng", width: pixel(90), align: "end", renderCell: (p) => <Text>{p.dong}</Text> },
              { key: "t", header: "Giá trị", width: pixel(130), align: "end", renderCell: (p) => <Money n={p.tong} /> },
              { key: "s", header: "Trạng thái", width: pixel(140), renderCell: (p) => <TtBadge tt={p.tt} /> },
              { key: "a", header: "", width: proportional(1, { minWidth: 240 }), renderCell: (p) => p.tt === "Đã gửi" ? <HStack gap={2}><Button label="Xác nhận" size="sm" variant="primary" /><Button label="Đề xuất sửa" size="sm" variant="secondary" /></HStack> : null }]} />}
            <HStack gap={2} wrap="wrap"><Dx n="DX-16" /><Button label="Báo giao hàng" variant="secondary" size="sm" /><Button label="Gửi hoá đơn" variant="secondary" size="sm" /><Button label="Xác nhận số dư" variant="secondary" size="sm" /></HStack>
          </> : <Card padding={4}><Note>Trang giữ nguyên hiện tại; giao diện bố cục như tab Đơn đặt hàng.</Note></Card>}
        </>}
      </VStack>
    </VStack>
  );
}

// ---------- Điện thoại ----------
function Phone390({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card padding={0} maxWidth={390} width="100%"><VStack gap={0}><HStack padding={3}><Text weight="semibold">{title}</Text></HStack><Divider0 />{children}</VStack></Card>;
}
import { Divider } from "@astryxdesign/core/Divider";
const Divider0 = () => <Divider />;
export function DienThoai() {
  return (
    <PageShell active="/nhap-hang" title="Bản điện thoại nhập hàng và NCC" note="Dựa trên: giao diện hiện tại thu nhỏ · SỬA: thẻ thay bảng, 2 bước tạo phiếu, nút gọi/Zalo, nút hành động cố định đáy (KiotViet mobile). Bốn màn vẽ ở khung 390px">
      <Grid columns={{ minWidth: 360 }} gap={4}>
        <Phone390 title="Danh sách phiếu nhập"><List hasDividers edge="bleed">{PHIEU.slice(0, 4).map((p) => <Item key={p.id} label={p.ncc} description={`${p.id} · cần trả ${vnd(p.canTra)} · nợ ${vnd(p.conNo)}`} endContent={<TtBadge tt={p.tt} />} />)}</List>
          <HStack padding={3} justify="end"><Button label="+ Phiếu nhập" variant="primary" /></HStack></Phone390>
        <Phone390 title="Tạo phiếu · Bước 1: Hàng"><VStack gap={3} padding={3}><SegmentedControl label="Bước" layout="fill" value="1" onChange={() => {}}><SegmentedControlItem value="1" label="1. Hàng" /><SegmentedControlItem value="2" label="2. Thanh toán" /></SegmentedControl>
          {DONG_PHIEU.slice(0, 2).map((d) => <Card key={d.stt} padding={3} variant="muted"><VStack gap={1}><Text weight="semibold">{d.ten}</Text><Note>{kg(d.slThuc)} kg × {d.gia.toLocaleString("vi-VN")} ₫</Note></VStack></Card>)}
          <HStack gap={2} vAlign="center"><StackItem size="fill"><Text weight="semibold">Tổng 14.700.000 ₫</Text></StackItem><Button label="Tiếp tục" variant="primary" /></HStack></VStack></Phone390>
        <Phone390 title="Tạo phiếu · Bước 2: Thanh toán"><VStack gap={3} padding={3}><SegmentedControl label="Bước" layout="fill" value="2" onChange={() => {}}><SegmentedControlItem value="1" label="1. Hàng" /><SegmentedControlItem value="2" label="2. Thanh toán" /></SegmentedControl>
          <Selector label="Nhà cung cấp" value="a" onChange={() => {}} options={[{ value: "a", label: "Nông sản Đà Lạt – anh Tùng" }]} />
          <KV k="Cần trả NCC" v="14.700.000 ₫" bold /><NumberInput label="Trả NCC lần này" isIntegerOnly value={10_000_000} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={() => {}} />
          <Button label="Hoàn thành" variant="primary" /></VStack></Phone390>
        <Phone390 title="Nhà cung cấp"><List hasDividers edge="bleed">{NCC.slice(0, 3).map((n) => <Item key={n.id} label={n.ten} description={`Nợ ${vnd(n.no)}${n.quaHan ? " · quá hạn" : ""}`} endContent={<HStack gap={1}><IconButton label="Gọi" icon={<Icon icon={Phone} />} variant="secondary" size="sm" /><IconButton label="Zalo" icon={<Icon icon={MessageCircle} />} variant="secondary" size="sm" /></HStack>} />)}</List></Phone390>
      </Grid>
    </PageShell>
  );
}
export { PO };
