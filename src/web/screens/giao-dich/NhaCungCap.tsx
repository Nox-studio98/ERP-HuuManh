// M10–M13 Nhà cung cấp: bảng tổng hợp (nhóm, tổng mua, lần nhập cuối, nợ, cổng), chi tiết nhiều tab, form hồ sơ đầy đủ.
import { useEffect, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Phone, Plus, Wallet, Pencil, QrCode } from "lucide-react";
import { ApiError, get, items, post, put } from "../../api";
import { usePagedList } from "../../components/list";
import { toast } from "../../components/toast";
import { useCan } from "../../store";
import { PaymentSheet } from "../b2b/DebtsOld";
import { QrImage } from "../../components/QrImage";
import { FinalizeSheet, PortalBox } from "../b2b/Suppliers";
import { FormDialog, Meta, Check as Chk, Col, dmy, FilterGroup, KV, ListScreen, Money, Note, Pick, StatusBadge, useCompact, vnd } from "./kit";
import { SkeletonDetail, SkeletonRows } from "../../components/skeleton";
import { EnterToSave } from "../../components/quick-form";

type Row = Record<string, any>;

function SupplierDetail({ s, onEdit, reload }: { s: Row; onEdit: () => void; reload: () => void }) {
  const can = useCan();
  const [t, setT] = useState("info");
  const [ov, setOv] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [pay, setPay] = useState(false);
  const [fin, setFin] = useState<any>(null);
  const [qr, setQr] = useState(false);
  const compact = useCompact();
  const [early, setEarly] = useState<any>(null);
  const canDebt = can("debt.view");
  useEffect(() => { get(`/suppliers/${s.id}/overview`).then(setOv).catch(() => {}); }, [s.id]);
  useEffect(() => {
    setData(null);
    const path = t === "products" ? `/suppliers/${s.id}/products` : t === "history" ? `/suppliers/${s.id}/history` : t === "debt" ? `/suppliers/${s.id}/bills` : t === "quality" ? `/suppliers/${s.id}/quality` : null;
    if (path) get(path, t === "debt" ? { limit: 100 } : undefined).then(setData).catch(() => setData({ error: true }));
  }, [t, s.id]);
  useEffect(() => { if (t === "debt" && canDebt) get(`/suppliers/${s.id}/early-pay-offer`, undefined, { silent: true }).then(setEarly).catch(() => {}); }, [t, s.id]); // eslint-disable-line
  const qcan = can("purchasing.approve");
  return (
    <VStack gap={3} padding={3}>
      <TabList value={t} onChange={setT} size="sm" hasDivider>
        <Tab value="info" label="Thông tin" /><Tab value="products" label="Hàng cung cấp" /><Tab value="history" label="Nhập / trả" />
        {canDebt ? <Tab value="debt" label="Công nợ" /> : null}{qcan ? <Tab value="portal" label="Cổng NCC" /> : null}{qcan ? <Tab value="quality" label="Chất lượng" /> : null}
      </TabList>
      {t === "info" ? (
        <VStack gap={3}>
          {ov ? (
            <Meta>
              <MetadataListItem label="Điện thoại">{ov.phone ?? "—"}</MetadataListItem>
              <MetadataListItem label="Người liên hệ">{ov.contactName ?? "—"}{ov.zalo ? ` · Zalo ${ov.zalo}` : ""}</MetadataListItem>
              <MetadataListItem label="Email">{ov.email ?? "—"}</MetadataListItem>
              <MetadataListItem label="Mã số thuế">{ov.taxCode ?? "—"}</MetadataListItem>
              <MetadataListItem label="Hạn thanh toán">{ov.paymentTermsDays ?? 0} ngày</MetadataListItem>
              <MetadataListItem label="Nhóm">{ov.groupName ?? "—"}</MetadataListItem>
              <MetadataListItem label="Địa chỉ">{ov.address ?? "—"}</MetadataListItem>
              {canDebt ? <MetadataListItem label="Ngân hàng">{ov.bankAccount ? `${ov.bankCode ?? ""} ${ov.bankAccount} · ${ov.bankHolder ?? ""}` : "—"}</MetadataListItem> : null}
              <MetadataListItem label="Tổng mua / số phiếu">{vnd(ov.stats.purchased)} · {ov.stats.receipts} phiếu</MetadataListItem>
              {ov.earlyPayDays ? <MetadataListItem label="Chiết khấu trả sớm">{(ov.earlyPayDiscountBp / 100).toLocaleString("vi-VN")}% nếu trả trong {ov.earlyPayDays} ngày</MetadataListItem> : null}
              {ov.note ? <MetadataListItem label="Ghi chú">{ov.note}</MetadataListItem> : null}
            </Meta>
          ) : <SkeletonDetail pairs={6} />}
          {ov?.debt?.credit > 0 ? <Banner status="info" title={`Dư có NCC ${vnd(ov.debt.credit)}`} description="Sẽ tự cấn vào hoá đơn mua kế tiếp." /> : null}
        </VStack>
      ) : t === "portal" ? <PortalBox supplier={s} /> : !data ? <SkeletonRows rows={5} height={36} /> : data.error ? <Banner status="error" title="Không tải được dữ liệu" /> : t === "products" ? (
        compact ? (
          <VStack gap={2}>
            {data.items.length === 0 ? <Text color="secondary">Chưa có hàng nào nhập từ NCC này.</Text> : data.items.map((r: Row) => (
              <VStack key={r.productId} gap={0}>
                <HStack vAlign="center" gap={2}><StackItem size="fill"><Text weight="semibold">{r.name}</Text></StackItem><Money n={r.lastCost} bold /></HStack>
                <Note>Thấp nhất {vnd(r.minCost)} · TB 30 ngày {vnd(r.avg30)}{r.quotePrice != null ? ` · báo giá ${vnd(r.quotePrice)}` : ""}{r.vsOtherPct != null ? ` · ${r.vsOtherPct > 0 ? "+" : ""}${String(r.vsOtherPct).replace(".", ",")}% so NCC khác` : ""}</Note>
              </VStack>
            ))}
          </VStack>
        ) : (
        <Table<Row> data={data.items} idKey="productId" density="compact" dividers="rows" emptyState={<Text color="secondary">Chưa có hàng nào nhập từ NCC này.</Text>} columns={[
          { key: "n", header: "Hàng", width: proportional(2, { minWidth: 130 }), renderCell: (r) => <Text weight="semibold">{r.name}</Text> },
          { key: "l", header: "Giá gần nhất", width: pixel(120), align: "end", renderCell: (r) => <Money n={r.lastCost} /> },
          { key: "m", header: "Thấp nhất", width: pixel(110), align: "end", renderCell: (r) => <Money n={r.minCost} /> },
          { key: "a", header: "TB 30 ngày", width: pixel(110), align: "end", renderCell: (r) => <Money n={r.avg30} /> },
          { key: "q", header: "Báo giá hôm nay", width: pixel(130), align: "end", renderCell: (r) => <Money n={r.quotePrice} /> },
          { key: "v", header: "So NCC khác", width: pixel(130), renderCell: (r) => r.vsOtherPct == null ? <Text color="secondary">—</Text> : <Badge variant={r.vsOtherPct > 0 ? "warning" : "success"} label={`${r.vsOtherPct > 0 ? "+" : ""}${String(r.vsOtherPct).replace(".", ",")}% vs ${r.otherSupplier}`} /> },
        ]} />
        )
      ) : t === "history" ? (
        <Table<Row> data={data.items} idKey="code" density="compact" dividers="rows" emptyState={<Text color="secondary">Chưa có phiếu nhập hoặc trả hàng.</Text>} columns={[
          { key: "k", header: "Loại", width: pixel(100), renderCell: (r) => <Badge variant={r.kind === "receipt" ? "info" : "warning"} label={r.kind === "receipt" ? "Nhập hàng" : "Trả hàng"} /> },
          { key: "c", header: "Mã", renderCell: (r) => <Text weight="semibold">{r.code}</Text> },
          { key: "d", header: "Ngày", renderCell: (r) => <Text>{dmy(r.at)}</Text> },
          { key: "s", header: "Trạng thái", renderCell: (r) => <StatusBadge s={r.status} /> },
          { key: "a", header: "Giá trị", align: "end", renderCell: (r) => <Money n={r.amount} /> },
        ]} />
      ) : t === "debt" ? (
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap">
            {can("debt.write") ? <Button label="Trả tiền" icon={<Icon icon={Wallet} />} variant="primary" size="sm" onClick={() => setPay(true)} /> : null}
            <Button label="Mã VietQR trả NCC" icon={<Icon icon={QrCode} />} variant="secondary" size="sm" onClick={() => setQr(true)} />
            {ov?.debt ? <Note>Còn nợ {vnd(ov.debt.outstanding)}{ov.debt.overdueAmount ? ` · quá hạn ${vnd(ov.debt.overdueAmount)}` : ""}</Note> : null}
          </HStack>
          {early?.enabled && early.items.length ? <Banner status="info" title={`Chiết khấu thanh toán sớm ${vnd(early.totalDiscount)}`} description={`Trả đủ trong ${early.earlyPayDays} ngày kể từ ngày hoá đơn được giảm ${(early.discountBp / 100).toLocaleString("vi-VN")}%: ${early.items.map((x: Row) => `${x.code} (hạn ${dmy(x.deadline)})`).join(", ")}.`}
            endContent={can("debt.write") ? <Button label="Ghi chiết khấu" size="sm" variant="secondary" onClick={async () => { try { const its = early.items.filter((x: Row) => x.discount > 0); if (!its.length) return; const r = await post("/debts/adjustments/bulk", { type: "discount", partnerType: "supplier", partnerId: s.id, reason: "Chiết khấu thanh toán sớm", items: its.map((x: Row) => ({ billId: x.billId, amount: x.discount })) }); toast(r.pending ? `Đã ghi chiết khấu ${its.length} hoá đơn (${r.pending} khoản chờ duyệt)` : "Đã ghi chiết khấu thanh toán", "ok"); reload(); setT("info"); } catch { /* toast */ } }} /> : undefined} /> : null}
          {compact ? (
            <VStack gap={2}>
              {items<Row>(data).length === 0 ? <Text color="secondary">Chưa có hoá đơn mua.</Text> : items<Row>(data).map((r) => (
                <VStack key={r.id} gap={0}>
                  <HStack vAlign="center" gap={2}><StackItem size="fill"><Text weight="semibold">{r.code}</Text></StackItem><Money n={r.outstanding} bold /></HStack>
                  <Note>{r.supplierRef ? `HĐ ${r.supplierRef}` : "Chưa có số HĐ"} · hạn {dmy(r.dueDate)} · tổng {vnd(r.total)}{r.isProvisional && r.status === "open" ? " · tạm tính" : ""}</Note>
                  {r.isProvisional && r.status === "open" && can("debt.write") ? <HStack><Button label="Chốt hoá đơn" size="sm" variant="secondary" onClick={() => setFin(r)} /></HStack> : null}
                </VStack>
              ))}
            </VStack>
          ) : (
            <Table<Row> data={items<Row>(data)} idKey="id" density="compact" dividers="rows" emptyState={<Text color="secondary">Chưa có hoá đơn mua.</Text>} columns={[
              { key: "c", header: "Mã", renderCell: (r) => <VStack gap={0}><Text weight="semibold">{r.code}</Text>{r.isProvisional && r.status === "open" ? <HStack gap={1}><Badge variant="warning" label="Tạm tính" />{can("debt.write") ? <Button label="Chốt hoá đơn" size="sm" variant="ghost" onClick={() => setFin(r)} /> : null}</HStack> : null}</VStack> },
              { key: "r", header: "Số HĐ NCC", renderCell: (r) => <Text>{r.supplierRef || "—"}</Text> },
              { key: "d", header: "Hạn", renderCell: (r) => <Text>{dmy(r.dueDate)}</Text> },
              { key: "t", header: "Tổng", align: "end", renderCell: (r) => <Money n={r.total} /> },
              { key: "o", header: "Còn nợ", align: "end", renderCell: (r) => <Money n={r.outstanding} bold /> },
            ]} />
          )}
        </VStack>
      ) : (
        <VStack gap={2}>
          <Meta>
            <MetadataListItem label={`Giao đúng hẹn (${data.days} ngày)`}>{data.onTime.ratePct == null ? "Chưa đủ dữ liệu" : `${String(data.onTime.ratePct).replace(".", ",")}% (${data.onTime.onTime}/${data.onTime.measured} đơn)`}</MetadataListItem>
            <MetadataListItem label="Tỉ lệ hàng trả">{data.returns.ratePct == null ? "—" : `${String(data.returns.ratePct).replace(".", ",")}% (${data.returns.count} phiếu)`}</MetadataListItem>
            <MetadataListItem label="Hao cân">{data.shrink.lossPct == null ? "—" : `${String(data.shrink.lossPct).replace(".", ",")}%`}</MetadataListItem>
            <MetadataListItem label="Biến động giá">{data.priceVolatilityPct == null ? "—" : `${String(data.priceVolatilityPct).replace(".", ",")}% giữa các lần nhập`}</MetadataListItem>
          </Meta>
          <Note>Điểm chất lượng chỉ chủ và quản lý xem, không hiện trên cổng NCC.</Note>
        </VStack>
      )}
      <HStack gap={2} wrap="wrap">{can("inventory.write") ? <Button label="Sửa thông tin" icon={<Icon icon={Pencil} />} variant="secondary" size="sm" onClick={onEdit} /> : null}</HStack>
      {pay ? <PaymentSheet partnerType="supplier" partnerId={s.id} partnerName={s.name} direction="out" onClose={() => setPay(false)} onDone={() => { setPay(false); reload(); setT("info"); }} /> : null}
      {qr ? <VietQrDialog s={s} outstanding={ov?.debt?.outstanding ?? 0} onClose={() => setQr(false)} /> : null}
      {fin ? <FinalizeSheet bill={fin} onClose={() => setFin(null)} onDone={() => { setFin(null); reload(); }} /> : null}
    </VStack>
  );
}

