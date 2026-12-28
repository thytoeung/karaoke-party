import { $, h, api, listen, clock, toast, qrCode } from '/common.js';

let state = null;
let deadline = 0;
let dragging = null;
let waiting = false; // an update arrived during a drag

async function act(name, data = {}, done) {
  try { await api(`/api/host/${name}`, data); if (done) toast(done); return true; }
  catch (e) { toast(e.message, true); return false; }
}

// ---- Now playing ----
function drawNow() {
  const { current, queue, phase, stage, live } = state;
  const next = queue[0];
  const box = $('now');
  if (current) {
    box.replaceChildren(
      h('div', { class: 'what' }, h('p', { class: 'soft', id: 'status' }), h('h2', { class: 'clip' }, current.names),
        h('p', { class: 'clip' }, [current.song, current.artist].filter(Boolean).join(', ')), h('progress', { id: 'bar', max: 1, value: 0 })),
      h('div', { class: 'buttons' },
        h('button', { id: 'pause', onclick: () => act('command', { action: state.stage.paused ? 'resume' : 'pause' }) }, 'Pause'),
        h('button', { onclick: () => act('command', { action: 'restart' }) }, 'Restart'),
        h('button', { onclick: () => act('skip') }, 'Skip')));
    drawStage(stage);
  } else {
    box.replaceChildren(
      h('div', { class: 'what' },
        h('p', { class: 'soft', id: 'status' }, phase === 'countdown' ? 'Up next' : live ? 'Waiting for songs' : state.holding ? 'Paused. Up next when you are ready' : queue.length ? 'Ready when you are' : state.history.length ? 'Paused' : 'Not started'),
        h('h2', { class: 'clip' }, next ? next.names : 'The queue is empty'),
        h('p', { class: 'clip' }, next ? [next.song, next.artist].filter(Boolean).join(', ') : 'Songs appear here as guests add them.')),
      next && h('div', { class: 'buttons' }, h('button', { class: 'main', onclick: () => act('play', { id: next.id }) }, 'Play now')));
  }
}
function drawStage(stage) {
  if (!state.current || !$('bar')) return;
  $('pause').textContent = stage.paused ? 'Resume' : 'Pause';
  $('bar').max = stage.duration || 1;
  $('bar').value = stage.position;
  $('status').textContent = !stage.online ? 'Waiting for the big screen'
    : stage.ad ? 'An ad is playing' : stage.paused && stage.position > 0 ? `Paused at ${clock(stage.position)}`
    : stage.duration ? `Now singing, ${clock(stage.position)} of ${clock(stage.duration)}` : 'Loading';
}

// ---- Queue ----
const button = (label, fn, cls = 'quiet', title) => h('button', { class: cls, onclick: fn, title, 'aria-label': title }, label);

function drawQueue() {
  if (dragging) { waiting = true; return; }
  const { queue, current } = state;
  $('count').textContent = queue.length ? `Queue (${queue.length})` : 'Queue';
  const same = (a, b) => a && b && a.names.trim().toLowerCase() === b.names.trim().toLowerCase();
  $('queue').replaceChildren(...queue.map((e, i) => {
    const li = h('li', { class: 'item' },
      h('span', { class: 'n', title: 'Drag to move' }, String(i + 1)),
      h('div', { class: 'who' },
        h('div', { class: 'clip' }, h('b', {}, e.names), same(e, queue[i - 1] ?? current) && h('span', { class: 'tag' }, 'back to back')),
        h('div', { class: 'clip soft' }, [e.song, e.artist].filter(Boolean).join(', '), e.seconds ? ` (${clock(e.seconds)})` : '')),
      button('↑', () => act('move', { id: e.id, beforeId: queue[i - 1]?.id }), 'quiet', `Move ${e.names} up`),
      button('↓', () => act('move', { id: e.id, beforeId: queue[i + 2]?.id ?? null }), 'quiet', `Move ${e.names} down`),
      i > 0 && button('Next', () => act('move', { id: e.id, beforeId: queue[0].id }), '', `Move ${e.names} to the front`),
      button('Edit', () => editNames(e), 'quiet', `Edit names for ${e.song}`),
      button('Remove', () => act('remove', { id: e.id }, `Removed ${e.song}.`), 'quiet', `Remove ${e.names}, ${e.song}`));
    const buttons = li.querySelectorAll('button');
    buttons[0].disabled = i === 0;
    buttons[1].disabled = i === queue.length - 1;
    li.dataset.id = e.id;
    return li;
  }));
  if (!queue.length) $('queue').append(h('li', { class: 'empty' }, 'No songs yet. Share the code with your guests.'));
}
const clearMarks = () => { for (const n of document.querySelectorAll('.before, .after')) n.classList.remove('before', 'after'); };
const dropSpot = (y) => [...$('queue').querySelectorAll('.item')].find((n) => { const r = n.getBoundingClientRect(); return y < r.top + r.height / 2; }) ?? null;

