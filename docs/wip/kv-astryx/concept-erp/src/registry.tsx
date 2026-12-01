// Danh sách màn concept: mã (hash) → { title, group, C }. Mỗi agent thêm màn của mình qua file registry-<nhom>.tsx và gộp ở đây.
import type React from "react";
import { ErpFrame } from "./frame/ErpFrame";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Stack";
import TableFilter from "./pages/TableFilter";
import { pages_banLe } from "./registry-ban-le";
import { pages_donSi } from "./registry-don-si";
import { pages_hangHoa } from "./registry-hang-hoa";
import { pages_giaoDich } from "./registry-giao-dich";
import { pages_khachHang } from "./registry-khach-hang";
export type Page = { title: string; group: string; C: React.ComponentType };
function MucLuc() {
  return <ErpFrame active="/dashboard" padding={6}><VStack gap={3}><Heading level={1}>Concept ERP Rau Huy Hùng</Heading><Text>Mục lục các màn concept.</Text>
    {Object.entries(pages).map(([k, p]) => <Text key={k}><a href={"#" + k}>{p.group} · {p.title}</a></Text>)}</VStack></ErpFrame>;
}
export const pages: Record<string, Page> = {
  "muc-luc": { title: "Mục lục", group: "Chung", C: MucLuc },
  ...pages_banLe,
  ...pages_donSi,
  ...pages_hangHoa,
  ...pages_giaoDich,
  ...pages_khachHang,
  "mau-table-filter": { title: "Mẫu table-filter (gốc Astryx)", group: "Mẫu", C: () => <ErpFrame active="/orders"><TableFilter /></ErpFrame> },
};
