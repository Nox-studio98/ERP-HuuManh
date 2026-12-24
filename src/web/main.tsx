import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { Theme } from "@astryxdesign/core/theme";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import viVN from "@astryxdesign/core/locales/vi-VN.generated.js";
import { themes, defaultThemeSlug } from "./astryx-themes";
import { App } from "./App";
import { startOfflineSync } from "./offline";

async function boot() {
  if (import.meta.env.DEV && localStorage.mock === "1") {
    const m = await import("./mock");
    m.installMock();
  }
  startOfflineSync();
  createRoot(document.getElementById("root")!).render(<StrictMode><InternationalizationProvider locale="vi-VN" messages={{ "vi-VN": viVN }}><Theme theme={themes[defaultThemeSlug]} mode="light"><App /></Theme></InternationalizationProvider></StrictMode>);
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !reloaded) {
        reloaded = true;
        location.reload();
      }
    });
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
}
boot();
