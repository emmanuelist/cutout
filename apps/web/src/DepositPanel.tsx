import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { formatEther, type Hex } from "viem";
import { ApprovalStatus } from "./ApprovalStatus";
import { useAwake } from "./awake";
import { readAmount } from "./amount";
import { Choice, CoinChoice } from "./Choice";
import { CHECKING, problemWords, STEPS, WAITING_FOR } from "./depositWords";
import { Elapsed } from "./Elapsed";
import { clock, count, roundUp } from "./format";
import { RatesProvider, useMoney } from "./money";
import { NetworkProvider, useNetwork } from "./network";
import { settles } from "./wallet/coins";
import { BSC, NATIVE, NETWORKS, type Coin, type Network } from "./wallet/networks";
import type { Rates } from "./wallet/rates";
import { tunnel as appTunnel, type Tunnel } from "./net/tunnel";
import { useApprovalChecks } from "./useApprovalChecks";
import type { Approvals, Deposited } from "./wallet/approvals";
import { roomFor, type AccountFacts, type Deposits, type Receipt, type Room } from "./wallet/deposits";
import type { PendingNote } from "./sdk";
import type { OpenWallet } from "./wallet/keys";
import { remaining, type Withdrawals } from "./wallet/withdrawals";
import { FindNotes } from "./FindNotes";
import { GetPaid } from "./GetPaid";
import { Journey, LedgerGroup, type Stop } from "./Journey";
import { Fee } from "./Fee";
import { openedLink, useOpenedLink } from "./openedLink";
import { PasteLink, Pay } from "./Pay";
import { covers, useOwnLink, type Holding } from "./paying";
import { unitWhole } from "./Unit";
import { Proof } from "./Proof";
import { NoReceipt, ReceiptSource, type ReceiptRead } from "./NoReceipt";
import { Send, SentReceipts } from "./Send";
import { useLinkChecks } from "./useLinkChecks";
import type { Links } from "./wallet/links";
import type { PaymentLink } from "./wallet/paymentLink";
import type { Found, Recovery } from "./wallet/recovery";
import { Withdraw, WithdrawalReceipts } from "./Withdraw";

type Parts = { deposits: Deposits; approvals: Approvals; withdrawals: Withdrawals; recovery: Recovery; links: Links };
type Loaded = { parts: Parts; rates: Rates };
type Props = { wallet: OpenWallet; onLock: () => void; via?: Pick<Tunnel, "state" | "subscribe">; ledger?: ReactNode };

// The choice is kept sealed with the wallet, like everything else this device remembers about it.
const CHOICE = "network";

export function DepositPanel({ wallet, onLock, via = appTunnel, ledger }: Props) {
  const phase = useSyncExternalStore(via.subscribe, () => via.state.phase);
  // A payment link says which network it is for, so the wallet opens there.
  const [network, setNetwork] = useState<Network | undefined>(() => {
    const read = openedLink.state;
    return read && "ok" in read ? NETWORKS[read.ok.network] : undefined;
  });
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  // One set per network for the life of the page, so switching back finds work where it was left.
  const [made] = useState(() => new Map<Network["key"], Loaded>());
  const [, setLoads] = useState(0);
  const loaded = network && made.get(network.key);
  const parts = missing ? "missing" : loaded;

  useEffect(() => {
    let left = false;
    const start = (key?: Network["key"] | null) => {
      if (!left) setNetwork((chosen) => chosen ?? (key && key in NETWORKS ? NETWORKS[key] : BSC));
    };
    wallet.storage.get<Network["key"]>(CHOICE).then(start, () => {
      start();
    });
    return () => {
      left = true;
    };
  }, [wallet]);

  useEffect(() => {
    if (!network || made.has(network.key)) return;
    let left = false;
    Promise.all([
      import("./wallet/networkDeposits"),
      import("./wallet/networkApprovals"),
      import("./wallet/networkWithdrawals"),
      import("./wallet/networkRecovery"),
      import("./wallet/networkLinks"),
      import("./wallet/networkRates"),
    ]).then(
      ([{ depositsOn }, { approvalsOn }, { withdrawalsOn }, { recoveryOn }, { linksOn }, { ratesOf }]) => {
        const approvals = approvalsOn(network);
        const rates = ratesOf(network, wallet);
        void rates.load();
        const fresh = {
          deposits: depositsOn(network, wallet, rates),
          approvals,
          withdrawals: withdrawalsOn(network, wallet, approvals, rates),
          recovery: recoveryOn(network, wallet),
          links: linksOn(network, wallet),
        };
        made.set(network.key, { parts: fresh, rates });
        if (!left) setLoads((n) => n + 1);
      },
      () => {
        if (!left) setMissing(true);
      },
    );
    return () => {
      left = true;
    };
  }, [wallet, network, made]);

  const choose = (key: Network["key"]) => {
    setNetwork(NETWORKS[key]);
    void wallet.storage.set(CHOICE, key).catch(() => undefined);
  };

  const choice = network && (
    <NetworkProvider value={network}>
      <NetworkChoice chosen={network.key} disabled={busy} onChoose={choose} />
    </NetworkProvider>
  );
  const address = <Address address={wallet.address} network={network} />;
  if (network && parts && parts !== "missing") {
    return (
      <NetworkProvider value={network}>
        <RatesProvider value={parts.rates}>
          <DepositFlow key={network.key} {...parts.parts} address={wallet.address} via={via} onNetwork={choose} onBusy={setBusy} choice={choice} shown={address} ledger={ledger}>
            <KeepSafe phrase={wallet.phrase} onLock={onLock} />
          </DepositFlow>
        </RatesProvider>
      </NetworkProvider>
    );
  }
  return (
    <Journey
      now="fund"
      tunnel={phase}
      title="Fund your address"
      ledger={ledger}
      step={
        <>
          {choice}
          {address}
          {parts === "missing" ? (
            <p role="alert" className="bad">
              Part of the app did not download. Check your connection and reload the page.
            </p>
          ) : (
            <p role="status">Getting the deposit code…</p>
          )}
        </>
      }
    />
  );
}

