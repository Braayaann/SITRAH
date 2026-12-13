import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Exercise the actual handler without requiring a browser or a JSX transform.
const source = readFileSync(new URL('./main.jsx', import.meta.url), 'utf8');
const start = source.indexOf(' async function mutate(');
const end = source.indexOf(' async function exit(', start);
assert.ok(start >= 0 && end > start, 'Mutation handler must exist');
const create = new Function(
  'mutationPending', 'setBusy', 'setError', 'setNotice', 'api', 'open', 'refresh', 'fail', 'notify',
  source.slice(start, end) + '; return mutate;'
);

function setup(api, refresh = async () => {}) {
  const lock = {current: false};
  const busy = [];
  const errors = [];
  const notices = [];
  const noop = () => {};
  return {
    lock, busy, errors, notices,
    mutate: create(lock, value => busy.push(value), noop, noop, api,
      async () => {}, refresh, err => errors.push(err), message => notices.push(message)),
  };
}

test('can submit successive actions after a successful request', async () => {
  let calls = 0;
  const h = setup(async () => ({id: ++calls}));
  assert.equal(await h.mutate('cases/1/action/', {}, 'OK'), true);
  assert.equal(await h.mutate('cases/1/action/', {}, 'OK'), true);
  assert.equal(calls, 2);
  assert.equal(h.lock.current, false);
  assert.deepEqual(h.busy, [true, false, true, false]);
  assert.deepEqual(h.notices, ['OK', 'OK']);
});

test('can correct an error and retry without reloading', async () => {
  let calls = 0;
  const error = new Error('Falta un dato obligatorio');
  const h = setup(async () => {
    if (++calls === 1) throw error;
    return {id: 1};
  });
  assert.equal(await h.mutate('cases/1/action/', {}, 'OK'), false);
  assert.deepEqual(h.notices, []);
  assert.equal(h.lock.current, false);
  assert.equal(await h.mutate('cases/1/action/', {}, 'OK'), true);
  assert.equal(calls, 2);
  assert.deepEqual(h.errors, [error]);
});

test('a successful save still confirms when refreshing the list fails', async () => {
  const error = new Error('No se pudo actualizar la bandeja');
  const h = setup(async () => ({id: 1}), async () => { throw error; });
  assert.equal(await h.mutate('cases/1/action/', {}, 'Pago registrado.'), true);
  assert.deepEqual(h.notices, ['Pago registrado.']);
  assert.deepEqual(h.errors, [error]);
});

test('rejects duplicate submissions until the request and refresh finish', async () => {
  let calls = 0;
  let finishRefresh;
  const refreshing = new Promise(resolve => { finishRefresh = resolve; });
  const h = setup(async () => ({id: ++calls}), () => refreshing);
  const first = h.mutate('cases/1/action/', {}, 'OK');
  assert.equal(await h.mutate('cases/1/action/', {}, 'OK'), false);
  assert.equal(calls, 1);
  assert.equal(h.lock.current, true);
  finishRefresh();
  assert.equal(await first, true);
  assert.equal(h.lock.current, false);
  assert.equal(await h.mutate('cases/1/action/', {}, 'OK'), true);
  assert.equal(calls, 2);
});
