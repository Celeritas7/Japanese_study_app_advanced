import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createVerifiedTechnicalClient } from '../js/technical-session.mjs';

const origin = 'https://ulgrfumbwjovbjzjiems.supabase.co';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const user = id => ({ id, email_confirmed_at: '2026-01-01', is_anonymous: false });
function fixture(transport = async () => new Response('[{"id":1}]', { headers: { 'content-range': '0-0/1' } }), options = {}) {
  let session = { access_token: 'token-a', user: user(A) }, listener;
  const calls = [];
  const result = createVerifiedTechnicalClient((url, key, options) => {
    const sdk = createClient(url, key, { ...options,
      auth: { ...options.auth, autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
    // Keep the installed SDK's builders, bearer selection and response handling.
    // Only Auth and final transport are fixtures; no hosted request is possible.
    sdk.auth.getSession = async () => ({ data: { session }, error: null });
    sdk.auth.getUser = async token => ({ data: { user: user(token === 'token-b' ? B : A) }, error: null });
    sdk.auth.onAuthStateChange = fn => {
      listener = fn; return { data: { subscription: { unsubscribe() {} } } };
    };
    return sdk;
  }, origin, 'sb_publishable_fixture', { ...options, fetchImpl: async (...args) => {
    calls.push(args); return transport(...args);
  } });
  return { ...result, calls,
    change(id, { event = true } = {}) {
      session = { access_token: id === A ? 'token-a' : 'token-b', user: user(id) };
      if (event) listener('SIGNED_IN', session);
    }
  };
}

test('installed SDK keeps query shape, count and strips the private generation marker', async () => {
  const f = fixture();
  const r = await f.client.from('fixture_rows').select('id', { count: 'exact' }).eq('id', 1).range(0, 9);
  assert.equal(r.error, null); assert.deepEqual(r.data, [{ id: 1 }]); assert.equal(r.count, 1);
  const [url, options] = f.calls[0];
  assert.equal(new URL(url).searchParams.get('id'), 'eq.1');
  assert.equal(new Headers(options.headers).get('authorization'), 'Bearer token-a');
  assert.equal(new Headers(options.headers).has('x-ol3c-generation'), false);
  f.gate.close();
});

test('installed SDK rejects a lazy builder created under A after A-B-A changes', async () => {
  const f = fixture(); const lease = await f.gate.begin();
  const query = f.client.from('fixture_rows').select('id');
  f.change(B); f.change(A);
  const r = await query;
  assert.ok(r.error); assert.equal(f.calls.length, 0);
  f.gate.release(lease); f.gate.close();
});

test('installed SDK detects a silent token/account change before dispatch', async () => {
  const f = fixture(); const lease = await f.gate.begin();
  const query = f.client.from('fixture_rows').update({ value: 2 }).eq('id', 1);
  f.change(B, { event: false });
  const r = await query;
  assert.ok(r.error); assert.equal(f.calls.length, 0);
  await assert.rejects(f.gate.assert(lease));
  f.gate.close();
});

test('a logical A operation cannot create a B RPC after its preflight await', async () => {
  const f = fixture(); const lease = await f.gate.begin();
  f.change(B);
  const r = await f.gate.scope(lease).rpc('fixture_write', { p_user_id: A, p_value: 1 });
  assert.ok(r.error); assert.equal(f.calls.length, 0);
  f.gate.close();
});

test('installed SDK dispatches each uncertain mutation once and reports no confirmed data', async () => {
  for (const transport of [async () => { throw new Error('lost acknowledgement'); },
    async () => new Response('', { status: 503 })]) {
    const f = fixture(transport);
    const r = await f.client.rpc('fixture_write', { p_value: 1 });
    assert.ok(r.error); assert.equal(r.data, null); assert.equal(f.calls.length, 1);
    f.gate.close();
  }
});

test('released mutation lease during request verification cannot dispatch', async () => {
  const f = fixture(undefined, { requireMutationLease: true });
  const lease = await f.gate.begin();
  let finishVerification;
  f.client.auth.getUser = () => new Promise(resolve => { finishVerification = resolve; });
  const request = Promise.resolve(f.gate.scope(lease).from('fixture_rows').update({ value: 2 }).eq('id', 1).select());
  while (!finishVerification) await new Promise(resolve => setTimeout(resolve, 0));
  f.gate.release(lease);
  finishVerification({ data: { user: user(A) }, error: null });
  const result = await request;
  assert.ok(result.error); assert.equal(result.data, null); assert.equal(f.calls.length, 0);
  f.gate.close();
});

test('released operation after dispatch cannot expose a delayed confirmed response', async () => {
  let finish;
  const f = fixture(() => new Promise(resolve => { finish = resolve; }), { requireMutationLease: true });
  const lease = await f.gate.begin();
  const request = Promise.resolve(f.gate.scope(lease).from('fixture_rows').update({ value: 2 }).eq('id', 1).select());
  while (!finish) await new Promise(resolve => setTimeout(resolve, 0));
  f.gate.release(lease); finish(new Response('[{"id":1,"value":2}]'));
  const result = await request;
  assert.ok(result.error); assert.equal(result.data, null); assert.equal(f.calls.length, 1);
  assert.match(result.error.message, /UNCONFIRMED/);
  f.gate.close();
});
