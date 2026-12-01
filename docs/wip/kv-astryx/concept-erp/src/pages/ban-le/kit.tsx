// Thành phần dùng chung cho các màn nhóm Bán lẻ (chỉ ghép từ Astryx).
import type { ReactNode } from "react";
import { Layout, LayoutContent, LayoutHeader, LayoutPanel } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Divider } from "@astryxdesign/core/Divider";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Lock, PackageOpen } from "lucide-react";
import { vnd } from "./data";

export const useNarrow = () => useMediaQuery("(max-width: 900px)");

/** Dòng "Dựa trên: … · MỚI/SỬA: …" đầu mỗi màn. */
export function Note({ route, change }: { route: string; change: string }) {
  return <Text type="supporting" color="secondary">Dựa trên: {route} · {change}</Text>;
}

export function Money({ value, weight, color, type = "body" }: { value: number; weight?: "medium" | "semibold" | "bold"; color?: "primary" | "secondary" | "accent"; type?: "body" | "large" | "label" }) {
  return <Text type={type} weight={weight} color={color} hasTabularNumbers>{vnd(value)}</Text>;
}

/** Một dòng nhãn — giá trị. */
export function Kv({ k, v, strong }: { k: ReactNode; v: ReactNode; strong?: boolean }) {
  return (
    <HStack hAlign="between" vAlign="center" gap={3}>
      <Text type={strong ? "label" : "body"} color={strong ? "primary" : "secondary"}>{k}</Text>
      {typeof v === "string" || typeof v === "number" ? <Text type={strong ? "large" : "body"} weight={strong ? "semibold" : "medium"} hasTabularNumbers>{v}</Text> : v}
    </HStack>
  );
}

/** Thanh chọn trạng thái màn (bình thường / rỗng / lỗi / …). */
export function StateBar<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  const narrow = useNarrow();
  if (narrow) {
    return <Selector label="Trạng thái màn" isLabelHidden size="sm" value={value} onChange={(x) => x && onChange(x as T)} options={options.map((o) => ({ value: o.v, label: "Trạng thái màn: " + o.label }))} width="100%" />;
  }
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Text type="supporting" color="secondary">Trạng thái màn:</Text>
      <SegmentedControl label="Trạng thái màn" size="sm" value={value} onChange={(x) => onChange(x as T)}>
        {options.map((o) => <SegmentedControlItem key={o.v} value={o.v} label={o.label} />)}
      </SegmentedControl>
    </HStack>
  );
}

/** Khung tiêu đề trang: ghi chú, tiêu đề, hành động, phần phụ. */
export function PageTop({ note, title, actions, children, divider = true }: { note: ReactNode; title: ReactNode; actions?: ReactNode; children?: ReactNode; divider?: boolean }) {
  return (
    <LayoutHeader hasDivider={divider} padding={4}>
      <VStack gap={2} width="100%">
        {note}
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          {typeof title === "string" ? <Heading level={2}>{title}</Heading> : title}
          {actions ? <HStack gap={2} vAlign="center" wrap="wrap">{actions}</HStack> : null}
        </HStack>
        {children}
      </VStack>
    </LayoutHeader>
  );
}

/** Hai vùng: nội dung chính + panel phải (chồng dọc khi hẹp). */
export function Split({ header, main, side, sideWidth = 380 }: { header?: ReactNode; main: ReactNode; side?: ReactNode; sideWidth?: number }) {
  const narrow = useNarrow();
  if (narrow) {
    return (
      <Layout height="auto" header={header} content={<LayoutContent padding={3}><VStack gap={4}>{main}{side ? <Divider /> : null}{side}</VStack></LayoutContent>} />
    );
  }
  return (
    <Layout
      header={header}
      content={<LayoutContent padding={4}>{main}</LayoutContent>}
      end={side ? <LayoutPanel width={sideWidth} hasDivider padding={4}>{side}</LayoutPanel> : undefined}
    />
  );
}

/** Hai vùng: panel TRÁI (bộ lọc) + nội dung. */
export function SplitLeft({ header, left, main, leftWidth = 260 }: { header?: ReactNode; left: ReactNode; main: ReactNode; leftWidth?: number }) {
  const narrow = useNarrow();
  if (narrow) {
    return <Layout height="auto" header={header} content={<LayoutContent padding={3}><VStack gap={4}>{main}</VStack></LayoutContent>} />;
  }
  return (
    <Layout
      header={header}
      start={<LayoutPanel width={leftWidth} hasDivider padding={4} label="Bộ lọc">{left}</LayoutPanel>}
      content={<LayoutContent padding={4}>{main}</LayoutContent>}
    />
  );
}

export type ViewState = "ok" | "tai" | "rong" | "loi" | "quyen";
export const viewOptions: { v: ViewState; label: string }[] = [
  { v: "ok", label: "Có dữ liệu" }, { v: "tai", label: "Đang tải" }, { v: "rong", label: "Rỗng" }, { v: "loi", label: "Lỗi" }, { v: "quyen", label: "Không quyền" },
];

/** Bọc nội dung: hiện biến thể tải/rỗng/lỗi/không quyền thay vì nội dung. */
export function StateGate({ state, children, rongTitle = "Chưa có dữ liệu", rongDesc, rongAction, quyen = "Bạn không có quyền xem mục này." }: { state: ViewState; children: ReactNode; rongTitle?: string; rongDesc?: string; rongAction?: ReactNode; quyen?: string }) {
  if (state === "tai") {
    return (
      <VStack gap={2} padding={2}>
        {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} index={i} height={36} />)}
      </VStack>
    );
  }
  if (state === "rong") return <EmptyState icon={<Icon icon={PackageOpen} size="lg" />} title={rongTitle} description={rongDesc} actions={rongAction} />;
  if (state === "loi") {
    return <Banner status="error" title="Không tải được dữ liệu" description="Máy chủ không phản hồi (mã 503). Dữ liệu cũ vẫn an toàn." endContent={<Button label="Tải lại" size="sm" />} />;
  }
  if (state === "quyen") return <EmptyState icon={<Icon icon={Lock} size="lg" />} title="Không có quyền" description={quyen} />;
  return <>{children}</>;
}

const ttColor: Record<string, "success" | "error" | "warning" | "info" | "neutral"> = {
  "Hoàn thành": "success", "Đã huỷ": "error", "Đã điều chỉnh": "info", "Trả một phần": "warning", "Còn nợ": "warning", "Đang giao": "info",
  "Đã thanh toán": "success", "Chờ duyệt": "warning", "Đã đảo": "neutral",
};
export function StatusBadge({ label }: { label: string }) {
  return <Badge label={label} variant={ttColor[label] ?? "neutral"} />;
}

/** Nút menu thả xuống gọn. */
export function MenuBtn({ label, items, icon, variant = "secondary", size = "md", noChevron }: { label: string; items: string[]; icon?: ReactNode; variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md"; noChevron?: boolean }) {
  return (
    <DropdownMenu button={{ label, variant, size, icon }} hasChevron={!noChevron}>
      {items.map((t) => <DropdownMenuItem key={t} label={t} />)}
    </DropdownMenu>
  );
}
