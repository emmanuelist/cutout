import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AskedToPay } from "./AskedToPay";
import { DepositPanel } from "./DepositPanel";
import { Journey } from "./Journey";
import { tunnel } from "./net/tunnel";
import { openedLink, useOpenedLink } from "./openedLink";
import { StillWaiting } from "./StillWaiting";
import { wallet as appWallet, type Wallet } from "./wallet/wallet";

const SHORTEST_PASSWORD = 10;

type Screen = { name: "start" } | { name: "create"; phrase: string } | { name: "restore" };

/** Makes, restores and unlocks the wallet. Nothing here is sent anywhere. */
export function WalletPanel({ wallet = appWallet, ledger }: { wallet?: Wallet; ledger?: ReactNode }) {
  const state = useSyncExternalStore(wallet.subscribe, () => wallet.state);
  const [screen, setScreen] = useState<Screen>({ name: "start" });
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const start = () => {
    setScreen({ name: "start" });
  };

  // Each of these steps follows a click that removed the button it was made with, which would leave
  // the keyboard and a screen reader at the top of the page. The first step takes no focus.
  const at = state.phase === "open" ? "open" : screen.name;
  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    document.getElementById("wallet-title")?.focus();
  }, [at]);

  if (state.phase === "open") {
    return (
      <DepositPanel
        key={state.wallet.address}
        wallet={state.wallet}
        ledger={ledger}
        onLock={() => {
          start();
          wallet.lock();
        }}
      />
    );
  }
  if (screen.name === "create") {
    return (
      <Panel ledger={ledger} title="Write down these 12 words.">
        <p>
          They are your wallet. Anyone who has them can spend from it, and if you lose this device
          they are the only way back. Cutout never sends them anywhere.
        </p>
        <ol className="words" aria-label="Recovery phrase">
          {screen.phrase.split(" ").map((word, index) => (
            <li key={`${String(index)}${word}`}>{word}</li>
          ))}
        </ol>
        <PasswordForm
          isNew
          confirm="I have written down all 12 words, in order."
          action="Save the wallet"
          onSubmit={(password) => wallet.save(screen.phrase, password)}
          onCancel={start}
        />
      </Panel>
    );
  }
  if (screen.name === "restore") {
    return (
      <Panel ledger={ledger} title="Enter your recovery phrase.">
        {state.phase === "locked" && <p>This replaces the wallet saved on this device.</p>}
        <PasswordForm
          isNew
          withPhrase
          action={state.phase === "locked" ? "Replace the saved wallet" : "Restore the wallet"}
          onSubmit={(password, phrase) => wallet.save(phrase, password)}
          onCancel={start}
        />
      </Panel>
    );
  }
  const restore = () => {
    setScreen({ name: "restore" });
  };
  if (state.phase === "locked") {
    return (
      <Panel ledger={ledger} title="Unlock your wallet." first={<Asked then="Unlock your wallet to pay it from inside the pool." />}>
        <PasswordForm
          action="Unlock"
          onSubmit={(password) => wallet.unlock(password)}
          onCancel={restore}
          cancel="Use the recovery phrase"
        />
      </Panel>
    );
  }
  return (
    <Panel
      ledger={ledger}
      title="Your wallet"
      first={
        <Asked then="You pay it from inside the pool, so that the chain shows neither of you, nor the amount. For that you need a Cutout wallet with a deposit that 0xbow has approved, which can take an hour or more." />
      }
    >
      <p>
        Cutout has its own wallet, so even a deposit goes out through Nym. A browser wallet would
        send it from your IP.
      </p>
      <div className="actions">
        <button
          type="button"
          disabled={starting}
          onClick={() => {
            setFailed(false);
            setStarting(true);
            const done = () => {
              setStarting(false);
            };
            void wallet.newPhrase().then(
              (phrase) => {
                setScreen({ name: "create", phrase });
              },
              () => {
                setFailed(true);
              },
            ).finally(done);
          }}
        >
          {starting ? "Making your wallet…" : "Create a wallet"}
        </button>
        <button type="button" className="quiet" onClick={restore}>
          Use a recovery phrase
        </button>
      </div>
      {starting && <StillWaiting note="Nothing has been made yet." />}
      {failed && (
        <p role="alert" className="bad">
          Part of the app did not download. Check your connection and try again.
        </p>
      )}
    </Panel>
  );
}

