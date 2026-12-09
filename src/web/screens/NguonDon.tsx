// Cài đặt → Nguồn đơn: danh mục nguồn khách đặt (Tại quầy, Website, Zalo, Facebook, Điện thoại…). Gán cho từng đơn ở orders.source_code.
import { useEffect, useState } from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import { Badge } from "@astryxdesign/core/Badge";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { ApiError, api, get, items, post } from "../api";
import { toast } from "../components/toast";
import { useCan } from "../store";
import { CHANNELS, NUM_LOCALE } from "../format";
import { useNarrow } from "./hh/kit";
import { ErrorBody, LoadingBody, Note, PageShell, Pick, StatusBadge } from "./giao-dich/kit";

export type OrderSource = { code: string; name: string; channel: string | null; isBuiltin: boolean; active: boolean; sort: number; orderCount: number };

export default function NguonDon() {
  const can = useCan();
  const canEdit = can("settings.manage");
  const narrow = useNarrow(); // điện thoại: danh sách dòng (chạm để sửa) thay cho bảng nhiều cột
  const [rows, setRows] = useState<OrderSource[] | null | false>(null);
  const [edit, setEdit] = useState<OrderSource | "new" | null>(null);
  const load = () => get("/order-sources", { all: "1" }, { silent: true }).then((r) => setRows(items<OrderSource>(r))).catch(() => setRows(false));
  useEffect(() => { void load(); }, []);
  const patch = async (code: string, body: Record<string, unknown>, msg: string) => {
    try { await api(`/order-sources/${code}`, { method: "PATCH", body }); toast(msg, "ok"); void load(); } catch { /* api đã báo lỗi */ }
  };
  /** Đổi chỗ với nguồn liền trên/dưới: hai lệnh PATCH sort. */
  const move = async (i: number, d: -1 | 1) => {
    if (!rows) return;
    const a = rows[i], b = rows[i + d];
    if (!a || !b) return;
    const sa = a.sort === b.sort ? b.sort + d : b.sort;
    try {
      await api(`/order-sources/${a.code}`, { method: "PATCH", body: { sort: sa } });
      await api(`/order-sources/${b.code}`, { method: "PATCH", body: { sort: a.sort } });
      void load();
    } catch { /* api đã báo lỗi */ }
  };
  return (
    <PageShell note="Nguồn khách đặt đơn: tại quầy, website, Zalo, Facebook, điện thoại… Màn Đơn hàng lọc và xuất Excel theo nguồn."
      actions={canEdit ? <Button label="Thêm nguồn" icon={<Icon icon={Plus} />} variant="primary" onClick={() => setEdit("new")} /> : undefined}>
      {rows === null ? <LoadingBody /> : rows === false ? <ErrorBody onRetry={() => { setRows(null); void load(); }} /> : (
        <VStack gap={3}>
          {!canEdit ? <Banner status="info" title="Chỉ xem" description="Chỉ chủ cửa hàng (quyền quản lý cài đặt) được thêm, đổi tên hoặc ẩn nguồn đơn." /> : null}
          {narrow ? (
            <List hasDividers>
              {rows.map((r, i) => (
                <ListItem key={r.code} itemKey={r.code} label={r.name} onClick={canEdit ? () => setEdit(r) : undefined}
                  description={<Text type="supporting" size="xsm" color="secondary">{`${r.channel ? CHANNELS[r.channel] ?? r.channel : "—"} · ${r.orderCount.toLocaleString(NUM_LOCALE)} đơn${r.isBuiltin ? " · hệ thống" : ""}`}</Text>}
                  endContent={<HStack gap={1} vAlign="center">
                    {!r.active ? <Badge variant="neutral" label="Đã ẩn" /> : null}
                    {canEdit ? <IconButton label={`Đưa ${r.name} lên`} icon={<Icon icon={ArrowUp} />} variant="ghost" size="sm" isDisabled={i === 0} onClick={() => void move(i, -1)} /> : null}
                  </HStack>} />
              ))}
            </List>
          ) : <Table<OrderSource> data={rows} idKey="code" density="balanced" dividers="rows" verticalAlign="middle" emptyState={<Note>Chưa có nguồn đơn nào.</Note>} columns={[
            { key: "n", header: "Nguồn đơn", width: proportional(2, { minWidth: 150 }), renderCell: (r) => <VStack gap={0}><Text weight="semibold">{r.name}</Text><Text type="supporting" size="xsm" color="secondary">{r.code}{r.isBuiltin ? " · nguồn hệ thống" : ""}</Text></VStack> },
            { key: "c", header: "Kênh xử lý", width: pixel(130), renderCell: (r) => <Text>{r.channel ? CHANNELS[r.channel] ?? r.channel : "—"}</Text> },
            { key: "o", header: "Số đơn", width: pixel(90), align: "end", renderCell: (r) => <Text hasTabularNumbers>{r.orderCount.toLocaleString(NUM_LOCALE)}</Text> },
            { key: "a", header: "Trạng thái", width: pixel(110), renderCell: (r) => <StatusBadge s={r.active ? "active" : "inactive"} label={r.active ? "Đang dùng" : "Đã ẩn"} /> },
            ...(canEdit ? [{ key: "x", header: "", width: pixel(150), renderCell: (r: OrderSource) => {
              const i = rows.indexOf(r);
              return (
                <HStack gap={1} justify="end">
                  <IconButton label={`Đưa ${r.name} lên`} icon={<Icon icon={ArrowUp} />} variant="ghost" size="sm" isDisabled={i === 0} onClick={() => void move(i, -1)} />
                  <IconButton label={`Đưa ${r.name} xuống`} icon={<Icon icon={ArrowDown} />} variant="ghost" size="sm" isDisabled={i === rows.length - 1} onClick={() => void move(i, 1)} />
                  <IconButton label={`Sửa ${r.name}`} icon={<Icon icon={Pencil} />} variant="ghost" size="sm" onClick={() => setEdit(r)} />
                </HStack>
              );
            } }] : []),
          ]} />}
          <Note>Nguồn đã có đơn không xoá được — ẩn đi để không hiện ở ô chọn nữa; đơn cũ vẫn giữ nguồn. Nguồn hệ thống (Tại quầy, Website, Đơn sỉ, Fresco…) được gán tự động nên chỉ đổi tên.</Note>
        </VStack>
      )}
      {edit ? <SourceDialog s={edit === "new" ? null : edit} onClose={(changed) => { setEdit(null); if (changed) void load(); }} onPatch={patch} /> : null}
    </PageShell>
  );
}

