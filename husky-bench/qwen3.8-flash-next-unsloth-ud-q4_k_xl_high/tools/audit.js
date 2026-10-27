#!/usr/bin/env node
/* audit.js - the gate. Run: node tools/audit.js [--json] [--keeps]
 *
 * Every measurement is taken with the animations paused and the clock confirmed parked at a
 * known phase, and in viewBox units, so two runs are comparable and nothing is measured at an
 * unknown mid-cycle frame.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const L = require('./lib');

const args = process.argv.slice(2);
const AS_JSON = args.includes('--json');
const ROOT = L.ROOT;
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

const checks = [];
function check(name, ok, info) { checks.push({ name, ok: !!ok, info: info === undefined ? '' : info }); }

/* small numeric helpers (node side) */
const near = (a, b, t) => Math.abs(a - b) <= t;
function parseOrigin(s) { const m = String(s).match(/(-?[\d.]+)px[ ,]+(-?[\d.]+)px/); return m ? { x: +m[1], y: +m[2] } : null; }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

(async () => {
  const browser = await L.launch();
  const page = await L.openPage(browser);

  /* ---------------- 1. load, markup, network ---------------- */
  check('page loads with no console or page errors', page.__errors.length === 0, page.__errors.join(' | '));
  const dogVisible = await page.evaluate(() => {
    const b = document.getElementById('dog').getBoundingClientRect();
    const cs = getComputedStyle(document.getElementById('dog'));
    return b.width > 60 && b.height > 40 && cs.visibility === 'visible' && cs.opacity !== '0';
  });
  check('#dog is visible', dogVisible);
  check('inline <svg> present', /<svg[^>]*id="scene"/.test(SRC));
  check('no <img>, <canvas>, WebGL or external assets in index.html',
    !/<img\b/i.test(SRC) && !/<canvas\b/i.test(SRC) && !/webgl/i.test(SRC) &&
    !/https?:\/\/[^"']*\.(?:js|css|png|jpe?g|svg|woff2?)\b/i.test(SRC));
  check('no build step / no runtime dependency', !fs.existsSync(path.join(ROOT, 'package.json')) ||
    !/\"dependencies\"/.test(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')));
  const outside = page.__requests.filter(u => !(u.startsWith('file://') && u.startsWith('file://' + ROOT)));
  check('every request is a local file inside the project (no network)', outside.length === 0, outside.join(' '));

  /* ---------------- 1b. pixels: is the park actually on screen? ----------------
     Every geometry check above would pass while the frame renders black. SVG's initial fill
     is black, so any cloned shape that fails to pick up its paint buries the scene - and a
     <use> shadow tree does not match ancestor-qualified selectors, which is exactly how this
     page once lost its whole park to four invisible "tile marker" rects. Read pixels. */
  await L.freeze(page, 0.25);
  const shot = async () => {
    const box = await page.evaluate(() => {
      const b = document.querySelector('.stage').getBoundingClientRect();
      return { x: b.left + window.scrollX, y: b.top + window.scrollY, w: b.width, h: b.height };
    });
    const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.w, height: box.h } });
    const img = L.decodePng(png);
    /* inset past the rounded frame, then split sky (above the hills) from path (below it) */
    const padX = Math.round(img.width * 0.04), padTop = Math.round(img.height * 0.05);
    const skyBottom = Math.round(img.height * 0.40), pathTop = Math.round(img.height * 0.79);
    return {
      sky: L.regionStats(img, padX, padTop, img.width - padX, skyBottom),
      path: L.regionStats(img, padX, pathTop, img.width - padX, Math.round(img.height * 0.94))
    };
  };
  const dayPx = await shot();
  check('day frame is painted, not left at SVG\'s initial black (pixels)',
    dayPx.sky.mean > 120 && dayPx.sky.blackFrac < 0.02 && dayPx.path.mean > 90 && dayPx.path.blackFrac < 0.05,
    'sky mean ' + dayPx.sky.mean + ', black ' + (dayPx.sky.blackFrac * 100).toFixed(2) + '% | path mean ' +
    dayPx.path.mean + ', black ' + (dayPx.path.blackFrac * 100).toFixed(2) + '%');
  await page.evaluate(() => window.HUSKY.setSky('night'));
  await page.waitForTimeout(900);
  await L.freeze(page, 0.25);
  const nightPx = await shot();
  check('night frame really goes dark but keeps detail (pixels)',
    nightPx.sky.mean < 120 && nightPx.sky.mean > 4 && nightPx.sky.blackFrac < 0.35,
    'sky mean ' + nightPx.sky.mean + ', black ' + (nightPx.sky.blackFrac * 100).toFixed(2) + '%');
  check('day is at least twice as bright as night in the sky band',
    dayPx.sky.mean > 2 * nightPx.sky.mean, dayPx.sky.mean + ' vs ' + nightPx.sky.mean);
  await page.evaluate(() => { window.HUSKY.setSky('day'); window.__hk.playAll(); });
  await page.waitForTimeout(200);

  const vb = await page.evaluate(() => document.getElementById('scene').getAttribute('viewBox'));
  check('exactly one viewBox in index.html, "0 0 900 460" (no nested svg)',
    vb === '0 0 900 460' && (SRC.match(/viewBox/g) || []).length === 1 && !/<svg[^>]*id=/.test(SRC.replace(/id="scene"/, '')),
    'viewBox=' + vb + ', ' + (SRC.match(/viewBox/g) || []).length + ' viewBox attribute(s)');

  /* ---------------- 2. scenery strips ---------------- */
  const strips = ['far', 'mid', 'near', 'dirt'];
  for (const s of strips) {
    const m = await page.evaluate(sel => {
      const g = document.querySelector(sel);
      const use0 = g.querySelector('use');
      const uses = Array.prototype.map.call(g.querySelectorAll('use'), u => +(u.getAttribute('x') || 0));
      const b = window.__hk.box(use0);
      return { w: b.w, uses: uses, href: use0.getAttribute('href') };
    }, '.glide-' + s);
    check('strip "' + s + '" is exactly 900 units wide', near(m.w, 900, 1), 'measured ' + m.w.toFixed(2));
    check('strip "' + s + '" is cloned by <use x="900">', m.uses.length === 2 && m.uses[0] === 0 && m.uses[1] === 900,
      'use x = ' + m.uses.join(', ') + ' href ' + m.href);
    const kf = CSS.match(new RegExp('@keyframes\\s+glide-' + s + '\\b[^}]*\\{[\\s\\S]*?\\n\\}', 'g')) || [];
    const body = (CSS.split('@keyframes glide-' + s)[1] || '').split('}')[0] + (CSS.split('@keyframes glide-' + s)[1] || '');
    const oneRule = (CSS.match(new RegExp('@keyframes\\s+glide-' + s + '\\s*\\{', 'g')) || []).length === 1;
    const seg = CSS.split('@keyframes glide-' + s)[1] || '';
    const decls = seg.slice(0, seg.indexOf('\n}') + 2);
    const from0 = /from\s*\{[^}]*translateX\(0(px)?\)/.test(decls);
    const to900 = /to\s*\{[^}]*translateX\(-900px\)/.test(decls);
    const noY = !/translateY|translate3d|translate\([^)]*,/.test(decls);
    void kf; void body;
    check('strip "' + s + '" has one keyframe rule, 0 -> -900px, x only', oneRule && from0 && to900 && noY,
      [oneRule ? 'one rule' : 'multiple rules', from0 ? 'from 0' : 'no from(0)', to900 ? 'to -900px' : 'no to(-900px)', noY ? 'no y motion' : 'HAS y motion'].join(', '));
  }
  const groundY = await page.evaluate(() => {
    const l = document.querySelector('.pawline');
    return { y1: +l.getAttribute('y1'), y2: +l.getAttribute('y2') };
  });
  check('ground line sits at y=340', groundY.y1 === 340 && groundY.y2 === 340, JSON.stringify(groundY));
  const yStable = await page.evaluate(async () => {
    const rows = [];
    for (const ph of [0, 0.37, 0.61, 0.94]) {
      const list = document.getAnimations(); list.forEach(a => { try { a.pause(); } catch (e) { void e; } });
      const ms = Math.round(ph * window.__hk.cycleMs());
      document.getAnimations().forEach(a => { try { a.currentTime = ms; } catch (e) { void e; } });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      rows.push(window.__hk.box('.glide-dirt').y0);
    }
    return rows;
  });
  check('scenery never leaves its y=340 ground line', Math.max.apply(null, yStable) - Math.min.apply(null, yStable) < 0.01,
    'y0 = ' + yStable.map(v => v.toFixed(3)).join(', '));

  /* ---------------- 3. one dial: --cycle ---------------- */
  const durations = () => page.evaluate(() => {
    const g = sel => parseFloat(getComputedStyle(document.querySelector(sel)).animationDuration);
    return {
      nfU: g('.leg-nf .u'), nfL: g('.leg-nf .l'), nfP: g('.leg-nf .p'),
      ffU: g('.leg-ff .u'), nrU: g('.leg-nr .u'), frU: g('.leg-fr .u'),
      bob: g('.dogbob'), far: g('.glide-far'), mid: g('.glide-mid'), near: g('.glide-near'),
      dirt: g('.glide-dirt'), tail: g('.tail-a'), shadow: g('#contact-shadow'),
      cycle: parseFloat(getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle'))
    };
  });
  await page.evaluate(() => { document.getElementById('scene').style.removeProperty('--cycle'); });
  const d1 = await durations();
  const k = 0.4 / d1.cycle;
  await page.evaluate(c => document.getElementById('scene').style.setProperty('--cycle', c + 's'), d1.cycle * k);
  const d2 = await durations();
  await page.evaluate(() => document.getElementById('scene').style.removeProperty('--cycle'));
  const keys = Object.keys(d1).filter(x => x !== 'cycle');
  const ratios = keys.map(n => [n, d2[n] / d1[n]]);
  const badRatio = ratios.filter(r => Math.abs(r[1] - k) > 1e-3);
  check('one --cycle dial drives every limb, bob, tail, shadow and strip',
    badRatio.length === 0, badRatio.length ? 'off-dial: ' + badRatio.map(r => r[0] + '=' + r[1].toFixed(4)).join(' ')
      : 'all ' + keys.length + ' durations scale by ' + k.toFixed(4));
  check('parallax order preserved (far slowest, dirt fastest)',
    d1.far > d1.mid && d1.mid > d1.near && d1.near > d1.dirt,
    [d1.far, d1.mid, d1.near, d1.dirt].map(v => v.toFixed(3) + 's').join(' > '));

  /* pace buttons re-dial the same way */
  const paceTable = await page.evaluate(() => window.HUSKY.PACES);
  const paceOrder = await page.evaluate(() => window.HUSKY.PACE_ORDER);
  for (const p of paceOrder) {
    await page.click('#paces [data-pace="' + p + '"]');
    const got = await page.evaluate(sel => ({
      cyc: parseFloat(getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle')),
      /* .leg-nf is the leg the hop gait takes away (animation: none), so probe a limb that
         every gait actually beats with */
      dur: parseFloat(getComputedStyle(document.querySelector('.leg-ff .u')).animationDuration),
      speed: document.getElementById('scene').dataset.speed,
      pressed: document.querySelector(sel).getAttribute('aria-pressed')
    }), '#paces [data-pace="' + p + '"]');
    check('pace "' + p + '" sets --cycle to ' + paceTable[p].cycle + 's and the legs follow',
      near(got.cyc, paceTable[p].cycle, 1e-4) && near(got.dur, paceTable[p].cycle, 1e-4) &&
      got.speed === p && got.pressed === 'true',
      '--cycle ' + got.cyc + 's, leg ' + got.dur + 's, data-speed ' + got.speed);
  }
  await page.click('#paces [data-pace="walk"]');

  /* ---------------- 4. gait: grounded sweep must go backwards ---------------- */
  await page.evaluate(() => window.HUSKY.setFrozen(true));   /* no DOM churn while measuring */
  await page.evaluate(() => window.HUSKY.setPace('walk'));
  const walk = await L.gaitSweep(page, 60);
  for (const leg of L.LEG_KEYS) {
    const r = walk[leg];
    check('walk: grounded ' + leg + ' sweeps BACKWARD', r.driftRel < -8,
      'drift ' + r.driftRel + 'u over stance ' + r.stanceFrom + '-' + r.stanceTo + ' (abs ' + r.driftAbs + 'u)');
    const nearLeg = leg === 'nf' || leg === 'nr';
    /* "planted" is not "flat": a limb hinged at one point sweeps an arc, so the paw presses
       down to its lowest mid-stance and lifts at toe-off. What must not happen is a bounce,
       a paw that floats, or a paw that buries itself under the path. */
    check('walk: ' + leg + ' plants on the path (' + (nearLeg ? 'near' : 'far') + ' line)',
      r.reversals <= 1 && r.stanceMax >= (nearLeg ? 340 : 335) && r.stanceMax <= 345.5 &&
      r.lowAtStanceFraction > 0.2 && r.lowAtStanceFraction < 0.9,
      'deepest ' + r.stanceMax + 'u at ' + r.lowAtStanceFraction + ' of the stance, ' +
      r.reversals + ' direction change(s), ' + r.samples + ' samples');
    check('walk: ' + leg + ' has a real swing lift', r.swingLift >= 8, 'lift ' + r.swingLift + 'u');
  }
  /* the walk pace is a trot: diagonal pairs, two beats per cycle, the couples half a cycle apart */
  const wsep = (a, b) => { const x = Math.abs(a - b) % 1; return +Math.min(x, 1 - x).toFixed(3); };
  const wstr = k2 => walk[k2].stanceFrom;
  check('walk is a diagonal couple (trot): each fore strikes with the opposite hind',
    wsep(wstr('nf'), wstr('fr')) <= 0.12 && wsep(wstr('ff'), wstr('nr')) <= 0.12,
    'nf/fr ' + wsep(wstr('nf'), wstr('fr')) + ', ff/nr ' + wsep(wstr('ff'), wstr('nr')) +
    ' (strikes nf ' + wstr('nf') + ' fr ' + wstr('fr') + ' ff ' + wstr('ff') + ' nr ' + wstr('nr') + ')');
  check('walk couples are half a cycle apart, i.e. two beats per stride',
    wsep(wstr('nf'), wstr('nr')) >= 0.35 && wsep(wstr('nf'), wstr('ff')) >= 0.35,
    'nf-nr ' + wsep(wstr('nf'), wstr('nr')) + ', nf-ff ' + wsep(wstr('nf'), wstr('ff')));

  check('far legs touch down slightly higher on the path than the near ones (depth, not a flat cut-out)',
    walk.ff.stanceMax < walk.nf.stanceMax - 1 && walk.fr.stanceMax < walk.nr.stanceMax - 1 &&
    walk.ff.stanceMax > walk.nf.stanceMax - 12 && walk.fr.stanceMax > walk.nr.stanceMax - 12,
    'near ' + walk.nf.stanceMax + '/' + walk.nr.stanceMax + ', far ' + walk.ff.stanceMax + '/' + walk.fr.stanceMax);
  await page.evaluate(() => window.HUSKY.setPace('zoomies'));
  const gallop = await L.gaitSweep(page, 140);
  for (const leg of L.LEG_KEYS) {
    const r = gallop[leg];
    check('zoomies: grounded ' + leg + ' sweeps BACKWARD', r.driftRel < -5,
      'drift ' + r.driftRel + 'u over stance ' + r.stanceFrom + '-' + r.stanceTo + ' (' + r.samples + ' samples, band ' + r.band + 'u)');
    check('zoomies: ' + leg + ' lifts clear between strides', r.swingLift >= 10, 'lift ' + r.swingLift + 'u');
    check('zoomies: ' + leg + ' presses into the path at each footfall instead of skating',
      r.reversals <= 1 && r.stanceMax >= 337.5 && r.stanceMax <= 345.5,
      'deepest ' + r.stanceMax + 'u, ' + r.reversals + ' direction change(s), lift ' + r.swingLift + 'u');
  }
  /* A gallop is defined by its FOOTFALL PATTERN, not by a contact percentage a sampling grid can
     fudge: the two fore feet land as a pair, the two hind feet land as a pair, the two pairs are
     well separated, and between the pairs nothing touches the ground. A trot would instead pair
     each fore with the OPPOSITE hind - so the same numbers prove it is not just a fast trot. */
  const gsep = (a, b) => { const x = Math.abs(a - b) % 1; return +Math.min(x, 1 - x).toFixed(3); };
  const strike = k2 => gallop[k2].stanceFrom;
  const nDown = gallop.nf.soleSeries.map((_, i) =>
    L.LEG_KEYS.filter(k2 => gallop[k2].soleSeries[i] >= gallop[k2].stanceMax - 4).length);
  const suspFrac = nDown.filter(n => n === 0).length / nDown.length;
  check('zoomies is a gallop: fore feet land as a pair, hind feet as a pair, pairs well apart',
    gsep(strike('nf'), strike('ff')) <= 0.16 && gsep(strike('nr'), strike('fr')) <= 0.16 &&
    Math.min(gsep(strike('nf'), strike('nr')), gsep(strike('ff'), strike('fr'))) >= 0.25,
    'strikes nf ' + strike('nf') + ' ff ' + strike('ff') + ' | nr ' + strike('nr') + ' fr ' + strike('fr') +
    ' (fore pair ' + gsep(strike('nf'), strike('ff')) + ', hind pair ' + gsep(strike('nr'), strike('fr')) + ')');
  check('zoomies has a real suspension phase: no paw is on the ground for ' + Math.round(suspFrac * 100) + '% of the cycle',
    suspFrac >= 0.1 && Math.max.apply(null, nDown) <= 3,
    'paws down per sample: ' + nDown.join(''));
  check('zoomies is NOT a diagonal couple (a fast trot would pair each fore with the far hind)',
    Math.max(gsep(strike('nf'), strike('fr')), gsep(strike('ff'), strike('nr'))) > 0.16,
    'diagonal gaps nf/fr ' + gsep(strike('nf'), strike('fr')) + ', ff/nr ' + gsep(strike('ff'), strike('nr')));
  await page.evaluate(() => window.HUSKY.setPace('walk'));

  /* ---------------- 5. layering ---------------- */
  const order = await page.evaluate(() => {
    const pick = s => document.querySelector(s);
    const after = (a, b) => (pick(a).compareDocumentPosition(pick(b)) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    return {
      farHindBehindBody: after('.leg-fr', '#body-fill'),
      farForeBehindBody: after('.leg-ff', '#body-fill'),
      headAfterBody: after('#body-fill', '.headgrp'),
      nearHindAfterBody: after('.headgrp', '.leg-nr'),
      nearForeAfterAll: after('.leg-nr', '.leg-nf'),
      nearForeAfterHead: after('.headgrp', '.leg-nf'),
      headAfterCollar: after('.collar', '.headgrp'),
      oneEye: document.querySelectorAll('.eyegrp .open .eye-iris').length,
      oneEar: document.querySelectorAll('.headgrp .eargrp').length
    };
  });
  check('paint order: far legs < body < head < near hind < near fore',
    Object.keys(order).slice(0, 6).every(k2 => order[k2]), JSON.stringify(order));
  check('one eye and one near ear, not a pair', order.oneEye === 1 && order.oneEar === 1,
    order.oneEye + ' iris, ' + order.oneEar + ' ear group');
  check('head is painted after the collar (front edge lost behind the skull)', order.headAfterCollar);

  /* paint test at a phase where the near fore crosses the neck */
  for (const ph of [0.5, 0.62, 0.74]) {
    const f = await L.freeze(page, ph);
    if (f.moved || f.off) { check('animations park at phase ' + ph, false, JSON.stringify(f)); continue; }
    const t = await page.evaluate(() => {
      /* the middle of the near upper arm: is the thing painted there part of the near
         foreleg, and is that point inside the torso it is supposed to be covering? */
      const hitAt = vb => {
        const p = new DOMPoint(vb.x, vb.y).matrixTransform(document.getElementById('scene').getScreenCTM());
        return document.elementsFromPoint(p.x, p.y).find(e => e && !e.closest('#fx'));
      };
      const b = window.__hk.box('.leg-nf .upper');
      const pt = { x: b.cx, y: b.cy };
      const hit = hitAt(pt);
      return {
        pt: pt, inBody: window.__hk.inFill('#body-fill', pt),
        top: window.__hk.topAt(pt),
        onTop: hit ? !!hit.closest('.leg-nf') : false
      };
    });
    check('near foreleg is painted OVER the neck/torso at phase ' + ph,
      t.inBody && t.onTop, JSON.stringify(t.top) + ' | inside torso = ' + t.inBody + ' | on top = ' + t.onTop);
    /* the far hind at the same phase must be hidden by the torso */
    const h = await page.evaluate(() => {
      const hitAt = vb => {
        const p = new DOMPoint(vb.x, vb.y).matrixTransform(document.getElementById('scene').getScreenCTM());
        return document.elementFromPoint(p.x, p.y);
      };
      const b = window.__hk.box('.leg-fr .femur');
      const pt = { x: b.cx, y: b.cy };
      const hit = hitAt(pt);
      return {
        pt: pt, inBody: window.__hk.inFill('#body-fill', pt),
        top: window.__hk.topAt(pt),
        covered: hit ? !hit.closest('.leg-fr') : false
      };
    });
    check('far hind never paints on top of the torso at phase ' + ph,
      !h.inBody || h.covered, JSON.stringify(h.top) + ' | inside torso = ' + h.inBody);
  }

  /* ---------------- 6. the foreleg hinges at the shoulder ---------------- */
  const piv = await page.evaluate(() => ({
    u: getComputedStyle(document.querySelector('.leg-nf .u')).transformOrigin,
    l: getComputedStyle(document.querySelector('.leg-nf .l')).transformOrigin,
    p: getComputedStyle(document.querySelector('.leg-nf .p')).transformOrigin,
    bodyOutline: {
      under: window.__hk.underside('#body-fill', [430, 466, 498]),
      top: window.__hk.topline('#body-fill', [488, 498, 524])
    },
    inBody: window.__hk.inFill('#body-fill', { x: 498, y: 214 }),
    bladePts: [],
    pawTrace: []
  }));
  const shoulder = parseOrigin(piv.u), elbow = parseOrigin(piv.l), wrist = parseOrigin(piv.p);
  /* Independent landmark, taken from the TORSO only: at the x the upper arm travels
     through, the shoulder pin sits about a fifth of the body depth below the topline
     (the elbow is at half depth, the brisket at the bottom). Nothing here reads the
     transform-origin, so it can actually disagree with it. */
  const ax = await page.evaluate(() => {
    const x = Math.round(window.__hk.box('.leg-nf .upper').cx);   /* the limb's own axis */
    return {
      x: x,
      top: window.__hk.topline('#body-fill', [x])[0],
      under: window.__hk.underside('#body-fill', [x])[0],
      fore: getComputedStyle(document.querySelector('.leg-nf .fore')).strokeWidth,
      upper: getComputedStyle(document.querySelector('.leg-nf .upper')).strokeWidth
    };
  });
  const derived = { x: ax.x, y: ax.top + 0.2 * (ax.under - ax.top) };
  const dDerived = dist(shoulder, derived);
  check('foreleg pivot is a short step from the shoulder pin derived from the torso outline',
    dDerived <= 14, 'pivot ' + JSON.stringify(shoulder) + ' derived ' + JSON.stringify({ x: +derived.x.toFixed(1), y: +derived.y.toFixed(1) }) +
      ' distance ' + dDerived.toFixed(1) + 'u (topline ' + ax.top.toFixed(1) + ', underside ' + ax.under.toFixed(1) + ')');
  check('pivot is NOT the elbow and NOT the ribs',
    elbow.y - shoulder.y >= 25 && ax.under - shoulder.y >= 55 && shoulder.y - ax.top <= 45,
    'shoulder y ' + shoulder.y + ', elbow y ' + elbow.y + ', underside y ' + ax.under.toFixed(1) + ', topline y ' + ax.top.toFixed(1));
  check('pivot is inside the torso (a limb hinged on empty air reads as detached)',
    await page.evaluate(pt => window.__hk.inFill('#body-fill', pt), { x: shoulder.x, y: shoulder.y }),
    'pivot ' + JSON.stringify(shoulder));
  check('upper arm draws thicker than the forearm (scapula + upper arm over a slender forearm)',
    parseFloat(ax.upper) > parseFloat(ax.fore), 'upper ' + ax.upper + ' vs forearm ' + ax.fore);
  check('the paw is a third animated part (shoulder, elbow AND wrist all rotate)',
    !!shoulder && !!elbow && !!wrist && wrist.y - elbow.y >= 40,
    'origins ' + JSON.stringify([shoulder, elbow, wrist]));

  /* scapula: a filled plane, corners of the shoulder quad all covered */
  const blade = await page.evaluate(() => {
    const pin = { x: 498, y: 214 };
    const top = window.__hk.topline('#body-fill', [pin.x - 18, pin.x + 18]);
    const under = window.__hk.underside('#body-fill', [pin.x - 18, pin.x + 18]);
    const corners = [
      { x: pin.x - 18, y: top[0] + 5 }, { x: pin.x + 18, y: top[1] + 5 },
      { x: pin.x - 18, y: under[0] - 5 }, { x: pin.x + 18, y: under[1] - 5 }
    ];
    return {
      corners: corners,
      inBlade: corners.map(c => window.__hk.inFill('#blade', c)),
      inBody: corners.map(c => window.__hk.inFill('#body-fill', c))
    };
  });
  check('shoulder blade is a real filled plane spanning the shoulder quad',
    blade.inBlade.every(Boolean) && blade.inBody.every(Boolean),
    'corners ' + JSON.stringify(blade.corners.map(c => [Math.round(c.x), Math.round(c.y)])) + ' blade ' + blade.inBlade.join(','));
  /* ... and it rides on the ribcage: it rotates with the limb, not with the body */
  const bladeRot = await page.evaluate(async () => {
    const read = () => {
      const el = document.getElementById('blade');
      const m = el.getScreenCTM().inverse();
      const a = new DOMPoint(498, 194).matrixTransform(document.getElementById('scene').getScreenCTM())
        .matrixTransform(el.getScreenCTM().inverse());
      void m;
      return Math.round(Math.atan2(a.x - 498, a.y - 194) * 180 / Math.PI * 10) / 10;
    };
    const list = document.getAnimations(); list.forEach(x => { try { x.pause(); } catch (e) { void e; } });
    const seek = async ms => { document.getAnimations().forEach(x => { try { x.currentTime = ms; } catch (e) { void e; } }); await new Promise(r => setTimeout(r, 40)); };
    await seek(0); const a0 = read();
    await seek(Math.round(window.__hk.cycleMs() * 0.36)); const a1 = read();
    return [a0, a1];
  });
  check('the scapula plane turns with the limb (it is not painted scenery)',
    Math.abs(bladeRot[1] - bladeRot[0]) > 5, 'measured ' + bladeRot.join(' -> ') + ' deg');

  /* ---------------- 7. collar, tag, head ---------------- */
  const collar = await page.evaluate(() => {
    const band = document.getElementById('collar-band');
    const o = window.__hk.outline(band, 400);
    let hi = o[0], lo = o[0];
    for (const p of o) { if (p[1] < hi[1]) hi = p; if (p[1] > lo[1]) lo = p; }
    const front = hi[0] > lo[0] ? hi : lo;
    const tag = window.__hk.box('.collar-tag');
    const headTop = window.__hk.topline('.coat-head', [front[0]]);
    return {
      tilt: hi[0] - lo[0], front: front,
      headCoversFront: front[1] > headTop[0],
      /* the front of the band is covered by whatever the head group paints last - the
         blaze is head coat too, so walk the winner's ancestors, not its class name */
      topAtFront: (() => { const t = window.__hk.topAt({ x: front[0], y: front[1] + 2 });
        if (!t) return null;
        return { cls: t.cls, fill: t.fill, head: /headgrp/.test(t.anc), leg: /leg-|bone|paw/.test(t.anc) }; })(),
      tag: tag, band: window.__hk.box(band)
    };
  });
  check('collar tilts forward with the neck (top of the band is further forward)',
    collar.tilt >= 10, 'front-to-back x delta ' + collar.tilt.toFixed(1) + 'u');
  check('the head covers the collar front edge',
    collar.headCoversFront && collar.topAtFront && collar.topAtFront.head,
    JSON.stringify(collar.topAtFront));
  check('tag hangs below the collar band', collar.tag.cy > collar.band.y1,
    'tag ' + collar.tag.cy.toFixed(1) + ' vs band bottom ' + collar.band.y1.toFixed(1));

  /* ---------------- 8. the bib, at night ---------------- */
  await page.evaluate(() => document.getElementById('btn-sky').click());
  const bib = await page.evaluate(() => {
    const cols = [400, 435, 470, 505, 540];
    const under = window.__hk.underside('#body-fill', cols);
    const px = f => (f || '').match(/\d+/g);
    /* the coat counts as white by luminance, not by hex: night is allowed a cooler white */
    const isWhite = f => { const c = px(f); return !!c && Math.min(+c[0], +c[1], +c[2]) >= 200 && Math.max(+c[0], +c[1], +c[2]) - Math.min(+c[0], +c[1], +c[2]) <= 28; };
    const LEGISH = /(leg|bone|paw|toe|rim|shank|femur|haunch|upper|fore|tail|heart|shed)/;
    const out = [];
    for (let i = 0; i < cols.length; i++) {
      const x = cols[i], y = under[i];
      const whiteOf = sel => getComputedStyle(document.querySelector(sel)).fill;
      const samples = [2, 9, 19].map(off => {
        const p = { x: x, y: y - off };
        const top = window.__hk.topAt(p);
        return {
          off: off,
          inBib: window.__hk.inFill('#bib-belly', p) || window.__hk.inFill('#bib-chest', p),
          bibFill: window.__hk.inFill('#bib-belly', p) ? whiteOf('#bib-belly') : whiteOf('#bib-chest'),
          fill: top ? top.fill : null, cls: top ? top.cls : null,
          overLeg: !!top && (LEGISH.test(top.anc || '') || LEGISH.test(top.cls || '')),
          /* the thing on top is either the bib's own coat or a limb walking across it */
          clear: !!top && (isWhite(top.fill) || LEGISH.test(top.anc || '') || LEGISH.test(top.cls || ''))
        };
      });
      /* walk up the column: how deep is the unbroken band of white coat from the outline in?
         a bib made of patches, or broken by a seam, gives a shallow depth */
      let depth = 0, overLeg = false;
      for (let yy = y - 1.5; yy > y - 120; yy -= 1.5) {
        const t = window.__hk.topAt({ x: x, y: yy });
        if (!t) break;
        if (isWhite(t.fill)) { depth += 1.5; continue; }
        if (LEGISH.test(t.anc || '') || LEGISH.test(t.cls || '')) { overLeg = true; continue; }
        break;                                   /* grey coat: the white band ended */
      }
      out.push({ x: x, under: +y.toFixed(1), samples: samples, whiteDepth: +depth.toFixed(1), overLeg: overLeg });
    }
    const flush = ['#bib-belly', '#bib-chest'].map(sel => {
      const a = window.__hk.outline(sel, 600), b = window.__hk.outline('#body-fill', 1200);
      let min = 1e9;
      for (const p of a) for (const q of b) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < min) min = d; }
      return { sel: sel, minGap: +min.toFixed(2) };
    });
    /* the bib pieces must overlap somewhere, or the chest and belly read as two patches */
    const bb = window.__hk.box('#bib-belly'), bc = window.__hk.box('#bib-chest');
    const overlap = Math.min(bb.x1, bc.x1) - Math.max(bb.x0, bc.x0);
    const anyWhite = Object.keys(window.HUSKY.PACES).length >= 0 &&
      getComputedStyle(document.querySelector('#bib-belly')).fill;
    return { white: anyWhite, cols: out, flush: flush, overlap: +overlap.toFixed(1) };
  });
  /* "stays white" is about the coat, not about one hex: at night the palette is allowed a
     cooler white. So the test is that the bib is still a near-neutral, high-luminance
     colour and is not the grey coat the rest of the dog went to. */
  const rgb = str => (str.match(/\d+/g) || [0, 0, 0]).map(Number);
  const whiteish = str => { const c = rgb(str); return Math.min(c[0], c[1], c[2]) >= 200 && Math.max(...c) - Math.min(...c) <= 28; };
  const bibBad = [];
  for (const c of bib.cols) {
    for (const s of c.samples) {
      if (!s.inBib) bibBad.push('x' + c.x + ' -' + s.off + 'u is not on the bib at all');
      else if (!whiteish(s.bibFill)) bibBad.push('x' + c.x + ' -' + s.off + 'u bib painted ' + s.bibFill);
      else if (!s.clear) bibBad.push('x' + c.x + ' -' + s.off + 'u hidden under ' + s.cls + ' ' + s.fill);
    }
    /* a foreleg crossing the chest legitimately interrupts the column; everything else is a hole */
    if (c.whiteDepth < 12 && !c.overLeg) bibBad.push('x' + c.x + ' only ' + c.whiteDepth + 'u of solid white coat');
  }
  check('night bib is a solid white band at 5 columns (spaced 35u) at 2u, 9u and 19u above the underside',
    bib.cols.length === 5 && bibBad.length === 0,
    bibBad.slice(0, 4).join('; ') || 'depths ' + bib.cols.map(c => c.x + ':' + c.whiteDepth).join(' '));
  check('bib is flush with the body outline, not a closed oval inside it',
    bib.flush.every(f => f.minGap < 1.5), JSON.stringify(bib.flush));
  check('belly and chest bib overlap into ONE continuous piece', bib.overlap > 4, 'overlap ' + bib.overlap + 'u');
  const dayWhite = await page.evaluate(() => {
    document.getElementById('btn-sky').click();
    return getComputedStyle(document.querySelector('.bib')).fill;
  });
  check('bib stays white by day too', /255,\s*255,\s*255|rgb\(255/.test(dayWhite), dayWhite);
  await page.evaluate(() => document.getElementById('btn-sky').click());
  await page.evaluate(() => document.getElementById('btn-sky').click());

  /* ---------------- 9. hop: one leg, the right fore, as a one-shot ---------------- */
  await page.evaluate(() => window.HUSKY.setPace('hop'));
  const hop = await page.evaluate(async () => {
    /* the gag is a 1.3s one-shot riding on a 0.62s gait, so scrub past the gait cycle
       and read EFFECTIVE opacity (the fade sits on a wrapper above the limb) */
    const span = 1600;
    const rows = [];
    for (let i = 0; i < 48; i++) {
      const ms = Math.round(span * i / 48);
      document.getAnimations().forEach(a => { try { a.currentTime = ms; } catch (e) { void e; } });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const s = window.__hk.snap();
      rows.push({
        t: ms,
        op: { nf: s.legs.nf.opacity, ff: s.legs.ff.opacity, nr: s.legs.nr.opacity, fr: s.legs.fr.opacity },
        x: { nf: s.legs.nf.pawCx, ff: s.legs.ff.pawCx, nr: s.legs.nr.pawCx, fr: s.legs.fr.pawCx }
      });
    }
    return rows;
  });
  const vis = k2 => hop.map(r => r.op[k2]);
  const gone = ['nf', 'ff', 'nr', 'fr'].filter(k2 => Math.min.apply(null, vis(k2)) < 0.2);
  const kept = ['nf', 'ff', 'nr', 'fr'].filter(k2 => Math.min.apply(null, vis(k2)) > 0.8);
  check('hop hides exactly one leg', gone.length === 1, 'hidden: ' + (gone.join(',') || 'none') +
    ' | min opacity ' + ['nf', 'ff', 'nr', 'fr'].map(k2 => k2 + ' ' + Math.min.apply(null, vis(k2)).toFixed(2)).join(', '));
  check('the hidden leg is the RIGHT fore (leg-nf)', gone[0] === 'nf', 'hidden: ' + gone.join(','));
  check('the leg fades out instead of blinking (a ramp, at least 200ms below half)',
    hop.filter(r => r.op.nf < 0.5).length >= 8, hop.filter(r => r.op.nf < 0.5).length + ' of 48 samples under half opacity');
  check('the other three legs keep walking during the hop',
    kept.length === 3 && ['ff', 'nr', 'fr'].every(k2 => Math.max.apply(null, hop.map(r => r.x[k2])) - Math.min.apply(null, hop.map(r => r.x[k2])) > 15),
    'visible legs ' + kept.join(','));
  /* Same gag, measured rather than glanced at. Two samples half a cycle apart, both past the end
     of the one-shot. The paw's ABSOLUTE position cannot be used to tell "frozen" from "walking":
     the gag itself translates the whole limb, and the bob moves every limb. So compare the paw
     against the limb's own upper segment - that vector is translation-free, and only the joint
     angles can change it. */
  const hopLegs = await page.evaluate(async () => {
    window.__hk.pauseAll();
    const at = async (ms) => {
      window.__hk.__seek = ms; window.__hk.seek(ms);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const s2 = window.__hk.snap();
      const pose = {};
      for (const k of ['nf', 'ff', 'nr', 'fr']) {
        const u = window.__hk.box('.leg-' + k + ' .u');
        const paw = window.__hk.box('.leg-' + k + ' .pawgrp, .leg-' + k + ' .footgrp');
        const cs = getComputedStyle(document.querySelector('.leg-' + k + ' .u'));
        pose[k] = { dx: paw.cx - u.cx, dy: paw.cy - u.cy,
          gait: cs.animationName === 'none' ? 0 : +parseFloat(cs.animationDuration).toFixed(3) };
      }
      const wrap = document.querySelector('.leg-nf-wrap');
      return { pose: pose, wrapOpacity: +(wrap ? getComputedStyle(wrap).opacity : 1) };
    };
    const a = await at(1500), b = await at(1810);   /* half a 620ms cycle apart */
    window.__hk.playAll();
    const moved = {};
    ['nf', 'ff', 'nr', 'fr'].forEach(k => {
      moved[k] = Math.hypot(a.pose[k].dx - b.pose[k].dx, a.pose[k].dy - b.pose[k].dy);
    });
    return { a: a, b: b, moved: moved };
  });
  check('hop removes the gait of the near fore limb only',
    hopLegs.a.pose.nf.gait === 0 && ['ff', 'nr', 'fr'].every(k => hopLegs.a.pose[k].gait > 0),
    'gait animation: nf ' + (hopLegs.a.pose.nf.gait === 0 ? 'removed' : hopLegs.a.pose.nf.gait + 's') +
    ', others ' + JSON.stringify(['ff', 'nr', 'fr'].map(k => hopLegs.a.pose[k].gait)));
  check('that limb holds one tucked pose while the gag runs',
    hopLegs.moved.nf < 1, 'paw-to-shoulder vector moved ' + hopLegs.moved.nf.toFixed(2) + 'u over half a cycle');
  check('the other three limbs are still mid-stride at the hop',
    hopLegs.moved.ff > 4 && hopLegs.moved.nr > 4 && hopLegs.moved.fr > 4,
    'paw-to-shoulder travel ff ' + hopLegs.moved.ff.toFixed(1) + ', nr ' + hopLegs.moved.nr.toFixed(1) +
    ', fr ' + hopLegs.moved.fr.toFixed(1) + 'u over half a cycle');
  check('the lifted limb fades out completely once the one-shot has run',
    hopLegs.a.wrapOpacity < 0.02, 'wrap opacity ' + hopLegs.a.wrapOpacity);

  /* ---------------- 9b. every pace walks backwards, not just the two tested above --------- */
  for (const pace of ['stroll', 'hop']) {
    await page.evaluate(x => window.HUSKY.setPace(x), pace);
    await page.waitForTimeout(60);
    const rep = await L.gaitSweep(page, 40);
    if (pace === 'hop') {
      const r = rep.nf;
      check('nf (hop): the lifted leg never pretends to be on the ground',
        r.stanceSpan < 0.2 || r.driftRel > -4, 'stance ' + r.stanceSpan + ', drift ' + r.driftRel + 'u');
    }
    L.LEG_KEYS.filter(k => !(pace === 'hop' && k === 'nf')).forEach(k => {
      const r = rep[k], phases = Math.round(r.stanceSpan * 40);
      if (phases >= 2) {
        check(k + ' (' + pace + '): grounded paw sweeps backward', r.driftRel <= -4,
          'drift ' + r.driftRel + 'u over stance ' + r.stanceFrom + '-' + r.stanceTo + ' (' + phases + ' phases)');
      }
    });
  }
  await page.evaluate(() => window.HUSKY.setPace('walk'));

  await page.evaluate(() => window.HUSKY.setPace('walk'));
  check('the missing leg comes back when the hop ends (a gag, not an amputation)',
    await page.evaluate(() => window.__hk.snap().legs.nf.opacity) > 0.9,
    'nf opacity after leaving hop');

  /* ---------------- 9c. limbs are masses, not stick figures ---------------- */
  const widths = await page.evaluate(async () => {
    window.__hk.pauseAll(); window.__hk.__seek = 0; window.__hk.seek(0);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out = {};
    for (const k of ['nf', 'ff', 'nr', 'fr']) {
      const el = document.querySelector('.leg-' + k + ' .u');
      const box = window.__hk.box(el);
      const y = (box.y0 + box.y1) / 2;
      let n = 0;
      for (let dx = -30; dx <= 30; dx++) {
        if (window.__hk.topAt({ x: box.cx + dx, y: y })) n++;
      }
      out[k] = n;
    }
    window.__hk.playAll();
    return out;
  });
  Object.keys(widths).forEach(k => check(k + ': the limb has real width where it enters the body',
    widths[k] >= 14, 'spans ' + widths[k] + ' viewBox units at its mid-shaft'));

  /* ---------------- 10. pause keeps secondary motion ---------------- */
  /* Everything above parked the animations from script, and once script has touched an
     animation, CSS animation-play-state no longer drives it. So test the pause button on a
     fresh load: that is the only way this reads the stylesheet rather than our own pause(). */
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.HUSKY && !!document.getElementById('scene'));
  await page.click('#btn-pause');
  const paused = await page.evaluate(() => {
    const state = sel => { const a = document.getAnimations().filter(x => (x.effect && x.effect.target && x.effect.target.matches && x.effect.target.matches(sel))); return a.map(x => x.playState).join(','); };
    return {
      legs: state('.leg .u'), strips: state('.glide'),
      secondary: document.getAnimations().filter(a => {
        const t = a.effect && a.effect.target;
        return t && t.matches && t.matches('.eargrp, .headgrp, .taggrp, .browgrp, .eyegrp .blink, #body-fill');
      }).map(a => a.playState),
      attr: document.getElementById('scene').dataset.paused
    };
  });
  const stillAlive = paused.secondary.some(s => s === 'running');
  check('pause stops the gait and the scenery',
    paused.attr === 'true' && !/running/.test(paused.legs) && !/running/.test(paused.strips),
    'legs ' + paused.legs + ' strips ' + paused.strips);
  check('pause leaves the secondary motion breathing', stillAlive, paused.secondary.join(','));
  await page.click('#btn-pause');

  /* ---------------- 11. counters agree with the visible scroll ---------------- */
  await page.evaluate(() => window.HUSKY.setFrozen(false));
  await page.evaluate(() => window.HUSKY.setPace('walk'));
  await page.waitForTimeout(500);          /* let the pace settle: stat-time is 0.1s quantised */
  const counters = await page.evaluate(async () => {
    const read = () => ({
      d: parseFloat(document.getElementById('stat-dist').textContent),
      s: parseFloat(document.getElementById('stat-steps').textContent),
      t: parseFloat(document.getElementById('stat-time').textContent)
    });
    const a = read();
    await new Promise(r => setTimeout(r, 2600));
    const b = read();
    return { a: a, b: b };
  });
  const dd = counters.b.d - counters.a.d, dsec = counters.b.t - counters.a.t, dsteps = counters.b.s - counters.a.s;
  const visibleSpeed = await page.evaluate(() => {
    const cyc = parseFloat(getComputedStyle(document.getElementById('scene')).getPropertyValue('--cycle'));
    return 900 / (cyc * window.HUSKY.GLIDE_DIRT_K) * window.HUSKY.U_TO_M;
  });
  check('distance counter matches how fast the path actually scrolls',
    dsec > 0.5 && Math.abs(dd / dsec - visibleSpeed) / visibleSpeed < 0.08,
    (dd / dsec).toFixed(3) + ' m/s shown vs ' + visibleSpeed.toFixed(3) + ' m/s on screen');
  check('step counter advances at twice the stride (four beats per cycle)',
    dsteps > 0.5 && Math.abs(dsteps / dsec - 2 / 0.78) < 0.6, (dsteps / dsec).toFixed(2) + ' steps/s');

  /* ---------------- 12. footer ---------------- */
  const footerStates = [];
  for (const p of ['stroll', 'walk', 'hop', 'zoomies']) {
    for (const pause of [false, true]) {
      for (const night of [false, true]) {
        footerStates.push(await page.evaluate(async ({ p, pause, night }) => {
          window.HUSKY.setPace(p);
          const btnP = document.getElementById('btn-pause');
          if (pause !== (document.getElementById('scene').dataset.paused === 'true')) btnP.click();
          const isNight = document.documentElement.getAttribute('data-theme') === 'night';
          if (night !== isNight) document.getElementById('btn-sky').click();
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const f = document.getElementById('run-meta');
          const cs = getComputedStyle(f);
          const r = f.getBoundingClientRect();
          const fields = Array.prototype.map.call(f.children.length ? f.querySelectorAll('p') : [], n => n.textContent.trim());
          return {
            p: p, pause: pause, night: night,
            visible: r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > .9,
            fields: fields
          };
        }, { p: p, pause: pause, night: night }));
      }
    }
  }
  const needFields = ['Time Taken', 'Tokens Used', 'Model', 'Engine', 'Thinking level'];
  check('footer visible in all 16 states (4 paces x pause x night)', footerStates.every(s => s.visible),
    footerStates.filter(s => !s.visible).map(s => s.p + '/' + s.pause + '/' + s.night).join(' '));
  check('footer carries all five fields, non-empty',
    footerStates.every(s => s.fields.length === 5 && needFields.every((lbl, i) => s.fields[i].startsWith(lbl) && s.fields[i].length > lbl.length + 2)),
    JSON.stringify(footerStates[0] && footerStates[0].fields));
  check('footer values are honest placeholders, not "TBD"/"unknown"',
    !/TBD|unknown|\bN\/A\b|lorem/i.test(footerStates[0].fields.join(' ')), footerStates[0].fields.join(' | '));

  await page.close();

  /* ---------------- 13. reduced motion ---------------- */
  const rpage = await L.openPage(browser, { reducedMotion: 'reduce' });
  const rm = await rpage.evaluate(() => ({
    motion: document.documentElement.getAttribute('data-motion'),
    running: document.getAnimations().filter(a => a.playState === 'running').length,
    total: document.getAnimations().length,
    hopHiddenCSS: !!Array.prototype.find.call(document.styleSheets, s => true)
  }));
  const snapA = await rpage.evaluate(() => window.__hk.snap());
  await rpage.waitForTimeout(600);
  const snapB = await rpage.evaluate(() => window.__hk.snap());
  const same = JSON.stringify(snapA) === JSON.stringify(snapB);
  check('reduced motion: data-motion=still and nothing is running',
    rm.motion === 'still' && rm.running === 0, rm.running + '/' + rm.total + ' running, motion=' + rm.motion);
  check('reduced motion: the scene is identical 600ms later (dog and scenery both still)', same);
  const stillFrame = await rpage.evaluate(() => {
    const s = window.__hk.snap();
    const planted = ['nf', 'ff', 'nr', 'fr'].filter(k => s.legs[k].opacity > .5 && s.legs[k].soleY > 326 && s.legs[k].soleY < 356);
    return { planted: planted, sole: Object.keys(s.legs).map(k => k + '=' + s.legs[k].soleY.toFixed(0)) };
  });
  check('the still frame is legible: three or four paws planted, none buried or floating',
    stillFrame.planted.length >= 3, stillFrame.planted.join(',') + ' | ' + stillFrame.sole.join(' '));
  const hopStill = await rpage.evaluate(async () => {
    window.HUSKY.setPace('hop');
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const wrap = document.querySelector('.leg-nf-wrap');
    const cs = getComputedStyle(wrap);
    const s = window.__hk.snap();
    return { display: cs.display, opacity: s.legs.nf.opacity, others: ['ff', 'nr', 'fr'].filter(k => s.legs[k].opacity > .5) };
  });
  check('reduced motion + hop still reads: the right fore leg is simply gone',
    (hopStill.display === 'none' || hopStill.opacity < 0.2) && hopStill.others.length === 3,
    'display ' + hopStill.display + ', opacity ' + hopStill.opacity + ', others ' + hopStill.others.join(','));
  await rpage.close();

  /* ---------------- 14. day/night persistence ---------------- */
  const npage = await L.openPage(browser);
  const persist = await (async () => {
    await npage.click('#btn-sky');
    const first = await npage.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      cookie: document.cookie.indexOf('husky-sky=night') >= 0,
      local: localStorage.getItem('husky-sky'),
      icon: document.getElementById('favicon').getAttribute('href')
    }));
    await npage.reload({ waitUntil: 'load' });
    const after = await npage.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      sky: getComputedStyle(document.querySelector('.sky')).fill,
      icon: document.getElementById('favicon').getAttribute('href')
    }));
    return { first: first, after: after };
  })();
  check('night survives a reload (cookie or localStorage, whichever is allowed)',
    persist.first.theme === 'night' && persist.after.theme === 'night',
    JSON.stringify(persist.first) + ' -> ' + JSON.stringify(persist.after));
  check('the night sky is actually painted night-time',
    persist.after.sky !== 'rgb(196, 226, 248)', persist.after.sky);
  check('theme is applied before first paint (script sits before the stylesheet)',
    SRC.indexOf('data-theme') < SRC.indexOf('styles.css'));
  await npage.close();

  /* ---------------- 15. favicons ---------------- */
  const fav = p => fs.readFileSync(path.join(ROOT, p));
  const fsx = fav('favicon.svg').toString();
  const fnx = fav('favicon-night.svg').toString();
  const ico = fav('favicon.ico');
  check('favicon.svg declares width, height AND a viewBox, and draws geometry',
    /viewBox=/.test(fsx) && /\swidth="/.test(fsx) && /\sheight="/.test(fsx) && /<(path|circle|g|rect|ellipse)/.test(fsx),
    fsx.split('>')[0].replace(/\n\s*/g, ' ').slice(0, 90));
  check('favicon-night.svg exists and is a different picture', fnx.length > 40 && fnx !== fsx);
  const icoSizes = ico.readUInt16LE(4);
  check('favicon.ico is a real ICO (magic 00 00 01 00) declaring >= 2 sizes',
    ico.length > 100 && ico[0] === 0 && ico[1] === 0 && ico[2] === 1 && ico[3] === 0 && icoSizes >= 2,
    icoSizes + ' sizes, ' + ico.length + ' bytes');
  check('index.html links both the svg icon and the ico fallback',
    /rel="icon"/.test(SRC) && /favicon\.ico/.test(SRC) && /favicon(-night)?\.svg/.test(SRC));

  /* ---------------- 16. files the plan asked for, and nothing else ---------------- */
  const want = ['index.html', 'styles.css', 'app.js', 'favicon.svg', 'favicon-night.svg', 'favicon.ico', 'README.md'];
  const missing = want.filter(f => !fs.existsSync(path.join(ROOT, f)));
  check('all deliverables present', missing.length === 0, 'missing: ' + missing.join(', '));

  await browser.close();

  /* ---------------- report ---------------- */
  const failed = checks.filter(c => !c.ok);
  if (AS_JSON) {
    console.log(JSON.stringify({ pass: failed.length === 0, total: checks.length, failed: failed, checks: checks }, null, 2));
  } else {
    for (const c of checks) console.log((c.ok ? 'PASS  ' : 'FAIL  ') + c.name + (c.info ? '\n        ' + c.info : ''));
    console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed' +
      (failed.length ? ' - ' + failed.length + ' FAILED' : ''));
  }
  process.exit(failed.length ? 1 : 0);
})().catch(err => { console.error('audit crashed: ' + err.stack); process.exit(2); });
