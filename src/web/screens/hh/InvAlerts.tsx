// Kho: tab Cảnh báo, Truy vết lô, cách ly / bỏ cách ly lô (dựng bằng Astryx).
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Card } from "@astryxdesign/core/Card";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Table, pixel, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { Icon } from "@astryxdesign/core/Icon";
import { CheckCircle2, ScanSearch } from "lucide-react";
import { ApiError, get, post } from "../../api";
import { toast } from "../../components/toast";
import { fmtDate, fmtDateTime, qtyText } from "../../format";
import { useCan } from "../../store";
import { useUnitMap } from "../../units";
import { Dot, Modal, Num, Stat, StatRow, useNarrow } from "./kit";
import { ScanField } from "./ScanField";

const remain = (l: any) => l.qtyOnHandMilli ?? l.onHandMilli ?? l.remainingMilli ?? l.availableMilli;
const pname = (x: any) => x.productName ?? x.name ?? `#${x.productId}`;

type Sec = "low" | "soon" | "exp" | "quar";

/** Danh sách cảnh báo: bảng ở máy tính, danh sách ở điện thoại. */
function AlertTable({ rows, kind, bu }: { rows: any[]; kind: Sec; bu: (x: any) => string | undefined }) {
  const narrow = useNarrow();
  if (!rows.length) return <Text type="supporting">{kind === "low" ? "Không có mặt hàng dưới mức tồn tối thiểu." : "Không có lô nào."}</Text>;
  if (narrow) {
    return (
      <List hasDividers>
        {rows.map((x) => kind === "low"
          ? <ListItem key={x.productId ?? x.id} label={pname(x)} description={`Tối thiểu ${qtyText(x.minStockMilli, bu(x))}`} endContent={<Text weight="semibold">{qtyText(x.onHandMilli, bu(x))}</Text>} />
          : <ListItem key={x.id} label={pname(x)} description={`Lô ${x.lotCode}`}
            endContent={<VStack gap={0.5} hAlign="end"><Text weight="semibold">{qtyText(remain(x), bu(x))}</Text>{kind === "quar" ? <Dot variant="error" label={x.quarantineReason ?? "Cách ly"} /> : <Dot variant={kind === "exp" ? "error" : "warning"} label={fmtDate(x.expiresAt)} />}</VStack>} />)}
      </List>
    );
  }
  const cols: TableColumn<any>[] = kind === "low"
    ? [
      { key: "n", header: "Hàng", width: proportional(3, { minWidth: 180 }), renderCell: (x) => pname(x) },
      { key: "a", header: "Tồn", align: "end", width: pixel(120), renderCell: (x) => <Text weight="semibold">{qtyText(x.onHandMilli, bu(x))}</Text> },
      { key: "m", header: "Tối thiểu", align: "end", width: pixel(120), renderCell: (x) => qtyText(x.minStockMilli, bu(x)) },
    ]
    : [
      { key: "n", header: "Hàng", width: proportional(3, { minWidth: 150 }), renderCell: (x) => pname(x) },
      { key: "l", header: "Lô", width: pixel(125), renderCell: (x) => x.lotCode },
      { key: "e", header: kind === "quar" ? "Lý do" : "HSD", width: pixel(130), renderCell: (x) => (kind === "quar" ? <Dot variant="error" label={x.quarantineReason ?? "Cách ly"} /> : <Dot variant={kind === "exp" ? "error" : "warning"} label={fmtDate(x.expiresAt)} />) },
      { key: "q", header: "Còn", align: "end", width: pixel(110), renderCell: (x) => qtyText(remain(x), bu(x)) },
    ];
  return <Table<any> data={rows} idKey={kind === "low" ? "productId" : "id"} columns={cols} density="compact" hasHover />;
}

