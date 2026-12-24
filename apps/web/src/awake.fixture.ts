/** A phone's screen as the browser's wake lock sees it: how often it was asked to stay on, and by how many now. */
export function fakeScreen({ refuses = false } = {}) {
  const kept = new Set<object>();
  let asked = 0;
  let visible = true;
  const request = () => {
    asked++;
    if (refuses || !visible) return Promise.reject(new DOMException("no", "NotAllowedError"));
    const lock = { release: () => Promise.resolve(void kept.delete(lock)) };
    kept.add(lock);
    return Promise.resolve(lock);
  };
  const turn = (on: boolean) => () => {
    visible = on;
    if (!on) kept.clear();
    document.dispatchEvent(new Event("visibilitychange"));
  };
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  Object.defineProperty(document, "visibilityState", { get: () => (visible ? "visible" : "hidden"), configurable: true });
  return {
    asked: () => asked,
    keptOn: () => kept.size,
    hide: turn(false),
    show: turn(true),
    remove: () => {
      Reflect.deleteProperty(navigator, "wakeLock");
      Reflect.deleteProperty(document, "visibilityState");
    },
  };
}
