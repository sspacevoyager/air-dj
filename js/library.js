// Song library: every song you add is kept in this browser (db.js), so it is there the next time without picking
// the files again. Nothing is uploaded.

import { run as dbRun } from "./db.js";

const run = (mode, fn) => dbRun("songs", mode, fn);

// A song's id: the same file added twice is one song.
export const songId = f => `${f.name}|${f.size}|${f.lastModified}`;

// a stored record back as a song: { id, file, added }
const toSong = rec => ({
  id: rec.id, added: rec.added,
  file: rec.blob instanceof File ? rec.blob : new File([rec.blob], rec.name, { type: rec.type, lastModified: rec.modified }),
});

export const library = {
  // all songs, by name
  async all() {
    const recs = await run("readonly", s => s.getAll());
    return recs.map(toSong).sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
  },
  // stores the files that aren't in the library yet; returns a song for every file, in order
  async add(files) {
    const have = new Set(await run("readonly", s => s.getAllKeys()));
    const added = Date.now();
    const recs = files.map(f => ({ id: songId(f), name: f.name, type: f.type, modified: f.lastModified, added, blob: f }));
    const fresh = recs.filter(r => !have.has(r.id));
    if (fresh.length) {
      await run("readwrite", s => { for (const r of fresh) s.put(r); });
      navigator.storage?.persist?.().catch(() => {});   // ask Chrome not to clear the library when disk runs low
    }
    return files.map((file, i) => ({ id: recs[i].id, added, file }));
  },
  async remove(id) { await run("readwrite", s => s.delete(id)); },
};
