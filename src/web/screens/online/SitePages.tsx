import { useEffect, useRef, useState } from "react";
import { del, get, items, post, put } from "../../api";
import { Badge, Button, Card, EmptyState, Input, Segmented } from "../../components/ui";
import { toast } from "../../components/toast";
import { fmtDateTime } from "../../format";
import { Markdown } from "../../../shop/web/lib/md";
import { Handle, MoveButtons, move, siteUrl, useDragSort } from "./cms-kit";
import { SkeletonDetail, SkeletonTable } from "../../components/skeleton";
import { confirmDialog } from "../../components/confirm";

type PageRow = { id: number; slug: string; title: string; status: "draft" | "published"; inFooter: boolean; sort: number; updatedAt: string | null; updatedBy: string | null; bodyMd?: string };

/** Tab "Trang tĩnh": danh sách (kéo đổi thứ tự ở chân trang) + trình soạn markdown 2 cột. */
export function PagesTab() {
  const [list, setList] = useState<PageRow[] | null>(null);
  const [sel, setSel] = useState<number | "new" | null>(null);
  const [full, setFull] = useState<PageRow | null>(null);
  const load = async (pick?: number) => {
    const r = items<PageRow>(await get("/cms/pages"));
    setList(r);
    if (pick != null) setSel(pick);
    return r;
  };
  useEffect(() => { void load().then((r) => { if (r.length && window.matchMedia("(min-width: 1100px)").matches) setSel(r[0].id); }).catch(() => setList([])); }, []);
  useEffect(() => {
    setFull(null);
    if (typeof sel === "number") get(`/cms/pages/${sel}`).then(setFull).catch(() => setSel(null));
  }, [sel]);
  const moveRow = async (from: number, to: number) => {
    if (!list) return;
    const next = move(list, from, to);
    setList(next);
    try { setList(items<PageRow>(await put("/cms/pages/order", { ids: next.map((p) => p.id) }))); toast("Đã đổi thứ tự trang ở chân trang", "ok"); } catch { void load(); }
  };
  const dnd = useDragSort(moveRow);
  if (!list) return <SkeletonTable cols={4} rows={6} />;
  return (
    <div className={"cms-pages" + (sel != null ? " has-sel" : "")}>
      <section className="cms-list stack" aria-label="Danh sách trang tĩnh">
        <div className="row between wrap"><div><b>Trang tĩnh · {list.length}</b><div className="hint">Kéo để đổi thứ tự hiển thị ở chân trang.</div></div><Button size="sm" variant="soft" onClick={() => setSel("new")} data-testid="page-new">+ Thêm trang</Button></div>
        {!list.length ? <Card><EmptyState title="Chưa có trang tĩnh" hint="Viết chính sách giao hàng, đổi trả, giới thiệu…" action={<Button onClick={() => setSel("new")}>+ Thêm trang</Button>} /></Card> : (
          <ol className="cms-rows" data-testid="page-list">
            {list.map((p, i) => (
              <li key={p.id} className={"cms-row" + (sel === p.id ? " sel" : "") + (dnd.over === i ? " over" : "")} {...dnd.rowProps(i)}>
                <Handle {...dnd.handleProps(i)} />
                <button type="button" className="grow" style={{ background: "none", border: 0, textAlign: "left", padding: 0, cursor: "pointer", minHeight: 44 }} onClick={() => setSel(p.id)} aria-current={sel === p.id}>
                  <div className="name">{p.title}</div>
                  <div className="cms-block-sub truncate">/trang/{p.slug}</div>
                  <div className="row wrap" style={{ gap: 6, marginTop: 4 }}><Badge tone={p.status === "published" ? "ok" : "warn"}>{p.status === "published" ? "Đã đăng" : "Nháp"}</Badge>{p.inFooter && <Badge tone="info">Ở chân trang</Badge>}</div>
                </button>
                <MoveButtons i={i} n={list.length} onMove={moveRow} what={`trang ${p.title}`} />
              </li>
            ))}
          </ol>
        )}
      </section>
      {sel != null && (
        <div className="cms-editor">
          {sel === "new" ? <PageEditor key="new" page={null} onSaved={(p) => { void load(p.id); }} onClose={() => setSel(null)} />
            : full ? <PageEditor key={full.id + ":" + full.updatedAt} page={full} onSaved={() => { void load(); }} onDeleted={() => { setSel(null); void load(); }} onClose={() => setSel(null)} /> : <SkeletonDetail title pairs={6} />}
        </div>
      )}
    </div>
  );
}

