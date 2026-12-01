// M3–M8: hộp thoại trên màn bán hàng (cân ký, KM/giảm giá, thanh toán, VietQR, giao hàng, thêm nhanh).
import { useState } from "react";
import type { ReactNode } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Switch } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Item } from "@astryxdesign/core/Item";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Token } from "@astryxdesign/core/Token";
import { Banknote, CreditCard, Gift, Link2, QrCode, Scale, Wallet, ShieldCheck, Printer, MessageCircle, Truck, Delete } from "lucide-react";
import { PosScreen } from "./pos";
import { Kv, Money, StateBar } from "./kit";
import { canTra, kg, khachMau, kmTuDong, num, products, tienHang, vnd } from "./data";

type DlgProps = { isOpen: boolean; setOpen: (v: boolean) => void };
function Dlg({ isOpen, setOpen, title, subtitle, width = 760, children, footer }: DlgProps & { title: string; subtitle?: string; width?: number; children: ReactNode; footer?: ReactNode }) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={setOpen} width={width} maxHeight="92dvh">
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={setOpen} />
      <VStack gap={4} paddingBlockStart={4} paddingInline={4}>{children}</VStack>
      {footer ? <HStack gap={2} hAlign="end" paddingBlockStart={4} paddingInline={4} paddingBlockEnd={4} wrap="wrap">{footer}</HStack> : null}
    </Dialog>
  );
}

// ---------- M3 Cân ký ----------
type CanState = "ok" | "vuot" | "khong" | "matcan";
function CanKyDialog(p: DlgProps) {
  const [st, setSt] = useState<CanState>("ok");
  const sp = products[0];
  const w = st === "khong" ? 0 : st === "vuot" ? 42.5 : 1.25;
  const bi = st === "khong" ? 0 : 0.06;
  const net = Math.max(0, w - bi);
  const pad = ["7", "8", "9", "4", "5", "6", "1", "2", "3", ",", "0", "⌫"];
  return (
    <Dlg {...p} title="Cân ký" subtitle={`${sp.ten} · ${num(sp.gia)} ₫/kg`} width={760}
      footer={<><Button label="Huỷ (Esc)" onClick={() => p.setOpen(false)} /><Button label="Thêm vào giỏ (Enter)" variant="primary" isDisabled={net === 0} /></>}>
      <StateBar value={st} onChange={setSt} options={[{ v: "ok", label: "Bình thường" }, { v: "vuot", label: "Vượt tồn" }, { v: "khong", label: "Khối lượng 0" }, { v: "matcan", label: "Cân mất kết nối" }]} />
      {st === "vuot" ? <Banner status="warning" title="Vượt tồn kho" description={`Tồn lô L2611-02 chỉ còn ${kg(sp.ton)} kg. Vẫn cho bán vì cửa hàng bật “cho bán âm kho”; hệ thống ghi nhận để kiểm kho.`} /> : null}
      {st === "matcan" ? <Banner status="error" title="Cân điện tử mất kết nối" description="Kiểm tra cáp / Bluetooth rồi thử lại. Có thể nhập khối lượng bằng bàn phím bên phải." endContent={<Button label="Kết nối lại" size="sm" />} /> : null}
      <Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap" vAlign="center">
            <Badge variant="info" label={`Lô L2611-02 · còn ${sp.hsd} ngày`} />
            <Text type="supporting" color="secondary">Tồn {kg(sp.ton)} kg</Text>
          </HStack>
          <Card variant="muted" padding={4}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">Khối lượng (kg)</Text>
              <Heading level={1} type="display-1" hasCapsize={false}>{kg(w)}</Heading>
              <Text type="supporting" color="secondary">Trừ bì {kg(bi)} kg → thực bán {kg(net)} kg</Text>
            </VStack>
          </Card>
          <HStack gap={2} wrap="wrap">
            {["0,2", "0,5", "1", "2", "3"].map((v) => <Button key={v} label={`${v} kg`} size="sm" />)}
          </HStack>
          <Selector label="Trừ bì" size="sm" value="hop" onChange={() => {}} options={[{ value: "khong", label: "Không trừ bì" }, { value: "hop", label: "Hộp 1 kg (−0,060 kg)" }, { value: "tui", label: "Túi nilon (−0,008 kg)" }]} />
          <Kv strong k="Thành tiền" v={<Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(Math.round(net * sp.gia))}</Text>} />
        </VStack>
        <VStack gap={2}>
          <Grid columns={3} gap={2}>
            {pad.map((k) => <Button key={k} label={k} size="lg" icon={k === "⌫" ? <Icon icon={Delete} /> : undefined} isIconOnly={k === "⌫"} />)}
          </Grid>
          <Button label="Lấy số từ cân" icon={<Icon icon={Scale} />} width="100%" isDisabled={st === "matcan"} tooltip="Tuỳ chọn, chờ chủ quyết (Q5)" />
          <Text type="supporting" color="secondary">Lấy số từ cân là tuỳ chọn, chờ chủ duyệt (Q5).</Text>
        </VStack>
      </Grid>
    </Dlg>
  );
}

