import { BUILD_COMMIT, REPO_URL } from "./build";
import { PoolPanel } from "./PoolPanel";
import { RoutingReport } from "./RoutingReport";
import { Scene } from "./scene/Scene";
import { WalletPanel } from "./WalletPanel";
import { TunnelControl, TunnelFacts } from "./TunnelPanel";

export function App() {
  return (
    <>
      <TunnelControl />
      <Scene />
      <WalletPanel ledger={<TunnelFacts />} />
      <PoolPanel />
      <RoutingReport />
      <footer>
        <p>
          Built from commit <code>{BUILD_COMMIT}</code>. The wallet offers BNB Chain and Sepolia, a test
          network; so far its deposits and withdrawals are proven on Sepolia only. <a href={REPO_URL}>Source</a>
        </p>
      </footer>
    </>
  );
}
