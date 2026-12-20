import { useEffect, useState } from "react";

const SLOW_AFTER_MS = 30_000;

/** Shown while part of the app is downloading. A stalled download never fails, so after a while it offers a way out. */
export function StillWaiting({ note }: { note: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSlow(true);
    }, SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return (
    slow && (
      <div role="alert">
        <p>This is taking longer than it should. Your connection may have stalled. {note}</p>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            location.reload();
          }}
        >
          Reload the page
        </button>
      </div>
    )
  );
}