/** Tab Cảnh báo: tồn thấp, sắp hết hạn, hết hạn, cách ly + thông báo chưa đọc. */
export function Alerts({ onGoDocs, onWaste }: { onGoDocs: () => void; onWaste: () => void }) {
  const can = useCan();
  const pmap = useUnitMap();
  const [d, setD] = useState<any>(null), [notes, setNotes] = useState<any[]>([]), [err, setErr] = useState(false), [rev, setRev] = useState(0);
  const [sec, setSec] = useState<Sec | null>(null);
  useEffect(() => {
    setErr(false);
    get("/stock/alerts", undefined, { silent: true }).then(setD).catch(() => setErr(true));
    get("/notifications", { unread: 1 }, { silent: true }).then((r: any) => setNotes(r?.items ?? [])).catch(() => setNotes([]));
  }, [rev]);
  const bu = (x: any) => pmap?.get(x.productId ?? x.id)?.baseUnit ?? x.baseUnit;
  if (err) return <Banner status="error" title="Không tải được cảnh báo kho" endContent={<Button size="sm" label="Thử lại" onClick={() => setRev((x) => x + 1)} />} container="section" collapsible={false} />;
  if (!d) return <VStack gap={2}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={52} index={i} />)}</VStack>;
  const low = d.lowStock ?? [], soon = d.expiringSoon ?? [], exp = d.expired ?? [], quar = d.quarantined ?? [];
  const total = low.length + soon.length + exp.length + quar.length;
  const toggle = (k: Sec) => setSec((s) => (s === k ? null : k));
  const blocks: [Sec, string, any[]][] = [["low", "Tồn thấp", low], ["soon", "Sắp hết hạn (≤ 2 ngày)", soon], ["exp", "Đã hết hạn", exp], ["quar", "Đang cách ly (lô hỏng)", quar]];
  return (
    <VStack gap={4}>
      {notes.map((n) => (
        <Banner key={n.id} status={n.kind === "so_filled" ? "info" : "error"} title={n.title} description={n.body} container="section" collapsible={false}
          endContent={<Button size="sm" label="Đã xem" onClick={async () => { try { await post(`/notifications/${n.id}/read`, {}, { silent: true }); setRev((x) => x + 1); } catch { /* bỏ qua */ } }} />} />
      ))}
      <StatRow>
        <Stat label="Sắp hết hàng" value={String(low.length)} tone={low.length ? "warning" : "neutral"} onClick={() => toggle("low")} isActive={sec === "low"} />
        <Stat label="Sắp hết hạn (≤2 ngày)" value={String(soon.length)} tone={soon.length ? "warning" : "neutral"} onClick={() => toggle("soon")} isActive={sec === "soon"} />
        <Stat label="Đã hết hạn" value={String(exp.length)} tone={exp.length ? "error" : "neutral"} onClick={() => toggle("exp")} isActive={sec === "exp"} />
        <Stat label="Đang cách ly" value={String(quar.length)} tone={quar.length ? "error" : "neutral"} onClick={() => toggle("quar")} isActive={sec === "quar"} />
      </StatRow>
      {exp.length > 0 ? <Banner status="error" title={`Có ${exp.length} lô đã hết hạn`} description="Chỉ được xuất bằng phiếu huỷ hàng." endContent={can("inventory.write") ? <Button size="sm" label="Lập phiếu huỷ" onClick={onWaste} /> : undefined} container="section" collapsible={false} /> : null}
      {total === 0 ? (
        <EmptyState title="Kho đang ổn: không có cảnh báo" description="Tồn thấp, lô sắp hết hạn, hết hạn hoặc cách ly sẽ hiện ở đây." icon={<Icon icon={CheckCircle2} size="lg" />}
          actions={<Button label="Xem chứng từ kho" onClick={onGoDocs} />} />
      ) : (
        <Grid columns={{ minWidth: 540 }} gap={5}>
          {blocks.filter(([k]) => !sec || sec === k).map(([k, title, rows]) => (
            <VStack key={k} gap={2}>
              <Heading level={4}>{`${title} (${rows.length})`}</Heading>
              <AlertTable rows={rows} kind={k} bu={bu} />
            </VStack>
          ))}
        </Grid>
      )}
    </VStack>
  );
}

