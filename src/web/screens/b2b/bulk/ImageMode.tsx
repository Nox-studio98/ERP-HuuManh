import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { borderVars, colorVars, radiusVars, spacingVars } from "@astryxdesign/core/theme/tokens.stylex";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Divider } from "@astryxdesign/core/Divider";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Spinner } from "@astryxdesign/core/Spinner";
import { ApiError, get, post, put } from "../../../api";
import { useAsync } from "../../../components/ui";
import { toast } from "../../../components/toast";
import { fmtDateTime } from "../../../format";
import { HStack, VStack, useNarrow } from "../../donsi/kit";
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
  const nho = useNarrow();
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
      <Card padding={4}>
        <VStack gap={3} align="center" role="status" aria-live="polite">
          <Heading level={5}>Đang đọc ảnh bằng AI…</Heading>
          <Spinner size="lg" aria-label="Đang đọc ảnh" />
          <Text><b>{elapsed} giây</b> · thường mất 20–40 giây. Đừng đóng trang.</Text>
          <Text type="supporting" size="sm">Đang gửi {tiles.length} dải ảnh ({cols.length} chi nhánh × {rows.length || "?"} dòng) cho Cloudflare Workers AI. Ảnh không được lưu.</Text>
        </VStack>
      </Card>
    );
  }

  if (phase === "pick" || !src || !geom) {
    const onFile = (f: File | File[] | null) => { const x = Array.isArray(f) ? f[0] : f; if (x) void intake(x, x.name); };
    return (
      <Card padding={4}>
        <VStack gap={3}>
          <Heading level={5}>Ảnh bảng khách gửi</Heading>
          {blocked && <Banner status="info" title={blocked} />}
          {err && <Banner status="error" title={err} />}
          {loading ? (
            <VStack gap={2} align="center" padding={6} role="status"><Spinner size="lg" aria-label="Đang dò đường kẻ lưới" /><Text weight="semibold">Đang dò đường kẻ lưới…</Text></VStack>
          ) : (
            <FileInput mode="dropzone" label="Chọn ảnh bảng" accept="image/png,image/jpeg,image/webp" value={null} onChange={onFile}
              placeholder="Kéo ảnh bảng vào đây, hoặc dán bằng Ctrl+V"
              description="Ảnh chụp màn hình bảng Excel khách gửi qua Zalo (PNG, JPG, WebP). Hệ thống tự dò cột và dòng, bạn chỉ chỉnh vạch nếu lệch." />
          )}
          <Text type="supporting" size="sm">
            AI chỉ đọc ảnh rồi trả bảng số; bạn vẫn duyệt lại những ô máy chưa chắc trước khi tạo đơn. Ảnh không được lưu trên máy chủ.
            {st && st.aiConfigured && ` Hôm nay đã đọc ${st.usedToday}/${st.dailyLimit} ảnh.`}
          </Text>
        </VStack>
      </Card>
    );
  }

  const stepper = (label: string, v: number, min: number, max: number, on: (n: number) => void) => (
    <HStack gap={2} align="center" role="group" aria-label={label}>
      <Text size="sm">{label}</Text>
      <Button size="sm" label={`Giảm ${label}`} isIconOnly icon="−" isDisabled={v <= min} onClick={() => on(v - 1)} />
      <Text weight="bold" hasTabularNumbers>{v}</Text>
      <Button size="sm" label={`Tăng ${label}`} isIconOnly icon="+" isDisabled={v >= max} onClick={() => on(v + 1)} />
    </HStack>
  );
  const setG = (g: Geom) => { setGeom(g); setDirty(true); };
  const readBtn = <Button size="lg" label={`Đọc ảnh (${tiles.length} dải)`} variant="primary" isDisabled={!cols.length || !!blocked} width={nho ? "100%" : undefined} onClick={() => void read()} />;
  return (
    <>
    <Card padding={nho ? 3 : 4}>
      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2} wrap="wrap">
          <Heading level={5}>Chỉnh vạch cột</Heading>
          <Button size="sm" variant="ghost" label="Chọn ảnh khác" onClick={reset} />
        </HStack>
        {blocked && <Banner status="info" title={blocked} />}
        {err && <Banner status="error" title={err} />}
        {tmpl && <Text type="supporting" size="sm">Đang dùng mẫu bảng đã lưu của khách này (cập nhật {fmtDateTime(tmpl.updatedAt)}). Nếu vạch lệch, kéo lại rồi đọc ảnh — mẫu sẽ được cập nhật.</Text>}
        <HStack gap={2} align="center" wrap="wrap" aria-live="polite">
          <Badge variant={cols.length ? "success" : "error"} label={`${cols.length} cột chi nhánh`} />
          <Badge variant={rows.length ? "success" : "warning"} label={rows.length ? `${rows.length} dòng dữ liệu` : "chưa dò được dòng"} />
          <Badge variant={useMask ? "success" : "info"} label={useMask ? "dùng màu ô để đối chiếu" : "không dùng màu ô"} />
          <Text type="supporting" size="sm">{tiles.length} dải gửi AI · {src.name}</Text>
        </HStack>
        {!rows.length && <Banner status="info" title="Chưa dò thấy đường kẻ ngang" description="Không đối chiếu được ô tô màu; vẫn đọc được nhưng sẽ có nhiều ô “cần xem”. Ảnh chụp có đường lưới sẽ cho kết quả tốt nhất." />}
        {cols.length === 0 && <Banner status="error" title="Chưa có cột chi nhánh" description="Kéo / thêm vạch cột để chia các cột, hoặc giảm “Số cột bên trái”." />}
        <HStack gap={4} wrap="wrap">
          {stepper("Số cột bên trái", geom.leftCols, 1, Math.max(1, geom.xs.length - 2), (n) => setG({ ...geom, leftCols: n }))}
          {geom.ys.length > 0 && stepper("Dòng tiêu đề", geom.headerRows, 0, Math.max(0, geom.ys.length - 3), (n) => setG({ ...geom, headerRows: n }))}
        </HStack>
        <LineEditor url={src.url} geom={geom} onChange={setG} />
        <Text type="supporting" size="sm">Kéo vạch dọc màu cam cho khớp đường kẻ cột trong ảnh (hoặc chọn vạch rồi bấm phím mũi tên). Cột bên trái là Tên hàng · ĐVT · TỔNG; các cột sau là chi nhánh. Vùng tô xám nhạt là dòng tiêu đề.</Text>
        <CheckboxInput label={`Nhớ vạch cột này làm mẫu bảng của ${customer?.name ?? "khách"} (lần sau tự dùng lại)`} value={saveTmpl} onChange={(v: boolean) => setSaveTmpl(v)} />
        {!nho && <HStack gap={3} align="center" wrap="wrap">{readBtn}<Text type="supporting" size="sm">Mất khoảng 20–40 giây.</Text></HStack>}
      </VStack>
    </Card>
    {nho && <VStack gap={0} height={96} aria-hidden="true" />}
    {nho && (
      <VStack gap={0} xstyle={ed.sticky} role="region" aria-label="Đọc ảnh">
        <Divider />
        <VStack gap={1} padding={3}>{readBtn}<Text type="supporting" size="xsm" justify="center">Mất khoảng 20–40 giây.</Text></VStack>
      </VStack>
    )}
    </>
  );
}

