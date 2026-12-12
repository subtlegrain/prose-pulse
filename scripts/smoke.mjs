// Headless smoke test: serves dist/ on PORT, drives Chrome with audio stubbed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.PORT || 4173);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(dist, url === '/' ? 'index.html' : url);
  if (!file.startsWith(dist) || !fs.existsSync(file)) file = path.join(dist, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

/** Fake Web Audio: records what the app schedules. */
const STUB = () => {
  const log = { created: 0, oscStarts: 0, noiseStarts: 0, contexts: 0 };
  window.__audioLog = log;
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = (extra = {}) => {
    log.created++;
    return { connect(n) { return n; }, disconnect() {}, gain: param(), frequency: param(), detune: param(), Q: param(), delayTime: param(), threshold: param(), ratio: param(), ...extra };
  };
  class FakeCtx {
    constructor() { log.contexts++; this.sampleRate = 44100; this.destination = node(); this.state = 'running'; this._t0 = performance.now(); }
    get currentTime() { return (performance.now() - this._t0) / 1000; }
    resume() { return Promise.resolve(); }
    createGain() { return node(); }
    createBiquadFilter() { return node({ type: 'lowpass' }); }
    createDelay() { return node(); }
    createDynamicsCompressor() { return node(); }
    createOscillator() { return node({ type: 'sine', start() { log.oscStarts++; }, stop() {} }); }
    createBufferSource() { return node({ buffer: null, start() { log.noiseStarts++; }, stop() {} }); }
    createBuffer(_c, len) { return { getChannelData: () => new Float32Array(len) }; }
  }
  window.AudioContext = FakeCtx;
  window.webkitAudioContext = FakeCtx;
};
const BROKEN = () => {
  window.AudioContext = function () { throw new Error('blocked'); };
  window.webkitAudioContext = undefined;
};

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
});

