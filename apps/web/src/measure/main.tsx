import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../base.css";
import { watchTunnel } from "../net/probe";
import { Measure } from "./Measure";

watchTunnel();

const root = document.getElementById("root");
if (!root) throw new Error("measure.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <Measure />
  </StrictMode>,
);
