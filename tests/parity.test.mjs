// v4.0.3: search/browse/related requests must stay byte-identical to upstream v4.0.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
async function capture(mod) {
  const reqs = [];
  globalThis.host = { apiVersion: 1, http: { async json(r) { reqs.push(r); return {}; } } };
  const calls = [
    () => mod.browse({ sourceInstanceId: 's', query: 'PRESSURE $$$ Blaqbonez' }),
    () => mod.browse({ sourceInstanceId: 's', parent: null }),
    () => mod.browse({ sourceInstanceId: 's', parent: 'related:fxlmGUGiEq0' }),
    () => mod.browse({ sourceInstanceId: 's', query: 'x', cursor: JSON.stringify({ parent: null, query: 'x', token: 't', offset: 5 }) }),
  ];
  for (const c of calls) { try { await c(); } catch (_) {} }
  delete globalThis.host;
  return reqs;
}
test('search and browse requests match upstream v4.0.0 exactly', async () => {
  const up = await capture(await import('./upstream-v4.0.0.mjs'));
  const ours = await capture(await import('../dist/index.esm.js'));
  assert.ok(up.length >= 3);
  assert.deepEqual(ours, up);
});
