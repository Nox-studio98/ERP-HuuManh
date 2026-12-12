/**
 * POS-KV đợt B3: sheet "Giao hàng" của quầy. Người nhận + địa chỉ + khu vực/phí giao + người giao (nhân viên | xe ngoài)
 * + trả trước / thu hộ COD → POST /pos/delivery-orders (đơn sang thẳng "Đang giao"), rồi in phiếu giao khổ A4.
 */
import { useEffect, useRef, useState, type Ref } from "react";
import { ApiError, get, post } from "../api";
import { fmtDateTime, METHODS, money, qtyText, unitLabel, uuid } from "../format";
import { Printer, Truck } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Icon } from "@astryxdesign/core/Icon";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Dlg, MoneyField } from "../screens/ban-le/kit";
import { A4Foot, A4Head, A4Lines, A4Sheet, Party, Signatures, TotTable, Words, printPaper, usePrintProfile, type TotRow } from "./print-kit";
import { useAsync } from "./ui";
import { Barcode } from "./Barcode";
import { toast } from "./toast";

export type DeliveryLine = { productId: number; name: string; unit: string; qty: number; discount?: number };
type Zone = { id: number; name: string; districts: string[]; fee: number; freeOver: number | null; minOrder: number };
type Result = { id: number; code: string; total: number; prepay: number; cod: number; trackingUrl: string };
const PAY_METHODS = ["cash", "transfer", "qr", "card", "ewallet"] as const;

