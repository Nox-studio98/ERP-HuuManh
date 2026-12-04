import { useEffect, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Token } from "@astryxdesign/core/Token";
import { Switch } from "@astryxdesign/core/Switch";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Grid } from "@astryxdesign/core/Grid";
import { ApiError, del, get, items, post, put } from "../../../api";
import { useAsync, useDebounced } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { fmtDateTime, unitLabel } from "../../../format";
import { useCan } from "../../../store";
import { Gate, FormDialog, HStack, VStack, useNarrow } from "../../donsi/kit";
import type { ProductLite } from "../kit";
import { ProductPickDialog } from "./AxParts";
import { QuickProduct, type NewProduct } from "./QuickProduct";
import { SkeletonRows } from "../../../components/skeleton";

type Sub = "unmatched" | "dictionary" | "customer";

const errMsg = (e: unknown, fb: string) => (e instanceof ApiError ? e.message : fb);

/**
 * Thẻ "Quy chuẩn tên gọi": tên chưa nhận ra · từ điển · tên riêng theo khách; cột phải: Thử nhận dạng + công tắc quy tắc tự hiểu.
 * Sửa từ điển cần products.write (chủ, quản lý); tạo SP mới cần thêm prices.write. Không có quyền thì chỉ xem.
 */
export default function NamingTab({ onChanged }: { onChanged?: () => void }) {
  const can = useCan();
  const nho = useNarrow();
  const canEdit = can("products.write");
  const [sub, setSub] = useState<Sub>("unmatched");
  const summary = useAsync(() => get("/bulk-import/summary", undefined, { silent: true }).catch(() => null), []);
  const [addOpen, setAddOpen] = useState(false);
  const refresh = () => { summary.reload(); onChanged?.(); };
  const s = summary.data;
  return (
    <VStack gap={3} data-testid="naming-tab">
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <SegmentedControl label="Mục quy chuẩn" value={sub} onChange={(v) => setSub(v as Sub)} size="sm">
          <SegmentedControlItem value="unmatched" label={`Tên chưa nhận ra${s ? ` · ${s.unmatched}` : ""}`} />
          <SegmentedControlItem value="dictionary" label={`Từ điển${s ? ` · ${s.dictionary} tên` : ""}`} />
          <SegmentedControlItem value="customer" label={`Tên riêng theo khách${s ? ` · ${s.customerAliases}` : ""}`} />
        </SegmentedControl>
        {canEdit && <Button label="+ Thêm tên gọi" variant="primary" onClick={() => setAddOpen(true)} />}
      </HStack>
      <Grid columns={nho ? 1 : { minWidth: 280, repeat: "fit" }} gap={4}>
        <VStack gap={3}>
          {sub === "unmatched" && <Unmatched canEdit={canEdit} canCreate={canEdit && can("prices.write")} onChanged={refresh} />}
          {sub === "dictionary" && <Dictionary canEdit={canEdit} onChanged={refresh} version={summary.data?.dictionary} />}
          {sub === "customer" && <CustomerAliases canEdit={canEdit} onChanged={refresh} />}
        </VStack>
        <VStack gap={3}>
          <TryRecognize />
          <Rules canEdit={canEdit} />
          <Card padding={3} variant="muted"><Text type="supporting" size="sm">Ai thêm được: <Text weight="semibold">chủ, quản lý</Text>. Khi nhân viên chọn sản phẩm cho tên lạ lúc nhập đơn, tên đó vào mục “Tên riêng theo khách”; chủ bấm một nút để nâng lên dùng chung.</Text></Card>
        </VStack>
      </Grid>
      {addOpen && <AddAliasDialog onClose={() => setAddOpen(false)} onDone={() => { setAddOpen(false); setSub("dictionary"); refresh(); }} />}
    </VStack>
  );
}

// ---------------------------------------------------------------- Tên chưa nhận ra

