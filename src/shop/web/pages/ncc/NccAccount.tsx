import { useState, type FormEvent } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { Text, Heading } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Divider } from "@astryxdesign/core/Divider";
import { TextInput } from "@astryxdesign/core/TextInput";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { errMsg } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { nccApi, useNcc } from "../../lib/ncc";
import { usePageMeta } from "../../lib/router";
import { announce } from "../../lib/store";
import { ErrorBox, useAsync, useMobile } from "../../kit";
import { Notice } from "../../kit-more";
import { SkList } from "../../kit-skeleton";

interface U { id: number; fullName: string; email: string; phone: string | null; status: "invited" | "active" | "locked"; lastLoginAt: string | null; isMe: boolean }
const U_LABEL = { invited: "Chưa đặt mật khẩu", active: "Đang hoạt động", locked: "Tạm khoá" };
const U_VARIANT = { invited: "warning", active: "success", locked: "error" } as const;

export function NccAccountPage() {
  usePageMeta("Tài khoản");
  const mobile = useMobile();
  const { me } = useNcc();
  const users = useAsync(() => nccApi<{ items: U[] }>("/users"), []);
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setErr(null); setOk(false);
    if (pw.length < 10) { setErr("Mật khẩu mới tối thiểu 10 ký tự."); return; }
    if (pw !== pw2) { setErr("Hai mật khẩu mới chưa giống nhau."); return; }
    setBusy(true);
    try {
      await nccApi("/me/password", { body: { currentPassword: cur, newPassword: pw } });
      setOk(true); setCur(""); setPw(""); setPw2(""); announce("Đã đổi mật khẩu");
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  if (!me) return <SkList rows={3} label="Đang tải tài khoản" />;
  return (
    <VStack gap={5}>
      <VStack gap={1}><Heading level={1}>Tài khoản</Heading><Text color="secondary">Thông tin đăng nhập và người dùng của {me.supplier.name}.</Text></VStack>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={mobile ? 5 : 8} align="start">
        <VStack gap={5}>
          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={3}>Thông tin của bạn</Heading>
              <HStack gap={3} vAlign="center"><Avatar name={me.fullName} size={72} /><VStack gap={0}><Text weight="semibold">{me.fullName}</Text><Text type="supporting" size="sm" color="secondary">{me.email}</Text></VStack></HStack>
              <MetadataList columns="single" label={{ position: "top" }}>
                <MetadataListItem label="Nhà cung cấp">{me.supplier.name} ({me.supplier.code})</MetadataListItem>
                {me.phone ? <MetadataListItem label="Số điện thoại">{me.phone}</MetadataListItem> : null}
              </MetadataList>
            </VStack>
          </Card>
          <Card padding={5}>
            <form onSubmit={submit} noValidate>
              <VStack gap={4}>
                <Heading level={3}>Đổi mật khẩu</Heading>
                <TextInput label="Mật khẩu hiện tại" type="password" autoComplete="current-password" value={cur} onChange={setCur} />
                <TextInput label="Mật khẩu mới" type="password" autoComplete="new-password" description="Tối thiểu 10 ký tự. Đổi mật khẩu sẽ đăng xuất các thiết bị khác." value={pw} onChange={setPw} />
                <TextInput label="Nhập lại mật khẩu mới" type="password" autoComplete="new-password" value={pw2} onChange={setPw2} />
                {err && <Notice kind="err">{err}</Notice>}
                {ok && <Notice kind="ok">Đã đổi mật khẩu.</Notice>}
                <HStack><Button type="submit" label={busy ? "Đang lưu…" : "Đổi mật khẩu"} variant="primary" isLoading={busy} isDisabled={!cur || !pw} /></HStack>
              </VStack>
            </form>
          </Card>
        </VStack>
        <Card padding={5}>
          <VStack gap={4}>
            <VStack gap={1}><Heading level={3}>Người dùng của nhà cung cấp</Heading><Text type="supporting" size="sm" color="secondary">Chỉ xem. Muốn thêm hoặc khoá người dùng, vui lòng liên hệ cửa hàng.</Text></VStack>
            {users.loading && !users.data ? <SkList rows={3} label="Đang tải người dùng" /> : users.error || !users.data ? <ErrorBox error={users.error} onRetry={users.reload} /> : (
              <VStack gap={3}>
                {users.data.items.map((u, i) => (
                  <VStack key={u.id} gap={3}>
                    {i > 0 && <Divider />}
                    <HStack hAlign="between" vAlign="start" gap={3}>
                      <VStack gap={0.5}>
                        <HStack gap={2} vAlign="center"><Text weight="semibold">{u.fullName}</Text>{u.isMe && <Badge label="Bạn" variant="info" />}</HStack>
                        <Text type="supporting" size="sm" color="secondary">{u.email}{u.phone ? ` · ${u.phone}` : ""}</Text>
                      </VStack>
                      <VStack gap={1} hAlign="end" align="end"><Badge label={U_LABEL[u.status]} variant={U_VARIANT[u.status]} />{u.lastLoginAt && <Text type="supporting" size="xsm" color="secondary">Vào lần cuối {fmtDateTime(u.lastLoginAt)}</Text>}</VStack>
                    </HStack>
                  </VStack>
                ))}
              </VStack>
            )}
          </VStack>
        </Card>
      </Grid>
    </VStack>
  );
}
