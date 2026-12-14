// Bộ hộp thoại chuẩn hoá theo template Astryx `form-wizard-dialog` (620px, purpose="form",
// Layout header + Stepper ngang cố định, thân FormLayout tự cuộn, chân ghim nút + FieldStatus).
import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader } from "@astryxdesign/core/Layout";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Stepper, Step, type StepStatus } from "@astryxdesign/core/Stepper";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { FieldStatus } from "@astryxdesign/core/FieldStatus";
import { Button } from "@astryxdesign/core/Button";
import { useMediaQuery } from "@astryxdesign/core/hooks";

const COMPACT_QUERY = "(max-width: 768px)";

export type WizardStep = {
  /** Khoá duy nhất của bước. */
  key: string;
  /** Nhãn ngắn hiển thị trên thanh Stepper ngang (1–3 từ). */
  label: string;
  /** Đánh dấu bước không bắt buộc trên Stepper. */
  isOptional?: boolean;
  /** Tạm khoá bước (không cho bấm nhảy khi bật allowStepClick). */
  isDisabled?: boolean;
  /** Trạng thái ngữ nghĩa ghi đè (mặc định tự bật "error" khi bước báo lỗi). */
  status?: StepStatus;
  /** Nội dung form của bước. */
  content: ReactNode;
};

export type FormWizardDialogProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  steps: WizardStep[];
  /** Bước hiện tại (nếu muốn kiểm soát từ ngoài). */
  step?: number;
  /** Bước khởi đầu mỗi lần mở hộp thoại (mặc định 0). */
  initialStep?: number;
  onStepChange?: (step: number) => void;
  /**
   * Cho phép bấm trực tiếp vào từng bước trên thanh Stepper.
   * Mặc định false cho luồng tạo mới tuyến tính (đúng template Astryx `form-wizard-dialog`);
   * bật true cho hộp thoại Sửa để nhảy nhanh tới bước cần chỉnh.
   */
  allowStepClick?: boolean;
  /** Nhãn trợ năng cho thanh Stepper. */
  stepperLabel?: string;
  /** Độ rộng hộp thoại trên máy tính (mặc định 620px theo Astryx `form-wizard-dialog`). */
  width?: number;
  maxHeight?: number | string;
  /** Kiểm tra hợp lệ trước khi bấm "Tiếp tục" (hoặc lưu bước cuối). Trả về thông báo lỗi hoặc null. */
  onValidateStep?: (stepIndex: number) => string | null;
  /** Thông báo lỗi chung hiển thị dạng FieldStatus ở chân hộp thoại. */
  errorMessage?: string | null;
  /** Nút phụ bên trái chân hộp thoại (trước nút Quay lại, vd: nút Xoá khi sửa). */
  footerStart?: ReactNode;
  /** Nút bổ sung cạnh nút chính bên phải (vd: "Lưu ngay" ở Bước 1/2 hoặc "Lưu và thêm tiếp"). */
  extraActions?: ReactNode;
  backLabel?: string;
  nextLabel?: string;
  submitLabel?: string;
  nextDisabled?: boolean;
  submitDisabled?: boolean;
  isSubmitting?: boolean;
  onSubmit: () => void;
};

/**
 * Hộp thoại đa bước (2–4 bước) theo chuẩn Astryx `form-wizard-dialog`:
 * - `purpose="form"` tránh bấm nhầm ra nền tối làm mất dữ liệu đang nhập (vẫn hỗ trợ Esc và nút ×).
 * - Đầu hộp thoại gồm tiêu đề + thanh `Stepper` ngang gọn không kẻ vạch đôi.
 * - Thân hộp thoại cuộn nội bộ bọc `FormLayout defaultOptionality="optional"`.
 * - Chân hộp thoại ghim cố định với nút Quay lại, `FieldStatus` báo lỗi và nút Tiếp tục / Lưu.
 * - Tự động chuyển toàn màn hình (`variant="fullscreen"`) trên điện thoại ≤ 768px.
 */
