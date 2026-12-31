// Runs on YouTube. It goes back to sleep at once unless this tab is the karaoke big screen.
(() => {
  let bound = null;       // the queue entry this page is playing
  let lastCommand = null;
  let ended = false;
  let blocked = false;
  let triedToPlay = false;
  let troubleSince = 0;
  let strip = null;
  let timer = null;
  let busy = false;

  const player = () => document.getElementById('movie_player');
  const video = () => player()?.querySelector('video.html5-main-video') ?? player()?.querySelector('video');
  const adShowing = () => Boolean(player()?.classList.contains('ad-showing'));
  const pageVideo = () => (location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null);

  function hasTrouble() {
    const v = video();
    if (v && v.readyState >= 1) { troubleSince = 0; return false; }
    const shown = [...document.querySelectorAll('.ytp-error, yt-playability-error-supported-renderers')].some((e) => e.getBoundingClientRect().height > 0);
    troubleSince ||= performance.now();
    // An error message gets a few seconds in case it clears; a page that never loads gets longer.
    return performance.now() - troubleSince > (shown ? 5000 : 30000);
  }

  function keepPlaying() {
    const v = video();
    if (!v || !bound || adShowing()) return;
    if (!v.paused) { blocked = false; triedToPlay = true; return; }
    if (triedToPlay || v.readyState < 2) return;
    triedToPlay = true;
    v.play().then(() => { blocked = false; }, (e) => { blocked = e.name === 'NotAllowedError'; if (!blocked) triedToPlay = false; });
  }

  function obey(command) {
    if (!command || lastCommand === null) { lastCommand = command?.seq ?? null; return; }
    if (command.seq === lastCommand) return;
    lastCommand = command.seq;
    const v = video();
    if (!v || adShowing()) return;
    if (command.action === 'pause') v.pause();
    if (command.action === 'resume') v.play().catch(() => {});
    if (command.action === 'restart') { v.currentTime = 0; v.play().catch(() => {}); }
  }

  async function tick() {
    if (busy) return;
    busy = true;
    clearTimeout(timer);
    const v = video();
    // YouTube moved on to a suggested video by itself, which means the song is over.
    if (bound && pageVideo() !== bound.videoId) ended = true;
    const wasEnded = ended;
    const report = {
      entryId: bound?.entryId, pageVideo: pageVideo(), ended, error: Boolean(bound) && !ended && hasTrouble(),
      position: v?.currentTime ?? 0, duration: Number.isFinite(v?.duration) ? v.duration : 0, paused: v?.paused ?? true, ad: adShowing(), blocked,
    };
    let reply;
    try { reply = await chrome.runtime.sendMessage({ type: 'tick', report }); }
    catch { reply = null; }
    busy = false;
    if (reply && reply.stage === false) { document.documentElement.classList.remove('karaoke-stage'); strip?.host.remove(); return; }
    if (reply && !reply.offline) {
      if (!document.documentElement.classList.contains('karaoke-stage')) {
        document.documentElement.classList.add('karaoke-stage');
        window.dispatchEvent(new Event('resize'));
      }
      const { play } = reply;
      if (play && play.videoId === pageVideo() && play.entryId !== bound?.entryId) {
        if (bound && v) { v.currentTime = 0; v.play().catch(() => {}); }
        bound = play;
        ended = false; triedToPlay = false; troubleSince = 0;
      }
      obey(reply.command);
      keepPlaying();
      draw(reply);
    }
    // An "ended" that arrived while the last report was in flight goes out straight away.
    timer = setTimeout(tick, ended && !wasEnded ? 0 : 1000);
  }

  document.addEventListener('ended', (e) => {
    if (!bound || adShowing() || e.target !== video()) return;
    ended = true;
    if (!busy) tick();
  }, true);

  // ---- The strip under the video, and the code beside it -----------------------------------------

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const CSS = `
    :host { all: initial; position: fixed; left: 0; right: 0; bottom: 0; height: 16vh; z-index: 2147483001; visibility: visible; }
    * { box-sizing: border-box; margin: 0; }
    .bar { height: 100%; display: flex; align-items: center; gap: 3vh; padding: 1.4vh 2.4vh; background: #14235a; color: #fff;
      font-family: 'Bahnschrift', 'Segoe UI', system-ui, sans-serif; }
    .now { flex: 0 1 30%; min-width: 0; }
    .label { font-size: 2.1vh; color: #b9c6f5; }
    .names { font-weight: 700; font-size: 3.5vh; line-height: 1.15; }
    .song { font-size: 2.3vh; color: #dbe2ff; }
    .names, .song { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .now .names { color: #ffd23f; }
    .next { flex: 1 1 0; min-width: 0; display: flex; gap: 2.4vh; border-left: 2px solid #3a4c96; padding-left: 3vh; }
    .person { flex: 1 1 0; min-width: 0; }
    .empty { font-size: 2.8vh; align-self: center; }
    .waiting { flex: none; }
    /* Over the left edge of the video, centred two thirds of the way down. Clicks go through to the video. */
    .join { position: fixed; left: 1.5vh; top: 66.67vh; transform: translateY(-50%); pointer-events: none; display: grid; justify-items: center; gap: 0.8vh;
      padding: 1vh; border-radius: 1vh; background: #14235a; font-size: 1.9vh; line-height: 1.2; white-space: nowrap; }
    .join svg { display: block; height: 16vh; width: 16vh; background: #fff; border-radius: 0.6vh; }
    .warn { position: absolute; left: 0; right: 0; bottom: 100%; padding: 2vh; text-align: center; font-size: 3.4vh; font-weight: 700; background: #ffd23f; color: #14235a; }
  `;
  let drawn = '';
  function draw({ now, next, waiting, qr }) {
    const key = JSON.stringify([now, next, waiting, qr?.path, blocked]);
    if (key === drawn && strip?.host.isConnected) return;
    drawn = key;
    if (!strip) {
      const host = document.createElement('karaoke-strip');
      const root = host.attachShadow({ mode: 'closed' });
      root.append(el('style', '', CSS));
      const box = root.appendChild(el('div', 'bar'));
      strip = { host, box };
    }
    if (!strip.host.isConnected) document.documentElement.append(strip.host);

    const nowBox = el('div', 'now');
    if (now) nowBox.append(el('div', 'label', 'Now singing'), el('div', 'names', now.names), el('div', 'song', now.song));
    const nextBox = el('div', 'next');
    next.slice(0, 3).forEach((e, i) => {
      const p = el('div', 'person');
      p.append(el('div', 'label', i === 0 ? 'Up next' : i === 1 ? 'Then' : 'After that'), el('div', 'names', e.names), el('div', 'song', e.song));
      nextBox.append(p);
    });
    if (!next.length) nextBox.append(el('div', 'empty', 'Nobody is up next yet. Scan the code to add a song.'));
    const join = el('div', 'join');
    if (qr) {
      join.append(el('div', '', 'Scan to add a song'));
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', `-3 -3 ${qr.size + 6} ${qr.size + 6}`);
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.appendChild(document.createElementNS(NS, 'path')).setAttribute('d', qr.path);
      join.append(svg);
    }
    strip.box.replaceChildren(nowBox, nextBox);
    if (waiting > 3) strip.box.append(el('div', 'label waiting', `${waiting} waiting`));
    if (qr) strip.box.append(join);
    if (blocked) strip.box.append(el('div', 'warn', 'Click the video once to turn on the sound'));
  }

  tick();
})();
