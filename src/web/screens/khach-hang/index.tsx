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
import { LoadingRows, useLoad } from "./kit";
import { getCustomer } from "./data";
import { RetailDetail } from "./RetailDetail";
import { SiDetail } from "./WholesaleDetail";

const KhachHang = lazy(() => import("./KhachHang"));
const GopTrung = lazy(() => import("./Merge"));
const GroupsPage = lazy(() => import("./Groups").then((m) => ({ default: m.NhomList })));
const GroupPage = lazy(() => import("./Groups").then((m) => ({ default: m.NhomDetail })));

function DetailPage({ id }: { id: number }) {
  const search = new URLSearchParams(useSearch());
  const r = useLoad(() => getCustomer(id), [id]);
  if (r.err) return <EmptyState title="Không tìm thấy khách hàng" description="Hồ sơ không tồn tại hoặc bạn không có quyền xem." />;
  if (!r.data) return <LoadingRows rows={5} label="Đang tải hồ sơ" />;
  const tab = search.get("tab") ?? undefined;
  if (r.data.type === "b2b") return <SiDetail id={id} initialTab={tab} />;
  return (
    <VStack gap={4}>
      <Link href="/khach-hang" onClick={(e) => { e.preventDefault(); navigate("/khach-hang?type=retail"); }}><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Tất cả khách</Text></HStack></Link>
      <RetailDetail id={id} initialTab={tab} />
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
    if (kind === "detail") { navigate("/khach-hang?type=b2b", true); return; }
    const open = q.get("open");
    navigate(`/khach-hang?type=${kind}${open ? `&open=${open}` : ""}`, true);
  }, [path, search, kind]);
  return <LoadingRows rows={3} />;
}
