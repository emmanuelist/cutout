import { BUILD_COMMIT, REPO_URL } from "./build";
import { PoolPanel } from "./PoolPanel";
import { RoutingReport } from "./RoutingReport";
import { Scene } from "./scene/Scene";
import { TunnelControl, TunnelFacts } from "./TunnelPanel";

export function App() {
  return (
    <>
      <TunnelControl />
      <Scene />
      <TunnelFacts />
      <PoolPanel />
      <RoutingReport />
      <footer>
        <p>
          Built from commit <code>{BUILD_COMMIT}</code>. The wallet is under construction: you can
          open the tunnel, but nothing here moves funds yet. <a href={REPO_URL}>Source</a>
        </p>
      </footer>
    </>
  );
}
