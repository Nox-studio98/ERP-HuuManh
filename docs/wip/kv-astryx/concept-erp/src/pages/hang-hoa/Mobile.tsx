// Bản điện thoại: chi tiết hàng toàn màn hình (M2), form sửa gập khối (M3), in tem từng bước (M8).
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Stepper, Step } from "@astryxdesign/core/Stepper";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Icon } from "@astryxdesign/core/Icon";
import { Banner } from "@astryxdesign/core/Banner";
import { ArrowLeft, Camera, Printer, Save } from "lucide-react";
import { ErpFrame } from "../../frame/ErpFrame";
import { PRODUCTS, fmtVnd } from "./data";
import { Note } from "./kit";
import { QuickBody } from "./QuickView";
import type { QTab } from "./QuickView";

export function MobileDetail({ tab = "info" }: { tab?: QTab }) {
  return (
    <ErpFrame active="/products">
      <VStack gap={0}>
        <HStack gap={2} vAlign="center" padding={3}><IconButton label="Quay lại" icon={<Icon icon={ArrowLeft} />} variant="ghost" /><Text weight="semibold">Hàng hoá</Text></HStack>
        <VStack paddingInline={4}><Note kind="MỚI" base="/products" change="chi tiết một hàng toàn màn hình, tab cuộn ngang" /></VStack>
        <QuickBody p={PRODUCTS[0]} tab={tab} />
      </VStack>
    </ErpFrame>
  );
}

export function MobileForm() {
  return (
    <ErpFrame active="/products" padding={4}>
      <VStack gap={4}>
        <Note base="/products (Sheet thêm/sửa)" change="các khối gập thành trang con, ảnh chụp bằng camera, Lưu cố định ở đáy" />
        <Heading level={2}>Sửa · SP000001</Heading>
        <Collapsible defaultIsOpen trigger={<Heading level={4}>Thông tin chung</Heading>}>
          <VStack gap={3} paddingBlockStart={3}>
            <TextInput label="Tên hàng (bắt buộc)" value="Táo Envy NZ" onChange={() => {}} />
            <TextInput label="SKU" value="SP000001" onChange={() => {}} />
            <Selector label="Nhóm hàng" hasClear value="Táo – Lê" onChange={() => {}} options={[{ value: "Táo – Lê", label: "Táo – Lê" }]} />
            <TextInput label="Mã vạch" value="2000001000007" onChange={() => {}} />
          </VStack>
        </Collapsible>
        <Divider />
        <Collapsible defaultIsOpen trigger={<Heading level={4}>Ảnh sản phẩm</Heading>}>
          <HStack gap={2} paddingBlockStart={3} vAlign="center"><Thumbnail label="Ảnh chính" alt="Ảnh chính" /><Thumbnail label="Ảnh phụ" alt="Ảnh phụ" /><Button label="Chụp ảnh" icon={<Icon icon={Camera} />} /></HStack>
        </Collapsible>
        <Divider />
        <Collapsible defaultIsOpen={false} trigger={<Heading level={4}>Tồn kho và hạn dùng</Heading>}>
          <VStack gap={3} paddingBlockStart={3}><NumberInput label="Tồn tối thiểu (kg)" value={10} onChange={() => {}} /><Switch label="Quản lý lô – HSD" value onChange={() => {}} /><Switch label="Bán theo cân" value onChange={() => {}} /></VStack>
        </Collapsible>
        <Divider />
        <Collapsible defaultIsOpen={false} trigger={<Heading level={4}>Đơn vị quy đổi</Heading>}><Text type="supporting">kg · khay 500 g = 0,500 kg</Text></Collapsible>
        <Banner status="info" title="Tồn đầu nhập qua phiếu nhập" container="section" collapsible={false} />
        <HStack gap={2}><Button label="Bỏ qua" width="40%" /><Button label="Lưu" variant="primary" icon={<Icon icon={Save} />} width="60%" /></HStack>
      </VStack>
    </ErpFrame>
  );
}

export function MobileLabel() {
  return (
    <ErpFrame active="/products" padding={4}>
      <VStack gap={4}>
        <Note kind="MỚI" base="/products" change="in tem đơn giản từng bước; tem lô in sau khi ghi sổ phiếu nhập, qua máy in di động" />
        <Stepper activeStep={1} label="In tem" density="compact"><Step step={0} label="Hàng" /><Step step={1} label="Loại tem" /><Step step={2} label="In" /></Stepper>
        <Card padding={4}><VStack gap={1}><Heading level={3}>Táo Envy NZ</Heading><Text type="supporting">12 tem · giá {fmtVnd(154000)}/kg</Text></VStack></Card>
        <SegmentedControl label="Loại tem" value="lot" onChange={() => {}} layout="fill"><SegmentedControlItem value="weigh" label="Cân" /><SegmentedControlItem value="product" label="Sản phẩm" /><SegmentedControlItem value="lot" label="Lô" /></SegmentedControl>
        <Card variant="muted" padding={3}><VStack gap={1}><Text type="supporting" size="xsm">Tem lô – HSD</Text><Text weight="bold">Táo Envy NZ</Text><Text>Lô L247-TAO-03 · Nhập 27/11/2026</Text><Text weight="bold">HSD 14/12/2026</Text></VStack></Card>
        <Selector label="Máy in" value="m" onChange={() => {}} hasClear options={[{ value: "m", label: "Máy in di động (Bluetooth)" }]} />
        <Button label="In 12 tem" variant="primary" size="lg" width="100%" icon={<Icon icon={Printer} />} />
      </VStack>
    </ErpFrame>
  );
}
