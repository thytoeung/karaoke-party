import { connect } from './innertube.js';
import { normalize, parseTitle } from './text.js';
import { readJson, writeJson } from './store.js';

const API = 'https://www.googleapis.com/youtube/v3';
const pacificDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const isoSeconds = (iso) => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? '');
  return m ? (m[1] ?? 0) * 86400 + (m[2] ?? 0) * 3600 + (m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0;
};
const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const song = (id, title, channel, seconds, views) => ({ id, title, ...parseTitle(title, channel), channel, seconds, views });

/** Searches with Google's official API first, then with an unofficial client once the daily limit is used up. */
export class YouTube {
  constructor({ apiKey, cachePath }) {
    this.apiKey = apiKey;
    this.cachePath = cachePath;
    this.cache = new Map(readJson(cachePath, []));
    this.known = new Map([...this.cache.values()].flat().map((s) => [s.id, s]));
    this.pending = new Map();
    this.limitedOn = null;
    this.lastProblem = apiKey ? null : 'No API key yet, so searches use the unofficial method.';
  }

  status() {
    const limited = this.limitedOn === pacificDay();
    return { hasKey: Boolean(this.apiKey), limited, problem: limited ? "Today's official search limit is used up. Searches now use the unofficial method." : this.lastProblem };
  }

  async search(q) {
    const query = /karaoke|instrumental/i.test(q) ? q : `${q} karaoke`;
    const key = normalize(query);
    if (this.cache.has(key)) return this.cache.get(key);
    if (!this.pending.has(key)) {
      this.pending.set(key, this.#fresh(query).then((songs) => {
        for (const s of songs) this.known.set(s.id, s);
        if (songs.length) {
          this.cache.set(key, songs);
          if (this.cache.size > 2000) this.cache.delete(this.cache.keys().next().value);
          writeJson(this.cachePath, [...this.cache]);
        }
        return songs;
      }).finally(() => this.pending.delete(key)));
    }
    return this.pending.get(key);
  }

  async #fresh(query) {
    if (this.apiKey && this.limitedOn !== pacificDay()) {
      try {
        const songs = await this.#official(query);
        this.lastProblem = null;
        return songs;
      } catch (e) {
        if (e.reason === 'quotaExceeded' || e.reason === 'dailyLimitExceeded') this.limitedOn = pacificDay();
        else this.lastProblem = `Official search failed (${e.message}), so the unofficial method was used.`;
        console.warn('Official search failed:', e.message);
      }
    }
    const { videos } = await (await this.#client()).search(query, { type: 'video' });
    return videos.filter((v) => v.video_id && v.duration?.seconds).slice(0, 20).map((v) =>
      song(v.video_id, v.title?.text ?? '', v.author?.name ?? '', v.duration.seconds, Number((v.view_count?.text ?? '').replace(/\D/g, '')) || 0));
  }

  async #official(query) {
    const found = await this.#call('search', { part: 'snippet', type: 'video', maxResults: 20, q: query });
    const ids = found.items.map((i) => i.id.videoId).filter(Boolean);
    return ids.length ? this.#videos(ids) : [];
  }

  async #videos(ids) {
    const { items } = await this.#call('videos', { part: 'snippet,contentDetails,statistics', id: ids.join(',') });
    return items.filter((v) => v.snippet.liveBroadcastContent === 'none').map((v) =>
      song(v.id, decode(v.snippet.title), v.snippet.channelTitle, isoSeconds(v.contentDetails.duration), Number(v.statistics?.viewCount ?? 0)));
  }

  async #call(path, params) {
    // The key goes in a header, so it cannot end up in a logged URL.
    const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
      headers: { 'x-goog-api-key': this.apiKey }, signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return body;
    const reason = body.error?.errors?.[0]?.reason;
    throw Object.assign(new Error(reason ?? `HTTP ${res.status}`), { reason: res.status === 429 ? 'quotaExceeded' : reason });
  }

  #client() {
    this.innertube ??= connect().catch((e) => { this.innertube = null; throw e; });
    return this.innertube;
  }

  /** Details for one video, for pasted links. Returns null when it does not exist. */
  async lookup(id) {
    if (this.known.has(id)) return this.known.get(id);
    let found = null;
    if (this.apiKey) {
      try { [found] = await this.#videos([id]); }
      catch (e) { console.warn('Official lookup failed:', e.message); }
    }
    if (!found) {
      const { basic_info: b } = await (await this.#client()).getBasicInfo(id);
      if (b?.title) found = song(id, b.title, b.author ?? '', b.duration ?? 0, b.view_count ?? 0);
    }
    if (found) this.known.set(id, found);
    return found ?? null;
  }
}
