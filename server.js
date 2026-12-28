import http from 'node:http';
import dgram from 'node:dgram';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { Party } from './lib/party.js';
import { Catalog } from './lib/catalog.js';
import { YouTube } from './lib/youtube.js';
import { readJson, writeJson } from './lib/store.js';
import { VIDEO_ID, videoIdFrom } from './lib/text.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 5050;
const DATA = process.env.KARAOKE_DATA || join(root, 'data');
const STATE = join(DATA, 'state.json');

const party = new Party(readJson(STATE, {}));
const catalog = new Catalog(DATA);
const youtube = new YouTube({ apiKey: process.env.YOUTUBE_API_KEY?.trim(), cachePath: join(DATA, 'search-cache.json') });

// ---- Address guests use -------------------------------------------------

/** The address of the network card that reaches the internet. Nothing is sent. */
const lanAddress = () => new Promise((resolve) => {
  const s = dgram.createSocket('udp4');
  const done = (a) => { s.close(); resolve(a); };
  s.once('error', () => done('localhost'));
  s.connect(80, '8.8.8.8', () => done(s.address().address));
});
let joinUrl, qr;
async function refreshAddress() {
  const url = process.env.JOIN_URL || `http://${await lanAddress()}:${PORT}`;
  if (url === joinUrl) return;
  joinUrl = url;
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  let path = '';
  for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
  qr = { size: modules.size, path };
  broadcast();
}

// ---- What each screen sees ----------------------------------------------

const hash = (guest) => createHash('sha256').update(guest).digest('hex').slice(0, 12);
const stage = { seenAt: 0, position: 0, duration: 0, paused: false, ad: false, blocked: false, entryId: null };
const command = { seq: 0, action: null };
const stageOnline = () => Date.now() - stage.seenAt < 5000;

const publicEntry = (e, me) => e && {
  id: e.id, videoId: e.videoId, title: e.title, song: e.song, artist: e.artist, seconds: e.seconds, names: e.names, mine: Boolean(me) && e.guest === me,
};
const snapshot = (me) => ({
  live: party.live, phase: party.phase, accepting: party.accepting, countdown: party.countdown, pauseAfter: party.pauseAfter, holding: party.holding, countdownLeft: party.countdownLeft(),
  current: publicEntry(party.current, me), queue: party.queue.map((e) => publicEntry(e, me)), joinUrl, qr,
});
const stageInfo = () => ({ online: stageOnline(), position: stage.position, duration: stage.duration, paused: stage.paused, ad: stage.ad, blocked: stage.blocked });
const hostSnapshot = () => ({
  ...snapshot(), stage: stageInfo(), search: youtube.status(),
  history: party.history.slice(0, 60).map((e) => ({ ...publicEntry(e), result: e.result, endedAt: e.endedAt })),
});

const listeners = new Set();
const send = (l, event, data) => l.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const push = (l) => send(l, 'state', l.host ? hostSnapshot() : snapshot(l.me));
function broadcast() { for (const l of listeners) push(l); }
party.on('change', () => { writeJson(STATE, party); broadcast(); });

let wasOnline = false;
setInterval(() => {
  if (stageOnline() !== wasOnline) { wasOnline = !wasOnline; broadcast(); }
}, 1000).unref();
setInterval(() => { for (const l of listeners) l.res.write(': keep-alive\n\n'); }, 20000).unref();
setInterval(refreshAddress, 60000).unref();

// ---- Requests -----------------------------------------------------------

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new Refused(status, message); };

const LOCAL = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const isHost = (req) => isLoopback(req) && LOCAL.has(req.headers.host);
function sameSite(req) {
  const o = req.headers.origin;
  return !o || o === `http://${req.headers.host}` || (isHost(req) && o.startsWith('chrome-extension://'));
}

async function body(req) {
  need(/^application\/json/.test(req.headers['content-type'] ?? ''), 'Expected JSON', 415);
  let text = '';
  for await (const chunk of req) { text += chunk; need(text.length < 20000, 'Too much data', 413); }
  try { const v = JSON.parse(text || '{}'); return v && typeof v === 'object' ? v : {}; } catch { throw new Refused(400, 'Bad JSON'); }
}
const cleanText = (v, max) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, max);
const cleanNames = (v) => { const n = cleanText(v, 60); need(n, 'Please enter a name.'); return n; };
const guestOf = (req) => { const g = String(req.headers['x-guest'] ?? ''); need(/^[\w-]{16,64}$/.test(g), 'Missing guest id'); return hash(g); };

