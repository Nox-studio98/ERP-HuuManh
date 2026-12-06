/**
 * Hộp xác nhận chung trong app (thay `window.confirm` / `alert` của trình duyệt).
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Huỷ phiếu nháp PN-01?", confirmLabel: "Huỷ phiếu", danger: true }))) return;
 *
 * Máy tính: Dialog của Astryx; điện thoại: BottomSheet cao vừa nội dung (`height="hug"`), không kéo dài hết màn hình.
 * Enter = đồng ý, Esc / bấm nền = huỷ. Một hộp mở một lúc: mở hộp mới khi hộp cũ còn mở thì hộp cũ coi như "Huỷ".
 * `ConfirmHost` gắn một lần ở App (cạnh `Toaster`).
 */
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { useMediaQuery } from "@astryxdesign/core/hooks";

export type ConfirmOptions = {
  title: string;
  /** câu giải thích dưới tiêu đề */ message?: ReactNode;
  confirmLabel?: string; cancelLabel?: string;
  /** hành động xoá / huỷ: nút đỏ */ danger?: boolean;
  /** chỉ thông báo (thay `alert`): một nút "Đã hiểu" */ alertOnly?: boolean;
};
type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let cur: Pending | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const close = (ok: boolean) => { const p = cur; cur = null; emit(); p?.resolve(ok); };

/** Mở hộp xác nhận; Promise trả `true` khi người dùng đồng ý. */
export function confirmDialog(o: ConfirmOptions | string): Promise<boolean> {
  if (cur) close(false);
  return new Promise<boolean>((resolve) => { cur = { ...(typeof o === "string" ? { title: o } : o), resolve }; emit(); });
}
/** Thông báo một nút (thay `alert`). */
export const alertDialog = (title: string, message?: ReactNode) => confirmDialog({ title, message, alertOnly: true, confirmLabel: "Đã hiểu" }).then(() => undefined);
export const useConfirm = () => confirmDialog;

export function ConfirmHost() {
  const p = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);
  const narrow = useMediaQuery("(max-width: 767px)");
  useEffect(() => {
    if (!p) return;
    // Enter = đồng ý (trừ khi đang đứng trên một nút khác — để Enter bấm đúng nút đó)
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "BUTTON" || t.tagName === "TEXTAREA" || t.tagName === "A")) return;
      e.preventDefault(); e.stopPropagation(); close(true);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [p]);
  if (!p) return null;
  const onOpenChange = (o: boolean) => { if (!o) close(false); };
  const body = (
    <VStack gap={4} data-testid="confirm-dialog">
      <VStack gap={1}>
        <Heading level={3}>{p.title}</Heading>
        {p.message ? <Text type="supporting">{p.message}</Text> : null}
      </VStack>
      <HStack gap={2} justify="end" wrap="wrap">
        {!p.alertOnly && (narrow
          ? <StackItem size="fill"><Button label={p.cancelLabel ?? "Huỷ"} variant="secondary" width="100%" onClick={() => close(false)} /></StackItem>
          : <Button label={p.cancelLabel ?? "Huỷ"} variant="ghost" onClick={() => close(false)} />)}
        {narrow
          ? <StackItem size="fill"><Button label={p.confirmLabel ?? "Đồng ý"} variant={p.danger ? "destructive" : "primary"} width="100%" onClick={() => close(true)} /></StackItem>
          : <Button label={p.confirmLabel ?? "Đồng ý"} variant={p.danger ? "destructive" : "primary"} onClick={() => close(true)} />}
      </HStack>
    </VStack>
  );
  return narrow
    ? <BottomSheet isOpen onOpenChange={onOpenChange} label={p.title} height="hug" padding={4}>{body}</BottomSheet>
    : <Dialog isOpen onOpenChange={onOpenChange} width={440} padding={5}>{body}</Dialog>;
}
