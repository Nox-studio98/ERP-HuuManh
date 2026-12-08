import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ClipboardList } from "lucide-react";

/** Dải trên các dòng hàng khi đang đặt theo mẫu: tên mẫu, số chi nhánh, đổi giữa lưới hàng × chi nhánh và từng chi nhánh. */
export default function MauBar({ name, n, blank, luoi, onLuoi }: { name: string; n: number; blank: number; luoi: boolean; onLuoi: (v: boolean) => void }) {
  return (
    <div className="ds-mau" role="status">
      <span className="t">
        <ClipboardList size={18} aria-hidden="true" />
        <span>Đặt theo mẫu <b>{name}</b> · {n} chi nhánh{blank ? ` · ${blank} chưa đặt (bỏ qua khi lưu)` : ""}</span>
      </span>
      {n > 1 ? (
        <SegmentedControl label="Cách xem" value={luoi ? "luoi" : "tab"} onChange={(v) => onLuoi(v === "luoi")} size="sm">
          <SegmentedControlItem value="luoi" label="Lưới hàng × chi nhánh" /><SegmentedControlItem value="tab" label="Từng chi nhánh" />
        </SegmentedControl>
      ) : null}
    </div>
  );
}
