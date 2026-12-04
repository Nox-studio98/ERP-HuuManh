// Trả hàng sỉ sau hoá đơn: chọn dòng, SL ≤ đã giao, lý do + xử lý hàng theo từng dòng, xem trước hoá đơn điều chỉnh.
import { useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ApiError, get, items, post } from "../../api";
import { useAsync } from "../../components/ui";
import { fmtDay, unitLabel, num } from "../../format";
import { navigate } from "../../router";
import { toast } from "../../components/toast";
import { FormDialog, HStack, VStack, useNarrow, vnd } from "./kit";

const LY_DO = [
  { value: "Hàng hư, dập", label: "Hàng hư, dập" },
  { value: "Giao sai hàng", label: "Giao sai hàng" },
  { value: "Khách đổi ý", label: "Khách đổi ý" },
  { value: "", label: "Lý do khác (nhập)" },
];
type RL = { on: boolean; qty: number; ly: string; khac: string; restock: boolean };

export default function ReturnDialog({ d, onClose, onDone }: { d: any; onClose: () => void; onDone: () => void }) {
  const nho = useNarrow();
  const delivered = (l: any) => (l.qtyMilli > 0 ? (l.deliveredMilli * l.qty) / l.qtyMilli : 0);
  const [st, setSt] = useState<Record<number, RL>>({});
  const get_ = (id: number): RL => st[id] ?? { on: false, qty: 0, ly: LY_DO[0].value, khac: "", restock: true };
  const dat = (id: number, p: Partial<RL>) => setSt({ ...st, [id]: { ...get_(id), ...p } });
  const [mode, setMode] = useState("debt");
  const [fundSel, setFundSel] = useState<Record<string, string>>({});
  // quỹ để chi hoàn tiền (cần quyền xem quỹ; không có quyền → để máy chủ chọn quỹ mặc định theo cách hoàn)
  const funds = useAsync(() => get("/funds", undefined, { silent: true }).then((r) => items<any>(r).filter((f) => f.active)).catch(() => [] as any[]), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ code: string; msg: string } | null>(null);

  const chosen = d.lines.filter((l: any) => get_(l.id).on && get_(l.id).qty > 0);
  const amount = (l: any) => { const dl = delivered(l); return dl ? Math.round((l.lineTotal * get_(l.id).qty) / dl) : 0; };
  const goods = chosen.reduce((s: number, l: any) => s + amount(l), 0);
  const vat = chosen.reduce((s: number, l: any) => s + (l.vatRateBp > 0 ? Math.round((amount(l) * l.vatRateBp) / 10000) : 0), 0);
  const quaSo = d.lines.some((l: any) => get_(l.id).on && get_(l.id).qty > delivered(l) + 1e-9);
  const thieuLyDo = chosen.some((l: any) => { const x = get_(l.id); return (x.ly || x.khac).trim().length < 2; });
  const orig = d.invoices?.find((i: any) => i.kind === "sale");
  const hoan = mode === "cash" || mode === "transfer";
  const quyLoai = (funds.data ?? []).filter((f: any) => (mode === "cash" ? f.type === "cash" : f.type !== "cash" && ["bank", "ewallet"].includes(f.type)));
  const quyId = hoan ? fundSel[mode] ?? (quyLoai[0] ? String(quyLoai[0].id) : "") : "";
  const quyChon = quyLoai.find((f: any) => String(f.id) === quyId);
  // còn nợ của hoá đơn gốc được trừ trước; phần vượt mới là tiền chi hoàn (khớp cách tính của máy chủ)
  const conNo = Math.max(orig?.outstanding ?? 0, 0);
  const giaTriTra = goods + vat;
  const truNo = hoan ? Math.min(giaTriTra, conNo) : 0;
  const soChi = hoan ? giaTriTra - truNo : 0;
  const khongCoTien = hoan && giaTriTra > 0 && soChi <= 0;
  const quaHan = err?.code === "return_too_late" || err?.code === "restock_expired" || err?.code === "restock_lot_expired";

  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const r: any = await post(`/b2b/orders/${d.id}/returns`, {
        lines: chosen.map((l: any) => { const x = get_(l.id); return { orderLineId: l.id, qty: x.qty, unit: l.unit, restock: l.isService ? false : x.restock, reason: (x.ly || x.khac).trim() }; }),
        refund: hoan && quyId ? { mode, fundId: Number(quyId) } : { mode },
      }, { silent: true });
      const hoanTin = r.refund?.status === "done" ? `. Đã chi hoàn ${vnd(r.refund.amount)}` : r.refund?.status === "pending_approval" ? `. Phiếu chi hoàn ${vnd(r.refund.amount)} chờ duyệt, duyệt xong mới chi quỹ` : "";
      toast(`Đã lập hoá đơn điều chỉnh ${r.invoice.code} (${vnd(r.invoice.total)})${hoanTin}`, "ok");
      onDone();
      if (r.invoice?.id) navigate(`/invoices?id=${r.invoice.id}`);
    } catch (e) {
      const a = e instanceof ApiError ? e : null;
      setErr({ code: a?.code ?? "", msg: (e as Error).message });
      if (a?.code === "restock_expired" || a?.code === "restock_lot_expired") setSt(Object.fromEntries(Object.entries(st).map(([k, v]) => [k, { ...v, restock: false }])));
    } finally { setBusy(false); }
  };

  const xemTruoc = (
    <Card variant="muted" padding={3}>
      <VStack gap={2}>
        <Heading level={6}>Xem trước hoá đơn điều chỉnh</Heading>
        <HStack justify="between"><Text type="supporting" size="sm">Tiền hàng hoàn</Text><Text hasTabularNumbers size="sm">{vnd(goods)}</Text></HStack>
        <HStack justify="between"><Text type="supporting" size="sm">Thuế GTGT hoàn</Text><Text hasTabularNumbers size="sm">{vnd(vat)}</Text></HStack>
        <Divider />
        <HStack justify="between"><Text weight="semibold">Giảm công nợ / số dư có</Text><Text weight="semibold" hasTabularNumbers>{vnd(goods + vat)}</Text></HStack>
        <Text type="supporting" size="xsm">{orig ? `Hoá đơn ${orig.code} giữ nguyên. ` : ""}Hệ thống lập hoá đơn điều chỉnh âm liên kết với hoá đơn gốc, thuế theo đúng dòng gốc.</Text>
      </VStack>
    </Card>
  );
  const footer = (
    <HStack gap={2} justify="end" align="center" wrap="wrap">
      {nho ? <Text weight="semibold" hasTabularNumbers>{vnd(goods + vat)}</Text> : null}
      <Button label="Bỏ qua" variant="ghost" onClick={onClose} />
      <Button label="Lập hoá đơn điều chỉnh" variant="primary" isLoading={busy} isDisabled={busy || !chosen.length || quaSo || thieuLyDo || khongCoTien || (hoan && !funds.loading && !!funds.data?.length && !quyId)} onClick={go} />
    </HStack>
  );

  return (
    <FormDialog title={`Trả hàng sỉ · ${d.code}`} subtitle={d.customerName} onClose={onClose} footer={footer} width={680} tall>
      <VStack gap={3} data-testid="return-dialog">
        <MetadataList columns="single" label={{ width: 110 }}>
          <MetadataListItem label="Hoá đơn gốc">{orig ? `${orig.code} · ${vnd(orig.total)}` : "—"} · giao {fmtDay(d.completedAt ?? d.deliveryDate)}</MetadataListItem>
          <MetadataListItem label="Chi nhánh">{d.addressLabel ?? "—"}</MetadataListItem>
        </MetadataList>
        <Banner status="info" title="Hoá đơn gốc không bị sửa" description="Quá số ngày cho phép kể từ ngày giao: cần quyền duyệt và không nhập lại kho (chọn huỷ / hao hụt). Hôm nay thuộc kỳ đã khoá: không lập được." />
        {err ? <Banner status="error" title={quaHan ? "Trả hàng quá hạn cho phép" : "Chưa lập được hoá đơn điều chỉnh"} description={err.msg} /> : null}
        {quaSo ? <Banner status="error" title="Số lượng trả vượt số đã giao" description="Sửa lại số lượng ở dòng báo lỗi." /> : null}
        <VStack gap={2}>
          {d.lines.map((l: any) => {
            const x = get_(l.id); const dl = delivered(l);
            return (
              <Card key={l.id} padding={3}>
                <VStack gap={2}>
                  <HStack justify="between" align="center" gap={2}>
                    <CheckboxInput label={l.productName} value={x.on} onChange={(v) => dat(l.id, { on: v, qty: v && !x.qty ? Math.round(dl * 1000) / 1000 : x.qty })} isDisabled={dl <= 0} />
                    <Text type="supporting" size="xsm">đã giao {Math.round(dl * 1000) / 1000} {unitLabel(l.unit)}</Text>
                  </HStack>
                  {x.on ? (
                    <HStack gap={2} wrap="wrap" align="end">
                      <NumberInput label={`SL trả (${unitLabel(l.unit)})`} size="sm" hasClear formatValue={num} value={x.qty || undefined} min={0} step={0.5} onChange={(v: number | null) => dat(l.id, { qty: v || 0 })} width={140}
                        status={x.qty > dl + 1e-9 ? { type: "error", message: `Tối đa ${Math.round(dl * 1000) / 1000}` } : undefined} />
                      <Selector label="Lý do" size="sm" value={x.ly} onChange={(v) => dat(l.id, { ly: v })} options={LY_DO} width={170} />
                      {x.ly === "" ? <TextInput label="Lý do khác" size="sm" value={x.khac} onChange={(v) => dat(l.id, { khac: v })} width={170} /> : null}
                      {l.isService ? <Text type="supporting" size="sm">Dịch vụ: không nhập kho</Text> : <Selector label="Xử lý hàng" size="sm" value={x.restock ? "kho" : "huy"} onChange={(v) => dat(l.id, { restock: v === "kho" })} width={160} options={[{ value: "kho", label: "Nhập lại kho" }, { value: "huy", label: "Huỷ / hao hụt" }]} />}
                    </HStack>
                  ) : null}
                </VStack>
              </Card>
            );
          })}
        </VStack>
        <VStack gap={2}>
          <HStack gap={2} align="center"><Heading level={6}>Cách hoàn</Heading><Badge variant="neutral" label={goods + vat > 0 ? "hoàn tiền: phần vượt còn nợ" : "chưa chọn hàng"} /></HStack>
          <RadioList label="Cách hoàn" isLabelHidden value={mode} onChange={setMode}>
            <RadioListItem value="debt" label="Trừ vào công nợ" /><RadioListItem value="keep_credit" label="Giữ số dư có cho khách" />
            <RadioListItem value="cash" label="Hoàn tiền mặt" /><RadioListItem value="transfer" label="Hoàn chuyển khoản" />
          </RadioList>
          {hoan ? (
            <Card variant="muted" padding={3}>
              <VStack gap={2}>
                {(funds.data ?? []).length ? (
                  <Selector label={mode === "cash" ? "Quỹ chi tiền mặt" : "Quỹ chuyển khoản"} size="sm" value={quyId} onChange={(v) => setFundSel({ ...fundSel, [mode]: v })} width={nho ? undefined : 260}
                    options={quyLoai.map((f: any) => ({ value: String(f.id), label: f.name }))} />
                ) : <Text type="supporting" size="xsm">Hệ thống sẽ chi từ quỹ {mode === "cash" ? "tiền mặt" : "ngân hàng"} mặc định.</Text>}
                {(funds.data ?? []).length && !quyLoai.length ? <Banner status="warning" title={`Chưa có quỹ ${mode === "cash" ? "tiền mặt" : "ngân hàng"} đang dùng`} description="Chọn cách hoàn khác hoặc thêm quỹ ở màn Sổ quỹ." /> : null}
                <HStack justify="between"><Text type="supporting" size="sm">Giá trị trả (gồm thuế)</Text><Text hasTabularNumbers size="sm">{vnd(giaTriTra)}</Text></HStack>
                <HStack justify="between"><Text type="supporting" size="sm">Trừ vào công nợ hoá đơn {orig?.code ?? ""}</Text><Text hasTabularNumbers size="sm">{vnd(truNo)}</Text></HStack>
                <HStack justify="between"><Text weight="semibold">Chi hoàn {mode === "cash" ? "tiền mặt" : "chuyển khoản"}{quyChon ? ` · ${quyChon.name}` : ""}</Text><Text weight="semibold" hasTabularNumbers>{vnd(soChi)}</Text></HStack>
                {khongCoTien ? <Banner status="warning" title="Không có tiền để hoàn" description="Hoá đơn còn nợ lớn hơn giá trị trả: trả hàng chỉ trừ vào công nợ. Chọn Trừ vào công nợ." /> : null}
                <Text type="supporting" size="xsm">Phiếu trả, hoá đơn điều chỉnh, trừ nợ và phiếu chi được ghi cùng lúc: lỗi thì không ghi gì. Chi vượt ngưỡng duyệt thì chờ duyệt, duyệt xong mới chi quỹ.</Text>
              </VStack>
            </Card>
          ) : null}
        </VStack>
        {xemTruoc}
      </VStack>
    </FormDialog>
  );
}
