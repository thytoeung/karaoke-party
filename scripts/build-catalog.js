// Builds data/catalog.base.json: the most-viewed karaoke tracks plus the themed sections.
// It is only needed if you want a fresh list. It takes several minutes, on purpose: YouTube
// refuses searches for a while when too many arrive quickly.
// Your own edits live in data/catalog.custom.json and are never touched by this script.
//   npm run catalog            build about 2,000 popular songs
//   npm run catalog -- 500     choose another size
//   npm run catalog -- themes  redo only the themed sections
import { readFile, writeFile, rename } from 'node:fs/promises';
import { connect } from '../lib/innertube.js';
import { normalize, parseTitle, toSeconds } from '../lib/text.js';
import { THEMES } from './themes.js';

const THEMES_ONLY = process.argv[2] === 'themes';
const TARGET = Number(process.argv[2]) || 2000;
const OUT = new URL('../data/catalog.base.json', import.meta.url);
const SING_KING = 'UCwTRjvjVge51X-ILJ4i22ew';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const yt = await connect();

const views = (t) => {
  const m = String(t ?? '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  return m ? Math.round(m[1] * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2]?.toUpperCase()] ?? 1)) : 0;
};
const songKey = (e) => normalize(`${e.artist} ${e.song}`);
const byId = new Map();
const add = (entry, category) => {
  const known = byId.get(entry.id);
  if (known) { if (!known.categories.includes(category)) known.categories.push(category); return; }
  byId.set(entry.id, { ...entry, categories: [category] });
};

// 1. Most popular first, straight from the biggest karaoke channel.
const seen = new Set();
if (THEMES_ONLY) {
  for (const e of JSON.parse(await readFile(OUT, 'utf8'))) if (e.categories.includes('Popular')) add({ ...e, ...parseTitle(e.title, e.channel) }, 'Popular');
} else await loadPopular();

async function loadPopular() {
  let page = await (await (await yt.getChannel(SING_KING)).getVideos()).applyFilter('Popular');
  for (;;) {
    for (const v of page.videos) {
      const id = v.content_id ?? v.video_id;
      const title = v.metadata?.title?.text ?? v.title?.text;
      if (!id || !title || !/karaoke/i.test(title) || seen.size >= TARGET) continue;
      const badges = (v.content_image?.overlays ?? []).flatMap((o) => o.badges ?? []);
      const seconds = v.duration?.seconds ?? toSeconds(badges.map((b) => b.text).find((t) => toSeconds(t)));
      if (seconds > 900) continue; // compilations
      const rowText = v.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text?.text;
      const entry = { id, title, ...parseTitle(title, 'Sing King'), channel: 'Sing King', seconds, views: views(rowText ?? v.view_count?.text) };
      if (seen.has(songKey(entry))) continue;
      seen.add(songKey(entry));
      add(entry, 'Popular');
    }
    process.stdout.write(`\rPopular: ${seen.size}   `);
    if (seen.size >= TARGET || !page.has_continuation) break;
    await sleep(400);
    try { page = await page.getContinuation(); }
    catch (e) { console.log(`\nStopped early: ${e.message}`); break; }
  }
  console.log();
}

// 2. Themed sections, one search per song.
const missing = [];
for (const [category, songs] of Object.entries(THEMES)) {
  let found = 0;
  const findOne = async (song, artist) => {
    let results;
    try { results = (await yt.search(`${artist} ${song} karaoke`, { type: 'video' })).videos; }
    catch (e) {
      // Usually YouTube asking for a rest. Carrying on would make it worse and save a list with holes.
      console.error(`\nYouTube stopped answering at "${song}" (${e.message}).\nYour existing song list was not changed. Try again in a few hours.`);
      process.exit(1);
    }
    const want = normalize(song);
    const hits = results
      .map((v) => ({ id: v.video_id, title: v.title?.text ?? '', channel: v.author?.name ?? '', seconds: v.duration?.seconds ?? 0, views: views(v.view_count?.text) }))
      .filter((v) => v.id && /karaoke|instrumental/i.test(v.title) && ` ${normalize(v.title)} `.includes(` ${want} `) && v.seconds > 40 && v.seconds < 900)
      // The show or artist must be named too, so "Burn" does not match some other "Burn".
      .filter((v) => !artist || normalize(v.title).includes(normalize(artist).replace(/^the /, '')));
    // Prefer Sing King's consistent lyric layout, then the most viewed match. Avoid tracks with
    // no words on screen, and ones where somebody else already sings part of the song.
    const score = (v) => (v.views + 1) * (v.channel === 'Sing King' ? 1000 : v.channel === 'KaraFun Karaoke' ? 20 : 1)
      * (/karaoke|lyrics/i.test(v.title) && !/audio only/i.test(v.title) ? 1 : 0.001)
      * (/you sing|sing with me|part only|(fe)?male only|reprise|piano|acoustic|lower|higher/i.test(v.title) ? 0.01 : 1);
    const best = hits.sort((a, b) => score(b) - score(a))[0];
    if (best) { add({ ...best, song, artist }, category); found++; }
    else missing.push(`${category}: ${song}${artist ? ` (${artist})` : ''}`);
  };
  for (const [song, artist] of songs) { await findOne(song, artist); await sleep(1000); }
  console.log(`${category}: ${found} of ${songs.length}`);
}

const songs = [...byId.values()].sort((a, b) => b.views - a.views);
if (songs.length < 100) throw new Error(`Only found ${songs.length} songs; keeping the existing list.`);
const tmp = new URL('../data/catalog.base.tmp', import.meta.url);
await writeFile(tmp, `[\n${songs.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
await rename(tmp, OUT);
console.log(`Saved ${songs.length} songs.`);
if (missing.length) console.log(`Not found:\n  ${missing.join('\n  ')}`);
