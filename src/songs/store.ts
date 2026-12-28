import type { SongMap } from './songMap.ts';

const NAME = 'songs', MOST = 300;
const open = (): Promise<IDBDatabase> => new Promise((done, fail) => {
  const r = indexedDB.open('chords', 1);
  r.onupgradeneeded = () => r.result.createObjectStore(NAME, { keyPath: 'id' });
  r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
});
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((done, fail) => { const t = db.transaction(NAME, mode), r = work(t.objectStore(NAME)); t.oncomplete = () => done(r.result); t.onabort = t.onerror = () => fail(t.error); }); } finally { db.close(); }
}

/** Song maps, kept in this browser only. The songs heard longest ago make room for new ones. */
export const songStore = {
  async all(): Promise<SongMap[]> {
    const songs = (await run('readonly', (s) => s.getAll() as IDBRequest<SongMap[]>)).sort((a, b) => b.heardAt - a.heardAt);
    for (const s of songs.splice(MOST)) await songStore.remove(s.id);
    return songs;
  },
  save: (song: SongMap): Promise<unknown> => run('readwrite', (s) => s.put(song)),
  remove: (id: string): Promise<unknown> => run('readwrite', (s) => s.delete(id)),
  clear: (): Promise<unknown> => run('readwrite', (s) => s.clear()),
};
