// P1–P6: màn điện thoại (390 × 844) của PWA bán lẻ. Trên màn rộng hiện thành một cột điện thoại ở giữa.
import { useState } from "react";
import type { ReactNode } from "react";
import { ErpFrame } from "../../frame/ErpFrame";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader } from "@astryxdesign/core/Layout";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Item } from "@astryxdesign/core/Item";
import { Switch } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Popover } from "@astryxdesign/core/Popover";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { DropdownMenu, DropdownMenuItem, DropdownMenuDivider } from "@astryxdesign/core/DropdownMenu";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { ChevronLeft, ChevronDown, Copy, FileDown, MessageCircle, MoreVertical, Plus, Printer, ScanLine, Search, UserRound, Truck, Link2 } from "lucide-react";
import { Kv, Note, StateBar, StatusBadge } from "./kit";
import { canTra, gioHang, hoaDon, kg, khachMau, kmTuDong, lineTotal, menhGia, nhomHang, num, products, tienHang, vnd } from "./data";

function Phone({ active = "/pos", note, title, back, right, footer, children, sub }: { active?: string; note: ReactNode; title: ReactNode; back?: boolean; right?: ReactNode; footer?: ReactNode; children: ReactNode; sub?: ReactNode }) {
  return (
    <ErpFrame active={active}>
      <Layout
        header={
          <LayoutHeader hasDivider padding={3}>
            <HStack hAlign="center"><VStack gap={2} width="100%" maxWidth={420}>
              {note}
              <HStack hAlign="between" vAlign="center" gap={2}>
                <HStack gap={1} vAlign="center">{back ? <IconButton label="Quay lại" icon={<Icon icon={ChevronLeft} />} variant="ghost" /> : null}{typeof title === "string" ? <Heading level={3}>{title}</Heading> : title}</HStack>
                {right}
              </HStack>
              {sub}
            </VStack></HStack>
          </LayoutHeader>}
        content={<LayoutContent padding={3}><HStack hAlign="center"><VStack gap={3} width="100%" maxWidth={420}>{children}</VStack></HStack></LayoutContent>}
        footer={footer ? <LayoutFooter hasDivider padding={3}><HStack hAlign="center"><VStack gap={2} width="100%" maxWidth={420}>{footer}</VStack></HStack></LayoutFooter> : undefined}
      />
    </ErpFrame>
  );
}

// ---------- P1 Bán chọn nhiều ----------
export function P1() {
  const [nhom, setNhom] = useState("Tất cả");
  const [multi, setMulti] = useState(true);
  const [sel, setSel] = useState<Record<string, number>>({ p1: 2, p3: 1, p4: 1 });
  const list = products.filter((p) => nhom === "Tất cả" || p.nhom === nhom);
  const n = Object.values(sel).reduce((s, v) => s + v, 0);
  return (
    <Phone note={<Note route="/pos (PWA, điện thoại)" change="MỚI: bán chọn nhiều — lưới + công tắc Chọn nhiều + chip nhóm, thanh dưới “Xong (N)” → giỏ" />} title="Bán hàng"
      right={<HStack gap={1}><IconButton label="Quét mã" icon={<Icon icon={ScanLine} />} variant="ghost" /><IconButton label="Giỏ" icon={<Icon icon={UserRound} />} variant="ghost" /></HStack>}
      sub={<VStack gap={2}>
        <TextInput label="Tìm hàng" isLabelHidden value="" onChange={() => {}} startIcon={<Icon icon={Search} />} placeholder="Tìm hàng, quét mã…" />
        <TabList value={nhom} onChange={setNhom} size="sm">{nhomHang.map((g) => <Tab key={g} value={g} label={g} />)}</TabList>
        <Switch label="Chọn nhiều" size="sm" value={multi} onChange={setMulti} />
      </VStack>}
      footer={<HStack gap={3} vAlign="center" hAlign="between"><VStack gap={0}><Text type="supporting" color="secondary">Tạm tính · {n} mặt hàng</Text><Text type="large" weight="semibold" hasTabularNumbers>{vnd(tienHang)}</Text></VStack><Button label={`Xong (${Object.keys(sel).length})`} variant="primary" size="lg" /></HStack>}>
      <Grid columns={2} gap={2}>
        {list.map((p) => {
          const q = sel[p.id] ?? 0;
          const het = p.ton <= 0;
          return (
            <SelectableCard key={p.id} label={p.ten} isSelected={q > 0} onChange={(v) => setSel((s) => { const x = { ...s }; if (v) x[p.id] = 1; else delete x[p.id]; return x; })} isDisabled={het} padding={3} variant={q > 0 ? "green" : "default"}>
              <VStack gap={1}>
                <HStack hAlign="between" vAlign="center"><Avatar name={p.ten} shape="rounded" size={36} tooltip={false} />{het ? <Badge variant="error" label="Hết" /> : q > 0 ? <Badge variant="success" label={`${q} kg`} /> : p.hsd <= 2 ? <Badge variant="warning" label={`${p.hsd} ngày`} /> : null}</HStack>
                <Text weight="medium" maxLines={2}>{p.ten}</Text>
                <Text weight="semibold" color="accent" hasTabularNumbers>{num(p.gia)} ₫/{p.ban}</Text>
                <Text type="supporting" color="secondary">Tồn {kg(p.ton)}</Text>
              </VStack>
            </SelectableCard>
          );
        })}
      </Grid>
    </Phone>
  );
}

