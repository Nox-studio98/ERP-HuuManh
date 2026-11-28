import { useEffect, useState, type ComponentType } from "react";
import { get } from "../../../api";
import { Button, Select, Input, Segmented, useAsync } from "../../../components/ui";
import { PageHeader } from "../../../components/list";
import { money, todayVN } from "../../../format";
import { setQuery } from "../../../router";
import { Back, CustomerSelect, type CustomerLite } from "../kit";
import ChatMode from "./ChatMode";
import NamingTab from "./NamingTab";
import { Placeholder } from "./placeholders";
import "./bulk.css";

/**
 * Màn "Nhập đơn hàng loạt" (route /b2b-orders/bulk, mở từ nút "Nhập hàng loạt" ở màn Đơn sỉ).
 * Khung: 4 thẻ (Nhập đơn · Quy chuẩn tên gọi · Mẫu bảng khách · Lô đã nhập) + thanh bước + thanh dưới dính đáy.
 *
 * ĐIỂM CẮM — mỗi nguồn / thẻ là một component; chỉ cần thay dòng trong SOURCES / TABS bên dưới:
 *   - nguồn nhận `SourceProps`: khách đã chọn, ngày giao, địa chỉ mặc định, và hai hàm `setBar` (thanh dưới dính đáy: số dòng,
 *     tạm tính, còn xử lý, nút Tạo đơn) và `setStep` (thanh bước 1–3). Nguồn tự tạo đơn khi `bar.onCreate` được bấm.
 *   - thẻ khác nhận `TabProps` ({ customerId, customer, deliveryDate }).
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

export interface TabProps {
  customerId: number | null;
  customer: any | null;
  deliveryDate: string;
}
export interface SourceProps {
  customerId: number;
  /** Hồ sơ khách đầy đủ (GET /customers/:id: có addresses, customerGroupId, debt…). */
  customer: any;
  /** YYYY-MM-DD */
  deliveryDate: string;
  /** Địa chỉ giao đang chọn ở khung (mặc định của khách). Nguồn nhiều chi nhánh tự ghép cột ↔ địa chỉ nên bỏ qua. */
  addressId: string;
  setBar: (b: BulkBar | null) => void;
  setStep: (s: 1 | 2 | 3) => void;
}

type SourceId = "image" | "chat" | "sheet";
// === ĐIỂM CẮM: nguồn đơn ===
const SOURCES: { id: SourceId; label: string; el: ComponentType<SourceProps> }[] = [
  { id: "image", label: "Ảnh bảng", el: Placeholder("Ảnh bảng", "Làm sau — chờ ảnh bảng thật của khách để thử và chỉnh bộ đọc.") },
  { id: "chat", label: "Tin nhắn Zalo", el: ChatMode },
  { id: "sheet", label: "Dán từ Excel", el: Placeholder("Dán từ Excel", "Nhiều chi nhánh: ghép cột ↔ địa chỉ, tạo nhiều đơn một lô — đang làm ở nhánh riêng.") },
];

type TabId = "entry" | "naming" | "templates" | "batches";
// === ĐIỂM CẮM: các thẻ ===
const TemplatesTab: ComponentType<TabProps> = Placeholder("Mẫu bảng khách", "Mẫu bảng Excel đã nhớ của từng khách (ánh xạ cột ↔ địa chỉ) — đang làm ở nhánh riêng.");
const BatchesTab: ComponentType<TabProps> = Placeholder("Lô đã nhập", "Các lô đơn đã tạo từ bảng nhiều chi nhánh — đang làm ở nhánh riêng.");

const STEPS = ["Dán tin nhắn", "Duyệt dòng", "Tạo đơn"];

