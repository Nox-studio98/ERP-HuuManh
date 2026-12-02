// Bảng kê cuối tháng của khách mẹ (Astryx): xem trên màn hình, tải PDF / Excel; tuỳ chọn tách theo chi nhánh giao.
import { useState } from "react";
import { pixel, proportional } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { FileSpreadsheet, FileText } from "lucide-react";
import { get } from "../../api";
import { downloadHref, fmtDay, todayVN } from "../../format";
import { useAsync } from "../../components/ui";
import { BangDT, FormDialog, Gate, HStack, Kpi, KpiRow, Tien, VStack, vnd } from "./kit";

/** 12 kỳ gần nhất (tháng này trước), theo giờ VN. */
const kyGanDay = () => {
  const [y, m] = todayVN().split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(y, m - 1 - i, 1)); const p = d.toISOString().slice(0, 7); return { value: p, label: `Tháng ${p.slice(5)}/${p.slice(0, 4)}` }; });
};

export default function MonthlyStatement({ customerId, customerName, onClose }: { customerId: number; customerName: string; onClose: () => void }) {
  const [period, setPeriod] = useState(todayVN().slice(0, 7));
  const [byBranch, setByBranch] = useState(true);
  const s = useAsync(() => get(`/debts/statements/customer/${customerId}/monthly`, { period, byBranch: byBranch ? 1 : 0 }), [customerId, period, byBranch]);
  const d: any = s.data;
  const q = `/debts/statements/customer/${customerId}/monthly?period=${period}&byBranch=${byBranch ? 1 : 0}`;
  const bang = (data: any[], cols: any[]) => (data.length ? <BangDT idKey="k" data={data.map((x, i) => ({ ...x, k: i }))} columns={cols} /> : <Text type="supporting" size="sm">Không có trong tháng.</Text>);
  const ngay = { key: "date", header: "Ngày", width: pixel(90), renderCell: (l: any) => <Text size="sm">{fmtDay(l.date)}</Text> };
  const chiNhanh = { key: "branch", header: "Chi nhánh", width: proportional(2, { minWidth: 120 }), renderCell: (l: any) => <Text size="sm" maxLines={2}>{l.branch ?? "—"}</Text> };
  return (
    <FormDialog title="Bảng kê cuối tháng" subtitle={customerName} onClose={onClose} width={860} tall
      footer={<HStack gap={2} justify="between" wrap="wrap">
        <HStack gap={2} wrap="wrap">
          <Button label="Tải PDF" icon={<FileText size={16} />} href={downloadHref(`${q}&format=pdf`)} />
          <Button label="Tải Excel" icon={<FileSpreadsheet size={16} />} href={downloadHref(`${q}&format=xlsx`)} />
        </HStack>
        <Button label="Đóng" variant="primary" onClick={onClose} />
      </HStack>}>
      <VStack gap={3} data-testid="monthly-statement">
        <HStack gap={3} align="end" wrap="wrap">
          <Selector label="Kỳ" value={period} onChange={setPeriod} options={kyGanDay()} width={200} />
          <Switch label="Tách theo chi nhánh giao" value={byBranch} onChange={setByBranch} />
        </HStack>
        <Gate loading={s.loading} error={!!s.err && !d} onRetry={s.reload}>
          {d && (
            <VStack gap={3}>
              {!d.periodLocked && <Banner status="info" title="Kỳ chưa khoá sổ" description="Số liệu có thể còn thay đổi cho tới khi khoá sổ." />}
              <KpiRow min={150}>
                <Kpi nhan="Số dư đầu kỳ" gia={vnd(d.opening)} />
                <Kpi nhan="Hoá đơn bán" gia={vnd(d.totals.invoiced)} />
                <Kpi nhan="Trả hàng / điều chỉnh" gia={vnd(d.totals.adjusted)} />
                <Kpi nhan="Khách thanh toán" gia={vnd(d.totals.paid)} />
                <Kpi nhan="Số dư cuối kỳ" gia={vnd(d.closing)} ghi="còn phải thu" />
              </KpiRow>
              {byBranch && d.branches.length > 0 && (
                <VStack gap={1}><Heading level={6}>Theo chi nhánh giao</Heading>
                  {bang(d.branches, [
                    { key: "label", header: "Chi nhánh", width: proportional(2, { minWidth: 120 }), renderCell: (r: any) => <VStack gap={0}><Text size="sm">{r.label}</Text><Text type="supporting" size="xsm">{r.code ?? ""}</Text></VStack> },
                    { key: "opening", header: "Đầu kỳ", align: "end", width: pixel(110), renderCell: (r: any) => <Tien v={vnd(r.opening)} /> },
                    { key: "debit", header: "Tăng", align: "end", width: pixel(110), renderCell: (r: any) => <Tien v={r.debit ? vnd(r.debit) : "—"} /> },
                    { key: "credit", header: "Giảm", align: "end", width: pixel(110), renderCell: (r: any) => <Tien v={r.credit ? vnd(r.credit) : "—"} /> },
                    { key: "closing", header: "Cuối kỳ", align: "end", width: pixel(120), renderCell: (r: any) => <Tien v={vnd(r.closing)} bold /> },
                  ])}
                </VStack>
              )}
              <VStack gap={1}><Heading level={6}>Hoá đơn bán</Heading>
                {bang(d.invoices, [ngay, { key: "code", header: "Số hoá đơn", width: pixel(150), renderCell: (l: any) => <Text size="sm">{l.code}</Text> }, ...(byBranch ? [chiNhanh] : []),
                  { key: "due", header: "Hạn", width: pixel(90), renderCell: (l: any) => <Text size="sm">{l.dueDate ? fmtDay(l.dueDate) : "—"}</Text> },
                  { key: "amount", header: "Giá trị", align: "end", width: pixel(120), renderCell: (l: any) => <Tien v={vnd(l.amount)} /> }])}
              </VStack>
              <VStack gap={1}><Heading level={6}>Trả hàng / điều chỉnh</Heading>
                {bang(d.adjustments, [ngay, { key: "code", header: "Chứng từ", width: pixel(150), renderCell: (l: any) => <Text size="sm">{l.code}</Text> }, { key: "label", header: "Loại", width: proportional(1, { minWidth: 110 }), renderCell: (l: any) => <Text size="sm">{l.label}</Text> }, ...(byBranch ? [chiNhanh] : []),
                  { key: "amount", header: "Giảm nợ", align: "end", width: pixel(120), renderCell: (l: any) => <Tien v={vnd(l.amount)} /> }])}
              </VStack>
              <VStack gap={1}><Heading level={6}>Thanh toán của khách</Heading>
                {bang(d.payments, [ngay, { key: "code", header: "Phiếu", width: pixel(150), renderCell: (l: any) => <Text size="sm">{l.code}</Text> }, { key: "label", header: "Loại", width: proportional(1, { minWidth: 100 }), renderCell: (l: any) => <Text size="sm">{l.label}</Text> }, ...(byBranch ? [chiNhanh] : []),
                  { key: "amount", header: "Số tiền", align: "end", width: pixel(120), renderCell: (l: any) => <Tien v={vnd(l.amount)} /> }])}
              </VStack>
            </VStack>
          )}
        </Gate>
      </VStack>
    </FormDialog>
  );
}
