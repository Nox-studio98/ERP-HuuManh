// Chi tiết khách mở rộng ngay trong dòng của bảng /khach-hang (PC), theo concept KhachHang.dc.html:
// tab Thông tin / Chi nhánh / Lịch sử đơn / Công nợ / Bảng giá. Chỉ xem; thao tác đầy đủ ở trang /khach-hang/:id.
// Quyền giữ như hồ sơ đầy đủ: Công nợ chỉ khi API trả dữ liệu nợ (debt.view); Bảng giá chỉ hiện giá bán riêng như tab "Giá riêng".
import { useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table } from "@astryxdesign/core/Table";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Maximize2, HandCoins, ShoppingCart } from "lucide-react";
import { get, items } from "../../api";
import { navigate } from "../../router";
import { useCan } from "../../store";
import { ORDER_STATUS } from "../../format";
import { ErrorBanner, LoadingRows, useLoad, vnd, ymd } from "./kit";
import { getCustomer } from "./data";

export function ChiTietTrongDong({ id }: { id: number }) {
  const can = useCan();
  const r = useLoad(() => getCustomer(id), [id]);
  const c = r.data;
  const [tab, setTab] = useState("info");
  const si = c?.type === "b2b";
  const hist = useLoad(async () => (tab === "orders" && si ? await get<any>(`/customers/${id}/history`) : null), [id, tab, si]);
  const prices = useLoad(async () => (tab === "prices" && si && c?.priceListId ? items<any>(await get("/prices", { priceListId: c.priceListId }, { silent: true })) : []), [id, tab, si, c?.priceListId]);
  const br = useLoad(async () => {
    if (!(tab === "debt" && si && c?.debt)) return null;
    try { return await get<any>(`/debts/customers/${id}/by-branch`, undefined, { silent: true }); } catch (e: any) { if (e?.status === 404) return null; throw e; }
  }, [id, tab, si, !!c?.debt]);
  if (r.err) return <VStack padding={4}><ErrorBanner err={r.err} onRetry={r.reload} title="Không tải được hồ sơ khách" /></VStack>;
  if (!c) return <VStack padding={4}><LoadingRows rows={3} label="Đang tải hồ sơ" /></VStack>;
  const x = c.retail ?? {};
  const debt = si ? c.debt : x.debt; // null khi thiếu debt.view
  const canDebt = debt !== null && debt !== undefined;
  const anon = !!c.anonymized;
  const branches: any[] = c.addresses ?? [];
  const orders: any[] = si ? (hist.data?.orders ?? []).filter(Boolean) : x.orders ?? [];
  const owes = canDebt && (debt.balance ?? 0) > 0;
  const full = (t?: string) => navigate(`/khach-hang/${id}${t ? `?tab=${t}` : ""}`);

  return (
    <VStack gap={3} padding={4}>
      <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
        <TabList value={tab} onChange={setTab} size="sm" aria-label={`Chi tiết ${c.name}`}>
          <Tab value="info" label="Thông tin" />
          {si ? <Tab value="branches" label="Chi nhánh" endContent={<Badge label={String(branches.filter((b) => b.active).length)} />} /> : null}
          <Tab value="orders" label="Lịch sử đơn" />
          {canDebt ? <Tab value="debt" label="Công nợ" /> : null}
          {si ? <Tab value="prices" label="Bảng giá" /> : null}
        </TabList>
        <HStack gap={2}>
          {canDebt && can("debt.write") && owes && !anon ? <Button label="Thu tiền" size="sm" icon={<Icon icon={HandCoins} />} onClick={() => full("debt")} /> : null}
          {si && can("b2b.write") ? <Button label="Tạo đơn" size="sm" icon={<Icon icon={ShoppingCart} />} onClick={() => navigate(`/b2b-orders/moi?customerId=${id}`)} /> : null}
          <Button label="Mở hồ sơ đầy đủ" size="sm" variant="ghost" icon={<Icon icon={Maximize2} />} onClick={() => full()} />
        </HStack>
      </HStack>

      {tab === "info" ? (
        si ? (
          <MetadataList columns={4} label={{ position: "top" }}>
            <MetadataListItem label="Mã số thuế">{c.taxCode ?? "—"}</MetadataListItem>
            {canDebt ? <MetadataListItem label="Hạn mức chung">{`${vnd(c.creditLimit ?? 0)} · ${c.paymentTermsDays ?? 0} ngày`}</MetadataListItem> : null}
            <MetadataListItem label="Bảng giá">{c.groupName ?? "—"}</MetadataListItem>
            <MetadataListItem label="Phụ trách">{c.ownerName ?? "—"}</MetadataListItem>
            <MetadataListItem label="Số điện thoại">{c.phone ?? "—"}</MetadataListItem>
            <MetadataListItem label="Email">{c.email ?? "—"}</MetadataListItem>
            <MetadataListItem label="Địa chỉ xuất hoá đơn">{c.billingAddress ?? "—"}</MetadataListItem>
            <MetadataListItem label="Tổng bán">{`${vnd(c.spend ?? 0)} · ${c.ordersCount ?? 0} đơn`}</MetadataListItem>
          </MetadataList>
        ) : (
          <MetadataList columns={4} label={{ position: "top" }}>
            <MetadataListItem label="Số điện thoại">{anon ? "Đã ẩn" : c.phone ?? "—"}</MetadataListItem>
            <MetadataListItem label="Email">{anon ? "Đã ẩn" : c.email ?? "—"}</MetadataListItem>
            <MetadataListItem label="Nhóm khách">{c.groupName ?? "—"}</MetadataListItem>
            <MetadataListItem label="Phụ trách">{c.ownerName ?? "—"}</MetadataListItem>
            <MetadataListItem label="Khu vực">{c.area ?? "—"}</MetadataListItem>
            <MetadataListItem label="Địa chỉ">{anon ? "Đã ẩn" : x.address ?? "—"}</MetadataListItem>
            <MetadataListItem label="Tổng bán">{`${vnd(c.spend ?? x.spend ?? 0)} · ${c.ordersCount ?? 0} đơn`}</MetadataListItem>
            <MetadataListItem label="Điểm tích luỹ">{(c.points ?? 0).toLocaleString("vi-VN")}</MetadataListItem>
          </MetadataList>
        )
      ) : null}

      {tab === "branches" && si ? (
        branches.length === 0 ? <EmptyState isCompact title="Chưa có chi nhánh giao" description={`Khách sỉ cần ít nhất 1 chi nhánh (mã ${c.code}-CN01) để tạo đơn.`} /> : (
          <Table<any> data={branches} idKey="id" density="compact" columns={[
            { key: "code", header: "Mã chi nhánh", renderCell: (b: any) => <HStack gap={2}><Text weight="medium">{b.code ?? "—"}</Text>{b.isDefault ? <Badge label="Mặc định" variant="info" /> : null}{!b.active ? <Badge label="Ngừng" variant="warning" /> : null}</HStack> },
            { key: "label", header: "Tên / người nhận", renderCell: (b: any) => { const ct = c.contacts?.find((k: any) => k.id === b.receiverContactId); return <VStack gap={0}><Text>{b.label}</Text><Text type="supporting">{ct ? `${ct.name}${ct.phone ? ` · ${ct.phone}` : ""}` : "Chưa có người nhận"}</Text></VStack>; } },
            { key: "address", header: "Địa chỉ giao" },
          ]} />
        )
      ) : null}

      {tab === "orders" ? (
        si && hist.loading ? <LoadingRows rows={3} /> : orders.length === 0 ? <EmptyState isCompact title="Chưa có đơn" description="Đơn đầu tiên của khách sẽ hiện ở đây." /> : (
          <Table<any> data={orders.slice(0, 10)} idKey="id" density="compact" columns={[
            { key: "code", header: "Mã đơn", renderCell: (o: any) => <Text weight="medium">{o.code}</Text> },
            { key: "createdAt", header: "Ngày", renderCell: (o: any) => <Text>{ymd(o.createdAt)}</Text> },
            ...(si ? [{ key: "deliveryDate", header: "Giao", renderCell: (o: any) => <Text>{ymd(o.deliveryDate)}</Text> }] : []),
            { key: "total", header: si ? "Tổng (gồm GTGT)" : "Tổng tiền", align: "end" as const, renderCell: (o: any) => <Text hasTabularNumbers>{o.kind === "return" ? "-" : ""}{vnd(o.total)}</Text> },
            { key: "status", header: "Trạng thái", renderCell: (o: any) => <Badge label={o.kind === "return" ? "Trả hàng" : o.status === "completed" ? "Hoàn tất" : ORDER_STATUS[o.status] ?? o.status} variant={o.status === "completed" ? "success" : "warning"} /> },
          ]} />
        )
      ) : null}

      {tab === "debt" && canDebt ? (
        <VStack gap={3}>
          <MetadataList columns={4} label={{ position: "top" }}>
            <MetadataListItem label="Nợ hiện tại">{vnd(debt.balance ?? 0)}</MetadataListItem>
            <MetadataListItem label="Quá hạn">{debt.overdueAmount ? `${vnd(debt.overdueAmount)}${debt.oldestOverdueDays ? ` · cũ nhất ${debt.oldestOverdueDays} ngày` : ""}` : "Không có"}</MetadataListItem>
            <MetadataListItem label={si ? "Hạn mức chung" : "Hạn mức nợ"}>{c.creditLimit ? vnd(c.creditLimit) : "Chưa đặt"}</MetadataListItem>
            {si ? <MetadataListItem label="Còn được nợ">{vnd(Math.max(0, debt.available ?? 0))}</MetadataListItem> : null}
          </MetadataList>
          {si ? (
            br.loading ? <LoadingRows rows={2} /> : br.data?.branches?.length ? (
              <Table<any> density="compact" idKey="addressId" data={br.data.branches} columns={[
                { key: "code", header: "Chi nhánh", renderCell: (b: any) => <Text>{b.code} {b.label}</Text> },
                { key: "outstanding", header: "Dư nợ", align: "end", renderCell: (b: any) => <Text hasTabularNumbers>{vnd(b.outstanding)}</Text> },
              ]} />
            ) : null
          ) : (debt.invoices ?? []).length ? (
            <Table<any> data={debt.invoices} idKey="id" density="compact" columns={[
              { key: "code", header: "Hoá đơn", renderCell: (i: any) => <Text weight="medium">{i.code}</Text> },
              { key: "due", header: "Hạn", renderCell: (i: any) => <Text>{ymd(i.dueDate)}</Text> },
              { key: "os", header: "Còn nợ", align: "end", renderCell: (i: any) => i.overdueDays > 0 ? <Badge variant="error" label={`${vnd(i.outstanding)} · quá ${i.overdueDays} ngày`} /> : <Text hasTabularNumbers>{vnd(i.outstanding)}</Text> },
            ]} />
          ) : <Text type="supporting">Khách không có hoá đơn còn nợ.</Text>}
        </VStack>
      ) : null}

      {tab === "prices" && si ? (
        <VStack gap={3}>
          <Banner status="info" title={`Giá riêng ưu tiên hơn bảng giá ${c.groupName ?? "nhóm"}`} description="Mặt hàng không có giá riêng dùng bảng giá nhóm." collapsible={false} />
          {prices.loading ? <LoadingRows rows={3} /> : (prices.data ?? []).length === 0 ? <EmptyState isCompact title="Chưa có giá riêng" description="Khách dùng bảng giá theo nhóm." /> : (
            <Table<any> density="compact" idKey="id" data={prices.data ?? []} columns={[
              { key: "n", header: "Mặt hàng", renderCell: (p: any) => <Text weight="medium">{p.productName}</Text> },
              { key: "p", header: "Giá riêng", align: "end", renderCell: (p: any) => <Text hasTabularNumbers weight="semibold">{vnd(p.unitPrice)}</Text> },
              { key: "f", header: "Hiệu lực từ", renderCell: (p: any) => <Text>{ymd(p.effectiveFrom)}</Text> },
            ]} />
          )}
        </VStack>
      ) : null}
    </VStack>
  );
}
