# Design

The authority for every Cutout screen. Chosen in D-011; change it with a new decision.

![The first screen on desktop](design/chosen-desktop.png)

## Direction: the handoff

Light means knowledge. Amber light is your IP and stops at the first of three glass lenses, the Nym mix
layers. Sealed packets cross the dark. Teal light, the withdrawal side, starts only past the exit. The word in
the dark is "Neither."

- **Signature:** the lens scene. Each moving packet is a recorded request. A replay says it is a replay. A waiting packet
  stays among the mix layers, because the app cannot see where it is (D-017).
- **Motion changes:** packets cross by different routes and drift in four ways while they wait. The light on the glass
  moves in three ways, 5.5 s each. Opening, answered, failed and down each look different (D-021).
- **Accuracy:** the page host, the Nym directory and the entry gateway see your IP. The RPC, the approval service
  and the relayer are separate branches from the exit. Only the relayer leads to BNB Chain.
- **Tunnel down:** the lenses go dark, packets stop, and the screen says nothing was sent and how to reconnect.
- **Withdrawal:** progress first (Quoted, Proving, Relayed, Confirmed), a countdown showing time remaining, and a
  way to stop before the relay.

## Tokens

| Role | Value | Meaning |
|---|---|---|
| ground | `oklch(.135 .018 262)` | the page |
| text / dusk | `oklch(.96 .008 85)` / `oklch(.78 .018 258)` | reading / supporting text |
| amber | `oklch(.81 .155 66)` | sees your IP |
| tide | `oklch(.84 .115 192)` | sees the withdrawal side |
| hand | `oklch(.58 .025 258)` | sees neither; control borders |
| doused | `oklch(.74 .16 28)` | tunnel down, blocked or failed, always with a word |
| glass | `oklch(.19 .02 260)` | the face of inputs, quiet buttons and wells |
| rule | `oklch(.32 .02 258)` | dividers, the route line, a stop not yet reached |

Type: Truculenta for headlines and verdicts, Atkinson Hyperlegible Next for reading, Fragment Mono for recorded
values. All are SIL OFL 1.1 and self-hosted.

## Rules

- Design at 375 px first, then 1440 px; no sideways scroll from 320 px. Screenshot 375 and 1440 before a commit.
- Sizes are rem with `clamp()`. Body text is at least 1rem on phones; nothing is under 0.75rem.
- Contrast meets WCAG 2.2 AA. Colour is never the only signal. Tap targets are at least 44 px.
- The scene has a text equivalent in HTML. The whole flow works by keyboard with visible focus.
- Continuous motion can be paused. Under `prefers-reduced-motion` the scene is a still frame.
- Lines never cross a label. Every value says where and when it was read.
- Whatever says "Keep this page open" also keeps the screen on, until it is done (D-039).

## Components

### The wallet journey (D-026)

Below the scene the wallet is one route, not a stack of panels: a line of stops, the one step being taken
raised on its own, and everything finished folded into a ledger. From 64rem the slab (up to 46rem) and the
ledger (at least 18rem) sit side by side under the full-width route; below that the ledger follows the slab.

**The route.** Seven stops in order: Tunnel, Wallet, Fund, Deposit, Approval, Withdraw, Received. Each is an
18 px ring (2 px border) on a 2 px line in rule grey; the line on to the next stop turns white once a stop is behind you.

| Mark | Looks like | Means |
|---|---|---|
| done | filled white dot, white name, white line onward | passed |
| now | white ring with a second ring 3 px out (40 % of its colour), bold name | you are here |
| next | rule-grey ring, dusk name | not yet |
| private | ring outlined in tide (55 % tide into rule); tide ring when it is now | Withdraw and Received, the withdrawal side |
| down | doused ring, name reads "Tunnel down"; the phone line says so too | the tunnel is down; never colour alone |
| skipped | dashed hand ring, name struck through in hand | Approval and Withdraw after a take-back; Fund and Deposit when the money came through a payment link |

