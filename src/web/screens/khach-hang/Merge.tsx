// Gộp khách trùng: phát hiện trùng theo SĐT / tên, so sánh hai hồ sơ trước khi gộp; lẻ–sỉ cùng người thì Liên kết (không gộp).
import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { TextArea } from "@astryxdesign/core/TextArea";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Item } from "@astryxdesign/core/Item";
import { List } from "@astryxdesign/core/List";
import { Card } from "@astryxdesign/core/Card";
import { Link } from "@astryxdesign/core/Link";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ArrowLeft, ArrowLeftRight, Merge, CheckCircle2, Copy, Link2 } from "lucide-react";
import { get, post } from "../../api";
import { toast } from "../../components/toast";
import { navigate, useSearchChange } from "../../router";
import { useCan } from "../../store";
import { ErrorBanner, LoadingRows, PageTitle, useCompact, useLoad } from "./kit";

type Side = any;
function Profile({ title, tone, p }: { title: string; tone: "keep" | "stop"; p: Side }) {
  return (
    <Card variant={tone === "keep" ? "muted" : "default"} padding={3}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" justify="between"><Heading level={4}>{title}</Heading><Badge label={tone === "keep" ? "Giữ lại" : "Sẽ ngừng"} variant={tone === "keep" ? "success" : "warning"} /></HStack>
        <VStack gap={0}><Text weight="semibold">{p.name}</Text><Text type="supporting">{p.code}</Text></VStack>
        <MetadataList columns={1} label={{ width: 110 }}>
          <MetadataListItem label="Điện thoại">{p.phone ?? "—"}</MetadataListItem>
          <MetadataListItem label="Số đơn">{p.orders}</MetadataListItem>
          <MetadataListItem label="Điểm">{p.points}</MetadataListItem>
          <MetadataListItem label="Tài khoản web">{p.shopAccounts ? `${p.shopAccounts} tài khoản` : "Chưa có"}</MetadataListItem>
          <MetadataListItem label="Voucher">{p.vouchers}</MetadataListItem>
          <MetadataListItem label="Công nợ">{p.hasUnpaidInvoices ? "Còn hoá đơn chưa trả hết" : "Không có"}</MetadataListItem>
        </MetadataList>
      </VStack>
    </Card>
  );
}

const WHY: Record<string, string> = { phone: "Cùng số điện thoại", tax_code: "Cùng mã số thuế", name: "Cùng tên" };

