/* Shared Playwright plumbing for the husky-bench checkers.
 *
 * Everything measured here is measured from the live DOM after the animations have been
 * confirmed paused, in viewBox units, in a frame attached to the dog's own torso (so the
 * vertical bob and the horizontal spring cannot masquerade as paw motion).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PAGE_URL = 'file://' + path.join(ROOT, 'index.html');
const STRIP = 900;

/* ---------- browser discovery ----------
   The packaged browser download may not exist on this machine (no network), but a
   headless shell from an earlier Playwright version usually does. Search for one. */
function findBrowser() {
  if (process.env.HUSKY_CHROME) return process.env.HUSKY_CHROME;
  const roots = [process.env.HUSKY_BROWSERS, path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')].filter(Boolean);
  const names = ['chrome-headless-shell', 'chrome', 'chrome.exe'];
  for (const root of roots) {
    for (const name of names) {
      const hit = walk(f => path.basename(f) === name && isExe(f), root, 6);
      if (hit) return hit;
    }
  }
  return null;
}
function isExe(f) {
  try { return (fs.statSync(f).mode & 0o111) !== 0; } catch (e) { return false; }
}
function walk(pred, dir, depth) {
  if (depth < 0) return null;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isFile() && pred(full)) return full;
  }
  for (const e of entries) {
    if (e.isDirectory()) { const hit = walk(pred, path.join(dir, e.name), depth - 1); if (hit) return hit; }
  }
  return null;
}

async function launch() {
  const exe = findBrowser();
  const opts = { headless: true, args: ['--force-color-profile=srgb', '--disable-lcd-text'] };
  if (exe) opts.executablePath = exe;
  let browser;
  try {
    browser = await chromium.launch(opts);
  } catch (err) {
    if (exe) {
      browser = await chromium.launch({ headless: true });
    } else {
      throw new Error('No Chromium found. Run: (cd tools && npx playwright install chromium)\n' + err.message);
    }
  }
  return browser;
}