type ChoiceProps = { chosen: Network["key"]; disabled: boolean; onChoose: (key: Network["key"]) => void };

/** Real money, or free test coins to try it first. Locked while the wallet is at work. */
function NetworkChoice({ chosen, disabled, onChoose }: ChoiceProps) {
  const { network } = useNetwork();
  return (
    <>
      <Choice
        legend="Network"
        options={(["bsc", "sepolia"] as const).map((key) => [key, NETWORKS[key].testnet ? `${NETWORKS[key].name}, a test network` : NETWORKS[key].name])}
        chosen={chosen}
        disabled={disabled}
        onChoose={onChoose}
      />
      <p>
        {network.testnet
          ? "On Sepolia, a test network. Test ETH is free and worth nothing, so you can try a deposit and a private withdrawal without risking money."
          : "On BNB Chain, with real money. A deposit is public; the private withdrawal is what Cutout hides. To try it for free first, choose Sepolia."}
        {disabled && " The network can be changed once nothing is being sent."}
      </p>
    </>
  );
}

type FlowProps = Parts & {
  address: string;
  via: Pick<Tunnel, "state" | "subscribe">;
  /** Asks for another network, because an opened payment link is for that one. */
  onNetwork: (key: Network["key"]) => void;
  /** Told whenever something starts or stops being sent. */
  onBusy?: (busy: boolean) => void;
  /** The network choice, shown while there is nothing in the pool yet. */
  choice?: ReactNode;
  /** The deposit address, with its copy button. */
  shown?: ReactNode;
  /** What the page adds to the ledger, such as the tunnel's facts. */
  ledger?: ReactNode;
  children?: ReactNode;
};

