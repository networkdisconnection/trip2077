// The pages of the running stack in a real browser (tools/ci/run.sh stack), in the Chromium image of
// tools/ci/chrome/Dockerfile, on both networks: a visitor from outside opens http://trip.example.org:8080,
// an editor on the home network http://192.168.247.10:8080. Nothing else can be reached (no name is
// looked up), so the map says that it cannot load and everything else has to work without it.
//   1. visitor, phone: cards, days, no hotel and no flight, the Thai page, the log-in dialog
//   2. editor, desktop: logs in, opens the editor, changes a place's address, saves
//   3. visitor again: the new address is on the card
// stdin: { email, password } of the run's editor account (never printed). Screenshots: argv[2].
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const VISITOR = 'http://trip.example.org:8080/';
const HOME = 'http://192.168.247.10:8080/';
const outDir = process.argv[2] || '/tmp';
const account = JSON.parse(fs.readFileSync(0, 'utf8'));
const seed = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../seed/trip.json', import.meta.url)), 'utf8'));
/** @type {string[]} */
const secrets = [...seed.stays.flatMap((/** @type {string} */ id) => [seed.places[id].name, seed.places[id].addr, seed.places[id].phone]), ...seed.flights.map((/** @type {{ code: string }} */ f) => f.code)]
  .filter((s) => typeof s === 'string' && s.length >= 4).map((s) => s.toLowerCase());
const [placeId, place] = /** @type {[string, { name: string }]} */ (Object.entries(seed.places).find(([id, p]) => !seed.stays.includes(id) && /** @type {{ addr?: string }} */ (p).addr));

const port = 9333;
const chrome = spawn('/usr/bin/chromium', ['--headless=new', `--remote-debugging-port=${port}`, '--user-data-dir=/tmp/profile', '--no-sandbox', '--disable-dev-shm-usage',
  '--ignore-gpu-blocklist', '--use-angle=gl-egl', '--use-gl=angle', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
  '--host-resolver-rules=MAP trip.example.org 10.207.78.10, MAP * ~NOTFOUND, EXCLUDE 10.207.78.10, EXCLUDE 192.168.247.10, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: 'ignore' });
const t0 = Date.now();
let bad = 0;
const say = (/** @type {string} */ s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${s}`);
const ok = (/** @type {string} */ label, /** @type {boolean} */ pass, /** @type {unknown} */ info = '') => { if (!pass) bad += 1; say(`${pass ? 'OK  ' : 'FAIL'} ${label}${info === '' ? '' : `: ${info}`}`); };
const pause = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });
/** @param {number} code @returns {never} */
const end = (code) => { chrome.kill('SIGKILL'); process.exit(code); };

/** @type {any} */
let version = null;
for (let i = 0; i < 120 && !version; i += 1) version = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json(), () => pause(500));
if (!version) { console.log('FAIL Chromium did not start'); end(1); }
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
/** @type {Map<number, { res: (v: any) => void, rej: (e: Error) => void }>} */
const waiting = new Map();
/** @type {((m: any) => void)[]} */
const listeners = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(String(ev.data));
  const w = waiting.get(m.id);
  if (w) { waiting.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else for (const l of listeners) l(m);
};
/** @param {string} method @param {Record<string, unknown>} [params] @param {string} [sessionId] @returns {Promise<any>} */
const send = (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
  const id = nextId++;
  // a page that loads again right now may never answer
  const late = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: no answer`)); }, 25000);
  waiting.set(id, { res: (v) => { clearTimeout(late); resolve(v); }, rej: (e) => { clearTimeout(late); reject(e); } });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});

