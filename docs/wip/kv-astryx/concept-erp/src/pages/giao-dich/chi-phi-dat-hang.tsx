// M3 chi phí nhập hàng (DX-3), M4 đặt hàng nhập, M6 trả hàng nhập.
import { useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Icon } from "@astryxdesign/core/Icon";
import { Plus, Printer, Copy, Send, X, Settings } from "lucide-react";
import { PO, TRA, DONG_PHIEU, vnd, kg } from "./data";
import type { Po, Tra, Dong } from "./data";
import { ListScreen, PageShell, TtBadge, Money, FilterGroup, Check, Range, Note, Dx, KV, DTable, useCompact } from "./kit";

// ---------- M3 ----------
export function ChiPhi() {
  const compact = useCompact();
  const [loai, setLoai] = useState("vc");
  const [cach, setCach] = useState("gt");
  const [tien, setTien] = useState(400_000);
  const [big, setBig] = useState(false);
  const eff = big ? 21_000_000 : tien;
  const tong = DONG_PHIEU.reduce((s, d) => s + Math.round((d.slThuc / 1000) * d.gia), 0);
  const tongSl = DONG_PHIEU.reduce((s, d) => s + d.slThuc, 0);
  const share = (d: Dong) => {
    const gt = Math.round((d.slThuc / 1000) * d.gia);
    const w = cach === "gt" ? gt / tong : cach === "dd" ? 1 / DONG_PHIEU.length : d.slThuc / tongSl;
    return Math.round(eff * w);
  };
  return (
    <PageShell active="/nhap-hang" width={920} title="Chi phí nhập hàng" note="Dựa trên: /inventory (DocEditor nhập hàng, chưa có chi phí) · MỚI (đề xuất DX-3, chờ duyệt): sheet con phân bổ chi phí vào giá vốn từng dòng"
      actions={<><Dx n="DX-3" /><Button label="Quản lý loại chi phí" icon={<Icon icon={Settings} />} variant="secondary" /></>}>
      <VStack gap={4}>
        <Card padding={4}><VStack gap={4}>
          <Heading level={3}>Phiếu PN-20261130-0004 · Nông sản Đà Lạt – anh Tùng</Heading>
          <VStack gap={2}><Text type="label" weight="semibold">Loại chi phí</Text>
            {compact ? <Selector label="Loại chi phí" isLabelHidden value={loai} onChange={(v) => setLoai(v ?? "vc")} options={[{ value: "vc", label: "Vận chuyển" }, { value: "bx", label: "Bốc xếp" }, { value: "lk", label: "Lưu kho lạnh" }, { value: "hq", label: "Phí hải quan" }]} /> :
            <SegmentedControl label="Loại chi phí" value={loai} onChange={setLoai}>
              <SegmentedControlItem value="vc" label="Vận chuyển" /><SegmentedControlItem value="bx" label="Bốc xếp" /><SegmentedControlItem value="lk" label="Lưu kho lạnh" /><SegmentedControlItem value="hq" label="Phí hải quan" />
            </SegmentedControl>}</VStack>
          <Grid columns={{ minWidth: 240 }} gap={4}>
            <NumberInput label="Số tiền chi phí" isIntegerOnly value={tien} formatValue={(v) => v.toLocaleString("vi-VN")} units="₫" onChange={setTien} />
            <Selector label="Ai trả chi phí" value="ncc" onChange={() => {}} options={[{ value: "ncc", label: "Cộng vào hoá đơn NCC (nợ NCC)" }, { value: "b3", label: "Bên thứ ba: xe tải anh Hải (phiếu chi riêng)" }, { value: "tm", label: "Trả tiền mặt tại quỹ" }]} />
          </Grid>
          <RadioList label="Cách phân bổ vào giá vốn" orientation={compact ? "vertical" : "horizontal"} value={cach} onChange={setCach}>
            <RadioListItem value="gt" label="Theo giá trị" description="Hàng đắt chịu nhiều hơn" />
            <RadioListItem value="kl" label="Theo khối lượng" description="Theo kg thực nhận" />
            <RadioListItem value="dd" label="Chia đều theo dòng" description="Mỗi dòng như nhau" />
          </RadioList>
          <Switch label="Xem ví dụ chi phí lớn hơn tiền hàng" size="sm" value={big} onChange={setBig} />
          {big ? <Banner status="warning" title="Chi phí lớn hơn tiền hàng" description="Chi phí 21.000.000 ₫ lớn hơn tiền hàng 19.650.000 ₫. Kiểm tra lại số tiền hoặc loại chi phí trước khi ghi sổ." /> : null}
        </VStack></Card>
        <Card padding={4}><VStack gap={3}>
          <Heading level={3}>Xem trước giá vốn mới theo dòng</Heading>
          <DTable<Dong> data={DONG_PHIEU} idKey="stt" density="compact" columns={[
            { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 160 }), renderCell: (d) => <Text weight="semibold">{d.ten}</Text> },
            { key: "sl", header: "SL thực nhận (kg)", width: pixel(140), align: "end", renderCell: (d) => <Text hasTabularNumbers>{kg(d.slThuc)}</Text> },
            { key: "gia", header: "Giá nhập", width: pixel(110), align: "end", renderCell: (d) => <Money n={d.gia} /> },
            { key: "pb", header: "Phân bổ", width: pixel(120), align: "end", renderCell: (d) => <Money n={share(d)} /> },
            { key: "gv", header: "Giá vốn mới / kg", width: pixel(150), align: "end", renderCell: (d) => <Money bold n={d.gia + Math.round(share(d) / (d.slThuc / 1000))} /> },
          ]} />
          <KV k="Tổng phân bổ" v={vnd(DONG_PHIEU.reduce((s, d) => s + share(d), 0))} bold />
          <HStack gap={2} justify="end"><Button label="Huỷ" variant="secondary" /><Button label="Áp dụng chi phí" variant="primary" /></HStack>
        </VStack></Card>
        <Banner status="info" title="Chưa có loại chi phí nào?" description="Vào Cài đặt, mục Mua hàng, để tạo loại chi phí, kéo thả thứ tự, ngừng dùng hoặc xoá khi chưa phát sinh." endContent={<Button label="Mở Cài đặt" variant="secondary" size="sm" />} />
      </VStack>
    </PageShell>
  );
}

