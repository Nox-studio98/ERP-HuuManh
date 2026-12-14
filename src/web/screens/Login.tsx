// Màn Đăng nhập & Đổi mật khẩu chuẩn hoá theo template Astryx `login-card`:
// - Bố cục 3 tầng: thương hiệu ngoài phía trên thẻ → thẻ nổi căn giữa (max 400px) → chân trang ngoài phía dưới.
// - Dùng component gốc @astryxdesign/core (Card, VStack, HStack, Heading, Text, TextInput, Button, Divider, Banner)
//   và báo lỗi inline ngay dưới ô mật khẩu thay vì chỉ hiện toast nổi.
import { useState, type FormEvent, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { ApiError, deviceId } from "../api";
import { toast } from "../components/toast";
import { changePassword, login, logout } from "../store";

const st = stylex.create({
  page: {
    minHeight: "100dvh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    paddingInline: 24,
    paddingBlock: 24,
    backgroundColor: colorVars["--color-background-body"],
  },
  pageCompact: {
    paddingInline: 16,
    paddingBlock: 20,
  },
  col: {
    width: "100%",
    maxWidth: 400,
  },
  cardWrap: {
    width: "100%",
  },
  logo: {
    width: 54,
    height: 54,
    objectFit: "contain",
    display: "block",
  },
  form: {
    width: "100%",
    margin: 0,
  },
  centerText: {
    textAlign: "center",
  },
  divLine: {
    flexGrow: 1,
    minWidth: 0,
  },
  divLabel: {
    whiteSpace: "nowrap",
  },
  textLink: {
    backgroundColor: "transparent",
    borderWidth: 0,
    paddingTop: 0,
    paddingBottom: 0,
    paddingInlineStart: 0,
    paddingInlineEnd: 0,
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: 500,
    color: colorVars["--color-text-secondary"],
    cursor: "pointer",
    textDecoration: {
      default: "none",
      ":hover": "underline",
    },
  },
  accentLink: {
    fontWeight: 600,
    color: colorVars["--color-text-accent"],
  },
  footerLink: {
    color: colorVars["--color-text-secondary"],
    fontWeight: 500,
    textDecoration: {
      default: "none",
      ":hover": "underline",
    },
  },
  helpBox: {
    width: "100%",
    paddingInline: 12,
    paddingBlock: 10,
    borderRadius: 8,
    backgroundColor: colorVars["--color-background-muted"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colorVars["--color-border"],
    textAlign: "left",
  },
});

function AuthShell({ children, testId }: { children: ReactNode; testId: string }) {
  const compact = useMediaQuery("(max-width: 440px)");
  return (
    <main data-testid={testId} {...stylex.props(st.page, compact && st.pageCompact)}>
      <VStack gap={4} hAlign="center" xstyle={st.col}>
        <VStack gap={2} hAlign="center" data-testid="auth-brand">
          <img src="/logo-256.webp" alt="Logo Rau Huy Hùng" {...stylex.props(st.logo)} />
          <Text type="large" weight="bold">Rau Huy Hùng ERP</Text>
        </VStack>

        <div {...stylex.props(st.cardWrap)} data-testid="auth-card">
          <Card padding={compact ? 6 : 8}>
            {children}
          </Card>
        </div>

        <div {...stylex.props(st.centerText)} data-testid="auth-footer">
          <Text type="supporting">
            Hệ thống quản lý bán hàng nội bộ · Rau Huy Hùng ·{" "}
            <a
              href="https://rauhuyhung.com"
              target="_blank"
              rel="noopener noreferrer"
              {...stylex.props(st.footerLink)}
            >
              rauhuyhung.com
            </a>
          </Text>
        </div>
      </VStack>
    </main>
  );
}

export default function Login() {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  const doLogin = async () => {
    if (busy) return;
    const username = u.trim();
    if (!username || !p) {
      setErr("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await login(username, p, deviceId(), { silent: true });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Sai tên đăng nhập hoặc mật khẩu. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void doLogin();
  };

  return (
    <AuthShell testId="login-card-page">
      <form onSubmit={onSubmit} noValidate {...stylex.props(st.form)}>
        <VStack gap={4}>
          <VStack gap={1} hAlign="center" xstyle={st.centerText}>
            <Heading level={2}>Chào mừng trở lại</Heading>
            <Text type="supporting">Đăng nhập để bắt đầu ca làm việc</Text>
          </VStack>

          <VStack gap={2}>
            <TextInput
              label="Tên đăng nhập"
              isLabelHidden
              size="lg"
              placeholder="Tên đăng nhập"
              autoComplete="username"
              value={u}
              isDisabled={busy}
              onChange={(v) => {
                setU(v);
                if (err) setErr(null);
              }}
              onEnter={() => void doLogin()}
              {...({ autoCapitalize: "none" } as object)}
            />

            <VStack gap={1}>
              <TextInput
                label="Mật khẩu"
                isLabelHidden
                size="lg"
                type="password"
                placeholder="Nhập mật khẩu"
                autoComplete="current-password"
                value={p}
                isDisabled={busy}
                onChange={(v) => {
                  setP(v);
                  if (err) setErr(null);
                }}
                onEnter={() => void doLogin()}
                status={err ? { type: "error", message: err } : undefined}
              />
              {err ? (
                <HStack justify="end">
                  <button
                    type="button"
                    data-testid="forgot-password-link"
                    {...stylex.props(st.textLink)}
                    onClick={() => setShowHelp((v) => !v)}
                  >
                    <Text type="supporting">Quên mật khẩu?</Text>
                  </button>
                </HStack>
              ) : null}
            </VStack>
          </VStack>

          <Button
            label="Đăng nhập"
            variant="primary"
            size="lg"
            width="100%"
            isLoading={busy}
            isDisabled={!u.trim() || !p}
            onClick={() => void doLogin()}
          />

          <HStack gap={3} vAlign="center">
            <div {...stylex.props(st.divLine)}>
              <Divider />
            </div>
            <Text type="supporting" xstyle={st.divLabel}>Tài khoản nội bộ</Text>
            <div {...stylex.props(st.divLine)}>
              <Divider />
            </div>
          </HStack>

          <VStack gap={2} hAlign="center">
            <div {...stylex.props(st.centerText)}>
              <Text type="supporting">
                Chưa có tài khoản?{" "}
                <button
                  type="button"
                  data-testid="login-help-toggle"
                  aria-expanded={showHelp}
                  {...stylex.props(st.textLink, st.accentLink)}
                  onClick={() => setShowHelp((v) => !v)}
                >
                  Liên hệ chủ cửa hàng
                </button>
              </Text>
            </div>
            {showHelp ? (
              <div data-testid="login-help-box" {...stylex.props(st.helpBox)}>
                <Text type="supporting">
                  Tài khoản nhân viên được tạo và đặt lại mật khẩu tại mục <strong>Quản trị → Người dùng</strong> bởi Chủ cửa hàng. Nhập sai quá 5 lần sẽ tạm khoá 15 phút để bảo mật.
                </Text>
              </div>
            ) : null}
          </VStack>
        </VStack>
      </form>
    </AuthShell>
  );
}

export function ChangePassword() {
  const [cur, setCur] = useState("");
  const [n1, setN1] = useState("");
  const [n2, setN2] = useState("");
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState<string | null>(null);

  const lenErr = n1 && n1.length < 10 ? "Mật khẩu mới tối thiểu 10 ký tự" : "";
  const matchErr = n2 && n1 !== n2 ? "Mật khẩu nhập lại chưa khớp" : "";
  const canSubmit = Boolean(cur && n1 && n2 && !lenErr && !matchErr);

  const doChange = async () => {
    if (busy || !canSubmit) return;
    setBusy(true);
    setServerErr(null);
    try {
      await changePassword(cur, n1, { silent: true });
      toast("Đã đổi mật khẩu", "ok");
    } catch (e) {
      setServerErr(e instanceof ApiError ? e.message : "Không đổi được mật khẩu, vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void doChange();
  };

  return (
    <AuthShell testId="change-password-card">
      <form onSubmit={onSubmit} noValidate {...stylex.props(st.form)}>
        <VStack gap={4}>
          <VStack gap={1} hAlign="center" xstyle={st.centerText}>
            <Heading level={2}>Đổi mật khẩu</Heading>
            <Text type="supporting">Đặt mật khẩu mới để bảo vệ tài khoản</Text>
          </VStack>

          <Banner
            status="info"
            collapsible={false}
            title="Cần đổi mật khẩu mới"
            description="Đây là lần đăng nhập đầu hoặc mật khẩu tạm. Vui lòng đặt mật khẩu mới (tối thiểu 10 ký tự) để tiếp tục."
          />

          <VStack gap={2}>
            <TextInput
              label="Mật khẩu hiện tại"
              isLabelHidden
              size="lg"
              type="password"
              placeholder="Mật khẩu hiện tại"
              autoComplete="current-password"
              value={cur}
              isDisabled={busy}
              onChange={(v) => {
                setCur(v);
                if (serverErr) setServerErr(null);
              }}
              onEnter={() => void doChange()}
              status={serverErr ? { type: "error", message: serverErr } : undefined}
            />
            <TextInput
              label="Mật khẩu mới"
              isLabelHidden
              size="lg"
              type="password"
              placeholder="Mật khẩu mới (tối thiểu 10 ký tự)"
              autoComplete="new-password"
              value={n1}
              isDisabled={busy}
              onChange={setN1}
              onEnter={() => void doChange()}
              status={lenErr ? { type: "error", message: lenErr } : undefined}
            />
            <TextInput
              label="Nhập lại mật khẩu mới"
              isLabelHidden
              size="lg"
              type="password"
              placeholder="Nhập lại mật khẩu mới"
              autoComplete="new-password"
              value={n2}
              isDisabled={busy}
              onChange={setN2}
              onEnter={() => void doChange()}
              status={matchErr ? { type: "error", message: matchErr } : undefined}
            />
          </VStack>

          <VStack gap={2}>
            <Button
              label="Đổi mật khẩu"
              variant="primary"
              size="lg"
              width="100%"
              isLoading={busy}
              isDisabled={!canSubmit}
              onClick={() => void doChange()}
            />
            <Button
              label="Đăng xuất"
              variant="secondary"
              size="lg"
              width="100%"
              isDisabled={busy}
              onClick={() => void logout()}
            />
          </VStack>
        </VStack>
      </form>
    </AuthShell>
  );
}