// ---------- M4 KM + giảm giá ----------
type KmState = "ok" | "vuot" | "voucher" | "none";
function KhuyenMaiDialog(p: DlgProps) {
  const [st, setSt] = useState<KmState>("ok");
  const [unit, setUnit] = useState("p");
  const [km, setKm] = useState("km1");
  return (
    <Dlg {...p} title="Giảm giá & khuyến mãi" subtitle="Hoá đơn HD000124 · Chị Hương (KH-0412)" width={820}
      footer={<><Button label="Đóng" onClick={() => p.setOpen(false)} /><Button label={st === "vuot" ? "Gửi duyệt" : "Áp dụng"} variant="primary" /></>}>
      <StateBar value={st} onChange={setSt} options={[{ v: "ok", label: "Bình thường" }, { v: "vuot", label: "Giảm vượt ngưỡng" }, { v: "voucher", label: "Voucher lỗi" }, { v: "none", label: "Không có KM" }]} />
      <Grid columns={{ minWidth: 320, max: 2 }} gap={5}>
        <VStack gap={3}>
          <Text type="label">Giảm giá dòng · Cam Mỹ (2,000 kg × 86.000 ₫)</Text>
          <HStack gap={2} vAlign="end">
            <NumberInput label="Mức giảm" value={st === "vuot" ? 35 : 10} onChange={() => {}} units={unit === "p" ? "%" : "₫"} width={180} />
            <SegmentedControl label="Đơn vị giảm" value={unit} onChange={setUnit}><SegmentedControlItem value="d" label="₫" /><SegmentedControlItem value="p" label="%" /></SegmentedControl>
          </HStack>
          <Selector label="Lý do" value="quen" onChange={() => {}} options={[{ value: "quen", label: "Khách quen" }, { value: "dap", label: "Hàng dập nhẹ" }, { value: "hsd", label: "Sắp hết hạn" }, { value: "khac", label: "Khác" }]} />
          <Kv k="Giảm" v={vnd(st === "vuot" ? -60200 : -17200)} />
          <Kv strong k="Thành tiền dòng" v={vnd(st === "vuot" ? 111800 : 154800)} />
          {st === "vuot" ? (
            <Banner status="warning" title="Giảm trên 20% cần quản lý duyệt" description="Đề xuất N6 (chờ chủ duyệt): gửi yêu cầu cho quản lý hoặc nhập PIN quản lý để áp dụng ngay." endContent={<HStack gap={2}><Button label="Nhập PIN" size="sm" icon={<Icon icon={ShieldCheck} />} /><Button label="Gửi duyệt" size="sm" variant="primary" /></HStack>} />
          ) : null}
        </VStack>
        <VStack gap={3}>
          <Text type="label">Khuyến mãi áp dụng</Text>
          {st === "none" ? <Text color="secondary">Hoá đơn này chưa đủ điều kiện khuyến mãi nào.</Text> : (
            <RadioList label="Khuyến mãi áp dụng" isLabelHidden value={km} onChange={setKm}>
              <RadioListItem value="km1" label="Hoá đơn từ 600.000 ₫ giảm 30.000 ₫" description="Tiết kiệm 30.000 ₫ — KM tốt nhất, đang áp dụng" endContent={<Badge variant="success" label="Tốt nhất" />} />
              <RadioListItem value="km2" label="Giảm 5% nhóm Cam – Quýt" description="Tiết kiệm 7.740 ₫ — chỉ áp một KM mỗi hoá đơn" />
              <RadioListItem value="km3" label="Hoá đơn từ 1.000.000 ₫ giảm 50.000 ₫" description="Chưa đạt: mua thêm 316.200 ₫" isDisabled endContent={<Badge variant="info" label="Sắp đạt" />} />
            </RadioList>
          )}
          <Divider />
          <HStack gap={2} vAlign="end">
            <TextInput label="Mã voucher" value={st === "voucher" ? "TRAICAY50" : ""} onChange={() => {}} placeholder="Nhập mã" width={220} status={st === "voucher" ? { type: "error", message: "Voucher đã hết lượt dùng" } : undefined} />
            <Button label="Áp mã" />
          </HStack>
          <VStack gap={2}>
            <HStack gap={2} vAlign="center"><Icon icon={Gift} color="accent" /><Text>Đổi điểm: khách có {khachMau.diem} điểm</Text></HStack>
            <Button label="Đổi 100 điểm = 10.000 ₫" size="sm" />
          </VStack>
        </VStack>
      </Grid>
    </Dlg>
  );
}