function Unmatched({ canEdit, canCreate, onChanged }: { canEdit: boolean; canCreate: boolean; onChanged: () => void }) {
  const list = useAsync(() => get("/bulk-import/unmatched", undefined, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), []);
  const [picking, setPicking] = useState<any>(null);
  const [quick, setQuick] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const resolve = async (u: any, productId: number) => {
    setBusy(u.nameNorm);
    try { await post("/bulk-import/unmatched/resolve", { nameNorm: u.nameNorm, productId }, { silent: true }); toast(`Đã ghép “${u.name}”`, "ok"); list.reload(); onChanged(); }
    catch (e) { toast(errMsg(e, "Không ghép được"), "error"); } finally { setBusy(""); }
  };
  const dismiss = async (u: any) => {
    setBusy(u.nameNorm);
    try { await post("/bulk-import/unmatched/dismiss", { nameNorm: u.nameNorm }, { silent: true }); list.reload(); onChanged(); }
    catch (e) { toast(errMsg(e, "Không xử lý được"), "error"); } finally { setBusy(""); }
  };
  const rows = list.data ?? [];
  return (
    <VStack gap={2}>
      <VStack gap={0}><Heading level={5}>Tên khách nhắn mà hệ thống chưa chắc</Heading><Text type="supporting" size="xsm">gom từ các đơn đã nhập</Text></VStack>
      <Gate loading={list.loading && !list.data} empty={!rows.length} emptyTitle="Không có tên nào đang chờ" emptyHint="Tên lạ khách nhắn sẽ được gom về đây sau khi nhập đơn.">
        {rows.map((u: any) => {
          const top = u.candidates?.[0];
          return (
            <Card padding={3} key={u.nameNorm} data-testid="unmatched-item">
              <VStack gap={2}>
                <VStack gap={0}>
                  <Heading level={6}>“{u.name}”</Heading>
                  <Text type="supporting" size="xsm">Gặp {u.seenCount} lần · {u.customerCount} khách · gần nhất {fmtDateTime(u.lastSeenAt)}{u.status === "missing" ? " · chưa có trong danh mục" : ""}</Text>
                </VStack>
                {u.candidates?.length > 0 && (
                  <HStack gap={1} wrap="wrap">
                    {u.candidates.map((c: any, i: number) => <Token key={c.productId} size="sm" label={`${c.name} ${u.status === "choose" ? "" : "giống "}${c.score}%`} color={i === 0 && u.status !== "choose" ? "blue" : "default"} />)}
                  </HStack>
                )}
                {canEdit ? (
                  <HStack gap={2} wrap="wrap" align="center">
                    {top && u.status !== "choose" && <Button size="sm" variant="primary" isLoading={busy === u.nameNorm} label={`Là “${top.name}”`} onClick={() => resolve(u, top.productId)} />}
                    {top && <Button size="sm" variant="ghost" label={u.status === "choose" ? "Chọn…" : "Khác…"} onClick={() => setPicking(u)} />}
                    {!top && <Button size="sm" variant="ghost" label="Ghép vào SP…" onClick={() => setPicking(u)} />}
                    {canCreate && <Button size="sm" label="Tạo SP mới" onClick={() => setQuick(quick === u.nameNorm ? null : u.nameNorm)} />}
                    {u.status === "choose" ? <Button size="sm" variant="ghost" isLoading={busy === u.nameNorm} label="Để chọn theo từng khách" onClick={() => dismiss(u)} /> : <Button size="sm" variant="ghost" label="Bỏ qua" onClick={() => dismiss(u)} />}
                  </HStack>
                ) : <Text type="supporting" size="sm">Chủ / quản lý xử lý mục này.</Text>}
                {quick === u.nameNorm && <QuickProduct initialName={u.name} cta="Tạo & ghép" onCancel={() => setQuick(null)} onCreated={async (p: NewProduct) => { setQuick(null); await resolve(u, p.id); }} />}
              </VStack>
            </Card>
          );
        })}
      </Gate>
      <ProductPickDialog open={!!picking} onClose={() => setPicking(null)} onPick={(p: ProductLite) => { const u = picking; setPicking(null); if (u) void resolve(u, p.id); }} />
    </VStack>
  );
}

// ---------------------------------------------------------------- Từ điển

