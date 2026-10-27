#!/usr/bin/env node
/* tools/poses.js - freeze the rig at named points of the cycle and photograph it.
 *
 *   node tools/poses.js                          every pace, 8 phases
 *   node tools/poses.js walk                     one pace, 8 phases
 *   node tools/poses.js zoomies 0 .25 .5         one pace, your phases
 *   node tools/poses.js --night                  same, under the night palette
 *   node tools/poses.js --sole                   just the numbers (no screenshots)
 *
 * Writes tools/out/<pace>-<phase>.png, one contact sheet per pace and tools/out/poses.html,
 * then prints a pose table: how high each paw actually is above the path at that instant.
 * Nothing here is needed to view the page; it is a rig inspection tool.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const L = require('./lib');

const OUT = path.join(__dirname, 'out');
const PACE_ORDER = ['stroll', 'walk', 'hop', 'zoomies'];
const PATH_Y = 343;          /* where a near-side sole belongs, straight off the rig */
const args = process.argv.slice(2);
const flags = args.filter(a => a.startsWith('--'));
const rest = args.filter(a => !a.startsWith('--'));
const paceArg = rest.length && PACE_ORDER.includes(rest[0]) ? rest.shift() : null;
const phases = rest.length ? rest.map(Number) : [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875];
const night = flags.includes('--night');
const numbersOnly = flags.includes('--sole');

function montage(pngs, out) {
  /* ImageMagick if the machine has it; the HTML sheet is written either way, so a machine
     without it still gets a reviewable result. */
  const tail = ['-label', '%f', '-tile', '4x', '-geometry', '+6+6+2+2', '-background', '#14161a', ...pngs, out];
  for (const cmd of [['montage'].concat(tail), ['magick', 'montage'].concat(tail)]) {
    try {
      execFileSync(cmd[0], cmd.slice(1), { stdio: 'ignore' });
      return path.basename(out);
    } catch (e) { /* try the next name, then give up quietly */ }
  }
  return null;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await L.launch();
  const page = await L.openPage(browser);
  if (night) await page.evaluate(() => window.HUSKY.setSky('night'));
  const paces = paceArg ? [paceArg] : PACE_ORDER;
  const sheet = [];
  let problems = 0;

  for (const pace of paces) {
    await page.evaluate(p => window.HUSKY.setPace(p), pace);
    await page.evaluate(() => window.HUSKY.setPaused(false));
    const box = await page.evaluate(() => {
      const r = document.querySelector('#dog').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const rows = [], pngs = [];
    for (const ph of phases) {
      let f = await L.freeze(page, ph);
      if (f.moved || f.off) f = await L.freeze(page, ph);   /* a one-shot can still be settling */
      if (f.moved || f.off) {
        console.log(`  ! ${pace} @ ${ph}: timeline would not park (moved ${f.moved}, off ${f.off})`);
        problems++;
        continue;
      }
      const s = await page.evaluate(() => window.__hk.snap());
      const tag = String(ph).replace('.', 'p');
      const file = `${pace}-${tag}`;
      if (!numbersOnly) {
        const p = path.join(OUT, file + '.png');
        await page.screenshot({ path: p, clip: box });
        pngs.push(p);
      }
      /* a paw counts as planted when it is within 4u of its own line; the far side of a dog
         stands a few units higher on the same path, so each limb gets its own line */
      const line = k => (k === 'ff' || k === 'fr' ? PATH_Y - 4 : PATH_Y);
      /* y grows DOWNWARDS: above the line is the air, below it is under the path */
      const st = k => {
        const up = line(k) - s.legs[k].soleY;
        if (!s.legs[k].visible || s.legs[k].opacity < 0.5) return 'gone';
        if (up > 22) return 'air ' + up.toFixed(0);
        if (up > 4) return 'up ' + up.toFixed(0);
        if (up < -3) return 'BURIED ' + (-up).toFixed(0);
        return 'plant';
      };
      const bad = ['nf', 'ff', 'nr', 'fr'].filter(k => s.legs[k].soleY > PATH_Y + 3 && s.legs[k].opacity > 0.5);
      problems += bad.length;
      rows.push({ ph: ph, nf: st('nf'), ff: st('ff'), nr: st('nr'), fr: st('fr'),
        bodyX: s.body.cx.toFixed(1), bodyY: s.body.y0.toFixed(1), file: file + '.png' });
    }
    const dial = await page.evaluate(() => getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle'));
    console.log(`\n${pace}  (--cycle ${dial})`);
    console.log('  phase   near-fore   far-fore    near-hind   far-hind    torso x/y');
    for (const r of rows) {
      console.log('  ' + String(r.ph).padStart(5) + '   ' + [r.nf, r.ff, r.nr, r.fr]
        .map(v => v.padEnd(11)).join(' ') + '   ' + r.bodyX + ' / ' + r.bodyY);
    }
    const name = `sheet-${pace}${night ? '-night' : ''}.png`;
    let sheetPng = null;
    if (pngs.length > 1) sheetPng = montage(pngs, path.join(OUT, name));
    sheet.push({ pace: pace, name: name, png: sheetPng, rows: rows });
  }

  if (!numbersOnly) {
    const html = ['<!doctype html><meta charset=utf-8><title>husky pose sheet</title>',
      '<style>body{background:#14161a;color:#cfd6e0;font:14px/1.45 system-ui;margin:24px}',
      'img{max-width:100%;display:block;border:1px solid #2a2f36;background:#0c0f14}',
      'h2{margin:26px 0 6px;font-size:16px}table{border-collapse:collapse;margin:8px 0 18px}',
      'td,th{border:1px solid #2a2f36;padding:3px 8px;font:12px ui-monospace,monospace}',
      '.gone,.BURIED{color:#ff8b6b}</style>',
      '<h1>Pose sheet - Milo, frozen at the timeline positions below</h1>',
      '<p>Paws were measured against the rig&rsquo;s own plant line (343u near side, 339u far side). ' +
      'Nothing may read BURIED; a stance paw should be plant/up, a swing paw in the air.</p>'];
    for (const s of sheet) {
      html.push(`<h2>${s.pace}${night ? ' (night)' : ''}</h2>`);
      if (s.png) html.push(`<img src="${s.name}" alt="${s.pace} contact sheet">`);
      html.push('<table><tr><th>phase</th><th>nf</th><th>ff</th><th>nr</th><th>fr</th><th>shots</th></tr>');
      for (const r of s.rows) {
        html.push(`<tr><td>${r.ph}</td><td>${r.nf}</td><td>${r.ff}</td><td>${r.nr}</td><td>${r.fr}</td>` +
          `<td><a href="${r.file}">png</a></td></tr>`);
      }
      html.push('</table>');
    }
    fs.writeFileSync(path.join(OUT, 'poses.html'), html.join('\n'));
    console.log('\nwrote ' + path.join('tools', 'out') + ' (' +
      fs.readdirSync(OUT).filter(f => f.endsWith('.png')).length + ' png, poses.html)');
  }
  console.log(problems ? `${problems} limb(s) off their plant line somewhere in the sweep` : 'no paw buried under the path at any sampled phase');
  await browser.close();
  process.exit(problems ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
