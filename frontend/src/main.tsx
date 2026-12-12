import "./polyfill.js";

import "@fontsource-variable/schibsted-grotesk";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import "./styles.css";

import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";

import { Logo } from "./Logo.js";

// Two pages, so a path check instead of a router.
const Page = lazy(async () =>
  location.pathname.startsWith("/app")
    ? { default: (await import("./Console.js")).Console }
    : { default: (await import("./Landing.js")).Landing },
);

createRoot(document.getElementById("root")!).render(
  <Theme theme={neutralTheme} mode="light">
    <Suspense fallback={<div className="splash"><Logo size={56} /></div>}>
      <Page />
    </Suspense>
  </Theme>,
);
