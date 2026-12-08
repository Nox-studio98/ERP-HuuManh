// Quản lý danh mục đơn vị tính: thêm, đổi tên, đánh dấu đơn vị cân, ngừng dùng (không xoá đơn vị đã dùng).
import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Badge } from "@astryxdesign/core/Badge";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { Icon } from "@astryxdesign/core/Icon";
import { Plus } from "lucide-react";
import { ApiError, patch } from "../../api";
import { toast } from "../../components/toast";
import { useCan } from "../../store";
import { useUnitCatalog, type UnitDef } from "../../units";
import { Modal } from "./kit";
import { NewUnitDialog } from "./ProductForm";

function UnitRow({ u, canEdit, onChanged }: { u: UnitDef; canEdit: boolean; onChanged: () => void }) {
  const [name, setName] = useState(u.name), [busy, setBusy] = useState(false);
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    try { await patch(`/units/${u.code}`, body, { silent: true }); onChanged(); }
    catch (e) { toast(e instanceof ApiError ? e.message : "Không lưu được", "error"); } finally { setBusy(false); }
  };
  return (
    <HStack gap={3} vAlign="end" wrap="wrap">
      <TextInput label={`Tên (mã: ${u.code})`} value={name} isDisabled={!canEdit} onChange={setName} onBlur={() => { if (name.trim() && name.trim() !== u.name) void save({ name: name.trim() }); else setName(u.name); }} />
      <Switch label="Đơn vị cân" value={u.isWeight} isDisabled={!canEdit || busy} onChange={(v: boolean) => void save({ isWeight: v })} />
      <Switch label="Đang dùng" value={u.active} isDisabled={!canEdit || busy} onChange={(v: boolean) => void save({ active: v })} />
      <Text type="supporting">{u.usedCount ? `${u.usedCount} chỗ đang dùng` : "chưa dùng"}</Text>
    </HStack>
  );
}

export function UnitsDialog({ onClose }: { onClose: () => void }) {
  const can = useCan();
  const cat = useUnitCatalog();
  const [adding, setAdding] = useState(false);
  return (
    <Modal onClose={onClose} width={720} title="Đơn vị tính" subtitle="Không xoá được đơn vị đã dùng — chỉ ngừng dùng để ẩn khỏi ô chọn."
      footer={<Button label="Đóng" onClick={onClose} />}
      footerStart={can("products.write") ? <Button label="Thêm đơn vị" icon={<Icon icon={Plus} />} onClick={() => setAdding(true)} /> : undefined}>
      {cat.units.length ? (
        <List hasDividers>
          {cat.units.map((u) => (
            <ListItem key={u.code} itemKey={u.code} label={<HStack gap={2} vAlign="center"><UnitRow u={u} canEdit={can("products.write")} onChanged={() => void cat.reload()} />{!u.active ? <Badge label="Ngừng dùng" /> : null}</HStack>} />
          ))}
        </List>
      ) : <EmptyState isCompact title="Chưa có đơn vị nào" description="Thêm đơn vị đầu tiên." />}
      {adding ? <NewUnitDialog onClose={() => setAdding(false)} onCreated={() => { setAdding(false); void cat.reload(); }} /> : null}
    </Modal>
  );
}
