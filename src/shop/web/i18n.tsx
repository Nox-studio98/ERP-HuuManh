import type { ReactNode } from "react";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import viVN from "@astryxdesign/core/locales/vi-VN.generated.js";

/** Nhãn tiếng Việt cho các thành phần Astryx có chữ sẵn (hộp thoại, chọn ngày…). Nạp theo yêu cầu để bundle đầu nhỏ. */
export default function I18n({ children }: { children: ReactNode }) {
  return <InternationalizationProvider locale="vi-VN" messages={{ "vi-VN": viVN }}>{children}</InternationalizationProvider>;
}
