import type { RequestRecord } from "../net/requestLog";
import type { SceneMode } from "./flights";

const STATE: Record<SceneMode, string> = {
  replay: "Replay at 4× speed: a real withdrawal on Sepolia, 20 Dec 2026",
  opening: "Opening the tunnel",
  live: "Live: your own requests",
  down: "Tunnel down",
};

/** The scene in one line of text: what is moving, and whose it is. */
export function caption(mode: SceneMode, records: readonly RequestRecord[]): string {
  if (mode !== "live") return STATE[mode];
  const yours = records.filter(({ keepAlive }) => !keepAlive);
  const others = records.length - yours.length;
  const counts = (["waiting", "answered", "failed"] as const)
    .map((kind) => [yours.filter(({ outcome }) => outcome.kind === kind).length, kind] as const)
    .filter(([n]) => n > 0)
    .map(([n, kind]) => `${String(n)} ${kind}`);
  const said = counts.length ? `${STATE.live}. ${counts.join(", ")}.` : STATE.live;
  if (others === 0) return said;
  return `${said}${counts.length ? "" : "."} ${String(others)} small ${others === 1 ? "read" : "reads"} to keep the tunnel open.`;
}
