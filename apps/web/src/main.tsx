import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./base.css";
import { CIRCUIT_FILES } from "./circuitFiles";
import { watchTunnel } from "./net/probe";
import { downloadAhead } from "./net/sameOrigin";

watchTunnel();

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Every visitor downloads the proving files, whatever they came to do, so asking for them tells
// this site's host nothing. The wallet's code comes first and the files one at a time, because a
// slow line that carries them all at once keeps the wallet waiting. One that fails here is tried
// again when it is needed, except by a withdrawal, which waits for this download instead (D-032).
addEventListener("load", () => {
  void downloadAhead(CIRCUIT_FILES, () => import("./wallet/keys"));
});
