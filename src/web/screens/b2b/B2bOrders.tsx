import { useEffect } from "react";
import { navigate, usePath, useSearch } from "../../router";
import Recurring from "../donsi/Recurring";
import BulkImport from "./bulk/BulkImport";
import OrderList from "../donsi/OrderList";
import OrderForm from "../donsi/OrderForm";
import OrderDetail from "../donsi/OrderDetail";

/** Đơn bán sỉ: danh sách · tạo/sửa · chi tiết · nhập hàng loạt · đơn lặp (giao diện Astryx ở screens/donsi). */
export default function B2bOrders() {
  const path = usePath();
  const search = new URLSearchParams(useSearch());
  // Đơn mới đọc ?customerId= / ?date= / ?copy= / ?from=bulk lúc mở. App không còn dựng lại màn khi chỉ đổi query, nên
  // dựng lại riêng form khi các tham số này đổi (vd. "Sao chép đơn" ở cột bên của chính form, "Tạo đơn sỉ" từ hồ sơ khách).
  const formKey = ["customerId", "date", "copy", "from"].map((k) => search.get(k) ?? "").join("|");
  // "Tạo đơn" thuần (chỉ khách / ngày) đi qua màn Bán hàng chế độ Đơn sỉ; có tham số khác (copy, from, quoteId...) vẫn mở OrderForm.
  const laMoi = /^\/b2b-orders\/moi\/?$/.test(path);
  const donGian = laMoi && [...search.keys()].every((k) => k === "customerId" || k === "date");
  useEffect(() => {
    if (!donGian) return;
    const q = new URLSearchParams(search); q.set("mode", "si");
    navigate("/pos?" + [["mode", "si"], ...[...q].filter(([k]) => k !== "mode")].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"), true);
  }, [donGian]); // eslint-disable-line
  // Sửa đơn sỉ trên máy tính: mở ngay trong giỏ Bán hàng (`/pos?suaDon=:id`, gộp bán lẻ + đơn sỉ); điện thoại vẫn dùng màn sửa cũ.
  const suaM = path.match(/^\/b2b-orders\/(\d+)\/sua\/?$/);
  const suaPos = !!suaM && typeof window !== "undefined" && window.innerWidth > 768;
  useEffect(() => { if (suaPos) navigate(`/pos?suaDon=${suaM![1]}`, true); }, [suaPos, suaM?.[1]]); // eslint-disable-line
  if (donGian || suaPos) return null;
  if (/^\/b2b-orders\/bulk\/?$/.test(path)) return <BulkImport />;
  if (/^\/b2b-orders\/lap\/?$/.test(path)) return <Recurring />;
  if (/^\/b2b-orders\/moi\/?$/.test(path)) return <OrderForm key={formKey} />;
  const edit = path.match(/^\/b2b-orders\/(\d+)\/sua\/?$/);
  if (edit) return <OrderForm key={edit[1]} editId={Number(edit[1])} />;
  const m = path.match(/^\/b2b-orders\/(\d+)/);
  return m ? <OrderDetail id={Number(m[1])} /> : <OrderList />;
}
