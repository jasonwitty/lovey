#!/usr/bin/env node
/* audit.js — headless regression guards for the husky-walk page.
   Run: node audit.js   (from tools/, after npm install)
   Asserts the PLAN.md contract. Exits 0 only when everything passes. */
"use strict";

const { chromium } = require("playwright");
const { PROBE_INIT, startServer, fileUrl, makeReporter } = require("./helpers");

const PACE_ORDER = ["stroll", "walk", "hop", "zoomies"];
const LEGS = ["nf", "lf", "nh", "lh"];
// where each paw should strike, in user units (x for the paw centre)
const GROUND = { min: 334, max: 347 };

let WALK_CALLS = 0;

async function withPage(browser, url, fn) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.addInitScript(PROBE_INIT);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(250);
  try { await fn(page, errors); } finally { await page.close(); }
  return errors;
}

/* Sample a probe at frozen global gait phases. */
async function sampleAt(page, phases, probe) {
  return page.evaluate(async ([phases, src]) => {
    const fn = eval("(" + src + ")");
    const H = window.__h;
    const out = [];
    const saved = H.freeze(phases[0]);
    for (const ph of phases) {
      H.freeze(ph);
      await H.nextFrame();
      out.push(fn(ph));
    }
    H.restore(saved);
    return out;
  }, [phases, probe.toString()]);
}

