import { $, h, listen, clock, qrCode } from '/common.js';

let state = null;
let deadline = 0;
let shown = '';

function draw() {
  const { phase, queue, current, live, holding, qr, joinUrl, countdown } = state;
  const next = queue[0];
  const announced = phase === 'countdown' || holding ? next : phase === 'playing' ? current : null;
  const key = JSON.stringify([phase, announced?.id, announced?.names, live, queue.length > 0]);
  if (key !== shown) {
    shown = key;
    const name = (text) => h('h1', { class: text.length > 18 ? 'wipe long' : 'wipe', id: 'wipe' }, text);
    $('main').replaceChildren(...(announced
      ? [h('p', { class: 'lead', id: 'lead' }, phase === 'playing' ? 'Loading the video' : 'Up next'), name(announced.names),
        h('p', { class: 'title' }, [announced.song, announced.artist].filter(Boolean).join(', '))]
      : [name(queue.length ? (live ? 'Starting soon' : 'Back in a moment') : "Who's singing first?"),
        h('p', { class: 'title' }, queue.length ? 'Scan the code to add a song while you wait.' : 'Scan the code to pick a song.')]));
    if (!queue.length && state.history) $('wipe').textContent = "Who's next?";
  }
  const following = phase === 'countdown' || holding ? queue.slice(1, 4) : queue.slice(0, 3);
  $('then').replaceChildren(...following.map((e, i) => h('div', {},
    h('span', { class: 'soft' }, i === 0 ? (phase === 'countdown' || holding ? 'Then' : 'First up') : i === 1 ? 'After that' : 'And then'),
    h('b', { class: 'clip' }, e.names), h('span', { class: 'clip' }, e.song))));
  $('join').replaceChildren(h('div', {}, 'Scan to add a song', h('b', {}, joinUrl.replace('http://', ''))), qrCode(qr));
  deadline = performance.now() + state.countdownLeft;
  state.total = countdown * 1000;
}

function frame() {
  if (state?.phase === 'countdown') {
    const left = Math.max(0, deadline - performance.now());
    $('wipe').style.backgroundPositionX = `${Math.min(1, left / state.total) * 100}%`;
    const text = left > 0 ? `Up next in ${left > 59000 ? clock(Math.ceil(left / 1000)) : Math.ceil(left / 1000)}` : 'Here we go';
    if ($('lead').textContent !== text) $('lead').textContent = text;
  }
  requestAnimationFrame(frame);
}

setInterval(() => {
  const { extension, elsewhere } = document.documentElement.dataset;
  const text = !extension ? 'The Karaoke extension is not running in this browser, so videos cannot play. See the README for setup.'
    : elsewhere ? 'The big screen is already open in another window. Close this one.' : '';
  $('alert').hidden = !text;
  $('alert').textContent = text;
}, 1000);

listen('/api/host/events', { state: (s) => { state = { ...s, history: s.history.length > 0 }; draw(); } });
frame();

// Keep the TV awake while the lobby is showing.
const stayAwake = () => navigator.wakeLock?.request('screen').catch(() => {});
stayAwake();
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });
