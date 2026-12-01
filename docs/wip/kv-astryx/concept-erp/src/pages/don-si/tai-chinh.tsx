import { useMemo, useState } from "react";
import { Table, pixel, proportional, useTableSelection, useTableSelectionState, TableSelectionToolbar, useTableRowExpansion } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Printer, Send, FileDown, QrCode, Wallet, BellRing, FileSpreadsheet, Undo2 } from "lucide-react";
import { DON, KHACH, NO_HD, hang, kg, tinhDong, tongDon, vnd, type Don } from "./data";
import { BangDT, Cong, Kpi, KpiRow, Loc, Nhom, Tien, Trang, useNhoGon, useXem } from "./kit";

type H = Record<string, unknown> & { so: string; d: Don; cn: string; ngay: string; han: string; tong: number; thu: number; no: number; dt: string; qua: number };
const HD_ROWS: H[] = DON.filter((d) => d.hd).map((d) => { const t = tongDon(d.lines).tong; return { so: d.hd!, d, cn: d.cn, ngay: d.ngayGiao, han: d.hanNo!, tong: t, thu: d.daThu, no: t - d.daThu, dt: d.hd === "HD000109" ? "Lỗi gửi thuế" : "Đã phát hành", qua: d.quaHan ?? 0 }; });

function ChiTietHD({ r }: { r: H }) {
  const so = tongDon(r.d.lines);
  const nho = useNhoGon();
  return (
    <VStack gap={3} padding={3}>
      <HStack gap={6} wrap="wrap" align="start">
        <MetadataList columns="single" label={{ width: 130 }}>
          <MetadataListItem label="Người mua">{KHACH.ten} · MST {KHACH.mst}</MetadataListItem>
          <MetadataListItem label="Giao tại">{r.d.cnMa} · {r.cn}</MetadataListItem>
          <MetadataListItem label="Tiền hàng">{vnd(so.tien)}</MetadataListItem>
          <MetadataListItem label="Thuế GTGT">{vnd(so.thue)} (làm tròn từng dòng)</MetadataListItem>
          <MetadataListItem label="Hoá đơn điện tử">{r.dt === "Lỗi gửi thuế" ? <Badge variant="error" label="Lỗi gửi cơ quan thuế" /> : <Badge variant="success" label="Đã phát hành · mã CQT 00A1B2" />}</MetadataListItem>
        </MetadataList>
        {!nho && <Card padding={3}><VStack gap={1} align="center"><QrCode size={72} /><Text size="xsm" type="supporting">QR thu {vnd(r.no)}</Text></VStack></Card>}
      </HStack>
      <HStack gap={2} wrap="wrap">
        <Button label="Thu tiền" size="sm" variant="primary" icon={<Wallet size={14} />} href="#don-si-thu-no-qr" />
        <Button label="Gửi Zalo" size="sm" icon={<Send size={14} />} href="#don-si-zalo" />
        <Button label="PDF" size="sm" icon={<FileDown size={14} />} href="#don-si-mau-pdf" />
        <Button label="Trả hàng / điều chỉnh" size="sm" icon={<Undo2 size={14} />} href="#don-si-tra-hang" />
        {r.dt === "Lỗi gửi thuế" && <Button label="Phát hành lại HĐĐT" size="sm" />}
      </HStack>
    </VStack>
  );
}

export function HoaDon() {
  const nho = useNhoGon();
  const [x, xem] = useXem("ok");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [mo, setMo] = useState<Set<string>>(new Set(["HD000123"]));
  const { selectionConfig, selectionState } = useTableSelectionState<H>({ data: HD_ROWS, idKey: "so", selectedKeys: sel, setSelectedKeys: setSel }) as any;
  const selection = useTableSelection<H>(selectionConfig);
  const expansion = useTableRowExpansion<H>({ expandedKeys: mo, getRowKey: (r) => r.so, getRowLabel: (r) => r.so, hasRowClickExpansion: true, panelVariant: "muted", onToggle: (k) => setMo((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; }), renderExpanded: (r) => <ChiTietHD r={r} /> });
  const loc = (
    <VStack gap={5}>
      <Nhom tieuDe="Thanh toán"><Loc label="Thanh toán" dau={["no"]} ds={[["no", "Còn nợ"], ["du", "Đã thu đủ"], ["qua", "Quá hạn"]]} /></Nhom>
      <Nhom tieuDe="Hoá đơn điện tử"><Loc label="HĐĐT" ds={[["ph", "Đã phát hành"], ["chua", "Chưa phát hành"], ["loi", "Lỗi gửi thuế"]]} /></Nhom>
      <Nhom tieuDe="Chi nhánh giao"><Loc label="Chi nhánh" dau={["a", "b", "c"]} ds={[["a", "CN01 Quảng An"], ["b", "CN02 Lạc Long Quân"], ["c", "CN03 Trần Thái Tông"]]} /></Nhom>
      <Nhom tieuDe="Khách mẹ"><Selector label="Khách" isLabelHidden value="KH-0007" onChange={() => {}} options={[{ value: "KH-0007", label: "KH-0007 · Sen Hồ Tây" }, { value: "KH-0003", label: "KH-0003 · Góc Phố" }]} /></Nhom>
    </VStack>
  );
  return (
    <Trang active="/invoices" title="Hoá đơn GTGT (bán sỉ)" xem={xem} loc={loc}
      actions={<Button label="Xuất Excel" icon={<FileSpreadsheet size={16} />} />}
      base="/invoices (Invoices.tsx) · SỬA: cột lọc trái, bảng mở rộng, chọn nhiều để phát hành HĐĐT · MỚI: lọc theo chi nhánh giao, QR thu trên chi tiết, chi nhánh giao hiện trên hoá đơn (đề xuất, chờ duyệt)">
      <Cong x={x} rongTitle="Chưa có hoá đơn" rongMoTa="Hoá đơn lập tự động khi đơn sỉ được giao.">
        <VStack gap={3}>
          <KpiRow min={nho ? 150 : 180}><Kpi nhan="Số hoá đơn" gia="4" /><Kpi nhan="Còn phải thu" gia={vnd(HD_ROWS.reduce((a, r) => a + r.no, 0))} /><Kpi nhan="Quá hạn" gia={vnd(1200000 + 0)} ghi="HD000109 · CN03" /><Kpi nhan="HĐĐT lỗi" gia="1" ghi="cần phát hành lại" /></KpiRow>
          <Banner status="error" title="HD000109 gửi cơ quan thuế lỗi" description="Sai mã số thuế người mua. Sửa thông tin khách rồi phát hành lại, không sửa trực tiếp hoá đơn." endContent={<Button label="Xem" size="sm" />} />
          {nho ? HD_ROWS.map((r) => <Card key={r.so} padding={3}><VStack gap={1}><HStack justify="between"><Text weight="semibold">{r.so}</Text>{r.qua ? <Badge variant="error" label={`Quá hạn ${r.qua} ngày`} /> : <Badge variant={r.no ? "warning" : "success"} label={r.no ? "Còn nợ" : "Đã thu"} />}</HStack><Text type="supporting" size="xsm">{r.cn} · {r.ngay}</Text><HStack justify="between"><Text size="sm">Tổng {vnd(r.tong)}</Text><Text size="sm" weight="semibold">Nợ {vnd(r.no)}</Text></HStack></VStack></Card>) : (
            <VStack gap={2}>
              <TableSelectionToolbar selection={selectionState} label="Hàng loạt" renderSelectionLabel={(n) => `Đã chọn ${n} hoá đơn`} clearLabel="Bỏ chọn" startContent={<HStack gap={1}><Button label="Phát hành HĐĐT" size="sm" /><Button label="Gửi Zalo" size="sm" icon={<Send size={14} />} /><Button label="In" size="sm" icon={<Printer size={14} />} /></HStack>} />
              <Table<H> data={HD_ROWS} idKey="so" density="compact" hasHover plugins={{ selection, expansion }} columns={[
                { key: "so", header: "Số hoá đơn", width: pixel(112), renderCell: (r) => <Text weight="semibold">{r.so}</Text> },
                { key: "cn", header: "Chi nhánh giao", width: proportional(1.5, { minWidth: 110 }) },
                { key: "tong", header: "Tổng", align: "end", width: pixel(112), renderCell: (r) => <Tien v={vnd(r.tong)} /> },
                { key: "thu", header: "Đã thu", align: "end", width: pixel(104), renderCell: (r) => <Tien v={vnd(r.thu)} /> },
                { key: "no", header: "Còn nợ", align: "end", width: pixel(172), renderCell: (r) => <HStack gap={1} justify="end">{r.qua ? <Badge variant="error" label="Quá hạn" /> : null}<Tien v={vnd(r.no)} bold /></HStack> },
                { key: "dt", header: "HĐĐT", width: pixel(124), renderCell: (r) => <Badge variant={r.dt === "Đã phát hành" ? "success" : "error"} label={r.dt === "Đã phát hành" ? "Đã phát hành" : "Lỗi"} /> },
              ]} />
            </VStack>)}
        </VStack>
      </Cong>
    </Trang>
  );
}