/** The deposit itself, for a wallet that is open. The children wait until nothing is being sent. */
export function DepositFlow({ deposits, approvals, withdrawals, recovery, links, address, via, onNetwork, onBusy, choice, shown, ledger, children }: FlowProps) {
  const { network, say } = useNetwork();
  const money = useMoney();
  const state = useSyncExternalStore(deposits.subscribe, () => deposits.state);
  const phase = useSyncExternalStore(via.subscribe, () => via.state.phase);
  const open = phase === "open";
  const { answers } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  const out = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const search = useSyncExternalStore(recovery.subscribe, () => recovery.state);
  const paid = useSyncExternalStore(links.subscribe, () => links.state);
  const asked = useOpenedLink();
  const opened = asked && "ok" in asked ? asked.ok : undefined;
  const own = useOwnLink(links, opened);
  // How many withdrawals there were when this wallet was registered: the next one makes that old news.
  const [registeredAt, setRegisteredAt] = useState<number>();
  const [pasting, setPasting] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [looking, setLooking] = useState(false);
  // The coin that was picked, and the link that was open then: a link opened later starts with its own coin.
  const [picked, setPicked] = useState<{ coin: Coin; link: PaymentLink | undefined }>();
  const { account, problem, transactions, receipts } = state;
  const working = state.working;
  const busy = working !== undefined || out.working !== undefined || search.working !== undefined || paid.working?.step === "all";
  useAwake(busy);
  useEffect(() => {
    onBusy?.(busy);
  }, [busy, onBusy]);
  // This replaces the "getting the code" step, or another network's, and any focus inside it is lost.
  useEffect(() => {
    if (document.activeElement === document.body) document.getElementById("wallet-title")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    void (open ? deposits.refresh() : deposits.load());
  }, [open, deposits]);
  useEffect(() => {
    void recovery.load();
    links.load().catch(() => undefined);
  }, [recovery, links]);
  useEffect(() => {
    void withdrawals.load().then(() => (open ? withdrawals.settle() : undefined));
  }, [open, withdrawals]);

  const unsettled = transactions.find((tx) => !tx.outcome);
  const wentOut = (hash: Hex) => ({
    takenBack: transactions.find((tx) => tx.takesBack === hash && tx.outcome === "succeeded")?.hash,
    unwrapped: transactions.find((tx) => tx.unwraps === hash && tx.outcome === "succeeded")?.hash,
  });
  const made = transactions.flatMap(({ hash, note, outcome }): Made[] => (note && outcome === "succeeded" ? [{ hash, note, ...wentOut(hash) }] : []));
  // Money that was paid to a link, or found with the phrase, unless this device's own records have it already.
  const known = new Set([
    ...made.map(({ note }) => BigInt(note.commitment)),
    ...out.withdrawals.map(({ change }) => BigInt(change.commitment)),
  ]);
  const elsewhere = [
    ...(search.last?.found ?? []),
    ...paid.received.map(({ index, hash, block, note }) => {
      const link = paid.made.find((one) => one.index === index);
      return { kind: "payment" as const, hash, block, note, asked: link && { amount: BigInt(link.amount), tokenId: link.tokenId ?? NATIVE } };
    }),
  ];
  for (const found of elsewhere) {
    const commitment = BigInt(found.note.commitment);
    if (known.has(commitment)) continue;
    known.add(commitment);
    made.push({ hash: found.hash, note: found.note, ...wentOut(found.hash), found });
  }
  const inPool = made.filter(({ takenBack }) => !takenBack);
  // The pool's record can show money as spent that this device never sent. One of our own still on its way is not that.
  const gone = new Set(search.last?.gone?.map(BigInt));
  const isGone = (note: PendingNote) => {
    const left = remaining(note, out.withdrawals).note.commitment;
    return gone.has(BigInt(left)) && !out.withdrawals.some(({ spends, outcome }) => spends === left && !outcome);
  };
  useApprovalChecks(approvals, inPool, open && !busy);
  useLinkChecks(links, open && !busy);
  const trouble = problem && problemWords(state.task, problem);
  const paidTo = transactions.flatMap(({ sends, outcome }) => (sends && (!outcome || outcome === "succeeded") ? [sends.to] : []));
  const withdrewTo = out.withdrawals.flatMap(({ recipient, pays, registers, outcome }) => (!pays && !registers && (!outcome || outcome === "succeeded") ? [recipient] : []));
  const keysDone = transactions.some((tx) => tx.purpose === "viewing-key" && tx.outcome === "succeeded");

  // Where the money is decides the step: in the pool and approved, in the pool, out, or not in yet.
  const holding = inPool.filter(({ note }) => BigInt(remaining(note, out.withdrawals).note.value) > 0n && !isGone(note));
  const finished = made.filter((one) => !holding.includes(one));
  // Found out just now, when it was about to be sent. Its card stays where it is until a search says what is left.
  const foundSpent = out.problem === "replaced" ? out.deposit : undefined;
  const holdings = holding
    .filter(({ hash }) => hash !== foundSpent)
    .map((one): Holding => ({
      deposit: { hash: one.hash, note: one.note },
      held: BigInt(remaining(one.note, out.withdrawals).note.value),
      approved: answers.get(one.hash)?.approved === true,
    }));
  // The opened link, while there is still money to put in the pool for it.
  const paidFor = ({ paymentId }: PaymentLink) => out.withdrawals.some(({ pays, outcome }) => pays?.paymentId === paymentId && (!outcome || outcome === "succeeded"));
  const due = opened && opened.network === network.key && !own && !paidFor(opened) && !holdings.some((one) => covers(opened, one, money.worth)) ? opened : undefined;
  const dueCoin = due && money.coin(due.tokenId);
  const rooms = account
    ? network.coins.map((coin) => ({ coin, room: roomFor(account, coin, keysDone, due && coin === dueCoin ? enoughFor(due.amount) : undefined) }))
    : [];
  // Unless one was picked: the coin that a link asks for, else the first that is here already.
  const coin =
    (picked?.link === due ? picked?.coin : dueCoin) ??
    picked?.coin ??
    (rooms.find(({ room }) => room.ready) ?? rooms.find(({ room: { least, most } }) => least !== undefined && most >= least))?.coin ??
    network.coins[0];
  const pick = (one: Coin) => {
    setPicked({ coin: one, link: due });
  };
  const room = rooms.find((one) => one.coin === coin)?.room;
  const funded = room?.ready === true;
  const now: Stop =
    holding.some(({ hash }) => answers.get(hash)?.approved === true)
      ? "withdraw"
      : holding.length > 0
        ? "approval"
        : working && state.task === "deposit"
          ? "deposit"
          : made.length > 0
            ? "received"
            : funded
              ? "deposit"
              : "fund";
  const early = now === "fund" || now === "deposit";
  // Only when nothing left privately: a take-back after a partial private withdrawal still had both.
  const withdrewPrivately = (deposit: Hex) => out.withdrawals.some((one) => one.deposit === deposit && !one.registers && one.outcome === "succeeded");
  const tookBack = now === "received" && finished.every(({ hash, takenBack }) => takenBack !== undefined && !withdrewPrivately(hash));
  const paidIn = made.length > 0 && made.every(({ found }) => found?.kind === "payment");

  // A registration that stopped half-way comes first: the rest of the step waits until it is done or put away.
  const unregistered = state.task === "register" && problem !== undefined && !busy && !unsettled;
  const free = !busy && !unsettled && !state.offer && !unregistered;
  const nowRegistered = () => {
    setRegisteredAt(withdrawals.state.withdrawals.length);
  };
  const register = () => {
    withdrawals.cancel();
    void deposits.register().then(() => {
      if (!deposits.state.problem) nowRegistered();
    });
  };
  const registered = registeredAt === out.withdrawals.length && !busy && !problem && !out.problem && !out.offer;

  const receiptsOf = (list: readonly Made[]) => (
    <Receipts
      made={list}
      isGone={isGone}
      foundSpent={foundSpent}
      receipts={receipts}
      read={{ reading: state.reading, failed: state.receiptsFailed, again: () => void deposits.refresh() }}
      approvals={approvals}
      open={open}
      onCheck={() => void approvals.check(inPool)}
      withdrawals={withdrawals}
      address={address}
      paidTo={paidTo}
      busy={!free}
      second={pasting || opened !== undefined || foundSpent !== undefined}
      pay={list === holding && now === "withdraw" && !asked && open && free && !out.offer && <PasteLink asking={pasting} onAsk={setPasting} />}
      onRegister={register}
      onRegistered={nowRegistered}
      onTakeBack={(hash, left, found) => void deposits.takeBack(hash, left, found)}
    />
  );
  const coinChoice = (
    <>
      <CoinChoice chosen={coin} disabled={busy} onChoose={pick} />
      {coin.vault && (
        <p>
          The pool does not keep {coin.name} idle: 0xbow’s contracts lend it on Aave, so it earns a little interest, and it is
          only as safe as they are. Network fees are paid in {network.coin}.
        </p>
      )}
    </>
  );
  // Shares that a take-back left at this address. Less than a cent is not worth a network fee.
  const loose = open && !busy && !unsettled ? account?.tokens.find(({ tokenId, loose }) => (money.worth(loose, tokenId) ?? 0n) >= CENT) : undefined;
  const finishing = loose !== undefined && (now === "received" || state.task === "unwrap");
  // One button at a time looks like the next one to press. These all come before the step's own.
  const lead = !requesting && !finishing && !state.offer && (!opened || opened.network === network.key);
  const balance = open && !busy && !unsettled && !out.offer && (
    <>
      {!state.offer && room && !room.ready && <Funding coin={coin} room={room} forLink={due !== undefined && coin === dueCoin} />}
      <Balance
        account={account}
        reading={state.reading}
        failed={state.accountFailed}
        lead={lead && now === "fund" && links.waiting.length === 0}
        onRead={() => void deposits.refresh()}
      />
      {!state.offer && room?.ready && (
        <Amount
          key={coin.tokenId}
          coin={coin}
          room={room}
          asked={due && coin === dueCoin ? due.amount : undefined}
          keysDone={keysDone}
          lead={lead}
          onDeposit={(value) => {
            pick(coin);
            void deposits.deposit(value, coin.tokenId);
          }}
        />
      )}
    </>
  );
  const last = finished.at(-1);
  // The receipt above it, or what went wrong, has already said where the money is.
  const told = (state.task === "unwrap" && problem) || (now === "received" && last?.takenBack && !last.unwrapped && BigInt(last.note.tokenId) === BigInt(loose?.tokenId ?? 0));
  const finish = loose && (
    <div className="closed">
      <p>
        {told ? "Up to" : `${money.held(loose.loose, loose.tokenId)} is out of the pool, at your address, but still in shares. Up to`} two more
        transactions turn it into {money.coin(loose.tokenId)?.name}, for a network fee in {network.coin}.
      </p>
      <button type="button" className={finishing ? undefined : "quiet"} onClick={() => void deposits.unwrap(loose.tokenId)}>
        Turn it into {money.coin(loose.tokenId)?.name}
      </button>
    </div>
  );
  const find = (
    <FindNotes
      recovery={recovery}
      open={open}
      busy={busy || unsettled !== undefined}
      lead={foundSpent !== undefined}
      onFind={() => {
        setLooking(true);
        void recovery.find();
      }}
    />
  );
  // In the step when it is the way on, or was asked for. Otherwise it is one of the wallet's other tools.
  const findHere = early ? made.length === 0 : looking || foundSpent !== undefined;
  const getPaid = <GetPaid links={links} open={open} lead={now === "fund"} asking={requesting} onAsk={setRequesting} />;

  const step = (
    <>
      <Pay withdrawals={withdrawals} own={own} holdings={holdings} open={open} free={free} onNetwork={onNetwork} onRegister={register} onRegistered={nowRegistered} />
      {early && choice}
      {early && coinChoice}
      {early && shown}
      <div role="status" className="progress">
        {working && (
          <>
            <h3>{(working.step === "checking" && CHECKING[state.task]) || STEPS[working.step]}</h3>
            <p>
              {working.step === "key-list"
                ? say("Keep this page open. The proof needs the pool’s public list of keys. It comes with the pool’s whole history, {history} on {chain}, so the first time can take minutes.")
                : working.step === "pool-record"
                  ? say("Keep this page open. {chain}’s free server no longer keeps this receipt, so Cutout looks for the transaction in the pool’s whole history, {history}. That can take minutes.")
                  : "Keep this page open. Each step crosses the mixnet, so this takes a minute or two."}{" "}
              <Elapsed since={working.startedAt} />
            </p>
          </>
        )}
        {!working && trouble && (
          <>
            <h3 className="bad">{say(trouble.title)}</h3>
            <p>{say(trouble.help)}</p>
          </>
        )}
        {registered && (
          <>
            <h3>This wallet is registered.</h3>
            <p>
              It can take a few minutes until 0xbow’s list of keys has it. Then go on below. Waiting longer also makes
              it harder to connect this step with the next one.
            </p>
          </>
        )}
      </div>
      <p role="status" className="hidden">
        {paid.arrived && `${money.held(BigInt(paid.arrived.note.value), paid.arrived.note.tokenId)} was paid to you inside the pool.`}
      </p>
      {!open && !working && (
        <div className="closed">
          <p>Open the tunnel to {early ? "read your balance and deposit" : "go on"}. Nothing is sent while it is closed.</p>
          <button type="button" className="quiet" onClick={goToTunnel}>
            Go to the tunnel
          </button>
        </div>
      )}
      {open && !working && unsettled && (
        <div>
          {!problem && <p>{WAITING_FOR[unsettled.purpose]} was sent, but there is no receipt yet.</p>}
          <button
            type="button"
            onClick={() => {
              // Registering takes two transactions, so finding the first one's receipt is not the end of it.
              if (state.task === "register") register();
              else void deposits.settle();
            }}
          >
            Check again
          </button>
        </div>
      )}
      {open && unregistered && (
        <div className="actions">
          <button type="button" onClick={register}>
            Register this wallet
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              deposits.dismiss();
            }}
          >
            Not now
          </button>
        </div>
      )}
      {now === "received" && receiptsOf(finished.slice(-1))}
      {finish}
      {(now === "approval" || now === "withdraw") && receiptsOf(holding)}
      {early && balance}
      {findHere && find}
      {/* Whoever came to pay is not asked to make a link of their own. */}
      {early && (!asked || paid.made.length > 0) && (
        <section className="or">
          <h3>Or get paid privately</h3>
          {getPaid}
        </section>
      )}
    </>
  );

  const behind = now === "received" ? finished.slice(0, -1) : finished;
  const tools = (
    <>
      {open && !unsettled && !out.offer && (
        <Send deposits={deposits} from={address} withdrewTo={withdrewTo} inPool={holding.length > 0} busy={busy} />
      )}
      {!busy && children}
    </>
  );
  const sent = transactions.some(({ sends, outcome }) => sends && outcome);
  return (
    <Journey
      now={now}
      tunnel={phase}
      tookBack={tookBack}
      paidIn={paidIn}
      title={TITLES[now]}
      step={step}
      ledger={
        <>
          {ledger}
          {(behind.length > 0 || sent) && (
            <LedgerGroup title="Behind you">
              {receiptsOf(behind)}
              <SentReceipts transactions={transactions} receipts={receipts} open={open} read={{ reading: state.reading, failed: state.receiptsFailed, again: () => void deposits.refresh() }} />
            </LedgerGroup>
          )}
          {!early && <LedgerGroup title="Get paid privately">{getPaid}</LedgerGroup>}
          <LedgerGroup title="Your wallet">
            {busy && <p>Locked until Cutout finishes what it is doing now.</p>}
            {!early && shown}
            {early ? (
              <>
                {!findHere && find}
                {tools}
              </>
            ) : (
              !busy && (
                <details className="ledger-more">
                  <summary>More with this wallet</summary>
                  {choice}
                  {coinChoice}
                  {balance}
                  {!findHere && find}
                  {tools}
                </details>
              )
            )}
          </LedgerGroup>
        </>
      }
    />
  );
}

