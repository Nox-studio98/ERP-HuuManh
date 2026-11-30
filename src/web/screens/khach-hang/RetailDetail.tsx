// Chi tiết khách lẻ: dùng trong khung phải của danh sách và trang riêng /khach-hang/:id.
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
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Icon } from "@astryxdesign/core/Icon";
import { Switch } from "@astryxdesign/core/Switch";
import { Phone, MessageCircle, Pencil, HandCoins, Merge, Ban, Maximize2, Globe, Link2Off, Gift, QrCode, Scale, ShieldOff, Settings2, RotateCcw } from "lucide-react";
import { post } from "../../api";

import { toast } from "../../components/toast";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { fmtDateTime, CHANNELS, ORDER_STATUS } from "../../format";
import { Kpi, KpiRow, StatusBadge, ErrorBanner, LoadingRows, useCompact, useLoad, vnd, ymd } from "./kit";
import { getCustomer } from "./data";
import { PhanTich } from "./analysis";
import { ThuTienDialog, DieuChinhDialog, DieuChinhDiemDialog, SuaKhachDialog, HanMucDialog, LyDoDialog, QrDialog } from "./dialogs";

const KIND: Record<string, string> = { earn: "Tích điểm", redeem: "Đổi điểm", reverse: "Hoàn / thu hồi", adjust: "Điều chỉnh", expire: "Hết hạn" };
const GENDER: Record<string, string> = { male: "Nam", female: "Nữ", other: "Khác" };
const masked = (s?: string | null) => !s || s.includes("*");

