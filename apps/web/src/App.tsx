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
    </>
  );
}