// ---------- M5 Thanh toán nhiều phương thức ----------
type PayState = "du" | "thieu" | "thua" | "no" | "off" | "loi";
type PayRow = { id: string; ten: string; icon: typeof Banknote; v: number; note?: string };
function ThanhToanDialog(p: DlgProps) {
  const [st, setSt] = useState<PayState>("du");
  const can = st === "loi" ? 668800 : canTra;
  const rows: PayRow[] = ({
    du: [{ id: "tm", ten: "Tiền mặt", icon: Banknote, v: 700000 }, { id: "qr", ten: "Chuyển khoản / VietQR", icon: QrCode, v: 0 }],
    thieu: [{ id: "tm", ten: "Tiền mặt", icon: Banknote, v: 400000 }, { id: "qr", ten: "Chuyển khoản / VietQR", icon: QrCode, v: 0 }],
    thua: [{ id: "tm", ten: "Tiền mặt", icon: Banknote, v: 300000 }, { id: "qr", ten: "Chuyển khoản / VietQR", icon: QrCode, v: 400000 }],
    no: [{ id: "tm", ten: "Tiền mặt", icon: Banknote, v: 200000 }, { id: "qr", ten: "Chuyển khoản / VietQR", icon: QrCode, v: 0 }],
    off: [{ id: "tm", ten: "Tiền mặt", icon: Banknote, v: 700000 }, { id: "qr", ten: "Chuyển khoản / VietQR", icon: QrCode, v: 0 }],
    loi: [{ id: "tm", ten: "Tiền mặt", icon: Banknote, v: 700000 }, { id: "qr", ten: "Chuyển khoản / VietQR", icon: QrCode, v: 0 }],
  } as Record<PayState, PayRow[]>)[st];
  const other: PayRow[] = [
    { id: "the", ten: "Thẻ (POS ngân hàng)", icon: CreditCard, v: 0 }, { id: "vi", ten: "Ví điện tử", icon: Wallet, v: 0 },
    { id: "diem", ten: `Điểm (có ${khachMau.diem} điểm)`, icon: Gift, v: 0 },
    { id: "no", ten: "Ghi nợ khách", icon: Link2, v: st === "no" ? 453800 : 0, note: st === "off" ? "Tạm ẩn khi mất mạng" : `Hạn mức ${vnd(khachMau.han)}` },
  ];
  const all = [...rows, ...other];
  const nhap = all.reduce((s, r) => s + r.v, 0);
  const thieu = Math.max(0, can - nhap);
  const thua = Math.max(0, nhap - can);
  const vuotHan = st === "no";
  const cols: TableColumn<PayRow>[] = [
    { key: "ten", header: "Phương thức", width: proportional(2, { minWidth: 180 }), renderCell: (r) => (
      <HStack gap={2} vAlign="center"><Icon icon={r.icon} color="secondary" /><VStack gap={0}><Text weight="medium">{r.ten}</Text>{r.note ? <Text type="supporting" color="secondary">{r.note}</Text> : null}</VStack></HStack>
    ) },
    { key: "v", header: "Số tiền", align: "end", width: pixel(150), renderCell: (r) => <NumberInput label={r.ten} isLabelHidden size="sm" value={r.v} onChange={() => {}} formatValue={num} units="₫" isDisabled={r.id === "no" && st === "off"} /> },
  ];
  const ban = st === "loi";
  return (
    <Dlg {...p} title="Thanh toán" subtitle="HD000124 · Chị Hương (KH-0412)" width={900}
      footer={<><Button label="Quay lại" onClick={() => p.setOpen(false)} /><Button label="Hoàn tất (F9)" variant="primary" isDisabled={thieu > 0 || vuotHan || ban} /></>}>
      <StateBar value={st} onChange={setSt} options={[{ v: "du", label: "Đủ tiền" }, { v: "thieu", label: "Còn thiếu" }, { v: "thua", label: "Tiền thừa" }, { v: "no", label: "Nợ vượt hạn mức" }, { v: "off", label: "Mất mạng" }, { v: "loi", label: "Lỗi máy chủ" }]} />
      {st === "loi" ? <Banner status="error" title="Máy chủ đã tính lại giá khác" description="Tổng thực tế 668.800 ₫ (chênh +15.000 ₫ do giá Cherry Mỹ vừa đổi). Kiểm tra lại số tiền rồi thử lại." endContent={<Button label="Cập nhật tổng" size="sm" />} /> : null}
      {st === "off" ? <Banner status="warning" title="Đang mất mạng" description="Ghi nợ và QR tự xác nhận tạm ẩn. Hoá đơn sẽ vào hàng đợi đồng bộ." /> : null}
      {vuotHan ? <Banner status="warning" title="Ghi nợ vượt hạn mức" description="Nợ sau hoá đơn 453.800 ₫ — công nợ chung công ty cộng dồn đã gần hạn mức 2.000.000 ₫. Cần quản lý duyệt." endContent={<Button label="Gửi duyệt" size="sm" />} /> : null}
      <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
        <VStack gap={2}>
          <Table data={all} columns={cols} idKey="id" density="compact" />
          <HStack gap={2} wrap="wrap"><Text type="supporting" color="secondary">Gợi ý mệnh giá:</Text>{[700000, 800000, 1000000].map((v) => <Button key={v} label={num(v)} size="sm" />)}</HStack>
        </VStack>
        <VStack gap={3}>
          <Kv k="Tổng tiền hàng" v={vnd(tienHang)} />
          <Kv k="Khuyến mãi" v={vnd(-kmTuDong)} />
          <Kv k="Thu khác" v={vnd(0)} />
          <Divider />
          <Kv strong k="Khách cần trả" v={<Text type="large" weight="semibold" hasTabularNumbers>{vnd(can)}</Text>} />
          <Kv k="Đã nhập" v={vnd(nhap)} />
          {thieu > 0 ? <Kv k="Còn thiếu" v={<Text weight="semibold" color="accent" hasTabularNumbers>{vnd(thieu)}</Text>} /> : <Kv k="Tiền thừa trả khách" v={<Text weight="semibold" color="accent" hasTabularNumbers>{vnd(thua)}</Text>} />}
          <Divider />
          <Switch label="In hoá đơn (80 mm)" size="sm" value={true} onChange={() => {}} labelIcon={<Icon icon={Printer} />} />
          <Switch label="Gửi hoá đơn qua Zalo" size="sm" value={false} onChange={() => {}} labelIcon={<Icon icon={MessageCircle} />} />
          <Switch label="Mở ngăn kéo tiền" size="sm" value={true} onChange={() => {}} labelIcon={<Icon icon={Banknote} />} />
        </VStack>
      </Grid>
    </Dlg>
  );
}

