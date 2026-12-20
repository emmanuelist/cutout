import { useEffect, useState } from "react";

/** Counts up once a second. Hidden from screen readers, which would otherwise read every tick. */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return <span aria-hidden="true">{Math.max(0, Math.round((now - since) / 1000))}&nbsp;s</span>;
}
