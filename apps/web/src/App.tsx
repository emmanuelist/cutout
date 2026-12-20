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
      <WalletPanel />
      <TunnelFacts />
      <PoolPanel />
      <RoutingReport />
      <footer>
        <p>
          Built from commit <code>{BUILD_COMMIT}</code>. Deposits and withdrawals run on
          Sepolia, a test network. BNB Chain is read, but no BNB is moved. <a href={REPO_URL}>Source</a>
        </p>
      </footer>
    </>
  );
}
