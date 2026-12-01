// M1. Danh sách phiếu nhập hàng (KiotViet: lọc trái + bảng + mở rộng dòng).
import { useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { Icon } from "@astryxdesign/core/Icon";
import { Plus, Printer, Undo2, Wallet, Copy, X } from "lucide-react";
import { PHIEU, DONG_PHIEU, vnd, kg } from "./data";
import type { Phieu, Dong } from "./data";
import { ListScreen, TtBadge, Money, FilterGroup, Check, Range, Note } from "./kit";

export function PhieuDetail({ r }: { r: Phieu }) {
  const [t, setT] = useState("hang");
  return (
    <VStack gap={3} padding={3}>
      <TabList value={t} onChange={setT} size="sm" hasDivider>
        <Tab value="hang" label="Hàng & tiền" /><Tab value="tt" label="Thanh toán" /><Tab value="tra" label="Trả hàng" />
      </TabList>
      {t === "hang" ? (
        <VStack gap={3}>
          <VStack gap={2}>
            <Table<Dong> data={DONG_PHIEU} idKey="stt" density="compact" dividers="rows" columns={[
              { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 120 }), renderCell: (d) => <Text>{d.ten}</Text> },
              { key: "sl", header: "SL nhận (kg)", width: pixel(110), align: "end", renderCell: (d) => <Text hasTabularNumbers>{kg(d.slThuc)}</Text> },
              { key: "gia", header: "Đơn giá", width: pixel(90), align: "end", renderCell: (d) => <Text hasTabularNumbers>{d.gia.toLocaleString("vi-VN")}</Text> },
              { key: "hsd", header: "HSD · lô", width: pixel(120), renderCell: (d) => <Text type="supporting" size="xsm">{d.hsd} · L{d.stt}</Text> },
              { key: "tt", header: "Thành tiền", width: pixel(100), align: "end", renderCell: (d) => <Text hasTabularNumbers>{Math.round((d.slThuc / 1000) * d.gia).toLocaleString("vi-VN")}</Text> },
            ]} />
            {r.tamTinh ? <Badge variant="warning" label="HĐ tạm tính: chưa có số hoá đơn NCC" /> : null}
          </VStack>
          <MetadataList columns={3} label={{ position: "top" }}>
            <MetadataListItem label="Tiền hàng">{vnd(r.tienHang)}</MetadataListItem>
            <MetadataListItem label="Giảm giá">{vnd(r.giam)}</MetadataListItem>
            <MetadataListItem label="Chi phí nhập">{vnd(r.chiPhi)}</MetadataListItem>
            <MetadataListItem label="VAT nhập">{vnd(r.vat)}</MetadataListItem>
            <MetadataListItem label="Cần trả NCC"><Text weight="semibold">{vnd(r.canTra)}</Text></MetadataListItem>
            <MetadataListItem label="Còn nợ">{vnd(r.conNo)}</MetadataListItem>
          </MetadataList>
        </VStack>
      ) : t === "tt" ? (
        <Table<{ id: string; ngay: string; ht: string; sotien: number }> data={r.daTra > 0 ? [{ id: "PC1", ngay: r.ngay, ht: "Chuyển khoản", sotien: r.daTra }] : []} idKey="id" density="compact"
          emptyState={<Text color="secondary">Chưa có phiếu chi cho phiếu nhập này.</Text>}
          columns={[
            { key: "id", header: "Phiếu chi", renderCell: (x) => <Text>PC-{x.id}</Text> }, { key: "ngay", header: "Ngày", renderCell: (x) => <Text>{x.ngay}</Text> },
            { key: "ht", header: "Hình thức", renderCell: (x) => <Text>{x.ht}</Text> }, { key: "st", header: "Số tiền", align: "end", renderCell: (x) => <Money n={x.sotien} /> },
          ]} />
      ) : (
        <Note>Chưa có phiếu trả hàng nhập nào gắn với {r.id}.</Note>
      )}
      <HStack gap={2} wrap="wrap">
        <Button label="In phiếu" icon={<Icon icon={Printer} />} variant="secondary" size="sm" />
        <Button label="Thanh toán NCC" icon={<Icon icon={Wallet} />} variant="secondary" size="sm" />
        <Button label="Trả hàng NCC" icon={<Icon icon={Undo2} />} variant="secondary" size="sm" />
        <Button label="Sao chép" icon={<Icon icon={Copy} />} variant="ghost" size="sm" />
        <Button label="Huỷ phiếu (tạo phiếu đảo)" icon={<Icon icon={X} />} variant="destructive" size="sm" />
      </HStack>
    </VStack>
  );
}

const nccOpts = ["Tất cả NCC", "Nông sản Đà Lạt – anh Tùng", "Vựa trái cây Long Biên", "Đại lý Cherry Mỹ – chị Hạnh", "Vườn Hoà Lộc – chú Sáu", "Kho nhập khẩu Gia Lâm", "Vườn cam Cao Phong"];