const TITLES: Record<Stop, string> = {
  wallet: "Your wallet",
  fund: "Fund your address",
  deposit: "Deposit into the pool",
  approval: "Wait for approval",
  withdraw: "Withdraw or pay privately",
  received: "Out of the pool",
};

const CENT = 10n ** 16n;

/** Brings the tunnel's own control into view, where the cover traffic choice is offered too. */
function goToTunnel() {
  const control = document.querySelector<HTMLButtonElement>(".control button");
  control?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  control?.focus({ preventScroll: true });
}

function Address({ address, network }: { address: string; network: Network | undefined }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  return (
    <div className="address">
      <dl className="facts">
        <div>
          <dt>{network ? `Your deposit address, on ${network.name}` : "Your deposit address"}</dt>
          <dd>{address}</dd>
        </div>
      </dl>
      <button
        type="button"
        className="quiet"
        onClick={() => {
          navigator.clipboard.writeText(address).then(
            () => {
              setCopied("yes");
            },
            () => {
              setCopied("no");
            },
          );
        }}
      >
        {copied === "yes" ? "Copied" : "Copy"}
      </button>
      {copied === "no" && <p role="alert">This browser blocked copying. Select the address instead.</p>}
    </div>
  );
}

type BalanceProps = {
  account: AccountFacts | undefined;
  reading: boolean;
  failed: boolean;
  /** Reading it again is what to do next. */
  lead: boolean;
  onRead: () => void;
};