function Dictionary({ canEdit, onChanged, version }: { canEdit: boolean; onChanged: () => void; version?: number }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const list = useAsync(() => get("/bulk-import/dictionary", dq ? { q: dq } : undefined, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), [dq, version]);
  const [adding, setAdding] = useState<number | null>(null);
  const [txt, setTxt] = useState("");
  const add = async (productId: number) => {
    if (!txt.trim()) return;
    try {
      const r = await post("/bulk-import/dictionary", { productId, alias: txt.trim() }, { silent: true });
      if (r?.alsoUsedBy) toast(`Tên này cũng là tên gọi của “${r.alsoUsedBy}” — khi gặp sẽ hỏi chọn`, "info");
      setTxt(""); setAdding(null); list.reload(); onChanged();
    } catch (e) { toast(errMsg(e, "Không thêm được"), "error"); }
  };
  const remove = async (productId: number, norm: string) => {
    try { await del(`/bulk-import/dictionary/${productId}/${encodeURIComponent(norm)}`, undefined, { silent: true }); list.reload(); onChanged(); }
    catch (e) { toast(errMsg(e, "Không xoá được"), "error"); }
  };
  const rows = list.data ?? [];
  return (
    <VStack gap={2}>
      <HStack justify="between" align="center" wrap="wrap" gap={2}>
        <Heading level={5}>Từ điển tên gọi</Heading>
        <VStack width="100%" maxWidth={320}><TextInput label="Tìm trong từ điển" isLabelHidden startIcon="search" hasClear value={q} onChange={setQ} width="100%" placeholder="Tìm sản phẩm hoặc tên gọi…" /></VStack>
      </HStack>
      <Gate loading={list.loading && !list.data} empty={!rows.length} emptyTitle={q ? "Không tìm thấy" : "Từ điển còn trống"} emptyHint={q ? "Thử từ khoá khác." : "Bấm “+ Thêm tên gọi” để khai tên khách hay gọi cho từng sản phẩm."}>
        {rows.map((p: any) => (
          <Card padding={3} key={p.productId} data-testid="dict-item">
            <VStack gap={2}>
              <VStack gap={0}><Heading level={6}>{p.name}</Heading><Text type="supporting" size="xsm">{p.groupName ?? "Chưa có nhóm"} · {unitLabel(p.baseUnit)}</Text></VStack>
              <HStack gap={1} wrap="wrap" align="center">
                {p.aliases.map((a: any) => <Token key={a.aliasNorm} size="sm" label={a.alias} onRemove={canEdit ? () => remove(p.productId, a.aliasNorm) : undefined} />)}
                {p.customerAliases.map((a: any, i: number) => <Token key={i} size="sm" color="purple" label={`“${a.alias}” · chỉ ${a.customerName}`} />)}
                {canEdit && (adding === p.productId ? (
                  <HStack gap={1} align="end">
                    <TextInput label="Tên gọi mới" isLabelHidden hasAutoFocus size="sm" value={txt} onChange={setTxt} placeholder="tên gọi mới" width={170}
                      onKeyDown={(e: any) => { if (e.key === "Enter") void add(p.productId); if (e.key === "Escape") setAdding(null); }} />
                    <Button size="sm" label="Thêm" isDisabled={!txt.trim()} onClick={() => add(p.productId)} />
                  </HStack>
                ) : <Button size="sm" variant="ghost" label="+ thêm" onClick={() => { setAdding(p.productId); setTxt(""); }} />)}
                {!p.aliases.length && !p.customerAliases.length && !canEdit && <Text type="supporting" size="xsm">Chưa có tên gọi</Text>}
              </HStack>
            </VStack>
          </Card>
        ))}
      </Gate>
    </VStack>
  );
}

// ---------------------------------------------------------------- Tên riêng theo khách

