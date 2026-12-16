import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Switch } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { CheckCircle2, History, RefreshCw } from "lucide-react";
import { ApiError, get, items, post } from "../api";
import { openPdf } from "../download";
import { fmtDateTime, money, qtyText, unitLabel } from "../format";
import { FormWizardDialog, type WizardStep } from "./FormWizardDialog";
import { toast } from "./toast";

type PriceListOpt = { id: number; name: string; kind: string; active: number };

export interface RepricePreviewResponse {
  mode: "customer_auto" | "price_list";
  targetPriceList: { id: number; name: string; kind: string } | null;
  productsSummary: {
    productId: number;
    productName: string;
    sku: string | null;
    baseUnit: string;
    oldPrices: number[];
    newPrices: number[];
    priceListNames: string[];
    ordersCount: number;
    totalQtyMilli: number;
    potentialDelta: number;
    hasManualOverride: boolean;
    hasPendingZero: boolean;
    hasBelowCost: boolean;
    excluded: boolean;
  }[];
  customersSummary: {
    customerId: number | null;
    customerName: string;
    customerGroupName: string | null;
    ordersCount: number;
    oldTotal: number;
    newTotal: number;
    deltaTotal: number;
    debtBefore: number | null;
    debtAfter: number | null;
    creditCreated: number;
    extraReceivable: number;
  }[];
  eligibleOrders: {
    orderId: number;
    code: string;
    channel: string;
    createdAt: string;
    customerId: number | null;
    customerName: string | null;
    customerGroupName: string | null;
    addressLabel: string | null;
    oldTotal: number;
    newTotal: number;
    deltaTotal: number;
    paymentKind: "credit" | "paid";
    selected: boolean;
    changedLinesCount: number;
    hasBelowCost: boolean;
    hasManualOverride: boolean;
    lines: {
      orderLineId: number;
      productId: number;
      productName: string;
      unit: string;
      baseUnit: string;
      qtyMilli: number;
      oldUnitPrice: number;
      newUnitPrice: number;
      priceListName: string | null;
      oldLineTotal: number;
      newLineTotal: number;
      belowCost: boolean;
      isManualOverride: boolean;
      wasPendingZero: boolean;
      changed: boolean;
    }[];
  }[];
  skippedOrders: {
    orderId: number;
    code: string;
    createdAt: string;
    customerName: string | null;
    total: number;
    reasonCode: string;
    reason: string;
  }[];
  totals: {
    ordersCount: number;
    selectedOrdersCount: number;
    skippedOrdersCount: number;
    oldTotal: number;
    newTotal: number;
    deltaTotal: number;
    creditCreated: number;
    extraReceivable: number;
  };
  expectedDeltaTotal: number;
}

interface RepriceApplyResponse {
  adjustments: {
    code: string;
    customerId: number | null;
    customerName: string;
    ordersCount: number;
    oldTotal: number;
    newTotal: number;
    deltaTotal: number;
    creditCreated: number;
    extraReceivable: number;
    debtAfter: number | null;
    creditAfter: number | null;
  }[];
  updatedOrderIds: number[];
  totals: RepricePreviewResponse["totals"];
}

export type RepriceByPriceListDialogProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  orderIds?: number[];
  customer?: {
    id: number;
    name: string;
    code?: string;
    groupName?: string | null;
    addresses?: { id: number; label: string }[];
  };
  defaultPriceListId?: number;
  onDone?: () => void;
};