export function MauPdf() {
  const d = DON[5]; const so = tongDon(d.lines);
  return (
    <Trang active="/invoices" title="Mẫu PDF hoá đơn" actions={<HStack gap={2}><Button label="Tải PDF" icon={<FileDown size={16} />} /><Button label="Gửi Zalo" variant="primary" icon={<Send size={16} />} href="#don-si-zalo" /></HStack>}
      base="PDF hoá đơn (b2b-invoice.ts) · SỬA: người mua = công ty mẹ, thuế gom theo mức, ghi chú làm tròn · MỚI (đề xuất, chờ duyệt): địa chỉ giao chi nhánh trên hoá đơn + QR thu theo số còn nợ">
      <Card padding={6} maxWidth={680} elevation="low"><VStack gap={3}>
        <HStack justify="between" align="start"><VStack gap={0}><Heading level={4}>Rau Huy Hùng</Heading><Text type="supporting" size="xsm">Cửa hàng 1 · Hà Nội</Text></VStack><VStack gap={0} align="end"><Text weight="semibold">HOÁ ĐƠN GTGT {d.hd}</Text><Text type="supporting" size="xsm">Ngày {d.ngayGiao} · hạn thanh toán {d.hanNo}</Text></VStack></HStack>
        <Divider />
        <MetadataList columns="single" label={{ width: 110 }}><MetadataListItem label="Người mua">{KHACH.ten}</MetadataListItem><MetadataListItem label="Mã số thuế">{KHACH.mst}</MetadataListItem><MetadataListItem label="Giao tại"><HStack gap={2}>{d.cnMa} · {KHACH.cn[0].dc}<Badge variant="info" label="Đề xuất, chờ duyệt" /></HStack></MetadataListItem></MetadataList>
        <BangDT idKey="ma" data={d.lines.map((l) => { const t = tinhDong(l); return { ma: l.ma, t: t.h.ten, sl: kg(l.slGiao ?? l.sl), g: vnd(t.gia), th: t.thue + "%", tt: vnd(t.tien) }; }) as any} columns={[{ key: "t", header: "Hàng", width: proportional(2, { minWidth: 120 }) }, { key: "sl", header: "SL (kg)", align: "end", width: pixel(80) }, { key: "g", header: "Đơn giá", align: "end", width: pixel(104) }, { key: "th", header: "Thuế", align: "end", width: pixel(56) }, { key: "tt", header: "Thành tiền", align: "end", width: pixel(124) }]} />
        <HStack justify="between" align="end" gap={4} wrap="wrap">
          <Card padding={3} variant="muted"><VStack gap={1} align="center"><QrCode size={84} /><Text size="xsm" type="supporting">QR thu {vnd(so.tong - d.daThu)}</Text></VStack></Card>
          <VStack gap={1} width={260}>
            <HStack justify="between"><Text size="sm" type="supporting">Tiền hàng</Text><Text size="sm" hasTabularNumbers>{vnd(so.tien)}</Text></HStack>
            <HStack justify="between"><Text size="sm" type="supporting">Thuế GTGT 5%</Text><Text size="sm" hasTabularNumbers>{vnd(so.thue)}</Text></HStack>
            <Divider /><HStack justify="between"><Text weight="semibold">Tổng thanh toán</Text><Text weight="semibold" hasTabularNumbers>{vnd(so.tong)}</Text></HStack>
          </VStack>
        </HStack>
        <Text type="supporting" size="xsm">Thuế GTGT làm tròn từng dòng hàng. Số lượng giao thực tế theo cân tại điểm giao.</Text>
      </VStack></Card>
    </Trang>
  );
}