// ---------- P2 Giỏ / chi tiết hoá đơn đang lập ----------
export function P2() {
  const [rong, setRong] = useState("ok");
  const [edit, setEdit] = useState(false);
  const empty = rong === "rong";
  return (
    <Phone note={<Note route="/pos (giỏ trên điện thoại)" change="MỚI: giỏ — khách chạm để đổi, dòng chạm để sửa SL/giá/ghi chú, nút Thanh toán dính đáy" />} title="HD000124" back
      right={<Selector label="Trạng thái màn" isLabelHidden size="sm" value={rong} onChange={(v) => v && setRong(v)} options={[{ value: "ok", label: "Có hàng" }, { value: "rong", label: "Giỏ rỗng" }]} width={130} />}
      footer={<><HStack hAlign="between"><Text color="secondary">Khách cần trả</Text><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(empty ? 0 : canTra)}</Text></HStack><Button label="Thanh toán" variant="primary" size="lg" width="100%" isDisabled={empty} /></>}>
      <Card variant="muted" padding={2}>
        <Item label={empty ? "Khách lẻ" : "Chị Hương · 0912 345 678"} description={empty ? "Chạm để chọn khách" : `${khachMau.ma} · ${khachMau.diem} điểm · nợ 0 ₫`} startContent={<Avatar name="Chị Hương" size="md" />} endContent={<Icon icon={ChevronDown} />} onClick={() => {}} />
      </Card>
      {empty ? <Text color="secondary">Chưa có hàng. Quay lại danh sách và chọn hàng để thêm.</Text> : (
        <VStack gap={0}>
          {gioHang.map((l) => (
            <Item key={l.ma} label={l.ten} description={`${kg(l.sl)} kg × ${num(l.gia)}${l.giamPct ? ` · giảm ${l.giamPct}%` : ""} · Lô ${l.lo}`} endContent={<Text weight="semibold" hasTabularNumbers>{num(lineTotal(l))}</Text>} onClick={() => setEdit(true)} />
          ))}
        </VStack>
      )}
      <Divider />
      <Kv k="Tổng tiền hàng" v={vnd(empty ? 0 : tienHang)} />
      <Kv k="Khuyến mãi tự động" v={vnd(empty ? 0 : -kmTuDong)} />
      <Button label="Thêm hàng" icon={<Icon icon={Plus} />} width="100%" />
      <BottomSheet isOpen={edit} onOpenChange={setEdit} label="Sửa dòng hàng" height="hug">
        <VStack gap={3}>
          <Heading level={3}>Cam Mỹ</Heading>
          <Grid columns={2} gap={3}>
            <NumberInput label="Số lượng (kg)" value={2} onChange={() => {}} formatValue={kg} step={0.05} />
            <NumberInput label="Đơn giá (₫/kg)" value={86000} onChange={() => {}} formatValue={num} />
          </Grid>
          <HStack gap={2} vAlign="end"><NumberInput label="Giảm giá" value={10} onChange={() => {}} units="%" width={140} /><SegmentedControl label="Đơn vị" value="p" onChange={() => {}}><SegmentedControlItem value="d" label="₫" /><SegmentedControlItem value="p" label="%" /></SegmentedControl></HStack>
          <TextInput label="Ghi chú dòng" value="" onChange={() => {}} placeholder="vd chọn quả chín" />
          <HStack gap={2}><Button label="Xoá dòng" variant="destructive" width="100%" /><Button label="Xong" variant="primary" width="100%" onClick={() => setEdit(false)} /></HStack>
        </VStack>
      </BottomSheet>
    </Phone>
  );
}

