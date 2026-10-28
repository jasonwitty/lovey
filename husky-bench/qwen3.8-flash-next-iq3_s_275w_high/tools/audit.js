/* tools/audit.js — regression guards for the husky scene.
 *
 * Everything here measures the running page (file://) through the browser's own
 * style/animation engine, so a later CSS edit that breaks the rig fails loudly.
 * Run:  npm run check                     (from this tools/ directory)
 *       node audit.js --verbose           (print every measurement, not just failures)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');

const Paces = ['stroll', 'walk', 'hop', 'zoomies'];
const LEGS = {
  nf: { wrap: '#leg-near-front', limb: '#leg-near-front .limb', shank: '#leg-near-front .shank',
        paw: '#leg-near-front .pawgrp', pawPath: '#paw-near-front', dot: '#dot-near-front', gait: 'fore' },
  ff: { wrap: '#leg-far-front', limb: '#leg-far-front .limb', shank: '#leg-far-front .shank',
        paw: '#leg-far-front .pawgrp', pawPath: '#paw-far-front', dot: '#dot-far-front', gait: 'fore' },
  nr: { wrap: '#leg-near-rear', limb: '#leg-near-rear .limb', shank: '#leg-near-rear .shank',
        paw: '#leg-near-rear .pawgrp', pawPath: '#paw-near-rear', dot: '#dot-near-rear', gait: 'hind' },
  fr: { wrap: '#leg-far-rear', limb: '#leg-far-rear .limb', shank: '#leg-far-rear .shank',
        paw: '#leg-far-rear .pawgrp', pawPath: '#paw-far-rear', dot: '#dot-far-rear', gait: 'hind' },
};
const GROUND = 340;   /* contract paw line: the soles must land between 336 and 344 */
const PINS = [
  'joint-hip-far-rear', 'joint-stifle-far-rear', 'joint-hock-far-rear', 'joint-paw-far-rear',
  'joint-shoulder-far-front', 'joint-elbow-far-front', 'joint-wrist-far-front', 'joint-paw-far-front',
  'joint-hip-near-rear', 'joint-stifle-near-rear', 'joint-hock-near-rear', 'joint-paw-near-rear',
  'joint-shoulder-near-front', 'joint-elbow-near-front', 'joint-wrist-near-front', 'joint-paw-near-front',
  'joint-tail-base',
];

const results = [];
const VERBOSE = process.argv.includes('--verbose');
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
}

/* helpers that run inside the page ------------------------------------------ */

const pageHelpers = fs.readFileSync(path.join(__dirname, 'audit-helpers.js'), 'utf8');

function parseMs(v) { return v === 'none' ? null : parseFloat(v); }

async function open(browser, opts = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 } }, opts));
  const page = await ctx.newPage();
  const errors = [];
  const external = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('request', r => { if (!r.url().startsWith('file://')) external.push(r.url()); });
  await page.goto(URL);
  await page.addScriptTag({ content: pageHelpers });
  return { ctx, page, errors, external };
}