export default function BulkImport() {
  const [tab, setTabState] = useState<TabId>(() => {
    const p = new URLSearchParams(location.search).get("tab");
    return p === "naming" || p === "templates" || p === "batches" ? p : "entry";
  });
  const setTab = (t: TabId) => { setTabState(t); setQuery({ tab: t === "entry" ? undefined : t }); };

  const [customer, setCustomer] = useState<any>(null);
  const [date, setDate] = useState(todayVN(1));
  const [source, setSource] = useState<SourceId>("chat");
  const [addr, setAddr] = useState("");
  const [bar, setBar] = useState<BulkBar | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const summary = useAsync(() => get("/bulk-import/summary", undefined, { silent: true }).catch(() => null), []);
  const unmatched = summary.data?.unmatched ?? 0;

  const pickCustomer = async (c: CustomerLite | null) => {
    setBar(null); setStep(1); setAddr("");
    if (!c) { setCustomer(null); return; }
    try { setCustomer(await get(`/customers/${c.id}`)); } catch { setCustomer(null); }
  };
  useEffect(() => { setBar(null); setStep(1); }, [source, tab]);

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
    <div className="stack">
      <Back to="/b2b-orders" label="Đơn sỉ" />
      <PageHeader title="Nhập đơn hàng loạt" subtitle="Dán tin nhắn của khách, hệ thống đọc thành các dòng đơn; chỉ xử lý những dòng chưa chắc rồi tạo đơn." />
      <div className="bk-tabs" role="tablist" aria-label="Nhập đơn hàng loạt">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}{t.badge ? <span className="bk-count" aria-label={`${t.badge} tên chờ xử lý`}>{t.badge}</span> : null}
          </button>
        ))}
      </div>

      {tab === "entry" && (
        <>
          <div className="card flat">
            <div className="bk-entry">
              <CustomerSelect value={customer ? { id: customer.id, name: customer.name, code: customer.code } : null} onChange={pickCustomer} label="Khách sỉ" />
              <div className="stack" style={{ gap: 4 }}>
                <Input label="Ngày giao" type="date" min={todayVN()} value={date} onChange={(e) => setDate(e.target.value)} />
                {weekday && <span className="hint">{weekday}</span>}
              </div>
              <div className="field"><span className="lbl">Nguồn đơn</span>
                <Segmented value={source} onChange={setSource} options={SOURCES.map((s) => ({ v: s.id, label: s.label }))} />
              </div>
            </div>
            {customer && addrs.length > 1 && source === "chat" && (
              <div style={{ marginTop: "var(--s-3)", maxWidth: 520 }}>
                <Select label="Địa chỉ giao" value={addrId} onChange={(e) => setAddr(e.target.value)}>{addrs.map((a: any) => <option key={a.id} value={a.id}>{a.label} — {a.address}</option>)}</Select>
              </div>
            )}
          </div>

          <div className="bk-steps" aria-label="Các bước">
            {STEPS.map((s, i) => {
              const n = (i + 1) as 1 | 2 | 3;
              const cls = n < step ? "done" : n === step ? "cur" : "";
              return <span key={s} className={"bk-step " + cls} aria-current={n === step ? "step" : undefined}><span className="n">{n < step ? "✓" : n}</span>{n === 2 && bar ? `Duyệt ${bar.rows} dòng` : s}</span>;
            })}
          </div>

          {!customer ? (
            <div className="bk-ph"><b>Chọn khách sỉ để bắt đầu</b><span>Sau đó chọn ngày giao và nguồn đơn (tin nhắn Zalo, bảng Excel).</span></div>
          ) : (
            <Src key={`${customer.id}:${source}`} customerId={customer.id} customer={customer} deliveryDate={date} addressId={addrId} setBar={setBar} setStep={setStep} />
          )}

          {bar && (
            <div className="bk-bar" role="region" aria-label="Tóm tắt đơn">
              <div className="kv"><span>Dòng</span><b>{bar.rows}</b></div>
              <div className="kv"><span>Tạm tính</span><b>{money(bar.subtotal)}</b></div>
              <div className="kv"><span>Còn xử lý</span><b className={bar.pending ? "warn" : undefined}>{bar.pending ? `${bar.pending} dòng` : "Xong"}</b></div>
              <span className="grow" />
              <Button size="lg" loading={bar.busy} disabled={bar.pending > 0 || bar.rows === 0} onClick={bar.onCreate}>{bar.createLabel ?? "Tạo đơn"}</Button>
            </div>
          )}
        </>
      )}
      {tab === "naming" && <NamingTab onChanged={summary.reload} />}
      {tab === "templates" && <TemplatesTab customerId={customer?.id ?? null} customer={customer} deliveryDate={date} />}
      {tab === "batches" && <BatchesTab customerId={customer?.id ?? null} customer={customer} deliveryDate={date} />}
    </div>
  );
}
