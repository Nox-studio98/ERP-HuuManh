// M3: Cân ký — nhập khối lượng bằng bàn phím số, nút nhanh, trừ bì; áp vào dòng giỏ.
import { useEffect, useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Card } from "@astryxdesign/core/Card";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { Banner } from "@astryxdesign/core/Banner";
import { Delete } from "lucide-react";
import { money, NUM_LOCALE } from "../../format";
import { Dlg } from "./kit";
import { allowNegativeNow } from "../../store";

export type TareType = { id: number; name: string; tareMilli: number };
const kgText = (n: number) => n.toLocaleString(NUM_LOCALE, { minimumFractionDigits: 0, maximumFractionDigits: 3 });

export function WeighDialog({ name, unitPrice, stock, initial, tareId, tares, isOpen, setOpen, onApply }: {
  name: string; unitPrice: number; stock?: number; initial: number; tareId?: number; tares: TareType[] | null; isOpen: boolean; setOpen: (v: boolean) => void; onApply: (grossKg: number, tareId?: number) => void;
}) {
  const [txt, setTxt] = useState(""), [tid, setTid] = useState<string>(tareId ? String(tareId) : "");
  useEffect(() => { if (isOpen) { setTxt(initial ? String(initial).replace(".", ",") : ""); setTid(tareId ? String(tareId) : ""); } }, [isOpen]); // eslint-disable-line
  const gross = parseFloat(txt.replace(",", ".")) || 0;
  const tare = tares?.find((t) => String(t.id) === tid)?.tareMilli ?? 0;
  const net = Math.max(0, gross - tare / 1000);
  const press = (k: string) => setTxt((t) => {
    if (k === "⌫") return t.slice(0, -1);
    if (k === ",") return t.includes(",") ? t : (t || "0") + ",";
    const next = t + k;
    const dec = next.split(",")[1];
    return dec && dec.length > 3 ? t : next.replace(/^0(\d)/, "$1");
  });
  const pad = ["7", "8", "9", "4", "5", "6", "1", "2", "3", ",", "0", "⌫"];
  const over = stock != null && net > stock;
  return (
    <Dlg isOpen={isOpen} setOpen={setOpen} title="Cân ký" subtitle={`${name} · ${money(unitPrice)}/kg`} width={680}
      footer={<><Button label="Huỷ" onClick={() => setOpen(false)} /><Button label="Thêm vào giỏ (Enter)" variant="primary" isDisabled={net <= 0} onClick={() => { onApply(gross, tid ? Number(tid) : undefined); setOpen(false); }} /></>}>
      {over ? <Banner status="warning" title="Vượt tồn kho" description={allowNegativeNow() ? `Tồn chỉ còn ${kgText(stock!)} kg. Vẫn bán được: phần vượt sẽ ghi tồn âm và tự bù khi nhập hàng.` : `Tồn chỉ còn ${kgText(stock!)} kg. Hệ thống sẽ từ chối nếu không đủ lô.`} /> : null}
      <Grid columns={{ minWidth: 280, max: 2 }} gap={5}>
        <VStack gap={3}>
          <Card variant="muted" padding={4}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">Khối lượng cả bì (kg)</Text>
              <Heading level={1} type="display-1" hasCapsize={false} data-testid="weigh-gross">{txt || "0"}</Heading>
              <Text type="supporting" color="secondary">Trừ bì {kgText(tare / 1000)} kg → thực bán {kgText(net)} kg</Text>
            </VStack>
          </Card>
          <HStack gap={2} wrap="wrap">{[0.2, 0.5, 1, 2, 3].map((v) => <Button key={v} label={`${kgText(v)} kg`} size="sm" onClick={() => setTxt(String(v).replace(".", ","))} />)}</HStack>
          {tares && tares.length ? (
            <Selector label="Trừ bì" size="sm" value={tid} onChange={(v) => setTid(String(v ?? ""))} options={[{ value: "", label: "Không trừ bì" }, ...tares.map((t) => ({ value: String(t.id), label: `${t.name} (−${kgText(t.tareMilli / 1000)} kg)` }))]} />
          ) : null}
          <HStack hAlign="between" vAlign="center"><Text type="label">Thành tiền</Text><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{money(Math.round(net * unitPrice))}</Text></HStack>
        </VStack>
        <Grid columns={3} gap={2}>
          {pad.map((k) => <Button key={k} label={k} size="lg" isIconOnly={k === "⌫"} icon={k === "⌫" ? <Icon icon={Delete} /> : undefined} onClick={() => press(k)} />)}
        </Grid>
      </Grid>
    </Dlg>
  );
}
