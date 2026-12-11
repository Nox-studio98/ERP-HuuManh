// M8. In tem: tem sản phẩm, tem cân (EAN-13 mang khối lượng), tem lô – HSD; khổ giấy, tuỳ chọn hiển thị, số tem theo tồn / lô vừa nhập / nhập tay.
// Máy tính: một hộp thoại hai cột. Điện thoại: ba bước (Hàng, Loại tem, In). Giá vốn không bao giờ in.
import { useEffect, useMemo, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Icon } from "@astryxdesign/core/Icon";
import { FileSpreadsheet, Printer } from "lucide-react";
import { ApiError, get, items, post } from "../../api";
import { Barcode } from "../../components/Barcode";
import { downloadCsv } from "../../csv";
import { useAuth } from "../../store";
import { fmtDate, unitLabel } from "../../format";
import { Modal, nf, useNarrow, vnd, type Product } from "./kit";
import { usePrintProfile } from "../../components/print-kit";

/** Đặt @page đúng khổ tem (cuộn 50×30, 72×22: mỗi tem một trang, không lề; A4: lưới 5 cột) rồi mở hộp thoại in. */
function printLabels(paper: string) {
  let st = document.getElementById("pk-page-style") as HTMLStyleElement | null;
  if (!st) { st = document.createElement("style"); st.id = "pk-page-style"; document.head.appendChild(st); }
  st.textContent = paper === "50x30" ? "@page { size: 50mm 30mm; margin: 0; }" : paper === "72x22" ? "@page { size: 72mm 22mm; margin: 0; }" : "@page { size: A4; margin: 10mm; }";
  const el = document.querySelector<HTMLElement>(".print-area.label-sheet");
  if (!el) { window.print(); return; }
  // in riêng khối tem (sao ra <body>, tắt phần còn lại) như các mẫu in khác
  document.getElementById("pk-print-root")?.remove();
  const root = document.createElement("div");
  root.id = "pk-print-root";
  root.appendChild(el.cloneNode(true));
  document.body.appendChild(root);
  document.body.classList.add("pk-print-solo");
  window.addEventListener("afterprint", () => { root.remove(); document.body.classList.remove("pk-print-solo"); }, { once: true });
  window.print();
}

type Kind = "product" | "weight" | "lot";
const KIND_LABEL: Record<Kind, string> = { product: "Tem sản phẩm", weight: "Tem cân", lot: "Tem lô – HSD" };
const PAPERS = [{ value: "50x30", label: "Cuộn 50×30 mm" }, { value: "72x22", label: "Cuộn 72×22 mm" }, { value: "a4", label: "A4 · 65 tem" }];
const OPTS = [["price", "Giá kèm đơn vị (/kg)"], ["shop", "Tên cửa hàng"], ["origin", "Xuất xứ"], ["date", "Ngày đóng gói / HSD"]] as const;
const KEY = "hh_label_prefs";
const loadPrefs = (): { paper: string; opts: string[] } => {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? ""); if (j && typeof j.paper === "string" && Array.isArray(j.opts)) return j; } catch { /* bộ nhớ bị chặn */ }
  return { paper: "50x30", opts: ["price", "shop", "origin"] };
};

