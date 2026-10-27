#!/usr/bin/env node
/* tools/responsive.js — the page at eleven viewport sizes, in day and in night.
 *
 * Screenshots alone prove nothing to a machine, so each size is also measured: nothing may
 * overflow sideways, the dog must stay big enough to judge anatomy, every control must be
 * reachable, and the footer must sit inside the page with its five fields still readable.
 *
 *   node responsive.js            run the sweep, write out/resp-*.png
 *   node responsive.js --shots    also write the montage out/responsive.png
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const L = require('./lib');

const OUT = path.join(__dirname, 'out');
const SIZES = [
  [390, 844, 'phone portrait'],
  [390, 664, 'phone, keyboard open'],
  [430, 932, 'large phone'],
  [600, 900, 'phablet'],
  [768, 1024, 'tablet portrait'],
  [834, 1112, 'tablet large'],
  [1024, 768, 'tablet landscape'],
  [1280, 800, 'laptop'],
  [1440, 900, 'laptop large'],
  [1728, 1117, 'retina default'],
  [1920, 1080, 'desktop']
];

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '\n        ' + detail : ''));
}

(async () => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const browser = await L.launch();
  const rows = [];

  for (const [w, h, label] of SIZES) {
    /* A fresh page per size, and one context per theme: the theme is persisted, and a page that
       inherits yesterday's night mode would quietly screenshot the wrong palette. */
    for (const sky of ['day', 'night']) {
      const page = await L.openPage(browser, { viewport: { width: w, height: h } });
      await page.evaluate(s => window.HUSKY.setSky(s), sky);
      await page.evaluate(() => window.HUSKY.setFrozen(true));
      await page.waitForTimeout(120);

      const m = await page.evaluate(() => {
        const de = document.documentElement;
        const rect = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
        const btns = [].slice.call(document.querySelectorAll('button')).map(b => {
          const r = b.getBoundingClientRect();
          return { id: b.id || b.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
        });
        const foot = rect('#run-meta');
        const dog = rect('#dog');
        const scene = rect('#scene');
        return {
          scrollW: de.scrollWidth, clientW: de.clientWidth, scrollH: de.scrollHeight, clientH: de.clientHeight,
          scene: scene, dog: dog, foot: foot, stage: rect('.stage'),
          viewBox: document.getElementById('scene').getAttribute('viewBox'),
          ar: document.getElementById('scene').getAttribute('preserveAspectRatio'),
          bodyBg: getComputedStyle(document.querySelector('#scene .sky')).fill,
          sky: document.documentElement.getAttribute('data-theme'),
          btns: btns,
          metaLines: (document.querySelector('#run-meta') ? document.querySelector('#run-meta').innerText : '').split('\n').filter(Boolean)
        };
      });

      const tag = w + 'x' + h + '-' + sky;
      const file = path.join(OUT, 'resp-' + tag + '.png');
      await page.screenshot({ path: file, fullPage: true });

      const overflowX = m.scrollW - m.clientW;
      const dogInView = m.dog && m.dog.w > 0 && m.dog.x >= 0 && m.dog.r <= w + 1 && m.dog.y >= -5;
      const controlsIn = m.btns.length > 0 && m.btns.every(b => b.x >= -1 && b.right <= w + 1 && b.w > 20 && b.h >= 20);
      const hitTarget = m.btns.every(b => b.h >= 28);
      const footIn = !!m.foot && m.foot.x >= -1 && m.foot.r <= w + 1 && m.foot.w > 0;
      const fiveFields = ['Time Taken', 'Tokens Used', 'Model', 'Engine', 'Thinking level']
        .filter(k => m.metaLines.join(' ').indexOf(k) < 0);
      const dogBig = !!m.dog && m.dog.w >= Math.min(240, w * 0.5);
      /* The viewBox is fixed at 900 x 460 by contract. On narrow screens the stage is
         deliberately a different shape and the SVG covers it (slice), so what must hold is:
         the viewBox is untouched, the drawing fills its frame with no letterbox gap, and the
         framing mode matches the breakpoint the stylesheet uses. */
      const framingOk = m.viewBox === '0 0 900 460' &&
        !!m.scene && !!m.stage &&
        Math.abs(m.scene.w - m.stage.w) <= 6 && Math.abs(m.scene.h - m.stage.h) <= 6 &&   /* 2px frame */
        m.ar === (w <= 860 ? 'xMidYMid slice' : 'xMidYMid meet');
      /* the night sky must really be dark, not just labelled night */
      const night = sky === 'night';
      const lum = (m.bodyBg.match(/\d+/g) || []).slice(0, 3).map(v => +v);
      const palette = night ? (lum.length === 3 && lum.every(v => v < 90)) : (lum.length === 3 && lum[2] > lum[0]);

      const skyOk = m.sky === sky;
      const ok = skyOk && overflowX <= 0 && dogInView && controlsIn && hitTarget && footIn && fiveFields.length === 0 && dogBig && framingOk && palette;
      rows.push({ tag, label, w, h, ok: ok, overflowX: overflowX, dogW: Math.round(m.dog.w), footW: Math.round(m.foot.w), btn: m.btns.length, file: path.basename(file) });

      check(w + 'x' + h + ' ' + sky + ': ' + label, ok,
        'overflow-x ' + overflowX + 'px, dog ' + Math.round(m.dog.w) + 'px wide, footer ' +
        Math.round(m.foot.w) + 'px, ' + m.btns.length + ' controls, missing fields [' + fiveFields + ']' +
        ', sky ' + m.sky + ', painted sky ' + m.bodyBg +
        ' [overflow ' + (overflowX <= 0) + ' dogInView ' + dogInView + ' dogBig ' + dogBig +
        ' controlsIn ' + controlsIn + ' hitTarget ' + hitTarget + ' footIn ' + footIn +
        ' framing ' + framingOk + ' palette ' + palette + ']');
      await page.context().close();
    }
  }

  console.log('\n  size            layout                dog    overflow  shot');
  rows.forEach(r => console.log('  ' + r.tag.padEnd(21) + (r.ok ? 'ok  ' : 'BAD ') + ' ' +
    (r.dogW + 'px').padStart(6) + (r.overflowX + 'px').padStart(9) + '  ' + r.file));

  if (process.argv.indexOf('--shots') >= 0) {
    try {
      execFileSync('montage', ['-tile', '4x', '-geometry', '300x+3+3', '-background', '#14161a'].concat(
        rows.map(r => r.file)).concat([path.join(OUT, 'responsive.png')]), { stdio: 'ignore' });
      console.log('\nwrote out/responsive.png');
    } catch (e) { console.log('\n(ImageMagick montage unavailable, individual shots are in out/)'); }
  }

  await browser.close();
  console.log('\n' + pass + '/' + (pass + fail) + ' responsive checks passed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('responsive crashed:', e && e.stack || e); process.exit(2); });
