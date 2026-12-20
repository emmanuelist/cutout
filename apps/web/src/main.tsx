import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./base.css";
import { CIRCUIT_FILES } from "./circuitFiles";
import { ownFile } from "./net/sameOrigin";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Every visitor downloads the proving files, whatever they came to do, so asking for them tells
// this site's host nothing. A file that fails here is tried again when a proof needs it.
addEventListener("load", () => {
  for (const path of CIRCUIT_FILES) ownFile(path).catch(() => undefined);
});