function SourceDialog({ s, onClose, onPatch }: { s: OrderSource | null; onClose: (changed: boolean) => void; onPatch: (code: string, body: Record<string, unknown>, msg: string) => Promise<void> }) {
  const [name, setName] = useState(s?.name ?? ""), [code, setCode] = useState(""), [channel, setChannel] = useState("social"), [active, setActive] = useState(s?.active ?? true);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      if (s) { await onPatch(s.code, { name: name.trim(), ...(s.isBuiltin ? {} : { active }) }, "Đã lưu nguồn đơn"); onClose(false); return; }
      await post("/order-sources", { name: name.trim(), channel, ...(code.trim() ? { code: code.trim() } : {}) }, { silent: true });
      toast("Đã thêm nguồn đơn", "ok"); onClose(true);
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Không lưu được"); } finally { setBusy(false); }
  };
  const close = (o: boolean) => { if (!o) onClose(false); };
  return (
    <Dialog isOpen onOpenChange={close} width={460} purpose="form">
      <DialogHeader title={s ? `Sửa nguồn "${s.name}"` : "Thêm nguồn đơn"} onOpenChange={close} />
      <VStack gap={3} padding={4}>
        {err ? <Banner status="error" title={err} /> : null}
        <TextInput label="Tên nguồn" value={name} onChange={setName} isRequired placeholder="vd: TikTok, Shopee, Khách quen gọi" />
        {s ? <Text type="supporting" color="secondary">{`Mã: ${s.code} (không đổi được)`}</Text> : (<>
          <TextInput label="Mã (không bắt buộc)" value={code} onChange={setCode} placeholder="Để trống: tự sinh từ tên" />
          <Pick label="Kênh xử lý" value={channel} onChange={(v) => setChannel(v || "social")} options={[{ value: "social", label: "Đơn online nhân viên tạo (Zalo, Facebook…)" }, { value: "pos", label: "Tại quầy" }, { value: "online", label: "Website" }, { value: "b2b", label: "Đơn sỉ" }]} />
        </>)}
        {s && !s.isBuiltin ? <Switch label="Đang dùng (hiện ở ô chọn nguồn)" value={active} onChange={setActive} size="sm" /> : null}
        <HStack gap={2} justify="end">
          <StackItem size="fill">{null}</StackItem>
          <Button label="Đóng" variant="secondary" onClick={() => onClose(false)} />
          <Button label="Lưu" variant="primary" isLoading={busy} isDisabled={name.trim().length < 1} onClick={() => void save()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
