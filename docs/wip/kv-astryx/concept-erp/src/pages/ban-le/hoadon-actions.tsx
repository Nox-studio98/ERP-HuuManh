// M13–M16: huỷ hoá đơn, điều chỉnh, trả hàng một phần, tạo QR thu nợ.
import { useState } from "react";
import type { ReactNode } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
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
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Ban, Copy, Download, MessageCircle, Plus, QrCode, Undo2 } from "lucide-react";
import { Kv, Note, PageTop, Split, StateBar, StatusBadge } from "./kit";
import { gioHang, hoaDon, kg, kmTuDong, lineTotal, num, tienHang, vnd, canTra } from "./data";
import type { Line } from "./data";
import { ChiTietHoaDon } from "./hoadon-detail";

function Back() { return <Link href="#ban-le-hoa-don-chi-tiet">← HD000123</Link>; }

function Page({ note, title, states, state, setState, main, side }: { note: ReactNode; title: string; states: { v: string; label: string }[]; state: string; setState: (v: string) => void; main: ReactNode; side: ReactNode }) {
  return (
    <ErpFrame active="/orders">
      <Split
        header={<PageTop note={note} title={<HStack gap={3} vAlign="center" wrap="wrap"><Back /><Heading level={2}>{title}</Heading><StatusBadge label="Hoàn thành" /></HStack>} actions={<StateBar value={state} onChange={setState} options={states} />} />}
        main={main} side={side} sideWidth={400} />
    </ErpFrame>
  );
}

function LinesRO({ lines }: { lines: Line[] }) {
  const cols: TableColumn<Line>[] = [
    { key: "ten", header: "Hàng · lô", width: proportional(2, { minWidth: 160 }), renderCell: (l) => <VStack gap={0}><Text weight="medium">{l.ten}</Text><Text type="supporting" color="secondary">Lô {l.lo}</Text></VStack> },
    { key: "sl", header: "SL (kg)", align: "end", width: pixel(90), renderCell: (l) => <Text hasTabularNumbers>{kg(l.sl)}</Text> },
    { key: "tt", header: "Thành tiền", align: "end", width: pixel(110), renderCell: (l) => <Text hasTabularNumbers weight="semibold">{num(lineTotal(l))}</Text> },
  ];
  return <Table data={lines} columns={cols} idKey="ma" density="compact" />;
}

