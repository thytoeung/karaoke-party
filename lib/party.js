import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { normalize } from './text.js';

/**
 * The running order. Phases:
 *   idle       nothing is about to play (not started, on a break, or the queue is empty)
 *   countdown  the big screen is announcing queue[0]
 *   playing    `current` is on the big screen
 * Emits 'change' after every update.
 */
export class Party extends EventEmitter {
  constructor(saved = {}, { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    super();
    Object.assign(this, { now, setTimer, clearTimer });
    this.live = saved.live ?? false;
    this.accepting = saved.accepting ?? true;
    this.countdown = saved.countdown ?? 120;
    this.pauseAfter = saved.pauseAfter ?? false;
    this.queue = saved.queue ?? [];
    this.history = saved.history ?? [];
    this.current = saved.current ?? null;
    this.phase = this.current ? 'playing' : 'idle';
    this.deadline = 0;
    // After a restart a playing song carries on; an interrupted countdown starts again.
    if (!this.current) this.#next();
  }

  toJSON() {
    const { live, accepting, countdown, pauseAfter, queue, history, current } = this;
    return { live, accepting, countdown, pauseAfter, queue, history, current };
  }

  /** Paused between songs, with somebody waiting for the host to go on. */
  get holding() {
    return this.pauseAfter && !this.live && !this.current && this.queue.length > 0 && this.history.length > 0;
  }

  countdownLeft() {
    return this.phase === 'countdown' ? Math.max(0, this.deadline - this.now()) : 0;
  }

  add(song, names, guest) {
    const entry = { id: randomUUID().slice(0, 8), ...song, names, guest, addedAt: this.now() };
    this.queue.push(entry);
    if (this.live && this.phase === 'idle') this.#next();
    this.#changed();
    return entry;
  }

  remove(id) {
    return this.#edit(() => {
      const i = this.queue.findIndex((e) => e.id === id);
      if (i < 0) return false;
      this.queue.splice(i, 1);
      return true;
    });
  }

  /** Puts a song just before another one, or last when beforeId is null. */
  move(id, beforeId) {
    if (id === beforeId) return true;
    return this.#edit(() => {
      const from = this.queue.findIndex((e) => e.id === id);
      if (from < 0 || (beforeId !== null && !this.queue.some((e) => e.id === beforeId))) return false;
      const [entry] = this.queue.splice(from, 1);
      const to = beforeId === null ? this.queue.length : this.queue.findIndex((e) => e.id === beforeId);
      this.queue.splice(to, 0, entry);
      return true;
    });
  }

  /** Takes turns: everyone's first song, then everyone's second, keeping the order people signed up in. */
  spread() {
    return this.#edit(() => {
      const turns = new Map();
      if (this.current) turns.set(normalize(this.current.names), 1);
      const round = new Map(this.queue.map((e) => {
        const who = normalize(e.names);
        const n = turns.get(who) ?? 0;
        turns.set(who, n + 1);
        return [e.id, n];
      }));
      this.queue.sort((a, b) => round.get(a.id) - round.get(b.id));
      return true;
    });
  }

  rename(id, names) {
    const entry = this.queue.find((e) => e.id === id) ?? (this.current?.id === id ? this.current : null);
    if (!entry) return false;
    entry.names = names;
    this.#changed();
    return true;
  }

  start() {
    this.live = true;
    if (this.phase === 'idle') this.#next();
    this.#changed();
  }

  /** Lets the current song finish, then waits. During a countdown it stops the countdown. */
  takeBreak() {
    this.live = false;
    if (this.phase === 'countdown') this.#next();
    this.#changed();
  }

  /** Plays the first song in the queue, or the given one, right away. */
  playNow(id = this.queue[0]?.id) {
    const i = this.queue.findIndex((e) => e.id === id);
    if (i < 0) return false;
    if (this.current) this.#archive('skipped');
    const [entry] = this.queue.splice(i, 1);
    this.live = true;
    this.#play(entry);
    this.#changed();
    return true;
  }

  /** Ends the current song. The id guards against a late report about an earlier song. */
  finish(id, result = 'sung') {
    if (!this.current || this.current.id !== id) return false;
    this.#archive(result);
    if (this.pauseAfter) this.live = false;
    this.#next();
    this.#changed();
    return true;
  }

  /** Puts a finished, skipped or failed song back at the front of the queue. */
  requeue(id) {
    return this.#edit(() => {
      const i = this.history.findIndex((e) => e.id === id);
      if (i < 0) return false;
      const [{ result, endedAt, ...entry }] = this.history.splice(i, 1);
      this.queue.unshift(entry);
      if (this.live && this.phase === 'idle') this.#next();
      return true;
    });
  }

  configure({ accepting, countdown, pauseAfter }) {
    if (typeof accepting === 'boolean') this.accepting = accepting;
    if (typeof pauseAfter === 'boolean') this.pauseAfter = pauseAfter;
    if (Number.isInteger(countdown) && countdown >= 3 && countdown <= 600 && countdown !== this.countdown) {
      this.countdown = countdown;
      // A countdown that is already running starts again at the new length.
      if (this.phase === 'countdown') this.#next();
    }
    this.#changed();
  }

  reset() {
    this.queue = [];
    this.history = [];
    this.current = null;
    this.live = false;
    this.#next();
    this.#changed();
  }

  #edit(change) {
    const head = this.queue[0]?.id;
    if (!change()) return false;
    // A different singer is now next, so they get the full countdown too.
    if (this.phase === 'countdown' && this.queue[0]?.id !== head) this.#next();
    this.#changed();
    return true;
  }

  #archive(result) {
    this.history.unshift({ ...this.current, result, endedAt: this.now() });
    this.history.length = Math.min(this.history.length, 300);
    this.current = null;
  }

  #next() {
    this.clearTimer(this.timer);
    this.current = null;
    this.phase = 'idle';
    if (!this.live || !this.queue.length) return;
    this.phase = 'countdown';
    this.deadline = this.now() + this.countdown * 1000;
    this.timer = this.setTimer(() => {
      this.#play(this.queue.shift());
      this.#changed();
    }, this.countdown * 1000);
  }

  #play(entry) {
    this.clearTimer(this.timer);
    this.current = { ...entry, startedAt: this.now() };
    this.phase = 'playing';
  }

  #changed() { this.emit('change'); }
}