- The step comes from where the money is, never from the order: withdraw if a deposit in the pool is
  approved, approval if one is in the pool, deposit while one is being made, received once all is out,
  deposit if the address holds funds, otherwise fund.
- The tunnel stop shows the tunnel's real state (open is done, down is down, anything else is not yet), so a
  dropped tunnel appears on the route.
- A take-back is public: Approval and Withdraw are marked skipped and no stop keeps the private outline.
- Every mark also has words for screen readers (", done", ", you are here", ", skipped, the deposit was taken
  back"); the current stop carries `aria-current="step"`.
- Under 34rem the names are hidden and the dots tighten; one dusk line under the route says "Step n of 7: X."
  and what comes after. From 34rem the names show and that line does not.

**The step slab.** The wallet's one raised surface, except for a payment request laid on it (below): 1px rule border, 1.5rem corners, padding
`clamp(1.25rem, 4.5vw, 2.25rem)`, a glass gradient (`linear-gradient(172deg, oklch(.215 .022 260),
oklch(.165 .02 262) 75%)`) and a layered shadow: `0 1.75rem 3rem -1.25rem oklch(0 0 0 / .65), 0 .25rem .75rem
-.25rem oklch(0 0 0 / .4), inset 0 1px 0 oklch(1 0 0 / .07)`. Its title is the step's h2 in Truculenta. On
Withdraw and Received it takes the withdrawal side's light (border 38 % tide into rule, gradient from
`oklch(.225 .035 215)`), unless the money was taken back.

**The slip (D-034).** A payment link is one object seen from two sides: cut out of one wallet, handed to
another. Both sides show the same amount (Truculenta, `clamp(2.25rem, 1.6rem + 3vw, 3.25rem)`) and the same
short code on one line, inside a 2px dashed edge, half tide into rule, because the money never leaves the
private side. Corners are 0.375rem: it is cut paper, not a card.

- **The maker sees the hole it left:** darker than the page, with an inner shadow at its top edge.
- **The payer sees the piece:** raised, with the withdrawal side's gradient and a shadow under it. The check
  before paying is its lower half, under a second dashed cut, never a box inside the box.
- Opening a link puts focus on its title and turns the edge full tide. A damaged or expired link takes a
  doused edge, always with words.

**The coin (D-037).** On BNB Chain a second pair of choices sits under the network, drawn the same way: BNB or
USDT. Nothing else on the step is doubled; its words, its amount and its button follow the coin. An opened link
chooses its own coin, and the user can still change it. A link being made starts on USDT.

- Under USDT one sentence says that the pool lends it on Aave, that it is only as safe as those contracts, and
  that network fees are paid in BNB.
- The pool counts USDT in shares, and nobody has to think in them. What was typed or asked for shows exactly. A
  figure worked out from the rate shows four decimals, or two digits when it is under a thousandth. "All of it"
  shows the least that can arrive. The shares, what one is worth and when that was read are rows under Proof.
- **Registering first.** A payee the pool does not know gets a review of its own before the withdrawal: the
  address that is shown, the fee, what stays. It never names where the money goes next. Afterwards one sentence
  says that waiting makes the two steps harder to connect.
- **The last step of a take-back.** USDT comes out as shares, so the receipt says it is still in shares and
  Received leads with "Turn it into USDT". Both go once it is done.

**Money that is already spent (D-038).** The pool's record outranks this device's. When it shows a deposit as
spent and this device did not do that, the card says "This deposit is spent." and offers nothing for it. If this
comes out while withdrawing or paying, the card stays in place, the message says that it cannot happen, and the
search with the 12 words is the step's one highlighted button. A search shows its progress in the step, wherever
it was started from.

**The ledger.** Flat groups, each under a 1px rule line with a smaller Truculenta h3, quieter than the slab:

- **Your connection:** the tunnel's facts when open; one sentence for closed, opening or down, in doused when down.
- **Behind you:** finished receipts and sent transactions, shown only once there are some. On Received the
  latest receipt stays in the slab and the earlier ones move here.