// ---------- M13 Huỷ ----------
type HuyState = "ok" | "cadong" | "khoa" | "quyen";
export function HuyHoaDon() {
  const [st, setSt] = useState<HuyState>("ok");
  const [ack, setAck] = useState(false);
  const block = st === "khoa" || st === "quyen";
  return (
    <Page note={<Note route="/orders (nút Huỷ trong Orders.tsx)" change="MỚI: hiện hậu quả kho / tiền / nợ trước khi huỷ; lý do bắt buộc; không có “giữ phiếu thu” vì phiếu bất biến" />} title="Huỷ hoá đơn HD000123"
      states={[{ v: "ok", label: "Bình thường" }, { v: "cadong", label: "Ca đã chốt" }, { v: "khoa", label: "Kỳ khoá" }, { v: "quyen", label: "Thiếu quyền" }]} state={st} setState={(v) => setSt(v as HuyState)}
      main={
        <VStack gap={4}>
          {st === "cadong" ? <Banner status="warning" title="Ca sáng 29/11 đã chốt — chỉ quản lý được huỷ" description="Tiền hoàn sẽ ghi vào két của ca đang mở (Ca sáng 30/11), không sửa ca đã chốt. Cần nhập PIN quản lý." endContent={<Button label="Nhập PIN quản lý" size="sm" />} /> : null}
          {st === "khoa" ? <Banner status="error" title="Kỳ 11/2026 đã khoá sổ — không huỷ trực tiếp" description="Tạo hoá đơn điều chỉnh ở kỳ đang mở để đảo doanh thu và nhập lại kho." endContent={<Button label="Tạo điều chỉnh" size="sm" href="#ban-le-dieu-chinh" />} /> : null}
          {st === "quyen" ? <Banner status="warning" title="Bạn không có quyền pos.void" description="Gửi yêu cầu huỷ cho quản lý hoặc nhờ quản lý thực hiện." /> : null}
          <Text type="label">Tóm tắt hoá đơn</Text>
          <Grid columns={{ minWidth: 200, max: 3 }} gap={3}>
            <VStack gap={0}><Text type="supporting" color="secondary">Khách</Text><Text weight="medium">Chị Hương (KH-0412)</Text></VStack>
            <VStack gap={0}><Text type="supporting" color="secondary">Thời gian · ca</Text><Text weight="medium">30/11/2026 09:42 · Ca sáng 30/11</Text></VStack>
            <VStack gap={0}><Text type="supporting" color="secondary">Khách đã trả</Text><Text weight="medium">653.800 ₫ (tiền mặt)</Text></VStack>
          </Grid>
          <LinesRO lines={gioHang} />
          <Divider />
          <Selector label="Lý do huỷ *" value="doi" onChange={() => {}} isDisabled={block} options={[{ value: "doi", label: "Khách đổi ý" }, { value: "nham", label: "Nhập nhầm hàng / số lượng" }, { value: "gia", label: "Sai giá" }, { value: "khac", label: "Lý do khác" }]} />
          <TextArea label="Ghi chú thêm" rows={2} value="Khách báo nhận nhầm giỏ, trả lại tại quầy." onChange={() => {}} isDisabled={block} />
        </VStack>
      }
      side={
        <VStack gap={3}>
          <Text type="label">Hậu quả khi huỷ</Text>
          <Card variant="muted" padding={3}><VStack gap={2}>
            <Text weight="semibold">Kho</Text>
            {gioHang.map((l) => <Kv key={l.ma} k={`Nhập lại lô ${l.lo}`} v={`+${kg(l.sl)} kg`} />)}
          </VStack></Card>
          <Card variant="muted" padding={3}><VStack gap={2}>
            <Text weight="semibold">Tiền</Text>
            <Kv k="Hoàn khách (tiền mặt)" v={vnd(653800)} />
            <Kv k="Ghi vào két" v={st === "cadong" ? "Ca sáng 30/11 (đang mở)" : "Ca sáng 30/11"} />
            <Text type="supporting" color="secondary">Nếu két không đủ tiền → ghi “chờ hoàn” (refund_pending).</Text>
          </VStack></Card>
          <Card variant="muted" padding={3}><VStack gap={2}>
            <Text weight="semibold">Công nợ & chứng từ</Text>
            <Kv k="Nợ khách sau huỷ" v={vnd(0)} />
            <Text type="supporting" color="secondary">Phiếu thu PT000341 giữ nguyên; hệ thống tạo phiếu hoàn/đảo, không xoá chứng từ.</Text>
          </VStack></Card>
          <CheckboxInput label="Tôi đã đọc hậu quả ở trên" value={ack} onChange={setAck} isDisabled={block} />
          <Button label="Xác nhận huỷ" variant="destructive" icon={<Icon icon={Ban} />} isDisabled={block || !ack} width="100%" />
        </VStack>
      } />
  );
}

