import { useEffect, useRef, useState } from "react";
import { Button, Sheet } from "../../../components/ui";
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
  return (
    <Sheet open onClose={onClose} title={`${product} · ${branch}`}>
      <div className="bi-rv">
        <div className="bi-crops">
          <canvas ref={cell} aria-label="Mảnh ảnh đúng ô cần xem" />
          <canvas ref={left} aria-label="Phần tên hàng và TỔNG của dòng này" />
        </div>
        <div className="bi-facts">
          <div><span>Máy đọc</span><b data-testid="rv-machine">{meta.machine != null ? q3(meta.machine) + u : "không đọc được số"}</b></div>
          {total != null && <div><span>TỔNG khách ghi</span><b>{q3(total)}{u}</b></div>}
          {total != null && <div><span>Các ô khác đang cộng</span><b>{q3(othersSum)}{u}</b></div>}
          {meta.suggest != null && <div><span>Theo cột TỔNG, ô này là</span><b className="sg" data-testid="rv-suggest">{q3(meta.suggest)}{u}</b></div>}
        </div>
        <p className="hint" style={{ margin: 0 }}>
          {meta.machine == null
            ? "Ô này có tô màu (có số) nhưng máy không đọc được; số đang hiện là máy suy ra từ cột TỔNG. Nhìn ảnh rồi xác nhận hoặc nhập số đúng."
            : "Dòng này đọc xong cộng lại không bằng cột TỔNG khách ghi. Nhìn ảnh rồi chọn số đúng cho ô này."}
        </p>
        <div className="bk-chips">
          {meta.machine != null && <button className="bk-chip" onClick={() => onPick(meta.machine)}>Giữ {q3(meta.machine)}</button>}
          {meta.suggest != null && !sameAsSuggest && <button className="bk-chip on" data-testid="rv-pick-suggest" onClick={() => onPick(meta.suggest)}>Dùng {q3(meta.suggest)} (theo TỔNG)</button>}
          <button className="bk-chip dash" onClick={() => onPick(null)}>Để trống</button>
        </div>
        <form className="bi-type" onSubmit={(e) => { e.preventDefault(); if (typed != null) onPick(typed); }}>
          <label className="field"><span className="lbl">Hoặc nhập số đúng</span>
            <input className="input" inputMode="decimal" aria-label="Nhập số đúng cho ô" placeholder="vd 2,5" value={txt} onChange={(e) => setTxt(e.target.value)} />
          </label>
          <Button type="submit" disabled={typed == null}>Dùng số này</Button>
        </form>
        {onAcceptRow && total != null && (
          <div className="bi-accept">
            <Button variant="ghost" onClick={onAcceptRow}>Giữ nguyên cả dòng (cột TỔNG của khách ghi sai)</Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