- **Get paid privately:** making links and what became of them. While there is no money in the pool yet it
  sits in the slab instead, as "Or get paid privately", and is left out for someone who came to pay.
- **Your wallet:** the address row, then the wallet's tools. Before money is in the pool (Fund, Deposit) the
  tools sit open; after, they fold into a "More with this wallet" disclosure, its summary styled as a quiet button (44 px, hand border, glass) with a two-border chevron that turns up when open. While the
  wallet is at work the group says "Locked until Cutout finishes what it is doing now." and hides its tools.

### Journey rules

- One primary (filled, white) button per step, at the slab. Opening a second form there makes the first
  one's button quiet, and a problem that must be solved first hides the form it interrupts. Buttons in the
  ledger are always quiet (glass face, hand border, 44 px), whatever they are elsewhere.
- On Fund the primary is "Read again", until something comes before it: an open form, the copy button of a link
  that waits to be paid, or the "Switch to" button of a payment request for the other network.
- The private ways out come first: withdraw, then pay somebody. The take-back, which everybody can see, is last.
- What is happening now is news inside the slab: progress headings are Atkinson 700 at 1.0625rem, never a
  second Truculenta title.
- An amount breaks between its number and its unit, never inside either (`.facts dd.amount`); other recorded
  values may break anywhere. Where a receipt's facts sit beside each other, they wrap, and a hash gets a line of
  its own.
- Tide on the route and the slab means the private side only; a public step never wears it.

### The site around the app (D-030)

Plain HTML, readable before any script runs, in Read mode: type and the claim's two colours carry it,
not surfaces. No raised slabs here; the step slab stays the wallet's one raised surface.

- **Header:** the mark, then How it works, Proof, Routing check, Source in dusk, 44 px tall. On a phone
  the links sit in one row under the mark.
- **Sections** open on a 1px rule with a Truculenta h2, like the routing report.
- **One payment, four marks** (D-041): the first section after the wallet, the video's motif as a table.
  A mark left behind is a solid amber bar with its words in Truculenta on ground; the same mark cut out
  is a dashed 1.5px tide outline with what stands there in Fragment Mono. Fill, line and words tell the
  two apart without colour. A 1px rule sets the fourth mark, the IP, apart from the three on the chain.
  Flat: no glow, no motion. Under 40rem each mark is a block, its two answers side by side, each labelled.
- **Who sees what:** a table; "Sees it" is bold with a filled dot, amber in the IP column and tide in the
  withdrawal column; "No" is hand. Under 40rem each party becomes a block with its two answers side by
  side, each labelled above. It ends on "No row has both." in Truculenta.
- **Judging lines:** each scored criterion is an Atkinson 700 heading in quotation marks, 1.125 to
  1.25rem; a requirement that belongs to it is a second quoted heading at 1rem. The answer is in dusk
  beside a 2px hand rule, then a "Check:" line of links. From 68rem the answers pair up in two columns:
  a track's own requirement takes a full row, and the longest answer stands beside two shorter ones.
  The SDK's calls are a table like the one of outbound hosts, with where each is proven in mono.
- **What could still leak:** a list, each item beside a 2px doused rule, its lead in bold text colour.
- **Footer:** static, on both pages, closing on the scene's verdict. One line crosses the page: amber
  from the left stops at a gap where three thin lenses stand (amber rim, plain, tide rim), and tide runs
  on to the right; where scroll-driven animation exists and motion is allowed, both lights reach the
  glass as the footer scrolls in. Then "Neither." in Truculenta, up to 10rem, and one sentence naming
  every party in the colour of what it sees (amber IP, text for neither, tide withdrawal side), each a
  bold word so colour is never the only signal. Links in three groups (Use, Check, Source) under small
  mono labels in hand, 44 px tall, two across from 320 px and three across from 60rem. A last line
  over a 1px rule: the mark, the build commit in mono, the licence and the Sepolia-only sentence.