/* ---------- page-side helpers (stringified, installed with addInitScript) ---------- */
const HELPERS = function () {
  const svg = () => document.getElementById('scene');
  const q = s => document.querySelector(s);
  window.__hk = {
    /* viewBox-unit geometry ------------------------------------------------ */
    toVb(clientX, clientY) {
      const m = svg().getScreenCTM().inverse();
      const p = new DOMPoint(clientX, clientY).matrixTransform(m);
      return { x: p.x, y: p.y };
    },
    box(sel) {
      const el = typeof sel === 'string' ? q(sel) : sel;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const a = window.__hk.toVb(r.left, r.top);
      const b = window.__hk.toVb(r.right, r.bottom);
      return { x0: a.x, y0: a.y, x1: b.x, y1: b.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, w: b.x - a.x, h: b.y - a.y };
    },
    /* viewBox point -> the element's own user space (its ancestors' transforms, and its
       own, are undone). Feeding the viewBox point straight to isPointInFill is wrong. */
    toUser(sel, vb) {
      const el = typeof sel === 'string' ? q(sel) : sel;
      const onScreen = new DOMPoint(vb.x, vb.y).matrixTransform(svg().getScreenCTM());
      return onScreen.matrixTransform(el.getScreenCTM().inverse());
    },
    inFill(sel, vb) {
      const el = typeof sel === 'string' ? q(sel) : sel;
      if (!el || !el.isPointInFill) return false;
      return el.isPointInFill(window.__hk.toUser(el, vb));
    },
    /* a point is "painted by" sel if sel (or a descendant/ancestor of it) is on top */
    topAt(vb) {
      const m = svg().getScreenCTM();
      const p = new DOMPoint(vb.x, vb.y).matrixTransform(m);
      /* #fx is the confetti layer - shed hairs and hearts are deliberately painted over
         everything, so they are transparent to any question about the rig's own paint order */
      const el = document.elementsFromPoint(p.x, p.y).find(e => e && !e.closest('#fx'));
      if (!el) return null;
      /* the winner's class alone is not enough to judge paint order - a leg that happens
         to be on top is a limb crossing the chest, and that is allowed. anc is the class
         chain up to #scene, so a check can ask "is this the head group? a limb?" */
      const anc = [];
      for (let n = el; n && n.id !== 'scene'; n = n.parentNode) {
        if (n.getAttribute) anc.push(n.getAttribute('class') || '', '#' + (n.id || ''));
      }
      return { tag: el.tagName, id: el.id || '', cls: el.getAttribute('class') || '',
        fill: getComputedStyle(el).fill, anc: anc.join(' ') };
    },
    /* dense outline samples of a path, in viewBox units */
    outline(sel, n) {
      const el = typeof sel === 'string' ? q(sel) : sel;
      const L = el.getTotalLength(), out = [];
      const ctm = el.getScreenCTM();
      for (let i = 0; i <= n; i++) {
        const p = el.getPointAtLength(L * i / n);
        const s = new DOMPoint(p.x, p.y).matrixTransform(ctm);
        const v = window.__hk.toVb(s.x, s.y);
        out.push([v.x, v.y]);
      }
      return out;
    },
    underside(sel, xs) {
      const o = window.__hk.outline(sel, 1200);
      return xs.map(x => {
        let best = -1e9;
        for (const [px, py] of o) if (Math.abs(px - x) < 1.6 && py > best) best = py;
        return best;
      });
    },
    topline(sel, xs) {
      const o = window.__hk.outline(sel, 1200);
      return xs.map(x => {
        let best = 1e9;
        for (const [px, py] of o) if (Math.abs(px - x) < 1.6 && py < best) best = py;
        return best;
      });
    },
    /* animation control ---------------------------------------------------- */
    pauseAll() {
      const list = document.getAnimations();
      list.forEach(a => { try { a.pause(); } catch (e) { void e; } });
      return list.length;
    },
    /* A measurement pass pauses everything. Anything that later asks "is this still running?"
       must hand control back first, or it measures its own earlier pause. */
    playAll() {
      document.getAnimations().forEach(a => { try { a.play(); } catch (e) { void e; } });
      return document.getAnimations().length;
    },
    seek(ms) {
      document.getAnimations().forEach(a => { try { a.currentTime = ms; } catch (e) { void e; } });
    },
    /* Keyed by target+name so an animation that appears later (a shed tuft, a heart) is
       counted as new rather than as something that escaped the pause. */
    clock(ref) {
      const key = a => {
        const t = a.effect && a.effect.target;
        const id = t ? (t.id || (t.getAttribute && t.getAttribute('class')) || t.tagName) : '?';
        return id + '|' + (a.animationName || a.transitionProperty || '?');
      };
      const list = document.getAnimations();
      const out = {};
      list.forEach(a => {
        try { if (a.playState !== 'paused') a.pause(); } catch (e) { void e; }
        const t = a.currentTime;
        out[key(a)] = (typeof t === 'number' && isFinite(t)) ? Math.round(t) : -1;
      });
      if (!ref) return { all: out, keys: Object.keys(out) };
      let moved = 0, off = 0;
      ref.forEach(k => {
        const v = out[k];
        if (v === undefined) return;
        if (v === -1) return;
        if (Math.abs(v - window.__hk.__seek) > 60) off++;
      });
      return { all: out, moved: moved, off: off };
    },
    __seek: 0,
    /* ONE number for the whole rig: read the dial itself. Reading it off .leg-nf .u instead is
       a trap - the hop pace switches that limb's animation off, the computed duration becomes 0,
       and every seek silently asks for phase 0 while still looking perfectly parked. */
    cycleMs() {
      const dial = getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle');
      const ms = parseFloat(dial) * 1000;
      if (ms > 0) return ms;
      const any = document.querySelector('.leg-ff .u, .leg-nf .u, .dogbob');
      return parseFloat(getComputedStyle(any).animationDuration) * 1000 || 0;
    },
    /* geometry snapshot of everything the checkers care about --------------- */
    snap() {
      const legs = { nf: '.leg-nf', ff: '.leg-ff', nr: '.leg-nr', fr: '.leg-fr' };
      const out = { legs: {}, body: window.__hk.box('#body-fill') };
      for (const k in legs) {
        const paw = document.querySelector(legs[k] + ' .paw-near, ' + legs[k] + ' .paw-far');
        const b = window.__hk.box(paw);
        out.legs[k] = { pawCx: b.cx, soleY: b.y1, pawW: b.w };
        const grp = document.querySelector(legs[k]);
        /* EFFECTIVE opacity: the hop gag fades a WRAPPER above the limb, so reading the
           limb's own computed opacity would report 1 for a leg that is not on screen. */
        let eff = 1, vis = true;
        for (let n = grp; n && n.id !== 'scene'; n = n.parentNode) {
          const c = getComputedStyle(n);
          eff *= parseFloat(c.opacity);
          if (c.display === 'none' || c.visibility === 'hidden') vis = false;
        }
        out.legs[k].opacity = eff;
        out.legs[k].visible = vis;
        out.legs[k].display = getComputedStyle(grp).display;
        const u = document.querySelector(legs[k] + ' .u');
        out.legs[k].origin = getComputedStyle(u).transformOrigin;
      }
      out.dog = window.__hk.box('#dog');
      out.shadow = window.__hk.box('#contact-shadow');
      const sc = document.getElementById('scene');
      out.attr = { speed: sc.dataset.speed, paused: sc.dataset.paused };
      out.theme = document.documentElement.getAttribute('data-theme');
      return out;
    }
  };
};

