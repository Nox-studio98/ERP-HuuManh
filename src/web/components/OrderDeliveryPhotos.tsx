// Ảnh giao hàng trong Chi tiết Đơn hàng (Astryx chuẩn hệ thống: Thumbnail + Dialog Lightbox, hỗ trợ chụp camera mobile, kéo thả, dán Ctrl+V và tự nén ảnh lớn).
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Camera, ChevronLeft, ChevronRight, Download, ImagePlus, Trash2 } from "lucide-react";
import { ApiError, del, upload } from "../api";
import { confirmDialog } from "./confirm";
import { toast } from "./toast";
import { fmtDateTime, fmtTime } from "../format";
import { useAuth, useCan } from "../store";

export const MAX_DELIVERY_PHOTOS = 6;
const PASS_THROUGH_BYTES = 1_500_000;
const MAX_UPLOAD_BYTES = 1_900_000;
const MAX_DIMENSION = 1600;

export type DeliveryPhoto = {
  id: number;
  orderId: number;
  url: string;
  contentType: string;
  size: number;
  caption?: string | null;
  createdBy?: number | null;
  createdByName?: string | null;
  createdAt: string;
};

const st = stylex.create({
  section: {
    borderRadius: 10,
    paddingTop: 2,
    outlineStyle: "none",
  },
  dragging: {
    outlineWidth: 2,
    outlineStyle: "dashed",
    outlineColor: colorVars["--color-border-emphasized"],
    outlineOffset: 6,
  },
  stage: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0e1110",
    borderRadius: 10,
    overflow: "hidden",
    minHeight: 280,
    padding: 8,
  },
  stageImg: {
    maxWidth: "100%",
    maxHeight: "62dvh",
    objectFit: "contain",
    display: "block",
    borderRadius: 6,
  },
  stageImgCompact: {
    maxWidth: "100%",
    maxHeight: "66dvh",
    objectFit: "contain",
    display: "block",
    borderRadius: 6,
  },
  mobileBtnRow: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 8,
  },
});

const fmtSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const VALID_TYPES: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};

function hasMatchingExt(file: File): boolean {
  const exts = VALID_TYPES[file.type];
  if (!exts) return false;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return exts.includes(ext);
}