export function RetailDetail({ id, inPanel = false, initialTab = "orders", onClose, onChanged }: { id: number; inPanel?: boolean; initialTab?: string; onClose?: () => void; onChanged?: () => void }) {
  const compact = useCompact();
  const can = useCan();
  const r = useLoad(() => getCustomer(id), [id]);
  const [tab, setTab] = useState(initialTab);
  const [dlg, setDlg] = useState<string | null>(null);
  const c = r.data;
  const dense = inPanel || compact;
  if (r.err) return <VStack padding={inPanel ? 4 : 0}><ErrorBanner err={r.err} onRetry={r.reload} title="Không tải được hồ sơ khách" /></VStack>;
  if (!c) return <VStack padding={inPanel ? 4 : 0}><LoadingRows rows={5} label="Đang tải hồ sơ" /></VStack>;
  const x = c.retail ?? {};
  const debt = x.debt; // null khi thiếu debt.view
  const canDebt = debt !== null && debt !== undefined;
  const anon = !!c.anonymized;
  const owes = canDebt && debt.balance > 0;
  const reload = () => { r.reload(); onChanged?.(); };
  const orders: any[] = x.orders ?? [];
  const orderCols: TableColumn<any>[] = [
    { key: "code", header: "Mã đơn", width: pixel(124), renderCell: (o: any) => <Text weight="medium">{o.code}</Text> },
    { key: "date", header: "Ngày", width: pixel(dense ? 108 : 150), renderCell: (o: any) => <Text maxLines={1}>{dense ? ymd(o.createdAt) : fmtDateTime(o.createdAt)}</Text> },
    ...(dense ? [] : [{ key: "channel", header: "Kênh", width: pixel(100), renderCell: (o: any) => <Text>{CHANNELS[o.channel] ?? o.channel}</Text> } as TableColumn<any>]),
    { key: "total", header: "Tổng tiền", align: "end", width: pixel(112), renderCell: (o: any) => <Text hasTabularNumbers>{o.kind === "return" ? "-" : ""}{vnd(o.total)}</Text> },
    ...(compact ? [] : [{ key: "status", header: "Trạng thái", width: pixel(120), renderCell: (o: any) => <Badge label={o.kind === "return" ? "Trả hàng" : ORDER_STATUS[o.status] ?? o.status} variant={o.status === "completed" ? "success" : "warning"} /> } as TableColumn<any>]),
  ];
  return (
    <VStack gap={4} padding={inPanel ? 4 : 0}>
      <HStack gap={3} vAlign="start" justify="between">
        <HStack gap={3} vAlign="center">
          <Avatar name={c.name} size={dense ? "md" : "lg"} />
          <VStack gap={0.5}>
            <Heading level={inPanel ? 2 : 1}>{c.name}</Heading>
            <HStack gap={2} wrap="wrap" vAlign="center">
              <Text type="supporting">{c.code}</Text>
              {c.groupName ? <Badge label={c.groupName} variant="teal" /> : null}
              <StatusBadge c={c} />
              {owes ? <Badge label="Đang nợ" variant="warning" /> : null}
              {x.linkedB2b?.length ? <Badge label={`Cũng là khách sỉ ${x.linkedB2b[0].code}`} variant="purple" /> : null}
            </HStack>
          </VStack>
        </HStack>
        {inPanel ? (
          <HStack gap={1}>
            <IconButton label="Mở trang đầy đủ" tooltip="Mở trang đầy đủ" icon={<Icon icon={Maximize2} />} variant="ghost" size="sm" onClick={() => navigate(`/khach-hang/${id}`)} />
            <IconButton label="Đóng" tooltip="Đóng" icon={<Icon icon="close" />} variant="ghost" size="sm" onClick={onClose} />
          </HStack>
        ) : null}
      </HStack>
      {anon ? <Banner status="warning" title="Hồ sơ đã ẩn danh theo yêu cầu (NĐ 13/2023)" description="Tên, SĐT, email đã xoá; lịch sử đơn và điểm giữ lại để đối soát. Không thể kích hoạt lại." collapsible={false} /> : null}
      {c.mergedInto ? <Banner status="info" title="Hồ sơ này đã được gộp vào khách khác" collapsible={false} endContent={<Button label="Mở hồ sơ đích" size="sm" onClick={() => navigate(`/khach-hang/${c.mergedInto}`)} />} /> : null}
      <HStack gap={2} wrap="wrap">
        {canDebt && can("debt.write") ? <Button label="Thu nợ" icon={<Icon icon={HandCoins} />} variant="primary" size="sm" isDisabled={anon || !owes} onClick={() => setDlg("thu")} /> : null}
        <Button label="Gọi" icon={<Icon icon={Phone} />} size="sm" isDisabled={anon || masked(c.phone)} href={masked(c.phone) ? undefined : `tel:${c.phone}`} />
        <Button label="Zalo" icon={<Icon icon={MessageCircle} />} size="sm" isDisabled={anon || masked(c.phone)} href={masked(c.phone) ? undefined : `https://zalo.me/${String(c.phone).replace(/\D/g, "")}`} />
        {can("b2b.write") ? <Button label="Sửa" icon={<Icon icon={Pencil} />} size="sm" isDisabled={anon} onClick={() => setDlg("sua")} /> : null}
        {can("b2b.write") ? <Button label="Gộp" icon={<Icon icon={Merge} />} size="sm" isDisabled={anon || !c.active} onClick={() => navigate(`/khach-hang/gop-trung?nguon=${id}`)} /> : null}
        {can("b2b.write") ? <Button label={c.active ? "Ngừng hoạt động" : "Kích hoạt"} icon={<Icon icon={c.active ? Ban : RotateCcw} />} size="sm" variant="ghost" isDisabled={anon} onClick={() => setDlg("active")} /> : null}
        {can("b2b.approve") && !anon && !c.active ? <Button label="Ẩn danh (NĐ 13)" icon={<Icon icon={ShieldOff} />} size="sm" variant="ghost" onClick={() => setDlg("anon")} /> : null}
      </HStack>
      <KpiRow>
        <Kpi label="Tổng bán" value={vnd(c.spend ?? x.spend ?? 0)} sub={`${c.ordersCount ?? 0} đơn, đã trừ trả`} />
        <Kpi label="Điểm tích luỹ" value={(c.points ?? 0).toLocaleString("vi-VN")} sub={x.loyalty?.enabled ? `Quy đổi ${vnd((c.points ?? 0) * (x.loyalty.pointValueVnd ?? 0))}` : "Chưa bật tích điểm"} />
        {canDebt ? <Kpi label="Công nợ" value={vnd(debt.balance)} sub={owes ? `Hạn mức ${vnd(c.creditLimit ?? 0)}, ${c.paymentTermsDays ?? 0} ngày` : c.creditLimit ? `Hạn mức ${vnd(c.creditLimit)}` : "Chưa cho nợ"} tone={owes ? "warning" : undefined} /> : null}
        <Kpi label="Mua gần nhất" value={c.lastPurchaseAt ? ymd(c.lastPurchaseAt) : "—"} sub={c.lastPurchaseAt ? "" : "Chưa có đơn"} />
      </KpiRow>
      <TabList value={tab} onChange={setTab} hasDivider size="sm">
        <Tab value="orders" label="Đơn" />
        <Tab value="points" label="Điểm" />
        {canDebt ? <Tab value="debt" label="Công nợ" /> : null}
        <Tab value="web" label="Web" />
        <Tab value="analysis" label="Phân tích" />
        <Tab value="info" label="Thông tin" />
      </TabList>
      {tab === "orders" ? (
        orders.length === 0 ? <EmptyState isCompact title="Chưa có đơn nào" description="Đơn đầu tiên của khách sẽ hiện ở đây." /> : <Table<any> data={orders} columns={orderCols} idKey="id" density="compact" hasHover />
      ) : null}
      {tab === "points" ? (
        <VStack gap={3}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <Text type="supporting">Sổ điểm không sửa được; điều chỉnh tạo bút toán mới.</Text>
            {can("loyalty.adjust") ? <Button label="Điều chỉnh điểm" icon={<Icon icon={Gift} />} size="sm" onClick={() => setDlg("diem")} isDisabled={anon} /> : null}
          </HStack>
          {(x.loyalty?.ledger ?? []).length === 0 ? <EmptyState isCompact title="Chưa có điểm" description="Điểm được cộng khi khách mua hàng hoàn tất." /> :
            <Table data={x.loyalty.ledger} idKey="id" density="compact" columns={[
              { key: "createdAt", header: "Ngày", renderCell: (l: any) => <Text>{ymd(l.createdAt)}</Text> },
              { key: "note", header: "Nội dung", renderCell: (l: any) => <Text>{l.note || KIND[l.kind] || l.kind}</Text> },
              { key: "points", header: "Điểm", align: "end", renderCell: (l: any) => <Text hasTabularNumbers color={l.points < 0 ? "secondary" : "primary"}>{l.points > 0 ? `+${l.points}` : l.points}</Text> },
            ]} />}
        </VStack>
      ) : null}
      {tab === "debt" && canDebt ? (
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap">
            {can("debt.write") ? <Button label="Thu tiền" variant="primary" size="sm" icon={<Icon icon={HandCoins} />} isDisabled={anon || !owes} onClick={() => setDlg("thu")} /> : null}
            {can("debt.write") ? <Button label="Điều chỉnh" size="sm" icon={<Icon icon={Scale} />} isDisabled={anon || !owes} onClick={() => setDlg("adj")} /> : null}
            {can("debt.write") ? <Button label="Tạo QR" size="sm" icon={<Icon icon={QrCode} />} isDisabled={anon || !owes} onClick={() => setDlg("qr")} /> : null}
            {can("b2b.approve") ? <Button label="Hạn mức nợ" size="sm" variant="ghost" icon={<Icon icon={Settings2} />} isDisabled={anon} onClick={() => setDlg("limit")} /> : null}
          </HStack>
          {(debt.invoices ?? []).length === 0 && (debt.payments ?? []).length === 0 ? <EmptyState isCompact title="Khách chưa có nợ" description={c.creditLimit ? "Khi bán nợ, công nợ hiện ở đây." : "Cho nợ lẻ cần đặt hạn mức nợ."} /> : (
            <VStack gap={3}>
              <Table data={debt.invoices} idKey="id" density="compact" columns={[
                { key: "code", header: "Hoá đơn", renderCell: (i: any) => <VStack gap={0}><Text weight="medium">{i.code}</Text><Text type="supporting">hạn {ymd(i.dueDate)}</Text></VStack> },
                { key: "os", header: "Còn nợ", align: "end", renderCell: (i: any) => i.overdueDays > 0 ? <Badge variant="error" label={`${vnd(i.outstanding)} · quá ${i.overdueDays} ngày`} /> : <Text hasTabularNumbers>{vnd(i.outstanding)}</Text> },
              ]} />
              {(debt.payments ?? []).length ? <Table data={debt.payments} idKey="code" density="compact" columns={[
                { key: "code", header: "Phiếu thu", renderCell: (p: any) => <VStack gap={0}><Text weight="medium">{p.code}</Text><Text type="supporting">{ymd(p.paidAt)}</Text></VStack> },
                { key: "amount", header: "Số tiền", align: "end", renderCell: (p: any) => <Text hasTabularNumbers>{vnd(p.amount)}</Text> },
              ]} /> : null}
              <Text type="supporting">Thu nợ, điều chỉnh và tạo QR dùng quyền ghi công nợ.</Text>
            </VStack>
          )}
        </VStack>
      ) : null}
      {tab === "web" ? (
        (x.shopAccounts ?? []).length === 0 ? <EmptyState isCompact icon={<Icon icon={Link2Off} size="lg" />} title="Chưa liên kết tài khoản website" description="Khách có thể đăng ký trên website bằng cùng số điện thoại để liên kết." /> :
        <VStack gap={3}>{x.shopAccounts.map((a: any) => (
          <MetadataList key={a.id} columns={dense ? 1 : 2} label={{ position: "top" }}>
            <MetadataListItem label="Tài khoản website" icon={<Icon icon={Globe} size="sm" />}>{a.email}</MetadataListItem>
            <MetadataListItem label="Đăng ký">{ymd(a.createdAt)}</MetadataListItem>
            <MetadataListItem label="Trạng thái">{a.active ? "Đang hoạt động" : "Đã khoá"}</MetadataListItem>
          </MetadataList>))}
        </VStack>
      ) : null}
      {tab === "analysis" ? <PhanTich id={id} /> : null}
      {tab === "info" ? (
        <VStack gap={3}>
          <MetadataList columns={dense ? 1 : 2} label={{ position: "top" }}>
            <MetadataListItem label="Số điện thoại">{anon ? "Đã ẩn" : c.phone ?? "—"}</MetadataListItem>
            <MetadataListItem label="Email">{anon ? "Đã ẩn" : c.email ?? "—"}</MetadataListItem>
            <MetadataListItem label="Ngày sinh">{anon ? "Đã ẩn" : x.birthday ? `${x.birthday}${x.gender ? ` · ${GENDER[x.gender]}` : ""}` : "—"}</MetadataListItem>
            <MetadataListItem label="Khu vực">{c.area ?? "—"}</MetadataListItem>
            <MetadataListItem label="Địa chỉ">{anon ? "Đã ẩn" : x.address ?? "—"}</MetadataListItem>
            <MetadataListItem label="Người phụ trách">{c.ownerName ?? "—"}</MetadataListItem>
            <MetadataListItem label="Nhóm khách">{c.groupName ?? "—"}{c.groupLocked ? " (ghim tay)" : ""}</MetadataListItem>
          </MetadataList>
          <Switch label="Đồng ý nhận ưu đãi" value={!!c.marketingConsentAt} isDisabled size="sm" description={c.marketingConsentAt ? `Ghi nhận ${ymd(c.marketingConsentAt)}, nguồn ${c.marketingConsentSource ?? "—"}` : undefined} />
          {dense ? null : <Text type="supporting">Số điện thoại, email, địa chỉ hiện đã che khi thiếu quyền xem thông tin cá nhân.</Text>}
        </VStack>
      ) : null}
      {c.version ? (
        <>
          <SuaKhachDialog key={`s${c.version}`} isOpen={dlg === "sua"} onOpenChange={(o) => setDlg(o ? "sua" : null)} c={{ ...c, ...x }} onDone={reload} />
          <ThuTienDialog isOpen={dlg === "thu"} onOpenChange={(o) => setDlg(o ? "thu" : null)} c={c} onDone={reload} />
          <DieuChinhDialog isOpen={dlg === "adj"} onOpenChange={(o) => setDlg(o ? "adj" : null)} c={c} onDone={reload} />
          <QrDialog isOpen={dlg === "qr"} onOpenChange={(o) => setDlg(o ? "qr" : null)} c={c} onDone={reload} onManual={() => setDlg("thu")} />
          <DieuChinhDiemDialog isOpen={dlg === "diem"} onOpenChange={(o) => setDlg(o ? "diem" : null)} c={{ ...c, points: c.points ?? 0 }} onDone={reload} />
          <HanMucDialog key={`h${c.version}`} isOpen={dlg === "limit"} onOpenChange={(o) => setDlg(o ? "limit" : null)} c={c} onDone={reload} />
          <LyDoDialog isOpen={dlg === "active"} onOpenChange={(o) => setDlg(o ? "active" : null)} title={c.active ? "Ngừng hoạt động" : "Kích hoạt lại khách"} subtitle={`${c.name} · ${c.code}`} confirm={c.active ? "Ngừng hoạt động" : "Kích hoạt"} minLen={0}
            onSubmit={async (why) => { await post(`/retail-customers/${id}/active`, { active: !c.active, version: c.version, reason: why || undefined }); toast(c.active ? "Đã ngừng khách" : "Đã kích hoạt khách", "ok"); reload(); }} />
          <LyDoDialog isOpen={dlg === "anon"} onOpenChange={(o) => setDlg(o ? "anon" : null)} title="Ẩn danh theo yêu cầu NĐ 13" subtitle={`${c.name} · ${c.code}`} confirm="Ẩn danh" danger
            onSubmit={async (why) => { await post(`/customers/${id}/anonymize`, { version: c.version, reason: why }); toast("Đã ẩn danh hồ sơ", "ok"); reload(); }}>
            <Banner status="warning" title="Không hoàn tác" description="Xoá tên, SĐT, email, địa chỉ; điểm còn lại được huỷ bằng bút toán điều chỉnh. Không ẩn danh được khi khách còn nợ hoặc còn tài khoản website." collapsible={false} />
          </LyDoDialog>
        </>
      ) : null}
    </VStack>
  );
}
