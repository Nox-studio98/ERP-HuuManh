import { useEffect, useState } from "react";
import { ApiError, del, get, items, post, put } from "../../../api";
import { Button, DataTable, EmptyState, Input, Segmented, Sheet, Spinner, useAsync, useDebounced } from "../../../components/ui";
import { FilterSelect, SearchInput } from "../../../components/list";
import { toast } from "../../../components/toast";
import { fmtDateTime, unitLabel } from "../../../format";
import { useCan } from "../../../store";
import { ProductPicker, type ProductLite } from "../kit";
import { QuickProduct, type NewProduct } from "./QuickProduct";
import "./bulk.css";

type Sub = "unmatched" | "dictionary" | "customer";

const errMsg = (e: unknown, fb: string) => (e instanceof ApiError ? e.message : fb);

/**
 * Thẻ "Quy chuẩn tên gọi": tên chưa nhận ra · từ điển · tên riêng theo khách; cột phải: Thử nhận dạng + công tắc quy tắc tự hiểu.
 * Sửa từ điển cần products.write (chủ, quản lý); tạo SP mới cần thêm prices.write. Không có quyền thì chỉ xem.
 */
export default function NamingTab({ onChanged }: { onChanged?: () => void }) {
  const can = useCan();
  const canEdit = can("products.write");
  const [sub, setSub] = useState<Sub>("unmatched");
  const summary = useAsync(() => get("/bulk-import/summary", undefined, { silent: true }).catch(() => null), []);
  const [addOpen, setAddOpen] = useState(false);
  const refresh = () => { summary.reload(); onChanged?.(); };
  const s = summary.data;
  return (
    <div className="stack" data-testid="naming-tab">
      <div className="row between wrap" style={{ gap: "var(--s-3)" }}>
        <Segmented value={sub} onChange={setSub} fit options={[
          { v: "unmatched", label: `Tên chưa nhận ra${s ? ` · ${s.unmatched}` : ""}` },
          { v: "dictionary", label: `Từ điển${s ? ` · ${s.dictionary} tên` : ""}` },
          { v: "customer", label: `Tên riêng theo khách${s ? ` · ${s.customerAliases}` : ""}` },
        ]} />
        {canEdit && <Button onClick={() => setAddOpen(true)}>+ Thêm tên gọi</Button>}
      </div>
      <div className="bk-naming">
        <div className="stack" style={{ minWidth: 0 }}>
          {sub === "unmatched" && <Unmatched canEdit={canEdit} canCreate={canEdit && can("prices.write")} onChanged={refresh} />}
          {sub === "dictionary" && <Dictionary canEdit={canEdit} onChanged={refresh} version={summary.data?.dictionary} />}
          {sub === "customer" && <CustomerAliases canEdit={canEdit} onChanged={refresh} />}
        </div>
        <div className="stack">
          <TryRecognize />
          <Rules canEdit={canEdit} />
          <div className="card flat small muted">Ai thêm được: <b>chủ, quản lý</b>. Khi nhân viên chọn sản phẩm cho tên lạ lúc nhập đơn, tên đó vào mục “Tên riêng theo khách”; chủ bấm một nút để nâng lên dùng chung.</div>
        </div>
      </div>
      {addOpen && <AddAliasSheet onClose={() => setAddOpen(false)} onDone={() => { setAddOpen(false); setSub("dictionary"); refresh(); }} />}
    </div>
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
    <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
      <div className="bk-head"><h3>Tên khách nhắn mà hệ thống chưa chắc</h3><span className="small muted">gom từ các đơn đã nhập</span></div>
      {list.loading && !list.data ? <Spinner /> : !rows.length ? <EmptyState title="Không có tên nào đang chờ" hint="Tên lạ khách nhắn sẽ được gom về đây sau khi nhập đơn." /> : rows.map((u: any) => {
        const top = u.candidates?.[0];
        return (
          <div className="bk-item" key={u.nameNorm} data-testid="unmatched-item">
            <div>
              <h4>“{u.name}”</h4>
              <div className="bk-sub">Gặp {u.seenCount} lần · {u.customerCount} khách · gần nhất {fmtDateTime(u.lastSeenAt)}{u.status === "missing" ? " · chưa có trong danh mục" : ""}</div>
            </div>
            <div>
              {u.candidates?.length > 0 && (
                <div className="bk-chips" style={{ marginTop: 0 }}>
                  {u.candidates.map((c: any, i: number) => <span key={c.productId} className={"bk-chip" + (i === 0 && u.status !== "choose" ? " on" : "")} style={{ cursor: "default" }}>{c.name}<small>{u.status === "choose" ? "" : "giống "}{c.score}%</small></span>)}
                </div>
              )}
              {canEdit ? (
                <div className="bk-act">
                  {top && u.status !== "choose" && <Button size="sm" loading={busy === u.nameNorm} onClick={() => resolve(u, top.productId)}>Là “{top.name}”</Button>}
                  {top && <Button size="sm" variant="ghost" onClick={() => setPicking(u)}>{u.status === "choose" ? "Chọn…" : "Khác…"}</Button>}
                  {!top && <Button size="sm" variant="ghost" onClick={() => setPicking(u)}>Ghép vào SP…</Button>}
                  {canCreate && <Button size="sm" variant="soft" onClick={() => setQuick(quick === u.nameNorm ? null : u.nameNorm)}>Tạo SP mới</Button>}
                  {u.status === "choose" ? <Button size="sm" variant="ghost" loading={busy === u.nameNorm} onClick={() => dismiss(u)}>Để chọn theo từng khách</Button> : <button className="bk-link muted" onClick={() => dismiss(u)}>Bỏ qua</button>}
                </div>
              ) : <div className="bk-sub" style={{ marginTop: 8 }}>Chủ / quản lý xử lý mục này.</div>}
              {quick === u.nameNorm && <QuickProduct initialName={u.name} cta="Tạo & ghép" onCancel={() => setQuick(null)} onCreated={async (p: NewProduct) => { setQuick(null); await resolve(u, p.id); }} />}
            </div>
          </div>
        );
      })}
      <ProductPicker open={!!picking} onClose={() => setPicking(null)} onPick={(p: ProductLite) => { const u = picking; setPicking(null); if (u) void resolve(u, p.id); }} />
    </div>
  );
}