function Balance({ account, reading, failed, lead, onRead }: BalanceProps) {
  const { network, amount: own } = useNetwork();
  const { amount } = useMoney();
  const here = account && [own(account.balance), ...account.tokens.map(({ balance, tokenId }) => amount(balance, tokenId))];
  return (
    <div className="address">
      <dl className="facts">
        <div>
          <dt>Balance, ready to deposit</dt>
          <dd aria-live="polite">
            {account && here && `${here.join(" and ")} at block ${count(account.block)}, ${clock(account.readAt)}`}
            {!account && (reading ? "Reading…" : "Not read yet.")}
          </dd>
        </div>
      </dl>
      <button type="button" className={lead ? undefined : "quiet"} disabled={reading} onClick={onRead}>
        {reading ? "Reading…" : "Read again"}
      </button>
      {failed && !reading && (
        <p role="alert" className="bad">
          {network.name} did not answer through the tunnel. Read it again, or close the tunnel and open it again.
        </p>
      )}
    </div>
  );
}

type FundingProps = {
  coin: Coin;
  room: Room;
  /** It is to pay the opened link, which may need more than the pool's least. */
  forLink: boolean;
};

/** What has to arrive at the address before this coin can be deposited. */
function Funding({ coin, room, forLink }: FundingProps) {
  const { network, amount: own } = useNetwork();
  const { amount } = useMoney();
  const { least, most, fees, missing, missingFees } = room;
  const more = roundUp(missing, 4);
  if (network.testnet) {
    return (
      <p>
        Send some test ETH to the address above, then read the balance again; {own(roundUp(missing > PLENTY ? missing : PLENTY))} is
        plenty. Free faucets are listed on{" "}
        <a href="https://ethereum.org/developers/docs/networks/#sepolia" target="_blank" rel="noreferrer">
          ethereum.org
        </a>
        . That page and the faucet open outside the tunnel, so they can see your IP.
      </p>
    );
  }
  if (least === undefined) {
    return <p>The pool takes no new {coin.name} now. Choose another coin, or come back later.</p>;
  }
  const extra = own(roundUp(missingFees));
  if (missing === 0n) {
    return (
      <p>
        Your {coin.name} is here. The network fees are paid in {network.coin}, so also send at least {extra} to the address
        above, then read the balance again.
      </p>
    );
  }
  const some = most > 0n || (!coin.vault && missing < least + fees);
  const needed = `${amount(more, coin.tokenId)}${some ? " more" : ""}${missingFees > 0n ? ` and ${extra}` : ""}`;
  const linkNeeds = forLink && missing + most > least;
  return (
    <p>
      Send at least {needed} to the address above, on {network.name}, then read the balance again:{" "}
      {linkNeeds ? "that pays the link and the relayer’s fee" : `the pool takes ${amount(least, coin.tokenId)} or more`}
      {coin.vault ? (missingFees > 0n ? `, and the ${network.coin} pays the network fees` : "") : ", and the rest pays the network fees"}.
      Whoever sends it is linked to this address in public. Only the private withdrawal is hidden.
    </p>
  );
}

