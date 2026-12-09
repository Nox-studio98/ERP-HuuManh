// Nối si-branches.ts (hàm thuần) với giỏ đang mở: dải chi nhánh, chép sang chi nhánh khác, lưới hàng × chi nhánh.
// Dùng chung máy tính (Pos.tsx → PosDesk) và điện thoại (đưa `BranchesApi.strip` thẳng vào <BranchStrip {...strip} />).
import { useMemo, useState } from "react";
import { toast } from "../../components/toast";
import type { Tab } from "../donsi/order/model";
import type { MatrixRow } from "../donsi/order/templates";
import type { Cart } from "../Pos";
import type { BranchStripItem, BranchStripProps } from "./BranchStrip";
import { branchCount, copyToBranches, linesOf, overwriteTargets, protoLine, setBranchQty, switchBranch } from "./si-branches";
import { siOf, type SiOrder } from "./useSiOrder";

export type BranchesApi = {
  /** khách có từ 2 chi nhánh → hiện dải (1 chi nhánh / không có thì giữ ô chọn chi nhánh) */ show: boolean;
  /** số chi nhánh có hàng (kể cả đang xem) */ count: number;
  /** props cho <BranchStrip /> */ strip: BranchStripProps;
  /** đang xem lưới hàng × chi nhánh */ grid: boolean; setGrid: (on: boolean) => void;
  /** dữ liệu cho <BranchMatrix /> (mỗi chi nhánh của khách một cột) */
  matrix: { tabs: Tab[]; codes: Record<string, string | null | undefined>; onQty: (addr: string, row: MatrixRow, qty: number) => void; onOpen: (addr: string) => void };
  /** đổi chi nhánh đang xem (dùng cho ô chọn chi nhánh của panel) */ pick: (id: string) => void;
};

export function useSiBranches({ cart, order, setCart }: { cart: Cart; order: SiOrder; setCart: (f: (c: Cart) => Cart) => void }): BranchesApi {
  const si = siOf(cart);
  const { branches } = order;
  const [gridFor, setGridFor] = useState<string | null>(null);
  const grid = gridFor === cart.id && branches.length > 1 && !si.orderId;
  const labelOf = (id: string) => branches.find((b) => String(b.id) === id)?.label;
  const pick = (id: string) => { if (id) setCart((c) => switchBranch(c, id, labelOf(id))); };

  const items: BranchStripItem[] = branches.map((b) => {
    const id = String(b.id);
    const pb = order.perBranch[id];
    const active = id === si.addressId;
    return { id, code: b.code, label: b.label, lines: pb ? pb.n : active ? cart.lines.filter((l) => l.qty > 0).length : linesOf(cart, id), total: pb ? (pb.ready ? pb.total : null) : active ? (order.ready ? order.totals.total : null) : null };
  });

  const matrixTabs = useMemo(() => branches.map((b) => order.branchTab(String(b.id))), [cart, branches, order.lines]); // eslint-disable-line
  const strip: BranchStripProps = {
    items, activeId: si.addressId, onPick: pick,
    overwrite: (ids) => overwriteTargets(cart, ids),
    onCopy: (ids) => {
      setCart((c) => copyToBranches(c, ids.map((id) => ({ id, label: labelOf(id) }))));
      toast(`Đã chép đơn sang ${ids.length} chi nhánh`, "ok");
    },
    gridOn: grid, onGrid: (on) => setGridFor(on ? cart.id : null),
  };
  return {
    show: branches.length > 1 && !si.orderId, count: branchCount(cart), strip, grid, setGrid: (on) => setGridFor(on ? cart.id : null), pick,
    matrix: {
      tabs: matrixTabs,
      codes: Object.fromEntries(branches.map((b) => [String(b.id), b.code])),
      onQty: (addr, row, qty) => setCart((c) => setBranchQty(c, addr, labelOf(addr), row.productId, qty, protoLine(c, row.productId))),
      onOpen: (addr) => { pick(addr); setGridFor(null); },
    },
  };
}
