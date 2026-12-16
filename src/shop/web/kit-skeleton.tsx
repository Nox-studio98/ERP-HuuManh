// Khung xương khi tải cho website (dùng component Astryx + token theme shop).
// Mỗi khung mô phỏng đúng bố cục trang thật để tránh nhảy bố cục (CLS) và không flash lưới sản phẩm sai route.
import type { ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Divider } from "@astryxdesign/core/Divider";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Page, s, useMobile } from "./kit";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const W = ["78%", "62%", "70%", "54%", "84%", "66%"];

/** Vùng "đang tải" cho trình đọc màn hình; các khối Skeleton bên trong đều aria-hidden. */
function Busy({ label = "Đang tải", gap = 5, children }: { label?: string; gap?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10; children: ReactNode }) {
  return label ? <VStack gap={gap} role="status" aria-label={label} aria-busy="true">{children}</VStack> : <VStack gap={gap}>{children}</VStack>;
}

/** Thẻ sản phẩm giả: cùng khung với ProductCard (ảnh 5:4 / 1:1 trên điện thoại, tên 2 dòng, giá + nút). */
export function SkProductCard({ i = 0 }: { i?: number }) {
  const compact = useMobile();
  return (
    <Card padding={compact ? 2 : 3}>
      <VStack gap={compact ? 2 : 3}>
        <AspectRatio ratio={compact ? 1 : 5 / 4}><Skeleton radius={3} index={i} /></AspectRatio>
        <VStack gap={1.5}>
          <Skeleton width="40%" height={12} index={i} />
          <Skeleton width={W[i % W.length]} height={18} index={i} />
        </VStack>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <Skeleton width="45%" height={22} index={i} />
          <Skeleton width={32} height={32} radius={2} index={i} />
        </HStack>
      </VStack>
    </Card>
  );
}

/** Lưới thẻ sản phẩm giả. */
export function SkProductGrid({ count = 8, columns, gap, label = "Đang tải sản phẩm" }: { count?: number; columns?: { minWidth: number; max?: number }; gap?: 3 | 4 | 5; label?: string }) {
  const mobile = useMobile();
  return (
    <Busy label={label}>
      <Grid columns={columns ?? { minWidth: mobile ? 150 : 230, max: 3 }} gap={gap ?? (mobile ? 3 : 5)}>
        {range(count).map((i) => <SkProductCard key={i} i={i} />)}
      </Grid>
    </Busy>
  );
}

/** Đầu trang giả: đường dẫn + tiêu đề + phụ đề. */
function SkHead({ sub = true }: { sub?: boolean }) {
  return (
    <VStack gap={3}>
      <Skeleton width={180} height={12} />
      <VStack gap={2}>
        <Skeleton width="min(320px, 70%)" height={32} />
        {sub && <Skeleton width="min(460px, 90%)" height={14} />}
      </VStack>
    </VStack>
  );
}

/** Trang chủ giả: Split Hero 2 cột + hàng nhóm hàng + lưới sản phẩm. */
export function SkHomePage() {
  const mobile = useMobile();
  return (
    <Page gap={10}>
      <Busy label="Đang tải trang chủ" gap={10}>
        <Grid columns={mobile ? 1 : 2} gap={5}>
          <VStack gap={4} padding={4}>
            <Skeleton width={160} height={24} radius="rounded" />
            <Skeleton width="90%" height={40} />
            <Skeleton width="76%" height={18} index={1} />
            <HStack gap={3}><Skeleton width={160} height={44} radius={2} index={2} /><Skeleton width={140} height={44} radius={2} index={3} /></HStack>
          </VStack>
          <AspectRatio ratio={4 / 3}><Skeleton radius={4} index={2} /></AspectRatio>
        </Grid>
        <VStack gap={4}>
          <Skeleton width={200} height={24} />
          <Grid columns={{ minWidth: 160, max: 6 }} gap={3}>{range(mobile ? 4 : 6).map((i) => <Skeleton key={i} height={64} radius={3} index={i} />)}</Grid>
        </VStack>
        <VStack gap={4}>
          <Skeleton width={220} height={24} />
          <Grid columns={{ minWidth: mobile ? 150 : 240, max: 4 }} gap={mobile ? 3 : 5}>{range(mobile ? 4 : 8).map((i) => <SkProductCard key={i} i={i} />)}</Grid>
        </VStack>
      </Busy>
    </Page>
  );
}

