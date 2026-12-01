// Chia sẻ hoá đơn dưới dạng ảnh (Zalo…): vẽ phiếu lên canvas, rồi Web Share API với file ảnh; trình duyệt không hỗ trợ thì tải ảnh về.
// Không tạo liên kết công khai (N11 hoãn): ảnh là bản chụp tại thời điểm chia sẻ.
import { lineName } from "../components/Receipt";
import { toast } from "../components/toast";
import { CHANNELS, METHODS, fmtDate, fmtDateTime, money, qtyText } from "../format";

type Row = { l: string; r?: string; bold?: boolean; big?: boolean; muted?: boolean; center?: boolean; rule?: boolean };

/** Các dòng của phiếu (cùng nội dung với <Receipt>). */
export function receiptRows(o: any, names?: Record<number, string>): Row[] {
  const out: Row[] = [
    { l: "CỬA HÀNG RAU HUY HÙNG", bold: true, center: true },
    { l: o.kind === "return" ? "PHIẾU TRẢ HÀNG" : "HOÁ ĐƠN BÁN HÀNG", center: true },
    { l: "", rule: true },
    { l: "Số", r: String(o.code ?? "") },
    { l: "Ngày", r: fmtDateTime(o.createdAt) },
  ];
  if (o.channel) out.push({ l: "Kênh", r: CHANNELS[o.channel] ?? o.channel });
  if (o.customerName) out.push({ l: "Khách", r: String(o.customerName) });
  out.push({ l: "", rule: true });
  for (const l of o.lines ?? []) {
    out.push({ l: lineName(l, names), bold: true });
    out.push({ l: `${qtyText(l.qtyShown ?? l.qtyMilli, l.unit)} × ${money(l.priceShown ?? l.unitPrice)}`, r: money(l.lineTotal), muted: true });
    if (l.note) out.push({ l: `Ghi chú: ${l.note}`, muted: true });
    if (l.discount) out.push({ l: "Giảm", r: `-${money(l.discount)}`, muted: true });
  }
  out.push({ l: "", rule: true });
  if (Array.isArray(o.discounts) && o.discounts.length) for (const d of o.discounts) out.push({ l: d.description, r: `-${money(d.amount)}` });
  else if (o.discount) out.push({ l: "Giảm giá đơn", r: `-${money(o.discount)}` });
  for (const c of o.charges ?? []) out.push({ l: c.name, r: `+${money(c.amount)}` });
  out.push({ l: "TỔNG CỘNG", r: money(o.total), bold: true, big: true });
  for (const p of o.payments ?? []) out.push({ l: METHODS[p.method] ?? p.method, r: money(p.amount) });
  if (o.change) out.push({ l: "Tiền thừa", r: money(o.change) });
  if (o.credit && o.credit.outstanding > 0) {
    out.push({ l: "CÒN NỢ", r: money(o.credit.outstanding), bold: true });
    out.push({ l: "Hạn trả", r: fmtDate(o.credit.dueDate) });
  }
  out.push({ l: "", rule: true });
  out.push({ l: "Cảm ơn quý khách!", center: true });
  return out;
}

/** Vẽ phiếu thành ảnh PNG (rộng ~ 80 mm, nét gấp đôi). */
export async function receiptImageBlob(o: any, names?: Record<number, string>): Promise<Blob> {
  const rows = receiptRows(o, names);
  const W = 440, pad = 24, scale = 2, lh = 26, gap = 6;
  const family = '"Be Vietnam Pro", system-ui, sans-serif';
  try { await document.fonts?.load(`16px ${family}`); } catch { /* dùng phông hệ thống */ }
  const cv = document.createElement("canvas");
  const heightOf = (r: Row) => (r.rule ? 14 : (r.big ? lh + 6 : lh));
  const H = pad * 2 + rows.reduce((s, r) => s + heightOf(r), 0) + gap;
  cv.width = W * scale; cv.height = H * scale;
  const g = cv.getContext("2d")!;
  g.scale(scale, scale);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  g.textBaseline = "middle";
  let y = pad;
  for (const r of rows) {
    const h = heightOf(r), cy = y + h / 2;
    if (r.rule) { g.strokeStyle = "#b9c2bb"; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(pad, cy); g.lineTo(W - pad, cy); g.stroke(); g.setLineDash([]); y += h; continue; }
    g.fillStyle = r.muted ? "#5b665f" : "#1c2520";
    g.font = `${r.bold ? 700 : 400} ${r.big ? 19 : 15}px ${family}`;
    if (r.center) { g.textAlign = "center"; g.fillText(r.l, W / 2, cy); }
    else {
      g.textAlign = "left";
      let left = r.l; const maxLeft = r.r ? W - pad * 2 - g.measureText(r.r).width - 12 : W - pad * 2;
      while (left.length > 1 && g.measureText(left).width > maxLeft) left = left.slice(0, -1);
      g.fillText(left === r.l ? left : left.slice(0, -1) + "…", pad, cy);
      if (r.r) { g.textAlign = "right"; g.fillText(r.r, W - pad, cy); }
    }
    y += h;
  }
  return await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Không vẽ được ảnh"))), "image/png"));
}

export const canShareFiles = () => {
  try { return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] }); } catch { return false; }
};

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Gửi ảnh hoá đơn qua hộp chia sẻ của máy (chọn Zalo…); không hỗ trợ file thì tải ảnh về để gửi tay. */
export async function shareReceiptImage(o: any, names?: Record<number, string>): Promise<"shared" | "downloaded" | "cancelled" | "failed"> {
  try {
    const blob = await receiptImageBlob(o, names);
    const file = new File([blob], `${o.code ?? "hoa-don"}.png`, { type: "image/png" });
    if (canShareFiles() && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `Hoá đơn ${o.code ?? ""}` }); return "shared"; }
      catch (e) { if ((e as Error)?.name === "AbortError") return "cancelled"; throw e; }
    }
    download(blob, file.name);
    toast("Đã tải ảnh hoá đơn — mở Zalo và gửi ảnh vừa tải", "ok");
    return "downloaded";
  } catch { toast("Không tạo được ảnh hoá đơn", "error"); return "failed"; }
}

export async function downloadReceiptImage(o: any, names?: Record<number, string>) {
  try { download(await receiptImageBlob(o, names), `${o.code ?? "hoa-don"}.png`); toast("Đã tải ảnh hoá đơn", "ok"); } catch { toast("Không tạo được ảnh hoá đơn", "error"); }
}
