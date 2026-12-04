/**
 * Khung xương khi tải dữ liệu (xem docs/UI-KIT.md mục "Trạng thái tải").
 * Dựng trên Astryx `Skeleton` (nhịp sóng theo `index`, chỉ bắt đầu nhấp nháy sau ~1 giây để tải nhanh không bị "chớp")
 * và giữ đúng khung của nội dung thật (`.dt-wrap`, `.kpi`, `.card`) để khi dữ liệu về trang không bị nhảy.
 * Mỗi khối ngoài cùng có `role="status"` + `aria-busy` + nhãn "Đang tải" cho trình đọc màn hình.
 */
import type { CSSProperties, ReactNode } from "react";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";

const LABEL = "Đang tải";
/** Độ rộng xen kẽ để các dòng giả trông giống chữ thật. */
const WIDTHS = ["72%", "58%", "66%", "48%", "80%", "62%", "54%", "76%"];
const wAt = (i: number) => WIDTHS[i % WIDTHS.length];
const busy = (label = LABEL) => (label ? { role: "status", "aria-label": label, "aria-busy": true } : {});
const range = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i);

/** Vài dòng chữ giả (đoạn văn, ghi chú). */
export function SkeletonText({ lines = 3, height = 14, start = 0, label }: { lines?: number; height?: number; start?: number; label?: string }) {
  return (
    <VStack gap={2} {...(label ? busy(label) : {})}>
      {range(lines).map((i) => <Skeleton key={i} width={i === lines - 1 && lines > 1 ? "45%" : wAt(i + start)} height={height} index={i + start} />)}
    </VStack>
  );
}

/**
 * Danh sách / bảng giả. Không có `cols`: mỗi dòng là một thanh (giống thẻ danh sách trên điện thoại).
 * Có `cols` ≥ 2: mỗi dòng chia cột (cột đầu rộng gấp đôi, các cột sau căn phải như số tiền).
 */
export function SkeletonRows({ rows = 6, cols, height = 40, label = LABEL }: { rows?: number; cols?: number; height?: number; label?: string }) {
  const c = Math.max(1, cols ?? 1);
  return (
    <VStack gap={2} {...busy(label)} className="sk-rows">
      {range(rows).map((i) => c === 1
        ? <Skeleton key={i} height={height} index={i} />
        : (
          <HStack key={i} gap={3} vAlign="center" className="sk-row">
            {range(c).map((j) => (
              <StackItem key={j} size="fill" className={j >= 2 ? "sk-col-extra" : undefined}>
                <HStack justify={j === 0 ? "start" : "end"}><Skeleton width={j === 0 ? wAt(i) : "60%"} height={Math.min(height, 16)} index={i} /></HStack>
              </StackItem>
            ))}
          </HStack>
        ))}
    </VStack>
  );
}

/** Ô KPI giả, cùng lưới `.kpi-row` với `KpiRow`. `labels`: giữ chữ tiêu đề thật, chỉ làm giả con số. */
export function SkeletonKpis({ count = 4, cols, labels, sub, label = LABEL }: { count?: number; cols?: number; labels?: ReactNode[]; /** thêm dòng phụ (KPI thật có `sub`/`delta`) để chiều cao ô khớp */ sub?: boolean; label?: string }) {
  const n = labels?.length || count;
  return (
    <div className="kpis kpi-row" style={cols ? ({ ["--kpi-cols" as string]: cols } as CSSProperties) : undefined} {...busy(label)}>
      {range(n).map((i) => (
        <div key={i} className="kpi sk-kpi">
          {labels?.[i] != null ? <div className="l">{labels[i]}</div> : <div className="l"><Skeleton width="55%" height={12} index={i} /></div>}
          <div className="v"><Skeleton width={wAt(i + 3)} height={22} index={i} /></div>
          {sub && <div className="s"><Skeleton width="45%" height={11} index={i} /></div>}
        </div>
      ))}
    </div>
  );
}

