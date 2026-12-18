// Minimal promise wrapper over IndexedDB. Stores: books (offline metadata), downloads, ubooks, marks, notes, queue, chunks (fallback file store), kv.
const NAME = 'athenaeum', VER = 1;
let dbp;
export function open() {
  return dbp ||= new Promise((res, rej) => {
    if (!('indexedDB' in self)) return rej(new Error('IndexedDB unavailable'));
    const r = indexedDB.open(NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('books', { keyPath: 'id' }); d.createObjectStore('downloads', { keyPath: 'bookId' });
      d.createObjectStore('ubooks', { keyPath: 'key' }); d.createObjectStore('marks', { keyPath: 'id' }).createIndex('u', 'uid');
      d.createObjectStore('notes', { keyPath: 'id' }).createIndex('u', 'uid'); d.createObjectStore('queue', { keyPath: 'seq', autoIncrement: true });
      d.createObjectStore('chunks', { keyPath: ['bookId', 'version', 'idx'] }); d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function st(store, mode = 'readonly') { return (await open()).transaction(store, mode).objectStore(store); }
export const idb = {
  get: async (s, k) => wrap((await st(s)).get(k)), all: async (s) => wrap((await st(s)).getAll()), keys: async (s) => wrap((await st(s)).getAllKeys()),
  put: async (s, v, k) => wrap((await st(s, 'readwrite')).put(v, k)), del: async (s, k) => wrap((await st(s, 'readwrite')).delete(k)), clear: async (s) => wrap((await st(s, 'readwrite')).clear()),
  count: async (s) => wrap((await st(s)).count()),
  byIndex: async (s, idx, v) => wrap((await st(s)).index(idx).getAll(v)),
  async delRange(s, range) { const store = await st(s, 'readwrite'); return wrap(store.delete(range)); },
};
export const kv = { get: (k) => idb.get('kv', k), set: (k, v) => idb.put('kv', v, k), del: (k) => idb.del('kv', k) };