/** Trang chi tiết sản phẩm giả: ảnh bên trái, tên / giá / nút mua bên phải. */
export function SkProductPage() {
  const mobile = useMobile();
  return (
    <Page gap={8}>
      <Busy label="Đang tải sản phẩm">
        <Skeleton width={240} height={12} />
        <Grid columns={{ minWidth: 300, max: 2, repeat: "fit" }} gap={mobile ? 5 : 8}>
          <AspectRatio ratio={1}><Skeleton radius={4} /></AspectRatio>
          <VStack gap={5}>
            <VStack gap={2}><Skeleton width="35%" height={14} /><Skeleton width="80%" height={36} index={1} /></VStack>
            <Skeleton width="45%" height={36} index={2} />
            <Divider />
            <HStack gap={2}>{range(3).map((i) => <Skeleton key={i} width={72} height={36} radius={2} index={i + 3} />)}</HStack>
            <Skeleton height={48} radius={2} index={4} />
            <VStack gap={2}>{range(4).map((i) => <Skeleton key={i} width={W[i]} height={14} index={i + 5} />)}</VStack>
          </VStack>
        </Grid>
      </Busy>
    </Page>
  );
}

/** Trang giỏ hàng giả: 2 cột đúng bố cục (trái danh sách mặt hàng, phải thẻ tóm tắt). */
export function SkCartPage() {
  const mobile = useMobile();
  return (
    <Page gap={6}>
      <Busy label="Đang tải giỏ hàng" gap={6}>
        <SkHead sub={false} />
        <Grid columns={{ minWidth: 300, max: 2 }} gap={mobile ? 5 : 8} xstyle={mobile ? undefined : s.cartCols} align="start">
          <VStack gap={4}>
            <Skeleton height={72} radius={3} />
            {range(3).map((i) => (
              <Card key={i} padding={4}>
                <HStack gap={4} vAlign="center">
                  <Skeleton width={88} height={88} radius={3} index={i} />
                  <VStack gap={2} xstyle={s.grow}>
                    <Skeleton width={W[i]} height={18} index={i} />
                    <Skeleton width="42%" height={14} index={i} />
                    <HStack hAlign="between"><Skeleton width={110} height={32} radius={2} index={i} /><Skeleton width={80} height={20} index={i} /></HStack>
                  </VStack>
                </HStack>
              </Card>
            ))}
          </VStack>
          <Card padding={5}>
            <VStack gap={4}>
              <Skeleton width="50%" height={22} />
              <Skeleton height={40} radius={2} index={1} />
              <Skeleton height={40} radius={2} index={2} />
              <Divider />
              <HStack hAlign="between"><Skeleton width="38%" height={16} /><Skeleton width="28%" height={20} /></HStack>
              <Skeleton height={46} radius={2} index={3} />
            </VStack>
          </Card>
        </Grid>
      </Busy>
    </Page>
  );
}

/** Trang đăng nhập / đăng ký giả (Login Split 2 cột). */
export function SkAuthSplit() {
  const mobile = useMobile();
  return (
    <Page width={1080} gap={6}>
      <Busy label="Đang tải trang xác thực">
        <Card padding={0}>
          <Grid columns={mobile ? 1 : 2} gap={0}>
            <VStack gap={4} padding={mobile ? 5 : 8}>
              <Skeleton width={140} height={24} radius="rounded" />
              <Skeleton width="60%" height={32} />
              <Skeleton height={42} radius={2} index={1} />
              <Skeleton height={42} radius={2} index={2} />
              <Skeleton height={46} radius={2} index={3} />
            </VStack>
            {!mobile && <Skeleton height={520} radius={0} index={4} />}
          </Grid>
        </Card>
      </Busy>
    </Page>
  );
}