/** Enough to pay a link and the relayer, whose fee was 0.4% of the money it sent on BNB Chain (E-024). */
const enoughFor = (asked: bigint): bigint => roundUp((asked * 102n) / 100n, 3);
const PLENTY = 2n * 10n ** 15n;

type AmountProps = {
  coin: Coin;
  room: Room;
  /** What an opened link asks for in this coin. */
  asked: bigint | undefined;
  keysDone: boolean;
  /** Depositing is what to do next. */
  lead: boolean;
  onDeposit: (value: bigint) => void;
};

/** The usual first amount, or enough to pay the link and the relayer, but no more than is there. */
function suggested(coin: Coin, most: bigint, asked = 0n): string {
  const usual = readAmount(coin.firstAmount) ?? 0n;
  const enough = enoughFor(asked);
  const wanted = enough > usual ? enough : usual;
  return formatEther(wanted > most ? most : wanted);
}

function Amount({ coin, room, asked, keysDone, lead, onDeposit }: AmountProps) {
  const { network, amount: own } = useNetwork();
  const { amount } = useMoney();
  const { least = 0n, most, fees } = room;
  const [text, setText] = useState(() => suggested(coin, most, asked));
  const [problem, setProblem] = useState<string>();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const value = readAmount(text);
        if (value === undefined) setProblem(`Enter an amount like ${coin.firstAmount}.`);
        else if (value < least) setProblem(`The pool takes ${amount(least, coin.tokenId)} or more.`);
        else if (value > most) {
          setProblem(`${coin.vault ? "" : `Keep ${own(fees)} for network fees. `}The most you can deposit is ${amount(most, coin.tokenId)}.`);
        } else {
          setProblem(undefined);
          onDeposit(value);
        }
      }}
    >
      <label>
        Amount in {coin.name}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </label>
      {problem && (
        <p role="alert" className="bad">
          {problem}
        </p>
      )}
      <p>
        The deposit is public: anyone can see this address and the amount on {network.name}.
        {coin.vault
          ? keysDone
            ? " It takes two transactions: the first lets the pool’s router take exactly this amount."
            : " The first one takes four transactions: two register your pool keys, one lets the pool’s router take exactly this amount, and the last deposits it."
          : !keysDone && " The first deposit also registers your pool keys, so it sends three transactions."}
      </p>
      <button type="submit" className={lead ? undefined : "quiet"}>
        Deposit
      </button>
    </form>
  );
}

/** Money this device did not deposit itself. `asked` is what the link it was paid to asked for. */
type Elsewhere = Pick<Found, "kind" | "block" | "note"> & { asked?: { amount: bigint; tokenId: Hex } | undefined };
/** The transactions that took it back, and that turned the shares it came in back into the coin. */
type Made = Deposited & { takenBack: Hex | undefined; unwrapped: Hex | undefined; found?: Elsewhere };
type ReceiptsProps = {
  made: readonly Made[];
  /** The pool's record shows it spent, and this device did not do it. */
  isGone: (note: PendingNote) => boolean;
  /** The one that turned out to be spent when it was about to be sent. */
  foundSpent: Hex | undefined;
  receipts: ReadonlyMap<Hex, Receipt>;
  /** Whether receipts are being read now, and whether the last read went unanswered. */
  read: ReceiptRead;
  approvals: Approvals;
  open: boolean;
  onCheck: () => void;
  withdrawals: Withdrawals;
  address: string;
  /** Where this wallet's own address has sent money. */
  paidTo: readonly string[];
  /** Nothing new may be sent now. */
  busy: boolean;
  /** A payment link is open above, and paying it is what to do next. */
  second: boolean;
  /** The other private way out: paying somebody from inside the pool. */
  pay: ReactNode;
  onRegister: () => void;
  onRegistered: () => void;
  onTakeBack: (deposit: Hex, left: PendingNote | undefined, found: PendingNote | undefined) => void;
};

