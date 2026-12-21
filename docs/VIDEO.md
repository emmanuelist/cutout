# Cutout — the video

**Thesis:** *No server sees both your IP and your withdrawal.*

One film, under 3:00 (the Privacy Pools track's limit; target 2:40). It is the private flow on BNB Chain,
end to end, with the routing proof beside it. Judges may see only this, so it stands alone.

## The form

The product's own picture is two lights that never meet: amber for your IP, teal for the withdrawal, and
the word between them, "Neither." The film is built the same way. Every chapter opens on a strip of the
two colours and says which side that moment belongs to: amber when something sees your IP, teal when
something sees the withdrawal. The two strips meet only on the end card, under "Neither."

- Real captures of the deployed app in a browser frame with the live URL visible; the camera zooms to the
  part that matters so text reads in a 640 px embed.
- Every shot labelled: "REAL RECORDING · BNB CHAIN MAINNET · <date>" or "SEPOLIA TEST NETWORK". Waits are
  cut, and every cut is labelled with the time it removed ("4 min later").
- Captions carry the story, so it works muted.
- **Voice: undecided (builder's call).** Options: the builder's own voice; type only, with a sound bed;
  or a synthetic voice, disclosed in the README. Recommended: the builder's voice.

## Chapters

| Time | Chapter | On screen | Caption | Source |
|---|---|---|---|---|
| 0:00–0:10 | Hook | Card: three names light amber one by one: RPC · approval service · relayer | "Privacy Pools hides which deposit paid you. These three still see your IP." | type card |
| 0:10–0:22 | The claim | The first screen: the thesis, then the lens scene settling on "Neither." | "No server sees both your IP and your withdrawal." | capture, deployed app |
| 0:22–0:40 | 01 · Open the tunnel | Open the tunnel; the routing report fills with rows marked "Nym mixnet" | "Every wallet request goes through Nym, or is not sent." | new capture |
| 0:40–1:05 | 02 · Deposit, on BNB Chain | Deposit 0.02 BNB; key registration and the proof run; "0.02 BNB is in the pool." Cut to BscScan: block 140,689,053 | "A real deposit on BNB Chain mainnet. Deposits are public by design." | builder's recording, 2026-12-21 (E-023) |
| 1:05–1:20 | 03 · Approval | "Checking approval…" with the line about downloading the whole list; the dot turns teal | "It downloads 0xbow's whole list and looks on the device. Asking about one deposit would name it." | builder's recording, when approved |
| 1:20–1:55 | **04 · Withdraw privately** (the decisive moment) | The review: what arrives, at the new address, the relayer's fee. Confirm. "was withdrawn privately." Cut to BscScan: sent by 0xbow's relayer; zoom to the sender | "The relayer sends it. Your address never appears. And no server saw your IP ask." | builder's recording **[pending E-024]** |
| 1:55–2:15 | 05 · Check it yourself | /measure.html: the echo service sees a different address through Nym; three timings each way | "Through Nym, the echo service sees someone else." | new capture |
| 2:15–2:30 | 06 · No way around it | "Try a direct request" refused by the browser; then the real failure: "Nothing was deposited." and "Tunnel down" | "If the tunnel drops, nothing is sent. Ever." | new capture + builder's recording, 2026-12-21 (failed closed) |
| 2:30–2:40 | What still leaks | One card: the deposit is public; amounts and timing; the first hops see your IP but no request | "What Cutout does not hide." | type card |
| 2:40–2:50 | End card | The two strips meet under "Neither." Then the thesis, the URL and the repo | "No server sees both your IP and your withdrawal." | type card |

## Still to film

1. The private withdrawal on BNB Chain, from the review to "withdrawn privately" (after approval).
2. Opening the tunnel with the routing report in frame (any time; nothing moves).
3. /measure.html, a full run (direct requests from the recording machine: the builder's IP is on screen
   only as "different", never as an address. Check every frame).
4. "Try a direct request" in the routing report.

Already recorded by the builder: the failed-closed attempt and the BNB Chain deposit (2026-12-21).

## Never on screen

The recovery phrase, the password, any IP address, the MetaMask seed or private-key screens, other tabs,
notifications, bookmarks. Check every frame of every recording before it goes in.

## Deliberately not in this video

Restore from the phrase, sending from the wallet's address, Sepolia, the cover-traffic setting, the
seven-step route in detail, the architecture. Each is in the README for anyone who wants it.

## Before upload

- [ ] Every number read off the screen in that shot, never from this script
- [ ] Length under 3:00, measured with ffprobe; the README states the real length
- [ ] Captions exported as .srt and uploaded with the video
- [ ] Contact sheet checked (no two neighbouring tiles alike, no tile of unreadable page text)
- [ ] Played logged-out in a private window