/** Tự nén ảnh chụp điện thoại lớn (> 1.5 MB hoặc định dạng khác) về JPEG ≤ 1600px để tải nhanh trên 4G và không vượt ngưỡng 2 MB của R2. */
async function prepareImage(file: File): Promise<File> {
  if (file.size > 0 && file.size <= PASS_THROUGH_BYTES && hasMatchingExt(file)) return file;
  if (typeof document === "undefined" || typeof URL === "undefined") return file;
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode_failed"));
      el.src = objUrl;
    });
    const ratio = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const toBlob = (q: number) => new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
    let blob = await toBlob(0.82);
    if (blob && blob.size > MAX_UPLOAD_BYTES) blob = await toBlob(0.65);
    if (!blob) return file;
    const base = (file.name || "anh-giao-hang").replace(/\.[^.]+$/, "");
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function OrderDeliveryPhotos({
  orderId,
  orderCode,
  orderStatus,
  photos: initialPhotos,
  mobile = false,
  onChanged,
}: {
  orderId: number;
  orderCode: string;
  orderStatus: string;
  photos: DeliveryPhoto[];
  mobile?: boolean;
  onChanged: () => void;
}) {
  const can = useCan();
  const me = useAuth().user;
  const compact = useMediaQuery("(max-width: 768px)");
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const [list, setList] = useState<DeliveryPhoto[]>(initialPhotos);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);

  useEffect(() => {
    setList(initialPhotos);
  }, [orderId, initialPhotos]);

  const editable = orderStatus !== "cancelled";
  const canAdd = editable && (can("pos.sell") || can("orders.edit") || can("b2b.deliver") || can("orders.online.manage"));
  const canDelete = (p: DeliveryPhoto) => editable && (can("orders.edit") || (canAdd && p.createdBy != null && p.createdBy === me?.id));

  const uploadFiles = async (rawFiles: FileList | File[]) => {
    const files = Array.from(rawFiles).filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(f.name));
    if (!files.length) return;
    const left = Math.max(0, MAX_DELIVERY_PHOTOS - list.length);
    if (left === 0) {
      toast(`Đơn này đã đủ tối đa ${MAX_DELIVERY_PHOTOS} ảnh giao hàng`, "error");
      return;
    }
    const batch = files.slice(0, left);
    if (files.length > left) toast(`Chỉ tải thêm tối đa ${left} ảnh (giới hạn ${MAX_DELIVERY_PHOTOS} ảnh/đơn)`, "info");

    setBusy(true);
    let okCount = 0;
    let latest: DeliveryPhoto[] | null = null;
    try {
      for (const f of batch) {
        const ready = await prepareImage(f);
        const res = await upload<{ items?: DeliveryPhoto[] }>(`/orders/${orderId}/delivery-photos`, ready);
        okCount += 1;
        if (Array.isArray(res?.items)) latest = res.items;
      }
      if (latest) setList(latest);
      if (okCount > 0) {
        toast(okCount === 1 ? "Đã thêm ảnh giao hàng" : `Đã thêm ${okCount} ảnh giao hàng`, "ok");
        onChanged();
      }
    } catch {
      /* toast do api hiển thị */
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async (photo: DeliveryPhoto) => {
    const ok = await confirmDialog({
      title: "Xoá ảnh giao hàng?",
      message: "Ảnh sẽ bị xoá khỏi đơn hàng và không thể khôi phục.",
      confirmLabel: "Xoá ảnh",
      cancelLabel: "Huỷ",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await del<{ items?: DeliveryPhoto[] }>(`/orders/${orderId}/delivery-photos/${photo.id}`, undefined, { silent: true });
      const next = Array.isArray(res?.items) ? res.items : list.filter((x) => x.id !== photo.id);
      setList(next);
      setPreviewIdx((cur) => {
        if (cur === null) return null;
        if (next.length === 0) return null;
        return Math.min(cur, next.length - 1);
      });
      toast("Đã xoá ảnh giao hàng", "ok");
      onChanged();
    } catch (er) {
      toast(er instanceof ApiError ? er.message : "Không xoá được ảnh", "error");
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!canAdd || busy) return;
    if (e.dataTransfer?.files?.length) void uploadFiles(e.dataTransfer.files);
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (!canAdd || busy) return;
    const files: File[] = [];
    for (const item of Array.from(e.clipboardData?.items ?? [])) {
      if (item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      void uploadFiles(files);
    }
  };

  useEffect(() => {
    if (previewIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && list.length > 1) setPreviewIdx((i) => (i === null ? null : (i - 1 + list.length) % list.length));
      if (e.key === "ArrowRight" && list.length > 1) setPreviewIdx((i) => (i === null ? null : (i + 1) % list.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewIdx, list.length]);

  const current = previewIdx !== null ? list[previewIdx] ?? null : null;
  const lastPhoto = list.length ? list[list.length - 1] : null;

  const downloadCurrent = () => {
    if (!current || previewIdx === null) return;
    const ext = current.contentType === "image/png" ? "png" : current.contentType === "image/webp" ? "webp" : "jpg";
    const a = document.createElement("a");
    a.href = current.url;
    a.download = `${orderCode}-giao-hang-${previewIdx + 1}.${ext}`;
    a.click();
  };

  const hiddenInputs = canAdd ? (
    <>
      <input
        ref={galleryInput}
        data-testid="delivery-photo-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void uploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInput}
        data-testid="delivery-photo-camera"
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void uploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  ) : null;

  const thumbs = list.length > 0 ? (
    <HStack gap={2} wrap="wrap" data-testid="delivery-photos-grid">
      {list.map((p, idx) => (
        <Thumbnail
          key={p.id}
          src={p.url}
          alt={`Ảnh giao hàng ${idx + 1} — ${orderCode}`}
          label={`Ảnh giao hàng ${idx + 1}`}
          showRemoveOn="always"
          onClick={() => setPreviewIdx(idx)}
          onRemove={
            canDelete(p)
              ? (e) => {
                  e.stopPropagation();
                  void removePhoto(p);
                }
              : undefined
          }
        />
      ))}
    </HStack>
  ) : null;

  const lightbox = (
    <Dialog
      isOpen={current !== null}
      onOpenChange={(open) => {
        if (!open) setPreviewIdx(null);
      }}
      purpose="info"
      variant={compact ? "fullscreen" : "standard"}
      width={compact ? undefined : "min(860px, calc(100vw - 32px))"}
      maxHeight={compact ? undefined : "92dvh"}
      padding={0}
    >
      {current && previewIdx !== null ? (
        <Layout
          height="fill"
          padding={compact ? 3 : 4}
          defaultHasDividers
          header={
            <DialogHeader
              title={`Ảnh giao hàng (${previewIdx + 1}/${list.length}) · ${orderCode}`}
              subtitle={[
                current.caption || null,
                fmtDateTime(current.createdAt),
                current.createdByName ? `bởi ${current.createdByName}` : null,
                fmtSize(current.size),
              ]
                .filter(Boolean)
                .join(" · ")}
              onOpenChange={(open) => {
                if (!open) setPreviewIdx(null);
              }}
            />
          }
          content={
            <LayoutContent padding={compact ? 3 : 4}>
              <div {...stylex.props(st.stage)} data-testid="delivery-photo-lightbox">
                <img
                  src={current.url}
                  alt={`Ảnh giao hàng ${previewIdx + 1} của đơn ${orderCode}`}
                  {...stylex.props(compact ? st.stageImgCompact : st.stageImg)}
                />
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider padding={compact ? 3 : 4}>
              <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
                <HStack gap={2} vAlign="center">
                  {list.length > 1 ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        label="Trước"
                        icon={<Icon icon={ChevronLeft} />}
                        onClick={() => setPreviewIdx((previewIdx - 1 + list.length) % list.length)}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        label="Sau"
                        icon={<Icon icon={ChevronRight} />}
                        onClick={() => setPreviewIdx((previewIdx + 1) % list.length)}
                      />
                    </>
                  ) : null}
                </HStack>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Button size="sm" variant="secondary" label="Tải ảnh về" icon={<Icon icon={Download} />} onClick={downloadCurrent} />
                  {canDelete(current) ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      label="Xoá ảnh"
                      icon={<Icon icon={Trash2} />}
                      isLoading={busy}
                      onClick={() => void removePhoto(current)}
                    />
                  ) : null}
                </HStack>
              </HStack>
            </LayoutFooter>
          }
        />
      ) : null}
    </Dialog>
  );

  if (mobile) {
    return (
      <>
        <div data-testid="order-delivery-photos">
        <Card variant="muted" padding={3}>
          <VStack gap={3}>
            <HStack justify="between" vAlign="center" gap={2}>
              <HStack gap={2} vAlign="center">
                <Heading level={4}>Ảnh giao hàng</Heading>
                <Badge label={`${list.length}/${MAX_DELIVERY_PHOTOS}`} variant={list.length ? "success" : "neutral"} />
              </HStack>
              {lastPhoto ? <Text type="supporting">{fmtTime(lastPhoto.createdAt)}</Text> : null}
            </HStack>
            {thumbs ?? (
              <Text type="supporting">
                Chưa có ảnh giao hàng. Chụp hàng tại điểm giao hoặc phiếu ký nhận để đối soát khi cần.
              </Text>
            )}
            {canAdd && list.length < MAX_DELIVERY_PHOTOS ? (
              <div {...stylex.props(st.mobileBtnRow)}>
                <Button
                  size="sm"
                  variant="primary"
                  width="100%"
                  label="Chụp ảnh"
                  icon={<Icon icon={Camera} />}
                  isLoading={busy}
                  onClick={() => cameraInput.current?.click()}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  width="100%"
                  label="Chọn từ máy"
                  icon={<Icon icon={ImagePlus} />}
                  isDisabled={busy}
                  onClick={() => galleryInput.current?.click()}
                />
              </div>
            ) : null}
          </VStack>
        </Card>
        </div>
        {hiddenInputs}
        {lightbox}
      </>
    );
  }

  return (
    <>
      <Divider />
      <div
        data-testid="order-delivery-photos"
        tabIndex={0}
        onDragOver={(e) => {
          if (!canAdd) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onPaste={onPaste}
        {...stylex.props(st.section, dragging && st.dragging)}
      >
        <VStack gap={2}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={4}>Ảnh giao hàng</Heading>
              <Badge label={`${list.length}/${MAX_DELIVERY_PHOTOS}`} variant={list.length ? "success" : "neutral"} />
              {lastPhoto ? (
                <Text type="supporting">
                  Cập nhật {fmtTime(lastPhoto.createdAt)}
                  {lastPhoto.createdByName ? ` · ${lastPhoto.createdByName}` : ""} · Bấm ảnh để xem phóng to
                </Text>
              ) : null}
            </HStack>
            {canAdd && list.length < MAX_DELIVERY_PHOTOS ? (
              <Button
                size="sm"
                variant="secondary"
                label="Thêm ảnh"
                icon={<Icon icon={Camera} />}
                isLoading={busy}
                onClick={() => galleryInput.current?.click()}
              />
            ) : null}
          </HStack>
          {thumbs ?? (
            <Text type="supporting">
              Chưa có ảnh giao hàng. Bấm Thêm ảnh, kéo thả hoặc dán ảnh (Ctrl+V) để lưu ảnh hàng giao / phiếu ký nhận (tối đa {MAX_DELIVERY_PHOTOS} ảnh).
            </Text>
          )}
        </VStack>
      </div>
      {hiddenInputs}
      {lightbox}
    </>
  );
}
