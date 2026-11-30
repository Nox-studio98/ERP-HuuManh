import type { ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import I18n from "../i18n";

/** Ngăn lọc trên điện thoại: chỉ nạp khi mở. */
export default function FilterSheet({ children, count, onClose, onClear }: { children: ReactNode; count: number; onClose: () => void; onClear: () => void }) {
  return (
    <I18n>
      <BottomSheet isOpen onOpenChange={(o) => !o && onClose()} label="Bộ lọc">
        <VStack gap={5}>
          <Heading level={3}>Bộ lọc</Heading>
          {children}
          <HStack gap={3}>
            <Button label="Xoá lọc" variant="secondary" size="lg" onClick={onClear} />
            <Button label={`Xem ${count} sản phẩm`} variant="primary" size="lg" onClick={onClose} />
          </HStack>
        </VStack>
      </BottomSheet>
    </I18n>
  );
}