// ---------- M4 ----------
function PoDetail({ r }: { r: Po }) {
  return (
    <VStack gap={3} padding={3}>
      <DTable<Dong> data={DONG_PHIEU.slice(0, r.dong > 4 ? 4 : r.dong)} idKey="stt" density="compact" columns={[
        { key: "ten", header: "Hàng đặt", width: proportional(2, { minWidth: 150 }), renderCell: (d) => <Text>{d.ten}</Text> },
        { key: "sl", header: "SL đặt (kg)", width: pixel(120), align: "end", renderCell: (d) => <Text hasTabularNumbers>{kg(d.slCt)}</Text> },
        { key: "nh", header: "Đã nhận (kg)", width: pixel(120), align: "end", renderCell: (d) => <Text hasTabularNumbers>{r.tt === "Nhận một phần" ? kg(d.slCt / 2) : "0,000"}</Text> },
        { key: "g", header: "Đơn giá", width: pixel(110), align: "end", renderCell: (d) => <Money n={d.gia} /> },
      ]} />
      <HStack gap={2} wrap="wrap">
        <Button label="Duyệt" variant="primary" size="sm" /><Button label="Gửi NCC" icon={<Icon icon={Send} />} variant="secondary" size="sm" />
        <Button label="Nhận hàng" variant="secondary" size="sm" /><Button label="Đóng" variant="secondary" size="sm" />
        <Button label="Sao chép PO" icon={<Icon icon={Copy} />} variant="ghost" size="sm" /><Dx n="DX-13" />
        <Button label="Huỷ" icon={<Icon icon={X} />} variant="destructive" size="sm" />
      </HStack>
    </VStack>
  );
}
export function DatHang() {
  return (
    <ListScreen<Po>
      active="/purchase-orders"
      title="Đặt hàng nhập" note="Dựa trên: /purchase-orders · SỬA: bộ lọc trái KiotViet, chọn cột, chọn nhiều + xuất; giữ nguyên nghiệp vụ. Đặt cọc / sao chép PO là đề xuất DX-13 (chờ duyệt)"
      actions={<><Button label="Chốt ngay" variant="secondary" /><Button label="Tính lại" variant="secondary" /><Button label="Tạo PO" icon={<Icon icon={Plus} />} variant="primary" /></>}
      tabs={[{ value: "don", label: "Đơn đặt NCC" }, { value: "thieu", label: "Phần thiếu" }]}
      kpis={[{ label: "PO đang mở", value: "6" }, { label: "Chờ NCC xác nhận", value: "2" }, { label: "Trễ hẹn", value: "1", sub: "PO-20261128-0004" }, { label: "Giá trị đang chờ về", value: vnd(94_420_000) }]}
      filters={<>
        <FilterGroup title="Trạng thái"><Check label="Nháp" on /><Check label="Chờ duyệt" on /><Check label="Đã gửi" on /><Check label="NCC đề xuất" on /><Check label="Đã xác nhận" on /><Check label="Nhận một phần" on /></FilterGroup>
        <FilterGroup title="Nhà cung cấp"><Selector label="NCC" isLabelHidden hasSearch value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả NCC" }, { value: "a", label: "Nông sản Đà Lạt – anh Tùng" }, { value: "b", label: "Vườn Hoà Lộc – chú Sáu" }]} /></FilterGroup>
        <FilterGroup title="Người tạo"><Check label="Thu Hà" /><Check label="Minh Đức" /></FilterGroup>
        <FilterGroup title="Hẹn giao"><Check label="Trễ hẹn" /><Check label="Hôm nay" /></FilterGroup>
        <FilterGroup title="Giá trị (từ – tới)"><Range a="Từ" b="Tới" /></FilterGroup>
      </>}
      searchPh="Tìm theo mã PO, hàng hoặc NCC" idKey="id" rows={PO} detail={(r) => <PoDetail r={r} />}
      bulk={<><Button label="Xuất file" variant="secondary" size="sm" /><Button label="In PO" icon={<Icon icon={Printer} />} variant="secondary" size="sm" /></>}
      cols={[
        { key: "id", header: "Mã PO", width: 160, sort: (r) => r.id, render: (r) => <Text weight="semibold">{r.id}</Text> },
        { key: "ngay", header: "Ngày đặt", width: 100, sort: (r) => r.ngay, render: (r) => <Text>{r.ngay}</Text> },
        { key: "hen", header: "Hẹn giao", width: 150, render: (r) => <HStack gap={1}><Text>{r.hen}</Text>{r.tre ? <Badge variant="error" label="Trễ" /> : null}</HStack> },
        { key: "ncc", header: "Nhà cung cấp", fill: 2, sort: (r) => r.ncc, render: (r) => <Text maxLines={1}>{r.ncc}</Text> },
        { key: "dong", header: "Số dòng", width: 80, align: "end", off: true, render: (r) => <Text hasTabularNumbers>{r.dong}</Text> },
        { key: "tong", header: "Giá trị", width: 120, align: "end", sort: (r) => r.tong, render: (r) => <Money n={r.tong} bold /> },
        { key: "tt", header: "Trạng thái", width: 160, render: (r) => <TtBadge tt={r.tt} /> },
        { key: "nguoi", header: "Người tạo", width: 100, off: true, render: (r) => <Text>{r.nguoi}</Text> },
      ]}
      card={(r) => ({ title: r.ncc, desc: `${r.id} · ${vnd(r.tong)} · hẹn ${r.hen}`, end: <TtBadge tt={r.tt} /> })} fabLabel="+ Tạo PO"
      empty={{ title: "Chưa có đơn đặt hàng nhập", description: "Tạo PO từ gợi ý đặt hàng hoặc tạo tay.", action: "+ Tạo PO" }} />
  );
}

