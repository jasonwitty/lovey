#!/usr/bin/env node
/* poses.js — frozen-phase screenshots of every gait.
   Frozen sample times are COUPLED to --cycle: phases are fractions of the
   pace's computed --cycle, so if the dial changes the sample times move too. */
"use strict";

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { PROBE_INIT, startServer, tmpDir } = require("./helpers");

/* phases chosen so each gait's hard moment is on film:
   walk/stroll: strike / mid-stance / toe-off / mid-swing (elbow folded)
   hop: takeoff / airborne / landing / gag leg behind
   zoomies: front beat / suspension / rear beat / fold in the air        */
const PHASES = {
  stroll:  [0, 0.25, 0.46, 0.72],
  walk:    [0, 0.25, 0.46, 0.72],
  hop:     [0, 0.3, 0.5, 0.8],
  zoomies: [0, 0.22, 0.5, 0.8]
};

(async () => {
  const out = tmpDir("poses");
  const server = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.addInitScript(PROBE_INIT);
  await page.goto(server.url, { waitUntil: "load" });
  await page.waitForTimeout(300);

  for (const pace of Object.keys(PHASES)) {
    await page.click('button[data-speed="' + pace + '"]');
    await page.waitForTimeout(150);
    if (pace === "hop") await page.waitForTimeout(1200); // let the one-shot gag land
    const cycle = await page.evaluate(() => window.__h.refDur());
    console.log(pace + ": --cycle resolved to " + cycle.toFixed(0) + "ms — sample times " +
      PHASES[pace].map((p) => (p * cycle).toFixed(0) + "ms").join(", "));
    for (const phase of PHASES[pace]) {
      await page.evaluate(async (ph) => {
        const H = window.__h;
        H.freeze(ph);
        await H.nextFrame();
      }, phase);
      const ms = Math.round(phase * cycle);
      const clip = await page.evaluate(() => {
        const r = document.getElementById("scene").getBoundingClientRect();
        const k = r.width / 900; // page pixels, NOT svg user units
        return { x: r.left + 250 * k, y: r.top + 40 * k, width: 430 * k, height: 340 * k };
      });
      const f = path.join(out, pace + "-" + String(ms).padStart(4, "0") + "ms.png");
      await page.screenshot({ path: f, clip });
      const full = path.join(out, pace + "-" + String(ms).padStart(4, "0") + "ms-full.png");
      await page.screenshot({ path: full });
      console.log("  wrote " + path.basename(f) + " (+full)");
    }
  }
  await browser.close();
  server.close();
  console.log("\nposes written to " + out);
})().catch((e) => { console.error("POSES CRASH:", e); process.exit(2); });
