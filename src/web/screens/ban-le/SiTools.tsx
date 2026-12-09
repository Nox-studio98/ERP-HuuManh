// Công cụ sỉ trên thanh hàng của màn Bán hàng (chỉ hiện khi công tắc ở Đơn sỉ): Theo mẫu · Ảnh/Zalo/Excel · Báo giá / đơn cũ.
// Dùng lại hộp thoại của màn Đơn sỉ cũ (donsi/order/DatTheoMau, donsi/Nguon) — không viết lại; kết quả đổ vào giỏ của CÙNG tab.
import { lazy, Suspense, useState } from "react";
import { get } from "../../api";
import { toast } from "../../components/toast";
import { confirmDialog } from "../../components/confirm";
import { navigate } from "../../router";
import type { Cart } from "../Pos";
import type { MauApplied } from "../donsi/order/DatTheoMau";
import type { GridLine } from "../b2b/OrderLines";
import { clearOtherBranches, gridToLine, hasOtherBranchLines, linesOf, loadBranches, mergeLines } from "./si-branches";
import { siOf } from "./useSiOrder";

const DatTheoMau = lazy(() => import("../donsi/order/DatTheoMau"));
const Nguon = lazy(() => import("../donsi/Nguon"));

type Props = {
  cart: Cart; setCart: (f: (c: Cart) => Cart) => void;
  /** mở một giỏ MỚI (tab mới) dựng từ giỏ trống `base` rồi chuyển tới đó; false nếu đã đủ số tab */
  openCart: (f: (base: Cart) => Cart) => boolean;
  /** mở lưới hàng × chi nhánh sau khi nạp nhiều chi nhánh theo mẫu (gõ số lượng nhanh) */ onGrid?: () => void;
};

export default function SiTools({ cart, setCart, openCart, onGrid }: Props) {
  const si = siOf(cart);
  const [mau, setMau] = useState(false);
  const [nguon, setNguon] = useState(false);
  const cid = cart.customer?.id;

  if (si.orderId) {
    return (
      <div className="pk-sitools" data-testid="pos-si-tools">
        <span className="pk-sitool-edit">Đang sửa đơn <b>{si.orderCode ?? `#${si.orderId}`}</b>{si.orderStatus === "draft" ? " (nháp)" : ""} — sửa xong bấm lưu ở bên phải.</span>
      </div>
    );
  }

  /** Theo mẫu: mỗi chi nhánh một giỏ trong CÙNG tab; chi nhánh đầu thành chi nhánh đang xem. */
  const apMau = async (r: MauApplied) => {
    setMau(false);
    const id = Number(r.customerId);
    const cu: any = await get(`/customers/${id}`, undefined, { silent: true }).catch(() => null);
    const cust = { id, name: cu?.name ?? cart.customer?.name ?? `Khách #${id}`, phone: cu?.phone ?? null, code: cu?.code ?? null };
    const list = r.tabs.map((t) => ({ id: t.addressId, label: t.branch, lines: t.lines.map((l) => gridToLine(l).line) }));
    const build = (c: Cart): Cart => loadBranches({ ...c, customer: cust, si: { ...siOf(c), on: true, auto: id } }, list);
    const done = () => toast(`Đã mở ${list.length} chi nhánh theo mẫu “${r.tplName}” — đổi chi nhánh ở dải phía trên${r.dropped ? ` · bỏ ${r.dropped} hàng đã ngừng bán` : ""}`, "ok");
    if (cart.customer?.id === id) {
      const over = list.filter((x) => linesOf(cart, x.id) > 0);
      if (over.length && !(await confirmDialog({ title: `Mẫu sẽ thay đơn của ${over.length} chi nhánh`, message: `${over.map((x) => x.label ?? x.id).join(", ")} đã có hàng — mở theo mẫu sẽ thay các dòng đó.`, confirmLabel: "Thay bằng mẫu", cancelLabel: "Quay lại" }))) return;
      setCart(build); done(); if (list.length > 1) onGrid?.(); return;
    }
    if (!cart.lines.length && !hasOtherBranchLines(cart)) { setCart((c) => build({ ...clearOtherBranches(c), si: { ...siOf(c), addressId: "", branch: undefined } })); done(); if (list.length > 1) onGrid?.(); return; }
    // giỏ đang mở có hàng của khách khác → mở tab mới cho khách của mẫu, không đụng giỏ cũ
    if (openCart((base) => build({ ...base, si: { ...siOf(base), on: true } }))) done();
    else toast("Đã đủ số hoá đơn cùng lúc — đóng bớt một hoá đơn rồi mở theo mẫu", "error");
  };

  /** Báo giá / đơn cũ / đơn lặp: nạp dòng vào chi nhánh đang xem; báo giá thì giữ giá báo và gửi kèm quoteId khi lưu. */
  const apNguon = (ls: GridLine[], ex: { quoteId?: number; note?: string }) => {
    const conv = ls.filter((l) => l.qty > 0).map((l) => gridToLine(l, { keepPrice: !!ex.quoteId, withVat: true }));
    if (!conv.length) { toast("Nguồn này không có dòng nào có số lượng", "error"); return; }
    setCart((c) => {
      const s = siOf(c);
      return {
        ...c, lines: mergeLines(c.lines, conv.map((x) => x.line)), note: c.note || ex.note || "",
        si: { ...s, vat: { ...s.vat, ...Object.fromEntries(conv.flatMap((x) => (x.vat ? [x.vat] : []))) }, ...(ex.quoteId ? { quoteId: ex.quoteId } : {}) },
      };
    });
    toast(`Đã nạp ${conv.length} dòng${ex.quoteId ? " từ báo giá" : ""} vào ${si.branch ? `chi nhánh ${si.branch}` : "giỏ"}`, "ok");
  };

  return (
    <div className="pk-sitools" data-testid="pos-si-tools" role="group" aria-label="Nhập nhanh đơn sỉ">
      <span className="lb">Nhập nhanh</span>
      <button type="button" className="pk-sitool" data-testid="pos-si-mau" title="Chọn đơn mẫu của khách và các chi nhánh: mỗi chi nhánh một giỏ trong tab này" onClick={() => setMau(true)}>Theo mẫu</button>
      <button type="button" className="pk-sitool" data-testid="pos-si-bulk" title="Nhập nhiều đơn từ ảnh bảng đặt hàng, tin nhắn Zalo hoặc file Excel" onClick={() => navigate(`/b2b-orders/bulk${cid ? `?customerId=${cid}&date=${si.date}` : ""}`)}>Ảnh · Zalo · Excel</button>
      <button type="button" className="pk-sitool" data-testid="pos-si-nguon" title="Lấy dòng hàng từ báo giá, đơn gần đây hoặc đơn lặp của khách" onClick={() => { if (!cid) { toast("Chọn khách trước khi lấy báo giá / đơn cũ", "info"); return; } setNguon(true); }}>Báo giá / đơn cũ</button>
      <Suspense fallback={null}>
        {mau && <DatTheoMau customerId={cid ? String(cid) : ""} date={si.date} onClose={() => setMau(false)} onApply={(r) => { void apMau(r); }} />}
        {nguon && cid && <Nguon customerId={String(cid)} onClose={() => setNguon(false)} onApply={apNguon} />}
      </Suspense>
    </div>
  );
}
