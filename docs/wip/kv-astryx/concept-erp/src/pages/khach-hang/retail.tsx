// Chi tiết khách lẻ (màn 2): dùng trong khung phải của danh sách và trong trang riêng.
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Badge } from "@astryxdesign/core/Badge";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, pixel } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Grid } from "@astryxdesign/core/Grid";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Icon } from "@astryxdesign/core/Icon";
import { Switch } from "@astryxdesign/core/Switch";
import { Phone, MessageCircle, Pencil, HandCoins, Merge, Ban, Maximize2, Globe, Link2Off, Gift } from "lucide-react";
import { KHACH, DON_LE, SO_DIEM, SO_NO_LE } from "./data";
import type { Ord } from "./data";
import { Kpi, KpiRow, StatusBadge, vnd, useCompact } from "./kit";
import { PhanTich } from "./analysis";
import { ThuTienDialog, DieuChinhDiemDialog } from "./dialogs";

type Variant = "normal" | "anon" | "new";

export function LienHe() {
  return (
    <VStack gap={3} padding={4}>
      <Heading level={4}>Liên hệ</Heading>
      <MetadataList columns={1} label={{ position: "top" }}>
        <MetadataListItem label="Số điện thoại">0912 345 678</MetadataListItem>
        <MetadataListItem label="Email">huong.nt@mail.vn</MetadataListItem>
        <MetadataListItem label="Ngày sinh">14/05/1988 · Nữ</MetadataListItem>
        <MetadataListItem label="Khu vực">Hoàn Kiếm</MetadataListItem>
        <MetadataListItem label="Địa chỉ">21 Hàng Bài, Hoàn Kiếm, Hà Nội</MetadataListItem>
        <MetadataListItem label="Người phụ trách">Chủ cửa hàng</MetadataListItem>
      </MetadataList>
      <Switch label="Nhận ưu đãi qua Zalo/SMS" value isDisabled size="sm" />
    </VStack>
  );
}