function todayYmd(offsetDays = 0) {
  const d = new Date(Date.now() + 7 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}

function signedMoney(v: number) {
  if (v === 0) return money(0);
  return `${v > 0 ? "+" : "-"}${money(Math.abs(v))}`;
}

function priceRangeText(vals: number[]) {
  if (!vals.length) return "—";
  if (vals.length === 1) return money(vals[0]);
  return `${money(vals[0])} – ${money(vals[vals.length - 1])}`;
}

function fmtShortDay(iso: string) {
  try {
    return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function useRepricedOrderIds(ids: number[], rev = 0): Set<number> {
  const [set, setSet] = useState<Set<number>>(() => new Set());
  const key = ids.join(",");
  useEffect(() => {
    if (!key) {
      setSet(new Set());
      return;
    }
    let live = true;
    get<{ ids: number[] }>("/orders/price-adjusted-ids", { ids: key }, { silent: true })
      .then((r) => { if (live) setSet(new Set(r.ids ?? [])); })
      .catch(() => { /* bỏ qua nếu lỗi mạng */ });
    return () => { live = false; };
  }, [key, rev]);
  return set;
}

export function RepriceByPriceListDialog({
  isOpen,
  onOpenChange,
  orderIds,
  customer,
  defaultPriceListId,
  onDone,
}: RepriceByPriceListDialogProps) {
  const wasOpenRef = useRef(false);
  const [lockedOrderIds, setLockedOrderIds] = useState<number[] | undefined>(() => (orderIds?.length ? [...orderIds] : undefined));
  const hasOrderIds = !!(lockedOrderIds && lockedOrderIds.length > 0);

  const [step, setStep] = useState(() => (orderIds?.length ? 1 : 0));
  const [from, setFrom] = useState(() => todayYmd(-7));
  const [to, setTo] = useState(() => todayYmd(0));
  const [addressId, setAddressId] = useState<string>("");
  const [mode, setMode] = useState<"customer_auto" | "price_list">(defaultPriceListId ? "price_list" : "customer_auto");
  const [priceListId, setPriceListId] = useState<string>(defaultPriceListId ? String(defaultPriceListId) : "");
  const [includeBaseFallback, setIncludeBaseFallback] = useState(false);
  const [includePendingZero, setIncludePendingZero] = useState(true);
  const [skipManualOverrides, setSkipManualOverrides] = useState(false);
  const [excludeProductIds, setExcludeProductIds] = useState<number[]>([]);
  const [excludeOrderIds, setExcludeOrderIds] = useState<number[]>([]);
  const [reason, setReason] = useState("Cập nhật lại giá theo bảng giá khách hàng");

  const [priceLists, setPriceLists] = useState<PriceListOpt[]>([]);
  const [preview, setPreview] = useState<RepricePreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [result, setResult] = useState<RepriceApplyResponse | null>(null);

  // Chỉ khởi tạo / chụp danh sách đơn lúc HỘP THOẠI VỪA MỞ — tránh bị reset Bước 3 khi màn cha bỏ chọn hàng loạt trong onDone().
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const snap = orderIds && orderIds.length > 0 ? [...orderIds] : undefined;
    setLockedOrderIds(snap);
    setStep(snap ? 1 : 0);
    setFrom(todayYmd(-7));
    setTo(todayYmd(0));
    setAddressId("");
    setMode(defaultPriceListId ? "price_list" : "customer_auto");
    setPriceListId(defaultPriceListId ? String(defaultPriceListId) : "");
    setIncludeBaseFallback(false);
    setIncludePendingZero(true);
    setSkipManualOverrides(false);
    setExcludeProductIds([]);
    setExcludeOrderIds([]);
    setReason("Cập nhật lại giá theo bảng giá khách hàng");
    setPreview(null);
    setResult(null);
    setErrMsg(null);
    get("/price-lists", undefined, { silent: true })
      .then((r) => setPriceLists(items<PriceListOpt>(r).filter((p) => p.active)))
      .catch(() => setPriceLists([]));
  }, [isOpen, orderIds, defaultPriceListId]);

  const buildPayload = useCallback(
    (overrides?: { excludeProductIds?: number[]; excludeOrderIds?: number[] }) => ({
      ...(hasOrderIds ? { orderIds: lockedOrderIds } : { customerId: customer?.id, from: from || undefined, to: to || undefined, addressId: addressId ? Number(addressId) : undefined }),
      mode,
      ...(mode === "price_list" && priceListId ? { priceListId: Number(priceListId) } : {}),
      includeBaseFallback,
      includePendingZero,
      skipManualOverrides,
      excludeProductIds: overrides?.excludeProductIds ?? excludeProductIds,
      excludeOrderIds: overrides?.excludeOrderIds ?? excludeOrderIds,
    }),
    [hasOrderIds, lockedOrderIds, customer?.id, from, to, addressId, mode, priceListId, includeBaseFallback, includePendingZero, skipManualOverrides, excludeProductIds, excludeOrderIds],
  );

  const loadPreview = useCallback(
    async (overrides?: { excludeProductIds?: number[]; excludeOrderIds?: number[] }) => {
      if (!isOpen) return;
      if (!hasOrderIds && !customer?.id) return;
      if (mode === "price_list" && !priceListId) return;
      setLoading(true);
      setErrMsg(null);
      try {
        const res = await post<RepricePreviewResponse>("/orders/reprice-by-pricelist/preview", buildPayload(overrides), { silent: true });
        setPreview(res);
      } catch (e) {
        setErrMsg(e instanceof ApiError ? e.message : "Không tải được bảng xem trước thay đổi giá");
        setPreview(null);
      } finally {
        setLoading(false);
      }
    },
    [isOpen, hasOrderIds, customer?.id, mode, priceListId, buildPayload],
  );

  useEffect(() => {
    if (isOpen && step === 1 && !result) {
      void loadPreview();
    }
  }, [isOpen, step, result, loadPreview]);

  const toggleProduct = (pid: number, checked: boolean) => {
    const next = checked ? excludeProductIds.filter((x) => x !== pid) : [...new Set([...excludeProductIds, pid])];
    setExcludeProductIds(next);
  };

  const toggleOrder = (oid: number, checked: boolean) => {
    const next = checked ? excludeOrderIds.filter((x) => x !== oid) : [...new Set([...excludeOrderIds, oid])];
    setExcludeOrderIds(next);
  };

  const applyReprice = async () => {
    if (!preview || submitting) return;
    if (reason.trim().length < 3) {
      setErrMsg("Vui lòng nhập lý do điều chỉnh giá (tối thiểu 3 ký tự).");
      return;
    }
    setSubmitting(true);
    setErrMsg(null);
    try {
      const res = await post<RepriceApplyResponse>(
        "/orders/reprice-by-pricelist",
        { ...buildPayload(), reason: reason.trim(), expectedDeltaTotal: preview.expectedDeltaTotal },
        { silent: true },
      );
      setResult(res);
      setStep(2);
      toast(`Đã cập nhật giá cho ${res.updatedOrderIds.length} hoá đơn`, "ok");
      onDone?.();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Không thể cập nhật giá đơn hàng";
      setErrMsg(msg);
      if (e instanceof ApiError && (e.code === "price_preview_stale" || e.code === "state_changed")) {
        void loadPreview();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const printUpdatedOrders = async () => {
    if (!result?.updatedOrderIds.length || printing) return;
    setPrinting(true);
    try {
      await openPdf("/orders/print", { orderIds: result.updatedOrderIds }, "hoa-don-gia-moi.pdf");
    } finally {
      setPrinting(false);
    }
  };

  const validateStep = (idx: number): string | null => {
    if (idx === 0) {
      if (!hasOrderIds && !customer?.id) return "Chưa chọn khách hàng hoặc đơn hàng.";
      if (!hasOrderIds && from && to && from > to) return "Ngày bắt đầu không được lớn hơn ngày kết thúc.";
      if (mode === "price_list" && !priceListId) return "Vui lòng chọn một bảng giá cụ thể.";
    }
    if (idx === 1) {
      if (!preview || preview.totals.selectedOrdersCount === 0) return "Chưa có đơn hàng nào có thay đổi giá để cập nhật.";
      if (reason.trim().length < 3) return "Vui lòng nhập lý do điều chỉnh giá (tối thiểu 3 ký tự).";
    }
    return null;
  };

  const handleStepChange = (next: number) => {
    if (step === 2) return;
    if (step === 1 && next === 2) {
      void applyReprice();
      return;
    }
    setErrMsg(null);
    setStep(next);
  };

  const subtitle = useMemo(() => {
    if (hasOrderIds) return `Áp lại giá mới theo bảng giá cho ${lockedOrderIds!.length} đơn đã chọn`;
    if (customer) return `${customer.name}${customer.groupName ? ` · Nhóm ${customer.groupName}` : ""}`;
    return "Áp lại giá từ bảng giá khách hàng cho các đơn cũ";
  }, [hasOrderIds, lockedOrderIds, customer]);

  const step1Content = (
    <div data-testid="reprice-step-1">
      <VStack gap={4}>
        {hasOrderIds ? (
          <Banner
            status="info"
            collapsible={false}
            title={`Đã chọn ${lockedOrderIds!.length} hoá đơn từ danh sách`}
            description="Mỗi hoá đơn sẽ tự động áp theo bảng giá riêng hoặc bảng giá nhóm đang gán cho từng khách hàng tương ứng."
          />
        ) : customer ? (
          <VStack gap={3}>
            <HStack gap={2} wrap="wrap" vAlign="center" justify="between">
              <Heading level={4}>Khoảng thời gian hoá đơn</Heading>
              <HStack gap={1} wrap="wrap">
                <Button size="sm" variant="ghost" label="Hôm nay" onClick={() => { setFrom(todayYmd(0)); setTo(todayYmd(0)); }} />
                <Button size="sm" variant="ghost" label="7 ngày" onClick={() => { setFrom(todayYmd(-6)); setTo(todayYmd(0)); }} />
                <Button size="sm" variant="ghost" label="30 ngày" onClick={() => { setFrom(todayYmd(-29)); setTo(todayYmd(0)); }} />
              </HStack>
            </HStack>
            <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
              <DateInput label="Từ ngày" value={from as any} onChange={(v: any) => v && setFrom(String(v).slice(0, 10))} />
              <DateInput label="Đến ngày" value={to as any} onChange={(v: any) => v && setTo(String(v).slice(0, 10))} />
            </Grid>
            {(customer.addresses?.length ?? 0) > 1 ? (
              <Selector
                label="Lọc theo chi nhánh"
                placeholder="Tất cả chi nhánh"
                hasClear
                value={addressId || null}
                onChange={(v: string | null) => setAddressId(v ?? "")}
                options={(customer.addresses ?? []).map((a) => ({ value: String(a.id), label: a.label }))}
              />
            ) : null}
          </VStack>
        ) : null}

        <Divider />

        <VStack gap={3}>
          <Heading level={4}>Nguồn bảng giá áp dụng</Heading>
          <RadioList label="Nguồn bảng giá" isLabelHidden value={mode} onChange={(v: string) => setMode(v as "customer_auto" | "price_list")}>
            <RadioListItem
              value="customer_auto"
              label="Tự động theo bảng giá gán cho khách (Khuyên dùng)"
              description="Ưu tiên Bảng giá riêng của khách → Bảng giá nhóm khách hàng. Món không có trong bảng giữ nguyên giá cũ."
            />
            <RadioListItem
              value="price_list"
              label="Chọn đích danh 1 bảng giá cụ thể"
              description="Áp giá của bảng giá được chọn cho toàn bộ các đơn trong phạm vi."
            />
          </RadioList>

          {mode === "price_list" ? (
            <Selector
              label="Chọn bảng giá"
              placeholder="Chọn bảng giá đang áp dụng…"
              hasClear
              value={priceListId || null}
              onChange={(v: string | null) => setPriceListId(v ?? "")}
              options={priceLists.map((pl) => ({ value: String(pl.id), label: pl.name }))}
            />
          ) : null}
        </VStack>

        <Divider />

        <VStack gap={2}>
          <Heading level={4}>Tuỳ chọn bảo vệ giá trên đơn cũ</Heading>
          <Switch
            label="Bao gồm dòng chờ giá (0đ)"
            description="Tự động điền giá mới cho các dòng đang để 0đ nếu bảng giá hiện đã có giá."
            value={includePendingZero}
            onChange={setIncludePendingZero}
          />
          <Switch
            label="Bỏ qua các dòng đã sửa giá tay"
            description="Giữ nguyên giá các dòng đơn từng được nhập giá tay ngoài bảng giá."
            value={skipManualOverrides}
            onChange={setSkipManualOverrides}
          />
          {mode === "customer_auto" ? (
            <Switch
              label="Áp cả Giá chung nếu không có trong bảng giá khách"
              description="Mặc định tắt để tránh ghi đè giá cũ bằng giá bán lẻ niêm yết."
              value={includeBaseFallback}
              onChange={setIncludeBaseFallback}
            />
          ) : null}
        </VStack>
      </VStack>
    </div>
  );

  const step2Content = (
    <div data-testid="reprice-step-2">
      <VStack gap={4}>
        {loading && !preview ? (
          <VStack gap={3}>
            <Skeleton height={68} index={0} />
            <Skeleton height={120} index={1} />
            <Skeleton height={140} index={2} />
          </VStack>
        ) : !preview ? (
          <EmptyState
            isCompact
            title="Chưa tải được dữ liệu xem trước"
            description={errMsg ?? "Vui lòng kiểm tra lại phạm vi hoặc thử tải lại."}
            actions={<Button label="Thử lại" variant="secondary" icon={<Icon icon={RefreshCw} />} onClick={() => void loadPreview()} />}
          />
        ) : (
          <VStack gap={4}>
            <Grid columns={{ minWidth: 180, max: 3 }} gap={3}>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" size="sm" color="secondary">Đơn sẽ cập nhật</Text>
                  <span data-testid="reprice-kpi-count">
                    <Text type="large" weight="bold" hasTabularNumbers>
                      {preview.totals.selectedOrdersCount} / {preview.totals.ordersCount} đơn
                    </Text>
                  </span>
                  {preview.totals.skippedOrdersCount > 0 ? (
                    <Text type="supporting" size="xsm" color="secondary">{preview.totals.skippedOrdersCount} đơn bỏ qua</Text>
                  ) : null}
                </VStack>
              </Card>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" size="sm" color="secondary">Chênh lệch tổng tiền</Text>
                  <span data-testid="reprice-kpi-delta">
                    <Text type="large" weight="bold" hasTabularNumbers>
                      {signedMoney(preview.totals.deltaTotal)}
                    </Text>
                  </span>
                  <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                    {money(preview.totals.oldTotal)} → {money(preview.totals.newTotal)}
                  </Text>
                </VStack>
              </Card>
              <Card padding={3}>
                <VStack gap={1}>
                  <Text type="supporting" size="sm" color="secondary">Tác động công nợ / dư có</Text>
                  {preview.totals.creditCreated > 0 ? (
                    <Text type="large" weight="bold" hasTabularNumbers>
                      Dư có +{money(preview.totals.creditCreated)}
                    </Text>
                  ) : preview.totals.extraReceivable > 0 ? (
                    <Text type="large" weight="bold" hasTabularNumbers>
                      Phải thu +{money(preview.totals.extraReceivable)}
                    </Text>
                  ) : (
                    <Text type="large" weight="bold" hasTabularNumbers>
                      {signedMoney(preview.totals.deltaTotal)}
                    </Text>
                  )}
                  <Text type="supporting" size="xsm" color="secondary">
                    {preview.customersSummary.length} khách hàng bị ảnh hưởng
                  </Text>
                </VStack>
              </Card>
            </Grid>

            {preview.productsSummary.length === 0 ? (
              <EmptyState
                isCompact
                title="Không có mặt hàng nào thay đổi giá"
                description="Giá trên các hoá đơn đã khớp với bảng giá hiện tại, hoặc các đơn đều thuộc diện tự động bỏ qua."
              />
            ) : (
              <>
                <VStack gap={2}>
                  <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
                    <Heading level={4}>Mặt hàng đổi giá ({preview.productsSummary.length})</Heading>
                    <Text type="supporting" size="sm" color="secondary">Bỏ tick nếu muốn giữ giá cũ cho món đó</Text>
                  </HStack>
                  <Card padding={0}>
                    <VStack gap={0}>
                      {preview.productsSummary.map((p, idx) => (
                        <VStack key={p.productId} gap={0}>
                          {idx > 0 ? <Divider /> : null}
                          <HStack gap={3} vAlign="center" justify="between" padding={3} wrap="wrap">
                            <HStack gap={2} vAlign="center" wrap="wrap">
                              <CheckboxInput
                                label={p.productName}
                                value={!p.excluded}
                                onChange={(checked: boolean) => toggleProduct(p.productId, checked)}
                              />
                              <HStack gap={1} wrap="wrap">
                                {p.hasPendingZero ? <Badge label="Chờ giá 0đ" variant="info" /> : null}
                                {p.hasManualOverride ? <Badge label="Sửa tay" variant="warning" /> : null}
                                {p.hasBelowCost ? <Badge label="Dưới giá vốn" variant="error" /> : null}
                              </HStack>
                            </HStack>
                            <HStack gap={3} vAlign="center" wrap="wrap">
                              <VStack gap={0} hAlign="end">
                                <Text size="sm" weight="semibold" hasTabularNumbers>
                                  {priceRangeText(p.oldPrices)} → {priceRangeText(p.newPrices)} / {unitLabel(p.baseUnit)}
                                </Text>
                                <Text type="supporting" size="xsm" color="secondary">
                                  {p.priceListNames.join(", ") || "Bảng giá"} · {p.ordersCount} đơn · {qtyText(p.totalQtyMilli, p.baseUnit)}
                                </Text>
                              </VStack>
                              <Badge
                                label={signedMoney(p.potentialDelta)}
                                variant={p.excluded ? "neutral" : p.potentialDelta < 0 ? "success" : "warning"}
                              />
                            </HStack>
                          </HStack>
                        </VStack>
                      ))}
                    </VStack>
                  </Card>
                </VStack>

                {preview.customersSummary.length > 0 ? (
                  <VStack gap={2}>
                    <Heading level={4}>Tổng hợp công nợ theo khách ({preview.customersSummary.length})</Heading>
                    <Card padding={0}>
                      <VStack gap={0}>
                        {preview.customersSummary.map((cs, idx) => (
                          <VStack key={String(cs.customerId ?? idx)} gap={0}>
                            {idx > 0 ? <Divider /> : null}
                            <HStack gap={3} vAlign="center" justify="between" padding={3} wrap="wrap">
                              <VStack gap={0}>
                                <HStack gap={2} vAlign="center" wrap="wrap">
                                  <Text weight="semibold">{cs.customerName}</Text>
                                  {cs.customerGroupName ? <Badge label={cs.customerGroupName} variant="neutral" /> : null}
                                  <Text type="supporting" size="sm" color="secondary">{cs.ordersCount} đơn</Text>
                                </HStack>
                                {cs.debtBefore != null && cs.debtAfter != null ? (
                                  <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>
                                    Công nợ: {money(cs.debtBefore)} → <b>{money(cs.debtAfter)}</b>
                                    {cs.creditCreated > 0 ? ` · Phát sinh dư có ${money(cs.creditCreated)}` : ""}
                                    {cs.extraReceivable > 0 ? ` · Phải thu thêm ${money(cs.extraReceivable)}` : ""}
                                  </Text>
                                ) : null}
                              </VStack>
                              <Badge label={signedMoney(cs.deltaTotal)} variant={cs.deltaTotal < 0 ? "success" : "warning"} />
                            </HStack>
                          </VStack>
                        ))}
                      </VStack>
                    </Card>
                  </VStack>
                ) : null}

                <VStack gap={2}>
                  <Heading level={4}>Chi tiết từng hoá đơn ({preview.eligibleOrders.length})</Heading>
                  <Card padding={0}>
                    <VStack gap={0}>
                      {preview.eligibleOrders.map((o, idx) => (
                        <div key={o.orderId} data-testid={`reprice-order-row-${o.orderId}`}>
                          {idx > 0 ? <Divider /> : null}
                          <HStack gap={3} vAlign="center" justify="between" padding={3} wrap="wrap">
                            <HStack gap={2} vAlign="start">
                              <CheckboxInput
                                label={o.code}
                                value={o.selected}
                                isDisabled={o.changedLinesCount === 0}
                                onChange={(checked: boolean) => toggleOrder(o.orderId, checked)}
                              />
                              <VStack gap={0}>
                                <HStack gap={1} vAlign="center" wrap="wrap">
                                  <Text type="supporting" size="sm" color="secondary">{fmtShortDay(o.createdAt)}</Text>
                                  {o.customerName ? <Text size="sm">· {o.customerName}</Text> : null}
                                  {o.addressLabel ? <Text type="supporting" size="sm" color="secondary">({o.addressLabel})</Text> : null}
                                  <Badge label={o.paymentKind === "credit" ? "Công nợ" : "Đã thu tiền"} variant={o.paymentKind === "credit" ? "info" : "neutral"} />
                                </HStack>
                                <Text type="supporting" size="xsm" color="secondary">
                                  {o.lines
                                    .filter((l) => l.changed)
                                    .map((l) => `${l.productName}: ${money(l.oldUnitPrice)} → ${money(l.newUnitPrice)}`)
                                    .join(" · ") || "Đã bỏ chọn toàn bộ mặt hàng đổi giá"}
                                </Text>
                              </VStack>
                            </HStack>
                            <VStack gap={0} hAlign="end">
                              <Text weight="semibold" hasTabularNumbers>
                                {money(o.oldTotal)} → {money(o.newTotal)}
                              </Text>
                              <Text type="supporting" size="sm" weight="semibold" hasTabularNumbers color="secondary">
                                {signedMoney(o.deltaTotal)}
                              </Text>
                            </VStack>
                          </HStack>
                        </div>
                      ))}
                    </VStack>
                  </Card>
                </VStack>
              </>
            )}

            {preview.skippedOrders.length > 0 ? (
              <Collapsible
                defaultIsOpen={preview.eligibleOrders.length === 0}
                trigger={<Text weight="semibold" size="sm">Đơn tự động bỏ qua ({preview.skippedOrders.length})</Text>}
              >
                <Card padding={0}>
                  <VStack gap={0}>
                    {preview.skippedOrders.map((s, idx) => (
                      <VStack key={s.orderId} gap={0}>
                        {idx > 0 ? <Divider /> : null}
                        <HStack gap={3} vAlign="center" justify="between" padding={3} wrap="wrap">
                          <VStack gap={0}>
                            <Text weight="semibold" size="sm">{s.code}{s.customerName ? ` · ${s.customerName}` : ""}</Text>
                            <Text type="supporting" size="xsm" color="secondary">{s.reason}</Text>
                          </VStack>
                          <Text type="supporting" size="sm" hasTabularNumbers>{money(s.total)}</Text>
                        </HStack>
                      </VStack>
                    ))}
                  </VStack>
                </Card>
              </Collapsible>
            ) : null}

            {preview.totals.selectedOrdersCount > 0 ? (
              <div data-testid="reprice-reason-input">
                <TextInput
                  label="Lý do điều chỉnh giá"
                  isRequired
                  value={reason}
                  onChange={setReason}
                  placeholder="Ví dụ: Áp lại bảng giá mới thoả thuận với khách"
                />
              </div>
            ) : null}
          </VStack>
        )}
      </VStack>
    </div>
  );

  const step3Content = result ? (
    <div data-testid="reprice-step-3">
      <VStack gap={4}>
        <Banner
          status="success"
          collapsible={false}
          title={`Đã cập nhật giá thành công cho ${result.updatedOrderIds.length} hoá đơn`}
          description="Toàn bộ hoá đơn, công nợ và báo cáo đã được đồng bộ tự động. Bạn có thể in lại bộ hoá đơn A4 với giá mới ngay bên dưới."
        />
        <Card padding={0}>
          <VStack gap={0}>
            {result.adjustments.map((a, idx) => (
              <VStack key={a.code} gap={0}>
                {idx > 0 ? <Divider /> : null}
                <HStack gap={3} vAlign="center" justify="between" padding={4} wrap="wrap">
                  <VStack gap={1}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Icon icon={CheckCircle2} color="success" size="sm" />
                      <span data-testid="reprice-dcg-code"><Text weight="bold">{a.code}</Text></span>
                      <Text weight="semibold">{a.customerName}</Text>
                      <Badge label={`${a.ordersCount} đơn`} variant="neutral" />
                    </HStack>
                    <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>
                      Tổng cũ {money(a.oldTotal)} → Tổng mới <b>{money(a.newTotal)}</b>
                      {a.debtAfter != null ? ` · Công nợ hiện tại: ${money(a.debtAfter)}` : ""}
                      {a.creditCreated > 0 ? ` · Dư có mới: ${money(a.creditCreated)}` : ""}
                    </Text>
                  </VStack>
                  <Badge label={signedMoney(a.deltaTotal)} variant={a.deltaTotal < 0 ? "success" : "warning"} />
                </HStack>
              </VStack>
            ))}
          </VStack>
        </Card>
      </VStack>
    </div>
  ) : null;

  const steps: WizardStep[] = [
    { key: "scope", label: "Phạm vi & nguồn giá", content: step1Content },
    { key: "preview", label: "Xem trước thay đổi", content: step2Content },
    { key: "done", label: "Hoàn tất & in lại", content: step3Content },
  ];

  const isDone = step === 2 && !!result;

  return (
    <FormWizardDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title="Cập nhật giá theo bảng giá"
      subtitle={subtitle}
      width={780}
      steps={steps}
      step={step}
      onStepChange={handleStepChange}
      onValidateStep={validateStep}
      errorMessage={errMsg}
      backLabel={step === 1 ? "Đổi phạm vi" : "Quay lại"}
      nextLabel={step === 0 ? "Xem trước thay đổi" : submitting ? "Đang cập nhật…" : `Xác nhận cập nhật (${preview?.totals.selectedOrdersCount ?? 0} đơn)`}
      nextDisabled={
        step === 0
          ? mode === "price_list" && !priceListId
          : loading || submitting || !preview || preview.totals.selectedOrdersCount === 0 || reason.trim().length < 3
      }
      submitLabel={printing ? "Đang tạo PDF…" : `In lại ${result?.updatedOrderIds.length ?? 0} hoá đơn A4 (PDF)`}
      submitDisabled={!isDone || printing}
      isSubmitting={submitting || printing}
      onSubmit={printUpdatedOrders}
      extraActions={
        isDone ? (
          <Button label="Đóng" variant="secondary" onClick={() => onOpenChange(false)} />
        ) : step === 1 ? (
          <Button label="Làm mới" variant="ghost" size="sm" icon={<Icon icon={RefreshCw} />} isDisabled={loading || submitting} onClick={() => void loadPreview()} />
        ) : undefined
      }
      footerStart={isDone ? <Text type="supporting" size="sm" color="secondary">Mã đợt: {result?.adjustments.map((a) => a.code).join(", ")}</Text> : undefined}
    />
  );
}

/** Khối lịch sử điều chỉnh giá hiển thị ngay trong chi tiết đơn hàng (Orders.tsx). */
export function OrderPriceAdjustmentsBox({ orderId, refreshKey = 0 }: { orderId: number; refreshKey?: number }) {
  const [list, setList] = useState<any[] | null>(null);

  useEffect(() => {
    let live = true;
    get<{ items: any[] }>(`/orders/${orderId}/price-adjustments`, undefined, { silent: true })
      .then((r) => { if (live) setList(r.items ?? []); })
      .catch(() => { if (live) setList([]); });
    return () => { live = false; };
  }, [orderId, refreshKey]);

  if (!list || list.length === 0) return null;

  return (
    <div data-testid="order-price-adjustments-box">
      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <Icon icon={History} size="sm" />
            <Heading level={4}>Lịch sử cập nhật giá ({list.length} đợt)</Heading>
          </HStack>
          {list.map((g, gi) => (
            <VStack key={g.code} gap={2}>
              {gi > 0 ? <Divider /> : null}
              <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge label={g.code} variant="info" />
                  <Text type="supporting" size="sm" color="secondary">
                    {fmtDateTime(g.createdAt)}{g.createdByName ? ` · ${g.createdByName}` : ""}
                  </Text>
                </HStack>
                <Text type="supporting" size="sm" color="secondary">Lý do: {g.reason}</Text>
              </HStack>
              <VStack gap={1}>
                {(g.items ?? []).map((it: any) => (
                  <HStack key={it.id} justify="between" vAlign="center" wrap="wrap" gap={2}>
                    <Text size="sm">
                      <b>{it.productName}</b> ({qtyText(it.qtyMilli, it.baseUnit)})
                      {it.priceListName ? <Text type="supporting" size="xsm" color="secondary"> · {it.priceListName}</Text> : null}
                    </Text>
                    <Text size="sm" weight="semibold" hasTabularNumbers>
                      {money(it.oldUnitPrice)} → {money(it.newUnitPrice)}
                    </Text>
                  </HStack>
                ))}
              </VStack>
            </VStack>
          ))}
        </VStack>
      </Card>
    </div>
  );
}