/** Danh sách giả (đơn hàng, giao dịch, sổ địa chỉ…). */
export function SkList({ rows = 4, label = "Đang tải" }: { rows?: number; label?: string }) {
  return (
    <Busy label={label} gap={3}>
      {range(rows).map((i) => (
        <Card key={i} padding={4}>
          <HStack hAlign="between" vAlign="center" gap={3}>
            <VStack gap={2} width="60%"><Skeleton width={W[i % W.length]} height={16} index={i} /><Skeleton width="50%" height={12} index={i} /></VStack>
            <Skeleton width={88} height={18} index={i} />
          </HStack>
        </Card>
      ))}
    </Busy>
  );
}

/** Khối văn bản giả (trang nội dung, bài viết). */
export function SkArticle({ label = "Đang tải nội dung" }: { label?: string }) {
  return (
    <Page width={820}>
      <Busy label={label}>
        <SkHead />
        <AspectRatio ratio={16 / 9}><Skeleton radius={4} /></AspectRatio>
        <VStack gap={2}>{range(8).map((i) => <Skeleton key={i} width={i === 7 ? "40%" : W[i % W.length]} height={14} index={i} />)}</VStack>
      </Busy>
    </Page>
  );
}

/** Trang biểu mẫu + tóm tắt giả (thanh toán, đặt sỉ). */
export function SkFormPage({ label = "Đang tải" }: { label?: string }) {
  const mobile = useMobile();
  const field = (i: number) => <VStack key={i} gap={1.5}><Skeleton width={110} height={12} index={i} /><Skeleton height={40} radius={2} index={i} /></VStack>;
  return (
    <Page>
      <Busy label={label}>
        <SkHead sub={false} />
        <Grid columns={{ minWidth: mobile ? 280 : 420, max: 2, repeat: "fit" }} gap={mobile ? 5 : 8} align="start">
          <Card padding={5}><VStack gap={4}>{range(5).map(field)}</VStack></Card>
          <Card padding={5}>
            <VStack gap={3}>
              <Skeleton width="40%" height={20} />
              {range(4).map((i) => <HStack key={i} hAlign="between"><Skeleton width="40%" height={14} index={i} /><Skeleton width="25%" height={14} index={i} /></HStack>)}
              <Divider />
              <Skeleton height={48} radius={2} index={5} />
            </VStack>
          </Card>
        </Grid>
      </Busy>
    </Page>
  );
}

/** Trang chung khi đang tải danh mục. */
export function SkPage() {
  return (
    <Page gap={6}>
      <VStack gap={6}>
        <SkHead />
        <SkProductGrid count={6} label="Đang tải trang" />
      </VStack>
    </Page>
  );
}

/** Trang danh sách giả (tài khoản, cổng NCC). */
export function SkListPage({ rows = 5, label = "Đang tải" }: { rows?: number; label?: string }) {
  return (
    <Page gap={6}>
      <Busy label={label} gap={6}>
        <SkHead sub={false} />
        <HStack gap={2}>{range(4).map((i) => <Skeleton key={i} width={96} height={36} radius={2} index={i} />)}</HStack>
        <SkList rows={rows} label="" />
      </Busy>
    </Page>
  );
}

/** Chi tiết đơn giả (theo dõi đơn, đơn của tôi). Không bọc Page. */
export function SkOrder({ label = "Đang tải đơn hàng" }: { label?: string }) {
  return (
    <Busy label={label}>
      <VStack gap={2}><Skeleton width="min(280px, 70%)" height={28} /><Skeleton width="min(380px, 90%)" height={14} /></VStack>
      <Card padding={4}><HStack gap={3} hAlign="between">{range(4).map((i) => <VStack key={i} gap={2} hAlign="center" width="22%"><Skeleton width={28} height={28} radius="rounded" index={i} /><Skeleton width="80%" height={12} index={i} /></VStack>)}</HStack></Card>
      <SkList rows={3} label="" />
      <Card padding={4}><VStack gap={3}>{range(3).map((i) => <HStack key={i} hAlign="between"><Skeleton width="35%" height={14} index={i} /><Skeleton width="22%" height={14} index={i} /></HStack>)}</VStack></Card>
    </Busy>
  );
}