export default function NhaCungCap() {
  const can = useCan();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Record<string, boolean>>({ active: true, inactive: false });
  const [groupId, setGroupId] = useState("");
  const [portal, setPortal] = useState("");
  const [form, setForm] = useState<Row | "new" | null>(null);
  const [groups, setGroups] = useState<Row[]>([]);
  const st = status.active && !status.inactive ? "active" : !status.active && status.inactive ? "inactive" : "";
  const list = usePagedList<Row>("/suppliers-board", { q, status: st || undefined, groupId, portal: portal || undefined, limit: 100 }, [q, st, groupId, portal]);
  useEffect(() => { get("/supplier-groups", undefined, { silent: true }).then((r) => setGroups(items<Row>(r))).catch(() => {}); }, [form]);
  const kpi = list.extra?.kpi;
  const debtView = can("debt.view");
  const cols: Col<Row>[] = [
    { key: "name", header: "Nhà cung cấp", fill: 2, render: (r) => <VStack gap={0}><Text weight="semibold" maxLines={1}>{r.name}</Text><Note>{r.code}{r.contactName ? ` · ${r.contactName}` : ""}</Note></VStack> },
    { key: "group", header: "Nhóm", width: 120, render: (r) => <Text>{r.groupName ?? "—"}</Text> },
    { key: "phone", header: "SĐT", width: 130, render: (r) => <Text>{r.phone ?? "—"}</Text> },
    { key: "tax", header: "MST", width: 120, off: true, render: (r) => <Text>{r.taxCode ?? "—"}</Text> },
    { key: "terms", header: "Hạn trả", width: 90, align: "end", render: (r) => <Text hasTabularNumbers>{r.paymentTermsDays ?? 0} ngày</Text> },
    ...(debtView ? [
      { key: "no", header: "Cần trả", width: 130, align: "end" as const, render: (r: Row) => <Money n={r.balance} bold={(r.balance ?? 0) > 0} /> },
      { key: "qh", header: "Quá hạn", width: 130, align: "end" as const, render: (r: Row) => <Money n={r.overdueAmount} warn /> },
    ] : []),
    { key: "mua", header: "Tổng mua", width: 130, align: "end", off: true, render: (r) => <Money n={r.purchased} /> },
    { key: "last", header: "Lần nhập cuối", width: 120, off: true, render: (r) => <Text>{dmy(r.lastReceiptAt)}</Text> },
    { key: "portal", header: "Cổng", width: 110, off: true, render: (r) => <Badge variant={r.portal === "active" ? "success" : r.portal === "invited" ? "info" : "neutral"} label={r.portal === "active" ? "Hoạt động" : r.portal === "invited" ? "Đã mời" : "Chưa mời"} /> },
    { key: "tt", header: "Trạng thái", width: 120, render: (r) => <StatusBadge s={r.active ? "active" : "inactive"} /> },
  ];
  return (
    <>
      <ListScreen<Row>
        title="Nhà cung cấp" note="Hồ sơ, công nợ phải trả, lịch sử nhập/trả và cổng nhà cung cấp."
        actions={can("inventory.write") ? <Button label="Thêm NCC" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setForm("new")} /> : undefined}
        kpis={kpi ? [{ label: "Tổng phải trả NCC", value: vnd(kpi.debt) }, { label: "Quá hạn", value: vnd(kpi.overdue) }, { label: "Đến hạn trong 7 ngày", value: vnd(kpi.dueThisWeek), sub: "NCC cần trả tuần này" }] : undefined}
        filters={<>
          <FilterGroup title="Trạng thái"><Chk label="Đang giao dịch" on={status.active} onChange={(v) => setStatus((s) => ({ ...s, active: v }))} /><Chk label="Ngừng giao dịch" on={status.inactive} onChange={(v) => setStatus((s) => ({ ...s, inactive: v }))} /></FilterGroup>
          <FilterGroup title="Nhóm NCC"><Pick label="Nhóm NCC" isLabelHidden value={groupId} onChange={setGroupId} options={groups.map((g) => ({ value: String(g.id), label: g.name }))} placeholder="Tất cả nhóm" /></FilterGroup>
          <FilterGroup title="Cổng NCC"><Pick label="Cổng NCC" isLabelHidden value={portal} onChange={setPortal} placeholder="Tất cả" options={[{ value: "none", label: "Chưa mời" }, { value: "invited", label: "Đã mời" }, { value: "active", label: "Đang hoạt động" }]} /></FilterGroup>
        </>}
        searchPh="Tìm theo tên, mã, SĐT hoặc MST" search={q} onSearch={setQ}
        cols={cols} rows={list.rows} idKey="id" loading={list.loading} error={list.error} onRetry={list.reload} hasMore={list.hasMore} onMore={list.loadMore} loadingMore={list.loadingMore}
        detail={(r) => <SupplierDetail s={r} reload={list.reload} onEdit={() => setForm(r)} />}
        card={(r) => ({ title: r.name, desc: `${r.groupName ?? "Chưa phân nhóm"}${debtView ? " · cần trả " + vnd(r.balance) : ""}`, end: <HStack gap={1}>{r.phone ? <Icon icon={Phone} /> : null}<StatusBadge s={r.active ? "active" : "inactive"} /></HStack> })}
        fabLabel="+ Thêm NCC" onFab={() => setForm("new")}
        empty={{ title: "Chưa có nhà cung cấp", description: "Nhà cung cấp dùng khi nhập hàng và theo dõi công nợ phải trả.", action: can("inventory.write") ? "Thêm NCC" : undefined, onAction: () => setForm("new") }} />
      {form ? <SupplierForm s={form === "new" ? null : form} groups={groups} onClose={(c) => { setForm(null); if (c) list.reload(); }} onSavedMore={list.reload} /> : null}
    </>
  );
}

