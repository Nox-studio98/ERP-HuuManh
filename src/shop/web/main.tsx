import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import viVN from "@astryxdesign/core/locales/vi-VN.generated.js";
import { LinkProvider } from "@astryxdesign/core/Link";
import { themes, defaultThemeSlug } from "./astryx-themes";
import { RouterLink } from "./lib/router";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <InternationalizationProvider locale="vi-VN" messages={{ "vi-VN": viVN }}>
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <LinkProvider component={RouterLink}><App /></LinkProvider>
      </Theme>
    </InternationalizationProvider>
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}
