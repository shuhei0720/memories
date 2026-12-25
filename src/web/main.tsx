import "@fontsource/shippori-mincho/400.css";
import "@fontsource/shippori-mincho/600.css";
import "./styles/tokens.css";
import "./styles/base.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { spaceOfPath } from "../shared/spaces/space-path";
import { App } from "./app";
import { setCurrentSpace } from "./lib/space";

const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";

if (location.protocol === "http:" && !isLocal) {
  // Cookie は Secure 属性つきなので、http で開かれたら https へ移る（# より後ろの招待コードも持っていく）
  location.replace(`https://${location.host}${location.pathname}${location.search}${location.hash}`);
} else {
  const root = document.getElementById("root");
  if (!root) throw new Error("#root が見つからない");
  // どのスペースの画面かは、開いたときのパスで決まる（画面内の移動では変わらない）
  const space = spaceOfPath(location.pathname);
  if (space.kind === "member") setCurrentSpace(space.id);
  createRoot(root).render(
    <StrictMode>
      <App space={space} />
    </StrictMode>,
  );
}