// ---------- P3 Thanh toán ----------
export function P3() {
  const [giao, setGiao] = useState(false);
  const [pt, setPt] = useState("tm");
  const [dua, setDua] = useState(700000);
  const thua = Math.max(0, dua - canTra);
  return (
    <Phone note={<Note route="/pos (thanh toán trên điện thoại)" change="MỚI: một cột — giảm giá, khách đưa + mệnh giá nhanh, phương thức dạng chip, bật Giao hàng để mở form người nhận" />} title="Thanh toán" back
      footer={<Button label={giao ? "Tạo đơn giao hàng" : "Hoàn thành"} variant="primary" size="lg" width="100%" icon={giao ? <Icon icon={Truck} /> : undefined} />}>
      <Card variant="muted" padding={3}><VStack gap={2}>
        <Kv k="Tổng tiền hàng" v={vnd(tienHang)} /><Kv k="Khuyến mãi" v={vnd(-kmTuDong)} />
        <Divider />
        <HStack hAlign="between" vAlign="center"><Text type="label">Khách cần trả</Text><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(canTra)}</Text></HStack>
      </VStack></Card>
      <HStack gap={2} vAlign="end"><NumberInput label="Giảm giá cả đơn" value={0} onChange={() => {}} units="₫" formatValue={num} width={220} /><SegmentedControl label="Đơn vị giảm" value="d" onChange={() => {}}><SegmentedControlItem value="d" label="₫" /><SegmentedControlItem value="p" label="%" /></SegmentedControl></HStack>
      <ToggleButtonGroup label="Phương thức" type="single" value={pt} onChange={(v) => typeof v === "string" && setPt(v)} size="md">
        <ToggleButton value="tm" label="Tiền mặt" /><ToggleButton value="qr" label="QR" /><ToggleButton value="the" label="Thẻ" /><ToggleButton value="no" label="Ghi nợ" />
      </ToggleButtonGroup>
      <NumberInput label="Khách đưa" value={dua} onChange={setDua} units="₫" formatValue={num} size="lg" />
      <HStack gap={2} wrap="wrap"><Button label="Vừa đủ" size="sm" onClick={() => setDua(canTra)} />{[700000, 800000, 1000000].map((v) => <Button key={v} label={num(v)} size="sm" onClick={() => setDua(v)} />)}</HStack>
      <Kv k="Tiền thừa trả khách" v={<Text type="large" weight="semibold" color="accent" hasTabularNumbers>{vnd(thua)}</Text>} />
      <Divider />
      <Switch label="Giao hàng" description="Mở form người nhận, khung giờ, COD" value={giao} onChange={setGiao} />
      {giao ? (
        <VStack gap={3}>
          <TextInput label="Người nhận" value="Chị Hương" onChange={() => {}} />
          <TextInput label="Số điện thoại" value="0912 345 678" onChange={() => {}} inputMode="tel" />
          <TextInput label="Địa chỉ" value="Số 25 Hàng Bài, Hoàn Kiếm" onChange={() => {}} description="Gợi ý từ sổ địa chỉ" />
          <Selector label="Khung giờ" value="k3" onChange={() => {}} options={[{ value: "k1", label: "10:00–12:00 · còn 3 chỗ" }, { value: "k3", label: "16:00–18:00 · còn 2 chỗ" }]} />
          <Kv k="Phí giao" v={vnd(30000)} /><Kv strong k="Thu hộ COD" v={vnd(canTra + 30000 - 200000)} />
        </VStack>
      ) : null}
    </Phone>
  );
}

