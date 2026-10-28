/* tools/responsive.js — layout + theme verification at real viewport sizes.
 *
 * The page must survive a phone, a tablet and a desktop, in day and in night,
 * and must fall back to a single still frame when the visitor asks for reduced
 * motion. Every combination is measured in the browser and screenshotted into
 * tools/out/responsive/.
 *
 * Run:  npm run responsive        (from this tools/ directory)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const OUT = path.join(__dirname, 'out', 'responsive');

const VIEWPORTS = {
  phone:   { width: 390,  height: 844  },
  tablet:  { width: 834,  height: 1112 },
  desktop: { width: 1440, height: 900  },
};

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
}

/* measured inside the page -------------------------------------------------- */
function measure() {
  const de = document.documentElement;
  const svg = document.getElementById('scene-svg');
  const r = svg.getBoundingClientRect();
  const cs = getComputedStyle(svg);
  const order = ['#run-meta', '#pace-buttons', '.stats']
    .map(sel => { const el = document.querySelector(sel); return el ? { sel, top: el.getBoundingClientRect().top } : { sel, top: null }; });

  /* the smallest tap target among the controls, in CSS px */
  let minTarget = Infinity, worst = '';
  document.querySelectorAll('.btn').forEach(b => {
    if (getComputedStyle(b).display === 'none') return;   /* opt-in buttons are hidden until needed */
    const bb = b.getBoundingClientRect();
    const side = Math.min(bb.width, bb.height);
    if (side < minTarget) { minTarget = side; worst = b.textContent.trim(); }
  });

  const running = document.getAnimations().filter(a => a.playState === 'running').length;

  const lastEl = document.querySelector('.meta');
  return {
    docOverflowX: de.scrollWidth - de.clientWidth,
    docOverflowY: de.scrollHeight - de.clientHeight,
    footerBottom: Math.round(lastEl.getBoundingClientRect().bottom),
    scrollHeight: de.scrollHeight,
    bodyRight: Math.round(document.querySelector('main').getBoundingClientRect().right),
    clientWidth: de.clientWidth,
    svgW: Math.round(r.width),
    svgH: Math.round(r.height),
    ratio: +(r.width / r.height).toFixed(3),
    boxSizing: cs.boxSizing,
    order,
    minTarget: Math.round(minTarget),
    worstTarget: worst,
    running,
    theme: de.getAttribute('data-theme'),
    motion: de.getAttribute('data-motion'),
    speed: de.getAttribute('data-speed'),
    favicon: document.querySelector('link[rel="icon"]').href,
    stats: [...document.querySelectorAll('.stats .stat .v')].map(v => v.textContent.trim()),
  };
}

async function shoot(browser, key, vp, theme, opts = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: vp, deviceScaleFactor: 1 }, opts));
  const page = await ctx.newPage();
  const errors = [];
  const external = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('request', r => { if (!r.url().startsWith('file://')) external.push(r.url()); });

  await page.goto(URL);
  if (theme === 'night') await page.evaluate(() => window.HUSKY.toggleSky());
  await page.waitForTimeout(400);

  const m = await page.evaluate(measure);
  const tag = `${key}-${theme}${opts.__still ? '-still' : ''}`;

  check(`${tag}: no horizontal overflow`, m.docOverflowX === 0, `overflowX=${m.docOverflowX}px`);
  check(`${tag}: the run-metadata footer is reachable by scrolling`,
    m.footerBottom <= m.scrollHeight, `bottom=${m.footerBottom} <= ${m.scrollHeight}`);
  check(`${tag}: <main> stays inside the viewport`, m.bodyRight <= m.clientWidth + 1, `right=${m.bodyRight} of ${m.clientWidth}`);
  check(`${tag}: scene keeps its 900:460 aspect`, Math.abs(m.ratio - 900 / 460) < 0.01, `ratio=${m.ratio} (${m.svgW}x${m.svgH})`);
  check(`${tag}: scene is at least 300px wide`, m.svgW >= 300, `${m.svgW}px`);
  check(`${tag}: scene never taller than the viewport`, m.svgH <= vp.height, `${m.svgH} of ${vp.height}`);
  check(`${tag}: the scene is the first thing below the header`,
    m.order[2].top !== null && m.order[2].top < m.order[0].top && m.order[2].top < m.order[1].top,
    JSON.stringify(m.order));
  check(`${tag}: every control stays a tappable target (>=36px)`, m.minTarget >= 36, `min=${m.minTarget}px (${m.worstTarget})`);
  check(`${tag}: theme attribute is ${theme}`, m.theme === theme, m.theme);
  check(`${tag}: favicon matches the theme`,
    (theme === 'night') === /night/.test(m.favicon), m.favicon.replace(/^.*\//, ''));
  check(`${tag}: no console errors and no network requests`,
    errors.length === 0 && external.length === 0, `${errors.length} console, ${external.length} network`);
  check(`${tag}: all four counters are live numbers`, m.stats.length === 4 && m.stats.every(s => s.length > 0), m.stats.join(' | '));

  if (opts.__still) {
    check(`${tag}: reduced motion renders a still frame`, m.motion === 'still' && m.running === 0,
      `data-motion=${m.motion}, running=${m.running}`);
  } else {
    check(`${tag}: the walk animation is running`, m.running >= 10, `running=${m.running}`);
  }

  const file = `${tag}.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  await page.screenshot({ path: path.join(OUT, `${tag}-scene.png`), clip: await page.evaluate(() => {
    const r = document.getElementById('scene').getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  }) });
  await ctx.close();
  console.log(`  wrote out/responsive/${file}`);
  return m;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  for (const [key, vp] of Object.entries(VIEWPORTS)) {
    for (const theme of ['day', 'night']) {
      await shoot(browser, key, vp, theme);
    }
  }

  /* the reduced-motion fallback gets its own pass at both ends of the range */
  await shoot(browser, 'phone', VIEWPORTS.phone, 'day',   { reducedMotion: 'reduce', __still: true });
  await shoot(browser, 'phone', VIEWPORTS.phone, 'night', { reducedMotion: 'reduce', __still: true });
  await shoot(browser, 'desktop', VIEWPORTS.desktop, 'day',   { reducedMotion: 'reduce', __still: true });
  await shoot(browser, 'desktop', VIEWPORTS.desktop, 'night', { reducedMotion: 'reduce', __still: true });

  await browser.close();

  const failed = results.filter(r => !r.ok);
  failed.forEach(r => console.log(`FAIL  ${r.name}  [${r.detail}]`));
  console.log(`${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { console.log(`${failed.length} FAILED`); process.exit(1); }
})();
