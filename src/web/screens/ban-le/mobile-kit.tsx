// Khung dùng chung cho các màn điện thoại (P2, P4, P5, P6) của nhóm Bán lẻ: tiêu đề dính trên, chân dính đáy, chọn màn theo bề rộng.
import { useEffect, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Text } from "@astryxdesign/core/Text";
import { useNarrow } from "./kit";

/** Điện thoại: bề rộng ≤ 768px. Cùng một ngưỡng cho mọi màn điện thoại của nhóm Bán lẻ. */
export const MOBILE_MAX = 768;
export const useMobile = () => useNarrow(MOBILE_MAX);

/** Nhãn "kg", "1,25" dạng Việt: bỏ số 0 thừa. */
export const numVi = (n: number) => n.toLocaleString("vi-VN", { minimumFractionDigits: 0, maximumFractionDigits: 3 });

/**
 * Màn điện thoại: tiêu đề (quay lại, tên màn, nút phải, phần phụ) dính trên, nội dung, chân dính đáy.
 * Chỉ ghép từ Astryx; vị trí dính do lớp `m-head` / `m-foot` trong app.css.
 */
export function MScreen({ title, subtitle, onBack, backLabel = "Quay lại", right, sub, footer, children, testId }: { title: ReactNode; subtitle?: ReactNode; onBack?: () => void; backLabel?: string; right?: ReactNode; sub?: ReactNode; footer?: ReactNode; children: ReactNode; testId?: string }) {
  // Màn riêng mở lên từ cuộn giữa trang trước (vd. giỏ hàng dài → Thanh toán): luôn bắt đầu từ đầu, không để tiêu đề dính đè lên nội dung
  useEffect(() => { try { window.scrollTo(0, 0); } catch { /* không có cuộn */ } }, []);
  return (
    <VStack gap={3} className="m-screen" data-testid={testId}>
      <VStack gap={2} className="m-head">
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={1} vAlign="center">
            {onBack ? <IconButton label={backLabel} icon={<Icon icon={ChevronLeft} />} variant="ghost" onClick={onBack} /> : null}
            {typeof title === "string" ? <Heading level={3}>{title}</Heading> : title}
          </HStack>
          {right}
        </HStack>
        {subtitle ? <Text type="supporting" color="secondary">{subtitle}</Text> : null}
        {sub}
      </VStack>
      <VStack gap={3}>{children}</VStack>
      {footer ? <VStack gap={2} className="m-foot">{footer}</VStack> : null}
    </VStack>
  );
}