// ---------- M6 VietQR ----------
type QrState = "cho" | "nhan" | "thieu" | "thua" | "het" | "matkn";
function VietQrDialog(p: DlgProps) {
  const [st, setSt] = useState<QrState>("cho");
  const nhan = st === "nhan" ? canTra : st === "thieu" ? 600000 : st === "thua" ? 700000 : 0;
  const step = st === "cho" || st === "het" || st === "matkn" ? 0 : 1;
  return (
    <Dlg {...p} title="Thanh toán VietQR" subtitle={`HD000124 · mã chuyển khoản HDS000124K7`} width={820}
      footer={<><Button label="Huỷ mã" onClick={() => p.setOpen(false)} /><Button label="Tạo lại mã" /><Button label="Hoàn tất" variant="primary" isDisabled={st !== "nhan" && st !== "thua"} /></>}>
      <StateBar value={st} onChange={setSt} options={[{ v: "cho", label: "Chờ" }, { v: "nhan", label: "Đã nhận" }, { v: "thieu", label: "Nhận thiếu" }, { v: "thua", label: "Nhận thừa" }, { v: "het", label: "Hết hạn" }, { v: "matkn", label: "SePay mất kết nối" }]} />
      <Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
        <VStack gap={3} align="center">
          <Card width={240} height={240} padding={3} variant={st === "het" ? "muted" : "default"}>
            <QrCode size="100%" strokeWidth={1.2} aria-label="Mã VietQR" opacity={st === "het" ? 0.25 : 1} />
          </Card>
          <Text type="supporting" color="secondary">Vietcombank · 0071 000 123 456 · CH RAU HUY HUNG</Text>
          {st === "cho" ? <Badge variant="info" label="Mã hết hạn sau 04:32" /> : null}
        </VStack>
        <VStack gap={3}>
          <Kv strong k="Số tiền cần nhận" v={<Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(canTra)}</Text>} />
          <Stepper activeStep={step} orientation="horizontal">
            <Step step={0} label="Chờ chuyển" />
            <Step step={1} label="Báo có" />
            <Step step={2} label="Phiếu thu" />
          </Stepper>
          {st === "cho" ? <Banner status="info" title="Đang chờ tiền về…" description="Màn hình tự cập nhật khi SePay báo biến động số dư, không cần bấm gì." /> : null}
          {st === "nhan" ? <Banner status="success" title="Đã nhận 653.800 ₫" description="Khớp mã HDS000124K7 lúc 09:41:12. Phiếu thu PT000341 đã tạo." /> : null}
          {st === "thieu" ? (
            <Banner status="warning" title="Nhận thiếu 53.800 ₫" description="Đã nhận 600.000 ₫ / 653.800 ₫. Chọn cách xử lý phần còn thiếu." endContent={<VStack gap={1}><Button label="Thu thêm tiền mặt" size="sm" /><Button label="Ghi nợ phần thiếu" size="sm" /></VStack>} />
          ) : null}
          {st === "thua" ? <Banner status="warning" title="Nhận thừa 46.200 ₫" description="Đã nhận 700.000 ₫. Hoàn lại khách bằng tiền mặt hoặc ghi có vào ví điểm của khách." endContent={<Button label="Hoàn tiền mặt" size="sm" />} /> : null}
          {st === "het" ? <Banner status="error" title="Mã QR đã hết hạn" description="Nếu khách đã chuyển, tiền vẫn được ghi nhận theo mã HDS. Tạo lại mã để quét tiếp." endContent={<Button label="Tạo lại mã" size="sm" />} /> : null}
          {st === "matkn" ? <Banner status="warning" title="Mất kết nối SePay" description="Không nhận được báo có tự động. Đề xuất N1 (chờ duyệt): thu ngân xác nhận thủ công sau khi kiểm tra app ngân hàng." endContent={<Button label="Xác nhận thủ công (đề xuất, chờ duyệt)" size="sm" />} /> : null}
          <Kv k="Đã nhận" v={vnd(nhan)} />
          <ProgressBar value={Math.min(100, Math.round((nhan / canTra) * 100))} label="Tiến độ nhận tiền" />
        </VStack>
      </Grid>
    </Dlg>
  );
}

