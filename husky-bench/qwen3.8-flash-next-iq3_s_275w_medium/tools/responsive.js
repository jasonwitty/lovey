/* responsive.js — full-page screenshots on desktop and at ~390px, day and night. */
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'husky-responsive-'));
const browser = await chromium.launch();

for (const [w, h, label] of [[1280, 800, 'desktop'], [390, 680, 'phone390']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  await page.goto('file://' + path.join(ROOT, 'index.html'));
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, `${label}-day.png`), fullPage: true });
  await page.click('.controls button:nth-child(6)'); // sky toggle
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, `${label}-night.png`), fullPage: true });
  console.log(`${label} day+night captured`);
  await ctx.close();
}
await browser.close();
console.log('responsive shots written to ' + outDir);
