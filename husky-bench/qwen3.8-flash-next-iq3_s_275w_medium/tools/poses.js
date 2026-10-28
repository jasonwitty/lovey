/* poses.js — frozen-phase screenshots of every gait.
   Sample times are COUPLED to --cycle: they are fractions of the live
   computed --cycle of the selected pace, so if the cycle changes the
   sample times change too. Output: temp dir, nothing committed. */
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'husky-poses-'));
const PHASES = [0.05, 0.25, 0.45, 0.65, 0.85];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
await page.goto('file://' + path.join(ROOT, 'index.html'));
await page.waitForTimeout(600);

for (const pace of ['stroll', 'walk', 'hop', 'zoomies']) {
  await page.click(`button[data-speed="${pace}"]`);
  await page.waitForTimeout(pace === 'hop' ? 1600 : 250); // let the one-shot detach land
  const cycleMs = await page.evaluate(() => {
    const v = getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle').trim();
    return v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000;
  });
  const scene = page.locator('#scene');
  for (const frac of PHASES) {
    const t = frac * cycleMs; // coupled to --cycle
    await page.evaluate((tms) => {
      document.getAnimations().forEach(a => {
        try {
          if (a.animationName === 'detach') a.currentTime = Math.max(a.currentTime ?? 0, 1100); // one-shot: keep it landed
          else a.currentTime = tms;
        } catch (e) {}
      });
    }, t);
    await scene.screenshot({ path: path.join(outDir, `${pace}-phase${String(frac).slice(2)}.png`) });
  }
  console.log(`${pace}: --cycle=${cycleMs}ms, samples at ${PHASES.map(f => Math.round(f * cycleMs) + 'ms').join(', ')}`);
}
await browser.close();
console.log('poses written to ' + outDir);