export function FormWizardDialog({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  steps,
  step: controlledStep,
  initialStep = 0,
  onStepChange,
  allowStepClick = false,
  stepperLabel,
  width = 620,
  maxHeight = "88dvh",
  onValidateStep,
  errorMessage,
  footerStart,
  extraActions,
  backLabel = "Quay lại",
  nextLabel = "Tiếp tục",
  submitLabel = "Lưu",
  nextDisabled = false,
  submitDisabled = false,
  isSubmitting = false,
  onSubmit,
}: FormWizardDialogProps) {
  const compact = useMediaQuery(COMPACT_QUERY);
  const [innerStep, setInnerStep] = useState(initialStep);
  const [stepErrors, setStepErrors] = useState<Record<number, string>>({});

  const maxStep = Math.max(0, steps.length - 1);
  const rawStep = controlledStep !== undefined ? controlledStep : innerStep;
  const step = Math.min(Math.max(0, rawStep), maxStep);
  const isLastStep = step >= maxStep;

  useEffect(() => {
    if (isOpen) {
      if (controlledStep === undefined) setInnerStep(Math.min(Math.max(0, initialStep), maxStep));
      setStepErrors({});
    }
  }, [isOpen, initialStep, maxStep, controlledStep]);

  const setStep = (next: number) => {
    const clamped = Math.min(Math.max(0, next), maxStep);
    if (controlledStep === undefined) setInnerStep(clamped);
    onStepChange?.(clamped);
  };

  const clearError = (idx: number) => {
    setStepErrors((prev) => {
      if (!(idx in prev)) return prev;
      const copy = { ...prev };
      delete copy[idx];
      return copy;
    });
  };

  const handleBack = () => {
    if (step > 0) setStep(step - 1);
  };

  const handleNext = () => {
    const err = onValidateStep?.(step) ?? null;
    if (err) {
      setStepErrors((prev) => ({ ...prev, [step]: err }));
      return;
    }
    clearError(step);
    setStep(step + 1);
  };

  const handleSubmit = () => {
    const err = onValidateStep?.(step) ?? null;
    if (err) {
      setStepErrors((prev) => ({ ...prev, [step]: err }));
      return;
    }
    clearError(step);
    onSubmit();
  };

  const handleStepClick = (target: number) => {
    if (!allowStepClick || target === step) return;
    if (target > step) {
      const err = onValidateStep?.(step) ?? null;
      if (err) {
        setStepErrors((prev) => ({ ...prev, [step]: err }));
        return;
      }
      clearError(step);
    }
    setStep(target);
  };

  const shownError = errorMessage || stepErrors[step] || null;
  const current = steps[step];

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      purpose="form"
      width={width}
      maxHeight={maxHeight}
      variant={compact ? "fullscreen" : "standard"}
      padding={0}
    >
      <Layout
        height="fill"
        padding={compact ? 3 : 4}
        defaultHasDividers
        header={
          <>
            <DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} hasDivider={false} />
            <LayoutHeader hasDivider={false}>
              <Stepper
                activeStep={step}
                orientation="horizontal"
                density="compact"
                label={stepperLabel ?? (typeof title === "string" ? `Tiến độ ${title}` : "Tiến độ biểu mẫu")}
                onStepClick={allowStepClick ? handleStepClick : undefined}
              >
                {steps.map((s, i) => (
                  <Step
                    key={s.key}
                    step={i}
                    label={s.label}
                    isOptional={s.isOptional}
                    isDisabled={s.isDisabled}
                    status={s.status ?? (stepErrors[i] ? "error" : undefined)}
                  />
                ))}
              </Stepper>
            </LayoutHeader>
          </>
        }
        content={
          <LayoutContent>
            <FormLayout defaultOptionality="optional">
              <VStack gap={4}>{current?.content}</VStack>
            </FormLayout>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center" wrap="wrap">
              {footerStart}
              <Button label={backLabel} variant="secondary" isDisabled={step === 0 || isSubmitting} onClick={handleBack} />
              <StackItem size="fill" />
              {shownError ? <FieldStatus type="error" variant="detached" message={shownError} /> : null}
              {extraActions}
              {isLastStep ? (
                <Button label={submitLabel} variant="primary" isLoading={isSubmitting} isDisabled={submitDisabled} onClick={handleSubmit} />
              ) : (
                <Button label={nextLabel} variant="primary" isDisabled={nextDisabled || isSubmitting} onClick={handleNext} />
              )}
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export type FormDialogProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  width?: number;
  maxHeight?: number | string;
  footerStart?: ReactNode;
  footer?: ReactNode;
  errorMessage?: string | null;
  children: ReactNode;
};

/**
 * Hộp thoại 1 bước dùng chung khung vỏ Astryx với `FormWizardDialog` (không bật `Stepper`),
 * phù hợp cho thao tác nhanh 1–4 ô nhập liệu hoặc xác nhận.
 */
export function FormDialog({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  width = 560,
  maxHeight = "88dvh",
  footerStart,
  footer,
  errorMessage,
  children,
}: FormDialogProps) {
  const compact = useMediaQuery(COMPACT_QUERY);
  const hasFooter = Boolean(footer || footerStart || errorMessage);

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      purpose="form"
      width={width}
      maxHeight={maxHeight}
      variant={compact ? "fullscreen" : "standard"}
      padding={0}
    >
      <Layout
        height="fill"
        padding={compact ? 3 : 4}
        defaultHasDividers
        header={<DialogHeader title={title} subtitle={subtitle} onOpenChange={onOpenChange} />}
        content={
          <LayoutContent>
            <FormLayout defaultOptionality="optional">
              <VStack gap={4}>{children}</VStack>
            </FormLayout>
          </LayoutContent>
        }
        footer={
          hasFooter ? (
            <LayoutFooter>
              <HStack gap={2} vAlign="center" wrap="wrap">
                {footerStart}
                <StackItem size="fill" />
                {errorMessage ? <FieldStatus type="error" variant="detached" message={errorMessage} /> : null}
                {footer}
              </HStack>
            </LayoutFooter>
          ) : undefined
        }
      />
    </Dialog>
  );
}
