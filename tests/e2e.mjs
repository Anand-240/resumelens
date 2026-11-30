// End-to-end browser test for ResumeLens using a headless Chromium browser over CDP.
// No npm deps: uses Node 22's built-in WebSocket and fetch.
//
//   python3 scripts/local_server.py 5173 &        (or a deployed SiteUrl)
//   node tests/e2e.mjs [baseUrl] [outDir]
//
// Set BROWSER=/path/to/chrome to override the browser binary.

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.argv[2] || 'http://localhost:5173').replace(/\/$/, '');
const OUT = resolve(process.argv[3] || join(ROOT, 'evidence', 'e2e'));
mkdirSync(OUT, { recursive: true });

const CANDIDATES = [
  process.env.BROWSER,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].filter(Boolean);
const BROWSER = CANDIDATES.find((p) => existsSync(p));
if (!BROWSER) { console.error('No Chromium-based browser found. Set BROWSER=...'); process.exit(2); }

const PORT = 9333;
const profile = mkdtempSync(join(tmpdir(), 'rl-e2e-'));
const proc = spawn(BROWSER, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, seq = 0;
const pending = new Map();
const consoleErrors = [];
const results = [];

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('browser did not start');
}

function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej, method }));
}

async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`eval failed: ${expr}\n${JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text)}`);
  return r.result.value;
}

async function waitFor(expr, timeout = 15000, label = expr) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await evaluate(expr)) return; } catch { /* page navigating */ }
    await sleep(100);
  }
  throw new Error(`timeout waiting for: ${label}`);
}

async function goto(url) {
  await send('Page.navigate', { url });
  await waitFor('document.readyState === "complete"', 15000, 'page load');
}

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'));
}

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`  PASS  ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log(`  FAIL  ${name}\n        ${e.message.split('\n').join('\n        ')}`);
    await shot('FAIL-' + name.replace(/\W+/g, '-')).catch(() => {});
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

async function setValue(sel, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', {bubbles:true})); })()`);
}
const click = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent || ''`);
const visible = (sel) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); return el.offsetParent !== null && r.width > 0 && r.height > 0; })()`;