export default function GopTrung() {
  const compact = useCompact();
  const can = useCan();
  const qs = new URLSearchParams(location.search);
  const dup = useLoad(() => get<any>("/customers/duplicates"), []);
  const [pair, setPair] = useState<{ src: number; dst: number } | null>(qs.get("nguon") && qs.get("dich") ? { src: Number(qs.get("nguon")), dst: Number(qs.get("dich")) } : null);
  const [why, setWhy] = useState("");
  useSearchChange((p, changed) => { if ((changed("nguon") || changed("dich")) && p.get("nguon") && p.get("dich")) setPair({ src: Number(p.get("nguon")), dst: Number(p.get("dich")) }); });
  const [busy, setBusy] = useState(false);
  const pv = useLoad(async () => (pair ? await get<any>("/customers/merge-preview", { sourceId: pair.src, targetId: pair.dst }) : null), [pair?.src, pair?.dst]);
  const clusters: any[] = dup.data?.items ?? [];
  const pick = (c: any) => { const [a, b] = c.customers; setPair({ src: b.id, dst: a.id }); setWhy(c.reason === "phone" ? "Cùng một khách, trùng số điện thoại" : c.reason === "tax_code" ? "Cùng một công ty, trùng mã số thuế" : ""); };
  useEffect(() => { if (!pair && clusters.length && !qs.get("nguon")) pick(clusters[0]); }, [clusters.length]); // eslint-disable-line
  useEffect(() => { if (pair && !why) setWhy("Cùng một khách, trùng số điện thoại"); }, [pair?.src]); // eslint-disable-line
  const d = pv.data;
  const doMerge = async () => {
    if (!d) return;
    setBusy(true);
    try {
      const r = await post<any>(`/retail-customers/${d.source.id}/merge`, { targetId: d.target.id, version: d.source.version, targetVersion: d.target.version, reason: why.trim() });
      toast(`Đã gộp: chuyển ${r.ordersMoved} đơn, ${r.pointsMoved} điểm`, "ok");
      setPair(null); dup.reload();
      navigate(`/khach-hang/${d.target.id}`);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  // Không muốn gộp (VD hai hồ sơ cố ý tách: công ty và cá nhân chủ quán) → liên kết để bỏ khỏi danh sách nghi trùng
  const doLink = async () => {
    if (!d) return;
    setBusy(true);
    try { await post(`/customers/${d.target.id}/link-retail`, { retailId: d.source.id, version: d.target.version }); toast("Đã liên kết hai hồ sơ", "ok"); setPair(null); dup.reload(); } catch { /* toast */ } finally { setBusy(false); }
  };
  const list = (
    <VStack gap={2} padding={compact ? 0 : 0}>
      <Heading level={3}>Cặp nghi trùng ({dup.data?.total ?? 0})</Heading>
      <List hasDividers edge="bleed">
        {clusters.map((c, n) => <Item key={n} label={c.customers.map((x: any) => x.name).join(" và ")} description={`${WHY[c.reason] ?? c.reason} · ${c.key}`} isSelected={!!pair && c.customers.some((x: any) => x.id === pair.src) && c.customers.some((x: any) => x.id === pair.dst)} onClick={() => pick(c)} />)}
      </List>
      <Text type="supporting">Gộp được mọi khách. Muốn giữ hai hồ sơ riêng (công ty và cá nhân chủ quán), dùng liên kết.</Text>
    </VStack>
  );
  if (!can("b2b.write")) return <EmptyState title="Bạn không có quyền gộp khách" />;
  return (
    <VStack gap={4}>
      <PageTitle
        back={<Link href="/khach-hang" onClick={(e) => { e.preventDefault(); navigate("/khach-hang"); }}><HStack gap={1} vAlign="center"><Icon icon={ArrowLeft} size="sm" /><Text type="supporting">Tất cả khách</Text></HStack></Link>}
        title="Gộp khách trùng" sub="Phát hiện trùng theo số điện thoại, mã số thuế và tên; so sánh hai hồ sơ trước khi gộp"
        actions={<Button label="Quét lại" size="sm" icon={<Icon icon={Copy} />} onClick={dup.reload} />} />
      {dup.err ? <ErrorBanner err={dup.err} onRetry={dup.reload} /> : dup.loading && !dup.data ? <LoadingRows rows={4} /> : clusters.length === 0 && !pair ? (
        <EmptyState icon={<Icon icon={CheckCircle2} size="lg" />} title="Không phát hiện khách trùng" description="Mọi số điện thoại khách đang hoạt động đều khác nhau. Quét lại sau khi nhập file." />
      ) : (
        <HStack gap={5} vAlign="start">
          {!compact ? <VStack width={320}>{list}</VStack> : null}
          <VStack gap={4} width="100%">
            {compact ? list : null}
            {pv.loading && pair ? <LoadingRows rows={3} /> : pv.err ? <ErrorBanner err={pv.err} onRetry={pv.reload} /> : !d ? <EmptyState isCompact title="Chọn một cặp để so sánh" /> : (
              <VStack gap={4}>
                <Grid columns={{ minWidth: 300, max: 2 }} gap={3}>
                  <Profile title="Hồ sơ giữ lại" tone="keep" p={d.target} />
                  <Profile title="Hồ sơ sẽ ngừng" tone="stop" p={d.source} />
                </Grid>
                <HStack><Button label="Đổi bên giữ lại" size="sm" icon={<Icon icon={ArrowLeftRight} />} onClick={() => setPair({ src: d.target.id, dst: d.source.id })} /></HStack>
                <Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
                  <VStack gap={3}>
                    <Heading level={3}>Sau khi gộp</Heading>
                    <MetadataList columns={1} label={{ width: 120 }}>
                      <MetadataListItem label="Số đơn">{d.result.orders}</MetadataListItem>
                      <MetadataListItem label="Điểm">{d.result.points}</MetadataListItem>
                      <MetadataListItem label="Tài khoản web">{d.result.shopAccounts}</MetadataListItem>
                      <MetadataListItem label="Voucher">{d.result.vouchers}</MetadataListItem>
                      {d.result.b2bDocs ? <MetadataListItem label="Báo giá, đơn lặp">{d.result.b2bDocs}</MetadataListItem> : null}
                    </MetadataList>
                  </VStack>
                  <VStack gap={3}>
                    {d.blockers.length ? (
                      d.blockers.map((b: any) => <Banner key={b.code} status="error" title={`Không gộp được: ${b.message}`} collapsible={false}
                        endContent={b.code === "has_unpaid_invoices" ? <Button label="Thu nợ rồi gộp" size="sm" onClick={() => navigate(`/khach-hang/${d.source.id}?tab=debt`)} /> : undefined} />)
                    ) : (
                      <Banner status="warning" title="Hồ sơ ngừng sẽ chuyển sang khách đã gộp" description="Đơn, sổ điểm, chi nhánh, người liên hệ, giá riêng, báo giá, đơn lặp, voucher và tài khoản web chuyển sang hồ sơ giữ lại; hồ sơ cũ giữ lịch sử, không xoá. Thao tác ghi nhật ký và không hoàn tác." collapsible={false} />
                    )}
                    <TextArea label="Lý do gộp" isRequired rows={2} value={why} onChange={setWhy} />
                    <HStack gap={2} wrap="wrap">
                      <Button label="Gộp hai hồ sơ" variant="primary" icon={<Icon icon={Merge} />} isLoading={busy} isDisabled={!d.canMerge || why.trim().length < 3} onClick={doMerge} />
                      <Button label="Chỉ liên kết, không gộp" variant="ghost" icon={<Icon icon={Link2} />} isLoading={busy} onClick={doLink} />
                    </HStack>
                  </VStack>
                </Grid>
              </VStack>
            )}
          </VStack>
        </HStack>
      )}
    </VStack>
  );
}