function Receipts({ made, isGone, foundSpent, receipts, read, approvals, open, onCheck, withdrawals, address, paidTo, busy, second, pay, onRegister, onRegistered, onTakeBack }: ReceiptsProps) {
  const money = useMoney();
  const out = useSyncExternalStore(withdrawals.subscribe, () => withdrawals.state);
  const { answers } = useSyncExternalStore(approvals.subscribe, () => approvals.state);
  // While a take-back is being confirmed, it is the receipt's only action.
  const [asking, setAsking] = useState<Hex>();
  const newestFirst = [...made].reverse();
  // Once, and never after a way out that everybody can see.
  const paysFrom = newestFirst.find(({ hash }) => hash !== foundSpent && answers.get(hash)?.approved)?.hash;
  return newestFirst.map(({ hash, note, takenBack, unwrapped, found }) => {
    const { tokenId } = note;
    const coin = money.coin(tokenId);
    const receipt = receipts.get(takenBack ?? hash);
    const { note: left, path } = remaining(note, out.withdrawals);
    const held = BigInt(left.value);
    const waiting = out.withdrawals.some((one) => one.deposit === hash && !one.outcome);
    const lost = !takenBack && held > 0n && (hash === foundSpent || isGone(note));
    const inPool = !takenBack && held > 0n && !lost;
    const wasPaid = found?.kind === "payment";
    const approved = answers.get(hash)?.approved;
    // A found note's figures come from the pool's history: asking for its receipt would name it.
    const amount = takenBack ? receipt?.returned : found ? { value: BigInt(note.value) } : receipt?.deposited;
    // The amount is the line's figure, raised on its own; the rest of the sentence follows it.
    const written = (units: bigint) => money.held(units, tokenId);
    const cashed = unwrapped && receipts.get(unwrapped)?.paid?.value;
    const back = coin?.vault && !unwrapped ? " left the pool, but is still in shares." : wasPaid ? " is at your address." : " is back at your address.";
    const [sum, rest] = takenBack
      ? [cashed ? money.about(cashed, tokenId) : amount ? written(amount.value) : wasPaid ? "A payment" : "A deposit", back]
      : held === 0n || lost
        ? [undefined, `This ${wasPaid ? "payment" : "deposit"} is ${lost || path.some(({ pays }) => pays) ? "spent" : "withdrawn"}.`]
        : amount
          ? [written(path.length > 0 ? held : amount.value), wasPaid && path.length === 0 ? " was paid to you inside the pool." : " is in the pool."]
          : [undefined, "A deposit from this wallet"];
    // The coin itself, as the chain recorded it, beside what its shares are worth now.
    const wentIn = receipt?.deposited?.paid ?? (coin?.vault ? undefined : receipt?.deposited?.value);
    // Registering this wallet spent some of it too, and gave nothing away.
    const spent = path.filter(({ registers }) => !registers);
    const asked = found?.asked;
    const inFull = coin && asked && BigInt(asked.tokenId) === BigInt(tokenId) && settles(coin, money.worth(BigInt(note.value), tokenId) ?? asked.amount, asked.amount);
    return (
      <article key={hash} className="receipt">
        <h3>
          {sum && <span className="sum">{unitWhole(sum)}</span>}
          {rest}
        </h3>
        {lost && hash !== foundSpent && (
          <p>
            The pool’s record shows it, but this device has no record of sending it. Another device with the same recovery
            phrase may have. If anything was left of it, that is listed on its own.
          </p>
        )}
        {asked && !inFull && (
          <p>
            This link was paid {written(BigInt(note.value))} of the {money.amount(asked.amount, asked.tokenId)} asked for.
          </p>
        )}
        {found && !takenBack ? (
          <Proof
            says={
              wasPaid
                ? "Found on this device in the pool’s public record, with a key only you have. Nobody was asked about it."
                : "Found with your recovery phrase in the pool’s public record, on this device. Nobody was asked about it."
            }
          >
            <dl className="facts">
              <InShares units={held} tokenId={tokenId} />
              <div>
                <dt>{FOUND_IN[found.kind]}</dt>
                <dd>{count(BigInt(found.block))}</dd>
              </div>
              <div>
                <dt>Transaction</dt>
                <dd>{hash}</dd>
              </div>
            </dl>
          </Proof>
        ) : receipt ? (
          <Proof says={<ReceiptSource receipt={receipt} />}>
            <dl className="facts">
              {(path.length > 0 || coin?.vault) && wentIn !== undefined && !takenBack && (
                <div>
                  <dt>Deposited</dt>
                  <dd className="amount">{unitWhole(money.amount(wentIn, tokenId))}</dd>
                </div>
              )}
              {inPool && <InShares units={held} tokenId={tokenId} />}
              {cashed && (
                <div>
                  <dt>Arrived</dt>
                  <dd className="amount">{unitWhole(money.amount(cashed, tokenId))}</dd>
                </div>
              )}
              <div>
                <dt>In block</dt>
                <dd>{count(receipt.block)}</dd>
              </div>
              {receipt.fee !== undefined && (
                <div>
                  <dt>Network fee</dt>
                  <dd className="amount">
                    <Fee wei={receipt.fee} />
                  </dd>
                </div>
              )}
              <div>
                <dt>Transaction</dt>
                <dd>{takenBack ?? hash}</dd>
              </div>
              {unwrapped && (
                <div>
                  <dt>Turned into {coin?.name} by</dt>
                  <dd>{unwrapped}</dd>
                </div>
              )}
            </dl>
          </Proof>
        ) : (
          <NoReceipt open={open} read={read} />
        )}
        <WithdrawalReceipts path={path} />
        {inPool && <ApprovalStatus hash={hash} approvals={approvals} open={open} wasPaid={wasPaid} onCheck={onCheck} />}
        {/* What was found out is said where it was asked for. */}
        {(inPool || (lost && hash === foundSpent)) && asking !== hash && (
          <Withdraw
            deposit={{ hash, note }}
            held={held}
            withdrawals={withdrawals}
            from={address}
            wasPaid={wasPaid}
            paidTo={paidTo}
            open={open}
            allowed={approved === true && !busy && !lost}
            second={second}
            onRegister={onRegister}
            onRegistered={onRegistered}
          />
        )}
        {hash === paysFrom && asking !== hash && pay}
        {/* For a payment this shows who paid, so it is only the way out when there is no private one. */}
        {inPool && open && !busy && !waiting && out.offer?.deposit !== hash && (!wasPaid || approved === false) && (
          <TakeBack
            wasPaid={wasPaid}
            asking={asking === hash}
            onAsk={(yes) => {
              setAsking(yes ? hash : undefined);
            }}
            coin={coin}
            amount={written(held)}
            exposes={spent.some(({ pays }) => !pays) || found?.kind === "change" ? "withdrawal" : spent.length > 0 ? "payment" : undefined}
            onConfirm={() => {
              onTakeBack(hash, path.length > 0 ? left : undefined, found?.note);
            }}
          />
        )}
      </article>
    );
  });
}

