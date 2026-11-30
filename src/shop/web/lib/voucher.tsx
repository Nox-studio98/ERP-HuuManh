import { useState } from "react";
import type { Quote } from "./api";
import { money } from "./format";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Ticket } from "lucide-react";
import { MoneyRow, s } from "../kit";
import { ss } from "./store";

const KEY = "hm_voucher";
/** Mã voucher giữ trong phiên (giỏ → thanh toán). */
export const voucherStore = {
  get: () => ss.get(KEY) ?? "",
  set: (v: string) => (v ? ss.set(KEY, v) : ss.del(KEY)),
};
export function useVoucher() {
  const [code, setCode] = useState(voucherStore.get());
  return { code, set: (v: string) => { voucherStore.set(v); setCode(v); } };
}

const REASON: Record<string, string> = {
  voucher_not_found: "Không tìm thấy mã này", voucher_inactive: "Mã đã bị khoá", voucher_exhausted: "Mã đã hết lượt sử dụng", voucher_wrong_customer: "Mã dành cho khách khác",
  voucher_customer_limit: "Bạn đã dùng hết lượt của mã này", promotion_inactive: "Chương trình chưa hoặc không còn hiệu lực", channel_not_allowed: "Mã không áp dụng cho đơn online",
  min_order: "Đơn chưa đạt giá trị tối thiểu để dùng mã", not_applicable: "Giỏ hàng chưa có sản phẩm áp dụng mã", combo_incomplete: "Giỏ hàng chưa đủ sản phẩm của combo", no_discount: "Mã không giảm thêm cho đơn này",
  not_best_promotion: "Đang áp dụng ưu đãi tốt hơn cho đơn này",
};
export const voucherReason = (r?: string) => (r ? REASON[r] ?? "Mã không áp dụng được" : "Mã không áp dụng được");

/** Ô nhập voucher + trạng thái áp dụng (dùng ở giỏ hàng và thanh toán). */
export function VoucherBox({ code, onChange, quote, loading, idSuffix = "" }: { code: string; onChange: (v: string) => void; quote: Quote | null; loading: boolean; idSuffix?: string }) {
  const [txt, setTxt] = useState(code);
  const v = quote?.voucher;
  return (
    <VStack gap={2} data-testid="voucher-box" key={idSuffix}>
      <HStack gap={2} vAlign="end">
        <VStack xstyle={s.grow}>
          <TextInput label="Mã giảm giá" placeholder="Nhập mã voucher" startIcon={<Icon icon={Ticket} />} value={txt} onChange={(x) => setTxt(x.toUpperCase())} isDisabled={!!code} autoCapitalize="characters" autoComplete="off"
            onEnter={() => { if (!code && txt.trim()) onChange(txt.trim()); }} />
        </VStack>
        {code ? <Button label="Bỏ mã" variant="ghost" onClick={() => { onChange(""); setTxt(""); }} /> : <Button label="Áp dụng" variant="secondary" isDisabled={!txt.trim()} onClick={() => onChange(txt.trim())} />}
      </HStack>
      {code && loading && !v && <Text type="supporting" size="sm" color="secondary">Đang kiểm tra mã…</Text>}
      {code && v && v.applied && <Text type="supporting" size="sm" weight="semibold" color="accent" data-testid="voucher-ok">Đã áp dụng mã {v.code}{quote && quote.discount > 0 ? `: giảm ${money(quote.discount)}` : ""}</Text>}
      {code && v && !v.applied && <Text type="supporting" size="sm" xstyle={s.errorText} role="alert" data-testid="voucher-bad">Mã {v.code} không áp dụng được: {voucherReason(v.reason)}.</Text>}
    </VStack>
  );
}

/** Các dòng giảm giá trong bảng tổng. */
export function DiscountRows({ quote }: { quote: Quote | null }) {
  if (!quote || !(quote.discount > 0)) return null;
  const ds = quote.discounts?.length ? quote.discounts : [{ promotionId: 0, amount: quote.discount, description: "Giảm giá" }];
  return <>{ds.map((d, i) => <MoneyRow key={i} testId="discount-row" label={d.description || "Khuyến mãi"} value={`-${money(d.amount)}`} tone="success" />)}</>;
}
