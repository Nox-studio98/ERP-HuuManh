import { useEffect, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Selector } from "@astryxdesign/core/Selector";
import { MapPin, Truck } from "lucide-react";
import { useDistricts } from "./lib/geo";
import { money } from "./lib/format";
import { useDelivery } from "./lib/quote";
import { prefs, useDistrict } from "./lib/store";

/** Hộp chọn khu vực giao hàng: nạp trễ khi bấm nút "Chọn khu vực" ở Header. */
export default function DeliveryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const district = useDistrict();
  const list = useDistricts();
  const dl = useDelivery(district);
  // Chuyển false → true sau mount để Dialog Astryx luôn kích hoạt showModal() kể cả khi mở lần đầu.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(open);
  }, [open]);

  const quick = list.slice(0, 6);
  return (
    <Dialog isOpen={shown} onOpenChange={(o) => !o && onClose()} width={460} purpose="form">
      <VStack gap={4}>
        <HStack gap={2} vAlign="center">
          <Icon icon={MapPin} color="accent" />
          <Heading level={2}>Giao đến khu vực nào?</Heading>
        </HStack>
        <Text color="secondary">Chọn quận/huyện để xem trước phí giao hàng và khung giờ phù hợp cho đơn của bạn.</Text>
        <Selector
          label="Quận/huyện"
          placeholder="Chọn quận/huyện…"
          value={district || undefined}
          onChange={(v) => prefs.setDistrict(v ?? "")}
          options={list.map((d) => ({ value: d, label: d }))}
        />
        {quick.length > 0 && (
          <VStack gap={2}>
            <Text type="supporting" size="sm" color="secondary">Chọn nhanh khu vực phổ biến</Text>
            <HStack gap={2} wrap="wrap">
              {quick.map((d) => (
                <Button
                  key={d}
                  label={d}
                  size="sm"
                  variant={district === d ? "primary" : "secondary"}
                  aria-pressed={district === d}
                  onClick={() => prefs.setDistrict(d)}
                />
              ))}
            </HStack>
          </VStack>
        )}
        {district && dl.zone && (
          <Card variant="green" padding={3}>
            <HStack gap={2} vAlign="start">
              <Icon icon={Truck} size="sm" color="success" />
              <VStack gap={0.5}>
                <Text weight="semibold">{dl.zone.name} · Phí giao {dl.zone.fee === 0 ? "Miễn phí" : money(dl.zone.fee)}</Text>
                {dl.zone.freeOver != null && <Text type="supporting" size="sm" color="secondary">Miễn phí giao cho đơn từ {money(dl.zone.freeOver)}</Text>}
              </VStack>
            </HStack>
          </Card>
        )}
        <HStack hAlign="end" gap={2}>
          {district && <Button label="Xoá chọn" variant="ghost" onClick={() => prefs.setDistrict("")} />}
          <Button label="Xong" variant="primary" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
