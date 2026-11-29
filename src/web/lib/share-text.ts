/** Chia sẻ / sao chép văn bản (mẫu tin gửi Zalo). Không phụ thuộc React để dùng lại ở mọi màn. */
import { toast } from "../components/toast";

/** Chép vào clipboard; dự phòng bằng textarea + execCommand khi trình duyệt chặn Clipboard API. Trả về true nếu chép được. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { return document.execCommand("copy"); } catch { return false; } finally { ta.remove(); }
  }
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** `navigator.share` nếu có (điện thoại), không thì sao chép. Người dùng đóng bảng chia sẻ thì im lặng. */
export async function shareOrCopy(title: string, text: string): Promise<ShareResult> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try { await navigator.share({ title, text }); return "shared"; }
    catch (e) { if ((e as Error)?.name === "AbortError") return "cancelled"; /* lỗi khác → thử sao chép */ }
  }
  if (await copyToClipboard(text)) { toast("Đã sao chép tin nhắn", "ok"); return "copied"; }
  toast("Không sao chép được, hãy bôi đen và chép tay", "error");
  return "failed";
}
