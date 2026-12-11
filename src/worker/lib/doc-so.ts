/**
 * Đọc số tiền VND thành chữ tiếng Việt cho dòng "Bằng chữ" trên chứng từ in.
 * Dùng chung cho máy chủ (PDF) và trình duyệt (bản in hoá đơn, phiếu thu chi): chỉ dùng JS thuần.
 *   1300000 → "Một triệu ba trăm nghìn đồng"; 1000005 → "Một triệu không trăm linh năm đồng".
 */
const DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

/** Đọc một nhóm 3 chữ số (0–999). `full`: nhóm không đứng đầu → luôn đọc hàng trăm ("không trăm"). */
function read3(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  const out: string[] = [];
  if (h > 0 || full) out.push(DIGITS[h], "trăm");
  if (t === 0) {
    if (u > 0 && (h > 0 || full)) out.push("linh");
  } else if (t === 1) out.push("mười");
  else out.push(DIGITS[t], "mươi");
  if (u > 0) {
    if (u === 1 && t >= 2) out.push("mốt");
    else if (u === 5 && t >= 1) out.push("lăm");
    else if (u === 4 && t >= 2) out.push("tư");
    else out.push(DIGITS[u]);
  }
  return out.join(" ");
}

/** Đọc số nguyên dương nhỏ hơn 1 tỷ. */
function readBelowBillion(n: number, full: boolean): string {
  const units = ["", "nghìn", "triệu"];
  const groups = [n % 1000, Math.floor(n / 1000) % 1000, Math.floor(n / 1_000_000)];
  const parts: string[] = [];
  let started = false;
  for (let i = 2; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    parts.push(read3(g, started || full) + (units[i] ? " " + units[i] : ""));
    started = true;
  }
  return parts.join(" ");
}

function readInt(n: number, full = false): string {
  if (n < 1_000_000_000) return readBelowBillion(n, full);
  const hi = Math.floor(n / 1_000_000_000), lo = n % 1_000_000_000;
  return [readInt(hi, full) + " tỷ", lo ? readBelowBillion(lo, true) : ""].filter(Boolean).join(" ");
}

/** Số tiền (VND, làm tròn tới đồng) → chữ, viết hoa chữ đầu, kết thúc bằng "đồng". */
export function amountInWords(vnd: number): string {
  const n = Math.round(vnd);
  if (!Number.isFinite(n)) return "";
  if (n === 0) return "Không đồng";
  const s = (n < 0 ? "âm " : "") + readInt(Math.abs(n)) + " đồng";
  return s.charAt(0).toUpperCase() + s.slice(1);
}