function PageEditor({ page, onSaved, onDeleted, onClose }: { page: PageRow | null; onSaved: (p: PageRow) => void; onDeleted?: () => void; onClose: () => void }) {
  const init = { title: page?.title ?? "", slug: page?.slug ?? "", bodyMd: page?.bodyMd ?? "", inFooter: page?.inFooter ?? true };
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const [pane, setPane] = useState<"edit" | "view">("edit");
  const ta = useRef<HTMLTextAreaElement>(null);
  const dirty = f.title !== init.title || f.slug !== init.slug || f.bodyMd !== init.bodyMd || f.inFooter !== init.inFooter;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async (status: "draft" | "published") => {
    setBusy(true);
    try {
      const body = { title: f.title.trim(), ...(f.slug.trim() ? { slug: f.slug.trim() } : {}), bodyMd: f.bodyMd, status, inFooter: f.inFooter };
      const r: PageRow = page ? await put(`/cms/pages/${page.id}`, body) : await post("/cms/pages", body);
      toast(status === "published" ? "Đã đăng trang" : "Đã lưu nháp", "ok");
      onSaved(r);
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!page || !(await confirmDialog({ title: `Xoá trang “${page.title}”?`, message: `Đường dẫn /trang/${page.slug} sẽ không còn truy cập được.`, confirmLabel: "Xoá trang", danger: true }))) return;
    try { await del(`/cms/pages/${page.id}`); toast("Đã xoá trang", "ok"); onDeleted?.(); } catch { /* */ }
  };
  // thanh công cụ: bọc/đặt tiền tố cho đoạn đang chọn
  const edit = (kind: "b" | "i" | "h2" | "ul") => {
    const el = ta.current; if (!el) return;
    const { selectionStart: s, selectionEnd: e, value } = el;
    const sel = value.slice(s, e);
    let out: string, c0 = s, c1 = e;
    if (kind === "b" || kind === "i") {
      const m = kind === "b" ? "**" : "*";
      out = value.slice(0, s) + m + (sel || "chữ") + m + value.slice(e); c0 = s + m.length; c1 = c0 + (sel || "chữ").length;
    } else {
      const ls = value.lastIndexOf("\n", s - 1) + 1;
      const pre = kind === "h2" ? "## " : "- ";
      out = value.slice(0, ls) + pre + value.slice(ls); c0 = s + pre.length; c1 = e + pre.length;
    }
    set("bodyMd", out);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(c0, c1); });
  };
  const url = page ? siteUrl(`/trang/${page.slug}`) : null;
  return (
    <Card className="stack cms-editor-card">
      <div className="row between wrap">
        <div>
          <button type="button" className="btn ghost sm cms-back" onClick={onClose}>← Danh sách</button>
          <h2 style={{ margin: 0 }}>{page ? `Đang sửa: ${page.title}` : "Thêm trang tĩnh"}</h2>
          {page && <div className="hint">Cập nhật lần cuối {fmtDateTime(page.updatedAt)}{page.updatedBy ? ` · ${page.updatedBy}` : ""}</div>}
        </div>
        {page && <Badge tone={page.status === "published" ? "ok" : "warn"}>{page.status === "published" ? "Đã đăng" : "Nháp"}</Badge>}
      </div>
      <div className="grid2 cms-g2">
        <Input label="Tiêu đề trang" value={f.title} maxLength={150} onChange={(e) => set("title", e.target.value)} />
        <div className="field"><span className="lbl">Đường dẫn</span>
          <div className="cms-slug"><span>/trang/</span><input aria-label="Đường dẫn trang" value={f.slug} placeholder="tự sinh từ tiêu đề" maxLength={100} onChange={(e) => set("slug", e.target.value)} /></div></div>
      </div>
      <label className="row" style={{ minHeight: 44 }}><input type="checkbox" style={{ width: 22, height: 22 }} checked={f.inFooter} onChange={(e) => set("inFooter", e.target.checked)} /> Hiện ở chân trang</label>
      <div>
        <Segmented className="cms-ed-tabs" value={pane} onChange={setPane} options={[{ v: "edit", label: "Soạn" }, { v: "view", label: "Xem trước" }]} />
        <div className="cms-ed" style={{ marginTop: 8 }}>
          <div className={"pane" + (pane === "view" ? " hide-m" : "")}>
            <div className="cms-tools" role="toolbar" aria-label="Định dạng">
              <span className="lbl small muted" style={{ marginRight: 6 }}>Soạn (markdown)</span>
              <button type="button" className="btn ghost sm" aria-label="In đậm" onClick={() => edit("b")}><b>B</b></button>
              <button type="button" className="btn ghost sm" aria-label="In nghiêng" onClick={() => edit("i")}><i>I</i></button>
              <button type="button" className="btn ghost sm" aria-label="Tiêu đề phụ" onClick={() => edit("h2")}>H2</button>
              <button type="button" className="btn ghost sm" aria-label="Danh sách" onClick={() => edit("ul")}>• Danh sách</button>
            </div>
            <textarea ref={ta} aria-label="Nội dung markdown" value={f.bodyMd} maxLength={20000} onChange={(e) => set("bodyMd", e.target.value)} spellCheck={false} />
          </div>
          <div className={"pane" + (pane === "edit" ? " hide-m" : "")}>
            <div className="cms-tools"><span className="lbl small muted">Xem trước trên website</span></div>
            <div className="cms-ed-prev" data-testid="page-preview"><Markdown source={f.bodyMd || "*Chưa có nội dung*"}/></div>
          </div>
        </div>
        <p className="hint" style={{ marginTop: 6 }}>Chỉ dùng chữ định dạng đơn giản (# tiêu đề, - danh sách, **đậm**, *nghiêng*, [chữ](đường dẫn)); ảnh và mã HTML không được chèn.</p>
      </div>
      <div className="cms-actions">
        {dirty && <span className="unsaved">Có thay đổi chưa lưu</span>}
        {page && <Button variant="ghost" onClick={remove}>Xoá trang</Button>}
        {url && page?.status === "published" && <a className="btn ghost" href={url} target="_blank" rel="noopener noreferrer">Xem trang trên website</a>}
        <Button variant="ghost" loading={busy} disabled={!f.title.trim()} onClick={() => save("draft")}>{page?.status === "published" ? "Chuyển về nháp" : "Lưu nháp"}</Button>
        <Button loading={busy} disabled={!f.title.trim() || !f.bodyMd.trim()} onClick={() => save("published")} data-testid="page-publish">Lưu và đăng</Button>
      </div>
    </Card>
  );
}