// ---------- M6 ----------
function TraDetail({ r }: { r: Tra }) {
  return (
    <VStack gap={3} padding={3}>
      <DTable<Dong> data={DONG_PHIEU.slice(0, 2)} idKey="stt" density="compact" columns={[
        { key: "ten", header: "Hàng · lô", width: proportional(2, { minWidth: 150 }), renderCell: (d) => <Text>{d.ten} · L{d.stt}</Text> },
        { key: "sl", header: "SL trả (kg)", width: pixel(120), align: "end", renderCell: (d) => <Text hasTabularNumbers>{kg(d.stt * 1500)}</Text> },
        { key: "ly", header: "Lý do", width: pixel(150), renderCell: () => <Text>Dập, không đạt</Text> },
      ]} />
      <Note>Tác động: tồn kho giảm theo lô; công nợ NCC giảm {vnd(r.gt)} (phiếu đảo, không sửa chứng từ gốc).</Note>
      <HStack gap={2}><Button label="In" size="sm" variant="secondary" icon={<Icon icon={Printer} />} /><Button label="Sao chép" size="sm" variant="secondary" icon={<Icon icon={Copy} />} /><Button label="Huỷ (đảo)" size="sm" variant="destructive" /></HStack>
    </VStack>
  );
}
export function TraHang() {
  return (
    <ListScreen<Tra>
      active="/tra-hang-nhap"
      title="Trả hàng nhập" note="Dựa trên: /inventory (trả hàng NCC trong chi tiết phiếu nhập) · MỚI: tab riêng 'Trả hàng NCC', danh sách + bộ lọc bố cục như Nhập hàng (đề xuất, chờ duyệt: Trả nhanh DX-9)"
      actions={<><Button label="Trả nhanh" variant="secondary" /><Button label="Trả hàng nhập" icon={<Icon icon={Plus} />} variant="primary" /></>}
      kpis={[{ label: "Phiếu trả (tháng)", value: "4" }, { label: "Giá trị trả", value: vnd(13_840_000) }, { label: "Chờ duyệt", value: "1", sub: "Vượt ngưỡng 5.000.000 ₫" }]}
      filters={<><FilterGroup title="Thời gian"><Selector label="Thời gian" isLabelHidden value="t" onChange={() => {}} options={[{ value: "t", label: "Tháng này" }, { value: "q", label: "Tháng trước" }]} /></FilterGroup>
        <FilterGroup title="Nhà cung cấp"><Selector label="NCC" isLabelHidden value="all" onChange={() => {}} options={[{ value: "all", label: "Tất cả NCC" }]} /></FilterGroup>
        <FilterGroup title="Trạng thái"><Check label="Chờ duyệt" on /><Check label="Đã ghi sổ" on /><Check label="Đã huỷ" /></FilterGroup></>}
      searchPh="Tìm theo mã TNC, phiếu nhập gốc hoặc NCC" idKey="id" rows={TRA} detail={(r) => <TraDetail r={r} />}
      bulk={<Button label="Xuất file" variant="secondary" size="sm" />}
      cols={[
        { key: "id", header: "Mã trả hàng", width: 170, sort: (r) => r.id, render: (r) => <Text weight="semibold">{r.id}</Text> },
        { key: "ngay", header: "Ngày", width: 100, render: (r) => <Text>{r.ngay}</Text> },
        { key: "ncc", header: "Nhà cung cấp", fill: 2, render: (r) => <Text maxLines={1}>{r.ncc}</Text> },
        { key: "goc", header: "Phiếu nhập gốc", width: 160, render: (r) => <Text>{r.goc}</Text> },
        { key: "gt", header: "Giá trị", width: 130, align: "end", sort: (r) => r.gt, render: (r) => <Money n={r.gt} bold /> },
        { key: "tt", header: "Trạng thái", width: 124, render: (r) => <TtBadge tt={r.tt} /> },
        { key: "nguoi", header: "Người tạo", width: 100, off: true, render: (r) => <Text>{r.nguoi}</Text> },
      ]}
      card={(r) => ({ title: r.ncc, desc: `${r.id} · gốc ${r.goc} · ${vnd(r.gt)}`, end: <TtBadge tt={r.tt} /> })} fabLabel="+ Trả hàng"
      empty={{ title: "Chưa có phiếu trả hàng nhập", description: "Chọn một phiếu nhập đã ghi sổ rồi bấm Trả hàng NCC.", action: "+ Trả hàng nhập" }} />
  );
}