export function RetailDetail({ id = "k5", inPanel = false, initialTab = "orders", variant = "normal", onClose }: { id?: string; inPanel?: boolean; initialTab?: string; variant?: Variant; onClose?: () => void }) {
  const k = KHACH.find((x) => x.id === id) ?? KHACH[4];
  const compact = useCompact();
  const [tab, setTab] = useState(initialTab);
  const [thu, setThu] = useState(false);
  const [diem, setDiem] = useState(false);
  const anon = variant === "anon" || k.status === "Đã ẩn danh";
  const fresh = variant === "new";
  const dense = inPanel || compact;
  const orders = fresh ? [] : DON_LE;
  const orderCols: TableColumn<Ord>[] = [
    { key: "code", header: "Mã hoá đơn", width: pixel(104), renderCell: (o: Ord) => <Text weight="medium">{o.code}</Text> },
    { key: "date", header: "Ngày", width: pixel(dense ? 92 : 150), renderCell: (o: Ord) => <Text>{dense ? o.date.slice(0, 10) : o.date}</Text> },
    ...(dense ? [] : [{ key: "channel", header: "Kênh", width: pixel(100) } as TableColumn<Ord>]),
    { key: "total", header: "Tổng tiền", align: "end", width: pixel(112), renderCell: (o: Ord) => <Text hasTabularNumbers>{vnd(o.total)}</Text> },
    ...(compact ? [] : [{ key: "status", header: "Trạng thái", width: pixel(110), renderCell: (o: Ord) => <Badge label={o.status} variant={o.status === "Hoàn tất" ? "success" : "warning"} /> } as TableColumn<Ord>]),
  ];
  return (
    <VStack gap={4} padding={inPanel ? 4 : 0}>
      <HStack gap={3} vAlign="start" justify="between">
        <HStack gap={3} vAlign="center">
          <Avatar name={k.name} size={dense ? "md" : "lg"} />
          <VStack gap={0.5}>
            <Heading level={2}>{k.name}</Heading>
            <HStack gap={2} wrap="wrap" vAlign="center">
              <Text type="supporting">{k.code}</Text>
              <Badge label={k.group} variant="teal" />
              <StatusBadge s={fresh ? "Đang hoạt động" : k.status} />
              {k.debt > 0 && !fresh ? <Badge label="Đang nợ" variant="warning" /> : null}
            </HStack>
          </VStack>
        </HStack>
        {inPanel ? (
          <HStack gap={1}>
            <IconButton label="Mở trang đầy đủ" tooltip="Mở trang đầy đủ" icon={<Icon icon={Maximize2} />} variant="ghost" size="sm" href="#khach-hang-chi-tiet-le" />
            <IconButton label="Đóng" tooltip="Đóng" icon={<Icon icon="close" />} variant="ghost" size="sm" onClick={onClose} />
          </HStack>
        ) : null}
      </HStack>
      {anon ? <Banner status="warning" title="Hồ sơ đã ẩn danh theo yêu cầu (NĐ 13/2023)" description="Tên, SĐT, email đã xoá; lịch sử đơn và điểm giữ lại để đối soát. Không thể kích hoạt lại." collapsible={false} /> : null}
      <HStack gap={2} wrap="wrap">
        <Button label="Thu nợ" icon={<Icon icon={HandCoins} />} variant="primary" size="sm" isDisabled={anon || fresh || k.debt === 0} onClick={() => setThu(true)} />
        <Button label="Gọi" icon={<Icon icon={Phone} />} size="sm" isDisabled={anon} />
        <Button label="Zalo" icon={<Icon icon={MessageCircle} />} size="sm" isDisabled={anon} />
        <Button label="Sửa" icon={<Icon icon={Pencil} />} size="sm" isDisabled={anon} />
        <Button label="Gộp" icon={<Icon icon={Merge} />} size="sm" href="#khach-hang-gop-trung" isDisabled={anon} />
        <Button label={anon ? "Kích hoạt" : "Ngừng hoạt động"} icon={<Icon icon={Ban} />} size="sm" variant="ghost" isDisabled={anon} />
      </HStack>
      <KpiRow>
        <Kpi label="Tổng bán 12 tháng" value={fresh ? "0 ₫" : vnd(k.sales)} sub={fresh ? "Chưa có đơn" : "38 đơn, đã trừ trả"} />
        <Kpi label="Điểm tích luỹ" value={fresh ? "0" : String(k.points)} sub={fresh ? "Chưa có điểm" : anon ? "Giữ lại để đối soát" : "Quy đổi 84.200 ₫"} />
        <Kpi label="Công nợ" value={vnd(k.debt)} sub={k.debt ? "Hạn mức 1.000.000 ₫, 7 ngày" : "Chưa có nợ"} tone={k.debt ? "warning" : undefined} />
        <Kpi label="Mua gần nhất" value={fresh ? "—" : k.last} sub={fresh ? "" : "HD000131 · tại quầy"} />
      </KpiRow>
      <VStack gap={0}>
        <TabList value={tab} onChange={setTab} hasDivider size="sm">
          <Tab value="orders" label="Đơn" />
          <Tab value="points" label="Điểm" />
          <Tab value="debt" label="Công nợ" />
          <Tab value="web" label="Web" />
          <Tab value="analysis" label="Phân tích" />
          <Tab value="info" label="Thông tin" />
        </TabList>
      </VStack>
      {tab === "orders" ? (
        orders.length === 0 ? <EmptyState isCompact title="Chưa có đơn nào" description="Khách mới tạo; đơn đầu tiên sẽ hiện ở đây." /> :
        <Table<Ord> data={orders} columns={orderCols} idKey="code" density="compact" hasHover />
      ) : null}
      {tab === "points" ? (
        <VStack gap={3}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <Text type="supporting">Sổ điểm không sửa được; điều chỉnh tạo bút toán mới.</Text>
            <Button label="Điều chỉnh điểm" icon={<Icon icon={Gift} />} size="sm" onClick={() => setDiem(true)} isDisabled={anon} />
          </HStack>
          {fresh ? <EmptyState isCompact title="Chưa có điểm" description="Điểm được cộng khi khách mua hàng hoàn tất." /> :
            <Table data={SO_DIEM} idKey="date" density="compact" columns={[
              { key: "date", header: "Ngày" }, { key: "why", header: "Nội dung" },
              { key: "pts", header: "Điểm", align: "end", renderCell: (r: (typeof SO_DIEM)[number]) => <Text hasTabularNumbers color={r.pts < 0 ? "secondary" : "primary"}>{r.pts > 0 ? `+${r.pts}` : r.pts}</Text> },
              { key: "bal", header: "Số dư", align: "end" },
            ]} />}
        </VStack>
      ) : null}
      {tab === "debt" ? (
        k.debt === 0 ? <EmptyState isCompact title="Khách chưa có nợ" description="Cho nợ lẻ cần đặt hạn mức trong mục Sửa." /> :
        <VStack gap={3}>
          <Table data={SO_NO_LE} idKey="date" density="compact" columns={[
            { key: "date", header: "Ngày" }, { key: "why", header: "Nội dung" },
            { key: "inc", header: "Phát sinh", align: "end", renderCell: (r: (typeof SO_NO_LE)[number]) => <Text hasTabularNumbers>{vnd(r.inc)}</Text> },
            { key: "bal", header: "Dư nợ", align: "end", renderCell: (r: (typeof SO_NO_LE)[number]) => <Text hasTabularNumbers weight="semibold">{vnd(r.bal)}</Text> },
          ]} />
          <Text type="supporting">Thu nợ, điều chỉnh và tạo QR dùng quyền debt.write.</Text>
        </VStack>
      ) : null}
      {tab === "web" ? (
        fresh || k.id === "k6" ? <EmptyState isCompact icon={<Icon icon={Link2Off} size="lg" />} title="Chưa liên kết tài khoản website" description="Khách có thể đăng ký trên rauhuyhung.com bằng cùng số điện thoại để liên kết." /> :
        <MetadataList columns={dense ? 1 : 2} label={{ position: "top" }}>
          <MetadataListItem label="Tài khoản website" icon={<Icon icon={Globe} size="sm" />}>huong.nt@mail.vn</MetadataListItem>
          <MetadataListItem label="Đăng ký">12/03/2025</MetadataListItem>
          <MetadataListItem label="Đơn online">7 đơn · 5.120.000 ₫</MetadataListItem>
          <MetadataListItem label="Yêu cầu NĐ 13">Chưa có yêu cầu xoá dữ liệu</MetadataListItem>
        </MetadataList>
      ) : null}
      {tab === "analysis" ? <PhanTich empty={fresh} /> : null}
      {tab === "info" ? (
        <VStack gap={3}>
          <MetadataList columns={dense ? 1 : 2} label={{ position: "top" }}>
            <MetadataListItem label="Số điện thoại">{anon ? "Đã ẩn" : "0912 345 678"}</MetadataListItem>
            <MetadataListItem label="Email">{anon ? "Đã ẩn" : "huong.nt@mail.vn"}</MetadataListItem>
            <MetadataListItem label="Ngày sinh">{anon ? "Đã ẩn" : "14/05/1988 · Nữ"}</MetadataListItem>
            <MetadataListItem label="Khu vực">Hoàn Kiếm</MetadataListItem>
            <MetadataListItem label="Địa chỉ">{anon ? "Đã ẩn" : "21 Hàng Bài, Hoàn Kiếm, Hà Nội"}</MetadataListItem>
            <MetadataListItem label="Người phụ trách">Chủ cửa hàng</MetadataListItem>
          </MetadataList>
          <Switch label="Đồng ý nhận ưu đãi qua Zalo/SMS" value={!anon} isDisabled size="sm" />
        </VStack>
      ) : null}
      <ThuTienDialog isOpen={thu} onOpenChange={setThu} mode="le" />
      <DieuChinhDiemDialog isOpen={diem} onOpenChange={setDiem} />
      {dense ? null : <Text type="supporting">Số điện thoại, email, địa chỉ hiện "Đã ẩn" khi thiếu quyền customers.view_pii.</Text>}
    </VStack>
  );
}