/** Thẻ giả: tiêu đề + vài dòng. `bare`: không vẽ khung thẻ (dùng khi đã nằm trong một Card). */
export function SkeletonCard({ lines = 3, title = true, bare, rowHeight, label = LABEL }: { lines?: number; title?: boolean; bare?: boolean; /** mỗi dòng là một khối cao `rowHeight` (danh sách trong thẻ) thay vì dòng chữ */ rowHeight?: number; label?: string }) {
  const body = (
    <VStack gap={3}>
      {title && <Skeleton width="38%" height={18} />}
      {rowHeight ? <VStack gap={2}>{range(lines).map((i) => <Skeleton key={i} height={rowHeight} index={i + 1} />)}</VStack> : <SkeletonText lines={lines} start={1} />}
    </VStack>
  );
  return bare ? <VStack {...busy(label)}>{body}</VStack> : <section className="card sk-card" {...busy(label)}>{body}</section>;
}

/** Chi tiết giả: các cặp nhãn / giá trị (panel chi tiết, hồ sơ). */
export function SkeletonDetail({ pairs = 6, title, label = LABEL }: { pairs?: number; title?: boolean; label?: string }) {
  return (
    <VStack gap={3} {...busy(label)} className="sk-detail">
      {title && <Skeleton width="50%" height={20} />}
      {range(pairs).map((i) => (
        <HStack key={i} gap={3} justify="between" vAlign="center">
          <Skeleton width={i % 2 ? "28%" : "34%"} height={14} index={i} />
          <Skeleton width={["30%", "22%", "36%", "26%"][i % 4]} height={14} index={i} />
        </HStack>
      ))}
    </VStack>
  );
}

type SkCol = { label?: ReactNode; right?: boolean; num?: boolean; hideBelow?: number; key?: string };
/**
 * Bảng giả cùng khung `DataTable`: máy tính có hàng tiêu đề thật (`cols` truyền nhãn cột), điện thoại là các thẻ giả.
 * `cols` là số cột hoặc mảng cột (giống `Col` của DataTable).
 */
