import { useEffect, useState } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Token } from "@astryxdesign/core/Token";
import { Badge } from "@astryxdesign/core/Badge";
import { pixel } from "@astryxdesign/core/Table";
import { Heading } from "@astryxdesign/core/Heading";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Banner } from "@astryxdesign/core/Banner";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { ChatMessageBubble } from "@astryxdesign/core/Chat";
import { Send, Copy } from "lucide-react";
import { get, post, put } from "../../api";
import { shareOrCopy, copyToClipboard } from "../../lib/share-text";
import { toast } from "../../components/toast";
import { useAsync } from "../../components/ui";
import { useCan } from "../../store";
import { HStack, VStack, Gate, Trang, useNarrow, BangDT } from "./kit";

/** Gửi tin Zalo: chọn mẫu theo vòng đời, xem trước bằng dữ liệu thật, sửa từng lần gửi (không đổi mẫu gốc). */
export function ZaloSheet({ orderId, invoiceId, customerId, onClose, start = "order_confirm" }: { orderId?: number; invoiceId?: number; customerId?: number; onClose: () => void; start?: string }) {
  const nho = useNarrow();
  const tpls = useAsync(() => get("/b2b/message-templates"), []);
  const [m, setM] = useState(start);
  const [txt, setTxt] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    setErr("");
    post("/b2b/message-templates/render", { template: m, orderId, invoiceId, customerId }, { silent: true }).then((r: any) => setTxt(r.text)).catch((e) => setErr(e?.message ?? "Không dựng được tin"));
  }, [m, orderId, invoiceId, customerId]);
  const list: any[] = (tpls.data as any)?.templates ?? [];
  const debt = useAsync(() => (customerId && m.startsWith("reminder") ? get(`/debts/customers/${customerId}/by-branch`, undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [customerId, m]);
  const noDebt = !!customerId && m.startsWith("reminder") && !!debt.data && (debt.data as any).total <= 0;
  const noi = (
    <VStack gap={3}>
      <Heading level={4}>Gửi tin Zalo</Heading>
      {nho ? <Selector label="Mẫu tin" value={m} onChange={setM} options={list.map((t) => ({ value: t.id, label: t.label }))} />
        : <SegmentedControl label="Mẫu tin" value={m} onChange={setM} size="sm">{list.slice(0, 6).map((t) => <SegmentedControlItem key={t.id} value={t.id} label={t.label} />)}</SegmentedControl>}
      {!nho && list.length > 6 ? <Selector label="Mẫu khác" value={m} onChange={setM} options={list.map((t) => ({ value: t.id, label: t.label }))} /> : null}
      {noDebt ? <VStack gap={2}><Banner data-testid="msg-no-debt" status="info" title="Khách không còn nợ" description="Không gửi nhắc nợ khi khách không còn hoá đơn chưa thu." /><HStack><Button label="Chia sẻ qua Zalo" data-testid="msg-send" isDisabled variant="primary" /></HStack></VStack> : err ? <Banner status="warning" title="Chưa dựng được tin" description={err} /> : (
        <>
          <Card variant="muted" padding={3}><VStack gap={2}><Text type="supporting" size="xsm">Xem trước trong Zalo</Text><ChatMessageBubble name="Rau Huy Hùng" metadata="bây giờ">{txt}</ChatMessageBubble></VStack></Card>
          <TextArea label="Sửa nội dung trước khi gửi" data-testid="msg-text" value={txt} onChange={setTxt} rows={6} />
          <HStack gap={2}>
            <Button label="Chia sẻ qua Zalo" data-testid="msg-send" variant="primary" icon={<Send size={16} />} onClick={() => shareOrCopy("Rau Huy Hùng", txt)} />
            <Button label="Sao chép" icon={<Copy size={16} />} onClick={async () => toast((await copyToClipboard(txt)) ? "Đã sao chép tin nhắn" : "Không sao chép được", "ok")} />
            <Button label="Đóng" variant="ghost" onClick={onClose} />
          </HStack>
          <Text type="supporting" size="xsm">Nội dung chỉnh ở đây chỉ dùng cho lần gửi này. Chủ cửa hàng sửa mẫu gốc ở Cài đặt mẫu tin.</Text>
        </>
      )}
    </VStack>
  );
  return nho ? <BottomSheet isOpen onOpenChange={(o) => !o && onClose()} label="Gửi tin Zalo" height="tall" padding={4}>{noi}</BottomSheet>
    : <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={620}>{noi}</Dialog>;
}

/** Màn Cài đặt mẫu tin (chủ sửa; nhân viên chỉ xem). */
export function MessageTemplates() {
  const can = useCan();
  const nho = useNarrow();
  const d = useAsync(() => get("/b2b/message-templates"), []);
  const [sel, setSel] = useState("order_confirm");
  const [txt, setTxt] = useState("");
  const data: any = d.data;
  const cur = data?.templates?.find((t: any) => t.id === sel);
  useEffect(() => { if (cur) setTxt(cur.text); }, [sel, d.data]); // eslint-disable-line
  const luu = async (v: string) => {
    try { await put("/settings", { settings: { [cur.key]: v } }); toast("Đã lưu mẫu", "ok"); d.reload(); } catch { /* toast lỗi do api */ }
  };
  return (
    <Trang title="Mẫu tin Zalo" hint="Chủ cửa hàng sửa mẫu; biến cố định, không có giá vốn hay ghi chú nội bộ.">
      <Gate loading={d.loading} error={!!d.err} onRetry={d.reload}>
        <HStack gap={4} align="start" wrap="wrap">
          <VStack width={nho ? "100%" : 360} gap={2}>
            <BangDT idKey="id" hasHover data={data?.templates ?? []} onRowClick={(r: any) => setSel(r.id)} columns={[
              { key: "label", header: "Mẫu", renderCell: (r: any) => <Button label={r.label} variant={r.id === sel ? "secondary" : "ghost"} size="sm" onClick={() => setSel(r.id)} /> },
              { key: "st", header: "Trạng thái", width: pixel(110), renderCell: (r: any) => <Badge variant={r.text === r.default ? "neutral" : "info"} label={r.text === r.default ? "Mặc định" : "Đã sửa"} /> },
            ]} />
          </VStack>
          {cur && (
            <Card padding={4} width={480}>
              <VStack gap={3}>
                <Heading level={5}>Sửa mẫu: {cur.label}</Heading>
                <TextArea label="Nội dung" value={txt} onChange={setTxt} rows={7} isDisabled={!can("settings.manage")} />
                <HStack gap={1} wrap="wrap">{data.variables.map((v: any) => <Token key={v.name} label={`{${v.name}}`} size="sm" onClick={() => setTxt((x) => x + `{${v.name}}`)} />)}</HStack>
                {can("settings.manage") ? (
                  <HStack gap={2}><Button label="Lưu mẫu" variant="primary" onClick={() => luu(txt)} /><Button label="Khôi phục mặc định" variant="ghost" onClick={() => luu(cur.default)} /></HStack>
                ) : <Text type="supporting" size="xsm">Chỉ chủ cửa hàng sửa được mẫu. Nhân viên sửa từng lần gửi trong hộp “Gửi tin Zalo”.</Text>}
              </VStack>
            </Card>
          )}
        </HStack>
      </Gate>
    </Trang>
  );
}