async function findSong(id) {
  need(VIDEO_ID.test(id ?? ''), 'That is not a YouTube video.');
  let s = catalog.get(id);
  if (!s) {
    try { s = await youtube.lookup(id); }
    catch (e) { console.warn('Lookup failed:', e.message); throw new Refused(502, 'Could not reach YouTube. Please try again.'); }
  }
  need(s, 'That video could not be found on YouTube.', 404);
  return s;
}

const routes = {
  'GET /api/catalog': ({ query }) => ({
    ...catalog.search({ q: query.get('q') ?? '', category: query.get('category') ?? '', offset: Math.max(0, Number(query.get('offset')) || 0) }),
    categories: catalog.categories(),
  }),
  'GET /api/search': async ({ query }) => {
    const q = cleanText(query.get('q'), 200);
    need(q, 'Type a song to search for.');
    const linked = videoIdFrom(q);
    if (linked) return { songs: [await findSong(linked)] };
    try { return { songs: await youtube.search(q) }; }
    catch (e) { console.warn('Search failed:', e.message); throw new Refused(502, 'YouTube search is not responding. Try again, or paste a link from the YouTube app.'); }
  },
  'POST /api/queue': async ({ req, data }) => {
    const guest = guestOf(req);
    need(party.accepting || isHost(req), 'The host has closed sign-ups for now.', 403);
    const names = cleanNames(data.names);
    const found = await findSong(data.videoId);
    const { id, title, song, artist, seconds } = found;
    need(party.queue.length < 500, 'The queue is full.', 409);
    const entry = party.add({ videoId: id, title, song, artist, seconds }, names, guest);
    catalog.addFromGuest(found);
    return { id: entry.id, position: party.queue.findIndex((e) => e.id === entry.id) + 1 };
  },
  'POST /api/queue/remove': ({ req, data }) => {
    const entry = party.queue.find((e) => e.id === data.id);
    need(entry, 'That song is no longer in the queue.', 404);
    need(entry.guest === guestOf(req), 'You can only remove your own songs.', 403);
    party.remove(entry.id);
  },

  'POST /api/host/start': () => party.start(),
  'POST /api/host/break': () => party.takeBreak(),
  'POST /api/host/play': ({ data }) => need(party.playNow(data.id), 'That song is no longer in the queue.', 404),
  'POST /api/host/skip': () => { if (party.current) party.finish(party.current.id, 'skipped'); },
  'POST /api/host/move': ({ data }) => need(party.move(data.id, data.beforeId ?? null), 'The queue changed. Please try again.', 409),
  'POST /api/host/spread': () => { party.spread(); },
  'POST /api/host/remove': ({ data }) => need(party.remove(data.id), 'That song is no longer in the queue.', 404),
  'POST /api/host/rename': ({ data }) => need(party.rename(data.id, cleanNames(data.names)), 'That song is no longer in the queue.', 404),
  'POST /api/host/requeue': ({ data }) => need(party.requeue(data.id), 'That song is no longer listed.', 404),
  'POST /api/host/settings': ({ data }) => party.configure(data),
  'POST /api/host/reset': () => party.reset(),
  'POST /api/host/command': ({ data }) => {
    need(['pause', 'resume', 'restart'].includes(data.action), 'Unknown command');
    command.seq++;
    command.action = data.action;
  },
  'POST /api/host/catalog/save': async ({ data }) => {
    const found = await findSong(data.id);
    const categories = [...new Set((Array.isArray(data.categories) ? data.categories : []).map((c) => cleanText(c, 40)).filter(Boolean))];
    need(categories.length, 'Choose at least one section.');
    const song = cleanText(data.song, 120) || found.song;
    catalog.put({ ...found, song, artist: cleanText(data.artist, 120), categories });
  },
  'POST /api/host/catalog/remove': ({ data }) => need(catalog.remove(data.id), 'That song is not in the list.', 404),

  // The big screen reports in about once a second and learns what it should be showing.
  'POST /api/host/stage': ({ data }) => {
    const before = JSON.stringify([stage.paused, stage.ad, stage.blocked]);
    stage.seenAt = Date.now();
    const onAir = party.current && data.entryId === party.current.id;
    if (onAir) {
      Object.assign(stage, {
        entryId: data.entryId, paused: Boolean(data.paused), ad: Boolean(data.ad), blocked: Boolean(data.blocked),
      });
      if (!data.ad) { stage.position = Number(data.position) || 0; stage.duration = Number(data.duration) || 0; }
      if (data.ended) party.finish(data.entryId, 'sung');
      else if (data.error) party.finish(data.entryId, 'failed');
    }
    if (stage.entryId !== (party.current?.id ?? null)) {
      Object.assign(stage, { entryId: party.current?.id ?? null, position: 0, duration: 0, paused: false, ad: false, blocked: false });
    }
    if (before !== JSON.stringify([stage.paused, stage.ad, stage.blocked])) broadcast();
    for (const l of listeners) if (l.host) send(l, 'stage', stageInfo());
    return {
      play: party.current && { entryId: party.current.id, videoId: party.current.videoId, startAt: stage.position > 15 ? Math.floor(stage.position) : 0 },
      now: publicEntry(party.current), next: party.queue.slice(0, 4).map((e) => publicEntry(e)), waiting: party.queue.length, command, joinUrl, qr,
    };
  },
};