// Dragging uses pointer events, so it works the same with a mouse and a touchscreen.
$('queue').addEventListener('pointerdown', (down) => {
  const row = down.target.closest('.item');
  // On a touchscreen only the number starts a drag, so the list can still be scrolled.
  if (!row || down.button !== 0 || down.target.closest('button') || (down.pointerType === 'touch' && !down.target.closest('.n'))) return;
  down.preventDefault();
  const stop = new AbortController();
  const on = (type, fn) => window.addEventListener(type, fn, { signal: stop.signal });
  const finish = (drop) => {
    stop.abort();
    if (!dragging) return;
    const id = dragging;
    dragging = null;
    clearMarks();
    row.classList.remove('dragging');
    if (waiting) { waiting = false; drawQueue(); }
    if (drop) { const beforeId = drop.spot?.dataset.id ?? null; if (beforeId !== id) act('move', { id, beforeId }); }
  };
  on('pointermove', (ev) => {
    if (!dragging && Math.abs(ev.clientY - down.clientY) < 6) return;
    dragging = row.dataset.id;
    row.classList.add('dragging');
    clearMarks();
    const spot = dropSpot(ev.clientY);
    if (spot) spot.classList.add('before'); else $('queue').lastElementChild.classList.add('after');
    if (ev.clientY < 70) scrollBy(0, -14); else if (ev.clientY > innerHeight - 70) scrollBy(0, 14);
  });
  on('pointerup', (ev) => finish(dragging && { spot: dropSpot(ev.clientY) }));
  on('pointercancel', () => finish(null));
  on('keydown', (ev) => { if (ev.key === 'Escape') finish(null); });
});

