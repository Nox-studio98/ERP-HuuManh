import { useEffect, useState, type ComponentType } from "react";
import { get } from "../../../api";
import { Button, Select, useAsync } from "../../../components/ui";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Text } from "@astryxdesign/core/Text";
import { Button as AButton } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Trang, VStack, HStack } from "../../donsi/kit";
import { ImageUp, MessageSquareText, FileSpreadsheet } from "lucide-react";
import { money, todayVN } from "../../../format";
import { setQuery } from "../../../router";
import { CustomerSelect, type CustomerLite } from "../kit";
import ChatMode from "./ChatMode";
import NamingTab from "./NamingTab";
import SheetMode from "./SheetMode";
import BatchesTab from "./BatchesTab";
import ColumnMapTab from "./ColumnMapTab";
import ImageMode from "./ImageMode";
import "./bulk.css";

/**
 * Màn "Nhập đơn hàng loạt" (route /b2b-orders/bulk, mở từ nút "Nhập hàng loạt" ở màn Đơn sỉ).
 * Khung: 4 thẻ (Nhập đơn · Quy chuẩn tên gọi · Mẫu bảng khách · Lô đã nhập) + thanh bước + thanh dưới dính đáy.
 *
 * Mỗi nguồn là một component trong SOURCES:
 *   - nguồn nhận `SourceProps`: khách đã chọn, ngày giao, địa chỉ mặc định, `setBar` (thanh dưới dính đáy: số dòng,
 *     tạm tính, còn xử lý, nút Tạo đơn), `setStep` (thanh bước: 3 bước, riêng Ảnh bảng 4 bước) và `openBatch`
 *     (sang thẻ "Lô đã nhập" mở đúng lô). Nguồn tự tạo đơn khi `bar.onCreate` được bấm.
 *   - nguồn: Ảnh bảng (ImageMode, AI đọc ảnh rồi dùng màn duyệt của Dán từ Excel), Tin nhắn Zalo, Dán từ Excel.
 *   - URL `?tab=batches&open=<mã lô>` mở thẳng thẻ Lô đã nhập với lô đó.
 */

/** Thanh dưới dính đáy: nguồn đang mở báo lên qua `setBar` (null = ẩn). */
export interface BulkBar {
  /** Số dòng hàng sẽ vào đơn. */
  rows: number;
  /** Tạm tính (VND). */
  subtotal: number;
  /** Số dòng còn phải xử lý — còn > 0 thì nút Tạo đơn bị khoá. */
  pending: number;
  busy?: boolean;
  createLabel?: string;
  onCreate: () => void;
}

/** Số bước trên thanh bước: nguồn ảnh có 4 bước, các nguồn khác 3. */
export type Step = 1 | 2 | 3 | 4;

export interface SourceProps {
  customerId: number;
  /** Hồ sơ khách đầy đủ (GET /customers/:id: có addresses, customerGroupId, debt…). */
  customer: any;
  /** YYYY-MM-DD */
  deliveryDate: string;
  /** Địa chỉ giao đang chọn ở khung (mặc định của khách). Nguồn nhiều chi nhánh tự ghép cột ↔ địa chỉ nên bỏ qua. */
  addressId: string;
  setBar: (b: BulkBar | null) => void;
  setStep: (s: Step) => void;
  /** Chuyển sang thẻ "Lô đã nhập" và mở đúng lô (sau khi tạo lô, hoặc từ cảnh báo trùng lô). */
  openBatch?: (id: string) => void;
}

type SourceId = "image" | "chat" | "sheet";
const SOURCES: { id: SourceId; label: string; hint: string; icon: typeof ImageUp; el: ComponentType<SourceProps> }[] = [
  { id: "image", label: "Ảnh bảng", hint: "AI đọc ảnh chụp bảng đặt hàng, giấy viết tay", icon: ImageUp, el: ImageMode },
  { id: "chat", label: "Tin nhắn Zalo", hint: "Dán nguyên tin khách nhắn", icon: MessageSquareText, el: ChatMode },
  { id: "sheet", label: "Dán từ Excel", hint: "Một dòng một hàng, một cột một chi nhánh", icon: FileSpreadsheet, el: SheetMode },
];

type TabId = "entry" | "naming" | "templates" | "batches";
const STEPS: Record<SourceId, string[]> = {
  chat: ["Dán tin nhắn", "Duyệt dòng", "Tạo đơn"],
  sheet: ["Dán bảng", "Duyệt hàng", "Tạo lô đơn"],
  image: ["Tải ảnh", "Chỉnh vạch & đọc", "Duyệt dòng", "Tạo đơn"],
};

