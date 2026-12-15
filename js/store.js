// Minimal IndexedDB store so results survive a page reload (data never leaves the browser).
const DB = 'webeye', STORE = 'results';
let dbp = null;
function open() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out?.result);
    t.onerror = () => rej(t.error);
  }));
}
export const put = (r) => { const { eyeVideoUrl, analysis, ...rest } = r; return tx('readwrite', s => s.put(rest)); };
export const del = (id) => tx('readwrite', s => s.delete(id));
export const clear = () => tx('readwrite', s => s.clear());
export const all = () => tx('readonly', s => s.getAll());
