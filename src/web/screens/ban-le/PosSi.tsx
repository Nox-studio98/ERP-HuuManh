// CHỈ CÒN DÙNG Ở ĐIỆN THOẠI (Pos.tsx): màn Đơn sỉ riêng cho tới khi giỏ điện thoại gom vào giỏ chung — xoá file này khi đó.
// Máy tính đã gộp: Đơn sỉ là công tắc trên giỏ bán hàng (SiPanel / useSiOrder), `?mode=si` chỉ có nghĩa "bật Đơn sỉ".
// (cũ) Chế độ "Đơn sỉ" của màn Bán hàng (góp ý khách 8/12, mục 6–7: "Một màn Bán hàng, 2 chế độ").
// Chỉ gộp GIAO DIỆN: máy chủ vẫn hai luồng — bán lẻ (POS trừ kho ngay, gắn ca/két) và đơn sỉ (giữ hàng → giao → hoá đơn).
// Ở đây dựng màn Tạo đơn sỉ (donsi/OrderForm) NGAY TRONG khung màn Bán hàng (/pos?mode=si): giữ dải icon trái, thanh chế độ
// dưới cùng như bán lẻ (máy tính) / ô chọn chế độ trên thanh xanh (điện thoại). Giỏ quầy đang dở không bị đụng tới: nó nằm trong
// localStorage của Sell (Pos.tsx), quay lại Bán nhanh là thấy lại; chỉ khi người dùng bấm "Chuyển thành đơn sỉ" giỏ mới đi sang.
import { lazy, Suspense, useEffect, useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { SkeletonPage } from "../../components/skeleton";
import { money } from "../../format";
import { useSearch } from "../../router";
import { useNarrow } from "../donsi/kit";
import { ModeButtons, type PosMode } from "./PosDesk";
import { isSiKey } from "./useSiOrder";
import "../../styles/pos-desk.css";

const OrderForm = lazy(() => import("../donsi/OrderForm"));

/** Có hộp thoại đang mở thì phím tắt chế độ không chen vào (cùng quy ước với Pos.tsx). */
const MODAL_OPEN = ".sheet-back, dialog[open]";

/** Dải gợi ý nhỏ, không chặn: bán tại quầy (kể cả ghi nợ) vẫn bình thường; nút chuyển mang theo khách + giỏ. */
export function SiHint({ info, hasLines, onGo, onDismiss, mobile }: { info: { branches: number; limit: number }; hasLines: boolean; onGo: () => void; onDismiss: () => void; mobile?: boolean }) {
  const why = [info.branches >= 2 ? `${info.branches} chi nhánh` : "", info.limit > 0 ? `hạn mức ${money(info.limit)}` : ""].filter(Boolean).join(" · ");
  return (
    <div className={mobile ? "pm-card pm-sihint" : "pk-sihint"} role="note" aria-label="Gợi ý khách sỉ" data-testid="pos-si-hint">
      <span className="t"><b>Khách sỉ</b> — tạo đơn sỉ (giao sau, nhiều chi nhánh, theo mẫu){why ? <span className="why"> · {why}</span> : null}</span>
      <button type="button" className="go" data-testid="pos-si-hint-go" onClick={onGo}>{hasLines ? "Chuyển giỏ sang đơn sỉ" : "Tạo đơn sỉ"}</button>
      <button type="button" className="x" aria-label="Ẩn gợi ý khách sỉ" title="Ẩn gợi ý" onClick={onDismiss}>×</button>
    </div>
  );
}

/** Ô chọn chế độ trên thanh xanh của màn đơn sỉ ở điện thoại (cùng giá trị với ô chọn chế độ của bán lẻ điện thoại). */
function MobileModeSwitch({ onMode }: { onMode: (m: PosMode) => void }) {
  return (
    <div className="pm-kenh" data-testid="pos-mode-switch-m">
      <SegmentedControl label="Chế độ bán" size="sm" layout="fill" value="si" onChange={(v) => onMode(v as PosMode)}>
        <SegmentedControlItem value="list" label="Bán nhanh" />
        <SegmentedControlItem value="grid" label="Bán thường" />
        <SegmentedControlItem value="si" label="Đơn sỉ" />
      </SegmentedControl>
    </div>
  );
}

/**
 * Màn Đơn sỉ trong khung Bán hàng. `onMode` = null khi người dùng chỉ có quyền sỉ (không có chế độ bán lẻ để quay lại).
 * Form được dựng lại khi đổi ?customerId / ?from / ?copy / ?date (chuyển giỏ, gợi ý khách sỉ) hoặc khi bấm Huỷ (đơn mới trống).
 */
export function PosSi({ onMode }: { onMode: ((m: PosMode) => void) | null }) {
  const nho = useNarrow();
  const search = new URLSearchParams(useSearch());
  const [fresh, setFresh] = useState(0);
  const key = ["customerId", "date", "copy", "from"].map((k) => search.get(k) ?? "").join("|") + "|" + fresh;
  // Máy tính: ẩn thanh tiêu đề chung như bán lẻ (thanh xanh của màn thay thế); điện thoại: OrderForm tự ẩn đầu khung.
  useEffect(() => {
    if (nho) return;
    document.body.classList.add("pos-desk-on");
    return () => document.body.classList.remove("pos-desk-on");
  }, [nho]);
  useEffect(() => {
    if (!onMode) return;
    const k = (e: KeyboardEvent) => { if (isSiKey(e) && !document.querySelector(MODAL_OPEN)) { e.preventDefault(); onMode("list"); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onMode]);
  const form = (
    <Suspense fallback={<SkeletonPage />}>
      <OrderForm key={key} embedded={{ onCancel: () => setFresh((n) => n + 1), modeSwitch: nho && onMode ? <MobileModeSwitch onMode={onMode} /> : null }} />
    </Suspense>
  );
  if (nho) return <div className="pos-si-m" data-testid="pos-si">{form}</div>;
  return (
    <div className="pk pos-si" data-testid="pos-si"><div className="pk-in">
      <div className="pos-si-body">{form}</div>
      <footer className="pk-bottom">
        {onMode && <ModeButtons mode="si" onMode={onMode} />}
        <span className="pk-grow" />
        <span className="pk-keys"><span><b>F2</b> Tìm hàng</span><span><b>F9</b> Lưu đơn</span>{onMode && <span><b>Alt+S</b> Về bán lẻ</span>}<span>Đơn sỉ giữ hàng khi lưu · trừ kho khi giao</span></span>
      </footer>
    </div></div>
  );
}