export function PosDeliverySheet({ lines, customer, orderDiscount = 0, onClose, onDone }: {
  lines: DeliveryLine[];
  customer: { id: number; name: string; phone?: string | null } | null;
  /** Giảm giá tay cả đơn trong giỏ (VND); giảm theo dòng nằm trong lines[].discount. */
  orderDiscount?: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const slipRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone && !customer.phone.includes("*") ? customer.phone : "");
  const [address, setAddress] = useState("");
  const [zoneId, setZoneId] = useState(0);
  const [fee, setFee] = useState(0);
  const [who, setWho] = useState<"staff" | "carrier">("staff");
  const [staffId, setStaffId] = useState(0);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [mode, setMode] = useState<"cod" | "part" | "full">("cod");
  const [prepayAmt, setPrepayAmt] = useState(0);
  const [method, setMethod] = useState<(typeof PAY_METHODS)[number]>("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [uid, setUid] = useState(() => uuid());
  const [res, setRes] = useState<Result | null>(null);
  const [snap, setSnap] = useState<{ name: string; phone: string; address: string; deliverer: string; lines: DeliveryLine[]; discount: number } | null>(null);
  // A-29: giảm giá vượt ngưỡng / dưới giá vốn → phiếu duyệt của quản lý (thu ngân) hoặc lý do tự duyệt (quản lý/chủ)
  const [approval, setApproval] = useState<{ id: number; message: string } | null>(null);
  const [needReason, setNeedReason] = useState(false);
  const [reason, setReason] = useState("");

  const zones = useAsync(async () => ((await get("/pos/delivery-zones", undefined, { silent: true })).items ?? []) as Zone[], []);
  const staff = useAsync(async () => ((await get("/pos/deliverers", undefined, { silent: true })).items ?? []) as { id: number; fullName: string }[], []);
  const addrs = useAsync(async () => (customer ? await get("/pos/delivery-addresses", { customerId: customer.id }, { silent: true }) : null), [customer?.id]);
  const linesKey = JSON.stringify([lines.map((l) => [l.productId, l.unit, l.qty, l.discount ?? 0]), orderDiscount]);
  const linePayload = lines.map((l) => ({ productId: l.productId, unit: l.unit, qty: l.qty, ...(l.discount ? { discount: l.discount } : {}) }));
  const quote = useAsync(async () => (await post("/pos/delivery-quote", { ...(customer ? { customerId: customer.id } : {}), lines: linePayload, ...(orderDiscount ? { discount: orderDiscount } : {}) }, { silent: true })) as { subtotal: number; discount: number; net: number }, [linesKey, customer?.id]);

  useEffect(() => { if (addrs.data?.receiverName && !name) setName(addrs.data.receiverName); if (addrs.data?.receiverPhone && !phone) setPhone(addrs.data.receiverPhone); }, [addrs.data]); // eslint-disable-line
  useEffect(() => { if (!staffId && staff.data?.length) setStaffId(staff.data[0].id); }, [staff.data]); // eslint-disable-line

  const subtotal = quote.data?.subtotal ?? 0;
  const discount = quote.data?.discount ?? 0;
  const total = subtotal - discount + fee;
  const pickZone = (id: number) => {
    setZoneId(id);
    const z = zones.data?.find((x) => x.id === id);
    if (z) setFee(z.freeOver != null && subtotal - discount >= z.freeOver ? 0 : z.fee);
  };
  const prepay = mode === "cod" ? 0 : mode === "full" ? total : Math.min(prepayAmt, total);
  const cod = total - prepay;
  const phoneOk = /^[0-9+ ().-]{8,16}$/.test(phone.trim());
  const delivererOk = who === "staff" ? staffId > 0 : carrier.trim().length > 0;
  const valid = !!name.trim() && phoneOk && address.trim().length >= 3 && delivererOk && quote.data != null && total > 0 && (mode !== "part" || (prepayAmt > 0 && prepayAmt < total));

  const submit = async () => {
    setBusy(true);
    try {
      const r = await post("/pos/delivery-orders", {
        clientUuid: uid,
        ...(customer ? { customerId: customer.id } : {}),
        receiver: { name: name.trim(), phone: phone.trim(), address: address.trim(), ...(zoneId ? { zoneId } : {}) },
        lines: linePayload,
        ...(orderDiscount ? { discount: orderDiscount } : {}),
        ...(approval ? { approvalId: approval.id } : {}),
        ...(reason.trim().length >= 3 ? { overrideReason: reason.trim() } : {}),
        shippingFee: fee,
        deliverer: who === "staff" ? { userId: staffId } : { carrier: carrier.trim(), ...(tracking.trim() ? { trackingNo: tracking.trim() } : {}) },
        prepay: prepay > 0 ? [{ method, amount: prepay }] : [],
        cod,
        ...(note.trim() ? { note: note.trim() } : {}),
      }) as Result & { status?: string };
      // B-N1: chỉ coi là thành công (và in phiếu) khi đơn thật sự ở "Đang giao"
      if (r.status !== "shipping") {
        setUid(uuid());
        toast(`Đơn ${r.code ?? ""} chưa sang "Đang giao" (trạng thái: ${r.status ?? "không rõ"}) — chưa in phiếu, hãy kiểm tra ở màn Đơn online rồi tạo lại`, "error");
        return;
      }
      setSnap({ name: name.trim(), phone: phone.trim(), address: address.trim(), deliverer: who === "staff" ? staff.data?.find((s) => s.id === staffId)?.fullName ?? "" : `${carrier.trim()}${tracking.trim() ? ` · ${tracking.trim()}` : ""}`, lines, discount });
      setRes(r as Result);
      toast(`Đã tạo đơn giao ${(r as Result).code} — đang giao`, "ok");
    } catch (e) {
      // Máy chủ đã trả lỗi → lần này không tạo được đơn: lần thử sau dùng mã mới (không gửi lại mã của lần đã thất bại/đã huỷ).
      // Lỗi mạng (không có phản hồi) thì giữ mã để gửi lại vẫn idempotent, tránh tạo trùng đơn.
      // Cần duyệt / cần lý do: GIỮ mã đơn (phiếu duyệt gắn với mã + giỏ hàng) để bấm tạo lại sau khi quản lý duyệt
      if (e instanceof ApiError && e.code === "approval_required") { setApproval({ id: e.details?.approvalId, message: e.message }); return; }
      if (e instanceof ApiError && e.code === "override_reason_required") { setNeedReason(true); return; }
      if (e instanceof ApiError) setUid(uuid());
      if (e instanceof ApiError && e.code === "payment_mismatch") { quote.reload(); toast("Tổng đơn vừa thay đổi, đã cập nhật lại — kiểm tra rồi bấm tạo lại", "error"); }
    } finally { setBusy(false); }
  };

  if (res && snap) {
    return (
      <Dlg isOpen setOpen={(v) => { if (!v) onDone(); }} title="Đã tạo đơn giao hàng" width={880} footer={<Button label="Đơn mới" variant="primary" size="lg" onClick={onDone} />}>
        <Banner status="success" title={`Đơn ${res.code} đã sang “Đang giao”`} description="Hàng đã trừ kho; doanh thu ghi khi giao xong ở màn Đơn online." />
        <span data-testid="print-slip"><Button label="In phiếu giao" width="100%" variant="primary" icon={<Icon icon={Printer} />} onClick={() => printPaper(slipRef.current)} /></span>
        <DeliverySlip elRef={slipRef} code={res.code} total={res.total} cod={res.cod} prepay={res.prepay} trackingUrl={res.trackingUrl} {...snap} />
      </Dlg>
    );
  }

  const stat = (k: string, v: string, testid?: string, strong?: boolean) => (
    <VStack gap={0}><Text type="supporting" color="secondary">{k}</Text><span data-testid={testid}><Text weight={strong ? "bold" : "semibold"} color={strong ? "accent" : "primary"} hasTabularNumbers>{v}</Text></span></VStack>
  );
  return (
    <Dlg isOpen setOpen={(v) => { if (!v) onClose(); }} title="Bán giao hàng" subtitle={customer ? `${customer.name}${customer.phone ? " · " + customer.phone : ""}` : "Tạo đơn giao từ quầy"} width={900}
      footer={<><Button label="Huỷ" onClick={onClose} /><span data-testid="delivery-submit"><Button label={`Tạo đơn giao · ${money(total)}`} variant="primary" size="lg" icon={<Icon icon={Truck} />} isLoading={busy} isDisabled={!valid} onClick={submit} /></span></>}>
      <VStack gap={4} data-testid="delivery-sheet">
        {approval ? (
          <span data-testid="delivery-approval"><Banner status="warning" title="Cần quản lý duyệt" description={`${approval.message.replace(/[.\s]+$/, "")}. Mã yêu cầu duyệt: #${approval.id ?? "?"}. Báo quản lý duyệt trong mục “Duyệt”, rồi bấm “Tạo đơn giao” lại (giữ nguyên giỏ hàng).`} /></span>
        ) : null}
        {needReason ? <TextArea label="Lý do giảm giá / bán dưới giá vốn (bắt buộc)" rows={2} value={reason} onChange={setReason} /> : null}
        <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
          <VStack gap={3}>
            <Text type="label">Thông tin nhận hàng</Text>
            <TextInput label="Người nhận" value={name} onChange={setName} autoComplete="off" />
            <TextInput label="Số điện thoại" type="tel" inputMode="tel" value={phone} onChange={setPhone} status={phone && !phoneOk ? { type: "error", message: "Số điện thoại chưa hợp lệ" } : undefined} />
            {addrs.data?.items?.length > 0 ? (
              <HStack gap={2} wrap="wrap">
                {addrs.data.items.map((a: { label: string; address: string }, i: number) => (
                  <Button key={i} size="sm" label={`${a.label}: ${a.address.length > 30 ? a.address.slice(0, 28) + "…" : a.address}`} tooltip={a.address} onClick={() => setAddress(a.address)} />
                ))}
              </HStack>
            ) : null}
            <TextArea label="Địa chỉ giao" rows={2} value={address} onChange={setAddress} />
            <Selector label="Khu vực giao" value={zoneId ? String(zoneId) : ""} placeholder="Chọn khu vực (gợi ý phí)" onChange={(v) => pickZone(Number(v) || 0)} options={(zones.data ?? []).map((z) => ({ value: String(z.id), label: `${z.name} · ${money(z.fee)}` }))} />
            <MoneyField label="Phí giao (₫)" description="Sửa được; ghi vào phí giao của đơn" value={fee} onChange={setFee} />
          </VStack>
          <VStack gap={3}>
            <Text type="label">Người giao</Text>
            <SegmentedControl label="Người giao" value={who} onChange={(v) => setWho(v as "staff" | "carrier")}>
              <SegmentedControlItem value="staff" label="Nhân viên" />
              <SegmentedControlItem value="carrier" label="Xe ngoài" />
            </SegmentedControl>
            {who === "staff" ? (
              <Selector label="Nhân viên giao" value={staffId ? String(staffId) : ""} placeholder="Chọn nhân viên" onChange={(v) => setStaffId(Number(v) || 0)} options={(staff.data ?? []).map((s) => ({ value: String(s.id), label: s.fullName }))} />
            ) : (
              <>
                <TextInput label="Tên hãng / xe" value={carrier} onChange={setCarrier} placeholder="Grab, Ahamove, xe tải…" />
                <TextInput label="Mã vận đơn (nếu có)" value={tracking} onChange={setTracking} />
              </>
            )}
            <Text type="label">Thanh toán</Text>
            <SegmentedControl label="Cách thanh toán" value={mode} onChange={(v) => setMode(v as "cod" | "part" | "full")}>
              <SegmentedControlItem value="cod" label="Thu hộ COD" />
              <SegmentedControlItem value="part" label="Trả một phần" />
              <SegmentedControlItem value="full" label="Trả đủ" />
            </SegmentedControl>
            {mode !== "cod" ? (
              <HStack gap={3} vAlign="end" wrap="wrap">
                <Selector label="Hình thức trả trước" value={method} onChange={(v) => setMethod((String(v) || "cash") as typeof method)} options={PAY_METHODS.map((m) => ({ value: m, label: METHODS[m] ?? m }))} />
                {mode === "part" ? <MoneyField label="Số trả trước (₫)" value={prepayAmt} onChange={setPrepayAmt} /> : <VStack gap={0}><Text type="supporting" color="secondary">Số trả trước</Text><Text weight="bold" hasTabularNumbers>{money(total)}</Text></VStack>}
              </HStack>
            ) : null}
            <TextInput label="Ghi chú giao hàng (không bắt buộc)" value={note} onChange={setNote} />
          </VStack>
        </Grid>
        <Divider />
        <span data-testid="delivery-totals">
          <Grid columns={{ minWidth: 130, max: 6 }} gap={4}>
            {stat("Tiền hàng", quote.loading ? "…" : money(subtotal))}
            {discount > 0 ? stat("Giảm giá", `-${money(discount)}`, "delivery-discount") : stat("Giảm giá", money(0))}
            {stat("Phí giao", money(fee))}
            {stat("Tổng đơn", money(total), "delivery-total")}
            {stat("Trả trước tại quầy", money(prepay))}
            {stat("Thu hộ (COD)", money(cod), "delivery-cod", true)}
          </Grid>
        </span>
      </VStack>
    </Dlg>
  );
}

/** Phiếu giao hàng tại quầy khổ A4 kiểu A (12/12/2026: bỏ giấy nhiệt): người nhận, địa chỉ, người giao, bảng hàng, số thu hộ, mã vạch + tra cứu, ký tên. */
function DeliverySlip({ elRef, code, total, cod, prepay, trackingUrl, name, phone, address, deliverer, lines, discount = 0 }: { elRef?: Ref<HTMLDivElement>; code: string; total: number; cod: number; prepay: number; trackingUrl: string; name: string; phone: string; address: string; deliverer: string; lines: DeliveryLine[]; discount?: number }) {
  const p = usePrintProfile();
  const rows: TotRow[] = [
    ...(discount > 0 ? [{ label: "Giảm giá", amount: discount, sign: "-" as const, testid: "slip-discount" }] : []),
    { label: "Tổng đơn", amount: total },
    ...(prepay > 0 ? [{ label: "Đã trả trước", amount: prepay, sign: "-" as const }] : []),
    { label: "THU HỘ", amount: cod, strong: true, testid: "slip-cod" },
  ];
  return (
    <A4Sheet elRef={elRef} label="Phiếu giao hàng" testid="delivery-slip">
      <A4Head p={p} title="PHIẾU GIAO HÀNG" meta={[<>Mã đơn: <span data-testid="slip-code">{code}</span></>, `Ngày: ${fmtDateTime(new Date().toISOString())}`]} />
      <Party items={[
        { label: "Người nhận", value: name, bold: true },
        { label: "Điện thoại", value: phone, bold: true },
        { label: "Địa chỉ giao", value: <span style={{ whiteSpace: "pre-wrap" }}>{address}</span>, wide: true },
        ...(deliverer ? [{ label: "Người giao", value: deliverer, wide: true }] : []),
      ]} />
      <A4Lines prices={false} lines={lines.map((l) => ({ name: l.name, unit: unitLabel(l.unit), qty: qtyText(Math.round(l.qty * 1000)) }))} />
      <div className="pk-pay">
        <div className="pk-qr pk-bar">
          <Barcode value={code} />
          <div>
            <b>{code}</b>
            <div className="pk-track" data-testid="slip-track">Tra cứu: {trackingUrl}</div>
          </div>
        </div>
        <TotTable rows={rows} />
      </div>
      {cod > 0 && <Words amount={cod} label="Thu hộ bằng chữ" />}
      <Signatures p={p} labels={["Người giao hàng", "Người nhận hàng"]} />
      <A4Foot p={p} />
    </A4Sheet>
  );
}
