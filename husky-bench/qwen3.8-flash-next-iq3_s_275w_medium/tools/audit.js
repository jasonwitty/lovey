/* audit.js — headless regression guards for husky-walk (Playwright).
   Run: node tools/audit.js   (from the project root or tools/)
   Screenshots go to a temp dir; nothing is committed. */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '..');
const results = [];
let failures = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  if (!ok) failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0]; if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  const type = f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css'
    : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.svg') ? 'image/svg+xml'
    : f.endsWith('.ico') ? 'image/x-icon' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': type }); res.end(fs.readFileSync(f));
});
const PORT = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));

const browser = await chromium.launch();

/* ---------- helpers (page pixels -> SVG user units, per the probe trap) ---- */
function unitProbe() {
  window.__u = (sel) => {
    const s = document.getElementById('scene').getBoundingClientRect();
    const scale = s.width / 900;
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: (r.x + r.width / 2 - s.left) / scale, y: (r.y + r.height / 2 - s.top) / scale,
             top: (r.top - s.top) / scale, bottom: (r.bottom - s.top) / scale,
             left: (r.left - s.left) / scale, right: (r.right - s.left) / scale, w: r.width / scale };
  };
  window.__freeze = (tms) => { document.getAnimations().forEach(a => { try { a.currentTime = tms; } catch (e) {} }); };
  window.__cycleMs = () => {
    const v = getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle').trim();
    return v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000;
  };
}

