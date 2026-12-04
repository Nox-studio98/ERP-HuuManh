import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "../components/ui";
import { money, num } from "../format";
import { navigate } from "../router";

export type Receivables = {
  total: number; overdue: number; debtors: number; overdueCustomers: number; overLimit: number;
  top: { id: number; code: string; name: string; taxCode: string | null; balance: number; overdueAmount: number; creditLimit: number }[];
};
export type DebtAlerts = { count: number; items: { id: number; code: string; name: string; balance: number; overdueAmount: number; creditLimit: number; overdueDays: number; reasons: string[] }[] };

const REASON: Record<string, string> = { overdue: "Quá hạn", over_limit: "Vượt hạn mức", over_days: "Nợ quá lâu" };

function So({ nhan, gia, ghi }: { nhan: string; gia: string; ghi?: string }) {
  return (
    <VStack gap={0.5}>
      <Text type="supporting" size="xsm">{nhan}</Text>
      <Heading level={4}>{gia}</Heading>
      {ghi ? <Text type="supporting" size="xsm">{ghi}</Text> : null}
    </VStack>
  );
}

const moKhach = (id: number) => navigate(`/debts?customer=${id}`);

/** Thẻ "Công nợ phải thu" ở Tổng quan — chỉ hiện khi API trả `receivables` (vai trò có debt.view). */
export function DebtCard({ r, alerts }: { r: Receivables; alerts?: DebtAlerts }) {
  const al = alerts?.items ?? [];
  return (
    <Card title="Công nợ phải thu" actions={<Button label="Xem công nợ" variant="ghost" size="sm" onClick={() => navigate("/debts")} />}>
      <VStack gap={4}>
        <Grid columns={{ minWidth: 140, repeat: "fit" }} gap={3}>
          <So nhan="Tổng phải thu" gia={money(r.total)} ghi={`${num(r.debtors)} khách còn nợ`} />
          <So nhan="Quá hạn" gia={money(r.overdue)} ghi={`${num(r.overdueCustomers)} khách`} />
          <So nhan="Vượt hạn mức" gia={`${num(r.overLimit)} khách`} />
        </Grid>
        <Grid columns={{ minWidth: 300, max: 2 }} gap={4}>
          <VStack gap={1}>
            <Text weight="semibold">Nợ nhiều nhất</Text>
            {r.top.length ? (
              <List density="compact" hasDividers edge="flush">
                {r.top.map((x) => (
                  <ListItem key={x.id} itemKey={x.id} onClick={() => moKhach(x.id)} label={x.name}
                    description={<Text type="supporting" size="xsm">{x.code}{x.taxCode ? ` · MST ${x.taxCode}` : ""}</Text>}
                    endContent={<VStack gap={0}><Text hasTabularNumbers weight="semibold" justify="end" display="block">{money(x.balance)}</Text>{x.overdueAmount ? <Text type="supporting" size="xsm" justify="end" display="block">Quá hạn {money(x.overdueAmount)}</Text> : null}</VStack>} />
                ))}
              </List>
            ) : <Text type="supporting" size="sm">Không khách nào còn nợ.</Text>}
          </VStack>
          {alerts ? (
            <VStack gap={1}>
              <Text weight="semibold">Cần theo dõi ({num(alerts.count)})</Text>
              {al.length ? (
                <List density="compact" hasDividers edge="flush">
                  {al.slice(0, 6).map((x) => (
                    <ListItem key={x.id} itemKey={x.id} onClick={() => moKhach(x.id)} label={x.name}
                      description={<HStack gap={1} wrap="wrap">{x.reasons.map((k) => <Badge key={k} variant={k === "over_limit" ? "error" : "warning"} label={k === "overdue" && x.overdueDays ? `${REASON[k]} ${x.overdueDays} ngày` : REASON[k] ?? k} />)}</HStack>}
                      endContent={<Text hasTabularNumbers justify="end" display="block">{money(x.balance)}</Text>} />
                  ))}
                </List>
              ) : <Text type="supporting" size="sm">Không khách nào quá hạn hay vượt hạn mức.</Text>}
            </VStack>
          ) : null}
        </Grid>
      </VStack>
    </Card>
  );
}
