# Cutout — the video

**Thesis:** *No server sees both your IP and your withdrawal.*

One film of 2:19 (138.63 s by ffprobe), under the Privacy Pools track's 3:00 limit: <https://youtu.be/y1V9nI8j984>.
It follows one private payment from the link to the money, on Sepolia, a test network. Then it shows the deposit and the
private withdrawal made with real money on BNB Chain mainnet. Judges may see only this, so it has to stand alone.

It replaces the first film (2:46, <https://youtu.be/Ak5i4OaZXMA>), which was made on 2026-12-21, before one person could
pay another through a link.

## The form

A payment leaves four marks: who paid, who was paid, how much, and the IP of whoever asked. The film opens by drawing them
as four amber bars, and keeps them in the corner. Each one is cut out, and turns teal, when the recording has shown that it
is gone. The colours are the app's own: amber for what gives you away, teal for the private side.

- **Footage.** Real screen captures of the deployed app (<https://cutout-zeta.vercel.app>). The Sepolia payment was made by
  a script that clicks through the live site as a person would, with real transactions. Both wallets are ours, and the end
  card says so. The payee's window has a phone's size; it is not a phone. The BNB Chain parts are the builder's own
  recordings from 2026-12-21. Nothing covers the footage; a ring marks each press.
- **Labels.** Every recording of money moving carries its network and date, and footage that is sped up carries its speed.
  The two longest waits are marked where they are cut: the pool's history on Sepolia, and 0xbow's approval on BNB Chain
  (its times are in E-024). A shorter one is not marked: about 1¾ minutes between the payer's tunnel opening and the
  review, while the wallet read the pool and asked for the fee. The routing report was recorded just after the payment, so
  that it lists the payment's own requests.
- **Captions.** 53, in their own band below the footage, from the word timings of the narration, so the film works muted.
  The same captions are exported as an .srt file.
- **Voice.** A synthetic narrator (ElevenLabs). The end card and the README say so.
- **Sound.** A quiet score and effects synthesised for the film, each effect cued to what happens on screen. The master is
  normalised linearly to -16 LUFS, with peaks below -2 dBTP.
- **Built in code.** The film is composed in Remotion from the captures, so a change re-renders in minutes.

## Chapters

| Time | On screen | Source |
|---|---|---|
| 0:00–0:10 | "Pay someone on BNB Chain, and you leave four marks." The four bars fill as they are named | drawn |
| 0:10–0:19 | The deployed app's first screen: the thesis and the lens scene | capture, 2026-12-24 |
| 0:19–0:27 | The person being paid makes a link for 0.001 test ETH. The link says nothing about who they are | capture, Sepolia, 2026-12-24 (E-035) |
| 0:27–0:37 | The payer opens the link, then the tunnel. The IP mark is cut out | capture (E-035) |
| 0:37–0:44 | The routing report: every wallet request went over the Nym mixnet | capture (E-035) |
| 0:44–0:50 | The review: what they receive, the relayer's fee and what stays in the pool | capture (E-035) |
| 0:50–1:05 | **The decisive moment.** Both screens at once: the payer pays, and the money appears on the other screen | capture (E-035) |
| 1:05–1:19 | The same payment as the chain recorded it: sent by 0xbow's relayer, to the pool, value 0. Searched for the payer, the payee and the amount: 0 found each | [receipt](evidence/E-035-sepolia-payment-receipt.json) and [transaction](evidence/E-035-sepolia-payment-tx.json) |
| 1:19–1:24 | "Neither." The other three marks are cut out | drawn |
| 1:24–1:35 | The payee withdraws 0.0004 test ETH to an address that had never been used | capture (E-035) |
| 1:35–1:47 | With real money on BNB Chain mainnet: 0.02 BNB in, approved by 0xbow, 0.01989875 BNB out to a new address | builder's recording, 2026-12-21 (E-023, E-024) |
| 1:47–1:55 | The routing check: an echo service sees a different address through Nym (both stay hidden) | capture, 2026-12-21 (E-025) |
| 1:55–2:01 | "Try a direct request", refused by the browser | capture, 2026-12-21 (E-022) |
| 2:01–2:09 | What stays visible: the deposit and who made it; amounts and timing, if they match; your IP, to Nym's first hop | drawn |
| 2:09–2:19 | The thesis, the address, whose wallets they are, and the voice disclosure | drawn |

## What is said

Every word of the narration, from the film's own captions, with the time each part starts. What is on screen at each time
is in the [chapters](#chapters).

| From | Narration |
|---|---|
| 0:00 | Pay someone on BNB Chain, and you leave four marks. Who paid. Who was paid. How much. And your IP, with every server your wallet asks. |
| 0:10 | Cutout cuts them out. It’s a wallet for private payments, where no server sees both your IP, and your withdrawal. |
| 0:19 | Here is one payment, start to finish, on a test network. The person being paid makes a link. It doesn’t say who they are. |
| 0:27 | The payer opens it. First, a tunnel. From here, every request the wallet makes crosses the Nym mixnet, or it isn’t sent. |
| 0:37 | The chain, 0xbow, the relayer: they see a Nym exit, never your IP. |
| 0:44 | They deposited earlier, in public, and 0xbow approved it. |
| 0:48 | Now, they pay. The proof is made on this computer, and 0xbow’s relayer carries it to the chain. |
| 1:00 | And on the other screen... it’s there. |
| 1:05 | This is that payment, as the chain recorded it. Sent by the relayer. To the pool. Value: 0. Search it for the payer. For the one who was paid. For the amount. |
| 1:19 | Nothing. The chain shows neither of them. Nor the amount. |
| 1:24 | To spend it, they withdraw to a brand-new address, through the relayer again. |
| 1:35 | And with real money, on BNB Chain: 0.02 BNB in. Approved by 0xbow. Then out, to a new address, and the depositor appears nowhere in it. |
| 1:47 | Check it yourself. Directly, an echo service sees your IP. Through Nym, it sees an exit. And a request that tries to skip the tunnel is refused by the browser. |
| 2:01 | What it can’t hide: the deposit is public, and amounts and timing can give you away. |
| 2:09 | Cutout. No server sees both your IP and your withdrawal. |

The end card says: "Cutout, a Privacy Pools wallet for BNB Chain that sends every wallet request over the Nym mixnet. Both
wallets in this film are ours. Narration: synthetic voice."

## Never on screen

The recovery phrase, the password, any IP address, the builder's GitHub, the browser's toolbar and extensions, MetaMask's
secrets, other tabs, notifications or bookmarks.

## Deliberately not in this video

- **A payment between two people on BNB Chain.** None has been made with real money, and the film says "on a test network"
  before the payment starts.
- **USDT.** It has been rehearsed on a private copy of BNB Chain, not with real money.
- Taking a deposit back, sending, restoring from the phrase, the cover-traffic setting and the architecture. Each is in the
  README.

## Checks, 2026-12-25

- [x] Every sentence spoken or shown is covered by the claims table in [EVIDENCE.md](EVIDENCE.md) (C-16)
- [x] Length under 3:00, measured with ffprobe; the README states the real length
- [x] Frames looked at every three seconds: no IP address, no phrase, no missing picture; no black gap in the whole film
- [x] The finished soundtrack put through speech-to-text: all 277 words of the script were heard over the music
- [ ] Played signed out, in a private window, with the captions showing (the builder)