type PanelProps = {
  title: string;
  ledger: ReactNode;
  /** Goes above the step itself. */
  first?: ReactNode;
  children: ReactNode;
};

function Panel({ title, ledger, first, children }: PanelProps) {
  const phase = useSyncExternalStore(tunnel.subscribe, () => tunnel.state.phase);
  return (
    <Journey
      now="wallet"
      tunnel={phase}
      title={title}
      step={
        <>
          {first}
          {children}
        </>
      }
      ledger={ledger}
    />
  );
}

/** The payment link this page was opened with, before there is an open wallet to pay it with. */
function Asked({ then }: { then: string }) {
  const read = useOpenedLink();
  if (!read) return null;
  return (
    <AskedToPay read={read} leave="Not now" onLeave={openedLink.clear}>
      {"ok" in read && <p>{then}</p>}
    </AskedToPay>
  );
}

type FormProps = {
  action: string;
  onSubmit: (password: string, phrase: string) => Promise<void>;
  onCancel: () => void;
  cancel?: string;
  isNew?: boolean;
  withPhrase?: boolean;
  confirm?: string;
};

function PasswordForm({ action, onSubmit, onCancel, cancel = "Cancel", isNew, withPhrase, confirm }: FormProps) {
  const [phrase, setPhrase] = useState("");
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string>();

  const submit = async () => {
    if (isNew && password.length < SHORTEST_PASSWORD) {
      setProblem(`Use at least ${String(SHORTEST_PASSWORD)} characters for the password.`);
      return;
    }
    if (confirm && !confirmed) {
      setProblem("Write the words down first, then tick the box.");
      return;
    }
    setProblem(undefined);
    setWorking(true);
    try {
      await onSubmit(password, phrase);
    } catch (error) {
      setWorking(false);
      setProblem(explain(error));
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {withPhrase && (
        <label>
          The 12 words, in order
          <textarea
            rows={3}
            value={phrase}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            onChange={(event) => {
              setPhrase(event.target.value);
            }}
          />
        </label>
      )}
      <label>
        {isNew ? "Choose a password for this device" : "Password"}
        <input
          type="password"
          value={password}
          autoComplete={isNew ? "new-password" : "current-password"}
          required
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
      </label>
      {confirm && (
        <label className="lighter">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => {
              setConfirmed(event.target.checked);
            }}
          />
          {confirm}
        </label>
      )}
      {working && (
        <p role="status">
          Doing the encryption on this device. The first time also downloads about 1 MB of code.
        </p>
      )}
      {working && (
        <StillWaiting
          note={
            confirm
              ? "These 12 words are not saved yet. If you reload, you get 12 new ones, so write those down instead."
              : "If you reload, type it in again."
          }
        />
      )}
      {problem && (
        <p role="alert" className="bad">
          {problem}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={working}>
          {working ? "Working…" : action}
        </button>
        <button type="button" className="quiet" onClick={onCancel} disabled={working}>
          {cancel}
        </button>
      </div>
    </form>
  );
}

function explain(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "WrongPassword") return "That password does not open this wallet. You can also use the recovery phrase.";
  if (name === "InvalidPhrase") return "Those are not a valid recovery phrase. Check the spelling and order of the words.";
  if (name === "StorageQuotaError" || name === "SecurityError") {
    return "This browser would not save the wallet. Private windows and blocked storage can cause that.";
  }
  return "That did not work. Check your connection and try again.";
}