/** Cách ly lô hỏng (B-03): lô ngừng bán, phần giữ cho đơn chuyển sang lô khác theo FEFO. */
export function QuarantineButton({ lot, onDone }: { lot: any; onDone: () => void }) {
  const can = useCan();
  const [open, setOpen] = useState(false), [rel, setRel] = useState(false), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  if (!can("inventory.write")) return null;
  const submit = async (kind: "q" | "r") => {
    setBusy(true);
    try {
      if (kind === "q") {
        const r: any = await post(`/lots/${lot.id}/quarantine`, { reason: reason.trim() }, { silent: true });
        const short = r?.shortOrders?.length ?? 0;
        toast(short ? `Đã cách ly lô. ${short} đơn thiếu hàng: đã báo quản lý` : "Đã cách ly lô, phần giữ cho đơn đã chuyển sang lô khác", short ? "error" : "ok");
      } else {
        await post(`/lots/${lot.id}/release-quarantine`, { reason: reason.trim() }, { silent: true });
        toast("Đã bỏ cách ly", "ok");
      }
      setOpen(false); setRel(false); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thực hiện được", "error"); } finally { setBusy(false); }
  };
  if (lot.status === "quarantine") {
    return can("inventory.approve") ? (<>
      <Button label="Bỏ cách ly" onClick={() => setRel(true)} />
      {rel ? <Modal onClose={() => setRel(false)} width={480} title={`Bỏ cách ly lô ${lot.lotCode}`}
        footer={<><Button label="Bỏ qua" onClick={() => setRel(false)} /><Button variant="primary" label="Bỏ cách ly" isLoading={busy} isDisabled={reason.trim().length < 3} onClick={() => submit("r")} /></>}>
        <TextInput label="Lý do bỏ cách ly (bắt buộc)" value={reason} onChange={setReason} placeholder="vd: kiểm tra lại, hàng vẫn tốt" />
      </Modal> : null}
    </>) : <Dot variant="error" label="Đang cách ly" />;
  }
  if (lot.status !== "active") return null;
  return (<>
    <Button label="Đánh dấu lô hỏng" onClick={() => setOpen(true)} />
    {open ? <Modal onClose={() => setOpen(false)} width={520} title={`Cách ly lô ${lot.lotCode}`}
      footer={<><Button label="Bỏ qua" onClick={() => setOpen(false)} /><Button variant="destructive" label="Cách ly lô" isLoading={busy} isDisabled={reason.trim().length < 3} onClick={() => submit("q")} /></>}>
      <Banner status="warning" title="Lô sẽ ngừng bán ngay" description="Phần đã giữ cho đơn B2B/online được chuyển sang lô tốt khác theo hạn dùng; phần không thay được sẽ nhả và báo quản lý. Sau đó có thể lập phiếu huỷ hàng cho lô này." container="section" collapsible={false} />
      <TextInput label="Lý do (bắt buộc)" value={reason} onChange={setReason} placeholder="vd: dập nát, thối" />
    </Modal> : null}
  </>);
}

const MOVE: Record<string, string> = { receipt: "Nhập kho", sale: "Bán", return: "Trả hàng", waste: "Huỷ hàng", adjust: "Điều chỉnh", transfer_in: "Nhận chuyển kho", transfer_out: "Xuất chuyển kho" };

/** Truy vết lô: nhập từ NCC nào, bán cho đơn nào, biến động kho. */
export function Trace({ initial = "" }: { initial?: string }) {
  const narrow = useNarrow();
  const pmap = useUnitMap();
  const [code, setCode] = useState(initial);
  const [d, setD] = useState<any>(null), [state, setState] = useState<"idle" | "loading" | "ok" | "none">(initial ? "loading" : "idle"), [rev, setRev] = useState(0);
  useEffect(() => {
    if (!code) { setState("idle"); setD(null); return; }
    setState("loading");
    get(`/stock/lots/${encodeURIComponent(code)}/trace`, undefined, { silent: true }).then((r) => { setD(r); setState("ok"); }).catch(() => { setD(null); setState("none"); });
  }, [code, rev]);
  const bu = d ? pmap?.get(d.lot?.productId)?.baseUnit : undefined;
  const moves: any[] = d?.moves ?? [], orders: any[] = d?.orders ?? [];
  return (
    <Grid columns={{ minWidth: 380, max: 2 }} gap={5}>
      <VStack gap={3}>
        <Heading level={4}>Truy vết lô hàng</Heading>
        <ScanField label="Mã lô hoặc mã vạch" placeholder="vd: HML00000012" onCode={setCode} />
        <Text type="supporting">Quét hoặc nhập mã lô để xem lô nhập từ nhà cung cấp nào, đã bán cho đơn nào và các biến động kho.</Text>
      </VStack>
      <VStack gap={4}>
        {state === "idle" ? <EmptyState isCompact title="Chưa chọn lô" description="Nhập mã lô ở khung bên cạnh." icon={<Icon icon={ScanSearch} size="lg" />} />
          : state === "loading" ? <Skeleton height={180} index={0} />
          : state === "none" ? <EmptyState title="Không tìm thấy lô" description="Kiểm tra lại mã lô (dạng HML…)." />
          : d ? (<>
            <Card padding={4}>
              <VStack gap={3}>
                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap"><Heading level={3}>{`Lô ${d.lot.lotCode} · ${d.lot.productName}`}</Heading><QuarantineButton lot={d.lot} onDone={() => setRev((x) => x + 1)} /></HStack>
                {d.lot.status === "quarantine" ? <Banner status="error" title={`Lô đang cách ly${d.lot.quarantineReason ? `: ${d.lot.quarantineReason}` : ""}`} description="Không bán, không giữ cho đơn." container="section" collapsible={false} /> : null}
                <MetadataList columns={narrow ? 1 : 2} label={{ position: "top" }}>
                  <MetadataListItem label="Nhập">{qtyText(d.lot.qtyInMilli, bu)}</MetadataListItem>
                  <MetadataListItem label="Còn lại">{qtyText(d.lot.qtyOnHandMilli, bu)}</MetadataListItem>
                  <MetadataListItem label="Hạn dùng">{d.lot.expiresAt ? fmtDate(d.lot.expiresAt) : "—"}{d.lot.expired ? " (đã hết hạn)" : ""}</MetadataListItem>
                  <MetadataListItem label="Nhà cung cấp">{d.receipt?.supplierName ?? "—"}</MetadataListItem>
                  <MetadataListItem label="Phiếu nhập">{d.receipt ? `${d.receipt.code} · ${fmtDateTime(d.receipt.postedAt)}${d.receipt.supplierRef ? ` · CT ${d.receipt.supplierRef}` : ""}` : "—"}</MetadataListItem>
                </MetadataList>
              </VStack>
            </Card>
            <VStack gap={2}><Heading level={4}>Đơn đã bán từ lô này</Heading>
              {orders.length ? <Table<any> data={orders.map((o, i) => ({ ...o, _k: `${o.id}-${i}` }))} idKey="_k" density="compact" columns={[
                { key: "c", header: "Đơn", width: proportional(2, { minWidth: 120 }), renderCell: (x) => <Text weight="semibold">{x.code}</Text> },
                { key: "t", header: "Thời gian", width: pixel(150), renderCell: (x) => fmtDateTime(x.createdAt) },
                { key: "q", header: "Lượng", align: "end", width: pixel(100), renderCell: (x) => qtyText(x.qtyMilli, bu) },
              ]} /> : <Text type="supporting">Chưa bán đơn nào từ lô này.</Text>}
            </VStack>
            <VStack gap={2}><Heading level={4}>Biến động kho</Heading>
              <Table<any> data={moves} idKey="id" density="compact" columns={[
                { key: "t", header: "Thời gian", width: pixel(150), renderCell: (x) => fmtDateTime(x.at) },
                { key: "m", header: "Loại", width: proportional(2, { minWidth: 120 }), renderCell: (x) => MOVE[x.moveType] ?? x.moveType },
                { key: "q", header: "Số lượng", align: "end", width: pixel(110), renderCell: (x) => <Num tone={x.qtyDeltaMilli < 0 ? "red" : "green"}>{`${x.qtyDeltaMilli > 0 ? "+" : ""}${qtyText(x.qtyDeltaMilli, bu)}`}</Num> },
              ]} />
            </VStack>
          </>) : null}
      </VStack>
    </Grid>
  );
}
