#!/usr/bin/env node
/**
 * node scripts/bump-version.mjs 1.0.69 --check-published [--dry-run]
 *
 * Sets the version in package.json, package-lock.json and app.json, and, when an android/
 * folder exists, in android/app/build.gradle too. (android/ is generated from app.json.)
 * --check-published reads https://funnelswift.net/app/version.json first. If that version is
 *   already out, the next free number is used, because phones only offer a newer one.
 * versionCode goes up by one whenever the version changes.
 * Everything is checked first: if any file isn't as expected, nothing is written.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
let version = args.find(a => !a.startsWith('--')) ?? '';
const fail = m => { console.error(`Stopped, nothing changed: ${m}`); process.exit(1); };
const OK = /^\d+\.\d+\.\d+$/;
if (!OK.test(version)) fail('give a version like 1.0.69');

const newer = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const read = f => (existsSync(f) ? readFileSync(f, 'utf8') : fail(`${f} not found. Run this from the app's root folder.`));
const json = f => { const text = read(f); try { return { data: JSON.parse(text), indent: text.match(/\n([ \t]+)"/)?.[1] ?? '  ', nl: text.endsWith('\n') ? '\n' : '' }; } catch { return fail(`${f} is not valid JSON`); } };

if (args.includes('--check-published')) {
  const url = process.env.VERSION_URL ?? 'https://funnelswift.net/app/version.json';
  let live;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`status ${r.status}`); live = String((await r.json()).version); }
  catch (e) { fail(`could not read ${url} (${e.message})`); }
  if (!OK.test(live)) fail(`${url} has no usable version`);
  if (!newer(version, live)) { const p = live.split('.').map(Number); p[2]++; console.log(`${live} is already published, so this build is ${p.join('.')}.`); version = p.join('.'); }
  else console.log(`Published now: ${live}.`);
}

const pkg = json('package.json'), app = json('app.json');
const expo = app.data.expo ?? app.data;
const old = expo.version;
if (OK.test(old ?? '') && newer(old, version)) fail(`the app is already at ${old}`);
const code = Number(expo.android?.versionCode ?? 0);
if (!Number.isInteger(code) || code < 1) fail('app.json has no whole-number android.versionCode');

const out = [];
const gradleFile = 'android/app/build.gradle';
let top = code, gradle = null;
const NAME = /^(\s*versionName\s*=?\s*)(["'])([^"']+)\2/gm, CODE = /^(\s*versionCode\s*=?\s*)(\d+)\b/gm;
if (existsSync(gradleFile)) {
  gradle = read(gradleFile);
  const names = [...gradle.matchAll(NAME)], codes = [...gradle.matchAll(CODE)];
  if (names.length !== 1 || codes.length !== 1) fail(`expected one plain versionName and versionCode in ${gradleFile}, found ${names.length} and ${codes.length}`);
  top = Math.max(top, Number(codes[0][2]));
}
const next = old === version ? top : top + 1;

const save = (f, j) => out.push([f, JSON.stringify(j.data, null, j.indent) + j.nl]);
pkg.data.version = version; save('package.json', pkg);
if (existsSync('package-lock.json')) {
  const lock = json('package-lock.json');
  lock.data.version = version;
  if (lock.data.packages?.['']) lock.data.packages[''].version = version;
  save('package-lock.json', lock);
}
expo.version = version; expo.android.versionCode = next; save('app.json', app);
if (gradle) out.push([gradleFile, gradle.replace(NAME, `$1$2${version}$2`).replace(CODE, `$1${next}`)]);

if (!dry) for (const [f, t] of out) writeFileSync(f, t);
console.log(`${dry ? 'Would set' : 'Set'} version ${old} -> ${version}, versionCode ${code} -> ${next} in ${out.map(o => o[0]).join(', ')}`);