// ---------- M7 Bán giao hàng ----------
type GhState = "ok" | "day" | "ngoai" | "cod" | "off";
function GiaoHangDialog(p: DlgProps) {
  const [st, setSt] = useState<GhState>("ok");
  const [ng, setNg] = useState("nv");
  const phi = st === "ngoai" ? 0 : 30000;
  const tong = canTra + phi;
  const tra = 200000;
  return (
    <Dlg {...p} title="Bán giao hàng" subtitle="HD000124 · tạo đơn giao từ quầy" width={860}
      footer={<><Button label="Huỷ" onClick={() => p.setOpen(false)} /><Button label="Tạo đơn giao" variant="primary" icon={<Icon icon={Truck} />} isDisabled={st === "day" || st === "ngoai" || st === "cod"} /></>}>
      <StateBar value={st} onChange={setSt} options={[{ v: "ok", label: "Bình thường" }, { v: "day", label: "Khung giờ đầy" }, { v: "ngoai", label: "Ngoài khu vực" }, { v: "cod", label: "Thiếu SĐT (COD)" }, { v: "off", label: "Mất mạng" }]} />
      {st === "day" ? <Banner status="error" title="Khung giờ 14:00–16:00 đã đầy (409)" description="Chọn khung giờ khác hoặc giao ngay sau 30 phút." /> : null}
      {st === "ngoai" ? <Banner status="warning" title="Địa chỉ ngoài khu vực giao" description="Số 12 ngõ 3 Xuân Phương, Nam Từ Liêm chưa nằm trong khu vực giao. Chọn xe ngoài hoặc đổi địa chỉ." /> : null}
      {st === "off" ? <Banner status="warning" title="Đang mất mạng" description="Đơn giao lưu cục bộ, sẽ chốt khung giờ khi có mạng trở lại." /> : null}
      <Grid columns={{ minWidth: 340, max: 2 }} gap={5}>
        <VStack gap={3}>
          <Text type="label">Người nhận</Text>
          <TextInput label="Tên người nhận *" value="Chị Hương" onChange={() => {}} />
          <TextInput label="Số điện thoại *" value={st === "cod" ? "" : "0912 345 678"} onChange={() => {}} status={st === "cod" ? { type: "error", message: "Cần SĐT khi chọn thu hộ COD" } : undefined} />
          <TextInput label="Địa chỉ *" value={st === "ngoai" ? "Số 12 ngõ 3 Xuân Phương, Nam Từ Liêm" : "Số 25 Hàng Bài, Hoàn Kiếm, Hà Nội"} onChange={() => {}} description="Gợi ý từ sổ địa chỉ của KH-0412 (2 địa chỉ)" />
          <HStack gap={2} vAlign="end">
            <Selector label="Khu vực giao" value={st === "ngoai" ? "" : "hk"} placeholder="Chưa xác định" onChange={() => {}} options={[{ value: "hk", label: "Nội thành (Hoàn Kiếm, Hai Bà Trưng…)" }, { value: "bd", label: "Vùng giáp ranh" }]} width="100%" status={st === "ngoai" ? { type: "error", message: "Ngoài khu vực" } : undefined} />
          </HStack>
        </VStack>
        <VStack gap={3}>
          <Text type="label">Giờ giao & người giao</Text>
          <Selector label="Khung giờ" value={st === "day" ? "k2" : "k3"} onChange={() => {}} options={[{ value: "k1", label: "10:00–12:00 · còn 3 chỗ" }, { value: "k2", label: "14:00–16:00 · đã đầy", disabled: true }, { value: "k3", label: "16:00–18:00 · còn 2 chỗ" }]} />
          <SegmentedControl label="Người giao" value={ng} onChange={setNg}><SegmentedControlItem value="nv" label="Nhân viên" /><SegmentedControlItem value="xe" label="Xe ngoài" /></SegmentedControl>
          {ng === "nv" ? <Selector label="Nhân viên giao" value="minh" onChange={() => {}} options={[{ value: "minh", label: "Minh · đang rảnh" }, { value: "hai", label: "Hải · 1 đơn đang giao" }]} /> : <TextInput label="Mã vận đơn" value="GHN-8842001" onChange={() => {}} />}
          <TextArea label="Ghi chú giao" rows={2} value="Gọi trước 10 phút. Để hàng lạnh." onChange={() => {}} />
        </VStack>
      </Grid>
      <Divider />
      <Grid columns={{ minWidth: 150, max: 4 }} gap={4}>
        <VStack gap={0}><Text type="supporting" color="secondary">Tiền hàng sau KM</Text><Money value={canTra} weight="semibold" /></VStack>
        <VStack gap={0}><Text type="supporting" color="secondary">Phí giao (gợi ý theo khu vực)</Text><Money value={phi} weight="semibold" /></VStack>
        <VStack gap={0}><Text type="supporting" color="secondary">Trả trước</Text><Money value={tra} weight="semibold" /></VStack>
        <VStack gap={0}><Text type="supporting" color="secondary">Thu hộ COD</Text><Money value={tong - tra} weight="bold" color="accent" /></VStack>
      </Grid>
    </Dlg>
  );
}

