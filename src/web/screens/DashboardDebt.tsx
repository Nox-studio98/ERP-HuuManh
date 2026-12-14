import * as stylex from "@stylexjs/stylex";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Divider } from "@astryxdesign/core/Divider";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { money, num } from "../format";
import { navigate } from "../router";

export type Receivables = {
  total: number; overdue: number; debtors: number; overdueCustomers: number;
  top: { id: number; code: string; name: string; taxCode: string | null; balance: number; overdueAmount: number }[];
};
export type DebtAlerts = {
  count: number;
  items: { id: number; code: string; name: string; balance: number; overdueAmount: number; overdueDays: number; reasons: string[] }[];
};

const REASON: Record<string, string> = { overdue: "Quá hạn", over_days: "Nợ quá lâu" };
const moKhach = (id: number) => navigate(`/debts?customer=${id}`);

const st = stylex.create({
  minZero: { minWidth: 0 },
  errText: { color: colorVars["--color-text-red"] },
});

/** Thẻ "Công nợ phải thu" ở Tổng quan (chuẩn Astryx) — chỉ hiện khi API trả `receivables` (vai trò có debt.view). */
export function DebtCard({ r, alerts }: { r: Receivables; alerts?: DebtAlerts }) {
  const isPhone = useMediaQuery("(max-width: 640px)");
  const al = alerts?.items ?? [];
  const safeAmount = Math.max(0, r.total - r.overdue);
  const safePct = r.total > 0 ? Math.round((safeAmount / r.total) * 100) : 100;

  return (
    <Card padding={isPhone ? 3 : 4}>
      <VStack gap={4} xstyle={st.minZero}>
        <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
          <VStack gap={0.5} xstyle={st.minZero}>
            <Heading level={3}>Công nợ phải thu</Heading>
            <Text type="supporting" size="xsm">
              {r.debtors > 0 ? `${num(r.debtors)} khách còn nợ · ${num(r.overdueCustomers)} khách quá hạn` : "Chưa có công nợ phải thu"}
            </Text>
          </VStack>
          <Button label="Xem công nợ" variant="ghost" size="sm" onClick={() => navigate("/debts")} />
        </HStack>

        <Grid columns={{ minWidth: isPhone ? 140 : 180, max: 2 }} gap={3}>
          <Card variant="muted" padding={3}>
            <VStack gap={0.5}>
              <Text type="supporting" size="xsm">Tổng phải thu</Text>
              <Text type="large" weight="semibold" hasTabularNumbers>{money(r.total)}</Text>
              <Text type="supporting" size="xsm">{num(r.debtors)} khách còn nợ</Text>
            </VStack>
          </Card>
          <Card variant="muted" padding={3}>
            <VStack gap={0.5}>
              <Text type="supporting" size="xsm">Nợ quá hạn</Text>
              <Text type="large" weight="semibold" hasTabularNumbers xstyle={r.overdue > 0 ? st.errText : undefined}>{money(r.overdue)}</Text>
              <Text type="supporting" size="xsm">{num(r.overdueCustomers)} khách quá hạn</Text>
            </VStack>
          </Card>
        </Grid>

        {r.total > 0 ? (
          <VStack gap={1.5}>
            <HStack justify="between" vAlign="center" gap={2}>
              <Text size="sm" weight="medium">Tỉ lệ công nợ trong hạn an toàn</Text>
              <Text size="sm" weight="semibold" hasTabularNumbers>{safePct}%</Text>
            </HStack>
            <ProgressBar
              label="Tỉ lệ công nợ trong hạn an toàn"
              isLabelHidden
              value={safeAmount}
              max={Math.max(1, r.total)}
              variant={safePct >= 80 ? "success" : safePct >= 55 ? "warning" : "error"}
            />
            <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
              <Text type="supporting" size="xsm">Trong hạn: {money(safeAmount)}</Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>Quá hạn: {money(r.overdue)}</Text>
            </HStack>
          </VStack>
        ) : null}

        <Divider />

        <Grid columns={{ minWidth: isPhone ? 240 : 280, max: 2 }} gap={4}>
          <VStack gap={1.5} xstyle={st.minZero}>
            <Text weight="semibold" size="sm">Nợ nhiều nhất</Text>
            {r.top.length ? (
              <List density="compact" hasDividers edge="flush">
                {r.top.map((x) => (
                  <ListItem
                    key={x.id}
                    itemKey={x.id}
                    onClick={() => moKhach(x.id)}
                    label={x.name}
                    description={<Text type="supporting" size="xsm">{x.code}{x.taxCode ? ` · MST ${x.taxCode}` : ""}</Text>}
                    endContent={
                      <VStack gap={0}>
                        <Text hasTabularNumbers weight="semibold" justify="end" display="block">{money(x.balance)}</Text>
                        {x.overdueAmount ? <Text type="supporting" size="xsm" justify="end" display="block" xstyle={st.errText}>Quá hạn {money(x.overdueAmount)}</Text> : null}
                      </VStack>
                    }
                  />
                ))}
              </List>
            ) : <Text type="supporting" size="sm">Không khách nào còn nợ.</Text>}
          </VStack>

          {alerts ? (
            <VStack gap={1.5} xstyle={st.minZero}>
              <HStack gap={2} vAlign="center">
                <Text weight="semibold" size="sm">Cần theo dõi</Text>
                {alerts.count > 0 ? <Badge label={num(alerts.count)} variant="warning" /> : null}
              </HStack>
              {al.length ? (
                <List density="compact" hasDividers edge="flush">
                  {al.slice(0, 6).map((x) => (
                    <ListItem
                      key={x.id}
                      itemKey={x.id}
                      onClick={() => moKhach(x.id)}
                      label={x.name}
                      description={
                        <HStack gap={1} wrap="wrap">
                          {x.reasons.map((k) => (
                            <Badge key={k} variant="warning" label={k === "overdue" && x.overdueDays ? `${REASON[k]} ${x.overdueDays} ngày` : REASON[k] ?? k} />
                          ))}
                        </HStack>
                      }
                      endContent={<Text hasTabularNumbers weight="semibold" justify="end" display="block">{money(x.balance)}</Text>}
                    />
                  ))}
                </List>
              ) : <Text type="supporting" size="sm">Không khách nào quá hạn.</Text>}
            </VStack>
          ) : null}
        </Grid>
      </VStack>
    </Card>
  );
}
