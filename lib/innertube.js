import { Innertube } from 'youtubei.js';

/** The unofficial YouTube client. Every request gives up after 10 seconds instead of hanging. */
export const connect = () => Innertube.create({
  retrieve_player: false,
  fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }),
});
