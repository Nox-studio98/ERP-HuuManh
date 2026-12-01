import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Selector } from "@astryxdesign/core/Selector";
import { useDistricts } from "./lib/geo";
import { prefs, useDistrict } from "./lib/store";

/** Phần của khung trang chỉ nạp khi cần (hộp chọn khu vực, ô tìm kiếm) để bundle đầu nhỏ. */
export default function DeliveryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const district = useDistrict();
  const list = useDistricts();
  return (
    <Dialog isOpen={open} onOpenChange={(o) => !o && onClose()} width={420} purpose="form">
      <VStack gap={4}>
        <Heading level={2}>Giao đến khu vực nào?</Heading>
        <Text color="secondary">Chọn quận/huyện để xem phí giao hàng và khung giờ phù hợp.</Text>
        <Selector label="Quận/huyện" placeholder="Chọn quận/huyện…" value={district || undefined} onChange={(v) => prefs.setDistrict(v ?? "")} options={list.map((d) => ({ value: d, label: d }))} />
        <HStack hAlign="end"><Button label="Xong" variant="primary" onClick={onClose} /></HStack>
      </VStack>
    </Dialog>
  );
}

