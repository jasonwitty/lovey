#!/usr/bin/env node
/* responsive.js — full-page screenshots, day and night, desktop + ~390px. */
"use strict";

const path = require("path");
const { chromium } = require("playwright");
const { PROBE_INIT, startServer, tmpDir } = require("./helpers");

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 }
];

(async () => {
  const out = tmpDir("responsive");
  const server = await startServer();
  const browser = await chromium.launch();
  for (const vp of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.addInitScript(PROBE_INIT);
    await page.goto(server.url, { waitUntil: "load" });
    await page.waitForTimeout(400);
    const dayFile = path.join(out, vp.name + "-day.png");
    await page.screenshot({ path: dayFile, fullPage: true });
    await page.click("#btn-sky");
    await page.waitForTimeout(250);
    const nightFile = path.join(out, vp.name + "-night.png");
    await page.screenshot({ path: nightFile, fullPage: true });
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    console.log(vp.name + ": horizontal overflow " + overflow + "px " + (overflow <= 1 ? "OK" : "HORIZONTAL SCROLL!"));
    console.log("  wrote " + dayFile + "\n  wrote " + nightFile);
    await page.close();
  }
  await browser.close();
  server.close();
  console.log("\nresponsive shots written under " + out);
})().catch((e) => { console.error("RESPONSIVE CRASH:", e); process.exit(2); });