/** One page. @param {string} url @param {number} width @param {number} height @param {boolean} [phone] */
async function open(url, width, height, phone = false) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (/** @type {string} */ method, /** @type {Record<string, unknown>} */ params = {}) => send(method, params, sessionId);
  /** @type {string[]} */
  const errors = [];
  listeners.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    // a service outside that cannot be reached is expected here; Chrome's notes about http and old names too
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/ERR_NAME_NOT_RESOLVED|Cross-Origin-Opener-Policy/.test(m.params.entry.text)) errors.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
  });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await page(`${d}.enable`);
  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone });
  await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  /** @param {string} js */
  const run = async (js) => {
    const r = await page('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  /** Until a condition holds. @param {string} label @param {string} js @param {number} [seconds] */
  const until = async (label, js, seconds = 60) => {
    const t = Date.now() + seconds * 1000;
    let v = false;
    while (!v && Date.now() < t) { v = !!(await run(js).catch(() => false)); if (!v) await pause(300); }
    ok(label, v);
    return v;
  };
  const shot = async (/** @type {string} */ name) => { const r = await page('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${outDir}/${name}.png`, Buffer.from(r.data, 'base64')); };
  const text = () => run('document.documentElement.outerHTML.toLowerCase()');
  /** Text as if typed. @param {string} selector @param {string} value */
  const type = async (selector, value) => { await run(`(() => { const e = ${selector}; e.focus(); e.select(); return true; })()`); await page('Input.insertText', { text: value }); };
  const done = async () => { ok('no error in the page', errors.length === 0, errors.slice(0, 5).join(' | ').slice(0, 600)); await send('Target.disposeBrowserContext', { browserContextId }); };
  await page('Page.navigate', { url });
  return { run, until, shot, text, type, done };
}
const button = (/** @type {string} */ scope, /** @type {string} */ words) => `[...document.querySelectorAll(${JSON.stringify(scope)})].find((b) => b.textContent.includes(${JSON.stringify(words)}))`;
const card = `[...document.querySelectorAll('.dbc')].find((c) => c.textContent.includes(${JSON.stringify(place.name)}))`;
const field = (/** @type {string} */ label) => `[...document.querySelectorAll('.ed .ed-row')].find((r) => r.querySelector('label')?.textContent === ${JSON.stringify(label)}).querySelector('input,textarea')`;

try {
  say('== a visitor from outside, on a phone');
  const v = await open(VISITOR, 390, 844, true);
  await v.until('the trip is on the page', `document.querySelectorAll('.dbc').length === ${Object.keys(seed.places).length} && document.querySelectorAll('#dayTabs [role=tab]').length >= ${seed.days.length} && !!document.querySelector('#dayPanel .day')`);
  const html = await v.text();
  ok('no hotel and no flight in it', secrets.every((s) => !html.includes(s)) && html.includes('█'), `${secrets.length} texts looked for`);
  await v.run("document.querySelector('#map').scrollIntoView()");
  await v.until('the map says that its tiles cannot be loaded', "document.querySelector('#mapBoot').classList.contains('err') || !document.querySelector('#mapWarn').hidden", 90);
  await v.shot('visitor');
  await v.run("document.querySelector('#langBtn').click()");
  await v.until('the Thai page', "document.documentElement.lang === 'th' && document.querySelectorAll('.dbc').length > 0 && /แผนที่/.test(document.body.innerText)");
  const thai = await v.text();
  ok('no hotel and no flight in the Thai page', secrets.every((s) => !thai.includes(s)));
  await v.shot('visitor-thai');
  await v.until('the log-in button', "!!document.querySelector('#account .acct-btn')");
  await v.run("(() => { const b = document.querySelector('#account .acct-btn'); b.click(); b.click(); return true; })()");
  await v.until('two quick taps: one log-in dialog', "document.querySelectorAll('dialog[open]').length === 1 && document.querySelectorAll('dialog').length === 1");
  await v.done();

  say('== an editor on the home network');
  const e = await open(HOME, 1366, 900);
  await e.until('the trip is on the page', "document.querySelectorAll('.dbc').length > 0");
  // the button in the HTML does nothing until the page's code has replaced it: press until it answers
  await e.until('the log-in dialog', "!!document.querySelector('#lgEmail') || (document.querySelector('#account .acct-btn').click(), false)");
  await e.type("document.querySelector('#lgEmail')", account.email);
  await e.type("document.querySelector('#lgPw')", account.password);
  await e.run("document.querySelector('.ed-dialog button[type=submit]').click()");
  await e.until('logged in', "!!document.querySelector('.acct-btn.sw:not([disabled])')");
  ok('the editor sees the hotels and the flights', await e.run(`(() => { const t = document.documentElement.outerHTML.toLowerCase(); return ${JSON.stringify(secrets)}.some((s) => t.includes(s)); })()`));
  await e.run("document.querySelector('.acct-btn.sw').click()");
  await e.until('the editor opens', "!!document.querySelector('.ed-tabs')");
  await e.run("document.querySelector('#edtab-places').click()");
  await e.run(`${button('.ed-pbtn', place.name)}.click()`);
  await e.type(field('地址'), '1 Continuous Integration Rd, Bangkok 10110');
  await pause(700); // the button wakes up a moment after the last change
  await e.shot('editor');
  await e.run(`${button('.ed button', '儲存')}.click()`);
  await e.until(`saved: the new address of ${placeId} is on its card`, `/Continuous Integration/.test(${card}?.querySelector('.addr')?.textContent || '')`);
  await e.done();

  say('== a visitor again');
  const w = await open(VISITOR, 1366, 900);
  await w.until('sees the new address', `/Continuous Integration/.test(${card}?.querySelector('.addr')?.textContent || '')`);
  await w.shot('visitor-after');
  await w.done();
} catch (err) {
  ok('the page test ran to its end', false, err instanceof Error ? err.message : String(err));
}
console.log(bad ? `${bad} check(s) FAILED` : 'all page checks OK');
end(bad ? 1 : 0);