function SupplierForm({ s, groups, onClose, onSavedMore }: { s: Row | null; groups: Row[]; onClose: (changed: boolean) => void; /** "Lưu và thêm tiếp" (chỉ khi thêm mới) */ onSavedMore?: () => void }) {
  const [f, setF] = useState<Row>({ code: "", name: "", phone: "", address: "", taxCode: "", terms: 0, active: true, groupId: "", kind: "goods", contactName: "", zalo: "", email: "", bankCode: "", bankAccount: "", bankHolder: "", note: "", earlyPayDays: 0, earlyPayBp: 0 });
  const [dup, setDup] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0); // tăng sau mỗi lần "Lưu và thêm tiếp" → con trỏ về ô đầu
  useEffect(() => {
    if (!s) return;
    get(`/suppliers/${s.id}/overview`).then((o) => setF({ code: o.code ?? "", name: o.name, phone: o.phone ?? "", address: o.address ?? "", taxCode: o.taxCode ?? "", terms: o.paymentTermsDays ?? 0, active: o.active, groupId: o.groupId ? String(o.groupId) : "", kind: o.kind ?? "goods", contactName: o.contactName ?? "", zalo: o.zalo ?? "", email: o.email ?? "", bankCode: o.bankCode ?? "", bankAccount: o.bankAccount ?? "", bankHolder: o.bankHolder ?? "", note: o.note ?? "", earlyPayDays: o.earlyPayDays ?? 0, earlyPayBp: o.earlyPayDiscountBp ?? 0 })).catch(() => {});
  }, [s?.id]); // eslint-disable-line
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const save = async (allowDuplicate = false, more = false) => {
    if (busy || !f.name.trim()) return;
    setBusy(true); setErr(null); setDup(null);
    const n = (v: string) => (v.trim() ? v.trim() : null);
    const body = { name: f.name.trim(), phone: n(f.phone), address: n(f.address), taxCode: n(f.taxCode), paymentTermsDays: Math.max(0, Math.round(f.terms)), active: f.active, groupId: f.groupId ? Number(f.groupId) : null, kind: f.kind,
      contactName: n(f.contactName), zalo: n(f.zalo), email: n(f.email), bankCode: n(f.bankCode), bankAccount: n(f.bankAccount), bankHolder: n(f.bankHolder), note: n(f.note),
      earlyPayDays: f.earlyPayDays > 0 ? f.earlyPayDays : null, earlyPayDiscountBp: f.earlyPayBp > 0 ? f.earlyPayBp : null, ...(!s && f.code.trim() ? { code: f.code.trim() } : {}), ...(allowDuplicate ? { allowDuplicate: true } : {}) };
    try {
      if (s) await put(`/suppliers/${s.id}`, body); else await post("/suppliers", body);
      toast(s ? "Đã cập nhật nhà cung cấp" : `Đã thêm nhà cung cấp “${body.name}”`, "ok");
      if (more && !s) {
        // giữ nhóm, loại, hạn thanh toán, chiết khấu trả sớm; xoá thông tin riêng của từng NCC
        setF((x) => ({ ...x, code: "", name: "", phone: "", address: "", taxCode: "", contactName: "", zalo: "", email: "", bankCode: "", bankAccount: "", bankHolder: "", note: "" }));
        setRound((n) => n + 1); onSavedMore?.();
      } else onClose(true);
    } catch (e) {
      if (e instanceof ApiError && e.code === "duplicate_supplier_contact") setDup((e.details as any)?.duplicates?.map((d: Row) => `${d.name} (${d.field === "phone" ? "SĐT" : "MST"})`).join(", ") ?? e.message);
      else setErr(e instanceof ApiError ? e.message : "Lỗi không xác định");
    } finally { setBusy(false); }
  };
  return (
    <FormDialog onClose={() => onClose(false)} width={640} title={s ? `Sửa ${s.name}` : "Thêm nhà cung cấp"} actions={<><Button label="Đóng" variant="secondary" onClick={() => onClose(false)} />{!s && onSavedMore ? <Button label="Lưu và thêm tiếp" variant="secondary" isDisabled={busy || !f.name.trim()} onClick={() => void save(false, true)} /> : null}<Button label="Lưu nhà cung cấp" variant="primary" isLoading={busy} isDisabled={!f.name.trim()} onClick={() => void save()} /></>}>
      <EnterToSave onEnter={() => void save()} focusKey={round} className="contents">
        {err ? <Banner status="error" title="Chưa lưu được" description={err} /> : null}
        {dup ? <Banner status="warning" title="Có thể đã tồn tại nhà cung cấp này" description={`Trùng với: ${dup}`} endContent={<Button label="Vẫn lưu" size="sm" variant="secondary" onClick={() => void save(true)} />} /> : null}
        <HStack gap={2} wrap="wrap">
          <TextInput label="Mã nhà cung cấp" value={f.code} onChange={(v) => set("code", v.slice(0, 30))} isReadOnly={!!s} placeholder={s ? undefined : "Tự sinh nếu để trống"} />
          <StackItem size="fill"><TextInput label="Tên nhà cung cấp" value={f.name} onChange={(v) => set("name", v)} isRequired /></StackItem>
        </HStack>
        <HStack gap={2} wrap="wrap"><TextInput label="Số điện thoại" value={f.phone} onChange={(v) => set("phone", v)} /><TextInput label="Mã số thuế" value={f.taxCode} onChange={(v) => set("taxCode", v)} /></HStack>
        <HStack gap={2} wrap="wrap"><TextInput label="Người liên hệ" value={f.contactName} onChange={(v) => set("contactName", v)} /><TextInput label="Zalo" value={f.zalo} onChange={(v) => set("zalo", v)} /></HStack>
        <TextInput label="Email" value={f.email} onChange={(v) => set("email", v)} />
        <TextInput label="Địa chỉ" value={f.address} onChange={(v) => set("address", v)} />
        <HStack gap={2} wrap="wrap">
          <Pick label="Nhóm" value={f.groupId} onChange={(v) => set("groupId", v)} options={groups.map((g) => ({ value: String(g.id), label: g.name }))} placeholder="Chưa phân nhóm" />
          <Pick label="Loại" value={f.kind} onChange={(v) => set("kind", v || "goods")} options={[{ value: "goods", label: "Cung cấp hàng" }, { value: "service", label: "Dịch vụ" }]} />
        </HStack>
        <NumberInput label="Hạn thanh toán (ngày)" isIntegerOnly min={0} value={f.terms} onChange={(v) => set("terms", v)} />
        <HStack gap={2} wrap="wrap">
          <NumberInput label="Chiết khấu trả sớm: trong (ngày)" isIntegerOnly min={0} value={f.earlyPayDays} onChange={(v) => set("earlyPayDays", v)} />
          <NumberInput label="Mức chiết khấu (‱: 200 = 2%)" isIntegerOnly min={0} max={10000} value={f.earlyPayBp} onChange={(v) => set("earlyPayBp", v)} />
        </HStack>
        <HStack gap={2} wrap="wrap"><TextInput label="Mã ngân hàng (BIN 6 số hoặc tên ngắn)" value={f.bankCode} onChange={(v) => set("bankCode", v)} /><TextInput label="Số tài khoản" value={f.bankAccount} onChange={(v) => set("bankAccount", v)} /></HStack>
        <TextInput label="Chủ tài khoản" value={f.bankHolder} onChange={(v) => set("bankHolder", v)} />
        <TextArea label="Ghi chú" value={f.note} onChange={(v) => set("note", v)} rows={2} />
        {s ? <Switch label="Đang giao dịch" value={f.active} onChange={(v) => set("active", v)} size="sm" /> : null}
      </EnterToSave>
    </FormDialog>
  );
}

