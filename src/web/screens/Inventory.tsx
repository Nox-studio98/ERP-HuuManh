// Kho (M14–M18): cảnh báo, lô – HSD, chứng từ (kiểm kê, chuyển kho, huỷ hàng...), báo cáo hao hụt, truy vết lô. Dựng bằng Astryx.
import { useState } from "react";
import { Layout, LayoutHeader, LayoutContent } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Icon } from "@astryxdesign/core/Icon";
import { ClipboardCheck, ClipboardList, Plus, PackageCheck, Trash2, Truck } from "lucide-react";
import { useCan } from "../store";
import { useSearch, useSearchChange } from "../router";
import { ExpiryTab, WasteReport } from "./hh/InventoryExt";
import { Alerts, Trace } from "./hh/InvAlerts";
import { Docs } from "./hh/InvDocs";
import { DocEditor } from "./hh/InvDoc";
import { useNarrow } from "./hh/kit";
import ReceivePoSheet from "./giao-dich/NhanHangPo";

export { Obj } from "./legacy-obj";

type Tab = "alerts" | "expiry" | "docs" | "waste" | "trace";

export default function Inventory() {
  const can = useCan();
  const narrow = useNarrow();
  const sp = new URLSearchParams(useSearch());
  const [tab, setTab] = useState<Tab>(sp.get("trace") ? "trace" : sp.get("tab") === "expiry" ? "expiry" : "alerts");
  const [editor, setEditor] = useState<{ type?: string; id?: number } | null>(sp.get("doc") ? { type: sp.get("doc")! } : sp.get("open") ? { id: Number(sp.get("open")) } : null);
  // Link sâu khi màn đang mở (?trace=, ?tab=expiry, ?doc=, ?open=)
  useSearchChange((p, changed) => {
    if (changed("trace") && p.get("trace")) setTab("trace");
    else if (changed("tab") && p.get("tab") === "expiry") setTab("expiry");
    if (changed("doc") && p.get("doc")) setEditor({ type: p.get("doc")! });
    else if (changed("open") && p.get("open")) setEditor({ id: Number(p.get("open")) });
  });
  const [rev, setRev] = useState(0);
  const [recvPo, setRecvPo] = useState(false);
  const open = (type: string) => setEditor({ type });
  const menu = can("inventory.write") ? (
    <DropdownMenu button={{ label: "Lập phiếu", icon: <Icon icon={Plus} /> }} items={[
      { label: "Kiểm kê", icon: <Icon icon={ClipboardCheck} />, onClick: () => open("count") },
      { label: "Chuyển kho", icon: <Icon icon={Truck} />, onClick: () => open("transfer") },
      { label: "Huỷ hàng", icon: <Icon icon={Trash2} />, onClick: () => open("waste") },
      { label: "Xuất dùng nội bộ", icon: <Icon icon={ClipboardList} />, onClick: () => open("internal_use") },
    ]} />
  ) : null;
  return (
    <>
      <Layout height="fill" padding={0} header={
        <LayoutHeader hasDivider padding={0}>
          <VStack gap={3} padding={4} paddingBlockEnd={0}>
            <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
              <VStack gap={0.5}><Heading level={1}>Kho</Heading><Text type="supporting">Tồn kho, chứng từ nhập – xuất – kiểm kê và truy vết lô</Text></VStack>
              {can("inventory.write") ? (
                <HStack gap={2} wrap="wrap" vAlign="center">
                  <Button variant="primary" label="Nhập hàng" icon={<Icon icon={Plus} />} onClick={() => open("receipt")} />
                  {can("purchasing.write") ? <Button label="Nhận hàng theo PO" icon={narrow ? undefined : <Icon icon={PackageCheck} />} onClick={() => setRecvPo(true)} /> : null}
                  {menu}
                </HStack>
              ) : null}
            </HStack>
            <TabList value={tab} onChange={(v) => setTab(v as Tab)} overflow="scroll">
              <Tab value="alerts" label="Cảnh báo" /><Tab value="expiry" label="Lô – HSD" /><Tab value="docs" label="Chứng từ" /><Tab value="waste" label="Hao hụt" /><Tab value="trace" label="Truy vết lô" />
            </TabList>
          </VStack>
        </LayoutHeader>}>
        <LayoutContent padding={0}>
          <VStack gap={4} padding={4}>
            {tab === "alerts" ? <Alerts key={rev} onGoDocs={() => setTab("docs")} onWaste={() => open("waste")} /> : null}
            {tab === "docs" ? <Docs key={rev} onOpen={(id) => setEditor({ id })} onCreate={() => open("receipt")} onCopied={(id) => setEditor({ id })} /> : null}
            {tab === "expiry" ? <ExpiryTab key={rev} onOpenDoc={(id) => setEditor({ id })} /> : null}
            {tab === "waste" ? <WasteReport key={rev} /> : null}
            {tab === "trace" ? <Trace key={sp.get("trace") ?? ""} initial={sp.get("trace") ?? ""} /> : null}
          </VStack>
        </LayoutContent>
      </Layout>
      {recvPo ? <ReceivePoSheet onClose={() => { setRecvPo(false); setRev((r) => r + 1); }} /> : null}
      {editor ? <DocEditor key={editor.id ?? editor.type} {...editor} onClose={() => { setEditor(null); setRev((r) => r + 1); }} /> : null}
    </>
  );
}