/*
 * Toạ độ vạch / vùng tiêu đề / kích thước ảnh phụ thuộc phóng to + ảnh người dùng nên không biết trước:
 * dùng style động của StyleX (hàm trong stylex.create → biến CSS `--x-*` trên đúng phần tử đó), không có giá trị cứng.
 */
const ed = stylex.create({
  // điện thoại: cố định sát đáy, trên thanh tab dưới (--tab-h, như .bk-bar); đặt ngoài Card vì tổ tiên có overflow làm sticky không dính
  sticky: { position: "fixed", insetInline: 0, zIndex: 25, bottom: "calc(var(--tab-h, 0px) + env(safe-area-inset-bottom, 0px))", backgroundColor: colorVars["--color-background-surface"] },
  scroll: { position: "relative", overflow: "auto", maxHeight: "60dvh", backgroundColor: colorVars["--color-background-muted"], borderRadius: radiusVars["--radius-element"], borderWidth: borderVars["--border-width"], borderStyle: "solid", borderColor: colorVars["--color-border"] },
  roles: (w: number) => ({ position: "relative", width: w, height: spacingVars["--spacing-6"], backgroundColor: colorVars["--color-background-surface"] }),
  role: (left: number, w: number) => ({ position: "absolute", top: 0, left, width: w, height: spacingVars["--spacing-6"], overflow: "hidden", justifyContent: "center", alignItems: "center", borderInlineEndWidth: borderVars["--border-width"], borderInlineEndStyle: "solid", borderInlineEndColor: colorVars["--color-border"] }),
  roleLeft: { backgroundColor: colorVars["--color-background-orange"] },
  stage: (w: number, h: number) => ({ position: "relative", width: w, height: h, touchAction: "pan-x pan-y", userSelect: "none" }),
  img: { display: "block", width: "100%", height: "100%", pointerEvents: "none" },
  head: (h: number) => ({ position: "absolute", insetInline: 0, top: 0, height: h, backgroundColor: colorVars["--color-background-gray"], pointerEvents: "none" }),
  hl: (y: number) => ({ position: "absolute", insetInline: 0, top: y, height: 0, borderTopWidth: borderVars["--border-width"], borderTopStyle: "dashed", borderTopColor: colorVars["--color-border-blue"], pointerEvents: "none" }),
  vl: (x: number) => ({ position: "absolute", top: 0, bottom: 0, left: x, width: spacingVars["--spacing-6"], transform: "translateX(-50%)", cursor: "ew-resize", touchAction: "none", zIndex: 2, alignItems: "center" }),
  vlLine: { width: spacingVars["--spacing-0-5"], height: "100%", backgroundColor: colorVars["--color-border-orange"], opacity: 0.85 },
  vlSel: { width: spacingVars["--spacing-1"], opacity: 1 },
});

