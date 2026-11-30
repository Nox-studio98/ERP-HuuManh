import type { ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { Card } from "@astryxdesign/core/Card";
import { Table } from "@astryxdesign/core/Table";
import { DateInput } from "@astryxdesign/core/DateInput";
import { useMobile } from "./kit";

export interface Col<T> { key: string; header: string; align?: "start" | "end"; width?: number; renderCell: (r: T) => ReactNode }
export function ResponsiveTable<T extends { [k: string]: any }>({ data, idKey, columns, mobileRow, testId }: { data: T[]; idKey: string; columns: Col<T>[]; mobileRow: (r: T) => ReactNode; testId?: string }) {
  const mobile = useMobile();
  if (mobile) {
    return (
      <VStack gap={3} data-testid={testId}>
        {data.map((r) => <Card key={String(r[idKey])} padding={4}>{mobileRow(r)}</Card>)}
      </VStack>
    );
  }
  return (
    <Card padding={0} data-testid={testId}>
      <Table data={data as any} idKey={idKey} density="balanced" columns={columns as any} />
    </Card>
  );
}

/** Ô chọn ngày (YYYY-MM-DD). */
export function DateField({ label, value, onChange, min, max, isHiddenLabel }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; isHiddenLabel?: boolean }) {
  return <DateInput label={label} isLabelHidden={isHiddenLabel} value={(value || undefined) as any} min={min as any} max={max as any} onChange={(v) => onChange(v ?? "")} />;
}
