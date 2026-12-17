// Prove the shipped login path never rides a stale stored session to POST /auth/login.
//
// Runs the REAL lib/http.ts + lib/session.ts source (transpiled with the repo's own TypeScript)
// against a fetch stub that mirrors the FunnelSwift server:
//   * the server scopes every request by the bearer it carries (middleware/db_scope.rs), so a
//     stale token makes /auth/login run in an empty tenant scope -> 401;
//   * a wrong password is 401 {"error":"Invalid email or password"};
//   * a sign-in lock is 429 {"error":"Too many attempts…","retry_after_seconds":N} + Retry-After.
//
// Control arm: the PRE-FIX lib/http.ts (git HEAD source when available, or --old <file>) sends
// the stored token and FAILS the same login — the bug, reproduced.
//
// Usage: node deploy/proof-login-stale-token.mjs [--old <path-to-old-http.ts>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);
const ts = require(path.join(REPO, 'node_modules/typescript'));

let pass = 0;
const fails = [];
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fails.push(name); console.log(`FAIL ${name} :: ${detail}`); }
}

function transpile(src) {
  return ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

function loadModule(src, stubs, cache = {}) {
  const mod = { exports: {} };
  cache['./session'] = cache['./session'] || (() => {
    const sMod = { exports: {} };
    new Function('require', 'module', 'exports', transpile(fs.readFileSync(path.join(REPO, 'lib/session.ts'), 'utf8')))(
      () => { throw new Error('unexpected require in session'); }, sMod, sMod.exports,
    );
    return sMod.exports;
  })();
  const req = (id) => {
    if (id in stubs) return stubs[id];
    if (id === './session') return cache['./session'];
    throw new Error('unexpected require: ' + id);
  };
  new Function('require', 'module', 'exports', transpile(src))(req, mod, mod.exports);
  return { http: mod.exports, session: cache['./session'] };
}

function makeSecureStore(initial) {
  const store = { token: initial };
  return {
    store,
    api: () => ({
      getItemAsync: async (k) => (k === 'funnelswift_auth_token' ? store.token : null),
      setItemAsync: async (k, v) => { if (k === 'funnelswift_auth_token') store.token = v; },
      deleteItemAsync: async (k) => { if (k === 'funnelswift_auth_token') store.token = null; },
    }),
  };
}

const BASE_STUBS = (ss) => ({
  'expo-secure-store': ss.api(),
  'expo-image-manipulator': { manipulateAsync: async () => ({}), SaveFormat: { JPEG: 'jpeg' } },
  '@react-native-async-storage/async-storage': {
    default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
  },
  'expo-file-system/legacy': { readAsStringAsync: async () => '' },
  './captureQueue': { isPlanRefusal: () => false },
});

// The server, as it behaves: any bearer on a request is decoded and scopes the transaction; an
// unreadable bearer on a public door leaves the login query in an empty tenant scope -> 401.
function server(handler) {
  const calls = [];
  const fetchStub = async (url, init = {}) => {
    const headers = init.headers || {};
    const auth = headers['Authorization'] || headers['authorization'] || null;
    calls.push({ url, method: init.method || 'GET', auth, headers, body: init.body });
    return handler({ url, method: init.method || 'GET', auth, init });
  };
  return { calls, fetchStub };
}

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

function listenersOn(session) {
  let count = 0;
  session.onSessionExpired(() => { count++; });
  return () => count;
}

const NEW_SRC = fs.readFileSync(path.join(REPO, 'lib/http.ts'), 'utf8');
const oldArgIdx = process.argv.indexOf('--old');
const OLD_SRC = oldArgIdx > 0 ? fs.readFileSync(process.argv[oldArgIdx + 1], 'utf8') : null;

// ── 1. STALE TOKEN + CORRECT PASSWORD SUCCEEDS, and login sent NO Authorization header ──────────
{
  const realFetch = globalThis.fetch;
  const hit = server(({ url, auth, init }) => {
    if (String(url).endsWith('/auth/login')) {
      if (auth) return json(401, { error: 'Authentication required', status: 401 });
      const body = JSON.parse(init.body || '{}');
      if (body.email === 'david@example.com' && body.password === 'right-password') {
        return json(200, { token: 'fresh-session-token', user: { id: 'u1', email: body.email, name: 'David', role: 'admin', tenant_id: 't1' } });
      }
      return json(401, { error: 'Invalid email or password', status: 401 });
    }
    return json(404, { error: 'not found', status: 404 });
  });
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('STALE-EXPIRED-TOKEN');
  const { http, session } = loadModule(NEW_SRC, BASE_STUBS(ss));
  const expired = listenersOn(session);
  const res = await http.login('david@example.com', 'right-password');
  await http.setToken(res.token); // what AuthContext.signIn does with a 200
  globalThis.fetch = realFetch;
  check('stale token: login with correct password succeeds (200)', res.token === 'fresh-session-token', JSON.stringify(res));
  check('stale token: login POST carried NO Authorization header', hit.calls.length === 1 && hit.calls[0].auth === null, JSON.stringify(hit.calls));
  check('stale token: fresh token stored after sign-in', ss.store.token === 'fresh-session-token', String(ss.store.token));
  check('stale token: a successful sign-in does not announce an expiry', expired() === 0, 'expired=' + expired());
}

// ── 2. WRONG PASSWORD: 401 refusal sentence, no expiry, GOOD stored token survives ──────────────
{
  const realFetch = globalThis.fetch;
  const hit = server(() => json(401, { error: 'Invalid email or password', status: 401 }));
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('GOOD-STORED-TOKEN');
  const { http, session } = loadModule(NEW_SRC, BASE_STUBS(ss));
  const expired = listenersOn(session);
  let err = null;
  try { await http.login('david@example.com', 'wrong-password'); } catch (e) { err = e; }
  globalThis.fetch = realFetch;
  check('wrong password: refuses with status 401', err && err.status === 401, String(err && err.status));
  check('wrong password: shows the server sentence, not a bare Unauthorized',
    err && err.message === 'Invalid email or password', err && err.message);
  check('wrong password: does NOT clear the good stored token', ss.store.token === 'GOOD-STORED-TOKEN', String(ss.store.token));
  check('wrong password: does NOT announce an expired session', expired() === 0, 'expired=' + expired());
}

// ── 3. A real 401 on a session call DOES clear + announce, and keeps the server sentence ────────
{
  const realFetch = globalThis.fetch;
  const hit = server(() => json(401, { error: 'Authentication required', status: 401 }));
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('EXPIRED-TOKEN');
  const { http, session } = loadModule(NEW_SRC, BASE_STUBS(ss));
  const expired = listenersOn(session);
  let err = null;
  try { await http.getMe(); } catch (e) { err = e; }
  globalThis.fetch = realFetch;
  check('real expiry: authenticated call sent the stored bearer', hit.calls[0].auth === 'Bearer EXPIRED-TOKEN', String(hit.calls[0].auth));
  check('real expiry: token removed', ss.store.token === null, String(ss.store.token));
  check('real expiry: session-expired fired once', expired() === 1, 'expired=' + expired());
  check('real expiry: server sentence kept', err && err.status === 401 && err.message === 'Authentication required', err && err.message);
}

// ── 4. EXPLICIT Authorization still wins over the stored session (setInitialPassword) ───────────
{
  const realFetch = globalThis.fetch;
  let captured = null;
  const hit = server(({ init }) => { captured = init.headers; return json(401, { error: 'Invalid signup session', status: 401 }); });
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('STALE-TOKEN');
  const { http, session } = loadModule(NEW_SRC, BASE_STUBS(ss));
  const expired = listenersOn(session);
  let err = null;
  try { await http.setInitialPassword('signup-token-123', 'newpass'); } catch (e) { err = e; }
  globalThis.fetch = realFetch;
  check('explicit bearer wins on setInitialPassword', captured && captured['Authorization'] === 'Bearer signup-token-123', JSON.stringify(captured));
  check('explicit-bearer 401 does NOT clear the stored session', ss.store.token === 'STALE-TOKEN', String(ss.store.token));
  check('explicit-bearer 401 does NOT announce an expiry', expired() === 0, 'expired=' + expired());
  check('explicit-bearer 401 keeps the server sentence', err && err.message === 'Invalid signup session', err && err.message);
}

// ── 5. Other anonymous doors skip the stored session too ────────────────────────────────────────
{
  const realFetch = globalThis.fetch;
  const hit = server(() => json(200, { message: 'ok' }));
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('STALE-TOKEN');
  const { http } = loadModule(NEW_SRC, BASE_STUBS(ss));
  await http.register('new@example.com', 'New Person');
  await http.forgotPassword('new@example.com');
  await http.resetPassword('reset-code', 'a-new-password');
  globalThis.fetch = realFetch;
  check('register/forgot/reset carry no stored Authorization',
    hit.calls.length === 3 && hit.calls.every((c) => c.auth === null),
    JSON.stringify(hit.calls.map((c) => [c.url, c.auth])));
}

// ── 6. 429 sign-in lock: sentence + retry_after_seconds/Retry-After reach the screen ─────────────
{
  const realFetch = globalThis.fetch;
  const lockBody = { error: 'Too many attempts. Try again in 15 minutes, or reset your password.', status: 429, retry_after_seconds: 900 };
  const hit = server(() => json(429, lockBody, { 'Retry-After': '900' }));
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('STALE-TOKEN');
  const { http, session } = loadModule(NEW_SRC, BASE_STUBS(ss));
  const expired = listenersOn(session);
  let err = null;
  try { await http.login('david@example.com', 'whatever'); } catch (e) { err = e; }
  check('429: status 429, server sentence verbatim, retry_after_seconds carried',
    err && err.status === 429 && err.message === lockBody.error && err.retryAfterSeconds === 900,
    err ? `${err.status} ${err.message} retry=${err.retryAfterSeconds}` : 'no error');
  check('429: does not clear stored token or announce expiry', ss.store.token === 'STALE-TOKEN' && expired() === 0, 'token=' + ss.store.token);

  const hit2 = server(() => json(429, { status: 429 }, { 'Retry-After': '120' }));
  globalThis.fetch = hit2.fetchStub;
  const { http: http2 } = loadModule(NEW_SRC, BASE_STUBS(makeSecureStore(null)));
  let err2 = null;
  try { await http2.login('david@example.com', 'whatever'); } catch (e) { err2 = e; }
  globalThis.fetch = realFetch;
  check('429 with header only: Retry-After is carried and worded',
    err2 && err2.status === 429 && err2.retryAfterSeconds === 120 && /Try again in 2 minutes\./.test(err2.message),
    err2 ? `${err2.message} retry=${err2.retryAfterSeconds}` : 'no error');
}

// ── 7. CONTROL: the previous lib/http.ts fails the SAME stale-token login (the bug) ─────────────
if (OLD_SRC) {
  const realFetch = globalThis.fetch;
  const hit = server(({ url, auth }) => {
    if (String(url).endsWith('/auth/login') && auth) return json(401, { error: 'Authentication required', status: 401 });
    return json(200, { token: 'fresh-session-token', user: { id: 'u1' } });
  });
  globalThis.fetch = hit.fetchStub;
  const ss = makeSecureStore('STALE-EXPIRED-TOKEN');
  const { http } = loadModule(OLD_SRC, BASE_STUBS(ss));
  let err = null, ok = false;
  try { await http.login('david@example.com', 'right-password'); ok = true; } catch (e) { err = e; }
  globalThis.fetch = realFetch;
  check('control (pre-fix): stale token was sent on login', hit.calls[0] && !!hit.calls[0].auth, String(hit.calls[0] && hit.calls[0].auth));
  check('control (pre-fix): correct password fails 401 "Unauthorized" — the reported bug', !ok && err && err.status === 401, err && err.message);
}

console.log(`\nRESULT ${fails.length ? 'FAIL' : 'PASS'} (${pass} passed, ${fails.length} failed)`);
process.exit(fails.length ? 1 : 0);
