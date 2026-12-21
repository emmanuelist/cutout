import type { NoteEvent } from "../sdk";
import type { History } from "./recovery";

/** Blocks, both ends included, as the approval service reads `since` and `until`. */
export type Range = { from: bigint; to: bigint };
/** One answer from the service. `hasMore` means it held back part of the range. */
export type Page = { events: NoteEvent[]; hasMore: boolean };

/** About 130 KB of notes: small enough to cross a slow mixnet line well inside its time limit. */
export const PAGE_NOTES = 200;

/**
 * Cuts the pool's note list into block ranges of about `most` notes each, counted from the public
 * history: one note per deposit, one per output of a withdrawal. The ranges run from block zero to
 * the history's last block without a gap, and every wallet plans the same ones, so asking for
 * them all says nothing about when this wallet was used. A block is never cut in two.
 */
export function plan(history: History, most = PAGE_NOTES): Range[] {
  const perBlock = new Map<bigint, number>();
  const count = (block: string | null, notes: number) => {
    if (block) perBlock.set(BigInt(block), (perBlock.get(BigInt(block)) ?? 0) + notes);
  };
  for (const { blockNumber } of history.deposits) count(blockNumber, 1);
  for (const { blockNumber, outputCommitments } of history.transacts) count(blockNumber, outputCommitments.length);

  const last = BigInt(history.snapshotBlockNumber);
  const ranges: Range[] = [];
  let from = 0n;
  let held = 0;
  let end = -1n;
  for (const block of [...perBlock.keys()].sort((a, b) => (a < b ? -1 : 1))) {
    if (block > last) break;
    const notes = perBlock.get(block) ?? 0;
    if (held > 0 && held + notes > most) {
      ranges.push({ from, to: end });
      from = end + 1n;
      held = 0;
    }
    held += notes;
    end = block;
  }
  ranges.push({ from, to: last });
  return ranges;
}

/**
 * Downloads every range in turn. A range that fails is asked once more (a public read: asking
 * again shows nothing new), and a second failure stops the whole download, because a search over
 * a list with a hole could miss money. A range the service answered only in part is split in two.
 */
export async function downloadPages(
  ranges: Range[],
  get: (range: Range) => Promise<Page>,
  progress: (done: number, of: number) => void = () => undefined,
): Promise<NoteEvent[]> {
  const queue = [...ranges];
  const events: NoteEvent[] = [];
  let done = 0;
  progress(done, queue.length);
  for (let range = queue.shift(); range; range = queue.shift()) {
    const asked = range;
    const page = await get(asked).catch(() => get(asked));
    if (page.hasMore) {
      if (asked.from >= asked.to) throw new Error(`The list for block ${asked.to.toString()} did not arrive whole`);
      const middle = (asked.from + asked.to) / 2n;
      queue.unshift({ from: asked.from, to: middle }, { from: middle + 1n, to: asked.to });
    } else {
      events.push(...page.events);
      done++;
    }
    progress(done, done + queue.length);
  }
  return events;
}
