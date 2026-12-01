// Bảng dòng hàng dùng chung (xem / sửa) cho chi tiết đơn, tạo đơn, trả hàng.
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { kg, tinhDong, tongDon, vnd, type Dong } from "./data";
import { Tien, useNhoGon } from "./kit";

type R = Record<string, unknown> & { i: number; d: Dong; t: ReturnType<typeof tinhDong> };
const LO: Record<string, string> = { "TAO-ENVY": "L1124-A · HSD 09/12", "CAM-MY": "L1126-B · HSD 12/12", "XOAI-HL": "L1129-A · HSD 04/12", "CHERRY-MY": "L1128-C · HSD 06/12", "MANG-CUT": "L1127-A · HSD 03/12", "NUOC-CAM": "L1101-N · HSD 01/03", "SR-RI6": "L1129-B · HSD 05/12" };

export function BangHang({ lines, giaoThuc = false }: { lines: Dong[]; giaoThuc?: boolean }) {
  const nho = useNhoGon();
  const rows: R[] = lines.map((d, i) => ({ i: i + 1, d, t: tinhDong(d) }));
  const so = tongDon(lines);
  const cols: TableColumn<R>[] = [
    { key: "i", header: "#", width: pixel(40) },
    { key: "ten", header: "Hàng", width: proportional(3, { minWidth: 180 }), renderCell: (r) => <VStack gap={0}><Text>{r.t.h.ten}</Text><Text type="supporting" size="xsm">{r.t.h.ma}</Text></VStack> },
    { key: "sl", header: giaoThuc ? "Đặt → giao" : "Số lượng", align: "end", width: pixel(130), renderCell: (r) => <Tien v={r.t.h.dvt === "kg" ? (giaoThuc && r.d.slGiao ? `${kg(r.d.sl)} → ${kg(r.d.slGiao)}` : `${kg(r.d.sl)} kg`) : `${r.d.sl / 1000} chai`} /> },
    { key: "gia", header: "Đơn giá", align: "end", width: pixel(100), renderCell: (r) => <Tien v={vnd(r.t.gia)} /> },
    { key: "thue", header: "Thuế", align: "end", width: pixel(64), renderCell: (r) => <Tien v={`${r.t.thue}%`} /> },
    { key: "tt", header: "Thành tiền", align: "end", width: pixel(112), renderCell: (r) => <Tien v={vnd(r.t.tien)} /> },
    { key: "tg", header: "Tiền thuế", align: "end", width: pixel(100), renderCell: (r) => <Tien v={vnd(r.t.tienThue)} /> },
    { key: "lo", header: "Lô giữ (FEFO)", width: pixel(150), renderCell: (r) => <Text size="xsm" type="supporting">{LO[r.d.ma]}</Text> },
  ];
  const thueGom = [5, 8].map((m) => ({ m, tien: lines.filter((d) => tinhDong(d).thue === m).reduce((a, d) => a + tinhDong(d).tienThue, 0) })).filter((x) => x.tien > 0);
  return (
    <VStack gap={3}>
      {nho ? (
        <VStack gap={2}>
          {rows.map((r) => (
            <Card key={r.i} padding={3}>
              <VStack gap={1}>
                <HStack justify="between"><Text weight="semibold">{r.t.h.ten}</Text><Text hasTabularNumbers weight="semibold">{vnd(r.t.tong)}</Text></HStack>
                <Text type="supporting" size="xsm">{r.t.h.dvt === "kg" ? kg(r.d.sl) + " kg" : r.d.sl / 1000 + " chai"} × {vnd(r.t.gia)} · thuế {r.t.thue}% ({vnd(r.t.tienThue)})</Text>
                <Text type="supporting" size="xsm">Lô {LO[r.d.ma]}</Text>
              </VStack>
            </Card>
          ))}
        </VStack>
      ) : <Table<R> data={rows} columns={cols} idKey="i" density="compact" dividers="rows" />}
      <HStack justify="end">
        <VStack gap={1} width={nho ? "100%" : 340}>
          <HStack justify="between"><Text type="supporting">Tiền hàng</Text><Text hasTabularNumbers>{vnd(so.tien)}</Text></HStack>
          {thueGom.map((x) => <HStack key={x.m} justify="between"><Text type="supporting">Thuế GTGT {x.m}%</Text><Text hasTabularNumbers>{vnd(x.tien)}</Text></HStack>)}
          <Text type="supporting" size="xsm">Thuế làm tròn từng dòng.</Text>
          <Divider />
          <HStack justify="between"><Text weight="semibold">Tổng cộng</Text><Text hasTabularNumbers weight="semibold" size="lg">{vnd(so.tong)}</Text></HStack>
        </VStack>
      </HStack>
    </VStack>
  );
}
export const GhiChu = ({ children }: { children: string }) => <Badge variant="neutral" label={children} />;
