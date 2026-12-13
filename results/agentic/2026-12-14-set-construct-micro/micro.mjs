// Loads two builds' typed-array + reflect installers into Chromium 41 (Electron 0.24),
// checks behaviour, and times set() and a Babel-style subclass `new`. Each variant gets a fresh page.
//   node micro.mjs <electron binary> <electron app dir> <old modules dir> <new modules dir>
// The modules dirs are dist/usage/modules of a Spackle build. output.txt is one run of this:
// old = 0.1.0-beta.0, new = this change.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [ELECTRON, APP, OLD, NEW] = process.argv.slice(2).map((p) => (p.endsWith('/') || !/modules$/.test(p) ? p : p + '/'));
const PORT = 9271;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-profile-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const electron = spawn(ELECTRON, [APP, String(PORT), profile], { stdio: 'ignore' });
process.on('exit', () => electron.kill('SIGKILL'));
setTimeout(() => { console.log('micro timeout'); process.exit(1); }, 300000);

let target = null;
for (let i = 0; i < 60 && !target; i++) {
  try { target = (await (await fetch('http://127.0.0.1:' + PORT + '/json')).json()).find((t) => t.type === 'page'); } catch {}
  if (!target) await sleep(500);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.result?.wasThrown) throw new Error(JSON.stringify(r.result.result));
  return r.result?.result?.value;
};
const asScript = (file, names) => '(function(){' + fs.readFileSync(file, 'utf8').replace(/^export \{[^}]*\};?\s*$/m, '') + '\nwindow.__m = window.__m || {};' + names.map((n) => `window.__m.${n} = ${n};`).join('') + '})()';

const CHECKS = `(function(){
  var out = {};
  var nativeLike = /native code/.test(Function.prototype.toString.call(Uint8Array.prototype.set));
  out.setIsNative = nativeLike; out.setName = Uint8Array.prototype.set.name; out.setPolyfilled = !!Uint8Array.prototype.set.__polyfilled;
  var t = function(name, fn){ try { out[name] = fn(); } catch (e) { out[name] = 'threw ' + e.name + ': ' + e.message; } };
  t('primitive', function(){ var a = new Int8Array(2); a.set(1); a.set('2', 1); return [a[0], a[1]].join(','); });
  t('arrayLikeOffset', function(){ var a = new Uint8ClampedArray(2); a.set({length:1, 0:3}, 1); return [a[0], a[1]].join(','); });
  t('tooLong', function(){ new Uint8Array(2).set([1,2,3]); return 'no throw'; });
  t('negOffset', function(){ new Uint8Array(2).set([1], -1); return 'no throw'; });
  t('infOffset', function(){ new Uint8Array(2).set([1], Infinity); return 'no throw'; });
  t('fracOffset', function(){ var a = new Uint8Array(3); a.set([9], 1.7); return [].join.call(a, ','); });
  t('nanOffset', function(){ var a = new Uint8Array(2); a.set([9], NaN); return [].join.call(a, ','); });
  t('emptyAtEnd', function(){ new Uint8Array(2).set([], 2); return 'ok'; });
  t('nullSource', function(){ new Uint8Array(2).set(null); return 'no throw'; });
  t('undefinedSource', function(){ new Uint8Array(2).set(undefined); return 'no throw'; });
  t('typedSource', function(){ var a = new Float32Array(4); a.set(new Float32Array([1.5, 2.5]), 2); return [].join.call(a, ','); });
  t('overlap', function(){ var b = new Uint8Array([1,2,3,4]); b.set(b.subarray(0, 3), 1); return [].join.call(b, ','); });
  t('crossType', function(){ var a = new Int16Array(2); a.set(new Float64Array([1.9, -2.9])); return [].join.call(a, ','); });
  t('badThis', function(){ Uint8Array.prototype.set.call({}, [1]); return 'no throw'; });
  t('setLength', function(){ return Uint8Array.prototype.set.length; });
  t('reflectBoolean', function(){ return Boolean.prototype.valueOf.call(Reflect.construct(Boolean, [], function(){})); });
  t('reflectSubclass', function(){
    function P(a){ this.a = a; } function C(){ return Reflect.construct(P, arguments, C); }
    C.prototype = Object.create(P.prototype); var c = new C(7); return c.a + ' ' + (c instanceof C);
  });
  t('reflectArray', function(){ function X(){} X.prototype = Object.create(Array.prototype); var r = Reflect.construct(Array, [3], X); return r.length + ' ' + (r instanceof X) + ' ' + Array.isArray(r); });
  t('reflectSwappedTarget', function(){
    var hits = []; function A(){ hits.push('A'); } function B(){ hits.push('B'); }
    Reflect.construct(A, [], B); Reflect.construct(B, [], A); Reflect.construct(A, [], B); return hits.join('');
  });
  return out;
})()`;

const BENCH = `(function(){
  var r = {};
  var dst = new Float32Array(8192), srcT = new Float32Array(1024), srcA = []; for (var i = 0; i < 1024; i++) { srcT[i] = i; srcA.push(i); }
  var t0 = Date.now(); for (var k = 0; k < 4000; k++) dst.set(srcT, (k & 7) * 1024); r.setTypedMs = Date.now() - t0;
  t0 = Date.now(); for (var k2 = 0; k2 < 1000; k2++) dst.set(srcA, (k2 & 7) * 1024); r.setArrayMs = Date.now() - t0;
  t0 = Date.now(); var small = new Float32Array(8); for (var k3 = 0; k3 < 300000; k3++) dst.set(small, k3 & 1023); r.setSmallMs = Date.now() - t0;
  // Babel 7 _createSuper shape, parent with a realistic body
  function Parent(a, b) { this.a = a; this.b = b; this.c = null; this.d = []; this.e = {}; if (a > 1e9) { this.f = String(a) + String(b) + JSON.stringify(this.e) + this.d.join(',') + 'padding padding padding padding padding padding padding padding'; } }
  function Child() { return Reflect.construct(Parent, arguments, Child); }
  Child.prototype = Object.create(Parent.prototype, { constructor: { value: Child } });
  t0 = Date.now(); for (var k4 = 0; k4 < 200000; k4++) new Child(k4, 2); r.subclassNewMs = Date.now() - t0;
  return r;
})()`;

const results = {};
let page = 0;
for (const [label, dir] of [['old', OLD], ['new', NEW], ['old', OLD], ['new', NEW], ['old', OLD], ['new', NEW]]) {
  await send('Page.navigate', { url: 'data:text/html,<p>' + (++page) + '</p>' });
  await sleep(800);
  await evaluate(asScript(dir + 'install-typed-array.js', ['installTypedArray']));
  await evaluate(asScript(dir + 'install-reflect.js', ['installReflect']));
  await evaluate('window.__m.installTypedArray(); window.__m.installReflect(); 1');
  if (!results[label]) results[label] = { checks: await evaluate(CHECKS), bench: [] };
  results[label].bench.push(await evaluate(BENCH));
}
console.log(JSON.stringify(await evaluate('navigator.userAgent')));
for (const [label, r] of Object.entries(results)) {
  console.log('==', label);
  console.log(JSON.stringify(r.checks, null, 1));
  console.log(JSON.stringify(r.bench));
}
ws.close();
process.exit(0);