/* ---------- helpers on the node side ---------- */
async function openPage(browser, opts) {
  opts = opts || {};
  /* everything the caller passes must reach newContext - dropping opts.viewport here once made
     a "viewport sweep" measure the same 1280 px eleven times and pass every row. */
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 } },
    opts, opts.reducedMotion ? { reducedMotion: 'reduce' } : {}));
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const requests = [];
  page.on('request', r => requests.push(r.url()));
  await page.addInitScript(HELPERS);
  await page.goto(PAGE_URL, { waitUntil: 'load' });
  page.__errors = errors;
  page.__requests = requests;
  return page;
}

/* Pause everything, seek to a fraction of the gait cycle, and CONFIRM the clock really is
   where we asked before measuring anything (a measurement taken while the page still runs
   is a measurement of an unknown phase). */
async function freeze(page, phase) {
  const cycle = await page.evaluate(() => window.__hk.cycleMs());
  const ms = Math.round(phase * cycle);
  await page.evaluate(() => window.__hk.pauseAll());
  await page.evaluate(ms => { window.__hk.__seek = ms; window.__hk.seek(ms); }, ms);
  const base = await page.evaluate(() => window.__hk.clock());
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const a = await page.evaluate(k => window.__hk.clock(k), base.keys);
  await page.waitForTimeout(70);
  const b = await page.evaluate(k => window.__hk.clock(k), base.keys);
  let moved = 0;
  base.keys.forEach(k => {
    const x = a.all[k], y = b.all[k];
    if (x !== undefined && y !== undefined && x >= 0 && Math.abs(x - y) > 1) moved++;
    if (x !== undefined && b.all[k] !== undefined && x >= 0 && b.all[k] !== x) moved++;
  });
  return { cycle, ms, moved: moved, off: a.off, anims: base.keys.length };
}

const LEG_KEYS = ['nf', 'ff', 'nr', 'fr'];

/* Sweep the whole cycle and return, per leg, the grounded window, the horizontal drift
   across it (torso-relative: the bob and the spring cannot leak in) and the swing lift. */