// ---------- P4 Danh sách hoá đơn ----------
export function P4() {
  const [sort, setSort] = useState("moi");
  const [show, setShow] = useState(["tong", "khach"]);
  const [tt, setTt] = useState("all");
  const list = sort === "moi" ? hoaDon : [...hoaDon].reverse();
  const chip = (label: string) => <Button label={label} size="sm" variant="secondary" endContent={<Icon icon={ChevronDown} size="sm" />} />;
  return (
    <Phone active="/orders" note={<Note route="/orders (điện thoại)" change="MỚI: thanh tìm (quét mã), chip lọc, sắp xếp Mới nhất/Cũ nhất, dòng tổng chạm để chọn thông tin hiển thị, nút + tạo mới" />} title="Hoá đơn"
      right={<IconButton label="Quét mã" icon={<Icon icon={ScanLine} />} variant="ghost" />}
      sub={<VStack gap={2}>
        <TextInput label="Tìm hoá đơn" isLabelHidden value="" onChange={() => {}} startIcon={<Icon icon={Search} />} placeholder="Mã hoá đơn, khách, SĐT…" />
        <HStack gap={2} wrap="wrap">{chip("Hôm nay")}{chip("Trạng thái")}{chip("Kênh")}{chip("Người bán")}</HStack>
        <TabList value={tt} onChange={setTt} size="sm"><Tab value="all" label="Tất cả" /><Tab value="no" label="Còn nợ" endContent={<Badge variant="warning" label="1" />} /><Tab value="giao" label="Đang giao" /><Tab value="huy" label="Đã huỷ" /></TabList>
      </VStack>}
      footer={<HStack hAlign="end"><IconButton label="Tạo hoá đơn mới" icon={<Icon icon={Plus} />} variant="primary" size="lg" elevation="med" /></HStack>}>
      <VStack gap={2}>
        <Popover placement="below" width={260} content={<CheckboxList label="Thông tin hiển thị" density="compact" value={show} onChange={setShow}><CheckboxListItem value="tong" label="Tổng tiền hàng" /><CheckboxListItem value="khach" label="Khách hàng" /><CheckboxListItem value="ban" label="Người bán" /><CheckboxListItem value="kenh" label="Kênh bán" /><CheckboxListItem value="no" label="Còn nợ" /></CheckboxList>}>
          <Button label={`Tổng tiền hàng ${vnd(hoaDon.reduce((s, h) => s + h.tienHang, 0))}`} variant="ghost" size="sm" endContent={<Icon icon={ChevronDown} size="sm" />} />
        </Popover>
        <SegmentedControl label="Sắp xếp" size="sm" layout="fill" value={sort} onChange={setSort}><SegmentedControlItem value="moi" label="Mới nhất" /><SegmentedControlItem value="cu" label="Cũ nhất" /></SegmentedControl>
      </VStack>
      <VStack gap={0}>
        {list.filter((h) => tt === "all" || (tt === "no" && h.canTra > h.daTra) || (tt === "giao" && h.tt === "Đang giao") || (tt === "huy" && h.tt === "Đã huỷ")).map((h) => (
          <Item key={h.ma} label={<HStack gap={2} vAlign="center"><Text weight="semibold">{h.ma}</Text><StatusBadge label={h.tt} /></HStack>}
            description={`${h.gio.slice(0, 16)}${show.includes("khach") ? " · " + h.khach : ""}${show.includes("ban") ? " · " + h.nguoiBan : ""}${show.includes("kenh") ? " · " + h.kenh : ""}`}
            endContent={<VStack gap={0} align="end"><Text weight="semibold" hasTabularNumbers>{num(h.canTra)}</Text>{show.includes("no") && h.canTra > h.daTra ? <Text type="supporting" color="accent">nợ {num(h.canTra - h.daTra)}</Text> : null}</VStack>} onClick={() => {}} />
        ))}
      </VStack>
    </Phone>
  );
}

