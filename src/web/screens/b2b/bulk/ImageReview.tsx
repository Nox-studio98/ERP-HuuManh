import { useEffect, useRef, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FormDialog, HStack, VStack } from "../../donsi/kit";
import { q3 } from "../kit";
import type { CellMeta, ImageSession } from "./image-grid";

/**
 * Duyệt một ô "cần xem" của bảng đọc từ ảnh (concept docs/concept-nhap-don-hang-loat.html): mảnh ảnh đúng ô đó,
 * số máy đọc, số gợi ý từ cột TỔNG; chọn một trong hai, để trống hoặc nhập tay. Không bao giờ tự nhận thay nhân viên.
 */
export interface ImageReviewProps {
  session: ImageSession;
  product: string;
  branch: string;
  unit: string | null;
  meta: CellMeta;
  /** TỔNG khách ghi trên ảnh; null nếu không đọc được */
  total: number | null;
  /** tổng các ô khác trong dòng (không tính ô này) */
  othersSum: number;
  onPick: (value: number | null) => void;
  /** giữ nguyên số máy đọc cho cả dòng (khi chính cột TỔNG của khách ghi sai) */
  onAcceptRow?: () => void;
  onClose: () => void;
}

const parseNum = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n < 1_000_000 ? n : null;
};

export default function ImageReview({ session, product, branch, unit, meta, total, othersSum, onPick, onAcceptRow, onClose }: ImageReviewProps) {
  const cell = useRef<HTMLCanvasElement>(null);
  const left = useRef<HTMLCanvasElement>(null);
  const [txt, setTxt] = useState("");
  useEffect(() => {
    if (cell.current) session.draw(cell.current, "cell", meta.rowIndex, meta.branch, 520);
    if (left.current) session.draw(left.current, "left", meta.rowIndex, meta.branch, 520);
  }, [session, meta.rowIndex, meta.branch]);
  const typed = parseNum(txt);
  const sameAsSuggest = meta.suggest != null && meta.suggest === meta.machine;
  const u = unit ? ` ${unit}` : "";
  const fact = (k: string, v: string, testid?: string) => <HStack justify="between" gap={3}><Text type="supporting">{k}</Text><Text weight="semibold" data-testid={testid}>{v}</Text></HStack>;
  return (
    <FormDialog title={`${product} · ${branch}`} onClose={onClose} width={620}
      footer={<HStack gap={2} justify="between" wrap="wrap">
        {onAcceptRow && total != null ? <Button label="Giữ nguyên cả dòng (cột TỔNG của khách ghi sai)" variant="ghost" onClick={onAcceptRow} /> : <span />}
        <Button label="Đóng" variant="ghost" onClick={onClose} />
      </HStack>}>
      <VStack gap={3}>
        <VStack gap={2}>
          <canvas ref={cell} aria-label="Mảnh ảnh đúng ô cần xem" />
          <canvas ref={left} aria-label="Phần tên hàng và TỔNG của dòng này" />
        </VStack>
        <Card padding={3} variant="muted"><VStack gap={1}>
          {fact("Máy đọc", meta.machine != null ? q3(meta.machine) + u : "không đọc được số", "rv-machine")}
          {total != null && fact("TỔNG khách ghi", q3(total) + u)}
          {total != null && fact("Các ô khác đang cộng", q3(othersSum) + u)}
          {meta.suggest != null && fact("Theo cột TỔNG, ô này là", q3(meta.suggest) + u, "rv-suggest")}
        </VStack></Card>
        <Text type="supporting" size="sm">
          {meta.machine == null
            ? "Ô này có tô màu (có số) nhưng máy không đọc được; số đang hiện là máy suy ra từ cột TỔNG. Nhìn ảnh rồi xác nhận hoặc nhập số đúng."
            : "Dòng này đọc xong cộng lại không bằng cột TỔNG khách ghi. Nhìn ảnh rồi chọn số đúng cho ô này."}
        </Text>
        <HStack gap={2} wrap="wrap">
          {meta.machine != null && <Button label={`Giữ ${q3(meta.machine)}`} onClick={() => onPick(meta.machine)} />}
          {meta.suggest != null && !sameAsSuggest && <Button label={`Dùng ${q3(meta.suggest)} (theo TỔNG)`} variant="primary" data-testid="rv-pick-suggest" onClick={() => onPick(meta.suggest)} />}
          <Button label="Để trống" variant="ghost" onClick={() => onPick(null)} />
        </HStack>
        <HStack gap={2} align="end" wrap="wrap">
          <TextInput label="Nhập số đúng cho ô" placeholder="vd 2,5" value={txt} onChange={setTxt} inputMode="decimal" onKeyDown={(e: any) => { if (e.key === "Enter" && typed != null) onPick(typed); }} />
          <Button label="Dùng số này" isDisabled={typed == null} onClick={() => typed != null && onPick(typed)} />
        </HStack>
      </VStack>
    </FormDialog>
  );
}