// ---------- M14 Điều chỉnh ----------
type DcState = "ok" | "duyet" | "khoa" | "roi";
export function DieuChinh() {
  const [st, setSt] = useState<DcState>("ok");
  const moi: Line[] = [{ ...gioHang[0], sl: 1 }, gioHang[1], gioHang[2], gioHang[3]];
  const tongMoi = moi.reduce((s, l) => s + lineTotal(l), 0) - kmTuDong;
  const lech = tongMoi - canTra;
  const block = st === "khoa" || st === "roi";
  const cols: TableColumn<Line>[] = [
    { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 150 }), renderCell: (l) => <VStack gap={0}><Text weight="medium">{l.ten}</Text><Text type="supporting" color="secondary">{num(l.gia)} ₫/kg</Text></VStack> },
    { key: "sl", header: "SL (kg)", align: "end", width: pixel(130), renderCell: (l) => <NumberInput label={`SL ${l.ten}`} isLabelHidden size="sm" value={l.sl} onChange={() => {}} step={0.05} min={0} formatValue={kg} isDisabled={block} /> },
    { key: "tt", header: "Thành tiền", align: "end", width: pixel(110), renderCell: (l) => <Text hasTabularNumbers weight="semibold">{num(lineTotal(l))}</Text> },
  ];
  return (
    <Page note={<Note route="/orders/:id/correction (OrderCorrection.tsx)" change="SỬA: bố cục trước/sau, khoản đã trả chuyển sang đơn mới, chênh lệch thu thêm/hoàn qua két ca; đơn cũ giữ nguyên, bị đảo (bất biến)" />} title="Điều chỉnh hoá đơn HD000123"
      states={[{ v: "ok", label: "Bình thường" }, { v: "duyet", label: "Cần duyệt" }, { v: "khoa", label: "Kỳ khoá" }, { v: "roi", label: "Đã điều chỉnh rồi" }]} state={st} setState={(v) => setSt(v as DcState)}
      main={
        <VStack gap={4}>
          {st === "duyet" ? <Banner status="warning" title="Cần quản lý duyệt" description="Chênh lệch lớn hơn 500.000 ₫ hoặc điều chỉnh khác ca với hoá đơn gốc. Hệ thống gửi yêu cầu duyệt, đơn mới chỉ có hiệu lực sau khi duyệt." /> : null}
          {st === "khoa" ? <Banner status="error" title="Kỳ 11/2026 đã khoá sổ" description="Đơn thay thế sẽ ghi vào kỳ đang mở (12/2026), đơn gốc không bị sửa." /> : null}
          {st === "roi" ? <Banner status="info" title="Hoá đơn đã được điều chỉnh" description={<>Đã bị đảo và thay bằng <Link href="#ban-le-hoa-don-chi-tiet">HD000127</Link>. Muốn sửa nữa, điều chỉnh HD000127.</>} /> : null}
          <Grid columns={{ minWidth: 320, max: 2 }} gap={5}>
            <VStack gap={2}>
              <HStack gap={2} vAlign="center"><Text type="label">Đơn cũ (bị đảo)</Text><Badge variant="neutral" label="HD000123" /></HStack>
              <LinesRO lines={gioHang} />
              <Kv strong k="Khách cần trả" v={vnd(canTra)} />
            </VStack>
            <VStack gap={2}>
              <HStack gap={2} vAlign="center"><Text type="label">Đơn mới (thay thế)</Text><Badge variant="info" label="HD000127 · nháp" /></HStack>
              <Table data={moi} columns={cols} idKey="ma" density="compact" />
              <VStack gap={1} align="start"><Button label="Thêm hàng" size="sm" icon={<Icon icon={Plus} />} isDisabled={block} /><Text type="supporting" color="secondary">Giá hàng thêm không được cao hơn giá đơn cũ.</Text></VStack>
              <Kv strong k="Khách cần trả" v={vnd(tongMoi)} />
            </VStack>
          </Grid>
          <TextArea label="Lý do điều chỉnh *" rows={2} value="Cân lại táo: khách lấy 1 kg thay vì 1,25 kg." onChange={() => {}} isDisabled={block} />
        </VStack>
      }
      side={
        <VStack gap={3}>
          <Text type="label">Tiền & chứng từ sau điều chỉnh</Text>
          <Card variant="muted" padding={3}><VStack gap={2}>
            <Kv k="Đã trả ở đơn cũ" v={vnd(653800)} />
            <Kv k="Chuyển sang đơn mới" v={vnd(653800)} />
            <Kv k="Đơn mới cần trả" v={vnd(tongMoi)} />
            <Divider />
            <Kv strong k={lech < 0 ? "Hoàn lại khách" : "Thu thêm"} v={<Text type="large" weight="semibold" color="accent" hasTabularNumbers>{vnd(Math.abs(lech))}</Text>} />
            <Text type="supporting" color="secondary">{lech < 0 ? "Chi tiền mặt từ két ca sáng 30/11 (đang mở)." : "Thu vào két ca sáng 30/11."}</Text>
          </VStack></Card>
          <Text type="label">Chuỗi chứng từ</Text>
          <Stepper activeStep={0} orientation="vertical">
            <Step step={0} label="Đảo HD000123" /><Step step={1} label="Tạo HD000127" /><Step step={2} label="Chuyển số đã trả sang đơn mới" /><Step step={3} label="Phiếu chênh lệch" />
          </Stepper>
          <Button label={st === "duyet" ? "Gửi duyệt" : "Xác nhận điều chỉnh"} variant="primary" width="100%" isDisabled={block} />
        </VStack>
      } />
  );
}

