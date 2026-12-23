import "@fontsource/shippori-mincho/400.css";
import "@fontsource/shippori-mincho/600.css";
import "@fontsource/cormorant-garamond/latin-400-italic.css";
import "@fontsource/cormorant-garamond/latin-500.css";
import "./styles/tokens.css";
import "./styles/base.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";

const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";

if (location.protocol === "http:" && !isLocal) {
  // Cookie は Secure 属性つきなので、http で開かれたら https へ移る
  location.replace(`https://${location.host}${location.pathname}${location.search}`);
} else {
  const root = document.getElementById("root");
  if (!root) throw new Error("#root が見つからない");
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
