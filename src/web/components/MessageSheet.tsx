import { useEffect, useMemo, useState } from "react";
import { get } from "../api";
import { Banner, Button, Sheet, TextArea, useAsync } from "./ui";
import { shareOrCopy } from "../lib/share-text";
import type { ShopInfo } from "../lib/message-templates";

/** Thông tin cửa hàng (hotline, địa chỉ, tài khoản nhận tiền) — chỉ tải khi mở Sheet, lỗi thì bỏ qua các dòng đó. */
function useShopInfo(enabled: boolean) {
  const a = useAsync(() => (enabled ? get("/shop-info", undefined, { silent: true }).catch(() => null) : Promise.resolve(null)), [enabled]);
  return { shop: (a.data ?? null) as ShopInfo | null, loading: enabled && a.loading };
}

/**
 * Sheet "Gửi tin nhắn": xem trước nội dung mẫu tin trong ô soạn (sửa được), công tắc tuỳ chọn, nút Chia sẻ / Sao chép.
 * `build` là hàm thuần dựng nội dung từ thông tin cửa hàng + công tắc.
 */
export function MessageSheet({ open, onClose, title, shareTitle, build, toggle, hint }: {
  open: boolean; onClose: () => void; title: string; shareTitle: string;
  build: (shop: ShopInfo | null, on: boolean) => string;
  toggle?: { label: string; help?: string };
  hint?: string;
}) {
  const { shop, loading } = useShopInfo(open);
  const [on, setOn] = useState(false);
  const generated = useMemo(() => (open && !loading ? build(shop, on) : ""), [open, loading, shop, on]); // eslint-disable-line
  const [text, setText] = useState("");
  useEffect(() => { setText(generated); }, [generated]);
  useEffect(() => { if (!open) setOn(false); }, [open]);
  const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { await shareOrCopy(shareTitle, text); } finally { setBusy(false); } };
  return (
    <Sheet portal open={open} onClose={onClose} title={title}
      footer={<Button block size="lg" loading={busy} disabled={loading || !text.trim()} onClick={send} data-testid="msg-send">Chia sẻ / Sao chép</Button>}>
      <div className="stack" data-testid="msg-sheet">
        {hint && <Banner tone="info">{hint}</Banner>}
        {toggle && (
          <label className="row" style={{ minHeight: 44, gap: 10 }}>
            <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} style={{ width: 22, height: 22 }} data-testid="msg-toggle" />
            <span><b>{toggle.label}</b>{toggle.help && <span className="muted small"> — {toggle.help}</span>}</span>
          </label>
        )}
        <TextArea label="Nội dung tin nhắn (sửa được trước khi gửi)" rows={14} value={text} onChange={(e) => setText(e.target.value)} data-testid="msg-text" style={{ fontFamily: "inherit", lineHeight: 1.5 }} />
      </div>
    </Sheet>
  );
}