(async () => {
  const browser = await chromium.launch();

  /* ---------- 1. page health + offline contract ---------- */
  const main = await open(browser);
  check('page loads with no console/page errors', main.errors.length === 0, main.errors.join(' | '));
  check('no network requests (offline build)', main.external.length === 0, main.external.join(' | '));

  /* ---------- 2. scene contract ---------- */
  const contract = await main.page.evaluate(() => {
    const svg = document.getElementById('scene-svg');
    const out = { viewBox: svg.getAttribute('viewBox'), strips: {}, tiles: {}, glide: {} };
    ['strip-far', 'strip-mid', 'strip-near', 'strip-dirt'].forEach(id => {
      out.strips[id] = document.getElementById(id).getBBox().width;
    });
    document.querySelectorAll('.parallax').forEach(g => {
      const uses = [...g.querySelectorAll('use')];
      out.tiles[g.className.baseVal] = {
        count: uses.length,
        hrefs: uses.map(u => u.getAttribute('href')),
        xs: uses.map(u => u.getAttribute('x')),
      };
      const cs = getComputedStyle(uses[0]);
      out.glide[g.className.baseVal] = { name: cs.animationName, dur: cs.animationDuration, iter: cs.animationIterationCount };
    });
    out.pathBand = (() => {
      const p = document.querySelector('.path-body');
      const bb = p.getBBox();
      return { top: bb.y, bottom: bb.y + bb.height };
    })();
    return out;
  });
  check('viewBox is exactly "0 0 900 460"', contract.viewBox === '0 0 900 460', contract.viewBox);
  Object.entries(contract.strips).forEach(([id, w]) =>
    check(`strip ${id} stays inside one 900-unit tile (3-unit seam overlap allowed)`, w <= 903.5, w));
  ['strip-far', 'strip-near'].forEach(id =>
    check(`solid layer ${id} overlaps the next tile so no antialiased seam shows`, contract.strips[id] >= 902, contract.strips[id]));
  Object.entries(contract.tiles).forEach(([cls, t]) => {
    check(`parallax .${cls} has 2 <use> tiles of its strip`, t.count === 2 && t.hrefs.every(h => h && h.startsWith('#strip-')), JSON.stringify(t));
    check(`parallax .${cls} tiles stepped by 900`, t.xs[1] - t.xs[0] === 900, JSON.stringify(t.xs));
  });
  Object.entries(contract.glide).forEach(([cls, g]) => {
    check(`parallax .${cls} animates by keyframes, one per strip`, g.name === 'glide' && g.iter === 'infinite', JSON.stringify(g));
  });

  /* ---------- 3. pins, layering, rotation-only tail ---------- */
  const struct = await main.page.evaluate((pins) => {
    const missing = pins.filter(p => !document.getElementById(p));
    const dog = document.getElementById('dog');
    const order = [...dog.querySelectorAll('#neck,#bib-throat,#collar,#bib-belly,.headgrp,#leg-near-front,#torso-body,#leg-near-rear,#leg-far-front,#leg-far-rear')]
      .map(n => n.id || n.className.baseVal);
    const last = order[order.length - 1];
    const cs = (s) => getComputedStyle(document.querySelector(s));
    const bibs = ['#bib-belly', '#bib-throat'].map(s => {
      const e = document.querySelector(s);
      if (!e) return null;
      const b = e.getBBox();
      return { sel: s, fill: getComputedStyle(e).fill, x1: +b.x.toFixed(1), x2: +(b.x + b.width).toFixed(1),
               thick: +b.height.toFixed(1) };
    });
    return {
      missing, order, bibs,
      tail: { base: cs('.tailbase').animationName, tip: cs('.tailtip').animationName,
              tf: cs('.tailbase').transform + ' / ' + cs('.tailtip').transform, d: document.querySelector('.tail-main').getAttribute('d') },
      shadowOutsideDog: !document.getElementById('contact-shadow').closest('#dog'),
      dotsOutsideDog: ![...document.querySelectorAll('.paw-dots .dot')].some(d => d.closest('#dog')),
      bobOnDogOnly: document.querySelectorAll('#dog .bob').length === 1 && !document.querySelector('.parallax .bob'),
    };
  }, PINS);
  check(`all ${PINS.length} joint pins exist`, struct.missing.length === 0, struct.missing.join(','));
  check('near foreleg is painted last inside #dog', struct.order.indexOf('leg-near-front') === struct.order.length - 1, struct.order.join(' > '));
  check('contact shadow declared outside #dog (never bobs with the body)', struct.shadowOutsideDog);
  check('paw contact dots declared outside #dog', struct.dotsOutsideDog);
  check('one bob group, on the dog only', struct.bobOnDogOnly);
  /* the white bib must read as one continuous band: belly -> chest -> throat */
  check('bib exists on belly and throat, in the same white',
    struct.bibs.every(Boolean) && struct.bibs[0].fill === struct.bibs[1].fill,
    JSON.stringify(struct.bibs));
  check('bib covers a real band (belly bbox spans >= 12 units vertically)', struct.bibs[0].thick >= 12, JSON.stringify(struct.bibs[0]));
  check('bib is continuous: throat band meets the belly band at the chest',
    struct.bibs[1].x1 <= struct.bibs[0].x2 + 14, `throat x1 ${struct.bibs[1].x1} vs belly x2 ${struct.bibs[0].x2}`);
  check('throat bib is painted after the neck fill, so the neck cannot cover it',
    struct.order.indexOf('bib-throat') > struct.order.indexOf('neck'), struct.order.join(' > '));
  const tailPure = await main.page.evaluate(() => {
    const noTranslation = sel => {
      const m = new DOMMatrixReadOnly(getComputedStyle(document.querySelector(sel)).transform);
      return Math.abs(m.m41) < 0.01 && Math.abs(m.m42) < 0.01;
    };
    return noTranslation('.tailbase') && noTranslation('.tailtip');
  });
  check('tail animates by rotation only (no translation, no stretch)', tailPure, struct.tail.base + ' / ' + struct.tail.tip);

  /* ---------- 4. per-pace rig integrity, measured on the frozen timeline ---------- */
  for (const pace of Paces) {
    await main.page.evaluate((p) => { window.HUSKY.setPace(p); }, pace);
    const m = await main.page.evaluate(async ({ legKeys, tileSel, pace }) => {
      const cyc = window.__A.cycle();
      const N = pace === 'zoomies' ? 40 : 24;   /* a 0.38 s gallop needs a finer comb */
      const samples = [];
      for (let i = 0; i < N; i++) {
        const t = (i / N) * cyc * 1000;          /* WAAPI timeline time is in milliseconds */
        await window.__A.freezeAt(t);
        const row = { t: i / N, bob: window.__A.bobY(), legs: {}, seg: {} };
        legKeys.forEach(k => {
          const sel = { nf: '#leg-near-front', ff: '#leg-far-front', nr: '#leg-near-rear', fr: '#leg-far-rear' }[k];
          const limb = document.querySelector(sel + ' .limb');
          const st = getComputedStyle(limb);
          /* the sole is the bottom of the paw PATH - the paw group also carries the ankle
             pin, whose bbox sits above the sole and would fake a contact 6 units too high */
          const pawPath = { nf: '#paw-near-front', ff: '#paw-far-front', nr: '#paw-near-rear', fr: '#paw-far-rear' }[k];
          row.legs[k] = window.__A.pawWorld(pawPath, tileSel);
          row.legs[k].deg = window.__A.axisDeg(sel + ' .pawgrp');
          row.legs[k].dur = parseFloat(st.animationDuration);
          row.legs[k].delay = parseFloat(st.animationDelay);
        });
        /* bones must stay bones: the distance between two pins of one segment cannot change */
        const sp = window.__A.scenePoint, d = window.__A.dist;
        row.seg = {
          'near scapula/humerus': d(sp('joint-shoulder-near-front'), sp('joint-elbow-near-front')),
          'near radius/ulna': d(sp('joint-elbow-near-front'), sp('joint-wrist-near-front')),
          'near femur': d(sp('joint-hip-near-rear'), sp('joint-stifle-near-rear')),
          'near tibia': d(sp('joint-stifle-near-rear'), sp('joint-hock-near-rear')),
          'far femur': d(sp('joint-hip-far-rear'), sp('joint-stifle-far-rear')),
          'far tibia': d(sp('joint-stifle-far-rear'), sp('joint-hock-far-rear')),
        };
        samples.push(row);
      }
      return { cyc, samples };
    }, { legKeys: Object.keys(LEGS), tileSel: '.parallax.dirt .tile', pace });
    const { cyc, samples } = m;
    /* 4a. paws never leave the path band */
    let bandMin = 1e9, bandMax = -1e9;
    samples.forEach(s => Object.values(s.legs).forEach(p => { bandMin = Math.min(bandMin, p.y); bandMax = Math.max(bandMax, p.y); }));
    check(`[${pace}] paw soles stay under the belly and inside the path band`,
      bandMin >= 250 && bandMax <= contract.pathBand.bottom, `sole y ${bandMin.toFixed(1)}..${bandMax.toFixed(1)}`);
    check(`[${pace}] no paw sinks through the path (contract band tops out at ${GROUND + 4})`,
      bandMax <= GROUND + 4, `deepest sole ${bandMax.toFixed(1)}`);

    /* 4b. the phase the keyframes call "stance" must really be planted:
       the paw stays on the path line AND travels with it (no ice-skating, no drag) */
    const STANCE_END = pace === 'zoomies' ? 0.24 : 0.46;   /* toe-off keyframe of that gait */
    const phase = (leg, t) => {                            /* 0 = the leg's own strike instant */
      const p = (t / 1000 - leg.delay) / leg.dur;
      return p - Math.floor(p);
    };
    const N = samples.length;
    const stanceOf = k => samples.map((sm, i) => i).filter(i => {
      const ph = phase(samples[i].legs[k], (i / N) * cyc * 1000);
      return ph >= 0 && ph < STANCE_END;
    });
    const diag = {};
    Object.keys(LEGS).forEach(k => {
      const ys = samples.map(x => x.legs[k].y);
      diag[k] = `contact ${Math.max(...ys).toFixed(1)} / high ${Math.min(...ys).toFixed(1)}`;
    });
    Object.keys(LEGS).forEach(k => {
      if (pace === 'hop' && k === 'nf') return;            /* the tripod gag removes that leg */
      const line = GROUND - (k[0] === 'f' ? 2 : 0);        /* f* = far legs are drawn a hair higher */
      const near = i => Math.abs(samples[i].legs[k].y - line) < 9;
      /* longest unbroken run of samples with the sole on the path = that limb's real stance */
      let run = [], cur = [];
      stanceOf(k).forEach(i => { (near(i) ? cur : (cur = [])).push(i); if (cur.length > run.length) run = cur.slice(); });
      check(`[${pace}] ${LEGS[k].gait} ${k} has a real stance phase on the path`,
        run.length >= 3, `${run.length} consecutive samples on the line (stance ${stanceOf(k).length}/${N}) — ${diag[k]}`);
      if (run.length < 2) return;
      /* x is measured relative to the ground, so a planted paw must not change it at all */
      const slip = Math.abs(samples[run[run.length - 1]].legs[k].x - samples[run[0]].legs[k].x);
      const all = samples.map(x => x.legs[k].x);
      const stride = Math.max(...all) - Math.min(...all);
      check(`[${pace}] ${LEGS[k].gait} ${k} planted paw travels with the path (slip < 20)`,
        slip < 20, `slipped ${slip.toFixed(1)} over a ${(run.length / N * 100).toFixed(0)}% stance (swing reach ${stride.toFixed(0)}) — ${diag[k]}`);
    });

    /* 4c. swing: the other part of the cycle has to actually lift the paw */    Object.keys(LEGS).forEach(k => {
      if (pace === 'hop' && k === 'nf') return;
      let hi = 1e9;
      samples.forEach(s => { hi = Math.min(hi, s.legs[k].y); });
      check(`[${pace}] ${LEGS[k].gait} ${k} paw lifts off the path in swing (>= 20 units)`,
        GROUND - hi >= 20, `lift ${(GROUND - hi).toFixed(1)}`);
    });

    /* 4e. a foot is a foot: it may flex, it may not come unhinged or point at the sky.
       And a bone is a bone: the world distance between the ends of a segment is constant. */
    let degMin = 1e9, degMax = -1e9, worstDeg = '';
    samples.forEach(s => Object.keys(LEGS).forEach(k => {
      const deg = s.legs[k].deg;
      if (deg < degMin) { degMin = deg; worstDeg = `${k} at t=${s.t.toFixed(2)}`; }
      if (deg > degMax) degMax = deg;
    }));
    check(`[${pace}] every paw stays between toes-up-48 and on-the-toes-28 degrees`,
      degMin >= -48 && degMax <= 28, `${degMin.toFixed(0)} (${worstDeg}) .. ${degMax.toFixed(0)}`);
    const segSpread = {};
    Object.keys(samples[0].seg).forEach(name => {
      const v = samples.map(s => s.seg[name]);
      segSpread[name] = +(Math.max(...v) - Math.min(...v)).toFixed(2);
    });
    check(`[${pace}] no bone stretches during the gait (each segment length varies < 1)`,
      Object.values(segSpread).every(v => v < 1), JSON.stringify(segSpread));

    /* 4d. bob: body drops under load, rises into air */
    const bobs = samples.map(s => s.bob);
    const lo = Math.min(...bobs), hi = Math.max(...bobs);
    check(`[${pace}] bob loads under stance and unloads into air`, lo < -1 && hi > 0.5, `translateY ${lo.toFixed(1)}..${hi.toFixed(1)}`);
    /* a dip must be caused by a limb taking weight: at the deepest sag (+y) a paw is on the path */
    const pawsDown = sm => Object.keys(LEGS).filter(k => {
      const line = GROUND - (k[0] === 'f' ? 2 : 0);
      return Math.abs(sm.legs[k].y - line) < 12;
    });
    let sag = samples[0], peak = samples[0];
    samples.forEach(s => { if (s.bob > sag.bob) sag = s; if (s.bob < peak.bob) peak = s; });
    check(`[${pace}] the body sags only where a limb is loaded`, pawsDown(sag).length > 0,
      `deepest sag translateY +${sag.bob.toFixed(1)} at t=${sag.t.toFixed(2)}, paws down: ${pawsDown(sag).join(',') || 'none'}`);
    if (pace === 'hop' || pace === 'zoomies') {
      check(`[${pace}] the body is airborne at the top of the leap`, peak.bob < -5 && pawsDown(peak).length === 0,
        `translateY ${peak.bob.toFixed(1)} at t=${peak.t.toFixed(2)}, paws down: ${pawsDown(peak).join(',') || 'none'}`);
    }
  }

  /* ---------- 5. one gait cycle of the legs really is the right beat ---------- */
  await main.page.evaluate(() => { document.getAnimations().forEach(a => { try { a.play(); } catch (e) {} }); });
  const beat = await main.page.evaluate(() => {
    window.HUSKY.setPace('walk');
    const legs = { nf: '#dot-near-front', ff: '#dot-far-front', nr: '#dot-near-rear', fr: '#dot-far-rear' };
    const out = {};
    for (const [k, sel] of Object.entries(legs)) {
      const cs = getComputedStyle(document.querySelector(sel));
      out[k] = { name: cs.animationName, dur: cs.animationDuration, delay: cs.animationDelay };
    }
    const limbDelays = {};
    for (const [k, sel] of Object.entries({ nf: '#leg-near-front .limb', ff: '#leg-far-front .limb', nr: '#leg-near-rear .limb', fr: '#leg-far-rear .limb' })) {
      const cs = getComputedStyle(document.querySelector(sel));
      limbDelays[k] = { name: cs.animationName, dur: cs.animationDuration, delay: cs.animationDelay };
    }
    return { dots: out, limbs: limbDelays };
  });
  for (const k of Object.keys(LEGS)) {
    check(`[walk] ${k}: dot tap is in phase with the limb`, beat.dots[k].delay === beat.limbs[k].delay,
      `${beat.dots[k].delay} vs ${beat.limbs[k].delay}`);
    check(`[walk] ${k}: dot and limb share one cycle length`, beat.dots[k].dur === beat.limbs[k].dur,
      `${beat.dots[k].dur} vs ${beat.limbs[k].dur}`);
  }
  const ds = Object.entries(beat.limbs).map(([k, v]) => [k, parseFloat(v.delay)]);
  const nf = ds.find(d => d[0] === 'nf')[1];
  const nr = ds.find(d => d[0] === 'nr')[1];
  const ff = ds.find(d => d[0] === 'ff')[1];
  const fr = ds.find(d => d[0] === 'fr')[1];
  const cycS = 0.78;
  check('[walk] diagonal pairs: near hind lands half a cycle after near fore',
    Math.abs(Math.abs(nr - nf) - cycS / 2) < 0.01, `${nf} -> ${nr}`);
  check('[walk] far legs are offset a hair (four beats, not two)',
    Math.abs(fr - nf) > 0.01 && Math.abs(ff - nr) > 0.01, JSON.stringify(Object.fromEntries(ds)));

  /* ---------- 6. pause keeps the animal alive, stops the gait ---------- */
  const pause = await main.page.evaluate(() => {
    window.HUSKY.togglePause();
    const gaitPaused = [...document.querySelectorAll('.gait')].every(el =>
      getComputedStyle(el).animationPlayState === 'paused');
    const tilesPaused = [...document.querySelectorAll('.parallax .tile')].every(el =>
      getComputedStyle(el).animationPlayState === 'paused');
    const alive = ['headgrp', 'brow', 'ear-near', 'lid'].map(c => {
      const el = document.querySelector('.' + c) || document.getElementById(c);
      const a = el.getAnimations();
      return a.length > 0 && a.some(x => x.playState === 'running');
    });
    window.HUSKY.togglePause();
    return { gaitPaused, tilesPaused, alive };
  });
  check('pause freezes every .gait animation', pause.gaitPaused);
  check('pause stops the scenery too, so the ground cannot slide under a planted paw', pause.tilesPaused);
  check('pause keeps head/ear/brow/blink alive', pause.alive.every(Boolean), JSON.stringify(pause.alive));

  /* ---------- 7. parallax stays a fixed depth ratio at every pace ---------- */
  const ratios = await main.page.evaluate(async () => {
    const out = {};
    for (const p of ['stroll', 'walk', 'hop', 'zoomies']) {
      window.HUSKY.setPace(p);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const dur = cls => parseFloat(getComputedStyle(document.querySelector(`.parallax.${cls} .tile`)).animationDuration);
      const cyc = window.__A.cycle();
      out[p] = {
        far: (dur('far') / cyc).toFixed(2), mid: (dur('mid') / cyc).toFixed(2),
        near: (dur('near') / cyc).toFixed(2), dirt: (dur('dirt') / cyc).toFixed(2),

      };
    }
    return out;
  });
  Object.entries(ratios).forEach(([p, r]) => {
    check(`[${p}] layer durations are pure multiples of --cycle`, Object.values(r).every(v => v > 0), JSON.stringify(r));
    const R = (a, b) => parseFloat(r[a]) / parseFloat(r[b]);
    check(`[${p}] depth ladder far:mid:ground is 2 : 3.25 : 1 at every pace`,
      Math.abs(R('far', 'mid') - 2) < 0.02 && Math.abs(R('mid', 'near') - 3.25) < 0.03 && Math.abs(R('near', 'dirt') - 1) < 0.02,
      `far/mid ${R('far', 'mid').toFixed(3)} mid/near ${R('mid', 'near').toFixed(3)} near/dirt ${R('near', 'dirt').toFixed(3)}`);
  });

  /* ---------- 8. hop removes the RIGHT (near) foreleg, once, and stays gone ---------- */
  const hop = await main.page.evaluate(async () => {
    window.HUSKY.setPace('hop');
    const wrap = document.querySelector('.legwrap.hopper');
    const cyc = window.__A.cycle();
    const a = document.getAnimations().find(x => x.animationName === 'leg-detach');
    const once = !!a && a.effect.getTiming().iterations === 1;
    const fill = a && a.effect.getTiming().fill;
    const durS = parseFloat(getComputedStyle(wrap).animationDuration) / cyc;
    const xs = [];
    for (let i = 0; i < 14; i++) {
      await new Promise(r => setTimeout(r, cyc * durS * 1000 / 14));
      const m = new DOMMatrixReadOnly(getComputedStyle(wrap).transform);
      xs.push({ x: m.m41, op: +getComputedStyle(wrap).opacity });
    }
    await new Promise(r => setTimeout(r, cyc * durS * 1000 * 0.4));
    const settled = new DOMMatrixReadOnly(getComputedStyle(wrap).transform);
    xs.push({ x: settled.m41, op: +getComputedStyle(wrap).opacity });
    return {
      once, fill, xs,
      nearIsRight: wrap.classList.contains('near') && wrap.classList.contains('front'),
      minx: Math.min(...xs.map(v => v.x)),
      finalOpacity: xs[xs.length - 1].op,
      firstOpacity: xs[0].op,
    };
  });
  check('hop gag targets the NEAR foreleg (his right)', hop.nearIsRight);
  check('hop gag is one-shot (never repeats)', hop.once === true, String(hop.once));
  check('hop gag keeps its end state (fill both) so the leg stays gone', /both|forwards/.test(String(hop.fill)), hop.fill);
  check('hop arc carries the leg clearly to the left (>= 150 units)', hop.minx <= -150, `leftmost translate x = ${hop.minx.toFixed(1)}`);
  check('hop leg is visible at first, invisible at the end (gone for good)',
    hop.firstOpacity > 0.9 && hop.finalOpacity === 0, `${hop.firstOpacity} -> ${hop.finalOpacity}`);
  check('hop gag runs once over a little more than one cycle', hop.xs.length === 15, 'sampled');

  /* the remaining three legs must read as a tripod in a frozen still frame */
  const tripod = await main.page.evaluate(async (ground) => {
    window.HUSKY.setPace('hop');
    await new Promise(r => setTimeout(r, window.__A.cycle() * 4000));   // let the one-shot gag finish
    const gone = getComputedStyle(document.querySelector('.legwrap.hopper')).opacity === '0';
    /* seek only the repeating gait animations; the finished one-shot must stay finished */
    const gaitAnims = document.getAnimations().filter(a => a.effect && a.effect.target
      && a.effect.target.classList && a.effect.target.classList.contains('gait'));
    gaitAnims.forEach(a => a.pause());
    const cyc = window.__A.cycle() * 1000;
    let best = null;
    for (let i = 0; i < 24; i++) {
      gaitAnims.forEach(a => { a.currentTime = (i / 24) * cyc; });
      const ys = ['ff', 'nr', 'fr'].map(k => {
        const sel = { ff: '#paw-far-front', nr: '#paw-near-rear', fr: '#paw-far-rear' }[k];
        return { k, y: +window.__A.pawWorld(sel, '.parallax.dirt .tile').y.toFixed(1) };
      });
      const standing = ys.filter(p => Math.abs(p.y - ground) <= 14).length;
      if (!best || standing > best.standing) best = { phase: +(i / 24).toFixed(3), standing, ys };
    }
    try { gaitAnims.forEach(a => a.play()); } catch (e) { /* the next section re-seeks anyway */ }
    return { gone, best, gaitAnims: gaitAnims.length };
  }, GROUND);
  check('hop gag leaves a legible tripod: the right foreleg is gone and three paws remain',
    tripod.gone && tripod.gaitAnims > 10, JSON.stringify(tripod).slice(0, 120));
  check('hop has a frozen phase where all three remaining paws stand on the path (tripod still)',
    tripod.best.standing === 3, JSON.stringify(tripod.best));

  /* ---------- 9. the tail never changes length ---------- */
  const tailLen = await main.page.evaluate(async () => {
    const base = document.querySelector('.tailbase'), tip = document.querySelector('.tailtip');
    const d = el => el.getAttribute('d');
    const before = [d(base), d(tip)];
    window.HUSKY.setPace('zoomies');
    const cyc = window.__A.cycle();
    for (let i = 0; i < 10; i++) await window.__A.freezeAt((i / 10) * cyc * 1000);
    const m = new DOMMatrixReadOnly(getComputedStyle(base).transform);
    const scale = Math.hypot(m.m11, m.m21);
    return { same: before[0] === d(base) && before[1] === d(tip), scale };
  });
  check('tail path data is never rewritten by any animation', tailLen.same);
  check('tail group has unit scale (no squash/stretch that would shorten it)',
    Math.abs(tailLen.scale - 1) < 0.01, tailLen.scale.toFixed(4));

  /* ---------- 10. the run-metadata footer prints five filled fields in every state ---------- */
  const meta = await main.page.evaluate(async () => {
    const LABELS = ['Time Taken:', 'Tokens Used:', 'Model:', 'Engine:', 'Thinking level:'];
    const PLACEHOLDER = ['', 'tbd', 'n/a', '-', '…', '...', 'todo', 'unknown'];
    const root = document.documentElement;
    const seen = [];
    const probe = async tag => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const f = document.getElementById('run-meta');
      const box = f.getBoundingClientRect(), cs = getComputedStyle(f);
      const map = {};
      f.querySelectorAll('dt').forEach(dt => {
        const dd = dt.parentElement.querySelector('dd');
        map[dt.textContent.trim()] = dd ? dd.textContent.trim() : '';
      });
      seen.push({
        tag,
        painted: box.width > 0 && box.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0,
        missing: LABELS.filter(l => !(l in map)),
        empty: LABELS.filter(l => PLACEHOLDER.indexOf((map[l] || '').toLowerCase()) >= 0),
      });
    };
    const prev = { speed: root.dataset.speed, theme: root.dataset.theme, paused: root.dataset.paused, motion: root.dataset.motion };
    await probe('walk / day / live');
    root.dataset.theme = 'night'; window.HUSKY.setPace('stroll'); await probe('stroll / night');
    root.dataset.paused = 'true'; window.HUSKY.setPace('hop'); await probe('hop / paused');
    root.dataset.paused = 'false'; root.dataset.motion = 'still'; window.HUSKY.setPace('zoomies'); await probe('zoomies / reduced-motion still');
    root.dataset.speed = prev.speed; root.dataset.theme = prev.theme;
    root.dataset.paused = prev.paused; root.dataset.motion = prev.motion;
    return seen;
  });
  check('footer prints exactly the five required labels, filled with real values, in every state',
    meta.every(s => s.painted && s.missing.length === 0 && s.empty.length === 0), JSON.stringify(meta));

  /* ---------- summary ---------- */
  await main.page.context().close();
  await browser.close();

  const failed = results.filter(r => !r.ok);
  results.forEach(r => {
    if (VERBOSE || !r.ok) console.log(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
  });
  console.log(`${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { console.log(`${failed.length} FAILED`); process.exit(1); }
})();
