import type { Page as P } from "../registry";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { Link } from "@astryxdesign/core/Link";
import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Blockquote } from "@astryxdesign/core/Blockquote";
import { SearchX, CompassIcon, RefreshCw, Clock, Scale, WifiOff } from "lucide-react";
import { ShopFrame, Page, Crumbs, ProductImage, ProductCard, SectionHead, PromiseStrip, useMobile, s } from "../shop/kit";
import { byId } from "../shop/data";

function Policy() {
  const mobile = useMobile();
  const toc = ["Thời hạn đổi trả", "Trường hợp được đổi trả", "Cân đúng ký, hoàn chênh", "Cách yêu cầu đổi trả", "Hoàn tiền"];
  return (
    <ShopFrame active="gioi-thieu">
      <Page width={1000} gap={6}>
        <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Chính sách" }, { label: "Chính sách đổi trả" }]} />
        <Grid columns={{ minWidth: 280, max: 2 }} gap={8} xstyle={mobile ? undefined : s.tocCols} align="start">
          {!mobile && (
            <VStack gap={3} xstyle={s.sticky}>
              <Text type="label" weight="semibold">Trong trang này</Text>
              {toc.map((t, i) => <Link key={t} href="#chinh-sach" color="secondary" isStandalone>{`${i + 1}. ${t}`}</Link>)}
              <Divider />
              <Text type="label" weight="semibold">Chính sách khác</Text>
              {["Chính sách giao hàng", "Chính sách bảo mật", "Điều khoản sử dụng"].map((t) => <Link key={t} href="#chinh-sach" color="secondary" isStandalone>{t}</Link>)}
            </VStack>
          )}
          <VStack gap={6}>
            <VStack gap={2}>
              <Badge variant="neutral" label="Chính sách" />
              <Heading level={1}>Chính sách đổi trả</Heading>
              <Text color="secondary">Cập nhật lần cuối: 30/11/2026</Text>
            </VStack>
            <PromiseStrip compact />
            {[
              ["Thời hạn đổi trả", "Bạn có 24 giờ kể từ khi nhận hàng để báo cho chúng tôi nếu trái cây không như ý. Càng báo sớm, chúng tôi càng dễ kiểm tra và xử lý cho bạn."],
              ["Trường hợp được đổi trả", "Trái dập nát, hư hỏng, không đúng loại đã đặt hoặc không đúng chất lượng đã mô tả khi giao. Vui lòng chụp ảnh trái cây và bao bì để chúng tôi xác nhận nhanh."],
              ["Cân đúng ký, hoàn chênh", "Mọi đơn đều được cân thực tế khi đóng gói. Nếu khối lượng thực tế chênh nhiều, chúng tôi báo bạn xác nhận trước khi giao. Nếu thiếu so với số bạn đã trả, phần chênh được hoàn lại."],
              ["Cách yêu cầu đổi trả", "Liên hệ qua số điện thoại hoặc email cửa hàng, kèm mã đơn và ảnh chụp. Chúng tôi phản hồi trong giờ làm việc."],
              ["Hoàn tiền", "Hoàn theo hình thức bạn đã thanh toán. Với chuyển khoản, chúng tôi hoàn về tài khoản bạn cung cấp."],
            ].map(([t, d], i) => (
              <VStack key={t} gap={2}><Heading level={2}>{`${i + 1}. ${t}`}</Heading><Text color="secondary" textWrap="pretty">{d}</Text></VStack>
            ))}
            <Banner status="info" title="Nội dung mẫu" description="Trang tĩnh lấy từ CMS của website; đoạn chữ ở đây chỉ minh hoạ bố cục." collapsible={false} />
          </VStack>
        </Grid>
      </Page>
    </ShopFrame>
  );
}

