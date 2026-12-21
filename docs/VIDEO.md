# Cutout — the video

**Thesis:** *No server sees both your IP and your withdrawal.*

One film of 2:24, under the Privacy Pools track's 3:00 limit. It shows the private flow on BNB Chain
mainnet, end to end, with the routing proof beside it. Judges may see only this, so it has to stand alone.

## The form

The product's own picture is two lights that never meet: amber for your IP, teal for the withdrawal, with
the word "Neither." between them. The film is built the same way. Amber marks whatever sees your IP, and
teal marks whatever sees the withdrawal. The two bars meet only on the end card, under "Neither."

- **Footage.** Real screen captures of the deployed app (<https://cutout-zeta.vercel.app>) in Chrome. The
  camera crops to the part that matters, so the text can be read in a 640 px embed.
- **Labels.** Every app shot carries a real-recording label with its network and date. A sped-up shot
  carries an "N× SPEED" badge, and the wait for approval is cut on a card that gives its times
  (18:29:49 → 18:56:42 UTC).
- **Captions.** Burned in, from word timings of the narration, so the film works muted. The same
  captions are uploaded as an .srt file.
- **Voice.** A synthetic narrator (ElevenLabs). The end card and the README say so.
- **Sound.** A quiet score synthesised for the film, lowered under the voice. The mix is normalised to
  -16 LUFS.
- **Built in code.** The film is composed in Remotion from the captures, so a change re-renders in
  minutes.

## Chapters

| Time | Chapter | On screen | Source |
|---|---|---|---|
| 0:00–0:11 | Hook | Card: "Privacy Pools hides which deposit paid you." Three servers appear one by one (BNB Chain RPC, 0xbow's approval service, 0xbow's relayer), each marked "sees your IP" in amber | type card |
| 0:11–0:20 | The claim | The deployed app's first screen: the thesis and the lens scene | capture, 2026-12-21 |
| 0:20–0:34 | 01 · Open the tunnel | The tunnel opens; the routing report lists each request, routed through the Nym mixnet | capture, 2026-12-21 |
| 0:34–0:46 | 02 · Deposit | 0.02 BNB deposited on mainnet, with the proof made on the device | builder's recording, 2026-12-21 (E-023) |
| 0:46–1:00 | 03 · Approval | Approval checked against the whole approved list on the device; a card for the 27 minutes cut; "Approved by 0xbow" | builder's recording (E-024) |
| 1:00–1:28 | **04 · Withdraw privately** (the decisive moment) | Withdraw to a new address; the review of what arrives and the relayer's fee; "0.01989875 BNB was withdrawn privately." | builder's recording (E-024) |
| 1:28–1:35 | The receipt | Card from the onchain receipt: block 140,693,735, sent by 0xbow's relayer, 0.01989875 BNB paid to the new address; the depositor's address appears 0 times | `docs/evidence/E-024-bsc-withdrawal-receipt.json` |
| 1:35–1:52 | 05 · Check it yourself | /measure.html: an echo service sees you directly and a Nym exit through Nym; three BNB Chain requests timed each way. No address is shown | capture, 2026-12-21 (E-022) |
| 1:52–2:05 | 06 · No way around it | "Try a direct request", refused by the browser. Then a real failure on mainnet: the tunnel stopped answering, and "Nothing was deposited." | capture and builder's recording, 2026-12-21 |
| 2:05–2:15 | What Cutout doesn't hide | Card: the deposit is public; amounts and timing can be matched; the first hop sees your IP, but never a wallet request | type card |
| 2:15–2:24 | End card | The two bars meet under "Neither."; the thesis, the URL, the repo and the voice disclosure | type card |

## Never on screen

The recovery phrase, the password, any IP address, the MetaMask seed or private-key screens, other tabs,
notifications or bookmarks. Every frame of the master is checked before upload.

## Deliberately not in this video

Restore from the phrase, sending from the wallet's address, Sepolia, the cover-traffic setting, the
seven-step route in detail, and the architecture. Each is covered in the README.

## Before upload

- [ ] Every number read off the screen or the receipt, never from this script
- [ ] Length under 3:00, measured with ffprobe; the README states the real length
- [ ] Captions exported as .srt and uploaded with the video
- [ ] Contact sheet checked: no IP, no phrase, no black frame, all text readable
- [ ] Played logged out, in a private window