export function LabelDialog({ products: all, onClose }: { products: Product[]; onClose: () => void }) {
  const narrow = useNarrow();
  const { user } = useAuth();
  const prof = usePrintProfile();
  const shop = prof?.name || user?.storeName || "Rau Huy Hùng";
  const products = useMemo(() => all.filter((p) => p.kind !== "service"), [all]);
  const skipped = all.length - products.length;
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<Kind>("product");
  const [source, setSource] = useState("manual");
  const [copies, setCopies] = useState<Record<number, number>>(() => Object.fromEntries(products.map((p) => [p.id, 1])));
  const [weight, setWeight] = useState<number | undefined>(1);
  const [lots, setLots] = useState<Record<number, any[]> | null>(null);
  const [lotSel, setLotSel] = useState<Record<number, string>>({});
  const [prefs, setPrefs] = useState(loadPrefs);
  const [res, setRes] = useState<any>(null), [busy, setBusy] = useState(false);
  const weighable = products.length > 0 && products.every((p) => p.sellByWeight);
  const needLots = kind === "lot" || source === "lot";

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* bỏ qua */ } }, [prefs]);
  useEffect(() => {
    if (!needLots || lots) return;
    Promise.all(products.map((p) => get("/stock/lots", { productId: p.id, limit: 50 }, { silent: true }).then((r) => [p.id, items<any>(r).sort((a, b) => b.id - a.id)] as const).catch(() => [p.id, []] as const)))
      .then((e) => setLots(Object.fromEntries(e)));
  }, [needLots]); // eslint-disable-line
  const lotOf = (p: Product) => { const l = lots?.[p.id] ?? []; return l.find((x) => String(x.id) === lotSel[p.id]) ?? l[0] ?? null; };
  // "Số tem lấy theo": theo tồn / lô vừa nhập (làm tròn lên, tối đa 500); tem cân: số lần cân được
  useEffect(() => {
    if (source === "manual") return;
    const per = kind === "weight" ? Math.max(weight ?? 1, 0.001) : 1;
    setCopies(Object.fromEntries(products.map((p) => {
      const milli = source === "stock" ? p.availableMilli ?? 0 : lotOf(p)?.qtyInMilli ?? 0;
      return [p.id, Math.max(1, Math.min(500, kind === "weight" ? Math.floor(milli / 1000 / per) : Math.ceil(milli / 1000)))];
    })));
  }, [source, kind, weight, lots]); // eslint-disable-line

  const items_ = useMemo(() => products.flatMap((p): any[] => {
    const n = copies[p.id] ?? 1;
    if (kind === "lot") { const l = lotOf(p); return l ? [{ productId: p.id, kind, copies: n, lotId: l.id }] : []; }
    return [{ productId: p.id, kind, copies: n, ...(kind === "weight" ? { weightMilli: Math.round((weight ?? 0) * 1000) } : {}) }];
  }), [products, kind, copies, weight, lots, lotSel]); // eslint-disable-line
  const noLot = kind === "lot" && lots ? products.filter((p) => !lotOf(p)) : [];
  useEffect(() => {
    if ((kind === "weight" && !(weight && weight > 0)) || !items_.length || (kind === "lot" && !lots)) { setRes(null); return; }
    setBusy(true);
    const t = setTimeout(() => post("/labels/render", { items: items_ }, { silent: true }).then(setRes).catch((e) => setRes({ error: e instanceof ApiError ? e.message : "Không dựng được tem" })).finally(() => setBusy(false)), 200);
    return () => clearTimeout(t);
  }, [items_]); // eslint-disable-line

  const labels: any[] = res?.labels ?? [];
  const has = (o: string) => prefs.opts.includes(o);
  const priceText = (l: any) => (l.kind === "weight" ? (l.amount == null ? "Chưa có giá" : `${nf(l.weightMilli / 1000)} kg · ${vnd(l.amount)}`) : l.unitPrice ? `${vnd(l.unitPrice)}/${unitLabel(l.unit)}` : "Chưa có giá");
  const dateText = (l: any) => (l.kind === "lot" ? `Nhập ${fmtDate(l.receivedAt)}${l.expiresAt ? ` · HSD ${fmtDate(l.expiresAt)}` : ""}` : `Đóng gói ${fmtDate(l.printedAt)}`);
  const total = res?.total ?? 0;
  const exportRows = () => downloadCsv("tem-hang-hoa", ["Mã hàng", "Tên hàng", "Loại tem", "Mã vạch", "Số tem", "Giá bán"], labels.map((l) => [l.sku, l.name, KIND_LABEL[l.kind as Kind], l.barcode, l.copies, l.unitPrice ?? ""]));

  const lotCol = kind === "lot" ? [{ key: "lot", header: "Lô", width: pixel(170), renderCell: (p: Product) => {
    const l = lots?.[p.id] ?? [];
    return !lots ? <Skeleton height={28} index={0} /> : !l.length ? <Text type="supporting" size="sm">Chưa có lô còn tồn</Text>
      : <Selector label={`Lô của ${p.name}`} isLabelHidden size="sm" value={String(lotOf(p)?.id)} onChange={(v: string) => setLotSel((s) => ({ ...s, [p.id]: v }))} options={l.map((x) => ({ value: String(x.id), label: `${x.lotCode} · ${nf(x.qtyOnHandMilli / 1000)}` }))} />;
  } }] : [];
  const pick = (
    <VStack gap={3}>
      {skipped ? <Banner status="info" title={`${skipped} dịch vụ không có tem nên được bỏ qua`} container="section" collapsible={false} /> : null}
      <RadioList label="Số tem lấy theo" value={source} onChange={setSource} orientation="horizontal" size="sm">
        <RadioListItem value="manual" label="Nhập tay" /><RadioListItem value="stock" label="Theo tồn" /><RadioListItem value="lot" label="Lô vừa nhập" />
      </RadioList>
      <Table<Product> data={products} idKey="id" density="compact" columns={[
        { key: "name", header: "Hàng", width: proportional(3, { minWidth: 130 }) },
        ...lotCol,
        { key: "copies", header: "Số tem", width: pixel(110), renderCell: (p: Product) => <NumberInput label={`Số tem ${p.name}`} isLabelHidden size="sm" value={copies[p.id] ?? 1} onChange={(v: number | undefined) => { setSource("manual"); setCopies((c) => ({ ...c, [p.id]: Math.max(1, Math.min(500, Math.round(v ?? 1))) })); }} /> },
      ] as any} />
    </VStack>
  );
  const setup = (
    <VStack gap={3}>
      <SegmentedControl label="Loại tem" value={kind} onChange={(v: string) => setKind(v as Kind)} layout="fill">
        <SegmentedControlItem value="product" label="Sản phẩm" /><SegmentedControlItem value="weight" label="Tem cân" isDisabled={!weighable} /><SegmentedControlItem value="lot" label="Lô – HSD" />
      </SegmentedControl>
      {!weighable ? <Text type="supporting" size="sm">Tem cân chỉ chọn được khi mọi hàng đều bán theo cân.</Text> : null}
      {kind === "weight" ? <NumberInput label="Khối lượng mỗi tem (kg)" value={weight} onChange={setWeight} /> : null}
      <Grid columns={2} gap={3}>
        <Selector label="Khổ giấy" value={prefs.paper} onChange={(v: string) => setPrefs((q) => ({ ...q, paper: v }))} options={PAPERS} />
        <Selector label="Máy in" value="browser" onChange={() => {}} options={[{ value: "browser", label: "Máy in của thiết bị" }]} />
      </Grid>
      <CheckboxList label="Hiển thị trên tem" value={prefs.opts} onChange={(v: string[]) => setPrefs((q) => ({ ...q, opts: v }))} density="compact">
        {OPTS.map(([k, l]) => <CheckboxListItem key={k} value={k} label={l} />)}
      </CheckboxList>
      <Text type="supporting" size="sm">Giá vốn không bao giờ in lên tem. Tem cân mang mã hàng và khối lượng; POS tính tiền theo giá hiện hành. Chọn máy in hoặc "Lưu thành PDF" trong hộp thoại in.</Text>
    </VStack>
  );
  const preview = (
    <VStack gap={2}>
      <Heading level={4}>Xem trước</Heading>
      {res?.error ? <Banner status="error" title="Không dựng được tem" description={res.error} container="section" collapsible={false} /> : null}
      {noLot.length ? <Banner status="warning" title={`${noLot.map((p) => p.name).join(", ")} chưa có lô còn tồn nên không có tem`} container="section" collapsible={false} /> : null}
      {(res?.warnings ?? []).map((w: any, i: number) => <Banner key={i} status="warning" title={w.message} container="section" collapsible={false} />)}
      {busy && !res ? <Skeleton height={140} index={0} /> : null}
      {!busy && !res && !products.length ? <Text type="supporting">Không có hàng nào in được tem.</Text> : null}
      {labels.slice(0, 3).map((l, i) => (
        <Card key={i} variant="muted" padding={3}>
          <VStack gap={1}>
            <Text type="supporting" size="xsm">{`${KIND_LABEL[l.kind as Kind]} · ${l.copies} tem`}</Text>
            {has("shop") ? <Text weight="bold">{shop}</Text> : null}
            <Text weight="semibold">{l.name}</Text>
            {l.kind === "lot" ? <Text>{`Lô ${l.lotCode}`}</Text> : <Text type="supporting" size="sm">{l.sku}</Text>}
            {has("price") && l.kind !== "lot" ? <Heading level={3}>{priceText(l)}</Heading> : null}
            {has("date") || l.kind === "lot" ? <Text size="sm">{dateText(l)}</Text> : null}
            {has("origin") && l.origin ? <Text type="supporting" size="sm">{`Xuất xứ: ${l.origin}`}</Text> : null}
            <Barcode value={l.barcode} />
            <Text type="supporting" size="xsm">{l.barcode}</Text>
          </VStack>
        </Card>
      ))}
      {labels.length > 3 ? <Text type="supporting">{`…và ${labels.length - 3} mặt hàng khác (xem trước 3 tem đầu).`}</Text> : null}
    </VStack>
  );
  const printBtn = <Button variant="primary" label={`In ${total} tem`} icon={<Icon icon={Printer} />} isDisabled={!total} onClick={() => printLabels(prefs.paper)} />;
  const sheet = (
    // Khối chỉ hiện khi in: đủ mọi tem theo số bản, khổ giấy đã chọn (CSS .label-sheet trong app.css)
    <div className={`print-area label-sheet paper-${prefs.paper}`} aria-hidden="true">
      {labels.flatMap((l, i) => Array.from({ length: l.copies }, (_, k) => (
        <div className="label-card" key={`${i}-${k}`}>
          {has("shop") ? <div className="small">{shop}</div> : null}
          <div className="nm">{l.name}</div>
          {has("price") && l.kind !== "lot" ? <div className="price">{priceText(l)}</div> : null}
          {has("date") || l.kind === "lot" ? <div className="small">{(l.kind === "lot" ? `Lô ${l.lotCode} · ` : "") + dateText(l)}</div> : null}
          {has("origin") && l.origin ? <div className="small">{`Xuất xứ: ${l.origin}`}</div> : null}
          <Barcode value={l.barcode} />
          <div className="code">{l.barcode}</div>
        </div>
      )))}
    </div>
  );

  const subtitle = `${products.length} mặt hàng${total ? ` · ${total} tem` : ""}`;
  if (narrow) {
    return (
      <Modal onClose={onClose} width={560} title="In tem mã vạch" subtitle={subtitle}
        footer={<>
          {step > 0 ? <Button label="Quay lại" onClick={() => setStep(step - 1)} /> : <Button label="Đóng" onClick={onClose} />}
          {step < 2 ? <Button variant="primary" label="Tiếp" isDisabled={!products.length} onClick={() => setStep(step + 1)} /> : printBtn}
        </>}>
        <Stepper activeStep={step} label="In tem" density="compact"><Step step={0} label="Hàng" /><Step step={1} label="Loại tem" /><Step step={2} label="In" /></Stepper>
        {step === 0 ? pick : step === 1 ? setup : <>{preview}<Button label="Xuất file CSV" icon={<Icon icon={FileSpreadsheet} />} isDisabled={!labels.length} onClick={exportRows} /></>}
        {sheet}
      </Modal>
    );
  }
  return (
    <Modal onClose={onClose} width={960} title="In tem mã vạch" subtitle={subtitle}
      footer={<><Button variant="ghost" label="Xuất file CSV" icon={<Icon icon={FileSpreadsheet} />} isDisabled={!labels.length} onClick={exportRows} /><Button label="Đóng" onClick={onClose} />{printBtn}</>}>
      <Grid columns={{ minWidth: 340 }} gap={5}>
        <VStack gap={4}>{pick}{setup}</VStack>
        {preview}
      </Grid>
      {sheet}
    </Modal>
  );
}