function VietQrDialog({ s, outstanding, onClose }: { s: Row; outstanding: number; onClose: () => void }) {
  const [amount, setAmount] = useState(Math.max(outstanding, 0));
  const [content, setContent] = useState(`TT ${s.code}`.slice(0, 25));
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null);
    const t = setTimeout(() => { get(`/suppliers/${s.id}/vietqr`, { amount, content }, { silent: true }).then(setData).catch((e) => { setData(null); setErr(e instanceof ApiError ? e.message : "Không tạo được mã QR"); }); }, 300);
    return () => clearTimeout(t);
  }, [amount, content, s.id]);
  return (
    <Dialog isOpen onOpenChange={(o) => { if (!o) onClose(); }} width={420} purpose="info">
      <DialogHeader title={`VietQR trả ${s.name}`} subtitle="Quét bằng ứng dụng ngân hàng để chuyển khoản" onOpenChange={(o) => { if (!o) onClose(); }} />
      <VStack gap={3} padding={4} hAlign="center">
        {err ? <Banner status="warning" title={err} description="Cập nhật ngân hàng của NCC ở Sửa thông tin." /> : data ? <QrImage value={data.payload} size={240} label={`Mã VietQR trả ${s.name}`} /> : <Note>Đang tạo mã…</Note>}
        {data ? <Text size="sm" color="secondary">{data.accountHolder ?? ""} · {data.accountNo}</Text> : null}
        <NumberInput label="Số tiền" isIntegerOnly min={0} value={amount} formatValue={(v) => v.toLocaleString("vi-VN")} onChange={setAmount} units="₫" />
        <TextInput label="Nội dung chuyển khoản" value={content} onChange={(v) => setContent(v.slice(0, 25))} />
        <Button label="Đóng" variant="secondary" onClick={onClose} />
      </VStack>
    </Dialog>
  );
}
