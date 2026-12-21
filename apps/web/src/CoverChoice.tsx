import type { Cover } from "./net/tunnel";

/**
 * Constant cover traffic is opt-in: it needs about 98 KB/s of upload, and on slower lines the
 * tunnel opens but its requests time out (E-008). What servers see is the same either way.
 */
export function CoverChoice({
  cover,
  onChange,
  disabled = false,
}: {
  cover: Cover;
  onChange: (cover: Cover) => void;
  /** While a tunnel is opening or open: it stays on screen, showing the mode in use, so nothing below jumps. */
  disabled?: boolean;
}) {
  return (
    <label className="lighter">
      <input
        type="checkbox"
        checked={cover === "full"}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked ? "full" : "light");
        }}
      />
      Constant cover traffic, for fast connections
      <small>
        {cover === "full"
          ? "Sends decoy traffic all the time, about 98 KB/s of upload, so someone watching your internet line cannot tell when you send a request. On a slower line, requests time out."
          : "Off: about 18 KB/s of upload. Someone watching your internet line could tell when you send a request, but not what or where. Servers see the same either way."}
      </small>
    </label>
  );
}
