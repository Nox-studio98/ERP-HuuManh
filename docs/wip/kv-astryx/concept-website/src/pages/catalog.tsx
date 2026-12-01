import { useState } from "react";
import type { Page as P } from "../registry";
import { VStack, HStack, Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Slider } from "@astryxdesign/core/Slider";
import { Switch } from "@astryxdesign/core/Switch";
import { Token } from "@astryxdesign/core/Token";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Divider } from "@astryxdesign/core/Divider";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Search, SlidersHorizontal } from "lucide-react";
import { ShopFrame, Page, ProductCard, Crumbs, useMobile } from "../shop/kit";
import { PRODUCTS, vnd } from "../shop/data";

function Filters({ price, setPrice }: { price: [number, number]; setPrice: (v: [number, number]) => void }) {
  const groups = [...new Set(PRODUCTS.map((p) => p.group))];
  const origins = [...new Set(PRODUCTS.map((p) => p.origin.split(",")[0]))];
  return (
    <VStack gap={5}>
      <CheckboxList label="Nhóm hàng" value={["Nhiệt đới"]} onChange={() => {}} density="compact">
        {groups.map((g) => <CheckboxListItem key={g} value={g} label={g} endContent={<Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{PRODUCTS.filter((p) => p.group === g).length}</Text>} />)}
      </CheckboxList>
      <Divider />
      <CheckboxList label="Xuất xứ" value={[]} onChange={() => {}} density="compact">
        {origins.map((o) => <CheckboxListItem key={o} value={o} label={o} />)}
      </CheckboxList>
      <Divider />
      <Slider label="Khoảng giá mỗi kg" value={price} onChange={(v: any) => setPrice(v as [number, number])} min={0} max={500000} step={10000} formatValue={(v: number) => vnd(v)} valueDisplay="none" />
      <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>{vnd(price[0])} đến {vnd(price[1])}</Text>
      <Divider />
      <Switch label="Chỉ hiện hàng còn" description="Ẩn các loại đã hết" value={true} onChange={() => {}} />
    </VStack>
  );
}

function Catalog({ sheetOpen = false }: { sheetOpen?: boolean }) {
  const mobile = useMobile();
  const [open, setOpen] = useState(sheetOpen);
  const [price, setPrice] = useState<[number, number]>([0, 500000]);
  const list = PRODUCTS;
  const toolbar = (
    <VStack gap={3}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <TextInput label="Tìm trong cửa hàng" isLabelHidden type="search" placeholder="Tìm trái cây, ví dụ: cherry, táo…" startIcon={<Icon icon={Search} />} value="" onChange={() => {}} hasClear width={mobile ? "100%" : 360} />
        {mobile && <Button label="Bộ lọc" icon={<Icon icon={SlidersHorizontal} />} endContent={undefined} onClick={() => setOpen(true)} />}
        <Selector label="Sắp xếp" isLabelHidden variant="secondary" value="new" onChange={() => {}} options={[{ value: "new", label: "Hàng mới về" }, { value: "pa", label: "Giá thấp đến cao" }, { value: "pd", label: "Giá cao đến thấp" }, { value: "az", label: "Tên A đến Z" }]} />
      </HStack>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text type="supporting" size="sm" color="secondary">Đang lọc:</Text>
        <Token label="Nhiệt đới" onRemove={() => {}} />
        <Token label="Còn hàng" onRemove={() => {}} />
        <Button label="Xoá lọc" variant="ghost" size="sm" />
      </HStack>
    </VStack>
  );
  const grid = (
    <VStack gap={5}>
      {toolbar}
      <Grid columns={{ minWidth: mobile ? 150 : 230, max: 3 }} gap={mobile ? 3 : 5}>
        {list.map((p) => <ProductCard key={p.id} p={p} />)}
      </Grid>
      <HStack hAlign="center"><Pagination page={1} onChange={() => {}} totalItems={8} pageSize={12} /></HStack>
    </VStack>
  );
  return (
    <ShopFrame active="trai-cay">
      <Page gap={6}>
        <VStack gap={3}>
          <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Trái cây" }]} />
          <HStack hAlign="between" vAlign="end" gap={4}>
            <VStack gap={1}>
              <Heading level={1}>Trái cây tươi</Heading>
              <Text color="secondary">{list.length} loại, hàng về sáng nay. Giá theo kg, chốt theo cân thực tế.</Text>
            </VStack>
          </HStack>
        </VStack>
        {mobile ? grid : (
          <Layout height="auto" start={<LayoutPanel width={260}><Filters price={price} setPrice={setPrice} /></LayoutPanel>} content={<LayoutContent isScrollable={false}>{grid}</LayoutContent>} />
        )}
      </Page>
      <BottomSheet isOpen={open} onOpenChange={setOpen} label="Bộ lọc">
        <VStack gap={5}>
          <Heading level={3}>Bộ lọc</Heading>
          <Filters price={price} setPrice={setPrice} />
          <HStack gap={3}>
            <Button label="Xoá lọc" variant="secondary" size="lg" />
            <Button label={`Xem ${list.length} sản phẩm`} variant="primary" size="lg" onClick={() => setOpen(false)} />
          </HStack>
        </VStack>
      </BottomSheet>
    </ShopFrame>
  );
}
export const pages_catalog: Record<string, P> = {
  "danh-muc": { title: "Danh mục + lọc", group: "Mua sắm", C: () => <Catalog /> },
  "danh-muc-loc": { title: "Danh mục: ngăn lọc (điện thoại)", group: "Mua sắm", C: () => <Catalog sheetOpen /> },
};
