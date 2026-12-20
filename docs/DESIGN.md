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

Type: Truculenta for headlines and verdicts, Atkinson Hyperlegible Next for reading, Fragment Mono for recorded
values. All are SIL OFL 1.1 and self-hosted.

## Rules

- Design at 375 px first, then 1440 px; no sideways scroll from 320 px. Screenshot 375 and 1440 before a commit.
- Sizes are rem with `clamp()`. Body text is at least 1rem on phones; nothing is under 0.75rem.
- Contrast meets WCAG 2.2 AA. Colour is never the only signal. Tap targets are at least 44 px.
- The scene has a text equivalent in HTML. The whole flow works by keyboard with visible focus.
- Continuous motion can be paused. Under `prefers-reduced-motion` the scene is a still frame.
- Lines never cross a label. Every value says where and when it was read.