// ---------- M15 Trả hàng một phần ----------
type TraState = "ok" | "duyet" | "no" | "het" | "khoa";
type TraRow = { ma: string; ten: string; mua: number; da: number; tra: number };
export function TraHang() {
  const [st, setSt] = useState<TraState>("ok");
  const rows: TraRow[] = gioHang.map((l, i) => ({ ma: l.ma, ten: l.ten, mua: l.sl, da: st === "het" ? l.sl : 0, tra: st === "het" ? 0 : i === 0 ? 0.5 : i === 1 ? 0.5 : 0 }));
  const gia = (m: string) => gioHang.find((l) => l.ma === m)!.gia;
  const hoan = rows.reduce((s, r) => s + Math.round(r.tra * gia(r.ma)), 0);
  const [cach, setCach] = useState("tm");
  const block = st === "het" || st === "khoa";
  const cols: TableColumn<TraRow>[] = [
    { key: "ten", header: "Hàng", width: proportional(2, { minWidth: 150 }), renderCell: (r) => <Text weight="medium">{r.ten}</Text> },
    { key: "mua", header: "Đã mua", align: "end", width: pixel(84), renderCell: (r) => <Text hasTabularNumbers>{kg(r.mua)}</Text> },
    { key: "da", header: "Đã trả", align: "end", width: pixel(84), renderCell: (r) => <Text hasTabularNumbers color="secondary">{kg(r.da)}</Text> },
    { key: "tra", header: "Trả lần này (kg)", align: "end", width: pixel(150), renderCell: (r) => <NumberInput label={`Trả ${r.ten}`} isLabelHidden size="sm" value={r.tra} onChange={() => {}} step={0.05} min={0} max={r.mua - r.da} formatValue={kg} isDisabled={block} /> },
    { key: "het", header: "", width: pixel(124), renderCell: (r) => <Button label="Trả hết" size="sm" variant="ghost" isDisabled={block || r.da >= r.mua} /> },
  ];
  return (
    <Page note={<Note route="/orders (ReturnForm trong Orders.tsx)" change="SỬA: bảng đã mua/đã trả/trả lần này + chip “trả hết”; hoàn tiền theo cách chọn, đơn còn nợ thì trừ nợ trước" />} title="Trả hàng HD000123"
      states={[{ v: "ok", label: "Bình thường" }, { v: "duyet", label: "Cần duyệt" }, { v: "no", label: "Đơn còn nợ" }, { v: "het", label: "Đã trả hết" }, { v: "khoa", label: "Kỳ khoá" }]} state={st} setState={(v) => setSt(v as TraState)}
      main={
        <VStack gap={4}>
          {st === "duyet" ? <Banner status="warning" title="Trả hàng cần quản lý duyệt" description="Lý do: trả khác ca với hoá đơn gốc, giá trị trên 500.000 ₫ và không nhập lại kho." endContent={<Button label="Gửi duyệt" size="sm" />} /> : null}
          {st === "no" ? <Banner status="info" title="Hoá đơn còn nợ 300.000 ₫" description="Số tiền trả hàng sẽ trừ vào nợ trước; chỉ hoàn tiền cho phần vượt quá nợ." /> : null}
          {st === "het" ? <Banner status="info" title="Hoá đơn đã trả hết" description="Không còn dòng nào để trả. Xem phiếu trả hàng TH000031 trong tab Thông tin." /> : null}
          {st === "khoa" ? <Banner status="error" title="Kỳ 11/2026 đã khoá" description="Phiếu trả hàng sẽ ghi vào kỳ đang mở; hàng nhập lại kho theo ngày hôm nay." /> : null}
          <Table data={rows} columns={cols} idKey="ma" density="balanced" />
          <Divider />
          <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
            <Selector label="Hàng trả về" value="kho" onChange={() => {}} isDisabled={block} options={[{ value: "kho", label: "Nhập lại kho (lô gốc)" }, { value: "hao", label: "Hao hụt — không nhập lại kho" }]} />
            <Selector label="Lý do *" value="dap" onChange={() => {}} isDisabled={block} options={[{ value: "dap", label: "Hàng dập / không đạt chất lượng" }, { value: "doi", label: "Khách đổi ý" }, { value: "khac", label: "Lý do khác" }]} />
          </Grid>
        </VStack>
      }
      side={
        <VStack gap={3}>
          <Text type="label">Hoàn tiền</Text>
          <RadioList label="Hoàn tiền bằng" isLabelHidden value={cach} onChange={setCach}>
            <RadioListItem value="no" label="Trừ nợ trước" description={st === "no" ? "Nợ 300.000 ₫ → còn 0 ₫" : "Hoá đơn không còn nợ"} isDisabled={st !== "no"} />
            <RadioListItem value="tm" label="Tiền mặt (chi từ két ca đang mở)" />
            <RadioListItem value="ck" label="Chuyển khoản lại cho khách" />
            <RadioListItem value="qr" label="QR hoàn tiền" />
          </RadioList>
          <Card variant="muted" padding={3}><VStack gap={2}>
            <Kv k="Tiền hàng trả" v={vnd(hoan)} />
            <Kv k="Khuyến mãi phân bổ lại" v={vnd(-Math.round((hoan / tienHang) * kmTuDong))} />
            <Divider />
            <Kv strong k="Tổng hoàn khách" v={<Text type="large" weight="semibold" color="accent" hasTabularNumbers>{vnd(hoan - Math.round((hoan / tienHang) * kmTuDong))}</Text>} />
          </VStack></Card>
          <Button label="Xác nhận trả hàng" variant="primary" icon={<Icon icon={Undo2} />} width="100%" isDisabled={block} />
        </VStack>
      } />
  );
}

