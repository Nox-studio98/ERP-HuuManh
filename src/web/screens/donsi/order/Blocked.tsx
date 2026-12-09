import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { navigate } from "../../../router";
import { HStack, VStack, useNarrow } from "../kit";
import { n3 } from "./LinesGrid";

/** Hộp thoại "Vượt hạn mức": đơn / lô ĐÃ LƯU nhưng chưa giữ hàng, chờ chủ duyệt. Dùng chung màn Đơn sỉ cũ và màn Bán hàng. */
export default function Blocked({ info, onClose, customerId, cp }: { info: any; onClose: () => void; customerId: string; cp: any }) {
  const nho = useNarrow();
  if (!info) return null;
  const lo = !!info.batchId;
  const noi = (
    <VStack gap={3} data-testid="credit-blocked">
      <Heading level={4}>{lo ? "Lô đã lưu nhưng chưa giữ hàng" : "Đơn đã lưu nhưng chưa giữ hàng"}</Heading>
      <Banner status="error" title="Vượt hạn mức hoặc có nợ quá hạn" description={`${lo ? "Cả lô" : "Đơn"} đã gửi chủ duyệt${info.approvalId ? ` (yêu cầu #${info.approvalId})` : ""}. Sau khi chủ duyệt, mở ${lo ? "lô" : "đơn"} và bấm “Giữ hàng${lo ? " cả lô" : " lại"}”.`} />
      {cp?.branches?.length ? <Text type="supporting" size="xsm">Dư nợ theo chi nhánh: {cp.branches.map((b: any) => `${b.code ?? b.label} ${n3(b.outstanding)}`).join(" · ")}</Text> : null}
      <HStack gap={2} wrap="wrap">
        <Button label="Thu bớt nợ bằng QR" variant="primary" onClick={() => navigate(`/debts?customer=${customerId}&qr=1`)} />
        {info.orderId ? <Button label="Mở đơn" onClick={() => navigate(`/b2b-orders/${info.orderId}`)} /> : null}
        {lo ? <Button label="Mở lô" onClick={() => navigate(`/b2b-orders/bulk?tab=batches&open=${info.batchId}`)} /> : null}
        <Button label="Đóng" variant="ghost" onClick={onClose} />
      </HStack>
    </VStack>
  );
  return nho ? <BottomSheet isOpen onOpenChange={(o) => !o && onClose()} label="Vượt hạn mức" height="tall" padding={4}>{noi}</BottomSheet> : <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={560}>{noi}</Dialog>;
}

