import { useEffect, useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { post } from "../../api";
import { downloadCsv } from "../../csv";
import { fmtDay, num, todayVN, unitLabel } from "../../format";
import { Badge, Banner, Button, EmptyState, Sheet } from "../../components/ui";
import { htmlBreak, printA4Window } from "../../components/print-kit";
import { toast } from "../../components/toast";
import { SkeletonRows } from "../../components/skeleton";

export interface AggregateQuery {
  orderIds?: number[];
  tab?: "pending" | "preparing" | "shipping" | "issues" | "all";
  area?: string;
  channel?: string;
  day?: "today" | "tomorrow" | "today_tomorrow" | "all";
  q?: string;
}

interface AggOrder {
  orderId: number;
  orderCode: string;
  customerName: string;
  area: string | null;
  deliveryDate: string | null;
  deliveryWindow: string | null;
  qtyMilli: number;
  baseQtyMilli: number;
  unit: string;
  note: string | null;
}

interface AggItem {
  productId: number;
  sku: string | null;
  productName: string;
  groupName: string;
  baseUnit: string;
  totalBaseMilli: number;
  stockOnHandMilli: number;
  shortageMilli: number;
  unitSummary: { unit: string; qtyMilli: number }[];
  orders: AggOrder[];
}

interface AggResp {
  orderCount: number;
  productCount: number;
  totalQtyMilli: number;
  shortageCount: number;
  items: AggItem[];
}

const fmtQty = (milli: number) => num(Math.round(milli) / 1000);

/**
 * Popup "Tổng hợp sản phẩm cần chuẩn bị":
 *  - Gom tổng sản phẩm từ các đơn đã chọn (hoặc toàn bộ đơn ở tab hiện tại).
 *  - So sánh trực tiếp với Tồn kho hiện có để báo đỏ mặt hàng thiếu cần mua thêm.
 *  - Cho phép In phiếu tổng hợp A4 (có ô tick Đã lấy, ẩn giá vốn) hoặc Xuất Excel (.csv).
 */
export function AggregateProductsDialog({
  open,
  onClose,
  query,
  subtitle,
}: {
  open: boolean;
  onClose: () => void;
  query: AggregateQuery;
  subtitle?: string;
}) {
  const [data, setData] = useState<AggResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [onlyShort, setOnlyShort] = useState(false);

  const queryKey = JSON.stringify(query);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setErr(null);
    setSearch("");
    setOnlyShort(false);
    void post<AggResp>("/orders/aggregate-products", query, { silent: true })
      .then((r) => { if (alive) setData(r); })
      .catch((e: any) => { if (alive) setErr(e?.message ?? "Không tổng hợp được sản phẩm"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, queryKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const list = data?.items ?? [];
    const needle = search.trim().toLowerCase();
    return list.filter((it) => {
      if (onlyShort && it.shortageMilli <= 0) return false;
      if (needle && !(it.productName + " " + it.groupName + " " + (it.sku ?? "")).toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [data, search, onlyShort]);

  const exportExcel = () => {
    if (!filtered.length) return;
    downloadCsv(
      `tong-hop-san-pham-${todayVN()}`,
      ["STT", "Mặt hàng", "Nhóm hàng", "ĐVT", "Tổng cần giao", "Tồn kho hiện có", "Thiếu cần mua", "Chi tiết theo đơn / khách"],
      filtered.map((it, idx) => [
        idx + 1,
        it.productName,
        it.groupName,
        unitLabel(it.baseUnit),
        Math.round(it.totalBaseMilli) / 1000,
        Math.round(it.stockOnHandMilli) / 1000,
        Math.round(it.shortageMilli) / 1000,
        it.orders
          .map((o) => `${o.customerName}${o.area ? ` (${o.area})` : ""}${o.deliveryWindow ? ` [${o.deliveryWindow}]` : ""}: ${fmtQty(o.qtyMilli)} ${unitLabel(o.unit)}${o.note ? ` — ${o.note}` : ""}`)
          .join("; "),
      ]),
    );
    toast("Đã xuất bảng tổng hợp sản phẩm", "ok");
  };

  const printA4 = () => {
    if (!filtered.length) return;
    const ok = printA4Window({
      title: "Phiếu tổng hợp sản phẩm cần chuẩn bị",
      sub: [
        `${data?.orderCount ?? 0} đơn · ${filtered.length} mặt hàng${onlyShort ? " (chỉ hàng thiếu kho)" : ""}`,
        ...(subtitle ? [subtitle] : []),
      ],
      cols: [
        { h: "STT", align: "c", w: "6%" },
        { h: "Mặt hàng", w: "22%" },
        { h: "ĐVT", align: "c", w: "8%" },
        { h: "Tổng cần", align: "r", w: "11%" },
        { h: "Tồn kho", align: "r", w: "10%" },
        { h: "Chia chi tiết theo khách / khung giờ" },
        { h: "Đã lấy", align: "c", w: "7%" },
      ],
      rows: filtered.map((it, idx) => [
        idx + 1,
        it.productName,
        unitLabel(it.baseUnit),
        fmtQty(it.totalBaseMilli),
        it.shortageMilli > 0 ? `${fmtQty(it.stockOnHandMilli)} (thiếu ${fmtQty(it.shortageMilli)})` : fmtQty(it.stockOnHandMilli),
        htmlBreak(
          it.orders.map(
            (o) =>
              `${o.customerName}${o.area ? ` · ${o.area}` : ""}${o.deliveryWindow ? ` (${o.deliveryWindow})` : o.deliveryDate ? ` (${fmtDay(o.deliveryDate)})` : ""}: ${fmtQty(o.qtyMilli)} ${unitLabel(o.unit)}${o.note ? ` — ${o.note}` : ""}`,
          ),
        ),
        "☐",
      ]),
      signatures: ["Người soạn hàng", "Người kiểm tra"],
    });
    if (!ok) toast("Trình duyệt chặn cửa sổ in — hãy cho phép cửa sổ bật lên rồi thử lại", "error");
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Tổng hợp sản phẩm cần chuẩn bị"
      wide="xl"
      portal
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Đóng</Button>
          <Button variant="soft" disabled={!filtered.length} onClick={exportExcel}>
            <Download size={15} style={{ marginRight: 5 }} />Xuất Excel
          </Button>
          <Button disabled={!filtered.length} data-testid="agg-print-btn" onClick={printA4}>
            <Printer size={15} style={{ marginRight: 5 }} />In phiếu tổng hợp A4
          </Button>
        </>
      }
    >
      <div className="stack" data-testid="aggregate-products-dialog">
        {subtitle ? <div className="small muted">{subtitle}</div> : null}
        {err ? <Banner tone="danger">{err}</Banner> : null}
        {loading ? (
          <SkeletonRows rows={6} cols={4} height={44} label="Đang tổng hợp sản phẩm…" />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title="Không có mặt hàng nào để tổng hợp" hint="Hãy chọn ít nhất 1 đơn hàng hoặc đổi bộ lọc trạng thái / khu vực." />
        ) : (
          <>
            <div className="agg-stats">
              <div className="agg-stat">
                <div className="lb">Số đơn gộp</div>
                <div className="v">{data.orderCount} đơn</div>
              </div>
              <div className="agg-stat">
                <div className="lb">Tổng số mặt hàng</div>
                <div className="v ok">{data.productCount} mặt hàng</div>
              </div>
              <div className="agg-stat">
                <div className="lb">Tổng số lượng</div>
                <div className="v">{fmtQty(data.totalQtyMilli)}</div>
              </div>
              <div className="agg-stat">
                <div className="lb">Thiếu kho cần mua</div>
                <div className={"v" + (data.shortageCount > 0 ? " danger" : "")}>{data.shortageCount} mặt hàng</div>
              </div>
            </div>

            <div className="agg-tools">
              <input
                type="search"
                className="input"
                style={{ maxWidth: 280, minHeight: 34 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Lọc tên mặt hàng, nhóm hàng…"
                aria-label="Lọc tên mặt hàng"
              />
              <div className="agg-seg" role="tablist" aria-label="Lọc theo tồn kho">
                <button type="button" className={!onlyShort ? "on" : ""} onClick={() => setOnlyShort(false)}>
                  Tất cả ({data.productCount})
                </button>
                <button type="button" className={onlyShort ? "on" : ""} onClick={() => setOnlyShort(true)}>
                  Thiếu kho cần mua ({data.shortageCount})
                </button>
              </div>
            </div>

            {filtered.length === 0 ? (
              <EmptyState title="Không có mặt hàng khớp bộ lọc" />
            ) : (
              <div className="wq-tblwrap">
                <table className="wq-table" data-testid="agg-table">
                  <thead>
                    <tr>
                      <th className="c" style={{ width: 44 }}>STT</th>
                      <th style={{ minWidth: 160 }}>Mặt hàng</th>
                      <th className="c" style={{ width: 64 }}>ĐVT</th>
                      <th className="r" style={{ width: 108 }}>Tổng cần giao</th>
                      <th className="c" style={{ width: 136 }}>Tồn kho hiện có</th>
                      <th style={{ minWidth: 260 }}>Chia chi tiết theo khách / khung giờ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((it, idx) => (
                      <tr key={it.productId} style={{ cursor: "default" }} data-testid="agg-row">
                        <td className="c">{idx + 1}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{it.productName}</div>
                          <div className="small muted">{it.groupName}</div>
                        </td>
                        <td className="c">{unitLabel(it.baseUnit)}</td>
                        <td className="r">
                          <span style={{ fontWeight: 700, color: "var(--accent)", fontSize: 14 }}>
                            {fmtQty(it.totalBaseMilli)}
                          </span>
                        </td>
                        <td className="c">
                          {it.shortageMilli > 0 ? (
                            <Badge tone="danger">
                              Tồn {fmtQty(it.stockOnHandMilli)} · Thiếu {fmtQty(it.shortageMilli)}
                            </Badge>
                          ) : (
                            <Badge tone="ok">Đủ kho ({fmtQty(it.stockOnHandMilli)})</Badge>
                          )}
                        </td>
                        <td>
                          <div className="agg-alloc">
                            {it.orders.map((o, k) => (
                              <div className="agg-alloc-row" key={`${o.orderId}-${k}`}>
                                <span>
                                  {o.customerName}
                                  {o.area ? <span className="muted"> · {o.area}</span> : null}
                                  {o.deliveryWindow ? <span className="muted"> ({o.deliveryWindow})</span> : o.deliveryDate ? <span className="muted"> ({fmtDay(o.deliveryDate)})</span> : null}
                                  {o.note ? <span className="agg-note"> · {o.note}</span> : null}
                                </span>
                                <b className="nw">{fmtQty(o.qtyMilli)} {unitLabel(o.unit)}</b>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
