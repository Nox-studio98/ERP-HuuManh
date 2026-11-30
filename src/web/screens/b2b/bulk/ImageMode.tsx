import "./bulk.css";
import "./bulk-sheet.css";
import "./bulk-image.css";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { ApiError, get, post, put } from "../../../api";
import { Badge, Banner, Button, Card, Spinner, useAsync } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { fmtDateTime } from "../../../format";
import SheetMode from "./SheetMode";
import type { SourceProps, Step } from "./BulkImport";
import {
  applyTemplate, branchCols, computeMask, dataRows, detectGeom, fitTileEncoding, gridToTsv, maskUsable, planTiles, tileScale, tilesSizeError, toFractions,
  type AiGrid, type Geom, type ImageSession, type Px, type TilePlan,
} from "./image-grid";

/**
 * Nguồn "Ảnh bảng" của Nhập đơn hàng loạt (docs/ZALO-ORDER.md mục 9.8).
 * Tải ảnh (chọn file / kéo thả / dán Ctrl+V) → trình duyệt tự dò đường kẻ lưới, người dùng kéo chỉnh vạch cột (lưu thành mẫu theo khách)
 * → cắt dải + mặt nạ ô tô màu gửi `POST /bulk-import/read-image` → bảng đọc được đưa vào ĐÚNG màn duyệt của "Dán từ Excel" (SheetMode, prop `image`).
 * Ảnh không rời máy này ngoài các dải gửi cho AI, và không được lưu ở đâu.
 */

type Template = { leftCols: number; headerRows: number; colLines: number[]; refWidth: number | null; updatedAt: string };
type ReadResult = AiGrid & { warnings: string[]; ms: number; usedToday: number; dailyLimit: number; stats: { cells: number; reviewRows: number; review: number } };
type Src = { canvas: HTMLCanvasElement; px: Px; url: string; name: string };

const MAX_DIM = 3000;
const MAX_FILE = 15 * 1024 * 1024;
const ROLE = ["Tên hàng", "ĐVT", "TỔNG"];

/** Cắt một dải (cột trái + vài cột chi nhánh), phóng to và đổi ra data URL. PNG (giữ chữ rõ); quá lớn thì JPEG giảm dần chất lượng / kích thước cho vừa giới hạn máy chủ. Null nếu không thể. */
function cropTile(src: HTMLCanvasElement, g: Geom, plan: TilePlan): string | null {
  const f0 = tileScale(g, plan);
  const lw = plan.left.x1 - plan.left.x0, sw = plan.strip.x1 - plan.strip.x0;
  const draw = (k: number) => {
    const f = f0 * k;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((lw + sw) * f)); c.height = Math.max(1, Math.round(g.height * f));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, plan.left.x0, 0, lw, g.height, 0, 0, Math.round(lw * f), c.height);
    ctx.drawImage(src, plan.strip.x0, 0, sw, g.height, Math.round(lw * f), 0, c.width - Math.round(lw * f), c.height);
    return c;
  };
  let cached: { k: number; c: HTMLCanvasElement } | null = null;
  return fitTileEncoding((kind, k, q) => {
    if (!cached || cached.k !== k) cached = { k, c: draw(k) };
    return kind === "png" ? cached.c.toDataURL("image/png") : cached.c.toDataURL("image/jpeg", q);
  });
}

/** Hàm vẽ mảnh ảnh đúng ô / đúng dòng cho màn duyệt. */
function makeDraw(src: HTMLCanvasElement, g: Geom): ImageSession["draw"] {
  return (canvas, kind, rowIndex, branch, maxWidth) => {
    const r = dataRows(g)[rowIndex], c = branchCols(g)[branch];
    if (!r || !c) return;
    const padY = (r.y1 - r.y0) * 0.9;
    const sy0 = Math.max(0, r.y0 - padY), sy1 = Math.min(g.height, r.y1 + padY);
    let sx0: number, sx1: number;
    if (kind === "cell") { const padX = (c.x1 - c.x0) * 0.7; sx0 = Math.max(0, c.x0 - padX); sx1 = Math.min(g.width, c.x1 + padX); }
    else { sx0 = g.xs[0] ?? 0; sx1 = g.xs[g.leftCols] ?? g.width; }
    const k = Math.min(maxWidth / (sx1 - sx0), kind === "cell" ? 12 : 4);
    canvas.width = Math.max(1, Math.round((sx1 - sx0) * k)); canvas.height = Math.max(1, Math.round((sy1 - sy0) * k));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, sx0, sy0, sx1 - sx0, sy1 - sy0, 0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#e07b00"; ctx.lineWidth = 3;
    const x0 = kind === "cell" ? c.x0 : sx0, x1 = kind === "cell" ? c.x1 : sx1;
    ctx.strokeRect((x0 - sx0) * k + 1.5, (r.y0 - sy0) * k + 1.5, (x1 - x0) * k - 3, (r.y1 - r.y0) * k - 3);
  };
}