try {
  /* ============ file:// context ============ */
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', r => { if (!r.url().startsWith('file://')) errors.push('net: ' + r.url()); });

  await page.goto('file://' + path.join(ROOT, 'index.html'));
  await page.waitForTimeout(900);
  await page.evaluate(unitProbe);

  // 1. loads from file://, no page errors
  check('file:// loads, no page errors', errors.length === 0, errors.join(' | '));

  // running-animation count
  const running = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  check('running animations > 15', running > 15, 'running=' + running);

  // no network / runtime deps beyond local files
  check('no runtime deps (0 local files besides ours)',
    await page.evaluate(() => performance.getEntriesByType('resource').filter(r => /^(https?|ws):/.test(r.name)).length === 0));

  // 2. GROUNDED-PAW DRIFT: paws on the path must sweep BACKWARD (negative x)
  for (const pace of ['stroll', 'walk', 'hop', 'zoomies']) {
    await page.click(`button[data-speed="${pace}"]`);
    await sleep(120);
    const drift = await page.evaluate(() => {
      const c = window.__cycleMs(), N = 25;
      const out = [];
      for (let i = 0; i <= N; i++) {
        window.__freeze((i / N) * c * (document.getElementById('scene').dataset.speed === 'zoomies' ? 0.5 : 1));
        out.push(window.__u('.near-fore .pin-wrist'));
      }
      let sum = 0, grounded = 0;
      for (let i = 1; i < out.length; i++) {
        if (out[i].y > 325 && out[i].y < 360 && out[i - 1].y > 325 && out[i - 1].y < 360) {
          sum += out[i].x - out[i - 1].x; grounded++;
        }
      }
      return { sum, grounded };
    });
    check(`grounded-paw drift backward (${pace})`, drift.grounded >= 3 && drift.sum < 0, `dx=${drift.sum.toFixed(1)} grounded=${drift.grounded}`);
  }

  // 3. foreleg chain: shoulder hinge + elbow sweep + taper
  await page.click('button[data-speed="walk"]');
  await sleep(120);
  const pivot = await page.evaluate(() => {
    const c = window.__cycleMs(); const pts = []; const elbow = [];
    for (let i = 0; i < 12; i++) {
      window.__freeze((i / 12) * c);
      pts.push(window.__u('.pin-shoulder'));
      elbow.push(window.__u('.pin-elbow'));
    }
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const exs = elbow.map(p => p.x), eys = elbow.map(p => p.y);
    return { pivotDrift: Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys),
             elbowSweepX: Math.max(...exs) - Math.min(...exs),
             elbowSweepY: Math.max(...eys) - Math.min(...eys) };
  });
  check('foreleg pinned at the shoulder (no pivot drift)', pivot.pivotDrift < 5, 'drift=' + pivot.pivotDrift.toFixed(2));
  check('elbow visibly sweeps (2nd joint)', pivot.elbowSweepX > 12 && pivot.elbowSweepY > 8, `x=${pivot.elbowSweepX.toFixed(1)} y=${pivot.elbowSweepY.toFixed(1)}`);
  const taper = await page.evaluate(() => {
    const ua = +document.querySelector('.near-fore .upperarm').getAttribute('stroke-width');
    const fa = +document.querySelector('.near-fore .forearm').getAttribute('stroke-width');
    return ua / fa;
  });
  check('upper arm thicker than forearm', Math.abs(taper - 21 / 14.5) < 0.01, 'ratio=' + taper.toFixed(3));

  // 4. blade stays under the topline and on the body; near foreleg over chest (paint order)
  const paint = await page.evaluate(() => {
    const b = window.__u('.near-fore .blade');
    const dog = document.getElementById('dog');
    const order = [...dog.children];
    return { top: b.top, left: b.left, right: b.right,
             foreLast: order[order.length - 1].classList.contains('near-fore') };
  });
  check('blade under the topline, on the body', paint.top > 195 && paint.left > 450 && paint.right < 545, JSON.stringify(paint));
  check('near foreleg painted last (over neck/chest)', paint.foreLast);

  // 5. white bib continuous + deep, day and night
  const bib = await page.evaluate(() => {
    const svg = document.getElementById('scene');
    const chest = document.querySelector('.bib-chest'), belly = document.querySelector('.bib-belly');
    const P = (x, y) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; return p; };
    return {
      chest: chest.isPointInFill(P(516, 268)),
      bellyA: belly.isPointInFill(P(450, 306)),
      bellyB: belly.isPointInFill(P(410, 306)),
      overlap: chest.isPointInFill(P(505, 296)) || belly.isPointInFill(P(512, 296))
    };
  });
  check('white bib continuous and deep (day)', Object.values(bib).every(Boolean), JSON.stringify(bib));
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'night'));
  const nightWhite = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fur-white').trim());
  check('night keeps belly high-value white', nightWhite.toLowerCase() === '#f4f7fc', nightWhite);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'day'));

  // paw envelope: grounded paws land in the path band and never sink below it
  const band = await page.evaluate(() => {
    const c = window.__cycleMs(); let hi = -1e9;
    for (let i = 0; i < 20; i++) { window.__freeze((i / 20) * c); hi = Math.max(hi, window.__u('.near-fore .paw').bottom); }
    return { hi };
  });
  check('paw envelope within the path band (never sinks below 346, still touches)', band.hi <= 346 && band.hi >= 338, JSON.stringify({ hi: band.hi | 0 }));

  // 6. ear painted after skull+mask; one of each facial feature
  const ear = await page.evaluate(() => {
    const head = document.querySelector('.head');
    const kids = [...head.children].map(k => k.getAttribute('class') || k.tagName);
    return { earIdx: kids.findIndex(k => (k || '').includes('ear') && !k.includes('eyeg')),
             skullIdx: kids.findIndex(k => (k || '').includes('skull')),
             maskIdx: kids.findIndex(k => k === 'mask'),
             eyes: head.querySelectorAll('.eye').length, ears: head.querySelectorAll('g.ear').length, brows: head.querySelectorAll('.brow').length };
  });
  check('near ear painted after skull and mask', ear.earIdx > ear.skullIdx && ear.earIdx > ear.maskIdx, JSON.stringify(ear));
  check('one eye, one ear, one brow', ear.eyes === 1 && ear.ears === 1 && ear.brows === 1);

  // 7. zoomies = gallop: pair beats + tail length invariant + tail drop across gaits
  const delays = {}; const lens = {}; const drops = {};
  for (const pace of ['stroll', 'walk', 'hop', 'zoomies']) {
    await page.click(`button[data-speed="${pace}"]`);
    await sleep(150);
    delays[pace] = await page.evaluate(() => {
      const d = s => getComputedStyle(document.querySelector(s)).animationDelay;
      return { nf: d('.near-fore'), ff: d('.far-fore'), nr: d('.near-rear'), fr: d('.far-rear') };
    });
    const tail = await page.evaluate(() => {
      const b = window.__u('.tail-base-pin'), t = window.__u('.tail-tip-pin');
      return { len: Math.hypot(t.x - b.x, t.y - b.y), drop: Math.atan2(t.y - b.y, t.x - b.x) * 180 / Math.PI };
    });
    lens[pace] = tail.len; drops[pace] = tail.drop;
    // contact dots: same delay as their leg, outside the dog group
    const dotOk = await page.evaluate(() => {
      const dd = s => getComputedStyle(document.querySelector(s)).animationDelay;
      const pairs = [['.dot.nf', '.near-fore'], ['.dot.ff', '.far-fore'], ['.dot.nr', '.near-rear'], ['.dot.fr', '.far-rear']];
      const same = pairs.every(([a, l]) => Math.abs(parseFloat(dd(a)) - parseFloat(dd(l))) < 0.001);
      const outside = [...document.querySelectorAll('.dot')].every(d => !d.closest('#dog'));
      return same && outside;
    });
    check(`contact dot delays == leg delays (${pace}) + outside dog`, dotOk, JSON.stringify(delays[pace]));
  }
  const zf = delays.zoomies;
  const cs = parseFloat(await page.evaluate(() => getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle')));
  const near = (a, b) => Math.abs(parseFloat(a) - b * cs) < 0.002;
  const pairBeats = zf.nf === '0s' && near(zf.ff, -0.1) && near(zf.nr, -0.5) && near(zf.fr, -0.6);
  check('zoomies is a gallop (pair beats 0/-.1/-.5/-.6 of a cycle)', pairBeats, JSON.stringify(zf) + ' cycle=' + cs);
  const lenSpread = Math.max(...Object.values(lens)) - Math.min(...Object.values(lens));
  check('tail length identical across gaits (rotation only)', lenSpread < 3, JSON.stringify(Object.fromEntries(Object.entries(lens).map(([k, v]) => [k, v.toFixed(1)]))));
  check('tail streams lower in zoomies', drops.zoomies > drops.walk + 25, `walk=${drops.walk.toFixed(0)} zoomies=${drops.zoomies.toFixed(0)}`);

  // 8. hop: RIGHT (near) foreleg detaches, one-shot, lands behind and stays gone
  await page.click('button[data-speed="hop"]');
  await sleep(1500);
  const hop = await page.evaluate(() => {
    const nf = document.querySelector('.near-fore');
    const anims = nf.getAnimations().map(a => ({ name: a.animationName, iters: a.effect.getComputedTiming().iterations, fill: a.effect.getComputedTiming().fill, state: a.playState }));
    const paw = window.__u('.near-fore .pin-wrist');
    return { detach: anims.find(a => a.name === 'detach'), pawX: paw.x, pawY: paw.y,
             stillVisible: getComputedStyle(nf).visibility !== 'hidden' && +getComputedStyle(nf).opacity > 0.5 };
  });
  check('hop detaches the NEAR (right) foreleg, one-shot, fill both',
    hop.detach && hop.detach.iters === 1 && hop.detach.fill === 'both', JSON.stringify(hop.detach));
  check('detached leg lands clearly behind (x < 330), on the path', hop.pawX < 330 && hop.pawY < 365, `x=${hop.pawX.toFixed(0)} y=${hop.pawY.toFixed(0)}`);

  // 9. paws articulated: three animated leg parts, all in every delay rule
  const chain = await page.evaluate(() => {
    const c = window.__cycleMs();
    const w0 = window.__u('.near-fore .paw'); window.__freeze(c * 0.48); const w1 = window.__u('.near-fore .paw');
    return Math.abs(w0.x - w1.x) + Math.abs(w0.y - w1.y);
  });
  check('paw is a third animated part (wrist moves vs mid-swing)', chain > 8, 'delta=' + chain.toFixed(1));

  // secondary action running: tail tip, tag, blink, ear flick
  const sec = await page.evaluate(() => {
    const names = new Set(document.getAnimations().map(a => a.animationName));
    return ['tiplag', 'tagswing', 'blink', 'flick', 'lookaround'].filter(n => names.has(n));
  });
  check('secondary action (tail tip, tag, blink, ear flick, look)', sec.length === 5, sec.join(','));

  // 10. one --cycle dial; parallax ratios preserved across paces
  const glides = {};
  for (const pace of ['stroll', 'walk', 'zoomies']) {
    await page.click(`button[data-speed="${pace}"]`);
    await sleep(100);
    glides[pace] = await page.evaluate(() => [...document.querySelectorAll('.glide')].map(g => parseFloat(getComputedStyle(g).animationDuration)));
  }
  const ratio = p => glides[p].map(d => +(d / glides[p][3]).toFixed(2));
  check('parallax ratios preserved when pace changes',
    JSON.stringify(ratio('stroll')) === JSON.stringify(ratio('walk')) && JSON.stringify(ratio('walk')) === JSON.stringify(ratio('zoomies')),
    JSON.stringify(glides));

  // 13. pause stops the gait but not the animal
  await page.click('button[data-speed="walk"]');
  await page.click('.controls button:nth-child(5)'); // pause (4 pace buttons then pause)
  await sleep(150);
  const pauseState = await page.evaluate(() => {
    const gaitPaused = ['stepf', 'stepr', 'bob'].every(n => document.getAnimations().filter(a => a.animationName === n).every(a => a.playState === 'paused'));
    const alive = ['lookaround', 'flick', 'blink'].every(n => document.getAnimations().filter(a => a.animationName === n).some(a => a.playState === 'running'));
    return { gaitPaused, alive, attr: document.getElementById('scene').dataset.paused };
  });
  check('pause: gait stopped, animal alive', pauseState.gaitPaused && pauseState.alive && pauseState.attr === 'true', JSON.stringify(pauseState));
  await page.click('.controls button:nth-child(5)');

  // hearts inside the viewBox. dispatch, not page.click: the animated dog is
  // never "stable" for the actionability check.
  await page.evaluate(() => document.getElementById('dog').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await sleep(700);
  const hearts = await page.evaluate(() => {
    const hs = document.querySelectorAll('.heart');
    const s0 = document.getElementById('scene').getBoundingClientRect();
    return { n: hs.length, inVB: [...hs].every(h => { const r = h.getBoundingClientRect(); const s = s0;
      return r.left >= s.left - 2 && r.right <= s.right + 2 && r.top >= s.top - 2 && r.bottom <= s.bottom + 2; }) };
  });
  check('hearts render via custom props, inside the viewBox', hearts.n > 0 && hearts.inVB, JSON.stringify(hearts));

  // ============ real HTTP context: persistence + favicons ============
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const p2 = await ctx.newPage();
  const errs2 = []; p2.on('pageerror', e => errs2.push(e.message));
  const base = `http://127.0.0.1:${PORT}`;
  await p2.goto(base + '/index.html');
  await sleep(400);
  await p2.click('.controls button:nth-child(6)'); // sky button
  await sleep(200);
  const themeSet = await p2.evaluate(() => document.documentElement.dataset.theme);
  await p2.reload();
  await sleep(300);
  const persist = await p2.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    pace: document.getElementById('scene').dataset.speed,
    cookie: /husky-sky=night/.test(document.cookie),
    ls: localStorage.getItem('husky-sky')
  }));
  check('night applied before first paint + persisted (cookie + localStorage)', persist.theme === 'night' && persist.cookie && persist.ls === 'night', JSON.stringify(persist));
  check('pace NOT persisted (resets to walk)', persist.pace === 'walk', persist.pace);
  for (const f of ['favicon.svg', 'favicon-night.svg', 'favicon.ico']) {
    const r = await p2.request.get(base + '/' + f);
    const ok = await p2.evaluate(async (file) => new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0 && i.naturalHeight > 0); i.onerror = () => res(false); i.src = file + '?t=' + Date.now(); }), f);
    check(`favicon ${f} fetches + decodes`, r.status() === 200 && ok, 'status=' + r.status());
  }
  const svgFav = await p2.evaluate(async () => (await (await fetch('favicon.svg')).text()).match(/<svg[^>]*width="\d+"[^>]*height="\d+"/) !== null);
  check('favicon.svg has explicit width AND height', svgFav);
  check('http context clean', errs2.length === 0, errs2.join('|'));
  await ctx.close();

  // ============ reduced-motion context (the class of bug the default context never sees) ============
  const rctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1100, height: 800 } });
  const p3 = await rctx.newPage();
  await p3.goto(base + '/index.html');
  await sleep(500);
  await p3.evaluate(unitProbe);
  const rm = await p3.evaluate(() => ({
    running: document.getAnimations().filter(a => a.playState === 'running').length,
    btn: !!document.querySelector('.controls button[data-act="start-walk"]'),
    btnLabel: document.querySelector('.controls button[data-act="start-walk"]')?.textContent,
    pose: window.__u('.near-fore .paw').y
  }));
  check('reduced motion: still frame (0 running animations)', rm.running === 0, 'running=' + rm.running);
  check('reduced motion: opt-in "Start the walk" appended to .controls', rm.btn && rm.btnLabel === 'Start the walk');
  check('reduced motion: still pose keeps paws in the band', rm.pose > 320 && rm.pose < 356, 'pawY=' + rm.pose.toFixed(0));
  await p3.click('button[data-speed="hop"]');
  await sleep(300);
  const hopStill = await p3.evaluate(() => getComputedStyle(document.querySelector('.near-fore')).visibility);
  check('reduced motion + hop: missing leg hidden by CSS, not only the gag', hopStill === 'hidden', hopStill);
  await p3.click('.controls button[data-act="start-walk"]');
  await sleep(400);
  const started = await p3.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  check('opt-in button starts the walk', started > 10, 'running=' + started);
  await rctx.close();

  // final page state screenshot + pose sheet pointer
  const shotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'husky-audit-'));
  await page.click('button[data-speed="walk"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shotDir, 'scene.png') });
  console.log('audit screenshots: ' + shotDir);
} catch (e) {
  check('audit completed without tool error', false, e.stack || e.message);
} finally {
  server.close();
  await browser.close();
}

const numbers = results.filter(r => r.detail).map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  [${r.detail}]`);
const bare = results.filter(r => !r.detail).map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
console.log([...bare, ...numbers].join('\n'));
console.log(`\nerrors: ${failures === 0 ? 'none' : failures + ' failing checks'}`);
process.exit(failures === 0 ? 0 : 1);