export function SkeletonTable({ cols = 5, rows = 6, label = LABEL }: { cols?: number | SkCol[]; rows?: number; label?: string }) {
  const cs: SkCol[] = typeof cols === "number" ? range(cols).map((i) => ({ right: i > 0 && i === cols - 1 })) : cols;
  const hasHead = cs.some((c) => c.label != null && c.label !== "");
  const cls = (c: SkCol) => (c.right || c.num ? "right" : "") + (c.hideBelow ? " hb-" + c.hideBelow : "");
  return (
    <div {...busy(label)} className="sk-table">
      <div className="dt-wrap">
        <table className="dt-table">
          {hasHead && <thead><tr>{cs.map((c, j) => <th key={c.key ?? j} className={cls(c)}>{c.label}</th>)}</tr></thead>}
          <tbody>
            {range(rows).map((i) => (
              <tr key={i}>
                {cs.map((c, j) => (
                  <td key={c.key ?? j} className={cls(c)}>
                    <HStack justify={c.right || c.num ? "end" : "start"}><Skeleton width={j === 0 ? wAt(i) : c.right || c.num ? "56%" : wAt(i + j)} height={14} index={i} /></HStack>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dt-cards">
        {range(Math.min(rows, 5)).map((i) => (
          <div key={i} className="dt-card sk-card-m">
            <VStack gap={2}>
              <Skeleton width={wAt(i)} height={16} index={i} />
              <HStack justify="between"><Skeleton width="30%" height={12} index={i} /><Skeleton width="24%" height={12} index={i} /></HStack>
              <HStack justify="between"><Skeleton width="22%" height={12} index={i} /><Skeleton width="34%" height={12} index={i} /></HStack>
            </VStack>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Màn giả cả trang: dải tiêu đề/nút + hàng KPI + bảng. Dùng cho Suspense cấp ứng dụng và màn tải lần đầu. */
export function SkeletonPage({ kpis = 4, rows = 8, cols = 5, header = true, chart, label = LABEL }: { kpis?: number; rows?: number; cols?: number; header?: boolean; /** thêm một thẻ biểu đồ giả (màn báo cáo) */ chart?: boolean; label?: string }) {
  return (
    <VStack gap={4} {...busy(label)} className="sk-page">
      {header && (
        <HStack justify="between" vAlign="center" gap={3}>
          <Skeleton width="32%" height={18} />
          <HStack gap={2}><Skeleton width={84} height={32} radius={2} /><Skeleton width={96} height={32} radius={2} index={1} /></HStack>
        </HStack>
      )}
      {kpis > 0 && <SkeletonKpis count={kpis} sub label="" />}
      {chart && <section className="card sk-card"><VStack gap={3}><Skeleton width="30%" height={16} /><Skeleton height={180} radius={2} index={1} /></VStack></section>}
      {rows > 0 && <SkeletonTable cols={cols} rows={rows} label="" />}
    </VStack>
  );
}

/** Thanh tiến trình mảnh không xác định: đang tải lại nhưng vẫn giữ dữ liệu cũ trên màn. */
export function LoadingBar({ label = "Đang tải lại", className }: { label?: string; className?: string }) {
  return <div className={"sk-bar" + (className ? " " + className : "")}><ProgressBar label={label} isLabelHidden isIndeterminate /></div>;
}

/** Bọc nội dung: đang tải lần đầu → `fallback` (mặc định SkeletonRows); đang tải lại mà đã có dữ liệu → giữ nội dung + LoadingBar. */
export function Loadable({ loading, ready, fallback, children }: { loading: boolean; /** đã có dữ liệu để hiện */ ready: boolean; fallback?: ReactNode; children: ReactNode }) {
  if (!ready) return <>{loading ? fallback ?? <SkeletonRows /> : children}</>;
  return <>{loading && <LoadingBar />}{children}</>;
}

/** Ô nhập giả (nhãn + ô): danh sách chọn đang tải (vd. người bán, quỹ). */
export function SkeletonField({ label = LABEL }: { label?: string }) {
  return (
    <VStack gap={1.5} {...busy(label)}>
      <Skeleton width={96} height={12} />
      <Skeleton height={40} radius={2} />
    </VStack>
  );
}

/**
 * Ô lưới giả (lưới sản phẩm POS, lưới thẻ). `as="fragment"`: chỉ trả các ô, để đặt thẳng vào lưới có sẵn (vd. `.pk-grid`);
 * mặc định bọc trong `className` (vd. "pgrid").
 */
export function SkeletonTiles({ count = 8, height = 72, className = "pgrid", inline, label = LABEL }: { count?: number; height?: number | string; className?: string; /** chỉ trả các ô (đặt trong lưới có sẵn) */ inline?: boolean; label?: string }) {
  const tiles = range(count).map((i) => <Skeleton key={i} height={height} radius={3} index={i % 6} />);
  if (inline) return <><span className="sr-only" role="status" aria-label={label} aria-busy="true" />{tiles}</>;
  return <div className={className} {...busy(label)}>{tiles}</div>;
}

/** Lưới thẻ giả (`.card-grid`): danh sách việc chờ duyệt, thẻ cảnh báo… */
export function SkeletonCardGrid({ count = 3, lines = 2, label = LABEL }: { count?: number; lines?: number; label?: string }) {
  return <div className="card-grid" {...busy(label)}>{range(count).map((i) => <SkeletonCard key={i} lines={lines} label="" />)}</div>;
}

/** Một vạch chữ giả ngắn: phụ đề, số đếm, ô nhỏ đang tải (thay cho chữ "Đang tải…"). */
export function SkeletonLine({ width = 140, height = 12, label = LABEL }: { width?: number | string; height?: number; label?: string }) {
  return <span className="sk-line" {...busy(label)}><Skeleton width={width} height={height} /></span>;
}
