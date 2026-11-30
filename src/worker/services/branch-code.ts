/** Mã chi nhánh kế tiếp của khách: <mã khách>-CN01, -CN02… (bỏ qua số đã dùng, kể cả mã nhập tay trong `taken`). */
export function nextBranchCode(customerCode: string, taken: Set<string>) {
  let n = 1;
  for (const t of taken) {
    const m = t.startsWith(`${customerCode}-CN`) ? /^\d+$/.exec(t.slice(customerCode.length + 3)) : null;
    if (m) n = Math.max(n, Number(m[0]) + 1);
  }
  return `${customerCode}-CN${String(n).padStart(2, "0")}`;
}