// ---- Everything else ----
function drawRest() {
  const { live, stage, joinUrl, qr, history, search, current } = state;
  $('live').textContent = live ? 'Take a break' : current ? 'Cancel the break' : history.length ? 'Start countdown' : 'Start the show';
  // With this setting on, every song is followed by a pause anyway.
  $('live').hidden = Boolean(current) && state.pauseAfter;
  $('live').title = live ? 'Waits after the current song' : '';
  $('live').className = live ? '' : 'main';
  $('open').textContent = stage.online ? 'Big screen is on' : 'Open big screen';
  $('open').disabled = stage.online;
  $('join').replaceChildren(qrCode(qr), h('p', { style: 'margin-top:8px' }, h('a', { href: '/', target: '_blank' }, joinUrl.replace('http://', ''))),
    h('p', { class: 'soft' }, 'Guests need to be on your home Wi-Fi.'));
  if (document.activeElement !== $('countdown')) $('countdown').value = state.countdown;
  $('accepting').checked = state.accepting;
  $('pause-after').checked = state.pauseAfter;
  $('history').replaceChildren(...history.map((e) => h('li', { class: 'item' },
    h('div', { class: 'who' }, h('b', { class: 'clip', style: 'display:block' }, e.names), h('div', { class: 'clip soft' }, e.song),
      e.result !== 'sung' && h('div', { class: 'soft' }, e.result === 'failed' ? 'Could not play' : 'Skipped')),
    button('Again', () => act('requeue', { id: e.id }, `${e.names} is back at the front.`), 'quiet', `Put ${e.names} back at the front`))));
  if (!history.length) $('history').append(h('li', { class: 'soft' }, 'Nothing yet.'));

  const notices = [];
  if (!document.documentElement.dataset.extension) notices.push(h('div', { class: 'notice' }, h('span', {}, 'The Karaoke extension is not running in this browser, so videos cannot play. See “First-time setup” in the README.')));
  if ((live || current) && !stage.online) notices.push(h('div', { class: 'notice' }, h('span', {}, 'The big screen is not open, so nothing is showing.'), h('button', { onclick: openStage }, 'Open big screen')));
  if (stage.blocked) notices.push(h('div', { class: 'notice' }, h('span', {}, 'Chrome is holding the video. Click it once on the big screen.')));
  if (history[0]?.result === 'failed') notices.push(h('div', { class: 'notice' }, h('span', {}, `${history[0].song} for ${history[0].names} could not play. They may want to pick another version.`)));
  if (search.problem) notices.push(h('p', { class: 'soft', style: 'margin-bottom:12px' }, search.problem));
  $('notices').replaceChildren(...notices);
}
function openStage() {
  if (document.documentElement.dataset.extension) document.dispatchEvent(new Event('karaoke-open-stage'));
  else window.open('/stage', 'karaoke-stage', 'popup,width=1280,height=720');
}
$('open').addEventListener('click', openStage);
$('live').addEventListener('click', () => act(state.live ? 'break' : 'start'));
$('spread').addEventListener('click', () => act('spread', {}, 'Everyone takes turns now.'));
$('accepting').addEventListener('change', (e) => act('settings', { accepting: e.target.checked }));
$('pause-after').addEventListener('change', (e) => act('settings', { pauseAfter: e.target.checked }));
$('countdown').addEventListener('change', (e) => {
  const n = Number(e.target.value);
  if (Number.isInteger(n) && n >= 3 && n <= 600) act('settings', { countdown: n });
  else { e.target.value = state.countdown; toast('Choose 3 to 600 seconds.', true); }
});
$('reset').addEventListener('click', () => { if (confirm('Clear the queue and everything already played? The song list stays.')) act('reset', {}, 'Cleared.'); });

setInterval(() => {
  if (state?.phase !== 'countdown') return;
  const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  $('status').textContent = `Up next, starting in ${left < 60 ? `${left} seconds` : clock(left)}`;
}, 250);

// ---- Edit dialog, shared by names and songs ----
let onSave = null;
function openEdit({ title, names, song }, save) {
  $('edit-title').textContent = title;
  $('edit-names-field').hidden = names === undefined;
  $('edit-song-fields').hidden = !song;
  if (names !== undefined) $('edit-names').value = names;
  if (song) {
    $('edit-song').value = song.song;
    $('edit-artist').value = song.artist;
    $('edit-new').value = '';
    const picked = song.categories ?? (lib.category ? [lib.category] : []);
    $('edit-sections').replaceChildren(...lib.categories.map(({ name }) => h('label', {}, h('input', { type: 'checkbox', value: name, checked: picked.includes(name) }), name)));
  }
  onSave = save;
  $('edit').showModal();
}
$('edit-cancel').addEventListener('click', () => $('edit').close());
$('edit-form').addEventListener('submit', async (e) => { e.preventDefault(); if (await onSave()) $('edit').close(); });
const editNames = (entry) => openEdit({ title: entry.song, names: entry.names }, () => act('rename', { id: entry.id, names: $('edit-names').value }));