export function CongNo() {
  const nho = useNhoGon();
  const [x, xem] = useXem("ok");
  const phai = (
    <VStack gap={3}>
      <HStack justify="between" align="center"><Heading level={5}>Sao kê {KHACH.ma}</Heading><Badge variant="neutral" label="Gom theo chi nhánh" /></HStack>
      <Text type="supporting" size="xsm">{KHACH.ten} · dư nợ chung {vnd(KHACH.duNo)}</Text>
      {KHACH.cn.map((c, i) => (
        <Collapsible key={c.ma} defaultIsOpen={i === 0} chevronPosition="start" trigger={<HStack justify="between" width="100%"><Text weight="semibold" size="sm">{c.ten}</Text><Text hasTabularNumbers weight="semibold" size="sm">{vnd(c.no)}</Text></HStack>}>
          <VStack gap={1} paddingInlineStart={6}>{NO_HD.filter((h) => h.cn === c.ten).map((h) => <HStack key={h.so} justify="between"><Text size="sm">{h.so} · hạn {h.han} {h.qua ? "· quá hạn" : ""}</Text><Text size="sm" hasTabularNumbers>{vnd(h.no)}</Text></HStack>)}</VStack>
        </Collapsible>
      ))}
      <Divider />
      <HStack justify="between"><Text weight="semibold">Tổng công ty mẹ</Text><Text weight="semibold" hasTabularNumbers>{vnd(KHACH.duNo)}</Text></HStack>
      <ProgressBar label="Hạn mức" value={21} hasValueLabel variant="success" />
      <HStack gap={2} wrap="wrap"><Button label="Thu tiền" variant="primary" icon={<Wallet size={16} />} href="#don-si-thu-no-qr" /><Button label="Nhắc nợ Zalo" icon={<BellRing size={16} />} href="#don-si-zalo" /><Button label="Bảng kê tháng" href="#don-si-bang-ke" /></HStack>
    </VStack>
  );
  return (
    <Trang active="/debts" title="Công nợ phải thu" xem={xem} phai={nho ? undefined : phai} phaiRong={380}
      base="/debts (Debts.tsx) · SỬA: sao kê khách mẹ gom theo chi nhánh, thu một lần nhiều hoá đơn · MỚI (đề xuất, chờ duyệt): groupBy chi nhánh phía máy chủ">
      <Cong x={x} rongTitle="Không có công nợ" rongMoTa="Tất cả khách đã thanh toán đủ." quyen="debt.view">
        <VStack gap={3}>
          <KpiRow min={nho ? 150 : 150}><Kpi nhan="Chưa đến hạn" gia={vnd(5015000)} /><Kpi nhan="Quá 1-30 ngày" gia={vnd(1200000)} /><Kpi nhan="Quá 31-60 ngày" gia={vnd(41800000)} ghi="Góc Phố" /><Kpi nhan="Trên 60 ngày" gia={vnd(0)} /></KpiRow>
          <BangDT idKey="ma" hasHover data={[{ ma: "KH-0007", ten: "Nhà hàng Sen Hồ Tây", cn: 3, no: 6215000, hm: 30000000, qua: 1200000 }, { ma: "KH-0003", ten: "Chuỗi cà phê Góc Phố", cn: 4, no: 41800000, hm: 40000000, qua: 41800000 }, { ma: "KH-0015", ten: "Trường MN Hoa Sen", cn: 1, no: 2460000, hm: 10000000, qua: 0 }] as any} columns={[
            { key: "ten", header: "Khách mẹ", width: proportional(2, { minWidth: 170 }), renderCell: (r: any) => <VStack gap={0}><HStack gap={1} align="center"><Text weight="semibold">{r.ten}</Text>{r.no > r.hm ? <Badge variant="error" label="Vượt hạn mức" /> : null}</HStack><Text type="supporting" size="xsm">{r.ma} · {r.cn} chi nhánh</Text></VStack> },
            { key: "no", header: "Dư nợ chung", align: "end", width: pixel(124), renderCell: (r: any) => <Tien v={vnd(r.no)} bold /> },
            { key: "hm", header: "Hạn mức", align: "end", width: pixel(120), renderCell: (r: any) => <Tien v={vnd(r.hm)} /> },
            { key: "qua", header: "Quá hạn", align: "end", width: pixel(112), renderCell: (r: any) => <Tien v={r.qua ? vnd(r.qua) : "—"} /> },
          ]} />
          {nho && <Card padding={3}>{phai}</Card>}
        </VStack>
      </Cong>
    </Trang>
  );
}

