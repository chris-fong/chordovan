/** A song's sound, kept in this browser so that it opens again at once. */
export interface KeptSound { key: string; name: string; blob: Blob; at: number }

const NAME = 'sounds', MOST = 8;
const open = (): Promise<IDBDatabase> => new Promise((done, fail) => { const r = indexedDB.open('chordovan-sounds', 1); r.onupgradeneeded = () => r.result.createObjectStore(NAME, { keyPath: 'key' }); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((done, fail) => { const t = db.transaction(NAME, mode), r = work(t.objectStore(NAME)); t.oncomplete = () => done(r.result); t.onabort = t.onerror = () => fail(t.error); }); } finally { db.close(); }
}

/** The last few sounds. The one opened longest ago makes room for a new one. */
export const soundStore = {
  get: (key: string): Promise<KeptSound | undefined> => run('readonly', (s) => s.get(key) as IDBRequest<KeptSound | undefined>),
  async save(sound: KeptSound): Promise<void> {
    await run('readwrite', (s) => s.put(sound));
    const all = (await run('readonly', (s) => s.getAll() as IDBRequest<KeptSound[]>)).sort((a, b) => b.at - a.at);
    for (const s of all.slice(MOST)) await soundStore.remove(s.key);
  },
  remove: (key: string): Promise<unknown> => run('readwrite', (s) => s.delete(key)),
};
