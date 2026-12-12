// キャスト名簿を端末内（IndexedDB）に保存する
const DB_NAME = 'shukkin-gazou';
const STORE = 'casts';
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCasts() {
  const all = await tx('readonly', (s) => reqP(s.getAll()));
  return (all || []).sort((a, b) => a.order - b.order);
}

export function putCast(cast) {
  return tx('readwrite', (s) => { s.put(cast); });
}

export function putCasts(casts) {
  return tx('readwrite', (s) => { casts.forEach((c) => s.put(c)); });
}

export function deleteCast(id) {
  return tx('readwrite', (s) => { s.delete(id); });
}

export function clearCasts() {
  return tx('readwrite', (s) => { s.clear(); });
}

// 消されにくくするようブラウザにお願いする（効かない環境もある）
export async function requestPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_) { /* 何もしない */ }
  return false;
}