export function ThuNoQR() {
  const nho = useNhoGon();
  const [che, setChe] = useState("cho");
  const [chon, setChon] = useState<string[]>(NO_HD.map((h) => h.so));
  const [auto, setAuto] = useState("tu-gach");
  const tong = NO_HD.filter((h) => chon.includes(h.so)).reduce((a, h) => a + h.no, 0);
  const tt: Record<string, [string, "info" | "success" | "warning" | "error", string]> = {
    cho: ["Đang chờ khách chuyển", "info", "Mã sẽ hết hạn sau 14:52. SePay báo tiền về là tự gạch nợ."],
    nhan: ["Đã nhận đủ", "success", `Nhận ${vnd(tong)} lúc 09:41. Đã gạch ${chon.length} hoá đơn, chia theo chi nhánh.`],
    thieu: ["Khách chuyển thiếu", "warning", `Nhận ${vnd(tong - 500000)}: gạch tới đâu hết tiền, còn nợ ${vnd(500000)} ở HD000109 (cũ nhất trước).`],
    thua: ["Khách chuyển thừa", "warning", `Nhận ${vnd(tong + 200000)}: gạch đủ, dư ${vnd(200000)} thành số dư có của khách.`],
    het: ["Mã QR hết hạn", "error", "Mã quá 15 phút. Tạo mã mới với cùng danh sách hoá đơn."],
  };
  const [tt1, bien, mo] = tt[che];
  return (
    <Trang active="/debts" title="Thu nợ QR nhiều hoá đơn"
      actions={<Button label="Gửi QR qua Zalo" icon={<Send size={16} />} href="#don-si-zalo" />}
      base="Thu tiền trong Debts.tsx (QR từng hoá đơn ở Invoices.tsx) · SỬA: cột chi nhánh khi chọn hoá đơn · MỚI (đề xuất, chờ duyệt): một QR theo tổng nhiều hoá đơn, trạng thái chờ → đã nhận qua SePay">
      <VStack gap={4}>
        <Banner status="info" title={`${KHACH.ten} · ${KHACH.ma} · dư nợ chung ${vnd(KHACH.duNo)}`} description="Chọn hoá đơn cần thu, hoặc để hệ thống tự gạch hoá đơn cũ nhất trước." />
        <SegmentedControl label="Cách gạch nợ" value={auto} onChange={setAuto} size="sm"><SegmentedControlItem value="tu-gach" label="Tự gạch cũ nhất" /><SegmentedControlItem value="chon" label="Chọn hoá đơn" /></SegmentedControl>
        <HStack gap={4} align="start" wrap="wrap">
          <VStack gap={2} width={nho ? "100%" : 520}>
            {["CN01 Quảng An", "CN02 Lạc Long Quân", "CN03 Trần Thái Tông"].map((c) => (
              <Card key={c} padding={3}><VStack gap={1}><Text weight="semibold" size="sm">{c}</Text>
                {NO_HD.filter((h) => h.cn === c).map((h) => (
                  <HStack key={h.so} justify="between" align="center"><CheckboxInput label={`${h.so} · hạn ${h.han}${h.qua ? " · quá hạn" : ""}`} value={chon.includes(h.so)} onChange={(v) => setChon(v ? [...chon, h.so] : chon.filter((z) => z !== h.so))} isDisabled={auto === "tu-gach"} /><Text size="sm" hasTabularNumbers>{vnd(h.no)}</Text></HStack>
                ))}</VStack></Card>
            ))}
          </VStack>
          <Card padding={5} width={nho ? "100%" : 340}><VStack gap={3} align="center">
            <SegmentedControl label="Trạng thái xem thử" value={che} onChange={setChe} size="sm"><SegmentedControlItem value="cho" label="Chờ" /><SegmentedControlItem value="nhan" label="Đã nhận" /><SegmentedControlItem value="thieu" label="Thiếu" /><SegmentedControlItem value="thua" label="Thừa" /><SegmentedControlItem value="het" label="Hết hạn" /></SegmentedControl>
            <QrCode size={nho ? 160 : 176} />
            <Heading level={3}>{vnd(tong)}</Heading>
            <Text type="supporting" size="xsm">Nội dung CK: RHH KH0007 TT1130 · 1 QR cho {new Set(NO_HD.filter((h) => chon.includes(h.so)).map((h) => h.cn)).size} chi nhánh</Text>
            <Badge variant={bien} label={tt1} />
            <Text size="sm" justify="center">{mo}</Text>
            {che === "het" && <Button label="Tạo mã mới" variant="primary" />}
            {che === "thieu" && <Button label="Ghi chiết khấu / xoá nợ (cần duyệt)" size="sm" />}
          </VStack></Card>
        </HStack>
      </VStack>
    </Trang>
  );
}