let failures = 0;
let passes = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name} ${detail}`); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(stub, width = 1280, height = 900) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(stub);
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 10000 });
  return { page, errors };
}

const canvasInk = (page, sel = '.strip canvas') =>
  page.$eval(sel, (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
    return n / (c.width * c.height);
  });

try {
  console.log('Prose Pulse smoke test');
  const { page, errors } = await open(STUB);
  let st = await page.evaluate(() => window.__app.state);
  check('opens on the flat sample', st.drafts[0].text.startsWith('Our team has been working'));
  check('flat sample scores as a drone', st.drafts[0].score < 40 && st.drafts[0].label === 'Drone', `score=${st.drafts[0].score}`);
  check('strip canvas is not blank', (await canvasInk(page)) > 0.02);
  check('mirror has one mark per sentence', (await page.$$eval('.mirror mark', (m) => m.length)) === st.drafts[0].sentences);
  check('issue list rendered', (await page.$$eval('.issue', (b) => b.length)) > 3);
  check('no AudioContext before a gesture', (await page.evaluate(() => window.__audioLog.contexts)) === 0);

  await page.click('#play');
  await sleep(700);
  st = await page.evaluate(() => window.__app.state);
  const log = await page.evaluate(() => window.__audioLog);
  check('Play click creates one AudioContext', log.contexts === 1);
  check('notes and drum bursts scheduled', log.oscStarts >= st.drafts[0].sentences * 3 && log.noiseStarts > 0, JSON.stringify(log));
  check('playing with a current sentence', st.playing && st.current >= 0);
  check('current sentence highlighted in text', (await page.$$('.mirror mark.now')).length === 1);
  await page.click('#play');
  st = await page.evaluate(() => window.__app.state);
  check('Stop halts playback', !st.playing && (await page.$$('.mirror mark.now')).length === 0);

  // Rewritten sample grooves.
  await page.click('#samples button[data-id="varied"]');
  st = await page.evaluate(() => window.__app.state);
  check('rewritten sample scores higher', st.drafts[0].score > 80, `score=${st.drafts[0].score}`);

  // Click a bar -> focus that sentence.
  const box = await (await page.$('.strip canvas')).boundingBox();
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height / 2);
  st = await page.evaluate(() => window.__app.state);
  check('clicking a bar focuses its sentence', st.drafts[0].focus >= 0);
  const sel = await page.$eval('.editor textarea', (t) => t.value.slice(t.selectionStart, t.selectionEnd));
  check('clicked sentence is selected in the editor', sel.length > 0);

  // Issue list navigation on the cover letter.
  await page.click('#samples button[data-id="cover"]');
  const target = await page.$eval('.issue:nth-of-type(1)', (b) => Number(b.dataset.s));
  const buttons = await page.$$('.issue');
  await buttons[buttons.length - 1].click();
  const lastS = await page.$eval('.issues li:last-child .issue', (b) => Number(b.dataset.s));
  st = await page.evaluate(() => window.__app.state);
  check('issue click jumps to its sentence', st.drafts[0].focus === lastS && target >= 0);

  // Typing updates live.
  await page.$eval('.editor textarea', (t) => {
    t.value = 'Short. This one is a little bit longer than the first. Then a third.';
    t.dispatchEvent(new Event('input'));
  });
  await sleep(80);
  st = await page.evaluate(() => window.__app.state);
  check('typing re-analyzes live', st.drafts[0].sentences === 3);

  // A/B mode.
  await page.evaluate(() => window.__app.loadSample('flat'));
  await page.click('#modes button[data-mode="ab"]');
  st = await page.evaluate(() => window.__app.state);
  check('A/B shows two drafts with stacked strips', st.drafts.length === 2 && (await page.$$('.strip canvas')).length === 2);
  check('A/B: B (rewritten) beats A (flat)', st.drafts[1].score > st.drafts[0].score, `${st.drafts[0].score} vs ${st.drafts[1].score}`);
  check('both strips drawn', (await canvasInk(page, '.strip[data-id="B"] canvas')) > 0.02);
  await page.click('.strip[data-id="B"] .mini-play');
  await sleep(1600);
  st = await page.evaluate(() => window.__app.state);
  check('B plays from its strip button', st.playing && st.playDraft === 1 && st.current >= 1);
  await page.screenshot({ path: path.join(root, 'docs/screenshot.png') });
  await page.evaluate(() => window.__app.stop());

  // Single-mode hero screenshot: rewritten, mid-play.
  await page.click('#modes button[data-mode="single"]');
  await page.evaluate(() => window.__app.loadSample('varied'));
  await page.evaluate(() => window.__app.play(0, 0));
  await sleep(2300);
  await page.screenshot({ path: path.join(root, 'docs/screenshot-single.png') });
  await page.evaluate(() => window.__app.stop());

  // Copy report does not throw (clipboard may be denied headless).
  await page.click('[data-copy]');
  await sleep(100);
  check('copy report shows a toast', await page.$eval('#toast', (t) => t.classList.contains('show')));
  check('no console errors (stubbed audio)', errors.length === 0, errors.join(' | '));
  await page.close();

  // Audio failure: the visual playhead must keep running.
  const broken = await open(BROKEN);
  await broken.page.click('#play');
  await sleep(900);
  st = await broken.page.evaluate(() => window.__app.state);
  check('audio failure still moves the playhead', st.playing && st.playhead > 0.3 && st.current >= 0, `playhead=${st.playhead}`);
  check('audio failure is explained in the hint', (await broken.page.$eval('#hint', (h) => h.textContent)).includes('unavailable'));
  check('no console errors (broken audio)', broken.errors.length === 0, broken.errors.join(' | '));
  await broken.page.close();

  // Narrow viewport.
  const narrow = await open(STUB, 720, 900);
  const overflow = await narrow.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no horizontal overflow at 720px', overflow <= 0, `overflow=${overflow}`);
  await narrow.page.screenshot({ path: '/tmp/pp-720.png', fullPage: true });
  check('canvas drawn at 720px', (await canvasInk(narrow.page)) > 0.02);
  await narrow.page.close();
} catch (e) {
  failures++;
  console.error('Smoke test crashed:', e);
} finally {
  await browser.close();
  server.close();
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
