// Danh sách màn concept: mã (hash) → { title, group, C }.
import type React from "react";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Item } from "@astryxdesign/core/Item";
import { Divider } from "@astryxdesign/core/Divider";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { ChevronRight } from "lucide-react";
import { ShopFrame, Page } from "./shop/kit";
import { pages_home } from "./pages/home";
import { pages_catalog } from "./pages/catalog";
import { pages_product } from "./pages/product";
import { pages_cart } from "./pages/cart";
import { pages_checkout } from "./pages/checkout";
import { pages_order } from "./pages/order";
import { pages_account } from "./pages/account";
import { pages_b2b } from "./pages/b2b";
import { pages_content } from "./pages/content";
export type Page = { title: string; group: string; C: React.ComponentType };

function MucLuc() {
  const groups: Record<string, [string, Page][]> = {};
  Object.entries(pages).filter(([k]) => k !== "muc-luc").forEach(([k, p]) => { (groups[p.group] ||= []).push([k, p]); });
  return (
    <ShopFrame cart={3}>
      <Page gap={6}>
        <VStack gap={2}>
          <Heading level={1}>Concept website Rau Huy Hùng</Heading>
          <Text color="secondary">Mục lục các màn, dựng bằng thư viện Astryx. Mỗi màn xem được ở máy tính (1440) và điện thoại (390).</Text>
        </VStack>
        <Banner status="info" title="Dữ liệu mẫu" description="Giá sản phẩm theo yêu cầu của chủ; ngưỡng miễn phí giao, phí giao, hạn mức COD, điểm thưởng và giá sỉ là số minh hoạ. Tên pháp lý, MST, tài khoản ngân hàng để dạng [GIỮ CHỖ]." collapsible={false} />
        <Grid columns={{ minWidth: 320, max: 2 }} gap={5}>
          {Object.entries(groups).map(([g, list]) => (
            <Card key={g} padding={0}>
              <VStack gap={0}>
                <VStack padding={4}><Heading level={3}>{g}</Heading></VStack>
                {list.map(([k, p]) => (
                  <VStack key={k} gap={0}><Divider /><Item href={"#" + k} label={p.title} description={"#" + k} endContent={<Icon icon={ChevronRight} color="secondary" />} /></VStack>
                ))}
              </VStack>
            </Card>
          ))}
        </Grid>
      </Page>
    </ShopFrame>
  );
}
export const pages: Record<string, Page> = {
  "muc-luc": { title: "Mục lục", group: "Chung", C: MucLuc },
  ...pages_home, ...pages_catalog, ...pages_product, ...pages_cart, ...pages_checkout, ...pages_order,
  ...pages_account, ...pages_b2b, ...pages_content,
};
