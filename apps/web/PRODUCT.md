# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary, and who the journey is designed for first (builder's decision, 2026-12-21):** a first-timer who
  has never used Privacy Pools or Nym, often on a phone, arriving cold, often someone with only a few
  minutes. Every step must say what happens and why. A returning user must still reach their money directly.
- **The user the product serves:** someone on BNB Chain who wants to move money to a fresh address without the
  RPC, the approval service or the relayer learning their IP. Comfortable with wallets; not a network engineer.

## Product Purpose

Cutout is a Privacy Pools v2 wallet for BNB Chain that sends every wallet request over the Nym mixnet. Privacy
Pools hides the onchain link between a deposit and a withdrawal; Cutout hides the IP from every server that
helps with it. Success: no server sees both your IP and your withdrawal, and the user can see that it is true.

- Thesis, verbatim: **No server sees both your IP and your withdrawal.**
- Context line, verbatim: **Cutout — a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet.**

## Positioning

The only wallet where every request (RPC, approval service, relayer, circuit files) goes through one routed
fetch over Nym, under an enforced CSP, failing closed, with a live routing report written by the code that
sends each request. Its own wallet, so even the deposit leaves through Nym.

## Operating Context

The journey, in order: open the Nym tunnel → make or restore a wallet (12 words, sealed on the device with a
password) → fund its address → deposit into the pool (public) → wait for 0xbow's approval → withdraw privately
to a new address through the relayer → money back (a take-back of a deposit, or sending what is left at the
address). Any step can fail on the mixnet; every failure says what happened and offers a way out.

## Capabilities and Constraints

- Networks: BNB Chain (real BNB, pool minimum 0.02 BNB) and Sepolia (free test ETH). The wallet opens on
  BNB Chain; Sepolia is offered as the way to try it free (builder's decision, 2026-12-21). Deposits and
  withdrawals are proven on Sepolia; on BNB Chain only what moves no money is proven so far.
- Static single-page app, no backend. Every value comes from the chain, 0xbow's services or the user's sealed
  local state. No mocks, no demo mode.
- The approval time on BNB Chain is unknown. A first deposit sends three transactions. A withdrawal's quote
  lasts 60 s. Downloads through the mixnet take minutes on a slow line.
- Terms: "tunnel" (the Nym connection), "deposit", "approval", "private withdrawal", "take back" (ragequit),
  "recovery phrase".

## Brand Commitments

The name Cutout: the go-between who lets two parties exchange something without meeting. The design direction
and tokens are in `docs/DESIGN.md` (D-011): light means knowledge; amber sees your IP, teal sees the
withdrawal side. The lens scene is the signature.

## Evidence on Hand

Real receipts and runs in `docs/EVIDENCE.md` and `docs/evidence/`. No users, testimonials or audits exist; do
not invent any.

## Product Principles

1. Show, never assert: every value says where and when it was read.
2. Fail closed and say so: nothing is sent when the tunnel is down.
3. Honest about what is public: the deposit and its funding are public; only the withdrawal is hidden.
4. The user never needs a server's word about their own money.

## Accessibility & Inclusion

WCAG 2.2 AA; keyboard throughout with visible focus; 44 px targets; motion pausable and still under
reduced motion; colour never the only signal.
