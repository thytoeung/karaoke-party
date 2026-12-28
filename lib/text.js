/** Lower-case, strip accents and punctuation, so "Beyoncé" matches "beyonce" and "Don't" matches "dont". */
export function normalize(s) {
  return String(s ?? '')
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const NOISE = /\s*[([][^)\]]*(karaoke|instrumental|lyrics|with backing|sing[- ]?along)[^)\]]*[)\]]/gi;

/**
 * "Queen - Bohemian Rhapsody (Karaoke Version)" -> { artist: 'Queen', song: 'Bohemian Rhapsody' }
 * Channels disagree on the order, so only the known ones are split; others keep the whole title.
 */
export function parseTitle(title, channel) {
  const clean = String(title).replace(NOISE, '').replace(/\s*\|.*$/, '').trim();
  const m = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m && channel === 'Sing King') return { artist: m[1].trim(), song: m[2].trim() };
  if (m && channel === 'KaraFun Karaoke') return { artist: m[2].trim(), song: m[1].trim() };
  return { artist: '', song: clean || String(title) };
}

export const VIDEO_ID = /^[\w-]{11}$/;

/** Accepts a YouTube link in any common form (including the app's Share link) and returns its video id. */
export function videoIdFrom(input) {
  const m = String(input).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/i);
  return m ? m[1] : null;
}

export function toSeconds(text) {
  if (!/^\d+(:\d{1,2}){1,2}$/.test(text ?? '')) return 0;
  return text.split(':').reduce((t, n) => t * 60 + Number(n), 0);
}