const FONT = 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2';
const files = {
  '/': ['public/join.html', 'text/html'], '/join.js': ['public/join.js', 'text/javascript'],
  '/host': ['public/host.html', 'text/html', true], '/host.js': ['public/host.js', 'text/javascript', true],
  '/stage': ['public/stage.html', 'text/html', true], '/stage.js': ['public/stage.js', 'text/javascript', true],
  '/common.js': ['public/common.js', 'text/javascript'], '/style.css': ['public/style.css', 'text/css'],
  '/font.woff2': [FONT, 'font/woff2'],
};

function events(req, res, url) {
  const host = url.pathname === '/api/host/events';
  const g = url.searchParams.get('g');
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const l = { res, host, me: g ? hash(g) : null };
  listeners.add(l);
  push(l);
  res.on('close', () => listeners.delete(l));
}

const server = http.createServer(async (req, res) => {
  const json = (status, value) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  try {
    // A malformed address must be refused here, or it would stop the whole app.
    need(URL.canParse(req.url, 'http://x'), 'Not found', 404);
    const url = new URL(req.url, 'http://x');
    const file = req.method === 'GET' && files[url.pathname];
    const hostOnly = url.pathname.startsWith('/api/host/') || file?.[2];
    need(!hostOnly || isHost(req), 'This page only opens on the main computer.', 403);
    need(sameSite(req), 'Request refused', 403);
    if (file) {
      const content = await readFile(join(root, file[0]));
      res.writeHead(200, {
        'content-type': file[1].startsWith('text/') ? `${file[1]}; charset=utf-8` : file[1],
        'cache-control': file[1] === 'font/woff2' ? 'max-age=86400' : 'no-cache',
      });
      return res.end(content);
    }
    if (req.method === 'GET' && (url.pathname === '/api/events' || url.pathname === '/api/host/events')) return events(req, res, url);
    const handler = routes[`${req.method} ${url.pathname}`];
    need(handler, 'Not found', 404);
    const data = req.method === 'POST' ? await body(req) : {};
    json(200, (await handler({ req, query: url.searchParams, data })) ?? { ok: true });
  } catch (e) {
    if (!(e instanceof Refused)) console.error(e);
    if (res.headersSent) return res.end();
    json(e.status ?? 500, { error: e instanceof Refused ? e.message : 'Something went wrong on the main computer.' });
  }
});

server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${PORT} is already in use. The karaoke app may already be running in another window.`);
  process.exit(1);
});
await refreshAddress();
server.listen(PORT, () => {
  console.log(`\nKaraoke is running. Keep this window open.\n\n  You (this computer):  http://localhost:${PORT}/host\n  Guests (same Wi-Fi):  ${joinUrl}\n\n  Songs in the list:    ${catalog.songs.size}\n  Official search:      ${youtube.apiKey ? 'on' : 'off (no API key in .env)'}\n`);
});
