// Kho: thêm một dòng vào phiếu nháp (tìm / quét hàng → chọn lô nếu cần → số lượng). Dùng cho nhập, kiểm kê, chuyển kho, huỷ, xuất nội bộ.
import { useEffect, useState } from "react";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { List, ListItem } from "@astryxdesign/core/List";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Icon } from "@astryxdesign/core/Icon";
import { Plus, ScanLine, Search } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { toast } from "../../components/toast";
import { fmtDate, qtyText, todayVN, unitLabel } from "../../format";
import { Dot, nf, type Product } from "./kit";
import { ScanField } from "./ScanField";
import { MoneyBox } from "../../components/money-box";

export const REASONS: [string, string][] = [["dap", "Dập"], ["heo", "Héo"], ["het_han", "Hết hạn"], ["hao_can", "Hao cân"], ["khac", "Khác"]];
const remain = (l: any) => l.qtyOnHandMilli ?? l.onHandMilli ?? l.remainingMilli ?? l.availableMilli;

const TITLE: Record<string, string> = { receipt: "Thêm hàng nhập", internal_use: "Thêm hàng xuất dùng", count: "Đếm lô", transfer: "Chuyển theo lô", waste: "Huỷ theo lô" };

/** `docLocationId`: chỉ lô thuộc vị trí của phiếu mới chọn được. */
export function LineAdder({ type, docId, docLocationId, onDone, onCancel }: { type: string; docId: number; docLocationId: number; onDone: () => void; onCancel: () => void }) {
  const byProduct = type === "receipt" || type === "internal_use"; // nhập / xuất nội bộ chọn mặt hàng (xuất nội bộ tự chọn lô theo FEFO)
  const [q, setQ] = useState(""), [dq, setDq] = useState(""), [scan, setScan] = useState(false);
  const [found, setFound] = useState<Product[] | null>(null);
  const [prod, setProd] = useState<Product | null>(null), [lot, setLot] = useState<any>(null), [lots, setLots] = useState<any[] | null>(null);
  const [unit, setUnit] = useState("");
  const [qty, setQty] = useState<number | undefined>(undefined), [docQty, setDocQty] = useState<number | undefined>(undefined), [cost, setCost] = useState<number | undefined>(0), [exp, setExp] = useState<string | undefined>(undefined), [reason, setReason] = useState("dap");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    if (dq.length < 1) { setFound(null); return; }
    let live = true;
    get("/products", { sort: "relevance", q: dq, limit: 8, active: 1, kind: "goods" }, { silent: true }).then((r) => { if (live) setFound(items<Product>(r)); }).catch(() => { if (live) setFound([]); });
    return () => { live = false; };
  }, [dq]);
  useEffect(() => {
    if (!prod || byProduct) { setLots(null); return; }
    let live = true;
    get("/stock/lots", { productId: prod.id }, { silent: true }).then((r) => { if (live) setLots(items<any>(r).filter((l) => l.locationId === docLocationId)); }).catch(() => { if (live) setLots([]); });
    return () => { live = false; };
  }, [prod?.id, byProduct, docLocationId]);

  const pickProduct = (p: Product, u?: string) => { setProd(p); setLot(null); setUnit(u ?? ""); setQ(""); setScan(false); };
  const onCode = async (code: string) => {
    try { const x: any = await get("/products/lookup", { code }, { silent: true }); pickProduct(x.product, x.unit?.unit); if (x.lot && !byProduct) setLot(x.lot); }
    catch { toast("Không tìm thấy mã này", "error"); }
  };
  const ready = byProduct ? !!prod : !!(prod && lot);
  const u = unit || prod?.baseUnit || "kg";
  const unitOpts = prod ? [prod.baseUnit, ...(prod.units ?? []).map((x) => x.unit).filter((x) => x !== prod.baseUnit)] : [];
  const n = qty ?? 0;
  const reset = () => { setProd(null); setLot(null); setQty(undefined); setDocQty(undefined); setCost(0); setExp(undefined); };
  const submit = async () => {
    setBusy(true);
    try {
      const body = type === "receipt" ? { productId: prod!.id, unit: u, qty: n, ...(docQty != null ? { docQty } : {}), unitCost: cost ?? 0, ...(exp ? { expiresAt: exp } : {}) }
        : type === "count" ? { lotId: lot.id, countedQty: n, unit: u }
        : type === "transfer" ? { lotId: lot.id, qty: n, unit: u }
        : type === "internal_use" ? { productId: prod!.id, qty: n, unit: u }
        : { lotId: lot.id, qty: n, unit: u, reason };
      await post(`/stock-docs/${docId}/lines`, body, { silent: true });
      toast("Đã thêm dòng", "ok"); reset(); onDone();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Không thêm được dòng", "error"); } finally { setBusy(false); }
  };

  return (
    <Card padding={4}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center"><Heading level={4}>{TITLE[type] ?? "Thêm dòng"}</Heading><Button size="sm" variant="ghost" label="Xong" onClick={onCancel} /></HStack>
        {!prod ? (<>
          <HStack gap={2} vAlign="end">
            <StackItem size="fill"><TextInput label="Tìm hàng" isLabelHidden placeholder="Tìm hàng hoặc quét mã vạch" startIcon={Search} hasClear value={q} onChange={setQ} hasAutoFocus width="100%" /></StackItem>
            <Button label="Quét mã" isIconOnly icon={<Icon icon={ScanLine} />} onClick={() => setScan((s) => !s)} />
          </HStack>
          {scan ? <ScanField onCode={onCode} autoFocus /> : null}
          {found && found.length ? <List hasDividers>{found.map((p) => <ListItem key={p.id} itemKey={String(p.id)} label={p.name} description={p.sku} onClick={() => pickProduct(p)} />)}</List> : found ? <Text type="supporting">Không tìm thấy hàng nào.</Text> : null}
        </>) : (
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <VStack gap={0.5}><Text weight="semibold">{prod.name}</Text>{lot ? <Text type="supporting" size="sm">{`Lô ${lot.lotCode} · còn ${qtyText(remain(lot), prod.baseUnit)}${lot.expiresAt ? ` · HSD ${fmtDate(lot.expiresAt)}` : ""}`}</Text> : null}</VStack>
              <Button size="sm" label="Đổi hàng" onClick={reset} />
            </HStack>
            {!byProduct && !lot ? (lots === null ? <Skeleton height={60} index={0} /> : !lots.length ? <EmptyState isCompact title="Không còn lô tồn tại vị trí này" /> : (
              <List hasDividers>{lots.map((l) => (
                <ListItem key={l.id} itemKey={String(l.id)} onClick={() => setLot(l)} label={l.lotCode} description={`HSD ${l.expiresAt ? fmtDate(l.expiresAt) : "—"}`}
                  endContent={<VStack gap={0.5} hAlign="end"><Text weight="semibold">{qtyText(remain(l), prod.baseUnit)}</Text>{l.status === "expired" || l.expired ? <Dot variant="error" label="Hết hạn" /> : l.status === "quarantine" ? <Dot variant="error" label="Cách ly" /> : null}</VStack>} />
              ))}</List>
            )) : null}
            {ready ? (<>
              <Grid columns={{ minWidth: 180 }} gap={3}>
                <NumberInput label={type === "count" ? "Số đếm thực tế" : type === "internal_use" ? "Số lượng xuất dùng" : type === "receipt" ? "Số lượng thực nhận" : "Số lượng"} value={qty} onChange={setQty} min={0} hasAutoFocus />
                <Selector label="Đơn vị" value={u} onChange={(v: string | null) => v && setUnit(v)} options={unitOpts.map((x) => ({ value: x, label: unitLabel(x) }))} />
              </Grid>
              {type === "receipt" ? (<>
                <Grid columns={{ minWidth: 180 }} gap={3}>
                  <NumberInput label="Số lượng theo chứng từ NCC" value={docQty} onChange={setDocQty} min={0} />
                  <MoneyBox label={`Giá nhập / ${unitLabel(u)} (₫)`} value={cost} onChange={setCost} min={0} />
                  <DateInput label="Hạn sử dụng" value={exp as never} onChange={(v) => setExp(v as string | undefined)} min={todayVN() as never} />
                </Grid>
                {docQty != null && n > 0 && docQty !== n ? <Banner status="warning" title={`Chênh lệch ${qtyText(Math.round((n - docQty) * 1000), u)} so với chứng từ`} container="section" collapsible={false} /> : null}
              </>) : null}
              {type === "internal_use" ? <Text type="supporting" size="sm">Hệ thống tự lấy từ lô hết hạn sớm nhất còn tồn tại vị trí kho của phiếu (FEFO); số lượng vượt tồn sẽ bị từ chối.</Text> : null}
              {type === "waste" ? (
                <SegmentedControl label="Lý do" value={reason} onChange={setReason}>{REASONS.map(([k, l]) => <SegmentedControlItem key={k} value={k} label={l} />)}</SegmentedControl>
              ) : null}
              <HStack gap={2} hAlign="end"><Button variant="primary" icon={<Icon icon={Plus} />} label="Thêm dòng" isLoading={busy} isDisabled={n <= 0 && type !== "count"} onClick={submit} /></HStack>
            </>) : null}
          </VStack>
        )}
      </VStack>
    </Card>
  );
}

