import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "@fontsource-variable/fraunces/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import viVN from "@astryxdesign/core/locales/vi-VN.generated.js";
import { themes, defaultThemeSlug } from "./astryx-themes";
import { App } from "./App";
createRoot(document.getElementById("root")!).render(
  <StrictMode><InternationalizationProvider locale="vi-VN" messages={{ "vi-VN": viVN }}><Theme theme={themes[defaultThemeSlug]} mode="light"><App /></Theme></InternationalizationProvider></StrictMode>
);