async function gaitSweep(page, steps) {
  steps = steps || 100;
  const series = { body: [], legs: { nf: [], ff: [], nr: [], fr: [] } };
  for (let i = 0; i < steps; i++) {
    const f = await freeze(page, i / steps);
    if (f.moved || f.off) throw new Error('animations not parked at phase ' + i / steps + ' (moved=' + f.moved + ' off=' + f.off + ')');
    const s = await page.evaluate(() => window.__hk.snap());
    series.body.push(s.body.cx);
    for (const k of LEG_KEYS) series.legs[k].push(s.legs[k]);
  }
  const report = {};
  for (const k of LEG_KEYS) {
    const rows = series.legs[k];
    const sole = rows.map(r => r.soleY);
    const soleMax = Math.max.apply(null, sole);
    const soleMin = Math.min.apply(null, sole);
    /* "grounded" = the sole is in the bottom 18% of its own travel. A fixed tolerance would
       either miss a gallop stance (the paw is moving fast, so consecutive samples are far
       apart vertically) or swallow part of a trot swing. */
    const band = Math.max(2.5, (soleMax - soleMin) * 0.18);
    const near = sole.map(y => y >= soleMax - band);
    /* The stance is a run of samples on the sole line, but a limb whose animation-delay is
       negative strikes before the loop closes, so the run can hang over the end of the
       cycle. Measure it on the circle: rotate the series so the run starts at index 0,
       otherwise a wrapped stance gets counted as two short ones and drift is meaningless. */
    const last = near.length - 1;
    let rot = 0;
    if (near[0] && near[last]) {
      let k = 0; while (k < near.length && near[last - k]) k++;
      rot = near.length - k;
    } else if (!near[0]) {
      let i = 0; while (i < near.length && !near[i]) i++; rot = i;
    }
    const at = i => rows[(i + rot) % rows.length];
    let end = 0;
    while (end + 1 < rows.length && near[(end + 1 + rot) % rows.length]) end++;
    const start = 0;
    if (end - start + 1 < 3) throw new Error(k + ': stance shorter than 3 samples (band ' + band.toFixed(1) + 'u), cannot measure drift');
    const rel = rows.map((r, i) => r.pawCx - series.body[i]);
    const relAt = i => rel[(i + rot) % rel.length];
    const driftRel = relAt(end) - relAt(start);
    const driftAbs = at(end).pawCx - at(start).pawCx;
    const swing = rows.filter((r, i) => !near[i]);
    const lift = swing.length ? soleMax - Math.min.apply(null, swing.map(r => r.soleY)) : 0;
    const grounded = [];
    for (let i = start; i <= end; i++) grounded.push(at(i).soleY);
    /* A limb hinged at one point cannot hold a flat line across a long stride - the paw is a
       chord, not a tangent - so "planted" does NOT mean "flat". What it means is one press and
       one lift: the sole goes down, reaches its lowest in the middle of the stance, then comes
       up for toe-off, without bouncing. Count the direction changes with hysteresis so sampling
       noise does not read as a bounce. */
    const rev = (ys, hys) => {
      let dir = 0, n = 0, ref = ys[0];
      for (let i = 1; i < ys.length; i++) {
        const d = ys[i] - ref;
        if (d > hys) { if (dir < 0) n++; dir = 1; ref = ys[i]; }
        else if (d < -hys) { if (dir > 0) n++; dir = -1; ref = ys[i]; }
      }
      return n;
    };
    const reversals = rev(grounded, 0.7);
    const lowAt = grounded.indexOf(Math.max.apply(null, grounded)) / Math.max(1, grounded.length - 1);
    /* airborne fraction, measured from the deepest point: resolution-independent way to tell a
       gallop (long, clear suspension) from a trot that merely has short contacts */
    const AIR = 10;
    const airFrac = sole.filter(y => y <= soleMax - AIR).length / sole.length;
    report[k] = {
      reversals: reversals, lowAtStanceFraction: +lowAt.toFixed(2), airFrac: +airFrac.toFixed(3),
      stanceMin: +Math.min.apply(null, grounded).toFixed(1),
      stanceMax: +Math.max.apply(null, grounded).toFixed(1),
      soleMax: +soleMax.toFixed(1), soleMin: +soleMin.toFixed(1), band: +band.toFixed(1),
      samples: end - start + 1,
      stanceWrap: rot > 0 && near[last],
      stanceFrom: +(((start + rot) % rows.length) / rows.length).toFixed(3),
      stanceTo: +(((end + rot) % rows.length) / rows.length).toFixed(3),
      stanceSpan: +((end - start + 1) / rows.length).toFixed(3),
      driftRel: +driftRel.toFixed(1), driftAbs: +driftAbs.toFixed(1),
      swingLift: +lift.toFixed(1), soleJitter: +(Math.max.apply(null, grounded) - Math.min.apply(null, grounded)).toFixed(1),
      stanceSole: +Math.max.apply(null, grounded).toFixed(1),
      pawMin: +Math.min.apply(null, rows.map(r => r.pawCx)).toFixed(1),
      pawMax: +Math.max.apply(null, rows.map(r => r.pawCx)).toFixed(1),
      /* the whole sole curve, so a caller can ask "how many paws are down right now?" */
      soleSeries: sole.map(y => +y.toFixed(1))
    };
  }
  return report;
}


