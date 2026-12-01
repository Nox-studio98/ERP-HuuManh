// M11. Phân tích một hàng (trang con của /products).
import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Breadcrumbs } from "@astryxdesign/core/Breadcrumbs";
import { Icon } from "@astryxdesign/core/Icon";
import { ArrowLeft, LineChart } from "lucide-react";
import { Page, Top, Note, Stat, StatRow, Panel, useNarrow } from "./kit";
import { fmtVnd, fmtNum, pct } from "./data";

const DAYS = [["17/11", 6.2], ["18/11", 7.8], ["19/11", 5.1], ["20/11", 9.4], ["21/11", 8.2], ["22/11", 12.6], ["23/11", 14.1], ["24/11", 7.0], ["25/11", 6.6], ["26/11", 8.9], ["27/11", 7.5], ["28/11", 10.3], ["29/11", 13.2], ["30/11", 4.7]] as [string, number][];

export default function Analysis({ state = "ok", noCost = false }: { state?: "ok" | "empty"; noCost?: boolean }) {
  const narrow = useNarrow();
  const [range, setRange] = useState("14");
  return (
    <Page active="/products" padding={narrow ? 4 : 6}>
      <Top note={<Note kind="MỚI" base="/products (trang con của một hàng)" change="phân tích doanh thu, số lượng, lãi gộp, hao hụt, kênh bán, khách sỉ mua nhiều, giá vốn theo lô/NCC" />}
        title="Phân tích · Táo Envy NZ" subtitle="SP000001 · Táo – Lê · New Zealand"
        actions={<><Button label="Quay lại danh sách" icon={<Icon icon={ArrowLeft} />} /><SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange}><SegmentedControlItem value="7" label="7 ngày" /><SegmentedControlItem value="14" label="14 ngày" /><SegmentedControlItem value="30" label="30 ngày" /></SegmentedControl></>} />
      {state === "empty" ? <EmptyState title="Chưa có giao dịch trong kỳ" description="Chọn khoảng thời gian dài hơn hoặc kiểm tra hàng đã bán chưa." icon={<Icon icon={LineChart} size="lg" />} actions={<Button label="Xem 30 ngày" />} /> : (<>
        <StatRow>
          <Stat label="Doanh thu" value={fmtVnd(21640000)} hint="+8,4% so với kỳ trước" />
          <Stat label="Số lượng bán" value="141,060 kg" />
          {!noCost ? <Stat label="Giá vốn" value={fmtVnd(13954000)} /> : null}
          {!noCost ? <Stat label="Lãi gộp" value={fmtVnd(7686000)} hint={`biên ${pct(35.5)}`} tone="success" /> : null}
          <Stat label="Hao hụt" value="3,250 kg" hint="2,3% lượng nhập" tone="warning" />
        </StatRow>
        {noCost ? <Text type="supporting">Giá vốn và lãi gộp được ẩn vì tài khoản chưa có quyền xem giá vốn.</Text> : null}
        <Grid columns={{ minWidth: 420 }} gap={4}>
          <Panel title="Số lượng bán theo ngày (kg)">
            <VStack gap={1}>
              {DAYS.slice(-Number(range === "7" ? 7 : 14)).map(([d, v]) => <ProgressBar key={d} label={d} value={v} max={15} hasValueLabel formatValueLabel={(x) => x.toLocaleString("vi-VN") + " kg"} />)}
            </VStack>
          </Panel>
          <VStack gap={4}>
            <Panel title="So sánh kênh bán">
              <Table<{ id: string; k: string; q: number; r: number }> idKey="id" density="compact" data={[{ id: "1", k: "POS bán lẻ", q: 62400, r: 9610000 }, { id: "2", k: "Online", q: 18260, r: 2890000 }, { id: "3", k: "Bán sỉ", q: 60400, r: 9140000 }]}
                columns={[{ key: "k", header: "Kênh", width: proportional(2, { minWidth: 110 }) }, { key: "q", header: "Số lượng", align: "end", width: pixel(100), renderCell: (r) => fmtNum(r.q) + " kg" }, { key: "r", header: "Doanh thu", align: "end", width: pixel(120), renderCell: (r) => fmtVnd(r.r) }]} />
            </Panel>
            <Panel title="Khách sỉ mua nhiều">
              <Table<{ id: string; k: string; q: number }> idKey="id" density="compact" data={[{ id: "1", k: "KH-0007 · công ty mẹ (4 chi nhánh)", q: 36000 }, { id: "2", k: "KH-0012", q: 14200 }, { id: "3", k: "KH-0019", q: 10200 }]}
                columns={[{ key: "k", header: "Khách", width: proportional(3, { minWidth: 180 }) }, { key: "q", header: "Số lượng", align: "end", width: pixel(110), renderCell: (r) => fmtNum(r.q) + " kg" }]} />
            </Panel>
          </VStack>
        </Grid>
        {!noCost ? (
          <Panel title="Giá vốn theo lô và nhà cung cấp">
            <Table<{ id: string; lot: string; ncc: string; qty: number; cost: number }> idKey="id" density="compact" data={[
              { id: "1", lot: "L240-TAO-01", ncc: "NCC Nhập khẩu An Phú", qty: 4200, cost: 97800 }, { id: "2", lot: "L244-TAO-02", ncc: "NCC Nhập khẩu An Phú", qty: 9800, cost: 99400 }, { id: "3", lot: "L247-TAO-03", ncc: "NPP Sơn Hà", qty: 4500, cost: 99100 }]}
              columns={[{ key: "lot", header: "Lô", width: pixel(140) }, { key: "ncc", header: "Nhà cung cấp", width: proportional(2, { minWidth: 170 }) }, { key: "qty", header: "Nhập", align: "end", width: pixel(100), renderCell: (r) => fmtNum(r.qty) }, { key: "cost", header: "Giá vốn lô", align: "end", width: pixel(110), renderCell: (r) => fmtVnd(r.cost) }]} />
          </Panel>) : null}
      </>)}
    </Page>
  );
}
