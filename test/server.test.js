import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 5059;
const ask = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: PORT, path, method, headers }, (res) => {
    res.resume();
    res.on('end', () => resolve(res.statusCode));
  });
  req.on('error', reject);
  req.end(body);
});

test('odd requests are refused and the app keeps running', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'karaoke-'));
  const app = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    env: { ...process.env, PORT, KARAOKE_DATA: dir, JOIN_URL: 'http://test', YOUTUBE_API_KEY: '' },
  });
  const closed = new Promise((resolve) => app.once('close', resolve));
  try {
    await new Promise((resolve, reject) => { app.stdout.once('data', resolve); closed.then(() => reject(new Error('The app did not start'))); });
    for (const path of ['//', 'http://', '//:x', '/%', '/../server.js', '/.env']) assert.equal(await ask(path), 404, path);
    const json = { 'content-type': 'application/json' };
    assert.equal(await ask('/api/queue', { method: 'POST', headers: json, body: '{' }), 400);
    assert.equal(await ask('/api/queue', { method: 'POST', headers: json, body: 'null' }), 400);
    assert.equal(await ask('/api/queue', { method: 'POST', body: '{}' }), 415);
    assert.equal(await ask('/host', { headers: { host: 'evil.example' } }), 403);
    assert.equal(await ask('/'), 200);
    assert.equal(app.exitCode, null);
  } finally {
    app.kill();
    await closed;
    rmSync(dir, { recursive: true, force: true });
  }
});
