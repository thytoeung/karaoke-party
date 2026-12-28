import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Catalog } from '../lib/catalog.js';

test('songs guests find are kept, unless the host removed them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'karaoke-'));
  try {
    writeFileSync(join(dir, 'catalog.base.json'), JSON.stringify([{ id: 'base', song: 'Known', artist: 'X', title: 'Known', categories: ['Popular'] }]));
    const found = { id: 'new', song: 'Fresh Find', artist: '', title: 'Fresh Find' };
    const catalog = new Catalog(dir);
    assert.equal(catalog.addFromGuest(catalog.get('base')), false);
    assert.deepEqual(catalog.get('base').categories, ['Popular']);
    assert.equal(catalog.addFromGuest(found), true);
    assert.equal(catalog.addFromGuest(found), false);

    const reopened = new Catalog(dir);
    assert.equal(reopened.search({ q: 'fresh' }).total, 1);
    assert.deepEqual(reopened.get('new').categories, ['Added by guests']);
    for (const id of ['new', 'base']) {
      reopened.remove(id);
      assert.equal(new Catalog(dir).addFromGuest({ ...found, id }), false);
    }
    reopened.put({ ...found, categories: ['Popular'] });
    assert.equal(new Catalog(dir).get('new').song, 'Fresh Find');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
