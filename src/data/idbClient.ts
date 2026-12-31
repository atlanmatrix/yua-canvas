export const DB_NAME = "yua-canvas";
export const DB_VERSION = 3;
export const DB_STORES = [
  "boards",
  "sync_state",
  "sync_objects",
  "recovery_history",
  "blobs",
] as const;
export type DbStoreName = (typeof DB_STORES)[number];

let databasePromise: Promise<IDBDatabase> | null = null;

export function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction!;
      for (const storeName of DB_STORES) {
        const store = db.objectStoreNames.contains(storeName)
          ? tx.objectStore(storeName)
          : db.createObjectStore(storeName);
        if (
          (storeName === "sync_objects" || storeName === "blobs") &&
          !store.indexNames.contains("updatedAt")
        ) {
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
        if (
          storeName === "recovery_history" &&
          !store.indexNames.contains("createdAt")
        ) {
          store.createIndex("createdAt", "createdAt", { unique: false });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        databasePromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error);
    };
  });
  return databasePromise;
}

export async function idbRunReadonly<T>(
  stores: DbStoreName | DbStoreName[],
  fn: (tx: IDBTransaction) => Promise<T> | void,
): Promise<T> {
  const db = await openDatabase();
  const tx = db.transaction(stores, "readonly");
  const result = await fn(tx);
  return result as T;
}

export async function idbGet<T>(
  storeName: DbStoreName,
  key: IDBValidKey,
): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise<T | undefined>((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function idbGetAll<T>(storeName: DbStoreName): Promise<T[]> {
  const db = await openDatabase();
  return new Promise<T[]>((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

export async function idbPut<T>(
  storeName: DbStoreName,
  value: T,
  key: IDBValidKey,
): Promise<void> {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function idbDelete(
  storeName: DbStoreName,
  key: IDBValidKey,
): Promise<void> {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function idbClear(storeName: DbStoreName): Promise<void> {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
