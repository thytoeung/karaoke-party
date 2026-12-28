import { $, h, api, listen, clock, toast } from '/common.js';

let state = { queue: [], current: null, phase: 'idle', accepting: true, countdown: 120 };
let category = '';
let offset = 0;
let request = 0;
let chosen = null;

const saved = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

// ---- Songs ----
const row = (s, raw) => h('li', {}, h('button', { class: 'song', onclick: () => choose(s) },
  h('span', {},
    h('b', {}, raw ? s.title : s.song),
    h('span', { class: 'soft' }, [raw ? s.channel : s.artist, s.seconds ? clock(s.seconds) : null].filter(Boolean).join(', '))),
  h('span', { class: 'plus', 'aria-hidden': 'true' }, '+')));

async function load(more = false) {
  const mine = ++request;
  const q = $('q').value.trim();
  if (!more) offset = 0;
  $('online').hidden = !q;
  $('online').textContent = /youtu\.?be/i.test(q) ? 'Use this YouTube link' : `Search all of YouTube for “${q}”`;
  if (!more) $('online-results').replaceChildren();
  try {
    const r = await api(`/api/catalog?${new URLSearchParams({ q, category, offset })}`);
    if (mine !== request) return;
    const rows = r.songs.map((s) => row(s));
    if (more) $('results').append(...rows); else $('results').replaceChildren(...rows);
    if (!r.total) $('results').replaceChildren(h('li', { class: 'empty' }, q ? 'Not in our list. Try all of YouTube below.' : 'No songs here yet.'));
    offset += r.songs.length;
    $('more').hidden = offset >= r.total;
    $('chips').replaceChildren(...[{ name: '', label: 'All' }, ...r.categories].map((c) =>
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(c.name === category), onclick: () => { category = c.name; load(); } }, c.label ?? c.name)));
  } catch (e) { if (mine === request) toast(e.message, true); }
}
let typing;
$('q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(load, 180); });
$('find').addEventListener('submit', (e) => { e.preventDefault(); $('q').blur(); });
$('more').addEventListener('click', () => load(true));
$('online').addEventListener('click', async () => {
  const button = $('online');
  const label = button.textContent;
  const mine = request;
  button.disabled = true;
  button.textContent = 'Searching YouTube…';
  try {
    const { songs } = await api(`/api/search?${new URLSearchParams({ q: $('q').value.trim() })}`);
    if (mine !== request) return;
    $('online-results').replaceChildren(...(songs.length ? songs.map((s) => row(s, true)) : [h('li', { class: 'empty' }, 'YouTube found nothing. Try fewer words.')]));
    button.hidden = true;
  } catch (e) { toast(e.message, true); }
  finally { button.disabled = false; if (mine === request) button.textContent = label; }
});

// ---- Add a song ----
function choose(s) {
  if (!state.accepting) return toast('The host has closed sign-ups for now.', true);
  chosen = s;
  $('sheet-song').textContent = s.song || s.title;
  $('sheet-detail').textContent = s.artist || s.channel || '';
  const twin = [state.current, ...state.queue].find((e) => e?.videoId === s.id);
  $('sheet-note').hidden = !twin;
  if (twin) $('sheet-note').textContent = `${twin.names} already picked this one. You can still add it.`;
  $('names').value = saved.get('names') ?? '';
  $('sheet').showModal();
  if (!$('names').value) $('names').focus();
}
$('cancel').addEventListener('click', () => $('sheet').close());
$('submit').addEventListener('submit', async (e) => {
  e.preventDefault();
  const names = $('names').value.trim();
  if (!names || $('add').disabled) return;
  $('add').disabled = true;
  try {
    const { position } = await api('/api/queue', { videoId: chosen.id, names });
    saved.set('names', names);
    $('sheet').close();
    toast(position <= 1 ? "Added. You're up next." : `Added. You're number ${position} in the queue.`);
  } catch (err) { $('sheet').close(); toast(err.message, true); }
  finally { $('add').disabled = false; }
});

// ---- Queue ----
function draw() {
  const { current, queue, phase, holding } = state;
  const next = queue[0];
  const now = $('now');
  now.classList.toggle('mine', (phase === 'countdown' || holding) && next.mine);
  now.replaceChildren(...(
    current ? [h('div', { class: 'soft' }, 'Now singing'), h('div', { class: 'clip' }, h('b', {}, current.names), `, ${current.song}`)]
    : phase === 'countdown' || holding ? [h('div', { class: 'soft' }, 'Getting ready'), h('div', { class: 'clip' }, h('b', {}, next.names), next.mine ? ", you're up! Come grab the mic." : `, ${next.song}`)]
    : [h('div', { class: 'soft' }, 'Nobody is singing right now'), h('div', {}, state.accepting ? 'Pick a song to get in line.' : 'Sign-ups are closed for now.')]));
  $('tab-queue').textContent = queue.length ? `Queue (${queue.length})` : 'Queue';

  let wait = current ? Math.max(0, (current.seconds || 240) / 2) : 0;
  $('queue').replaceChildren(...queue.map((e, i) => {
    wait += state.countdown;
    const mins = Math.round(wait / 60);
    wait += e.seconds || 240;
    return h('li', { class: e.mine ? 'mine' : '' },
      h('span', { class: 'n' }, String(i + 1)),
      h('div', { class: 'who' }, h('b', { class: 'clip' }, e.names), h('div', { class: 'clip' }, e.song),
        h('div', { class: 'soft' }, i === 0 ? 'Up next' : `in about ${Math.max(1, mins)} min`)),
      e.mine && h('button', { class: 'quiet', 'aria-label': `Remove ${e.song}`, onclick: () => remove(e) }, 'Remove'));
  }));
  if (!queue.length) $('queue').append(h('li', { class: 'empty' }, 'The queue is empty. Pick a song and go first!'));
}
async function remove(e) {
  if (!confirm(`Remove ${e.song} from the queue?`)) return;
  try { await api('/api/queue/remove', { id: e.id }); toast('Removed.'); } catch (err) { toast(err.message, true); }
}

function show(tab) {
  for (const [name, panel] of [['tab-songs', 'songs'], ['tab-queue', 'queue-panel']]) {
    $(name).setAttribute('aria-selected', String(name === tab));
    $(panel).hidden = name !== tab;
  }
  scrollTo(0, 0);
}
$('tab-songs').addEventListener('click', () => show('tab-songs'));
$('tab-queue').addEventListener('click', () => show('tab-queue'));

listen('/api/events', { state: (s) => { state = s; draw(); } }, (ok) => { $('offline').hidden = ok; });
draw();
load();