// ---------- M16 QR thu nợ ----------
type QrNoState = "cho" | "nhan" | "thucong" | "hetno" | "chuacau";
function QrNoDialog({ isOpen, setOpen }: { isOpen: boolean; setOpen: (v: boolean) => void }) {
  const [st, setSt] = useState<QrNoState>("cho");
  const no = hoaDon[2].canTra - hoaDon[2].daTra;
  return (
    <Dialog isOpen={isOpen} onOpenChange={setOpen} width={780}>
      <DialogHeader title="Tạo QR thu nợ" subtitle="HD000121 · Anh Dũng (KH-0188)" onOpenChange={setOpen} />
      <VStack gap={4} paddingBlockStart={4} paddingInline={4} paddingBlockEnd={4}>
        <StateBar value={st} onChange={setSt} options={[{ v: "cho", label: "Chờ" }, { v: "nhan", label: "Đã nhận" }, { v: "thucong", label: "Xác nhận thủ công" }, { v: "hetno", label: "Không còn nợ" }, { v: "chuacau", label: "SePay chưa cấu hình" }]} />
        {st === "hetno" ? <Banner status="info" title="Hoá đơn không còn nợ" description="Nút “Tạo QR” được ẩn khi còn nợ bằng 0." /> : null}
        {st === "chuacau" ? <Banner status="warning" title="SePay chưa được cấu hình" description="Chưa tạo được QR tự xác nhận. Dùng phiếu thu tay (tiền mặt / chuyển khoản)." endContent={<Button label="Lập phiếu thu tay" size="sm" />} /> : null}
        {st !== "hetno" && st !== "chuacau" ? (
          <Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
            <VStack gap={3}>
              <Selector label="Tài khoản nhận" value="vcb" onChange={() => {}} options={[{ value: "vcb", label: "Vietcombank · 0071 000 123 456" }, { value: "mb", label: "MB Bank · 0988 111 222" }]} />
              <NumberInput label="Số tiền thu (gợi ý = còn nợ)" value={no} onChange={() => {}} units="₫" formatValue={num} />
              <Kv k="Còn nợ hoá đơn" v={vnd(no)} />
              <Kv k="Công nợ chung công ty" v={vnd(1250000)} />
              <Text type="supporting" color="secondary">Khi tiền về, hệ thống tự tạo phiếu thu và giảm nợ.</Text>
            </VStack>
            <VStack gap={3} align="center">
              <Card width={220} height={220} padding={3}><QrCode size="100%" strokeWidth={1.2} aria-label="Mã VietQR thu nợ" /></Card>
              <Text type="supporting" color="secondary">Nội dung: HDS000121NO</Text>
              {st === "cho" ? <Badge variant="info" label="Đang chờ tiền về…" /> : null}
              {st === "nhan" ? <Badge variant="success" label="Đã nhận 850.000 ₫ · tự tạo phiếu thu PT000342" /> : null}
              {st === "thucong" ? <Badge variant="warning" label="Xác nhận thủ công (đề xuất, chờ duyệt)" /> : null}
              <HStack gap={2} wrap="wrap" hAlign="center">
                <Button label="Sao chép" size="sm" icon={<Icon icon={Copy} />} />
                <Button label="Tải QR" size="sm" icon={<Icon icon={Download} />} />
                <Button label="Gửi Zalo" size="sm" icon={<Icon icon={MessageCircle} />} />
              </HStack>
            </VStack>
          </Grid>
        ) : null}
      </VStack>
    </Dialog>
  );
}
export function QrThuNo() {
  const [isOpen, setOpen] = useState(true);
  return (
    <ErpFrame active="/orders">
      <Layout
        header={<PageTop note={<Note route="/orders (nút Tạo QR trong khung chi tiết)" change="MỚI: hộp thoại QR thu nợ trên hoá đơn — chọn tài khoản, số tiền gợi ý = còn nợ, sao chép/tải/gửi Zalo, tự tạo phiếu thu khi tiền về" />} title={<HStack gap={3} vAlign="center"><Heading level={2}>HD000121</Heading><StatusBadge label="Còn nợ" /></HStack>} actions={<Button label="Mở lại QR thu nợ" size="sm" onClick={() => setOpen(true)} />} />}
        content={<LayoutContent padding={4}><ChiTietHoaDon inv={hoaDon[2]} bare /></LayoutContent>} />
      <QrNoDialog isOpen={isOpen} setOpen={setOpen} />
    </ErpFrame>
  );
}
