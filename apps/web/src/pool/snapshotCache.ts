import type { EventSnapshot } from "../sdk";

// Keeps the last snapshot on this device, so the 1 MB is not downloaded on every visit. It is
// public data, the same for everyone, and is checked against the chain again before each use.
// The name must not contain "cutout-": the tunnel deletes those databases with the old Nym keys.
const DATABASE = "pool-history";
const STORE = "snapshots";

export type SnapshotCache = {
  read(key: string): Promise<EventSnapshot | undefined>;
  write(key: string, snapshot: EventSnapshot): Promise<void>;
};

export const snapshotCache: SnapshotCache = {
  read: (key) => run("readonly", (store) => store.get(key) as IDBRequest<EventSnapshot | undefined>),
  write: async (key, snapshot) => {
    await run("readwrite", (store) => store.put(snapshot, key));
  },
};

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onsuccess = () => {
      resolve(opening.result);
    };
    opening.onerror = () => {
      reject(opening.error ?? new Error("IndexedDB did not open"));
    };
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        resolve(request.result);
      };
      transaction.onabort = () => {
        reject(transaction.error ?? new Error("IndexedDB refused"));
      };
    });
  } finally {
    database.close();
  }
}