(async () => {
  const R = makeReporter();
  const server = await startServer();
  const browser = await chromium.launch();

  /* ---------------- 1. file:// loads, no errors, no deps --------------- */
  let pageErrors = [];
  try {
    pageErrors = await withPage(browser, fileUrl(), async (page) => {
      R.check("file://: scene present", await page.locator("#scene").count() === 1);
      const imgs = await page.evaluate(() =>
        document.querySelectorAll("img, canvas, video, [rel=stylesheet][href^=http], script[src^=http]").length);
      R.check("file://: no img/canvas/external deps", imgs === 0, "found " + imgs);
      const running = await page.evaluate(() =>
        document.getAnimations().filter((a) => a.playState === "running").length);
      R.check("running-animation count sane", running > 12, running + " running");
      const attrs = await page.evaluate(() => ({
        pace: document.getElementById("scene").dataset.speed,
        sky: document.documentElement.dataset.theme,
        paused: document.querySelector(".dog").dataset.paused
      }));
      R.check("pace/sky/paused attrs present",
        PACE_ORDER.includes(attrs.pace) && ["day", "night"].includes(attrs.sky) &&
        ["true", "false"].includes(attrs.paused), JSON.stringify(attrs));

      /* pace buttons + arrow keys derive from one list (button[...] selector,
         never the bare [data-speed] which matches the scene) */
      for (const pace of PACE_ORDER) {
        await page.click('button[data-speed="' + pace + '"]');
        const now = await page.evaluate(() => document.getElementById("scene").dataset.speed);
        R.check("pace button -> scene is " + pace, now === pace, "scene=" + now);
      }
      await page.click('button[data-speed="walk"]');
      await page.keyboard.press("ArrowRight");
      let p = await page.evaluate(() => document.getElementById("scene").dataset.speed);
      R.check("ArrowRight cycles walk->hop", p === "hop", p);
      await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
      p = await page.evaluate(() => document.getElementById("scene").dataset.speed);
      R.check("ArrowLeft cycles back to stroll", p === "stroll", p);

      /* footer with the five honest fields */
      const footer = await page.evaluate(() => {
        const txt = document.querySelector("#run-meta").innerText;
        return ["Time Taken:", "Tokens Used:", "Model:", "Engine:", "Thinking level:"]
          .filter((l) => txt.includes(l));
      });
      R.check("footer prints all five labels", footer.length === 5, footer.join(" | "));

      /* hearts inside the viewBox */
      await page.click('button[data-speed="stroll"]');
      await page.evaluate(() => { window.__husky.spawnHeart(); window.__husky.spawnHeart(); window.__husky.spawnHeart(); });
      await page.waitForTimeout(350);
      const hearts = await page.evaluate(() => {
        const H = window.__h;
        return [...document.querySelectorAll(".heart")].map((el) => H.userRect(el));
      });
      const inside = hearts.length > 0 && hearts.every((r) =>
        r.x > -2 && r.y > -2 && r.x + r.w < 902 && r.y + r.h < 462);
      R.check("hearts inside viewBox", inside, hearts.length + " hearts " + JSON.stringify(hearts[0]));
    });
    R.check("file://: no page errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
  } catch (e) {
    R.check("file:// pass", false, String(e).slice(0, 200));
  }

  /* ---------------- main pass over HTTP (fetch/storage available) ------ */
  await withPage(browser, server.url, async (page) => {
    /* favicons fetch + decode */
    const fav = await page.evaluate(async () => {
      const out = {};
      for (const f of ["favicon.svg", "favicon-night.svg", "favicon.ico"]) {
        try {
          const r = await fetch(f);
          const buf = await r.arrayBuffer();
          if (f.endsWith(".ico")) {
            const b = new Uint8Array(buf.slice(0, 4));
            out[f] = r.ok && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 && buf.byteLength > 100;
          } else {
            const ok = await new Promise((res) => {
              const img = new Image();
              img.onload = () => res(r.ok && img.naturalWidth > 0 && img.naturalHeight > 0);
              img.onerror = () => res(false);
              img.src = URL.createObjectURL(new Blob([buf], { type: "image/svg+xml" }));
            });
            out[f] = ok;
          }
        } catch (e) { out[f] = false; }
      }
      out.declaredSizes = await fetch("favicon.svg").then((r) => r.text())
        .then((t) => /width="\d+"/.test(t) && /height="\d+"/.test(t));
      return out;
    });
    R.check("favicon.svg decodes + has width/height", fav["favicon.svg"] && fav.declaredSizes);
    R.check("favicon-night.svg decodes", fav["favicon-night.svg"]);
    R.check("favicon.ico is a real ICO", fav["favicon.ico"]);

    /* leg taper ratio */
    const taper = await page.evaluate(() => {
      const up = parseFloat(getComputedStyle(document.querySelector(".leg-nf .upperarm")).strokeWidth);
      const fo = parseFloat(getComputedStyle(document.querySelector(".leg-nf .forearm")).strokeWidth);
      return { up, fo, ratio: up / fo };
    });
    R.check("upper arm thicker than forearm", taper.ratio >= 1.3, taper.up + " / " + taper.fo);

    /* foreleg pivots pinned where the contract says, rotation-only chains */
    const pivots = await page.evaluate(() => {
      const want = { nf: ["498px, 214px", "482px, 252px", "485px, 315px"],
                     lf: ["478px, 212px", "464px, 250px", "467px, 313px"] };
      const out = {};
      for (const leg of ["nf", "lf"]) {
        const els = [`.leg-${leg} .leg-swing`, `.leg-${leg} .shingrp`, `.leg-${leg} .pawgrp`]
          .map((s) => document.querySelector(s));
        out[leg] = els.map((el, i) => ({
          origin: getComputedStyle(el).transformOrigin.replace(/\s+/g, " "),
          rotateOnly: (() => {
            const m = (getComputedStyle(el).transform.match(/matrix\(([^)]+)\)/) || [])[1];
            if (!m) return true;
            const p = m.split(",").map(Number);
            return Math.abs(p[4]) < 0.01 && Math.abs(p[5]) < 0.01;
          })()
        }));
        want[leg].forEach((w, i) => {
          if (!out[leg][i].origin.includes(w)) out[leg].bad = true;
        });
      }
      return out;
    });
    R.check("foreleg pivots at shoulder/elbow/wrist, not drifted",
      !pivots.nf.bad && !pivots.lf.bad, JSON.stringify(pivots.nf.map((x) => x.origin)));
    R.check("limb chains are rotation-only", pivots.nf.every((x) => x.rotateOnly));

    /* scapula: a filled plane, on the body, under the topline */
    const blade = await page.evaluate(() => {
      const H = window.__h;
      const b = document.querySelector(".scap-blade");
      const body = document.querySelector(".body-coat");
      const r = H.userRect(b);
      const cs = getComputedStyle(b);
      // isPointInFill takes the element's LOCAL user units — raw viewBox
      // numbers, no screen-CTM conversion
      const onBody = body.isPointInFill(new DOMPoint(r.x + r.w / 2, r.y + r.h / 2));
      return {
        rect: r,
        onBody,
        stroke: cs.stroke,
        opacity: parseFloat(getComputedStyle(b).fillOpacity)
      };
    });
    R.check("blade stays under the topline and on the body",
      blade.onBody && blade.rect.y > 185 && blade.rect.y + blade.rect.h < 292 &&
      blade.rect.x > 335 && blade.rect.x + blade.rect.w < 525,
      JSON.stringify(blade.rect && { x: +blade.rect.x.toFixed(1), y: +blade.rect.y.toFixed(1), h: +blade.rect.h.toFixed(1) }));
    R.check("blade is a fill, not a stroked outline",
      blade.stroke === "none", "fill-opacity " + blade.opacity);

    /* white bib: continuous and deep, day AND night */
    const bibPoints = [[352, 264], [382, 274], [412, 279], [442, 279], [470, 274],
                       [494, 266], [506, 250], [512, 232], [508, 216]];
    for (const sky of ["day", "night"]) {
      if (sky === "night") await page.click("#btn-sky");
      const bib = await page.evaluate((pts) => {
        const bibs = [...document.querySelectorAll(".bib")];
        const insideAny = (x, y) => bibs.some((bEl) => bEl.isPointInFill(new DOMPoint(x, y)));
        const cover = pts.map(([x, y]) => insideAny(x, y));
        // depth: white must have area — column of points above the underside
        let deep = 0;
        for (const [x] of pts) for (let dy = 0; dy <= 14; dy += 3.5) if (insideAny(x, 272 - dy)) deep++;
        // continuity: dense walk along the bib band must never fall out
        let gaps = 0;
        for (let x = 350; x <= 505; x += 2) {
          const y = 272 - (x - 428) * (x - 428) * 0.0006;
          if (!insideAny(x, y)) gaps++;
        }
        // a point on the topline must NOT be bib (it is coat)
        const notBib = !insideAny(420, 205);
        return { cover, deep, gaps, notBib };
      }, bibPoints);
      R.check("white bib continuous + deep (" + sky + ")",
        bib.cover.every(Boolean) && bib.deep >= 20 && bib.gaps === 0 && bib.notBib,
        "cover=" + bib.cover.filter(Boolean).length + "/9 deep=" + bib.deep + " gaps=" + bib.gaps);
      if (sky === "night") {
        const nightColors = await page.evaluate(() => ({
          fur: getComputedStyle(document.documentElement).getPropertyValue("--fur-white").trim(),
          trail: getComputedStyle(document.documentElement).getPropertyValue("--trail").trim()
        }));
        const lum = (hex) => {
          const n = parseInt(hex.slice(1), 16);
          return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
        };
        R.check("night keeps the belly high-value white (>trail luminance)",
          lum(nightColors.fur) > lum(nightColors.trail) + 60,
          nightColors.fur + " vs " + nightColors.trail);
        await page.click("#btn-sky");
      }
    }

    /* --------------------- per-pace gait physics ----------------------- */
    const tailStats = {};
    for (const pace of PACE_ORDER) {
      await page.click('button[data-speed="' + pace + '"]');
      await page.waitForTimeout(120);

      /* contact-dot delay == its leg's delay, in every pace */
      const delays = await page.evaluate((legs) => {
        const out = {};
        legs.forEach((id) => {
          out[id] = {
            dot: window.__h.cssDelayMs(document.querySelector(".cd-" + id)),
            leg: window.__h.cssDelayMs(document.querySelector(".leg-" + id + " .leg-swing"))
          };
        });
        return out;
      }, LEGS);
      const inPhase = LEGS.every((id) => Math.abs(delays[id].dot - delays[id].leg) < 1.5);
      R.check(pace + ": contact dots share their leg's exact delay", inPhase,
        LEGS.map((id) => id + ":" + Math.round(delays[id].dot) + "/" + Math.round(delays[id].leg)).join(" "));

      /* elbow sweep per pace (foreleg chain must visibly fold) */
      const phases = [];
      for (let i = 0; i < 24; i++) phases.push(i / 24);
      const elbowLeg = pace === "hop" ? "lf" : "nf";
      const sweeps = await page.evaluate(async (leg) => {
        const H = window.__h;
        const out = [];
        const saved = H.freeze(0);
        for (let i = 0; i < 24; i++) {
          H.freeze(i / 24); await H.nextFrame();
          out.push({ elbow: H.rotDeg(document.querySelector(".leg-" + leg + " .shingrp")),
                     hip: H.rotDeg(document.querySelector(".leg-" + leg + " .leg-swing")) });
        }
        H.restore(saved); return out;
      }, elbowLeg);
      const eS = Math.max(...sweeps.map((s) => s.elbow)) - Math.min(...sweeps.map((s) => s.elbow));
      const hS = Math.max(...sweeps.map((s) => s.hip)) - Math.min(...sweeps.map((s) => s.hip));
      R.check(pace + ": elbow sweep visible", eS > 25, "elbow " + eS.toFixed(0) + "deg hip " + hS.toFixed(0) + "deg");

      /* paw envelope + grounded-paw drift (the moonwalk check) */
      const drift = await page.evaluate(async (legs) => {
        const H = window.__h;
        const res = {};
        const phases = [];
        for (let i = 0; i <= 100; i++) phases.push(i / 100);
        // hidden BEFORE freezing: hop's one-shot has finished with fill both,
        // freezing rewinds it, so sample the live state first
        for (const id of legs) {
          const paw = document.querySelector(".leg-" + id + " .pawgrp .paw");
          const grp = document.querySelector(".leg-" + id);
          const det = grp ? grp.querySelector(".leg-detach") : null;
          // a one-shot detach gag (hop) means the leg is NOT grounded at all
          const gagged = det && det.getAnimations().some((a) => a.effect.getTiming().iterations === 1);
          res[id] = { samples: [], hidden: !paw ||
                     getComputedStyle(grp).display === "none" || gagged ||
                     (det && getComputedStyle(det).opacity === "0") };
        }
        const saved = H.freeze(0);
        for (const ph of phases) {
          H.freeze(ph);
          await H.nextFrame();
          for (const id of legs) {
            const paw = document.querySelector(".leg-" + id + " .pawgrp .paw");
            if (!paw) continue;
            const r = H.userRect(paw);
            res[id].samples.push({ bottom: r.y + r.h, x: r.x + r.w / 2, ph });
          }
        }
        H.restore(saved);
        return res;
      }, LEGS);

      for (const id of LEGS) {
        const d = drift[id];
        if (d.hidden) { // hop's detached + faded right foreleg is exempt
          R.check(pace + "/" + id + ": exempt (detached or hidden)", true, "");
          continue;
        }
        const bottoms = d.samples.map((s) => s.bottom);
        const maxB = Math.max(...bottoms);
        const env = d.samples.every((s) => s.bottom <= GROUND.max + 0.5);
        // bbox of a ROTATED paw ellipse sits a couple units lower than the
        // circle bottom, so the grounded window is maxB-4, not maxB-2.5
        const grounded = d.samples.filter((s) => s.bottom >= Math.max(GROUND.min, maxB - 4));
        // consecutive-run drift: within each contact run x must not grow
        let netDrift = 0, maxForward = 0, prev = null;
        for (const s of d.samples) {
          const isDown = s.bottom >= Math.max(GROUND.min, maxB - 2.5);
          if (isDown && prev) { const dx = s.x - prev.x; netDrift += dx; if (dx > maxForward) maxForward = dx; }
          if (isDown) prev = s; else prev = null;
        }
        const groundedOk = grounded.length > 6 && grounded.every((s) => s.bottom >= GROUND.min - 0.5);
        R.check(pace + "/" + id + ": paw envelope inside the path band", env && groundedOk,
          "bottom " + Math.min(...bottoms).toFixed(1) + ".." + maxB.toFixed(1) + " grounded " + grounded.length);
        R.check(pace + "/" + id + ": grounded paw sweeps BACKWARD",
          netDrift < -1 && maxForward < 1.2, "net dx " + netDrift.toFixed(1) + " max fwd step " + maxForward.toFixed(2));
        WALK_CALLS++;
      }

      /* tail: length invariant, drops low in zoomies */
      const tail = await sampleAt(page, [0, 0.25, 0.5, 0.75], () => {
        const H = window.__h;
        const b = H.center(".tail-base-marker"), t = H.center(".tail-tip-marker");
        return { dx: t.x - b.x, dy: t.y - b.y, len: Math.hypot(t.x - b.x, t.y - b.y) };
      });
      tailStats[pace] = {
        len: tail.reduce((a, s) => a + s.len, 0) / tail.length,
        dy: tail.reduce((a, s) => a + s.dy, 0) / tail.length
      };
    }

    /* tail length identical across gaits; zoomies streams it out low */
    const lens = Object.values(tailStats).map((s) => s.len);
    R.check("tail length identical across gaits (rotation only)",
      Math.max(...lens) - Math.min(...lens) < 3,
      PACE_ORDER.map((p) => p + ":" + tailStats[p].len.toFixed(1)).join(" "));
    R.check("zoomies tail dropped vs walk tail",
      tailStats.zoomies.dy > tailStats.walk.dy + 8,
      "dy zoomies " + tailStats.zoomies.dy.toFixed(1) + " vs walk " + tailStats.walk.dy.toFixed(1));

    /* hop: right foreleg one-shot gag + tripod */
    await page.click('button[data-speed="hop"]');
    await page.waitForTimeout(1500);
    const hop = await page.evaluate(() => {
      const H = window.__h;
      const detach = document.querySelector(".leg-nf .leg-detach");
      const anim = detach.getAnimations()[0];
      const r = H.userRect(".leg-nf .pawgrp .paw");
      return {
        iterations: anim ? anim.effect.getTiming().iterations : null,
        fill: anim ? anim.effect.getTiming().fill : null,
        playState: anim ? anim.playState : null,
        opacity: getComputedStyle(detach).opacity,
        pawX: r ? r.x + r.w / 2 : null
      };
    });
    R.check("hop detach is one-shot with fill both",
      hop.iterations === 1 && String(hop.fill).includes("both"), JSON.stringify(hop));
    R.check("hop: right foreleg ends behind the dog, faded",
      Number(hop.opacity) === 0 && hop.pawX !== null && hop.pawX < 420,
      "paw x " + (hop.pawX || 0).toFixed(0) + " opacity " + hop.opacity);

    /* pause stops the gait but not the animal */
    await page.click("#btn-pause");
    await page.waitForTimeout(200);
    const pause = await page.evaluate(() => {
      const gait = document.querySelector(".leg-lf .leg-swing").getAnimations()[0];
      const head = document.querySelector(".headgrp").getAnimations()[0];
      const ear = document.querySelector(".eargrp").getAnimations()[0];
      return {
        gait: gait ? gait.playState : "none",
        head: head ? head.playState : "none",
        ear: ear ? ear.playState : "none",
        dogAttr: document.querySelector(".dog").dataset.paused,
        running: document.getAnimations().filter((a) => a.playState === "running").length
      };
    });
    R.check("pause: gait paused, animal alive",
      pause.gait === "paused" && pause.head === "running" && pause.ear === "running" &&
      pause.dogAttr === "true" && pause.running > 0, JSON.stringify(pause));
    await page.click("#btn-pause");

    /* one --cycle dial: paces resolve, bounce and parallax follow ratios */
    const dial = await page.evaluate(async () => {
      const scene = document.getElementById("scene");
      const out = {};
      for (const pace of ["stroll", "walk", "hop", "zoomies"]) {
        scene.dataset.speed = pace;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const g = (el) => parseFloat(getComputedStyle(el).animationDuration);
        out[pace] = {
          cycle: g(document.querySelector(".leg-nf .leg-swing")),
          far: g(document.querySelector(".layer-far")),
          mid: g(document.querySelector(".layer-mid")),
          near: g(document.querySelector(".layer-near")),
          dirt: g(document.querySelector(".layer-dirt")),
          bounce: g(document.querySelector(".bobgrp"))
        };
      }
      scene.dataset.speed = "walk";
      return out;
    });
    const ratios = PACE_ORDER.map((p) => (dial[p].far / dial[p].dirt).toFixed(3));
    R.check("parallax ratio preserved across paces",
      new Set(ratios).size === 1 && dial.walk.cycle === 0.78 && dial.zoomies.cycle === 0.38,
      "far/dirt=" + ratios.join(",") + " cycles " + PACE_ORDER.map((p) => dial[p].cycle).join("/"));
    R.check("zoomies bounce runs at half the cycle",
      Math.abs(dial.zoomies.bounce - dial.zoomies.cycle / 2) < 0.005,
      dial.zoomies.bounce + " vs " + dial.zoomies.cycle / 2);
  });

  /* ------------------- persistence (real HTTP context) ----------------- */
  await withPage(browser, server.url, async (page) => {
    await page.click("#btn-sky");                       // -> night
    await page.click('button[data-speed="zoomies"]');   // pace must NOT persist
    await page.waitForTimeout(150);
    const stored = await page.evaluate(() => ({
      ls: localStorage.getItem("husky-sky"), cookie: /husky-sky=night/.test(document.cookie)
    }));
    R.check("sky mirrored to localStorage + cookie", stored.ls === "night" && stored.cookie, JSON.stringify(stored));
    await page.reload({ waitUntil: "load" });
    const after = await page.evaluate(() => ({
      sky: document.documentElement.dataset.theme, pace: document.getElementById("scene").dataset.speed
    }));
    R.check("night survives reload", after.sky === "night", after.sky);
    R.check("pace resets to walk after reload", after.pace === "walk", after.pace);
    await page.evaluate(() => { localStorage.removeItem("husky-sky"); document.cookie = "husky-sky=; path=/; max-age=0"; });
  });

  /* -------- second context: prefers-reduced-motion (the bug class the
            default context never exercises) ---------------------------- */
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.addInitScript(PROBE_INIT);
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(server.url, { waitUntil: "load" });
    await page.waitForTimeout(250);
    const still = await page.evaluate(() => ({
      stillClass: document.getElementById("scene").classList.contains("still"),
      btnInControls: !!document.querySelector(".controls #btn-start"),
      btnLabel: (document.querySelector("#btn-start") || {}).textContent,
      gaitPaused: document.querySelector(".leg-lf .leg-swing").getAnimations().every((a) => a.playState === "paused"),
      running: document.getAnimations().filter((a) => a.playState === "running").length
    }));
    R.check("reduced motion: still mode + opt-in button in .controls",
      still.stillClass && still.btnInControls && /Start the walk/.test(still.btnLabel || "") &&
      still.gaitPaused && still.running === 0, JSON.stringify(still));
    await page.click('button[data-speed="hop"]');
    await page.waitForTimeout(120);
    const hopStill = await page.evaluate(() =>
      getComputedStyle(document.querySelector(".leg-nf")).display);
    R.check("reduced motion + hop: missing leg hidden by CSS, not the gag",
      hopStill === "none", hopStill);
    await page.click("#btn-start");
    await page.waitForTimeout(200);
    const opted = await page.evaluate(() => ({
      still: document.getElementById("scene").classList.contains("still"),
      running: document.getAnimations().filter((a) => a.playState === "running").length
    }));
    R.check("opt-in starts the scene", !opted.still && opted.running > 5, JSON.stringify(opted));
    R.check("reduced-motion pass: no page errors", errors.length === 0, errors.slice(0, 2).join("|"));
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log("\nsampling passes: " + WALK_CALLS + " paw runs measured");
  process.exit(R.summary() ? 0 : 1);
})().catch((e) => { console.error("AUDIT CRASH:", e); process.exit(2); });