/* ---------------------------------------------------------------------------
   decodePng(buffer) -> { width, height, channels, data }
   Minimal dependency-free PNG reader for Playwright screenshots (8-bit, non-
   interlaced). Pixels matter here: a shape that forgets its paint falls back to
   SVG's initial fill, black, and a black 900 x 460 rect inside a <use>-cloned
   strip buries the whole park while every DOM check still passes. Geometry
   cannot see that; pixels can.
--------------------------------------------------------------------------- */
function decodePng(buf) {
  const zlib = require('zlib');
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, ihdr = null, idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IHDR') ihdr = { w: buf.readUInt32BE(off + 8), h: buf.readUInt32BE(off + 12),
      depth: buf[off + 16], color: buf[off + 17], interlace: buf[off + 20] };
    else if (type === 'IDAT') idat.push(buf.slice(off + 8, off + 8 + len));
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!ihdr || ihdr.depth !== 8 || ihdr.interlace !== 0) throw new Error('need 8-bit non-interlaced PNG');
  const ch = ihdr.color === 6 ? 4 : ihdr.color === 2 ? 3 : (() => { throw new Error('unsupported colour type ' + ihdr.color); })();
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = ihdr.w * ch, out = Buffer.alloc(ihdr.h * stride);
  let pos = 0;
  for (let y = 0; y < ihdr.h; y++) {
    const filter = raw[pos++], line = raw.slice(pos, pos + stride); pos += stride;
    const cur = out.slice(y * stride, (y + 1) * stride), prev = y ? out.slice((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0, v = line[x];
      cur[x] = filter === 0 ? v : filter === 1 ? v + a : filter === 2 ? v + b
        : filter === 3 ? v + ((a + b) >> 1)
        : (() => { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
            return v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); })();
    }
  }
  return { width: ihdr.w, height: ihdr.h, channels: ch, data: out };
}

/* stats(img, rect) -> mean luminance and the share of pure-black pixels in a region */
function regionStats(img, x0, y0, x1, y1) {
  const ch = img.channels; let sum = 0, n = 0, black = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
      const i = y * img.width * ch + x * ch;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      sum += 0.2126 * r + 0.7152 * g + 0.0722 * b; n++;
      if (r < 4 && g < 4 && b < 4) black++;
    }
  }
  return { mean: +(sum / n).toFixed(1), blackFrac: +(black / n).toFixed(4), samples: n };
}

module.exports = { ROOT, PAGE_URL, STRIP, launch, openPage, freeze, gaitSweep, findBrowser, LEG_KEYS, decodePng, regionStats };
