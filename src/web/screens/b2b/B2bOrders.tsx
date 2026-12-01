import { usePath } from "../../router";
import Recurring from "../donsi/Recurring";
import BulkImport from "./bulk/BulkImport";
import OrderList from "../donsi/OrderList";
import OrderForm from "../donsi/OrderForm";
import OrderDetail from "../donsi/OrderDetail";

/** Đơn bán sỉ: danh sách · tạo/sửa · chi tiết · nhập hàng loạt · đơn lặp (giao diện Astryx ở screens/donsi). */
export default function B2bOrders() {
  const path = usePath();
  if (/^\/b2b-orders\/bulk\/?$/.test(path)) return <BulkImport />;
  if (/^\/b2b-orders\/lap\/?$/.test(path)) return <Recurring />;
  if (/^\/b2b-orders\/moi\/?$/.test(path)) return <OrderForm />;
  const edit = path.match(/^\/b2b-orders\/(\d+)\/sua\/?$/);
  if (edit) return <OrderForm key={edit[1]} editId={Number(edit[1])} />;
  const m = path.match(/^\/b2b-orders\/(\d+)/);
  return m ? <OrderDetail id={Number(m[1])} /> : <OrderList />;
}