export function TraHangTao() {
  const compact = useCompact();
  const [sl, setSl] = useState([1.5, 0]);
  const rows = [{ id: "1", ten: "Dâu tây Đà Lạt · L1", mua: 78.5, gia: 120_000, ton: 12.4 }, { id: "2", ten: "Hồng giòn Đà Lạt · L2", mua: 60, gia: 88_000, ton: 0 }];
  const tong = rows.reduce((s, r, i) => s + Math.round(sl[i] * r.gia), 0);
  return (
    <PageShell active="/tra-hang-nhap" width={880} title="Tạo phiếu trả hàng nhập" note="Dựa trên: sheet trả hàng NCC trong /inventory (chọn lô + SL + lý do) · SỬA: bố cục KiotViet mobile/PC; đề xuất DX-8 (xử lý tiền), DX-10 (hoàn VAT) vẽ riêng"
      actions={<Dx n="DX-8" />}>
      <VStack gap={4}>
        <Card padding={4}><VStack gap={3}>
          <HStack gap={3} wrap="wrap"><Selector label="Phiếu nhập gốc" value="a" onChange={() => {}} options={[{ value: "a", label: "PN-20261128-0003 · Kho nhập khẩu Gia Lâm" }]} />
            <Selector label="Lý do trả" value="d" onChange={() => {}} options={[{ value: "d", label: "Hàng dập, không đạt" }, { value: "s", label: "Sai quy cách" }, { value: "k", label: "Khác" }]} /></HStack>
          <DTable<(typeof rows)[number]> data={rows} idKey="id" density="compact" columns={[
            { key: "ten", header: "Hàng · lô", width: proportional(2, { minWidth: 160 }), renderCell: (r) => <Text weight="semibold">{r.ten}</Text> },
            { key: "ton", header: "Còn tồn (kg)", width: pixel(120), align: "end", renderCell: (r) => r.ton === 0 ? <Badge variant="error" label="Đã bán hết" /> : <Text hasTabularNumbers>{r.ton.toLocaleString("vi-VN", { minimumFractionDigits: 3 })}</Text> },
            { key: "sl", header: "SL trả (kg)", width: pixel(140), align: "end", renderCell: (r) => <NumberInput label="SL trả" isLabelHidden size="sm" isDisabled={r.ton === 0} value={sl[Number(r.id) - 1]} max={r.ton || 0} formatValue={(v) => v.toLocaleString("vi-VN", { minimumFractionDigits: 3 })} onChange={(v) => setSl((s) => s.map((x, i) => (i === Number(r.id) - 1 ? v : x)))} /> },
            { key: "gia", header: "Giá nhập", width: pixel(110), align: "end", renderCell: (r) => <Money n={r.gia} /> },
            { key: "tt", header: "Giá trị trả", width: pixel(120), align: "end", renderCell: (r) => <Money bold n={Math.round(sl[Number(r.id) - 1] * r.gia)} /> },
          ]} />
          <KV k="Tổng giá trị trả" v={vnd(tong)} bold />
          <Banner status="info" title="Hàng đã bán hết không trả được" description="Lô L2 chỉ trả được phần còn tồn. Phiếu trả vượt 5.000.000 ₫ sẽ chuyển sang chờ duyệt." />
          <HStack gap={2} justify="end"><Button label="Huỷ" variant="secondary" /><Button label="Hoàn thành" variant="primary" /></HStack>
        </VStack></Card>
        <Card padding={4} variant="muted"><VStack gap={2}><HStack gap={2}><Heading level={4}>Xử lý tiền khi trả</Heading><Dx n="DX-8" /></HStack>
          <RadioList label="Xử lý tiền" isLabelHidden orientation={compact ? "vertical" : "horizontal"} value="no" onChange={() => {}}>
            <RadioListItem value="no" label="Trừ vào công nợ NCC (hiện tại)" /><RadioListItem value="hoan" label="NCC hoàn tiền mặt / chuyển khoản" /><RadioListItem value="doi" label="Đổi hàng lô mới" />
          </RadioList></VStack></Card>
      </VStack>
    </PageShell>
  );
}