// ---- Song list ----
const lib = { category: '', offset: 0, categories: [], request: 0 };
function libRow(s, online) {
  return h('li', { class: 'item' },
    h('div', { class: 'who' }, h('b', { class: 'clip', style: 'display:block' }, online ? s.title : s.song),
      h('div', { class: 'clip soft' }, online ? [s.channel, clock(s.seconds)].join(', ') : [s.artist, s.categories.join(' + ')].filter(Boolean).join(', '))),
    h('a', { href: `https://www.youtube.com/watch?v=${s.id}`, target: '_blank', rel: 'noopener', style: 'color:var(--soft)' }, 'Watch'),
    button(online ? 'Add to list' : 'Edit', () => openEdit({ title: online ? 'Add to your song list' : 'Edit song', song: s }, async () => {
      const categories = [...$('edit-sections').querySelectorAll('input:checked')].map((i) => i.value).concat($('edit-new').value);
      const ok = await act('catalog/save', { id: s.id, song: $('edit-song').value, artist: $('edit-artist').value, categories }, online ? 'Added to your list.' : 'Saved.');
      if (ok && !online) loadLibrary();
      return ok;
    }), online ? '' : 'quiet'),
    !online && button('Remove', async () => { if (await act('catalog/remove', { id: s.id }, `Removed ${s.song}.`)) loadLibrary(); }, 'quiet', `Remove ${s.song} from the list`));
}
async function loadLibrary(more = false) {
  const mine = ++lib.request;
  if (!more) lib.offset = 0;
  try {
    const r = await api(`/api/catalog?${new URLSearchParams({ q: $('lib-q').value.trim(), category: lib.category, offset: lib.offset })}`);
    if (mine !== lib.request) return;
    lib.categories = r.categories;
    lib.offset += r.songs.length;
    const rows = r.songs.map((s) => libRow(s, false));
    if (more) $('lib-list').append(...rows); else $('lib-list').replaceChildren(...rows);
    $('lib-note').textContent = `${r.total.toLocaleString()} ${r.total === 1 ? 'song' : 'songs'}`;
    $('lib-more').hidden = lib.offset >= r.total;
    $('lib-chips').replaceChildren(...[{ name: '', label: 'All' }, ...r.categories].map((c) => h('button', { class: 'chip', 'aria-pressed': String(c.name === lib.category), onclick: () => { lib.category = c.name; loadLibrary(); } }, c.label ?? `${c.name} (${c.count})`)));
  } catch (e) { toast(e.message, true); }
}
let typing;
$('lib-q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(loadLibrary, 180); });
$('lib-more').addEventListener('click', () => loadLibrary(true));
$('lib-online').addEventListener('click', async () => {
  const q = $('lib-q').value.trim();
  if (!q) return $('lib-q').focus();
  const mine = ++lib.request;
  $('lib-online').disabled = true;
  try {
    const { songs } = await api(`/api/search?${new URLSearchParams({ q })}`);
    if (mine !== lib.request) return;
    $('lib-list').replaceChildren(...songs.map((s) => libRow(s, true)));
    $('lib-note').textContent = songs.length ? 'From YouTube. Clear the search box to go back to your list.' : 'YouTube found nothing.';
    $('lib-more').hidden = true;
  } catch (e) { toast(e.message, true); }
  finally { $('lib-online').disabled = false; }
});
$('view').addEventListener('click', () => {
  const opening = $('library').hidden;
  $('library').hidden = !opening;
  $('party').hidden = opening;
  $('view').textContent = opening ? 'Back to the queue' : 'Edit song list';
  if (opening) loadLibrary();
});

listen('/api/host/events', {
  state: (s) => { state = s; deadline = performance.now() + s.countdownLeft; drawNow(); drawQueue(); drawRest(); },
  stage: (s) => { if (!state) return; const was = state.stage.online; state.stage = s; drawStage(s); if (was !== s.online) drawRest(); },
});