export default function ImageMode(props: SourceProps) {
  const { customerId, customer, setBar, setStep } = props;
  const [phase, setPhase] = useState<"pick" | "adjust" | "reading" | "review">("pick");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [src, setSrc] = useState<Src | null>(null);
  const [geom, setGeom] = useState<Geom | null>(null);
  const [tmpl, setTmpl] = useState<Template | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saveTmpl, setSaveTmpl] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [session, setSession] = useState<ImageSession | null>(null);
  const [drag, setDrag] = useState(false);
  const status = useAsync(() => get<{ aiConfigured: boolean; usedToday: number; dailyLimit: number }>("/bulk-import/image-status", undefined, { silent: true }).catch(() => null), []);
  const urlRef = useRef<string | null>(null);

  const reset = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null; setSrc(null); setGeom(null); setSession(null); setErr(null); setDirty(false); setPhase("pick"); status.reload();
  };
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  useEffect(() => { if (phase !== "review") { setBar(null); setStep(phase === "pick" ? 1 : 2); } }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // bấm giây khi đang đọc
    if (phase !== "reading") return;
    const t0 = Date.now(); setElapsed(0);
    const id = window.setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [phase]);

  /** Nhận một ảnh: giải mã, dò khung bảng, áp mẫu đã lưu của khách (nếu có). */
  const intake = async (blob: Blob, name = "ảnh dán") => {
    setErr(null); setLoading(true);
    try {
      if (!/^image\/(png|jpe?g|webp)$/i.test(blob.type)) throw new Error("Chỉ nhận ảnh PNG, JPG hoặc WebP.");
      if (blob.size > MAX_FILE) throw new Error("Ảnh quá lớn (tối đa 15 MB). Hãy cắt gọn vùng bảng.");
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, MAX_DIM / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      await new Promise((r) => setTimeout(r, 0)); // cho trình duyệt vẽ lại trạng thái "đang dò" trước khi tính
      const px = ctx.getImageData(0, 0, w, h);
      let g = detectGeom(px);
      const t = (await get<{ template: Template | null }>("/bulk-import/image-template", { customerId }, { silent: true }).catch(() => ({ template: null }))).template;
      setTmpl(t); setDirty(false);
      if (t) {
        const xs = [...new Set(applyTemplate(t.colLines, w, g.xs))].sort((a, b) => a - b);
        g = { ...g, xs, leftCols: Math.min(t.leftCols, Math.max(1, xs.length - 2)), headerRows: g.ys.length ? Math.min(t.headerRows, g.ys.length - 2) : 0 };
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      setSrc({ canvas, px, url: urlRef.current, name });
      setGeom(g);
      setPhase("adjust");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Không mở được ảnh này.");
    } finally { setLoading(false); }
  };

  // dán ảnh bằng Ctrl+V ở bước chọn / chỉnh vạch
  useEffect(() => {
    if (phase !== "pick" && phase !== "adjust") return;
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); void intake(f, "ảnh dán"); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [phase, customerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => (geom ? dataRows(geom) : []), [geom]);
  const cols = useMemo(() => (geom ? branchCols(geom) : []), [geom]);
  const maskInfo = useMemo(() => (src && geom && rows.length ? computeMask(src.px, geom) : null), [src, geom, rows.length]);
  const useMask = !!maskInfo && maskUsable(maskInfo.share, rows.length);
  const tiles = useMemo(() => (geom ? planTiles(geom, 3) : []), [geom]);

  const read = async () => {
    if (!src || !geom || !cols.length) return;
    setErr(null); setPhase("reading");
    const t0 = Date.now();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const images = tiles.map((pl) => cropTile(src.canvas, geom, pl));
      const tooBig = tilesSizeError(images);
      if (tooBig) { setErr(tooBig); setPhase("adjust"); return; }
      const body = {
        customerId, branchCount: cols.length, rowCount: rows.length || null,
        mask: useMask && maskInfo ? maskInfo.mask.map((r) => r.map((b) => (b ? "1" : "0")).join("")) : null,
        tiles: tiles.map((pl, i) => ({ image: images[i] as string, cols: pl.cols })),
      };
      const res = await post<ReadResult>("/bulk-import/read-image", body, { silent: true });
      const { tsv, cells, lineRow } = gridToTsv(res);
      if (saveTmpl && (dirty || !tmpl)) {
        put("/bulk-import/image-template", { customerId, leftCols: geom.leftCols, headerRows: geom.headerRows, colLines: toFractions(geom.xs, geom.width), refWidth: geom.width }, { silent: true })
          .then(() => toast("Đã lưu mẫu bảng cho khách này", "ok")).catch(() => {});
      }
      setSession({
        tsv, cells, lineRow, src: src.url, seconds: Math.max(1, Math.round((Date.now() - t0) / 1000)), usedToday: res.usedToday, dailyLimit: res.dailyLimit,
        warnings: res.warnings, draw: makeDraw(src.canvas, geom), onRetake: reset,
      });
      setPhase("review");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Không đọc được ảnh. Thử lại hoặc dùng “Dán từ Excel”.");
      setPhase("adjust");
      status.reload();
    }
  };

  // ---------------------------------------------------------------- giao diện
  if (phase === "review" && session) {
    return <SheetMode {...props} image={session} setStep={(s) => props.setStep((s + 1) as Step)} />;
  }

  const st = status.data;
  const blocked = st ? (!st.aiConfigured ? "Máy chủ này chưa bật AI đọc ảnh (thiếu Workers AI). Hãy dùng “Dán từ Excel”." : st.usedToday >= st.dailyLimit ? `Hôm nay đã đọc đủ ${st.dailyLimit} ảnh bảng (giới hạn đặt ở Cài đặt › Bán hàng & giá). Hãy dùng “Dán từ Excel” hoặc thử lại vào ngày mai.` : null) : null;

  if (phase === "reading") {
    return (
      <Card title="Đang đọc ảnh bằng AI…">
        <div className="bi-reading" role="status" aria-live="polite">
          <Spinner />
          <div><b>{elapsed} giây</b><span className="hint"> · thường mất 20–40 giây. Đừng đóng trang.</span></div>
          <div className="hint">Đang gửi {tiles.length} dải ảnh ({cols.length} chi nhánh × {rows.length || "?"} dòng) cho Cloudflare Workers AI. Ảnh không được lưu.</div>
        </div>
      </Card>
    );
  }

  if (phase === "pick" || !src || !geom) {
    return (
      <Card title="Ảnh bảng khách gửi">
        <div className="stack">
          {blocked && <Banner tone="info">{blocked}</Banner>}
          {err && <Banner tone="danger">{err}</Banner>}
          <div className={"bi-drop" + (drag ? " on" : "")}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void intake(f, f.name); }}>
            {loading ? <><Spinner /><b>Đang dò đường kẻ lưới…</b></> : <>
              <b>Kéo ảnh bảng vào đây, hoặc dán bằng Ctrl+V</b>
              <span className="hint">Ảnh chụp màn hình bảng Excel khách gửi qua Zalo (PNG, JPG, WebP). Hệ thống tự dò cột và dòng, bạn chỉ chỉnh vạch nếu lệch.</span>
              <label className="btn primary bi-file">Chọn ảnh<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Chọn ảnh bảng" onChange={(e) => { const f = e.target.files?.[0]; if (f) void intake(f, f.name); e.target.value = ""; }} /></label>
            </>}
          </div>
          <p className="hint" style={{ margin: 0 }}>
            AI chỉ đọc ảnh rồi trả bảng số; bạn vẫn duyệt lại những ô máy chưa chắc trước khi tạo đơn. Ảnh không được lưu trên máy chủ.
            {st && st.aiConfigured && <> Hôm nay đã đọc {st.usedToday}/{st.dailyLimit} ảnh.</>}
          </p>
        </div>
      </Card>
    );
  }

  const stepper = (label: string, v: number, min: number, max: number, on: (n: number) => void) => (
    <div className="bi-step" role="group" aria-label={label}>
      <span>{label}</span>
      <Button size="sm" variant="soft" aria-label={`Giảm ${label}`} disabled={v <= min} onClick={() => on(v - 1)}>−</Button>
      <b>{v}</b>
      <Button size="sm" variant="soft" aria-label={`Tăng ${label}`} disabled={v >= max} onClick={() => on(v + 1)}>+</Button>
    </div>
  );
  const setG = (g: Geom) => { setGeom(g); setDirty(true); };
  return (
    <div className="stack">
      <Card title="Chỉnh vạch cột" actions={<Button variant="ghost" size="sm" onClick={reset}>Chọn ảnh khác</Button>}>
        <div className="stack">
          {blocked && <Banner tone="info">{blocked}</Banner>}
          {err && <Banner tone="danger">{err}</Banner>}
          {tmpl && <p className="hint" style={{ margin: 0 }}>Đang dùng mẫu bảng đã lưu của khách này (cập nhật {fmtDateTime(tmpl.updatedAt)}). Nếu vạch lệch, kéo lại rồi đọc ảnh — mẫu sẽ được cập nhật.</p>}
          <div className="bs-badges" aria-live="polite">
            <Badge tone={cols.length ? "ok" : "danger"}>{cols.length} cột chi nhánh</Badge>
            <Badge tone={rows.length ? "ok" : "warn"}>{rows.length ? `${rows.length} dòng dữ liệu` : "chưa dò được dòng"}</Badge>
            <Badge tone={useMask ? "ok" : "info"}>{useMask ? "dùng màu ô để đối chiếu" : "không dùng màu ô"}</Badge>
            <span className="hint">{tiles.length} dải gửi AI · {src.name}</span>
          </div>
          {!rows.length && <Banner tone="info">Không dò thấy đường kẻ ngang nên không đối chiếu được ô tô màu; vẫn đọc được nhưng sẽ có nhiều ô “cần xem”. Ảnh chụp có đường lưới sẽ cho kết quả tốt nhất.</Banner>}
          {cols.length === 0 && <Banner tone="danger">Chưa có cột chi nhánh. Kéo / thêm vạch cột để chia các cột, hoặc giảm “Số cột bên trái”.</Banner>}
          <div className="bi-tools">
            {stepper("Số cột bên trái", geom.leftCols, 1, Math.max(1, geom.xs.length - 2), (n) => setG({ ...geom, leftCols: n }))}
            {geom.ys.length > 0 && stepper("Dòng tiêu đề", geom.headerRows, 0, Math.max(0, geom.ys.length - 3), (n) => setG({ ...geom, headerRows: n }))}
          </div>
          <LineEditor url={src.url} geom={geom} onChange={setG} />
          <p className="hint" style={{ margin: 0 }}>Kéo vạch dọc màu cam cho khớp đường kẻ cột trong ảnh. Cột bên trái là Tên hàng · ĐVT · TỔNG; các cột sau là chi nhánh. Vùng tô xám nhạt là dòng tiêu đề.</p>
          <label className="row" style={{ gap: 8, minHeight: 36 }}>
            <input type="checkbox" style={{ width: 20, height: 20 }} checked={saveTmpl} onChange={(e) => setSaveTmpl(e.target.checked)} />
            <span className="small">Nhớ vạch cột này làm mẫu bảng của <b>{customer?.name ?? "khách"}</b> (lần sau tự dùng lại)</span>
          </label>
          <div className="row wrap">
            <Button size="lg" disabled={!cols.length || !!blocked} onClick={() => void read()}>Đọc ảnh ({tiles.length} dải)</Button>
            <span className="hint">Mất khoảng 20–40 giây.</span>
          </div>
        </div>
      </Card>
    </div>
  );
}

