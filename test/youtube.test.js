import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { YouTube } from '../lib/youtube.js';
import { Catalog } from '../lib/catalog.js';
import { writeJson } from '../lib/store.js';

const folder = () => mkdtempSync(join(tmpdir(), 'karaoke-'));
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

function setup(t, apiKey, respond) {
  const calls = { official: [], unofficial: [] };
  t.mock.method(globalThis, 'fetch', async (url, init) => { calls.official.push(url); assert.equal(init.headers['x-goog-api-key'], apiKey); assert.ok(!url.includes(apiKey)); return respond(url); });
  t.mock.method(console, 'warn', () => {});
  const cachePath = join(folder(), 'cache.json');
  const yt = new YouTube({ apiKey, cachePath });
  yt.innertube = Promise.resolve({ search: async (q) => { calls.unofficial.push(q); return { videos: [{ video_id: 'unofficial1', title: { text: 'Backup' }, author: { name: 'X' }, duration: { seconds: 200 }, view_count: { text: '1,234 views' } }] }; } });
  return { yt, calls, cachePath };
}
const official = (url) => (url.includes('/search?')
  ? reply(200, { items: [{ id: { videoId: 'official-01' } }] })
  : reply(200, { items: [{ id: 'official-01', snippet: { title: 'Queen - Don&#39;t Stop Me Now (Karaoke)', channelTitle: 'Sing King', liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT3M29S' }, statistics: { viewCount: '99' } }] }));

test('official search is used first, and repeats come from the cache even after a restart', async (t) => {
  const { yt, calls, cachePath } = setup(t, 'KEY', official);
  const [song] = await yt.search('dont stop me now');
  assert.deepEqual({ ...song }, { id: 'official-01', title: "Queen - Don't Stop Me Now (Karaoke)", artist: 'Queen', song: "Don't Stop Me Now", channel: 'Sing King', seconds: 209, views: 99 });
  await yt.search("Don't stop me now karaoke");
  await new YouTube({ apiKey: 'KEY', cachePath }).search('dont stop me now');
  assert.equal(calls.official.length, 2);
  assert.equal(calls.unofficial.length, 0);
});

test('when the daily limit is reached it switches to the backup and stops asking the official API', async (t) => {
  const { yt, calls } = setup(t, 'KEY', () => reply(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }));
  assert.equal((await yt.search('one'))[0].id, 'unofficial1');
  await yt.search('two');
  assert.equal(calls.official.length, 1);
  assert.equal(calls.unofficial.length, 2);
  assert.equal(yt.status().limited, true);
});

test('another official failure uses the backup once, but tries the official API again next time', async (t) => {
  const { yt, calls } = setup(t, 'KEY', () => reply(400, { error: { errors: [{ reason: 'keyInvalid' }] } }));
  await yt.search('one'); await yt.search('two');
  assert.equal(calls.official.length, 2);
  assert.match(yt.status().problem, /keyInvalid/);
});

test('song list edits survive a rebuild and search ranks exact titles first', () => {
  const dir = folder();
  const base = [{ id: 'a', song: 'Burnin Up', artist: 'X', title: 'x', views: 9, categories: ['Popular'] }, { id: 'b', song: 'Burn', artist: 'Hamilton', title: 'y', views: 1, categories: ['Hamilton'] }];
  writeJson(join(dir, 'catalog.base.json'), base);
  const c = new Catalog(dir);
  assert.deepEqual(c.search({ q: 'burn' }).songs.map((s) => s.id), ['b', 'a']);
  c.remove('a');
  c.put({ ...base[1], categories: ['Hamilton', 'Favourites'] });
  writeJson(join(dir, 'catalog.base.json'), [...base, { ...base[0], id: 'c' }]);
  const again = new Catalog(dir);
  assert.deepEqual([...again.songs.keys()].sort(), ['b', 'c']);
  assert.deepEqual(again.get('b').categories, ['Hamilton', 'Favourites']);
});