// ---------- P5 Chi tiết hoá đơn + chia sẻ ----------
export function P5() {
  const [share, setShare] = useState(true);
  const inv = hoaDon[0];
  return (
    <Phone active="/orders" note={<Note route="/orders/:id (điện thoại)" change="MỚI: menu ⋯ (Trả hàng, In, Chia sẻ, Huỷ, Điều chỉnh, Tạo QR) + bottom sheet chia sẻ Zalo" />}
      title={<HStack gap={2} vAlign="center"><IconButton label="Quay lại" icon={<Icon icon={ChevronLeft} />} variant="ghost" /><Heading level={3}>{inv.ma}</Heading><StatusBadge label={inv.tt} /></HStack>}
      right={<DropdownMenu button={{ label: "Thao tác", variant: "ghost", isIconOnly: true, icon: <Icon icon={MoreVertical} /> }} hasChevron={false} alignment="end">
        <DropdownMenuItem label="Trả hàng" /><DropdownMenuItem label="In" /><DropdownMenuItem label="Chia sẻ" onClick={() => setShare(true)} /><DropdownMenuItem label="Điều chỉnh" /><DropdownMenuItem label="Tạo QR" isDisabled /><DropdownMenuDivider /><DropdownMenuItem label="Huỷ hoá đơn" variant="destructive" />
      </DropdownMenu>}
      footer={<HStack gap={2}><Button label="In" icon={<Icon icon={Printer} />} width="100%" /><Button label="Chia sẻ Zalo" variant="primary" icon={<Icon icon={MessageCircle} />} width="100%" onClick={() => setShare(true)} /></HStack>}>
      <Card variant="muted" padding={3}><VStack gap={1}>
        <Text weight="semibold">{inv.khach}</Text>
        <Text type="supporting" color="secondary">{inv.gio} · Ca sáng 30/11 · Người bán {inv.nguoiBan}</Text>
      </VStack></Card>
      <VStack gap={0}>
        {gioHang.map((l) => <Item key={l.ma} label={l.ten} description={`${kg(l.sl)} kg × ${num(l.gia)}${l.giamPct ? ` · giảm ${l.giamPct}%` : ""}`} endContent={<Text weight="semibold" hasTabularNumbers>{num(lineTotal(l))}</Text>} />)}
      </VStack>
      <Divider />
      <Kv k="Tổng tiền hàng" v={vnd(tienHang)} /><Kv k="Khuyến mãi" v={vnd(-kmTuDong)} /><Kv strong k="Khách cần trả" v={vnd(canTra)} /><Kv k="Đã trả (tiền mặt)" v={vnd(canTra)} /><Kv k="Còn nợ" v={vnd(0)} />
      <BottomSheet isOpen={share} onOpenChange={setShare} label="Chia sẻ hoá đơn" height="hug">
        <VStack gap={1}>
          <Heading level={3}>Chia sẻ {inv.ma}</Heading>
          <Item label="Gửi qua Zalo" description="0912 345 678 · Chị Hương" startContent={<Icon icon={MessageCircle} />} onClick={() => {}} />
          <Item label="Sao chép liên kết hoá đơn" description="Xem được 30 ngày" startContent={<Icon icon={Link2} />} onClick={() => {}} />
          <Item label="Tải PDF" startContent={<Icon icon={FileDown} />} onClick={() => {}} />
          <Item label="Sao chép nội dung" startContent={<Icon icon={Copy} />} onClick={() => {}} />
          <Item label="In hoá đơn" description="Máy in 80 mm (Bluetooth)" startContent={<Icon icon={Printer} />} onClick={() => {}} />
        </VStack>
      </BottomSheet>
    </Phone>
  );
}