/** Ảnh + vạch dọc kéo được (chuột, cảm ứng, phím mũi tên) + vạch ngang dò được + vùng tiêu đề. */
function LineEditor({ url, geom, onChange }: { url: string; geom: Geom; onChange: (g: Geom) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const upd = () => setFit(Math.max(0.2, el.clientWidth / geom.width));
    upd();
    const ro = new ResizeObserver(upd); ro.observe(el);
    return () => ro.disconnect();
  }, [geom.width]);
  // máy tính: vừa khung; điện thoại: giữ cỡ đọc được và cuộn ngang
  const z = zoom ?? (fit >= 0.8 ? Math.min(fit, 2.5) : Math.max(fit, 1));
  const { xs, ys } = geom;
  const move = (i: number, x: number) => {
    const lo = i > 0 ? xs[i - 1] + 3 : 0, hi = i < xs.length - 1 ? xs[i + 1] - 3 : geom.width;
    const nx = Math.round(Math.min(hi, Math.max(lo, x)));
    if (nx === xs[i]) return;
    const next = xs.slice(); next[i] = nx;
    onChange({ ...geom, xs: next });
  };
  const down = (i: number) => (e: RPointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); dragging.current = i; setSel(i); };
  const mv = (i: number) => (e: RPointerEvent<HTMLDivElement>) => {
    if (dragging.current !== i || !stage.current) return;
    move(i, (e.clientX - stage.current.getBoundingClientRect().left) / z);
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => { dragging.current = null; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* đã nhả */ } };
  const key = (i: number) => (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (d) { e.preventDefault(); move(i, xs[i] + d * (e.shiftKey ? 5 : 1)); }
  };
  const addLine = () => {
    let at = -1;
    if (sel != null && sel < xs.length - 1) at = sel;
    else { let w = 0; for (let i = geom.leftCols; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > w) { w = xs[i + 1] - xs[i]; at = i; } }
    if (at < 0) return;
    const nx = Math.round((xs[at] + xs[at + 1]) / 2);
    const next = [...xs.slice(0, at + 1), nx, ...xs.slice(at + 1)];
    onChange({ ...geom, xs: next }); setSel(at + 1);
  };
  const delLine = () => {
    if (sel == null || xs.length <= 3) return;
    const next = xs.filter((_, i) => i !== sel);
    onChange({ ...geom, xs: next, leftCols: Math.min(geom.leftCols, Math.max(1, next.length - 2)) }); setSel(null);
  };
  const hdrBottom = geom.ys.length ? geom.ys[Math.min(geom.headerRows, geom.ys.length - 1)] : 0;
  return (
    <div className="bi-editor">
      <div className="bi-bar">
        <Button size="sm" variant="soft" onClick={addLine}>+ Thêm vạch</Button>
        <Button size="sm" variant="soft" disabled={sel == null || xs.length <= 3} onClick={delLine}>Xoá vạch đã chọn</Button>
        <span className="grow" />
        <Button size="sm" variant="ghost" aria-label="Thu nhỏ ảnh" onClick={() => setZoom(Math.max(0.3, z - 0.25))}>−</Button>
        <Button size="sm" variant="ghost" onClick={() => setZoom(null)}>Vừa khung</Button>
        <Button size="sm" variant="ghost" aria-label="Phóng to ảnh" onClick={() => setZoom(Math.min(4, z + 0.25))}>+</Button>
      </div>
      <div className="bi-scroll" ref={box}>
        <div className="bi-roles" style={{ width: geom.width * z }}>
          {xs.slice(0, -1).map((x, i) => (
            <span key={i} className={i < geom.leftCols ? "left" : ""} style={{ left: x * z, width: Math.max(8, (xs[i + 1] - x) * z) }}>{i < geom.leftCols ? ROLE[i] ?? `Cột ${i + 1}` : i - geom.leftCols + 1}</span>
          ))}
        </div>
        <div className="bi-stage" ref={stage} style={{ width: geom.width * z, height: geom.height * z }} data-testid="bi-stage">
          <img src={url} alt="Ảnh bảng khách gửi" draggable={false} />
          {hdrBottom > 0 && <div className="bi-head" style={{ height: hdrBottom * z }} />}
          {ys.map((y, i) => <div key={i} className="bi-hl" style={{ top: y * z }} />)}
          {xs.map((x, i) => (
            <div key={i} className={"bi-vl" + (sel === i ? " sel" : "")} style={{ left: x * z }} role="slider" tabIndex={0}
              aria-label={`Vạch cột ${i + 1}`} aria-valuemin={0} aria-valuemax={geom.width} aria-valuenow={x}
              data-testid={`bi-vl-${i}`}
              onPointerDown={down(i)} onPointerMove={mv(i)} onPointerUp={up} onPointerCancel={up} onKeyDown={key(i)} onFocus={() => setSel(i)} />
          ))}
        </div>
      </div>
    </div>
  );
}