function CustomerAliases({ canEdit, onChanged }: { canEdit: boolean; onChanged: () => void }) {
  const nho = useNarrow();
  const custs = useAsync(() => get("/customers", { status: "active", limit: 200 }, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), []);
  const [cust, setCust] = useState("");
  const list = useAsync(() => get("/bulk-import/customer-aliases", cust ? { customerId: cust } : undefined, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), [cust]);
  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    try { await fn(); toast(okMsg, "ok"); list.reload(); onChanged(); } catch (e) { toast(errMsg(e, "Không xử lý được"), "error"); }
  };
  const rows = (list.data ?? []).map((r: any) => ({ ...r, k: `${r.customerId}:${r.aliasNorm}` }));
  const acts = (r: any) => canEdit ? (
    <HStack gap={1} wrap="wrap" justify="end">
      <Button size="sm" label="Dùng chung" onClick={() => act(() => post("/bulk-import/customer-aliases/promote", { customerId: r.customerId, aliasNorm: r.aliasNorm }, { silent: true }), `Đã nâng “${r.alias}” lên dùng chung`)} />
      <Button size="sm" variant="ghost" label="Xoá" onClick={() => act(() => del(`/bulk-import/customer-aliases/${r.customerId}/${encodeURIComponent(r.aliasNorm)}`, undefined, { silent: true }), "Đã xoá")} />
    </HStack>
  ) : null;
  return (
    <VStack gap={2}>
      <HStack justify="between" align="center" wrap="wrap" gap={2}>
        <Heading level={5}>Tên riêng theo khách</Heading>
        <Selector label="Khách" isLabelHidden hasSearch value={cust} onChange={setCust} width={260} options={[{ value: "", label: "Tất cả khách" }, ...(custs.data ?? []).map((c: any) => ({ value: String(c.id), label: c.name }))]} />
      </HStack>
      <Gate loading={list.loading && !list.data} empty={!rows.length} emptyTitle="Chưa có tên riêng nào" emptyHint="Khi nhân viên chọn sản phẩm cho tên lạ lúc nhập đơn (bật “Nhớ cho khách này”), tên đó hiện ở đây.">
        {nho ? (
          <VStack gap={2}>{rows.map((r: any) => (
            <Card key={r.k} padding={3}><VStack gap={1}>
              <Text weight="semibold">“{r.alias}” → {r.productName}</Text>
              <Text type="supporting" size="xsm">{r.customerName}{r.unit ? ` · ${unitLabel(r.unit)}` : ""} · {r.uses} lần</Text>
              {acts(r)}
            </VStack></Card>))}</VStack>
        ) : (
          <Table data={rows} idKey="k" density="compact" columns={[
            { key: "alias", header: "Khách gọi", width: proportional(2, { minWidth: 120 }), renderCell: (r: any) => <Text weight="semibold">“{r.alias}”</Text> },
            { key: "productName", header: "Sản phẩm", width: proportional(2, { minWidth: 120 }) },
            { key: "customerName", header: "Khách", width: proportional(2, { minWidth: 120 }) },
            { key: "unit", header: "Đơn vị", width: pixel(80), renderCell: (r: any) => <Text>{r.unit ? unitLabel(r.unit) : "—"}</Text> },
            { key: "uses", header: "Số lần", align: "end", width: pixel(80) },
            { key: "x", header: "", width: pixel(190), renderCell: acts },
          ] as any} />
        )}
      </Gate>
    </VStack>
  );
}

// ---------------------------------------------------------------- Thử nhận dạng

function TryRecognize() {
  const [txt, setTxt] = useState("");
  const dq = useDebounced(txt, 300);
  const [res, setRes] = useState<any>(null);
  useEffect(() => {
    if (!dq.trim()) { setRes(null); return; }
    let live = true;
    post("/bulk-import/parse-chat", { text: dq }, { silent: true }).then((r) => live && setRes(r.lines?.[0] ?? null)).catch(() => live && setRes(null));
    return () => { live = false; };
  }, [dq]);
  const qty = res && res.qtyInput != null ? `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(res.unit ? res.qty : res.qtyInput)} ${res.unit ? unitLabel(res.unit) : res.unitInputText ?? ""}`.trim() : null;
  return (
    <Card padding={3}>
      <VStack gap={3}>
        <Heading level={5}>Thử nhận dạng</Heading>
        <TextInput label="Gõ một dòng khách nhắn" placeholder="vd: cải bắp 3 kí" value={txt} onChange={setTxt} />
        <VStack gap={1} aria-live="polite" data-testid="try-result">
          {res && res.status === "unparsed" && <VStack gap={0}><Text weight="semibold">Chưa đọc được dòng này</Text><Text type="supporting" size="sm">Thử dạng “Tên : số lượng đơn vị”, vd “Bún : 1,5kg”.</Text></VStack>}
          {res && res.status !== "unparsed" && (res.productName ? (
            <VStack gap={0}>
              <HStack gap={2} align="center"><Text weight="semibold">{res.productName}{qty ? ` · ${qty}` : ""}</Text>{res.status === "guess" && <Badge variant="warning" label="đoán" />}</HStack>
              <Text type="supporting" size="sm">{res.reason}{res.unitInput && res.unit && res.unitInput !== res.unit ? ` · ${res.unitInputText} → ${unitLabel(res.unit)}` : ""}</Text>
              {res.issueText && <Text size="sm" weight="semibold">{res.issueText}</Text>}
            </VStack>
          ) : (
            <VStack gap={1}>
              <Text weight="semibold">{res.status === "choose" ? "Cần chọn" : "Chưa nhận ra"} “{res.name}”</Text>
              <Text type="supporting" size="sm">{res.reason}</Text>
              {res.candidates?.length > 0 && <HStack gap={1} wrap="wrap">{res.candidates.map((c: any) => <Token key={c.productId} size="sm" label={`${c.name} ${c.score}%`} />)}</HStack>}
            </VStack>
          ))}
        </VStack>
      </VStack>
    </Card>
  );
}