/** How the pool counts it, and what the chain said one of them is worth. Only for a coin it holds in shares. */
function InShares({ units, tokenId }: { units: bigint; tokenId: Hex }) {
  const { coin, rate, shares, amount } = useMoney();
  const known = rate(tokenId);
  if (!coin(tokenId)?.vault) return null;
  return (
    <div>
      <dt>Held in the pool as</dt>
      <dd>
        {unitWhole(shares(units, tokenId))}
        {known && (
          <>
            , each worth {unitWhole(amount(known.rate, tokenId))} at {clock(known.readAt)}
          </>
        )}
      </dd>
    </div>
  );
}

const FOUND_IN: Record<Found["kind"], string> = {
  deposit: "Deposited in block",
  change: "Left by a private withdrawal or payment, in block",
  payment: "Paid in block",
};

type TakeBackProps = {
  /** It came through a payment link, so it goes out to this wallet and not back to whoever deposited it. */
  wasPaid: boolean;
  asking: boolean;
  onAsk: (asking: boolean) => void;
  coin: Coin | undefined;
  amount: string;
  /** What was done privately with part of it. The pool would publish the note that links the two. */
  exposes: "withdrawal" | "payment" | undefined;
  onConfirm: () => void;
};

function TakeBack({ wasPaid, asking, onAsk: setAsking, coin, amount, exposes, onConfirm }: TakeBackProps) {
  const { network } = useNetwork();
  if (!asking) {
    return (
      <div className="actions">
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAsking(true);
          }}
        >
          {wasPaid ? "Take it out in public" : exposes ? "Take the rest back" : "Take this deposit back"}
        </button>
      </div>
    );
  }
  return (
    <div className="take-back" role="group" aria-label={wasPaid ? "Take it out in public" : "Take this deposit back"}>
      {exposes === "payment" && (
        <p>
          <strong className="bad">This would undo your private payment.</strong> The pool would publish a link
          between your address and that payment, and what is left shows how much you paid. To keep it private,
          withdraw the rest privately instead.
        </p>
      )}
      {exposes === "withdrawal" && (
        <p>
          <strong className="bad">This would undo your private withdrawal.</strong> The pool would
          publish a link between your deposit address and the address you withdrew to. To keep them
          apart, withdraw the rest privately instead.
        </p>
      )}
      {wasPaid ? (
        <p>
          The pool pays all {amount} to this wallet’s own address, whether or not the deposit it was paid from is
          approved. You pay the network fee, and the wallet is registered first if it is not yet. It is public, and it
          exposes whoever paid you: the pool publishes a link between your address and their deposit.
        </p>
      ) : (
        <p>
          The pool pays all {amount} back to your deposit address, whether or not 0xbow has approved it.
          You pay the network fee. It is public: anyone can see that this deposit went back to the address
          it came from.
        </p>
      )}
      {coin?.vault && (
        <p>
          It takes up to three transactions: the pool returns its shares, and the next two turn them into {coin.name}. All
          of them are paid for in {network.coin}.
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={onConfirm}>
          {wasPaid ? "Take out" : "Take back"} {amount}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAsking(false);
          }}
        >
          Keep it in the pool
        </button>
      </div>
    </div>
  );
}

function KeepSafe({ phrase, onLock }: { phrase: string; onLock: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <div className="actions">
        <button type="button" className="quiet" onClick={onLock}>
          Lock
        </button>
        <button
          type="button"
          className="quiet"
          aria-expanded={shown}
          onClick={() => {
            setShown(!shown);
          }}
        >
          {shown ? "Hide the recovery phrase" : "Show the recovery phrase"}
        </button>
      </div>
      {shown && (
        <ol className="words" aria-label="Recovery phrase">
          {phrase.split(" ").map((word, index) => (
            <li key={`${String(index)}${word}`}>{word}</li>
          ))}
        </ol>
      )}
    </>
  );
}
