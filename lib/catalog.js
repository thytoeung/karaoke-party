import { join } from 'node:path';
import { normalize } from './text.js';
import { readJson, writeJson } from './store.js';

const FROM_GUESTS = 'Added by guests';
const FIRST = ['Popular', 'Disney', 'Greatest Showman', 'Hamilton', "New Year's"];

/** The pre-built song list, with the host's edits kept in a separate file so rebuilding never loses them. */
export class Catalog {
  constructor(dir) {
    this.customPath = join(dir, 'catalog.custom.json');
    this.base = readJson(join(dir, 'catalog.base.json'), []);
    this.custom = { songs: {}, removed: [], ...readJson(this.customPath, {}) };
    this.#index();
  }

  #index() {
    const removed = new Set(this.custom.removed);
    const all = new Map(this.base.map((s) => [s.id, s]));
    for (const [id, s] of Object.entries(this.custom.songs)) all.set(id, { ...all.get(id), ...s });
    for (const id of removed) all.delete(id);
    this.songs = all;
    this.rows = [...all.values()]
      .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
      .map((s) => ({ s, song: normalize(s.song), text: ` ${normalize(`${s.song} ${s.artist} ${s.title} ${s.categories.join(' ')}`)}` }));
  }

  #save() { writeJson(this.customPath, this.custom); this.#index(); }

  get(id) { return this.songs.get(id); }

  categories() {
    const counts = new Map();
    for (const { s } of this.rows) for (const c of s.categories) counts.set(c, (counts.get(c) ?? 0) + 1);
    const rank = (c) => (FIRST.includes(c) ? FIRST.indexOf(c) : FIRST.length);
    return [...counts].map(([name, count]) => ({ name, count }))
      .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  }

  search({ q = '', category = '', offset = 0, limit = 50 }) {
    const query = normalize(q);
    const words = query.split(' ').filter(Boolean);
    let rows = this.rows.filter(({ s, text }) =>
      (!category || s.categories.includes(category)) && words.every((w) => text.includes(` ${w}`)));
    if (query) {
      const rank = (r) => (r.song === query ? 0 : r.song.startsWith(query) ? 1 : 2);
      rows = rows.map((r) => [rank(r), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
    }
    return { total: rows.length, songs: rows.slice(offset, offset + limit).map((r) => r.s) };
  }

  put(song) {
    this.custom.songs[song.id] = song;
    this.custom.removed = this.custom.removed.filter((id) => id !== song.id);
    this.#save();
  }

  /** Keeps a song a guest found on YouTube, unless the host has taken it off the list before. */
  addFromGuest(song) {
    if (this.songs.has(song.id) || this.custom.removed.includes(song.id)) return false;
    this.put({ ...song, categories: [FROM_GUESTS] });
    return true;
  }

  remove(id) {
    if (!this.songs.has(id)) return false;
    delete this.custom.songs[id];
    this.custom.removed.push(id);
    this.#save();
    return true;
  }
}