// ---------------------------------------------------------------- Công tắc quy tắc

const RULES: { k: "accent" | "reorder" | "generic" | "typo"; title: string; hint: string }[] = [
  { k: "accent", title: "Không phân biệt dấu, hoa thường", hint: "“hanh boc” = “Hành bóc”" },
  { k: "reorder", title: "Đảo thứ tự từ", hint: "“cải bắp” = “bắp cải” khi đủ các từ" },
  { k: "generic", title: "Bỏ từ chung ở đầu", hint: "rau, quả, trái, củ: “rau muống” = “muống”" },
  { k: "typo", title: "Cho sai chính tả nhẹ", hint: "tối đa 2 chữ với tên ≥ 4 ký tự — luôn hỏi lại" },
];
function Rules({ canEdit }: { canEdit: boolean }) {
  const r = useAsync(() => get("/bulk-import/rules", undefined, { silent: true }).catch(() => null), []);
  const set = async (k: string, v: boolean) => {
    const prev = r.data;
    r.setData({ ...prev, [k]: v }); // hiện ngay, hoàn lại nếu lưu lỗi
    try { const n = await put("/bulk-import/rules", { [k]: v }, { silent: true }); r.setData(n); }
    catch (e) { r.setData(prev); toast(errMsg(e, "Không đổi được quy tắc"), "error"); }
  };
  return (
    <Card padding={3}>
      <VStack gap={2}>
        <HStack justify="between" align="center"><Heading level={5}>Quy tắc tự hiểu</Heading><Text type="supporting" size="xsm">áp cho mọi khách</Text></HStack>
        {!r.data ? <SkeletonRows rows={5} height={44} /> : RULES.map((x) => (
          <Switch key={x.k} label={x.title} description={x.hint} value={!!r.data[x.k]} isDisabled={!canEdit} onChange={(v: boolean) => set(x.k, v)} />
        ))}
        {!canEdit && <Text type="supporting" size="xsm">Chỉ chủ / quản lý đổi được.</Text>}
      </VStack>
    </Card>
  );
}

// ---------------------------------------------------------------- + Thêm tên gọi

function AddAliasDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [prod, setProd] = useState<ProductLite | null>(null);
  const [pick, setPick] = useState(false);
  const [alias, setAlias] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!prod) return;
    setBusy(true);
    try {
      const r = await post("/bulk-import/dictionary", { productId: prod.id, alias: alias.trim() }, { silent: true });
      if (r?.alsoUsedBy) toast(`Tên này cũng là tên gọi của “${r.alsoUsedBy}” — khi gặp sẽ hỏi chọn`, "info");
      toast("Đã thêm tên gọi", "ok"); onDone();
    } catch (e) { toast(errMsg(e, "Không thêm được"), "error"); } finally { setBusy(false); }
  };
  return (
    <>
      <FormDialog title="Thêm tên gọi" onClose={onClose} width={480} footer={<HStack justify="end" gap={2}><Button label="Huỷ" variant="ghost" onClick={onClose} /><Button label="Thêm vào từ điển" variant="primary" isLoading={busy} isDisabled={!prod || !alias.trim()} onClick={submit} /></HStack>}>
        <VStack gap={3}>
          <VStack gap={1}>
            <Text weight="semibold" size="sm">Sản phẩm</Text>
            <HStack justify="between" align="center"><Text>{prod ? prod.name : <Text type="supporting">Chưa chọn</Text>}</Text><Button size="sm" variant="ghost" label={prod ? "Đổi" : "Chọn"} onClick={() => setPick(true)} /></HStack>
          </VStack>
          <TextInput label="Tên khách hay gọi" placeholder="vd: xả, hành bóc tàu" value={alias} onChange={setAlias} />
          <Text type="supporting" size="sm">Không cần gõ dấu hay phân biệt hoa thường. Tên gọi dùng chung cho mọi khách.</Text>
        </VStack>
      </FormDialog>
      <ProductPickDialog open={pick} onClose={() => setPick(false)} onPick={(p) => { setProd(p); setPick(false); }} />
    </>
  );
}