function Article() {
  const mobile = useMobile();
  const rel = ["xoai-hoa-loc", "cherry-my", "nho-xanh-uc"];
  return (
    <ShopFrame active="goc">
      <Page width={760} gap={6}>
        <Crumbs items={[{ label: "Trang chủ", href: "#trang-chu" }, { label: "Góc trái cây", href: "#bai-viet" }, { label: "Cách chọn táo giòn, ngọt" }]} />
        <VStack gap={3}>
          <HStack gap={2} vAlign="center"><Badge variant="success" label="Góc trái cây" /><Text type="supporting" size="sm" color="secondary">30/11/2026 · 3 phút đọc</Text></HStack>
          <Heading level={1} type="display-3" textWrap="balance">Cách chọn táo giòn, ngọt</Heading>
          <Text type="large" color="secondary" textWrap="pretty">Vài dấu hiệu đơn giản giúp bạn chọn được trái táo ngon, không cần là người sành.</Text>
        </VStack>
        <ProductImage p={byId("tao-envy")} ratio={16 / 9} />
        <VStack gap={4}>
          <Heading level={2}>Nhìn vỏ trước</Heading>
          <Text textWrap="pretty">Vỏ căng, màu đậm đều và có độ bóng tự nhiên thường là táo tươi. Tránh trái có vết lõm hoặc mềm ở một phía.</Text>
          <Blockquote>Táo ngon thường nặng tay hơn vẻ ngoài của nó.</Blockquote>
          <Heading level={2}>Cầm thử và ngửi cuống</Heading>
          <Text textWrap="pretty">Chọn trái chắc tay, cuống còn xanh và có mùi thơm nhẹ. Bài viết mẫu: nội dung thật sẽ do cửa hàng soạn trong ERP.</Text>
        </VStack>
        <Card variant="green" padding={5}>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap"><Heading level={3}>Sản phẩm trong bài</Heading><Link href="#san-pham" isStandalone>Xem sản phẩm</Link></HStack>
            <Grid columns={{ minWidth: 200, max: 2 }} gap={4}><ProductCard p={byId("tao-envy")} /><ProductCard p={byId("le-han-quoc")} /></Grid>
          </VStack>
        </Card>
        <Divider />
        <VStack gap={4}>
          <SectionHead title="Bài viết khác" />
          <Grid columns={{ minWidth: 200, max: 3 }} gap={4}>
            {rel.map((id, i) => (
              <ClickableCard key={id} label="Bài viết mẫu" href="#bai-viet" padding={3}>
                <VStack gap={3}><ProductImage p={byId(id)} ratio={4 / 3} /><Text weight="semibold">{["Xoài cát Hoà Lộc chín đúng độ", "Bảo quản cherry lâu hơn", "Nho xanh: ăn thế nào cho ngon"][i]}</Text></VStack>
              </ClickableCard>
            ))}
          </Grid>
        </VStack>
      </Page>
    </ShopFrame>
  );
}

function NotFound() {
  return (
    <ShopFrame cart={0}>
      <Page gap={8}>
        <EmptyState
          icon={<Icon icon={CompassIcon} xstyle={s.bigIcon} color="secondary" />}
          title="Không tìm thấy trang này"
          description="Đường dẫn có thể đã thay đổi hoặc không còn tồn tại. Hãy quay về trang chủ hoặc xem trái cây mới về hôm nay."
          headingLevel={1}
          actions={<HStack gap={3} wrap="wrap"><Button label="Về trang chủ" variant="primary" href="#trang-chu" /><Button label="Xem trái cây" variant="secondary" href="#danh-muc" /></HStack>}
        />
      </Page>
    </ShopFrame>
  );
}

function States() {
  const mobile = useMobile();
  const sk = (
    <VStack gap={3}>
      <Skeleton height={mobile ? 140 : 180} radius={3} />
      <Skeleton width="40%" height={12} /><Skeleton width="75%" height={18} /><Skeleton width="55%" height={12} />
      <HStack hAlign="between"><Skeleton width="45%" height={22} /><Skeleton width={32} height={32} radius="rounded" /></HStack>
    </VStack>
  );
  return (
    <ShopFrame cart={0}>
      <Page gap={8}>
        <VStack gap={2}><Heading level={1}>Trạng thái tiêu biểu</Heading><Text color="secondary">Đang tải, không có kết quả và lỗi: cùng ngôn ngữ giọng ấm, luôn có bước tiếp theo.</Text></VStack>
        <VStack gap={3}>
          <Heading level={3}>Đang tải danh sách</Heading>
          <Grid columns={{ minWidth: mobile ? 150 : 230, max: 4 }} gap={5}>{[0, 1, 2, 3].map((i) => <Card key={i} padding={3}>{sk}</Card>)}</Grid>
        </VStack>
        <Grid columns={{ minWidth: 320, max: 2 }} gap={6}>
          <Card padding={4}>
            <EmptyState isCompact icon={<Icon icon={SearchX} color="secondary" xstyle={s.midIcon} />} title="Chưa tìm thấy “mít thái”" description="Thử từ khoá ngắn hơn, hoặc xem các nhóm hàng đang có hôm nay."
              actions={<Button label="Xoá từ khoá" variant="secondary" />} />
          </Card>
          <VStack gap={3}>
            <Banner status="error" title="Chưa tải được giỏ hàng" description="Kết nối đang chập chờn. Giỏ hàng của bạn vẫn được giữ nguyên, hãy thử lại." collapsible={false} endContent={<Button label="Thử lại" variant="secondary" icon={<Icon icon={RefreshCw} />} />} />
            <Banner status="warning" title="Giá vừa được cập nhật" description="Giá một số sản phẩm đã thay đổi. Vui lòng xem lại trước khi đặt hàng." collapsible={false} endContent={<Button label="Xem giỏ hàng" variant="secondary" href="#gio-hang" />} />
            <Banner status="warning" title="Khung giờ 16:00 – 18:00 vừa hết chỗ" description="Chọn khung giờ khác để tiếp tục. Những khung còn chỗ đã được làm mới." collapsible={false} />
          </VStack>
        </Grid>
      </Page>
    </ShopFrame>
  );
}
export const pages_content: Record<string, P> = {
  "chinh-sach": { title: "Trang tĩnh: chính sách", group: "Nội dung", C: Policy },
  "bai-viet": { title: "Bài viết", group: "Nội dung", C: Article },
  "404": { title: "404", group: "Trạng thái", C: NotFound },
  "trang-thai": { title: "Trạng thái: tải / rỗng / lỗi", group: "Trạng thái", C: States },
};