// ---------------------------------------------------------------- Từ điển

function Dictionary({ canEdit, onChanged, version }: { canEdit: boolean; onChanged: () => void; version?: number }) {
  const [q, setQ] = useState("");
  const list = useAsync(() => get("/bulk-import/dictionary", q ? { q } : undefined, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), [q, version]);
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
    <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
      <div className="bk-head"><h3>Từ điển tên gọi</h3><div style={{ width: "min(100%, 320px)" }}><SearchInput value={q} onSearch={setQ} placeholder="Tìm sản phẩm hoặc tên gọi…" label="Tìm trong từ điển" /></div></div>
      {list.loading && !list.data ? <Spinner /> : !rows.length ? <EmptyState title={q ? "Không tìm thấy" : "Từ điển còn trống"} hint={q ? "Thử từ khoá khác." : "Bấm “+ Thêm tên gọi” để khai tên khách hay gọi cho từng sản phẩm."} /> : rows.map((p: any) => (
        <div className="bk-item" key={p.productId} data-testid="dict-item">
          <div><h4>{p.name}</h4><div className="bk-sub">{p.groupName ?? "Chưa có nhóm"} · {unitLabel(p.baseUnit)}</div></div>
          <div className="bk-chips" style={{ marginTop: 0 }}>
            {p.aliases.map((a: any) => <span key={a.aliasNorm} className="bk-alias">{a.alias}{canEdit && <button aria-label={`Xoá tên gọi ${a.alias}`} onClick={() => remove(p.productId, a.aliasNorm)}>×</button>}</span>)}
            {p.customerAliases.map((a: any, i: number) => <span key={i} className="bk-alias cust" title="Tên riêng của một khách">“{a.alias}” · chỉ {a.customerName}</span>)}
            {canEdit && (adding === p.productId ? (
              <span className="row" style={{ gap: 6 }}>
                <input className="input" style={{ minHeight: 32, width: 150 }} autoFocus value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="tên gọi mới" aria-label="Tên gọi mới"
                  onKeyDown={(e) => { if (e.key === "Enter") void add(p.productId); if (e.key === "Escape") setAdding(null); }} />
                <Button size="sm" onClick={() => add(p.productId)} disabled={!txt.trim()}>Thêm</Button>
              </span>
            ) : <button className="bk-chip dash" onClick={() => { setAdding(p.productId); setTxt(""); }}>+ thêm</button>)}
            {!p.aliases.length && !p.customerAliases.length && !canEdit && <span className="bk-sub">Chưa có tên gọi</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Tên riêng theo khách

function CustomerAliases({ canEdit, onChanged }: { canEdit: boolean; onChanged: () => void }) {
  const custs = useAsync(() => get("/customers", { type: "b2b", limit: 200 }, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), []);
  const [cust, setCust] = useState("");
  const list = useAsync(() => get("/bulk-import/customer-aliases", cust ? { customerId: cust } : undefined, { silent: true }).then((r) => items<any>(r)).catch(() => [] as any[]), [cust]);
  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    try { await fn(); toast(okMsg, "ok"); list.reload(); onChanged(); } catch (e) { toast(errMsg(e, "Không xử lý được"), "error"); }
  };
  return (
    <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
      <div className="bk-head"><h3>Tên riêng theo khách</h3><div style={{ width: "min(100%, 260px)" }}><FilterSelect label="Khách" value={cust} onChange={setCust} options={(custs.data ?? []).map((c: any) => ({ v: String(c.id), label: c.name }))} allLabel="Tất cả khách" /></div></div>
      {list.loading && !list.data ? <Spinner /> : (
        <DataTable rows={list.data ?? []} rowKey={(r: any) => `${r.customerId}:${r.aliasNorm}`}
          emptyState={<EmptyState title="Chưa có tên riêng nào" hint="Khi nhân viên chọn sản phẩm cho tên lạ lúc nhập đơn (bật “Nhớ cho khách này”), tên đó hiện ở đây." />}
          cols={[
            { key: "a", label: "Khách gọi", title: true, sort: (r: any) => r.alias, render: (r: any) => <b>“{r.alias}”</b> },
            { key: "p", label: "Sản phẩm", sort: (r: any) => r.productName, render: (r: any) => r.productName },
            { key: "c", label: "Khách", sort: (r: any) => r.customerName, render: (r: any) => r.customerName },
            { key: "u", label: "Đơn vị", hideBelow: 1280, render: (r: any) => (r.unit ? unitLabel(r.unit) : "—") },
            { key: "n", label: "Số lần", num: true, hideBelow: 1280, sort: (r: any) => r.uses, render: (r: any) => r.uses },
            { key: "x", label: "", render: (r: any) => canEdit ? (
              <span className="row wrap" style={{ gap: 6, justifyContent: "flex-end" }}>
                <Button size="sm" variant="soft" onClick={() => act(() => post("/bulk-import/customer-aliases/promote", { customerId: r.customerId, aliasNorm: r.aliasNorm }, { silent: true }), `Đã nâng “${r.alias}” lên dùng chung`)}>Dùng chung</Button>
                <Button size="sm" variant="ghost" onClick={() => act(() => del(`/bulk-import/customer-aliases/${r.customerId}/${encodeURIComponent(r.aliasNorm)}`, undefined, { silent: true }), "Đã xoá")}>Xoá</Button>
              </span>
            ) : null },
          ]} />
      )}
    </div>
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
    <div className="card flat">
      <h3 style={{ margin: "0 0 var(--s-3)" }}>Thử nhận dạng</h3>
      <Input label="Gõ một dòng khách nhắn" placeholder="vd: cải bắp 3 kí" value={txt} onChange={(e) => setTxt(e.target.value)} />
      <div style={{ marginTop: "var(--s-3)" }} aria-live="polite" data-testid="try-result">
        {res && res.status === "unparsed" && <div className="bk-try none"><b>Chưa đọc được dòng này</b><div className="why">Thử dạng “Tên : số lượng đơn vị”, vd “Bún : 1,5kg”.</div></div>}
        {res && res.status !== "unparsed" && (res.productName ? (
          <div className="bk-try">
            <b>{res.productName}{qty ? ` · ${qty}` : ""}</b>{res.status === "guess" && <> <span className="bk-tag">đoán</span></>}
            <div className="why">{res.reason}{res.unitInput && res.unit && res.unitInput !== res.unit ? ` · ${res.unitInputText} → ${unitLabel(res.unit)}` : ""}</div>
            {res.issueText && <div className="why" style={{ color: "var(--warn)" }}>{res.issueText}</div>}
          </div>
        ) : (
          <div className="bk-try none">
            <b>{res.status === "choose" ? "Cần chọn" : "Chưa nhận ra"} “{res.name}”</b>
            <div className="why">{res.reason}</div>
            {res.candidates?.length > 0 && <div className="bk-chips">{res.candidates.map((c: any) => <span key={c.productId} className="bk-chip" style={{ cursor: "default" }}>{c.name}<small>{c.score}%</small></span>)}</div>}
          </div>
        ))}
      </div>
    </div>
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
    <div className="card flat">
      <div className="row between"><h3 style={{ margin: 0 }}>Quy tắc tự hiểu</h3><span className="small muted">áp cho mọi khách</span></div>
      <div style={{ marginTop: "var(--s-2)" }}>
        {!r.data ? <Spinner /> : RULES.map((x) => (
          <label className="bk-switch" key={x.k}>
            <span><b>{x.title}</b><small>{x.hint}</small></span>
            <input type="checkbox" role="switch" aria-label={x.title} checked={!!r.data[x.k]} disabled={!canEdit} onChange={(e) => set(x.k, e.target.checked)} />
          </label>
        ))}
      </div>
      {!canEdit && <div className="hint">Chỉ chủ / quản lý đổi được.</div>}
    </div>
  );
}

// ---------------------------------------------------------------- + Thêm tên gọi

function AddAliasSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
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
      <Sheet open onClose={onClose} title="Thêm tên gọi" footer={<Button block loading={busy} disabled={!prod || !alias.trim()} onClick={submit}>Thêm vào từ điển</Button>}>
        <div className="stack">
          <div className="field"><span className="lbl">Sản phẩm</span>
            <div className="row between card flat" style={{ padding: "8px 12px" }}><b>{prod ? prod.name : <span className="muted">Chưa chọn</span>}</b><Button size="sm" variant="ghost" onClick={() => setPick(true)}>{prod ? "Đổi" : "Chọn"}</Button></div>
          </div>
          <Input label="Tên khách hay gọi" placeholder="vd: xả, hành bóc tàu" value={alias} onChange={(e) => setAlias(e.target.value)} />
          <div className="hint">Không cần gõ dấu hay phân biệt hoa thường. Tên gọi dùng chung cho mọi khách.</div>
        </div>
      </Sheet>
      <ProductPicker open={pick} onClose={() => setPick(false)} onPick={(p) => { setProd(p); setPick(false); }} />
    </>
  );
}