export function NhapHangFilters() {
  const [ncc, setNcc] = useState("Tất cả NCC");
  const [tg, setTg] = useState("thang");
  return (
    <>
      <FilterGroup title="Thời gian">
        <Selector label="Thời gian" isLabelHidden value={tg} onChange={(v) => setTg(v ?? "thang")}
          options={[{ value: "hn", label: "Hôm nay" }, { value: "tuan", label: "Tuần này" }, { value: "thang", label: "Tháng này" }, { value: "tuy", label: "Tuỳ chọn…" }]} />
      </FilterGroup>
      <FilterGroup title="Nhà cung cấp"><Selector label="Nhà cung cấp" isLabelHidden hasSearch options={nccOpts} value={ncc} onChange={(v) => setNcc(v ?? "Tất cả NCC")} /></FilterGroup>
      <FilterGroup title="Trạng thái"><Check label="Nháp" on /><Check label="Chờ duyệt" on /><Check label="Đã ghi sổ" on /><Check label="Đã huỷ" /></FilterGroup>
      <FilterGroup title="Thanh toán"><Check label="Còn nợ" /><Check label="Đã trả đủ" /></FilterGroup>
      <FilterGroup title="Hoá đơn tạm tính"><Check label="Chỉ phiếu tạm tính (chưa có số HĐ NCC)" /></FilterGroup>
      <FilterGroup title="Người tạo"><Check label="Thu Hà" /><Check label="Minh Đức" /></FilterGroup>
      <FilterGroup title="Cần trả (từ – tới)"><Range a="Từ" b="Tới" /></FilterGroup>
    </>
  );
}

export function NhapHangList({ initial }: { initial?: "ok" | "empty" | "error" | "loading" | "noperm" }) {
  return (
      <ListScreen<Phieu>
        active="/nhap-hang"
        title="Nhập hàng" note="Dựa trên: /inventory tab Chứng từ (loại Nhập hàng) · SỬA: lọc trái KiotViet, cột nợ + HĐ tạm tính, mở rộng dòng, cột chọn được; MỚI: tab Trả hàng NCC"
        initial={initial}
        actions={<><Button label="Xuất CSV" variant="secondary" /><Button label="Nhận hàng theo PO" variant="secondary" /><Button label="Phiếu nhập" icon={<Icon icon={Plus} />} variant="primary" /></>}
        tabs={[{ value: "ca", label: "Cảnh báo" }, { value: "ct", label: "Chứng từ" }, { value: "lo", label: "Truy vết lô" }, { value: "tra", label: "Trả hàng NCC (mới)" }]}
        kpis={[{ label: "Số phiếu (tháng)", value: "38", sub: "6 trong danh sách" }, { label: "Giá trị ghi sổ", value: vnd(91_720_000) }, { label: "Còn nợ NCC", value: vnd(68_990_000), sub: "Bấm lọc còn nợ" }, { label: "HĐ tạm tính", value: "1 phiếu", sub: "Chờ số hoá đơn NCC" }]}
        filters={<NhapHangFilters />} searchPh="Tìm theo mã phiếu, số HĐ NCC hoặc tên hàng (F3)" idKey="id" rows={PHIEU}
        detail={(r) => <PhieuDetail r={r} />}
        bulk={<><Button label="In phiếu hàng loạt" variant="secondary" size="sm" /><Button label="Xuất file" variant="secondary" size="sm" /><Button label="Thanh toán gộp" variant="secondary" size="sm" /></>}
        cols={[
          { key: "id", header: "Mã phiếu", width: 160, sort: (r) => r.id, render: (r) => <Text weight="semibold">{r.id}</Text> },
          { key: "ngay", header: "Ngày", width: 100, sort: (r) => r.ngay, render: (r) => <Text>{r.ngay.split(" ")[0]}</Text> },
          { key: "ncc", header: "Nhà cung cấp", fill: 2, sort: (r) => r.ncc, render: (r) => <Text maxLines={1}>{r.ncc}</Text> },
          { key: "soHd", header: "Số HĐ NCC", width: 110, render: (r) => r.tamTinh ? <Badge variant="warning" label="Tạm tính" /> : <Text>{r.soHd}</Text> },
          { key: "tienHang", header: "Tiền hàng", width: 120, align: "end", off: true, sort: (r) => r.tienHang, render: (r) => <Money n={r.tienHang} /> },
          { key: "giam", header: "Giảm giá", width: 110, align: "end", off: true, render: (r) => <Money n={r.giam} /> },
          { key: "chiPhi", header: "Chi phí", width: 110, align: "end", off: true, render: (r) => <Money n={r.chiPhi} /> },
          { key: "vat", header: "VAT", width: 110, align: "end", off: true, render: (r) => <Money n={r.vat} /> },
          { key: "canTra", header: "Cần trả", width: 120, align: "end", sort: (r) => r.canTra, render: (r) => <Money n={r.canTra} bold /> },
          { key: "daTra", header: "Đã trả", width: 130, align: "end", off: true, render: (r) => <Money n={r.daTra} /> },
          { key: "conNo", header: "Còn nợ", width: 120, align: "end", sort: (r) => r.conNo, render: (r) => <Money n={r.conNo} bold={r.conNo > 0} /> },
          { key: "tt", header: "Trạng thái", width: 124, render: (r) => <TtBadge tt={r.tt} /> },
        ]}
        card={(r) => ({ title: r.ncc, desc: `${r.id} · Cần trả ${vnd(r.canTra)} · còn nợ ${vnd(r.conNo)}`, end: <TtBadge tt={r.tt} /> })}
        fabLabel="+ Phiếu nhập"
        empty={{ title: "Chưa có phiếu nhập", description: "Tạo phiếu nhập đầu tiên hoặc nhận hàng theo đơn đặt hàng nhập.", action: "+ Phiếu nhập" }} />
  );
}
