/** Small DOM builder. Text is always inserted as text, never as HTML. */
export function h(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...children.flat().filter((c) => c != null && c !== false));
  return n;
}
export const $ = (id) => document.getElementById(id);

const token = (() => {
  try {
    let t = localStorage.getItem('guest');
    if (!t) {
      // randomUUID is unavailable on plain http pages, so build the id by hand.
      t = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('guest', t);
    }
    return t;
  } catch { return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
})();

export async function api(path, data) {
  let res;
  try {
    res = await fetch(path, data === undefined ? { headers: { 'x-guest': token } } : {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-guest': token }, body: JSON.stringify(data),
    });
  } catch { throw new Error('Cannot reach the karaoke computer. Check that you are on the home Wi-Fi.'); }
  const value = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(value.error ?? 'Something went wrong.');
  return value;
}

export function listen(path, handlers, onStatus = () => {}) {
  let source, last = Date.now();
  const connect = () => {
    source?.close();
    last = Date.now();
    source = new EventSource(`${path}?g=${token}`);
    for (const [name, fn] of Object.entries(handlers)) source.addEventListener(name, (e) => { last = Date.now(); onStatus(true); fn(JSON.parse(e.data)); });
    source.onopen = () => { last = Date.now(); };
    source.onerror = () => { onStatus(false); if (source.readyState === EventSource.CLOSED) setTimeout(connect, 2000); };
  };
  connect();
  // Phones drop connections while asleep, so reconnect when the page is looked at again.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 15000) connect(); });
}

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function qrCode({ size, path }) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `-3 -3 ${size + 6} ${size + 6}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code for the song page');
  svg.classList.add('qr');
  svg.appendChild(document.createElementNS(NS, 'path')).setAttribute('d', path);
  return svg;
}

let toastTimer;
export function toast(text, bad = false) {
  const t = $('toast');
  t.textContent = text;
  t.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3500);
}
