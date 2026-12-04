// Bộ định tuyến nhóm Khách hàng: /khach-hang, /khach-hang/:id, /khach-hang/gop-trung, /customer-groups, /customer-groups/:id,
// cùng các lối chuyển hướng từ địa chỉ cũ /retail-customers và /customers.
import { lazy, Suspense, useEffect } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Link } from "@astryxdesign/core/Link";
import { Icon } from "@astryxdesign/core/Icon";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { ArrowLeft } from "lucide-react";
import { navigate, usePath, useSearch } from "../../router";
import { LoadingRows } from "./kit";
import { CustomerDetail } from "./CustomerDetail";

const KhachHang = lazy(() => import("./KhachHang"));
const GopTrung = lazy(() => import("./Merge"));
const GroupsPage = lazy(() => import("./Groups").then((m) => ({ default: m.NhomList })));
const GroupPage = lazy(() => import("./Groups").then((m) => ({ default: m.NhomDetail })));

/** Một hồ sơ cho mọi khách (PR 4a). ?tab= giữ tương thích địa chỉ cũ (history → orders). */
function DetailPage({ id }: { id: number }) {
  const search = new URLSearchParams(useSearch());
  const tab = search.get("tab") ?? undefined;
  return (
    <VStack gap={4}>
      <Link href="/khach-hang" onClick={(e) => { e.preventDefault(); navigate("/khach-hang"); }}><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Tất cả khách</Text></HStack></Link>
      <CustomerDetail id={id} initialTab={tab} />
    </VStack>
  );
}

export function KhachHangRouter() {
  const path = usePath();
  const rest = path.replace(/^\/khach-hang\/?/, "");
  return (
    <Suspense fallback={<LoadingRows rows={6} />}>
      {rest === "" ? <KhachHang /> : rest === "gop-trung" ? <GopTrung /> : /^\d+$/.test(rest) ? <DetailPage id={Number(rest)} /> : <EmptyState title="Không tìm thấy trang này" />}
    </Suspense>
  );
}

export function NhomRouter() {
  const rest = usePath().replace(/^\/customer-groups\/?/, "");
  return <Suspense fallback={<LoadingRows rows={6} />}>{/^\d+$/.test(rest) ? <GroupPage id={Number(rest)} /> : <GroupsPage />}</Suspense>;
}

/** Địa chỉ cũ → màn gộp. /retail-customers?open=ID, /customers, /customers/:id. */
export function Redirect({ kind }: { kind: "retail" | "b2b" | "detail" }) {
  const path = usePath();
  const search = useSearch();
  useEffect(() => {
    const q = new URLSearchParams(search);
    const id = path.split("/")[2];
    if (id && /^\d+$/.test(id)) { navigate(`/khach-hang/${id}`, true); return; } // /customers/:id, /retail-customers/:id
    // PR 4b: không còn tách lẻ/sỉ — đường dẫn cũ về danh sách chung (không lọc theo loại đã lưu)
    if (kind === "detail") { navigate("/khach-hang", true); return; }
    const open = q.get("open");
    navigate(`/khach-hang${open ? `?open=${open}` : ""}`, true);
  }, [path, search, kind]);
  return <LoadingRows rows={3} />;
}