export default function BulkImport() {
  const [tab, setTabState] = useState<TabId>(() => {
    const p = new URLSearchParams(location.search).get("tab");
    return p === "naming" || p === "templates" || p === "batches" ? p : "entry";
  });
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(location.search).get("open"));
  const [allBatches, setAllBatches] = useState(false);
  const setTab = (t: TabId) => { setTabState(t); setOpenId(null); setQuery({ tab: t === "entry" ? undefined : t, open: undefined }); };
  /** Sau khi tạo lô (hoặc từ cảnh báo trùng lô): sang thẻ "Lô đã nhập" và mở đúng lô. */
  const openBatch = (id: string) => { setTabState("batches"); setOpenId(id); setAllBatches(false); setQuery({ tab: "batches", open: id }); };

  const [customer, setCustomer] = useState<any>(null);
  const [date, setDate] = useState(todayVN(1));
  const [source, setSource] = useState<SourceId>("chat");
  const [addr, setAddr] = useState("");
  const [bar, setBar] = useState<BulkBar | null>(null);
  const [step, setStep] = useState<Step>(1);

  const summary = useAsync(() => get("/bulk-import/summary", undefined, { silent: true }).catch(() => null), []);
  const unmatched = summary.data?.unmatched ?? 0;

  const pickCustomer = async (c: CustomerLite | null) => {
    setBar(null); setStep(1); setAddr("");
    if (!c) { setCustomer(null); return; }
    try { setCustomer(await get(`/customers/${c.id}`)); } catch { setCustomer(null); }
  };
  useEffect(() => { setBar(null); setStep(1); }, [source, tab]);
  // Vào từ màn tạo đơn: điền sẵn khách, ngày giao, nguồn (?customerId=&date=&src=chat|image|sheet)
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const d = q.get("date"); if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setDate(d);
    const sr = q.get("src"); if (sr && SOURCES.some((x) => x.id === sr)) setSource(sr as SourceId);
    const cid = Number(q.get("customerId")); if (cid) pickCustomer({ id: cid, name: "" });
  }, []); // eslint-disable-line

  const addrs = (customer?.addresses ?? []).filter((a: any) => a.active);
  const addrId = addr || String(addrs.find((a: any) => a.isDefault)?.id ?? addrs[0]?.id ?? "");
  const Src = SOURCES.find((s) => s.id === source)!.el;
  const weekday = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + "T00:00:00+07:00").toLocaleDateString("vi-VN", { weekday: "long", timeZone: "Asia/Ho_Chi_Minh" }) : "";

  const tabs: { id: TabId; label: string; badge?: number }[] = [
    { id: "entry", label: "Nhập đơn" },
    { id: "naming", label: "Quy chuẩn tên gọi", badge: unmatched },
    { id: "templates", label: "Mẫu bảng khách" },
    { id: "batches", label: "Lô đã nhập" },
  ];

  return (
    <Trang title="Nhập đơn hàng loạt" hint="Dán tin nhắn Zalo, bảng Excel hoặc tải ảnh bảng của khách, hệ thống đọc thành các dòng đơn; chỉ xử lý những dòng chưa chắc rồi tạo đơn."
      actions={<AButton label="Đơn sỉ" variant="ghost" href="/b2b-orders" />}
      footer={bar && tab === "entry" ? (
            <div className="bk-bar" role="region" aria-label="Tóm tắt đơn">
              <div className="kv"><span>Dòng</span><b>{bar.rows}</b></div>
              <div className="kv"><span>Tạm tính</span><b>{money(bar.subtotal)}</b></div>
              <div className="kv"><span>Còn xử lý</span><b className={bar.pending ? "warn" : undefined}>{bar.pending ? `${bar.pending} dòng` : "Xong"}</b></div>
              <span className="grow" />
              <Button size="lg" loading={bar.busy} disabled={bar.pending > 0 || bar.rows === 0} onClick={bar.onCreate}>{bar.createLabel ?? "Tạo đơn"}</Button>
            </div>
      ) : undefined}>
    <VStack gap={4}>
      <TabList value={tab} onChange={(v) => setTab(v as TabId)} hasDivider>
        {tabs.map((t) => <Tab key={t.id} value={t.id} label={t.label} endContent={t.badge ? <Badge variant="warning" label={String(t.badge)} /> : undefined} />)}
      </TabList>

      {tab === "entry" && (
        <>
          <Card padding={4}>
            <Grid columns={{ minWidth: 240, repeat: "fit" }} gap={4}>
              <CustomerSelect value={customer ? { id: customer.id, name: customer.name, code: customer.code } : null} onChange={pickCustomer} label="Khách sỉ" />
              <VStack gap={1}>
                <DateInput label="Ngày giao" value={date as any} onChange={(v: any) => v && setDate(v)} />
                {weekday && <Text type="supporting" size="xsm">{weekday}</Text>}
              </VStack>
            </Grid>
            <VStack gap={2}>
              <Text weight="semibold" size="sm">Nguồn đơn</Text>
              <Grid columns={{ minWidth: 220, repeat: "fit" }} gap={3}>
                {SOURCES.map((x) => (
                  <Card key={x.id} padding={3} role="button" tabIndex={0} aria-pressed={source === x.id} aria-label={x.label} variant={source === x.id ? "green" : "default"} onClick={() => setSource(x.id)}
                    onKeyDown={(e: any) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSource(x.id); } }}>
                    <HStack gap={3} align="center"><x.icon size={20} /><VStack gap={0}><Text weight="semibold">{x.label}</Text><Text type="supporting" size="xsm">{x.hint}</Text></VStack></HStack>
                  </Card>
                ))}
              </Grid>
            </VStack>
            {customer && addrs.length > 1 && source === "chat" && (
              <div style={{ marginTop: "var(--s-3)", maxWidth: 520 }}>
                <Select label="Địa chỉ giao" value={addrId} onChange={(e) => setAddr(e.target.value)}>{addrs.map((a: any) => <option key={a.id} value={a.id}>{a.label} — {a.address}</option>)}</Select>
              </div>
            )}
          </Card>

          <div className="bk-steps" aria-label="Các bước">
            {STEPS[source].map((s, i) => {
              const n = (i + 1) as Step;
              const cls = n < step ? "done" : n === step ? "cur" : "";
              return <span key={s} className={"bk-step " + cls} aria-current={n === step ? "step" : undefined}><span className="n">{n < step ? "✓" : n}</span>{n === (source === "image" ? 3 : 2) && bar ? `Duyệt ${bar.rows} dòng` : s}</span>;
            })}
          </div>

          {!customer ? (
            <div className="bk-ph"><b>Chọn khách sỉ để bắt đầu</b><span>Sau đó chọn ngày giao và nguồn đơn (ảnh bảng, tin nhắn Zalo, bảng Excel).</span></div>
          ) : (
            <Src key={`${customer.id}:${source}`} customerId={customer.id} customer={customer} deliveryDate={date} addressId={addrId} setBar={setBar} setStep={setStep} openBatch={openBatch} />
          )}

        </>
      )}
      {tab === "naming" && <NamingTab onChanged={summary.reload} />}
      {tab === "templates" && (customer ? (
        <div className="stack">
          <div className="row between card flat" style={{ padding: "8px 12px" }}><span>Khách: <b>{customer.name}</b></span><Button size="sm" variant="ghost" onClick={() => pickCustomer(null)}>Đổi khách</Button></div>
          <ColumnMapTab customerId={customer.id} customerName={customer.name} />
        </div>
      ) : (
        <div className="stack">
          <div className="card flat" style={{ maxWidth: 520 }}><CustomerSelect value={null} onChange={pickCustomer} label="Chọn khách để xem mẫu bảng" /></div>
          <div className="bk-ph"><b>Mẫu bảng nhớ theo từng khách</b><span>Chọn khách sỉ để xem hoặc sửa cách hệ thống ghép cột trong bảng Excel với chi nhánh của khách.</span></div>
        </div>
      ))}
      {tab === "batches" && (
        <div className="stack">
          {customer && (
            <div className="row between card flat" style={{ padding: "8px 12px" }}>
              <span>{allBatches ? "Lô của mọi khách" : <>Lô của khách: <b>{customer.name}</b></>}</span>
              <Button size="sm" variant="ghost" onClick={() => setAllBatches(!allBatches)}>{allBatches ? `Chỉ ${customer.name}` : "Xem mọi khách"}</Button>
            </div>
          )}
          <BatchesTab key={`${openId ?? ""}:${customer?.id ?? 0}:${allBatches}`} customerId={allBatches ? undefined : customer?.id} openId={openId ?? undefined} onDetailClosed={() => setOpenId(null)} />
        </div>
      )}
    </VStack>
    </Trang>
  );
}
