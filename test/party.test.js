import test from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../lib/party.js';
import { parseTitle, videoIdFrom, normalize, toSeconds } from '../lib/text.js';

function setup(saved = { countdown: 20 }) {
  const clock = { t: 0, job: null };
  const party = new Party(saved, {
    now: () => clock.t,
    setTimer: (fn, ms) => (clock.job = { fn, at: clock.t + ms }),
    clearTimer: (j) => { if (clock.job === j) clock.job = null; },
  });
  const tick = (ms) => { clock.t += ms; if (clock.job && clock.job.at <= clock.t) { const j = clock.job; clock.job = null; j.fn(); } };
  const add = (...names) => names.map((n) => party.add({ videoId: 'v', song: n }, n, `g-${n}`));
  const order = () => party.queue.map((e) => e.names).join('');
  return { party, tick, add, order };
}

test('nothing plays until the host starts, then a countdown leads into the first song', () => {
  const { party, tick, add } = setup();
  add('A', 'B');
  assert.equal(party.phase, 'idle');
  party.start();
  assert.equal(party.phase, 'countdown');
  tick(19000);
  assert.equal(party.phase, 'countdown');
  tick(1000);
  assert.equal(party.current.names, 'A');
  party.finish(party.current.id);
  assert.equal(party.phase, 'countdown');
  assert.equal(party.history[0].result, 'sung');
});

test('the countdown is two minutes unless changed, and a change restarts a running one', () => {
  const { party, tick, add } = setup({});
  add('A');
  party.start();
  tick(100000);
  assert.equal(party.countdownLeft(), 20000);
  party.configure({ countdown: 45 });
  assert.equal(party.countdownLeft(), 45000);
  for (const countdown of [2, 601, 9.5, '30']) party.configure({ countdown });
  assert.equal(party.countdown, 45);
  tick(45000);
  assert.equal(party.current.names, 'A');
});

test('with "always pause" on, nothing follows a song until the host says so', () => {
  const { party, tick, add } = setup();
  add('A', 'B', 'C');
  party.configure({ pauseAfter: true });
  assert.equal(party.holding, false);
  party.playNow();
  for (const result of ['sung', 'skipped']) {
    party.finish(party.current.id, result);
    add('D');
    tick(600000);
    assert.equal(party.phase, 'idle');
    assert.equal(party.holding, true);
    party.start();
    assert.equal(party.phase, 'countdown');
    tick(20000);
    assert.equal(party.phase, 'playing');
  }
  const again = setup(JSON.parse(JSON.stringify(party))).party;
  assert.equal(again.pauseAfter, true);
});

test('a late "ended" report about an earlier song is ignored', () => {
  const { party, add } = setup();
  add('A', 'B');
  party.playNow();
  const old = party.current.id;
  party.playNow();
  assert.equal(party.finish(old), false);
  assert.equal(party.current.names, 'B');
});

test('a song added to an empty live party starts a countdown', () => {
  const { party, add } = setup();
  party.start();
  assert.equal(party.phase, 'idle');
  add('A');
  assert.equal(party.phase, 'countdown');
});

test('changing who is next restarts the countdown; other edits do not', () => {
  const { party, tick, add } = setup();
  const [a, b, c] = add('A', 'B', 'C');
  party.start();
  tick(15000);
  party.move(c.id, b.id);
  assert.equal(party.countdownLeft(), 5000);
  party.move(b.id, a.id);
  assert.equal(party.countdownLeft(), 20000);
  party.remove(b.id); party.remove(a.id); party.remove(c.id);
  assert.equal(party.phase, 'idle');
  tick(60000);
  assert.equal(party.current, null);
});

test('a break lets the current song finish and then waits', () => {
  const { party, tick, add } = setup();
  add('A', 'B');
  party.playNow();
  party.takeBreak();
  assert.equal(party.current.names, 'A');
  party.finish(party.current.id);
  tick(60000);
  assert.equal(party.phase, 'idle');
  party.start();
  assert.equal(party.phase, 'countdown');
});

test('move places songs before another or last, and refuses unknown ids', () => {
  const { party, add, order } = setup();
  const [a, b, c] = add('A', 'B', 'C');
  party.move(c.id, a.id); assert.equal(order(), 'CAB');
  party.move(c.id, null); assert.equal(order(), 'ABC');
  party.move(b.id, b.id); assert.equal(order(), 'ABC');
  assert.equal(party.move(a.id, 'nope'), false); assert.equal(order(), 'ABC');
});

test('spread takes turns and counts the person singing now', () => {
  const { party, add, order } = setup();
  add('A', 'A', 'A', 'B', 'C', 'B');
  party.spread();
  assert.equal(order(), 'ABCABA');
  party.playNow();
  party.spread();
  assert.equal(order(), 'BCABA');
});

test('a skipped or failed song can go back to the front', () => {
  const { party, add, order } = setup();
  add('A', 'B');
  party.playNow();
  const { id } = party.current;
  party.finish(id, 'failed');
  assert.equal(party.requeue(id), true);
  assert.equal(order(), 'AB');
  assert.equal(party.queue[0].result, undefined);
});

test('a restart keeps the song that is playing and the queue', () => {
  const { party, add } = setup();
  add('A', 'B');
  party.playNow();
  const again = setup(JSON.parse(JSON.stringify(party))).party;
  assert.equal(again.phase, 'playing');
  assert.equal(again.current.names, 'A');
  assert.equal(again.queue.length, 1);
});

test('text helpers', () => {
  assert.deepEqual(parseTitle('Queen - Bohemian Rhapsody (Karaoke Version)', 'Sing King'), { artist: 'Queen', song: 'Bohemian Rhapsody' });
  assert.deepEqual(parseTitle('Frozen - Let It Go (Idina Menzel) (Karaoke Version)', 'Sing King'), { artist: 'Frozen', song: 'Let It Go (Idina Menzel)' });
  assert.deepEqual(parseTitle('Bohemian Rhapsody - Queen | Karaoke Version | KaraFun', 'KaraFun Karaoke'), { artist: 'Queen', song: 'Bohemian Rhapsody' });
  assert.deepEqual(parseTitle('ABBA - SOS (Karaoke)', 'Someone'), { artist: '', song: 'ABBA - SOS' });
  assert.equal(normalize("Beyoncé – Don't"), 'beyonce dont');
  assert.equal(toSeconds('4:05'), 245);
  assert.equal(toSeconds('KARAOKE'), 0);
  for (const url of ['https://youtu.be/9Lxm0iSnKNc?si=abc', 'https://www.youtube.com/watch?v=9Lxm0iSnKNc&t=3', 'https://m.youtube.com/watch?app=desktop&v=9Lxm0iSnKNc', 'https://youtube.com/shorts/9Lxm0iSnKNc']) assert.equal(videoIdFrom(url), '9Lxm0iSnKNc');
  assert.equal(videoIdFrom('dancing queen'), null);
});
