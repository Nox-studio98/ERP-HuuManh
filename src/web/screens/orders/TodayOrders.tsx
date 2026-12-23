import { useMemo, useState, type MouseEvent } from "react";
import { ClipboardList, Printer, Search } from "lucide-react";
import "../../styles/orders-today.css";
import { get, post } from "../../api";
import { CHANNELS, fmtDateTime, fmtDay, money, todayVN } from "../../format";
import { navigate } from "../../router";
import { openPdf } from "../../download";
import { Banner, Button, EmptyState, useAsync, useAutoRefresh, useDebounced } from "../../components/ui";
import { KpiRow, SplitLayout, useWide } from "../../components/list";
import { toast } from "../../components/toast";
import { SkeletonRows } from "../../components/skeleton";
import { useMobile } from "../ban-le/mobile-kit";
import { OrderDetail } from "../Orders";
import { AggregateProductsDialog } from "./AggregateProductsDialog";

type WorkTab = "pending" | "preparing" | "shipping" | "issues";
type DayFilter = "all" | "today_tomorrow" | "today" | "tomorrow";

interface WorkOrder {
  id: number;
  code: string;
  channel: string;
  source: string | null;
  sourceName: string | null;
  kind: string;
  status: string;
  tab: WorkTab;
  customerId: number | null;
  customerName: string;
  customerPhone: string | null;
  addressLabel: string | null;
  deliveryAddress: string | null;
  area: string | null;
  total: number;
  lineCount: number;
  createdAt: string;
  deliveryDate: string | null;
  deliveryWindow: string | null;
  activeDeliveryId: number | null;
  issueReason: string | null;
  note: string | null;
  nextAction: { action: "confirm" | "ready_to_ship" | "deliver" | "open_delivery" | "open_detail"; label: string } | null;
}

interface WorkQueueResp {
  items: WorkOrder[];
  totalCount: number;
  counts: { pending: number; preparing: number; shipping: number; issues: number };
  areas: string[];
  summary: { tabOrders: number; tabLines: number; tabCustomers: number; tabTotal: number; morningCount: number };
}

const TAB_DEFS: { id: WorkTab; label: string; short: string; countTone?: "warn" | "danger" }[] = [
  { id: "pending", label: "Chờ xác nhận", short: "Chờ XN", countTone: "warn" },
  { id: "preparing", label: "Chuẩn bị hàng", short: "Chuẩn bị" },
  { id: "shipping", label: "Xác nhận giao hàng", short: "Giao hàng" },
  { id: "issues", label: "Xử lý khiếu nại", short: "Khiếu nại", countTone: "danger" },
];

const CH_TAG_LABEL: Record<string, string> = {
  b2b: "Đơn sỉ",
  fresco: "Fresco",
  online: "Website",
  social: "Mạng xã hội",
  pos: "Tại quầy",
};

const BULK_LABEL: Partial<Record<WorkTab, { action: "confirm" | "ready_to_ship" | "deliver"; label: string }>> = {
  pending: { action: "confirm", label: "Xác nhận hàng loạt" },
  preparing: { action: "ready_to_ship", label: "Sẵn sàng giao hàng loạt" },
  shipping: { action: "deliver", label: "Xác nhận giao hàng loạt" },
};

/**
 * Màn Đơn hàng → Công việc hôm nay (/orders?view=today):
 *  - 4 tab tác nghiệp có bộ đếm trực tiếp (Chờ xác nhận · Chuẩn bị hàng · Xác nhận giao hàng · Xử lý khiếu nại).
 *  - Nút xanh "Tổng hợp sản phẩm" (gom toàn bộ rau củ cần soạn/mua theo tab hoặc theo các đơn đã tick).
 *  - Lọc nhanh theo Khu vực, Ngày giao, Kênh, Tìm kiếm mã đơn / khách / địa chỉ.
 *  - Bảng 8 cột trên máy tính & thẻ gọn 1 chạm trên điện thoại.
 */