// ---------- M8 Thêm nhanh khách / hàng ----------
type NhState = "ok" | "trung" | "quyen" | "loi";
function ThemNhanhDialog(p: DlgProps) {
  const [tab, setTab] = useState("khach");
  const [st, setSt] = useState<NhState>("ok");
  return (
    <Dlg {...p} title="Thêm nhanh" subtitle="Không rời màn bán hàng" width={720}
      footer={<><Button label="Huỷ" onClick={() => p.setOpen(false)} /><Button label={tab === "khach" ? "Lưu khách & chọn" : "Lưu hàng & thêm vào giỏ"} variant="primary" isDisabled={st === "quyen" && tab === "hang"} /></>}>
      <HStack gap={3} wrap="wrap" vAlign="center">
        <SegmentedControl label="Loại" value={tab} onChange={setTab}><SegmentedControlItem value="khach" label="Khách hàng" /><SegmentedControlItem value="hang" label="Hàng hoá" /></SegmentedControl>
        <StateBar value={st} onChange={setSt} options={[{ v: "ok", label: "Bình thường" }, { v: "trung", label: "SĐT trùng" }, { v: "quyen", label: "Không quyền thêm hàng" }, { v: "loi", label: "Lỗi nhập" }]} />
      </HStack>
      {tab === "khach" ? (
        <VStack gap={3}>
          {st === "trung" ? <Banner status="warning" title="SĐT này đã có khách" description="0912 345 678 thuộc Chị Hương (KH-0412)." endContent={<Button label="Dùng khách cũ" size="sm" variant="primary" />} /> : null}
          <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
            <TextInput label="Số điện thoại *" value="0912 345 678" onChange={() => {}} status={st === "loi" ? { type: "error", message: "SĐT cần 10 số" } : undefined} />
            <TextInput label="Tên khách *" value="Chị Hương" onChange={() => {}} />
            <Selector label="Nhóm khách" value="le" onChange={() => {}} options={[{ value: "le", label: "Khách lẻ" }, { value: "tt", label: "Khách thân thiết" }]} />
            <TextInput label="Ngày sinh" value="" onChange={() => {}} placeholder="dd/mm/yyyy" />
          </Grid>
          <TextInput label="Địa chỉ" value="" onChange={() => {}} />
          <CheckboxInput label="Khách đồng ý tích điểm và nhận tin Zalo" value={true} onChange={() => {}} />
        </VStack>
      ) : st === "quyen" ? (
        <Banner status="warning" title="Bạn không có quyền thêm hàng" description="Cần quyền products.create. Nhờ quản lý thêm hàng, hoặc chọn hàng có sẵn." />
      ) : (
        <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
          <TextInput label="Tên hàng *" value="Mận hậu Mộc Châu" onChange={() => {}} status={st === "loi" ? { type: "error", message: "Tên hàng bắt buộc ≥ 2 ký tự" } : undefined} />
          <TextInput label="Mã hàng" value="MAN-HAU (tự sinh)" onChange={() => {}} isReadOnly />
          <Selector label="Nhóm hàng" value="nd" onChange={() => {}} options={[{ value: "nd", label: "Nội địa" }, { value: "nk", label: "Nhập khẩu" }]} />
          <Selector label="Đơn vị" value="kg" onChange={() => {}} options={[{ value: "kg", label: "kg" }, { value: "cai", label: "cái" }]} />
          <NumberInput label="Giá bán (₫/kg)" value={78000} onChange={() => {}} formatValue={num} units="₫" />
          <NumberInput label="Giá vốn (₫/kg) — có quyền xem giá vốn" value={52000} onChange={() => {}} formatValue={num} units="₫" />
          <TextInput label="Mã vạch" value="" onChange={() => {}} />
          <Switch label="Bán theo cân (kg, 3 chữ số)" value={true} onChange={() => {}} />
        </Grid>
      )}
    </Dlg>
  );
}

