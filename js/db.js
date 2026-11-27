// The browser database (IndexedDB) the app keeps things in: songs (library.js) and gesture takes (the gesture lab).
// Everything stays on this computer; clearing the site's data in Chrome empties it.

const DB_NAME = "handdj", DB_VERSION = 2;
const STORES = ["songs", "takes"];               // each keyed by its records' "id"

let opening = null;
function db() {
  return opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" }); };
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); opening = null; };   // a newer tab wants to upgrade: let it
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error("the app is open in another tab with an older version: close it and reload"));
  }).catch(err => { opening = null; throw err; });   // a later call may try again
}

// Runs fn(objectStore) in one transaction; resolves with fn's request result once the transaction has committed.
export async function run(store, mode, fn) {
  const t = (await db()).transaction(store, mode);
  const r = fn(t.objectStore(store));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(r?.result);
    t.onerror = t.onabort = () => reject(t.error || new Error(`${store}: transaction failed`));
  });
}