export default function TodayOrders() {
  const mobile = useMobile();
  const wide = useWide();
  const [tab, setTab] = useState<WorkTab>("preparing");
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 250);
  const [area, setArea] = useState("");
  const [channel, setChannel] = useState("all");
  const [day, setDay] = useState<DayFilter>("all");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [selOrder, setSelOrder] = useState<number | null>(null);
  const [aggOpen, setAggOpen] = useState(false);
  const [busyId, setBusyId] = useState<number | "bulk" | null>(null);
  const [printing, setPrinting] = useState(false);

  const res = useAsync<WorkQueueResp>(
    () => get("/orders/work-queue", { tab, q: dq, area, channel, day }),
    [tab, dq, area, channel, day],
  );
  useAutoRefresh(res.reload, 45_000);

  const data = res.data;
  const rows = data?.items ?? [];
  const counts = data?.counts ?? { pending: 0, preparing: 0, shipping: 0, issues: 0 };
  const sum = data?.summary;
  const today = todayVN();

  const switchTab = (next: WorkTab) => {
    setTab(next);
    setPicked(new Set());
    setSelOrder(null);
  };

  const toggle = (id: number) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const allChecked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggleAll = () => {
    if (allChecked) setPicked(new Set());
    else setPicked(new Set(rows.map((r) => r.id)));
  };

  const pickedRows = useMemo(() => rows.filter((r) => picked.has(r.id)), [rows, picked]);
  const pickedLines = pickedRows.reduce((s, r) => s + r.lineCount, 0);
  const pickedTotal = pickedRows.reduce((s, r) => s + r.total, 0);

  const openOrder = (o: WorkOrder) => {
    if (o.tab === "issues" && (o.channel === "online" || o.channel === "fresco" || o.channel === "social")) {
      navigate(`/online-orders/${o.id}`);
      return;
    }
    setSelOrder(o.id);
  };

  const runAdvance = async (orderIds: number[], action: "confirm" | "ready_to_ship" | "deliver", marker: number | "bulk") => {
    if (!orderIds.length || busyId != null) return;
    setBusyId(marker);
    try {
      const r = await post<{ updated: { orderId: number; code: string; status: string }[]; failed: { orderId: number; code: string; message: string }[] }>(
        "/orders/work-queue/advance",
        { orderIds, action },
      );
      if (r.updated.length) {
        toast(
          r.failed.length
            ? `Đã cập nhật ${r.updated.length}/${orderIds.length} đơn (${r.failed.length} đơn cần kiểm tra: ${r.failed[0].code} — ${r.failed[0].message})`
            : `Đã cập nhật ${r.updated.length} đơn hàng`,
          r.failed.length ? "info" : "ok",
        );
      } else if (r.failed.length) {
        toast(`${r.failed[0].code}: ${r.failed[0].message}`, "error");
      }
      setPicked(new Set());
      res.reload();
    } finally {
      setBusyId(null);
    }
  };

  const handleRowAction = (e: MouseEvent, o: WorkOrder) => {
    e.stopPropagation();
    const act = o.nextAction;
    if (!act) return openOrder(o);
    if (act.action === "open_delivery" && o.activeDeliveryId) {
      navigate(`/deliveries/${o.activeDeliveryId}`);
      return;
    }
    if (act.action === "open_detail" || act.action === "open_delivery") {
      openOrder(o);
      return;
    }
    void runAdvance([o.id], act.action, o.id);
  };

  const printPicked = async () => {
    if (!picked.size) return;
    setPrinting(true);
    try {
      await openPdf("/orders/print", { orderIds: [...picked] }, "hoa-don-a4.pdf");
    } finally {
      setPrinting(false);
    }
  };

  const aggQuery = picked.size > 0
    ? { orderIds: [...picked] }
    : { tab, area: area || undefined, channel: channel === "all" ? undefined : channel, day, q: dq || undefined };

  const curTabLabel = TAB_DEFS.find((t) => t.id === tab)?.label ?? "";
  const aggSubtitle = picked.size > 0
    ? `Tổng hợp từ ${picked.size} đơn đã chọn`
    : `Tổng hợp từ tab "${curTabLabel}"${area ? ` · Khu vực ${area}` : ""}`;

  const bulkAct = BULK_LABEL[tab];

  const isSoon = (o: WorkOrder) =>
    o.deliveryDate === today || (!!o.deliveryWindow && /^(0[4-8]|sáng)/i.test(o.deliveryWindow.trim()));

  const renderDeliveryTime = (o: WorkOrder) => {
    if (o.deliveryWindow) {
      return (
        <>
          <div className={"wq-slot" + (isSoon(o) ? " soon" : "")}>{o.deliveryWindow}</div>
          {o.deliveryDate ? <div className="wq-subtime">{fmtDay(o.deliveryDate)}</div> : null}
        </>
      );
    }
    if (o.deliveryDate) {
      return (
        <>
          <div className="wq-flex">Giao linh hoạt</div>
          <div className="wq-subtime">{fmtDay(o.deliveryDate)}</div>
        </>
      );
    }
    return <span className="wq-flex">{o.channel === "pos" ? "Tại quầy" : "Chưa hẹn giờ"}</span>;
  };

  const mainCard = (
    <div className="wq-wrap" data-testid="today-orders">
      <KpiRow
        loading={res.loading && !data}
        items={[
          {
            label: curTabLabel,
            value: sum ? `${sum.tabOrders} đơn` : "—",
            sub: sum ? `${sum.tabLines} lượt mặt hàng · ${sum.tabCustomers} khách` : undefined,
            tone: "ok",
          },
          {
            label: "Giá trị đơn trong tab",
            value: sum ? money(sum.tabTotal) : "—",
            sub: "Gồm đơn Sỉ, Fresco, Website & giao từ quầy",
          },
          {
            label: "Ưu tiên giao sớm / hôm nay",
            value: sum ? `${sum.morningCount} đơn` : "—",
            tone: sum && sum.morningCount > 0 ? "warn" : undefined,
          },
          {
            label: "Chờ xác nhận / Khiếu nại",
            value: data ? `${counts.pending} / ${counts.issues}` : "—",
            sub: counts.pending > 0 ? "Bấm để xem đơn chờ xác nhận" : "Không có đơn tồn đọng",
            tone: counts.issues > 0 ? "danger" : counts.pending > 0 ? "warn" : undefined,
            onClick: () => switchTab(counts.pending > 0 ? "pending" : "issues"),
          },
        ]}
      />

      <div className="wq-card">
        {/* 1. Thanh 4 tab trạng thái + Nút Tổng hợp sản phẩm */}
        <div className="wq-bar">
          <div className="wq-tabs" role="tablist" aria-label="Trạng thái công việc hôm nay">
            {TAB_DEFS.map((t) => {
              const n = counts[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  data-testid={`wq-tab-${t.id}`}
                  className={"wq-tab" + (tab === t.id ? " active" : "")}
                  onClick={() => switchTab(t.id)}
                >
                  <span>{mobile ? t.short : t.label}</span>
                  <span className={"wq-cnt" + (tab !== t.id && n > 0 && t.countTone ? ` ${t.countTone}` : "")}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="wq-bar-cta">
            <Button
              size="sm"
              data-testid="wq-aggregate-btn"
              disabled={!rows.length && !picked.size}
              onClick={() => setAggOpen(true)}
            >
              <ClipboardList size={15} style={{ marginRight: 6 }} />
              {picked.size > 0 ? `Tổng hợp sản phẩm (${picked.size})` : "Tổng hợp sản phẩm"}
            </Button>
          </div>
        </div>

        {/* 2. Tìm kiếm + Bộ lọc Khu vực / Ngày giao / Kênh */}
        <div className="wq-tools">
          <div className="wq-search">
            <Search size={15} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm theo mã đơn hàng, tên khách, SĐT hoặc địa chỉ…"
              aria-label="Tìm đơn hàng"
              data-testid="wq-search"
            />
          </div>
          <div className="wq-filters">
            <select
              className={"wq-select" + (day !== "all" ? " on" : "")}
              aria-label="Lọc theo ngày giao"
              value={day}
              onChange={(e) => setDay(e.target.value as DayFilter)}
            >
              <option value="all">Ngày giao: Tất cả</option>
              <option value="today_tomorrow">Hôm nay &amp; Ngày mai</option>
              <option value="today">Chỉ hôm nay</option>
              <option value="tomorrow">Chỉ ngày mai</option>
            </select>
            <select
              className={"wq-select" + (channel !== "all" ? " on" : "")}
              aria-label="Lọc theo kênh"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="all">Kênh: Tất cả</option>
              <option value="b2b">Đơn sỉ</option>
              <option value="fresco">Fresco</option>
              <option value="online">Website</option>
              <option value="social">Mạng xã hội</option>
              <option value="pos">Tại quầy</option>
            </select>
            <select
              className={"wq-select" + (area ? " on" : "")}
              aria-label="Lọc theo khu vực"
              data-testid="wq-area-select"
              value={area}
              onChange={(e) => setArea(e.target.value)}
            >
              <option value="">Khu vực{data?.areas.length ? ` (${data.areas.length})` : ""}</option>
              {(data?.areas ?? []).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 3. Thanh thao tác hàng loạt khi tick chọn */}
        {picked.size > 0 && (
          <div className="wq-bulk" role="region" aria-label="Thao tác hàng loạt">
            <span>
              Đã chọn <b>{picked.size} đơn</b> ({pickedLines} mặt hàng · {money(pickedTotal)})
            </span>
            <div className="row wrap" style={{ gap: 6 }}>
              <Button size="sm" variant="soft" onClick={() => setAggOpen(true)}>
                Tổng hợp SP ({picked.size})
              </Button>
              <Button size="sm" variant="ghost" loading={printing} onClick={printPicked}>
                <Printer size={14} style={{ marginRight: 4 }} />In hoá đơn A4 ({picked.size})
              </Button>
              {bulkAct && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busyId === "bulk"}
                  onClick={() => void runAdvance([...picked], bulkAct.action, "bulk")}
                >
                  {bulkAct.label}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Bỏ chọn</Button>
            </div>
          </div>
        )}

        {/* 4. Nội dung danh sách đơn */}
        {res.err ? (
          <div style={{ padding: 16 }}>
            <Banner tone="danger">
              Không tải được danh sách công việc hôm nay. <Button size="sm" variant="ghost" onClick={res.reload}>Tải lại</Button>
            </Banner>
          </div>
        ) : res.loading && !data ? (
          <div style={{ padding: 16 }}>
            <SkeletonRows rows={6} cols={5} height={46} label="Đang tải đơn hàng…" />
          </div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 24 }}>
            <EmptyState
              title={`Không có đơn nào ở mục "${curTabLabel}"`}
              hint={q || area || channel !== "all" || day !== "all" ? "Thử bỏ bớt bộ lọc Khu vực / Ngày giao / Kênh để xem toàn bộ." : "Mọi đơn hàng ở bước này đã được xử lý xong."}
              action={
                q || area || channel !== "all" || day !== "all" ? (
                  <Button variant="soft" onClick={() => { setQ(""); setArea(""); setChannel("all"); setDay("all"); }}>Xoá bộ lọc</Button>
                ) : undefined
              }
            />
          </div>
        ) : mobile ? (
          <div className="wq-m-list" data-testid="today-orders-mobile">
            {rows.map((o) => (
              <div key={o.id} className={"wq-m-card" + (picked.has(o.id) ? " sel" : "")} onClick={() => openOrder(o)}>
                <div className="wq-m-head">
                  <label className="row" style={{ gap: 8 }} onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} aria-label={`Chọn đơn ${o.code}`} />
                    <span className="wq-code">{o.code}</span>
                  </label>
                  <span className="wq-money" style={{ color: "var(--accent)" }}>{money(o.total)}</span>
                </div>
                <div>
                  <div className="wq-cust">{o.customerName}</div>
                  {o.deliveryAddress ? <div className="wq-addr">{o.deliveryAddress}</div> : null}
                </div>
                <div className="wq-m-tags">
                  <span className="wq-m-tag ok">{o.lineCount} mặt hàng</span>
                  {o.deliveryWindow || o.deliveryDate ? (
                    <span className={"wq-m-tag" + (isSoon(o) ? " warn" : "")}>
                      {[o.deliveryWindow ?? "Giao linh hoạt", o.deliveryDate ? fmtDay(o.deliveryDate) : null].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                  {o.area ? <span className="wq-m-tag">{o.area}</span> : null}
                  {o.issueReason ? <span className="wq-m-tag danger">{o.issueReason}</span> : null}
                </div>
                <div className="wq-m-actions" onClick={(e) => e.stopPropagation()}>
                  {o.nextAction ? (
                    <button
                      type="button"
                      className="wq-act pri"
                      disabled={busyId === o.id}
                      onClick={(e) => handleRowAction(e, o)}
                    >
                      {busyId === o.id ? "Đang xử lý…" : o.nextAction.label}
                    </button>
                  ) : <span />}
                  <button type="button" className="wq-act" onClick={() => openOrder(o)}>Chi tiết</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="wq-tblwrap">
            <table className="wq-table" data-testid="today-orders-table">
              <thead>
                <tr>
                  <th className="c" style={{ width: 42 }}>
                    <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Chọn tất cả đơn đang hiển thị" />
                  </th>
                  <th style={{ width: 152 }}>Mã đơn hàng</th>
                  <th style={{ minWidth: 230 }}>Khách hàng &amp; Địa chỉ</th>
                  <th className="r" style={{ width: 118 }}>Tổng tiền</th>
                  <th className="c" style={{ width: 102 }}>SL mặt hàng</th>
                  <th style={{ width: 142 }}>Thời gian tạo đơn</th>
                  <th style={{ width: 162 }}>Thời gian giao hàng</th>
                  <th className="r" style={{ width: 168 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr
                    key={o.id}
                    className={picked.has(o.id) ? "sel" : ""}
                    data-testid="today-order-row"
                    onClick={() => openOrder(o)}
                  >
                    <td className="c" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} aria-label={`Chọn đơn ${o.code}`} />
                    </td>
                    <td>
                      <div className="wq-code">{o.code}</div>
                      <span className={`wq-ch ${o.channel}`}>{o.sourceName ?? CH_TAG_LABEL[o.channel] ?? CHANNELS[o.channel] ?? o.channel}</span>
                    </td>
                    <td>
                      <div className="wq-cust">
                        <span>{o.customerName}</span>
                        {o.area ? <span className="wq-area">{o.area}</span> : null}
                      </div>
                      {o.deliveryAddress ? <div className="wq-addr">{o.deliveryAddress}</div> : o.addressLabel ? <div className="wq-addr">{o.addressLabel}</div> : null}
                      {o.issueReason ? <span className="wq-issue">{o.issueReason}</span> : null}
                    </td>
                    <td className="r"><span className="wq-money">{money(o.total)}</span></td>
                    <td className="c"><span className="wq-qty">{o.lineCount}</span></td>
                    <td><span className="nw">{fmtDateTime(o.createdAt)}</span></td>
                    <td>{renderDeliveryTime(o)}</td>
                    <td className="r" onClick={(e) => e.stopPropagation()}>
                      {o.nextAction ? (
                        <button
                          type="button"
                          className={"wq-act" + (o.nextAction.action !== "open_detail" ? " pri" : "")}
                          disabled={busyId === o.id}
                          data-testid={`wq-act-${o.id}`}
                          onClick={(e) => handleRowAction(e, o)}
                        >
                          {busyId === o.id ? "Đang xử lý…" : o.nextAction.label}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="wq-foot">
          <span className="wq-count-pill">Hiển thị {rows.length} / {data?.totalCount ?? 0} bản ghi</span>
          <span>Bấm vào 1 dòng để xem chi tiết đơn, ảnh giao hàng &amp; in hoá đơn A4</span>
        </div>
      </div>

      <AggregateProductsDialog
        open={aggOpen}
        onClose={() => setAggOpen(false)}
        query={aggQuery}
        subtitle={aggSubtitle}
      />
    </div>
  );

  if (selOrder != null && wide) {
    return (
      <SplitLayout
        open
        panel={
          <OrderDetail
            id={selOrder}
            onClose={() => setSelOrder(null)}
            onChanged={() => res.reload()}
            onOpen={(nid) => setSelOrder(nid)}
          />
        }
      >
        {mainCard}
      </SplitLayout>
    );
  }
  if (selOrder != null && !wide) {
    return (
      <OrderDetail
        id={selOrder}
        onClose={() => setSelOrder(null)}
        onChanged={() => res.reload()}
        onOpen={(nid) => setSelOrder(nid)}
      />
    );
  }
  return mainCard;
}