export const CanKy = () => <PosScreen mode="nhanh" route="/pos (chưa có hộp thoại cân ký)" change="MỚI: hộp thoại cân ký — số lớn, nút 0,2/0,5/1/2/3 kg, trừ bì, thành tiền, bàn phím số" reopenLabel="Mở cân ký" overlay={(c) => <CanKyDialog {...c} />} />;
export const KhuyenMai = () => <PosScreen mode="nhanh" route="/pos (giảm giá dòng + KM tự động)" change="SỬA: giảm giá dòng ₫/% có lý do; hiện rõ KM nào được chọn, gợi ý KM sắp đạt, voucher, đổi điểm; vượt ngưỡng → duyệt (đề xuất N6, chờ duyệt)" reopenLabel="Mở giảm giá & KM" overlay={(c) => <KhuyenMaiDialog {...c} />} />;
export const ThanhToan = () => <PosScreen mode="nhanh" route="/pos (hộp thoại thanh toán)" change="SỬA: bảng phương thức cố định thay vì thêm dòng, gợi ý mệnh giá, thiếu/thừa/ghi nợ vượt hạn mức hiện ngay" reopenLabel="Mở thanh toán" overlay={(c) => <ThanhToanDialog {...c} />} />;
export const VietQr = () => <PosScreen mode="nhanh" route="/pos (QR chờ tự xác nhận)" change="SỬA: QR + mã HDS + đếm ngược, nhận thiếu/thừa có hướng xử lý; xác nhận thủ công khi SePay lỗi là đề xuất N1 (chờ duyệt)" reopenLabel="Mở VietQR" overlay={(c) => <VietQrDialog {...c} />} />;
export const GiaoHang = () => <PosScreen mode="nhanh" route="/pos (bán giao hàng)" change="SỬA: địa chỉ gợi ý từ sổ địa chỉ, phí theo khu vực, khung giờ còn chỗ, người giao/xe ngoài; trả trước + COD" reopenLabel="Mở giao hàng" overlay={(c) => <GiaoHangDialog {...c} />} />;
export const ThemNhanh = () => <PosScreen mode="nhanh" route="/pos (thêm nhanh khách/hàng)" change="MỚI: thêm khách / hàng ngay tại quầy, báo SĐT trùng, ẩn khi thiếu quyền" reopenLabel="Mở thêm nhanh" overlay={(c) => <ThemNhanhDialog {...c} />} />;

