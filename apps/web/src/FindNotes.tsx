import { useSyncExternalStore } from "react";
import { Elapsed } from "./Elapsed";
import { count } from "./format";
import { useNetwork } from "./network";
import type { Recovery, RecoveryStep } from "./wallet/recovery";

type Props = {
  recovery: Recovery;
  open: boolean;
  /** Something is being sent, so nothing else starts. */
  busy: boolean;
  /** Looking is what to do next. */
  lead: boolean;
  onFind: () => void;
};

/** Finds money in the pool that the recovery phrase can open, deposited here or anywhere else. */
export function FindNotes({ recovery, open, busy, lead, onFind }: Props) {
  const { network, say } = useNetwork();
  const { working, problem, last } = useSyncExternalStore(recovery.subscribe, () => recovery.state);
  if (working) {
    return (
      <div role="status" className="progress">
        <h3>{STEPS[working.step]}</h3>
        {working.parts && working.parts.of > 1 && (
          <p>
            Part {count(Math.min(working.parts.done + 1, working.parts.of))} of {count(working.parts.of)}
          </p>
        )}
        <p>
          {say(HELP[working.step])} <Elapsed since={working.startedAt} />
        </p>
      </div>
    );
  }
  const found = last?.found.length ?? 0;
  const unknown = last?.unknown ?? [];
  return (
    <div className="find">
      <div role="status" className="progress">
        {problem === "unreachable" && (
          <>
            <h3 className="bad">The search did not finish.</h3>
            <p>A list did not arrive through the tunnel, so nothing was searched. Try again.</p>
          </>
        )}
        {problem === "unsaved" && (
          <>
            <h3 className="bad">The result was not saved.</h3>
            <p>It is shown below, but this browser would not keep it. Free some storage and search again.</p>
          </>
        )}
        {!problem && last && (
          <p>
            {found > 0
              ? `${String(found)} ${found === 1 ? "note" : "notes"} in the pool, found with this phrase.`
              : unknown.length === 0 && "Nothing in the pool for this phrase."}{" "}
            Searched up to block {count(BigInt(last.upTo))}; anything newer shows up next time.
          </p>
        )}
        {!problem && unknown.length > 0 && (
          <>
            <p>This phrase also has money in the pool in a token that Cutout cannot show or move. It stays where it is:</p>
            <ul className="links">
              {unknown.map((token) => (
                <li key={token} className="value">
                  {token}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {open && !busy && (
        <div className="actions">
          <button type="button" className={lead ? undefined : "quiet"} onClick={onFind}>
            {last ? "Search again" : "Find money from this phrase"}
          </button>
        </div>
      )}
      {open && !busy && !last && (
        <p>
          Made deposits on another device, or restored this wallet? Cutout downloads every note the pool
          has published, {network.sizes.notes} on {network.name}, and tries your key on each one here. Nobody learns which
          are yours.
        </p>
      )}
    </div>
  );
}

const STEPS: Record<RecoveryStep, string> = {
  notes: "Getting every note the pool has published…",
  history: "Getting the pool’s history…",
  scanning: "Trying your key on each note…",
};

const HELP: Record<RecoveryStep, string> = {
  notes: "Keep this page open. It is {notes} on {chain}, in small parts through the mixnet, so it can take a few minutes on a slow line.",
  history: "Keep this page open. It shows which notes were spent. The first time it is {history}; a recent copy on this device is used again.",
  scanning: "This happens on your device and takes a few seconds.",
};