async function main() {
  ws = new WebSocket(await connect());
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.rej(new Error(`${p.method}: ${msg.error.message}`)) : p.res(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      const e = msg.params.entry;
      // Expected 4xx from deliberate negative tests are checked separately.
      if (!/status of 4\d\d/.test(e.text)) consoleErrors.push(`log: ${e.text} ${e.url || ''}`);
    }
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

  console.log(`E2E against ${BASE} using ${BROWSER.split('/').pop()}\n`);

  // Make a real PDF of the sample resume with the browser itself.
  const pdfPath = join(OUT, 'sample-resume.pdf');
  await step('generate sample resume PDF', async () => {
    const resume = readFileSync(join(ROOT, 'samples', 'sample-resume.txt'), 'utf8');
    const html = `<html><body style="font:14px Arial;margin:40px"><pre style="font:inherit;white-space:pre-wrap">${resume.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre></body></html>`;
    await goto('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    const { data } = await send('Page.printToPDF', { printBackground: false });
    writeFileSync(pdfPath, Buffer.from(data, 'base64'));
    assert(readFileSync(pdfPath).length > 1000, 'PDF too small');
  });

  await step('home page loads with brutalist UI', async () => {
    await goto(BASE + '/');
    assert((await text('h1')).includes('Three reviewers'), 'hero missing');
    assert(await evaluate(visible('#review-form')), 'form not visible');
    const font = await evaluate(`getComputedStyle(document.body).fontFamily`);
    assert(font.includes('Space Grotesk'), 'font not applied: ' + font);
    await waitFor('!!window.pdfjsLib', 10000, 'pdf.js loaded from CDN');
    await shot('01-home-desktop');
  });

  await step('validation: empty submit shows error, no request', async () => {
    await click('#submit');
    await waitFor(visible('#error'), 3000);
    assert((await text('#error')).includes('role'), 'unexpected error text: ' + await text('#error'));
    await setValue('#role', 'Backend Engineer Intern');
    await click('#submit');
    await waitFor(`document.querySelector('#error').textContent.includes('PDF')`, 3000, 'resume-missing error');
  });

  await step('PDF upload is parsed in the browser', async () => {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
    await send('DOM.setFileInputFiles', { nodeId, files: [pdfPath] });
    await waitFor(`document.querySelector('#drop').classList.contains('ready')`, 15000, 'drop zone ready');
    const sub = await text('#drop-sub');
    assert(/characters extracted/.test(sub), 'no extraction note: ' + sub);
    await shot('02-pdf-ready');
  });

  let firstScore = 0, firstId = '';
  await step('panel review: 3 reviewers, score, fixes, keywords, questions', async () => {
    await click('#submit');
    await waitFor(`document.querySelector('#submit').classList.contains('loading')`, 3000, 'loading state');
    await waitFor(visible('#result-view'), 20000, 'result view');
    await sleep(1500); // score animation
    firstScore = Number(await text('#score'));
    firstId = new URL(await evaluate('location.href')).searchParams.get('id');
    const personas = await evaluate(`[...document.querySelectorAll('#panel .persona strong')].map(e => e.textContent)`);
    assert(JSON.stringify(personas) === JSON.stringify(['ATS Screener', 'Hiring Manager', 'Senior Engineer']), 'panel: ' + personas);
    assert(firstScore > 0 && firstScore <= 100, 'score ' + firstScore);
    assert(/^[0-9a-f]{12}$/.test(firstId), 'url id ' + firstId);
    assert(await evaluate(`document.querySelectorAll('#improvements li').length`) >= 3, 'too few fixes');
    assert(await evaluate(`document.querySelectorAll('#keywords span').length`) >= 1, 'no keywords');
    assert(await evaluate(`document.querySelectorAll('#questions li').length`) >= 3, 'no interview questions');
    assert(!(await evaluate(visible('#journey'))), 'journey should be hidden on first review');
    await shot('03-result-desktop');
  });

  let picked = 0;
  await step('rewrites match the parsed PDF text and can be selected', async () => {
    const boxes = await evaluate(`document.querySelectorAll('#bullets input[type=checkbox]').length`);
    assert(boxes >= 1, 'no selectable rewrites (PDF text did not match model quotes)');
    assert(await evaluate(`document.querySelector('#apply').disabled`), 'apply should start disabled');
    await evaluate(`document.querySelectorAll('#bullets input[type=checkbox]').forEach(cb => cb.click())`);
    picked = boxes;
    assert((await text('#apply .btn-label')) === `Apply ${boxes} and re-score`, 'label: ' + await text('#apply .btn-label'));
    await shot('04-rewrites-selected');
  });

  let secondScore = 0;
  await step('apply and re-score raises the score and shows the journey', async () => {
    await click('#apply');
    await waitFor(visible('#journey'), 20000, 'journey');
    await sleep(1500);
    secondScore = Number(await text('#score'));
    const delta = await text('#journey-delta');
    if (BASE.includes('localhost')) assert(secondScore > firstScore, `score did not improve: ${firstScore} -> ${secondScore}`);
    const want = secondScore - firstScore; assert(delta === (want > 0 ? '+' : '') + want, 'delta ' + delta);
    const steps = await evaluate(`[...document.querySelectorAll('#journey-steps a, #journey-steps .now')].map(e => e.textContent)`);
    assert(steps[0] === String(firstScore) && steps.at(-1) === String(secondScore), 'steps ' + steps);
    await evaluate('window.scrollTo(0,0)');
    await shot('05-journey-desktop');
  });

  await step('refresh keeps the fix loop (sessionStorage)', async () => {
    await send('Page.reload');
    await waitFor(visible('#result-view'), 15000);
    await waitFor(`document.querySelectorAll('#panel .persona').length === 3`, 5000);
    assert(!(await evaluate(visible('#loop-note'))) || !(await text('#loop-note')).includes('read-only'), 'should not be read-only after refresh');
  });

  await step('journey link opens the earlier review; back button returns', async () => {
    await click('#journey-steps a');
    await waitFor(`location.search.includes(${JSON.stringify(firstId)})`, 5000);
    await waitFor(`document.querySelector('#score').textContent === ${JSON.stringify(String(firstScore))}`, 8000, 'first score shown');
    await send('Runtime.evaluate', { expression: 'history.back()' });
    await waitFor(`document.querySelector('#journey') && !document.querySelector('#journey').hidden`, 8000, 'back to latest');
  });

  await step('share link in a fresh session is read-only and hides resume text', async () => {
    const url = await evaluate('location.href');
    await evaluate('sessionStorage.clear()');
    await goto(url);
    await waitFor(visible('#result-view'), 15000);
    await waitFor(visible('#loop-note'), 5000);
    assert((await text('#loop-note')).includes('read-only'), 'note: ' + await text('#loop-note'));
    assert(await evaluate(`document.querySelectorAll('#bullets input').length`) === 0, 'checkboxes on shared view');
    const id = new URL(url).searchParams.get('id');
    const api = await (await fetch(`${BASE}/config.json`)).json().catch(() => null);
    if (api) {
      const body = await (await fetch(`${api.apiUrl}/reviews/${id}`)).json();
      assert(!('resumeText' in body), 'GET leaks resumeText');
    }
  });

  await step('bad share link shows a friendly error', async () => {
    await goto(BASE + '/?id=ffffffffffff');
    await waitFor(visible('#error'), 8000);
    assert((await text('#error')).includes('not found'), 'error: ' + await text('#error'));
  });

  await step('paste text + job description flow', async () => {
    await goto(BASE + '/');
    await setValue('#role', 'Cloud Intern');
    await setValue('#text', readFileSync(join(ROOT, 'samples', 'sample-resume.txt'), 'utf8'));
    await setValue('#jd', 'We need Kubernetes, Terraform and Python experience.');
    await click('#submit');
    await waitFor(visible('#result-view'), 20000);
    assert((await text('#result-role')).includes('with job description'), 'jd label missing');
    const kws = await evaluate(`[...document.querySelectorAll('#keywords span')].map(e => e.textContent)`);
    if (BASE.includes('localhost')) assert(kws.includes('Kubernetes'), 'JD keyword not surfaced: ' + kws);
  });

  await step('model output is rendered as text, never HTML', async () => {
    const hasInjected = await evaluate(`!!document.querySelector('#result-view script, #result-view img, #result-view iframe')`);
    assert(!hasInjected, 'unexpected elements in result view');
  });

  await step('mobile 390px: no horizontal scroll', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.reload');
    await waitFor(visible('#result-view'), 15000);
    await sleep(1200);
    const sw = await evaluate('document.documentElement.scrollWidth');
    assert(sw <= 390, 'page is ' + sw + 'px wide on a 390px screen');
    await shot('06-result-mobile');
    await goto(BASE + '/');
    const sw2 = await evaluate('document.documentElement.scrollWidth');
    assert(sw2 <= 390, 'home is ' + sw2 + 'px wide on mobile');
    await shot('07-home-mobile');
    await send('Emulation.clearDeviceMetricsOverride');
  });

  await step('dark mode renders', async () => {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await goto(BASE + '/');
    const bg = await evaluate('getComputedStyle(document.body).backgroundColor');
    assert(bg === 'rgb(17, 17, 17)', 'dark bg ' + bg);
    await shot('08-home-dark');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  });

  await step('no JS errors in the console', async () => {
    assert(consoleErrors.length === 0, consoleErrors.join('\n'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Score journey: ${firstScore} -> ${secondScore} after applying ${picked} rewrites.`);
  console.log(`Screenshots: ${OUT}`);
  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ base: BASE, firstScore, secondScore, results }, null, 2));
  return failed.length ? 1 : 0;
}

let code = 1;
try { code = await main(); } catch (e) { console.error(e); }
try { ws?.close(); } catch { /* ignore */ }
proc.kill();
process.exit(code);