// ---------- P6 Mở / đóng ca ----------
export function P6() {
  const [mode, setMode] = useState("dong");
  const [st, setSt] = useState("lech");
  const c = st === "khop" ? [6, 8, 14, 12, 1, 1, 1, 0, 0] : [6, 8, 14, 12, 0, 0, 1, 0, 0];
  const cm = [2, 3, 4, 2, 1, 3, 0, 0, 0];
  const cc = mode === "mo" ? cm : c;
  const tong = cc.reduce((s, n, i) => s + n * menhGia[i], 0);
  const duKien = 6635000;
  const lech = tong - duKien;
  return (
    <Phone note={<Note route="/pos · /shift-close (điện thoại)" change="SỬA: một cột; đếm tiền theo mệnh giá bằng stepper, chênh lệch hiện ngay" />} title="Ca sáng 30/11" back
      sub={<VStack gap={2}><SegmentedControl label="Mở hay đóng ca" layout="fill" value={mode} onChange={setMode}><SegmentedControlItem value="mo" label="Mở ca" /><SegmentedControlItem value="dong" label="Đóng ca" /></SegmentedControl>{mode === "dong" ? <StateBar value={st} onChange={setSt} options={[{ v: "lech", label: "Lệch nhẹ" }, { v: "khop", label: "Khớp" }]} /> : null}</VStack>}
      footer={<><HStack hAlign="between" vAlign="center"><Text color="secondary">{mode === "mo" ? "Tiền đầu ca" : "Đếm thực tế"}</Text><Text type="display-3" weight="bold" color="accent" hasTabularNumbers>{vnd(tong)}</Text></HStack><Button label={mode === "mo" ? "Mở ca" : "Chốt ca & đóng két"} variant="primary" size="lg" width="100%" /></>}>
      {mode === "dong" ? (
        <Card variant="muted" padding={3}><VStack gap={2}>
          <Kv k="Két dự kiến" v={vnd(duKien)} />
          <Kv k="Chênh lệch" v={<HStack gap={2} vAlign="center"><Badge variant={lech === 0 ? "success" : "warning"} label={lech === 0 ? "Khớp" : "Thiếu"} /><Text weight="semibold" hasTabularNumbers>{vnd(lech)}</Text></HStack>} />
          <Text type="supporting" color="secondary">Đầu ca 2.150.000 + bán tiền mặt 4.320.000 + thu 500.000 − chi 120.000 − hoàn 215.000.</Text>
        </VStack></Card>
      ) : <Banner status="info" title="Khớp két ca trước" description="Minh giữ lại 2.150.000 ₫ lúc đóng ca tối 29/11." container="card" />}
      <Text type="label">Đếm tiền theo mệnh giá</Text>
      <VStack gap={0}>
        {menhGia.map((m, i) => (
          <Item key={m} label={`${num(m)} ₫`} description={`= ${num(cc[i] * m)} ₫`} endContent={<NumberInput label={`Số tờ ${num(m)}`} isLabelHidden value={cc[i]} onChange={() => {}} min={0} isIntegerOnly hasNumberSteppers width={150} />} />
        ))}
      </VStack>
      {mode === "dong" && lech !== 0 ? <TextInput label="Lý do chênh lệch *" value="Trả nhầm tiền thừa 30.000 ₫" onChange={() => {}} /> : null}
    </Phone>
  );
}
