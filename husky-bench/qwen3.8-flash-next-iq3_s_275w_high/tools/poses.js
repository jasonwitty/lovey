/* Frozen-phase gait sheet.
 *
 *   node tools/poses.js            -> tools/out/<pace>-<phase>.png  (+ contact sheet)
 *
 * Each leg's own cycle is split into the four phases the gait keyframes describe:
 * strike (paw touching down), mid-stance (body passing over a planted paw), toe-off
 * (the push) and swing (paw in the air). Every animation is paused and seeked to the
 * same timeline instant, so what you see is exactly one frame of the real animation.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out');
const URL = 'file://' + path.join(ROOT, 'index.html');
const Paces = ['stroll', 'walk', 'hop', 'zoomies'];
const PHASES = ['strike', 'mid-stance', 'toe-off', 'swing'];
/* the phase grid the keyframes actually use, per gait family */
const PHASE_T = {
  stroll: [0.0, 0.22, 0.44, 0.70],
  walk:   [0.0, 0.22, 0.44, 0.70],
  hop:    [0.0, 0.22, 0.44, 0.70],
  zoomies: [0.0, 0.14, 0.28, 0.52],
};
const GROUND = 340;   /* same contract paw line the audit uses (soles between 336 and 344) */

const helpers = fs.readFileSync(path.join(__dirname, 'audit-helpers.js'), 'utf8');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL);
  await page.addScriptTag({ content: helpers });

  const shot = await page.evaluate(() => {
    const svg = document.getElementById('scene-svg');
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const s = r.width / vb.width;
    /* crop to the dog plus a little path in front and behind */
    return { x: r.x + 230 * s, y: r.y + 105 * s, width: 460 * s, height: 300 * s };
  });

  const files = [];
  for (const pace of Paces) {
    await page.evaluate(p => window.HUSKY.setPace(p), pace);
    await page.waitForTimeout(120);
    const cyc = await page.evaluate(() => window.__A.cycle());
    for (let i = 0; i < PHASES.length; i++) {
      await page.evaluate(t => window.__A.freezeAt(t), PHASE_T[pace][i] * cyc * 1000);
      const f = path.join(OUT, `${pace}-${PHASES[i]}.png`);
      await page.screenshot({ path: f, clip: shot });
      files.push(f);
      console.log('wrote', path.relative(ROOT, f));
    }
  }
  /* The hop gag's end state: the right (near) foreleg is gone for good and the three
     remaining paws hold a tripod. Seeks only the repeating gait animations, so the
     finished one-shot stays finished — this is the frame a still of the hop must read as. */
  await page.evaluate(() => window.HUSKY.setPace('hop'));
  await page.evaluate(() => new Promise(r => setTimeout(r, window.__A.cycle() * 4000)));
  const tripod = await page.evaluate((ground) => {
    const gaits = document.getAnimations().filter(a => a.effect && a.effect.target
      && a.effect.target.classList && a.effect.target.classList.contains('gait'));
    gaits.forEach(a => a.pause());
    const cyc = window.__A.cycle() * 1000;
    let best = null;
    for (let i = 0; i < 24; i++) {
      gaits.forEach(a => { a.currentTime = (i / 24) * cyc; });
      const ys = ['#paw-far-front', '#paw-near-rear', '#paw-far-rear']
        .map(s => window.__A.pawWorld(s, '.parallax.dirt .tile').y);
      const standing = ys.filter(y => Math.abs(y - ground) <= 14).length;
      if (!best || standing > best.standing) best = { standing, t: +((i / 24) * cyc).toFixed(1), gone: getComputedStyle(document.querySelector('.legwrap.hopper')).opacity === '0' };
    }
    gaits.forEach(a => { a.currentTime = best.t; });
    return best;
  }, GROUND);
  const tripodFile = path.join(OUT, 'hop-tripod.png');
  await page.screenshot({ path: tripodFile, clip: shot });
  files.push(tripodFile);
  console.log(`wrote ${path.relative(ROOT, tripodFile)}  (paws down: ${tripod.standing}/3, right foreleg gone: ${tripod.gone})`);

  /* full scene, one pace per row, for a quick eyeball of scenery + layering */
  for (const pace of Paces) {
    await page.evaluate(p => { window.HUSKY.setPace(p); }, pace);
    await page.evaluate(t => window.__A.freezeAt(t), 0.22 * (await page.evaluate(() => window.__A.cycle())) * 1000);
    const f = path.join(OUT, `scene-${pace}.png`);
    await page.screenshot({ path: f });
    files.push(f);
    console.log('wrote', path.relative(ROOT, f));
  }
  /* one contact sheet: every frame above in a single image, built in the browser so
     there is no image library dependency */
  const sheet = await ctx.newPage();
  await sheet.setViewportSize({ width: 1240, height: 1400 });
  await sheet.setContent(`<style>
    body{margin:0;background:#10141c;font:13px/1.4 ui-monospace,SFMono-Regular,monospace;color:#e8edf5;padding:14px}
    h1{font-size:15px;margin:0 0 10px}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
    figure{margin:0;background:#1a2130;padding:6px}
    figcaption{margin-top:4px;color:#9fb0c8}
    img{display:block;width:100%;height:auto}
  </style><h1>husky gait sheet &mdash; one cycle frozen at the stated phase</h1><div class="grid">${
    files.map(f => `<figure><img src="file://${f}"><figcaption>${path.basename(f, '.png')}</figcaption></figure>`).join('')
  }</div>`);
  await sheet.waitForLoadState('networkidle');
  const sheetFile = path.join(OUT, 'contact-sheet.png');
  await sheet.screenshot({ path: sheetFile, fullPage: true });
  await sheet.close();
  console.log(`wrote ${path.relative(ROOT, sheetFile)}  (${files.length} frames)`);

  await browser.close();
  if (errors.length) { console.error('console errors:', errors); process.exit(1); }
  console.log(`\n${files.length} frames in tools/out (paused at the stated phase of one cycle)`);
})();