export function BangKe() {
  const [x, xem] = useXem("ok");
  const rows = [{ cn: "CN01 Quảng An", n: 2, ps: 7640000, thu: 4460000, no: 3180000 }, { cn: "CN02 Lạc Long Quân", n: 2, ps: 6100000, thu: 4265000, no: 1835000 }, { cn: "CN03 Trần Thái Tông", n: 1, ps: 4437000, thu: 3237000, no: 1200000 }];
  return (
    <Trang active="/debts" title="Bảng kê cuối tháng" xem={xem}
      actions={<HStack gap={2} wrap="wrap"><Button label="Xuất Excel" icon={<FileSpreadsheet size={16} />} /><Button label="Xuất PDF" icon={<FileDown size={16} />} /><Button label="Gửi khách một bấm" variant="primary" icon={<Send size={16} />} href="#don-si-zalo" /></HStack>}
      base="Sao kê khách (Debts.tsx, Exports.tsx) · MỚI (đề xuất, chờ duyệt): bảng kê đối soát công ty mẹ theo chi nhánh, PDF gửi khách, gửi Zalo một bấm">
      <Cong x={x} rongTitle="Tháng này chưa có phát sinh" quyen="debt.view">
        <VStack gap={3}>
          <HStack gap={3} wrap="wrap" align="end"><Selector label="Khách mẹ" value="KH-0007" onChange={() => {}} options={[{ value: "KH-0007", label: "KH-0007 · Nhà hàng Sen Hồ Tây" }]} /><Selector label="Kỳ" value="11" onChange={() => {}} options={[{ value: "11", label: "Tháng 11/2026" }, { value: "10", label: "Tháng 10/2026" }]} /></HStack>
          <Banner status="warning" title="Kỳ 11/2026 chưa khoá sổ" description="Số liệu có thể đổi nếu còn hoá đơn điều chỉnh. Bảng kê gửi khách sẽ ghi “tạm tính”." />
          <BangDT idKey="cn" data={[...rows, { cn: "Tổng công ty mẹ", n: 5, ps: 18177000, thu: 11962000, no: 6215000 }] as any} columns={[
            { key: "cn", header: "Chi nhánh", width: proportional(2, { minWidth: 160 }), renderCell: (r: any) => <Text weight={r.cn.startsWith("Tổng") ? "semibold" : undefined}>{r.cn}</Text> },
            { key: "n", header: "Số HĐ", align: "end", width: pixel(70) },
            { key: "ps", header: "Phát sinh", align: "end", width: pixel(124), renderCell: (r: any) => <Tien v={vnd(r.ps)} /> },
            { key: "thu", header: "Đã thu", align: "end", width: pixel(124), renderCell: (r: any) => <Tien v={vnd(r.thu)} /> },
            { key: "no", header: "Còn nợ cuối kỳ", align: "end", width: pixel(140), renderCell: (r: any) => <Tien v={vnd(r.no)} bold /> },
          ]} />
        </VStack>
      </Cong>
    </Trang>
  );
}
void useMemo; void hang;