/** Ảnh + vạch dọc kéo được (chuột, cảm ứng, phím mũi tên) + vạch ngang dò được + vùng tiêu đề. */
function LineEditor({ url, geom, onChange }: { url: string; geom: Geom; onChange: (g: Geom) => void }) {
  const box = useRef<HTMLElement>(null);
  const stage = useRef<HTMLElement>(null);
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
  const down = (i: number) => (e: RPointerEvent<HTMLElement>) => { e.currentTarget.setPointerCapture(e.pointerId); dragging.current = i; setSel(i); };
  const mv = (i: number) => (e: RPointerEvent<HTMLElement>) => {
    if (dragging.current !== i || !stage.current) return;
    move(i, (e.clientX - stage.current.getBoundingClientRect().left) / z);
  };
  const up = (e: RPointerEvent<HTMLElement>) => { dragging.current = null; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* đã nhả */ } };
  const key = (i: number) => (e: KeyboardEvent) => {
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
    <VStack gap={2}>
      <HStack gap={2} align="center" wrap="wrap">
        <Button size="sm" label="+ Thêm vạch" onClick={addLine} />
        <Button size="sm" label="Xoá vạch đã chọn" isDisabled={sel == null || xs.length <= 3} onClick={delLine} />
        <HStack gap={1} align="center">
          <Button size="sm" variant="ghost" label="Thu nhỏ ảnh" isIconOnly icon="−" onClick={() => setZoom(Math.max(0.3, z - 0.25))} />
          <Button size="sm" variant="ghost" label="Vừa khung" onClick={() => setZoom(null)} />
          <Button size="sm" variant="ghost" label="Phóng to ảnh" isIconOnly icon="+" onClick={() => setZoom(Math.min(4, z + 0.25))} />
        </HStack>
      </HStack>
      <VStack gap={0} ref={box} xstyle={ed.scroll}>
        <VStack gap={0} xstyle={ed.roles(geom.width * z)}>
          {xs.slice(0, -1).map((x, i) => (
            <VStack key={i} gap={0} xstyle={[ed.role(x * z, Math.max(8, (xs[i + 1] - x) * z)), i < geom.leftCols && ed.roleLeft]}>
              <Text size="3xs" weight={i < geom.leftCols ? "semibold" : "normal"} type={i < geom.leftCols ? "body" : "supporting"} maxLines={1}>{i < geom.leftCols ? ROLE[i] ?? `Cột ${i + 1}` : i - geom.leftCols + 1}</Text>
            </VStack>
          ))}
        </VStack>
        <VStack gap={0} ref={stage} xstyle={ed.stage(geom.width * z, geom.height * z)} data-testid="bi-stage">
          <img src={url} alt="Ảnh bảng khách gửi" draggable={false} {...stylex.props(ed.img)} />
          {hdrBottom > 0 && <VStack gap={0} xstyle={ed.head(hdrBottom * z)} />}
          {ys.map((y, i) => <VStack key={i} gap={0} xstyle={ed.hl(y * z)} />)}
          {xs.map((x, i) => (
            <VStack key={i} gap={0} xstyle={ed.vl(x * z)} role="slider" tabIndex={0}
              aria-label={`Vạch cột ${i + 1}`} aria-valuemin={0} aria-valuemax={geom.width} aria-valuenow={x}
              data-testid={`bi-vl-${i}`}
              onPointerDown={down(i)} onPointerMove={mv(i)} onPointerUp={up} onPointerCancel={up} onKeyDown={key(i)} onFocus={() => setSel(i)}>
              <VStack gap={0} xstyle={[ed.vlLine, sel === i && ed.vlSel]} />
            </VStack>
          ))}
        </VStack>
      </VStack>
    </VStack>
  );
}
