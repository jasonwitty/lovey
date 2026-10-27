/* husky-walk — state, counters and particles. No libraries, no network, works from file://.
   Every number the UI shows about tempo comes from PACES below, which is the same table
   that writes --cycle, so the counters can never drift out of step with the animation. */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var root = document.documentElement;
  var scene = document.getElementById('scene');
  var fx = document.getElementById('fx');

  /* ---- ONE ordered list: the buttons and the arrow keys both derive from it ---- */
  var PACE_ORDER = ['stroll', 'walk', 'hop', 'zoomies'];

  /* cycle  = seconds per full limb cycle (written to --cycle, the one dial)
     paces  = footfalls (fore strikes) per cycle; a gallop cycle is one stride, not two
     label  = button text                                                       */
  var PACES = {
    stroll: { cycle: 1.06, paces: 2, label: 'Stroll' },
    walk: { cycle: 0.78, paces: 2, label: 'Walk' },
    hop: { cycle: 0.62, paces: 2, label: 'Hop' },
    zoomies: { cycle: 0.38, paces: 1, label: 'Zoomies' }
  };

  /* The dirt strip repeats every 900 units, so what the eye reads as ground speed is
     900 / (cycle * GLIDE_DIRT_K) units per second. Counters use that same number. */
  var GLIDE_DIRT_K = 5.4;
  var STRIP = 900;
  var U_TO_M = 0.60 / 149;   /* withers (y 192) to path (y 341) = 149u = 60 cm */

  var HEART_D = 'M 0 6 C -9 -1 -7 -9 -2.6 -9 C -0.8 -9 0 -7.6 0 -6.6 C 0 -7.6 0.8 -9 2.6 -9 C 7 -9 9 -1 0 6 Z';
  var TUFT_D = 'M -7 0 C -5 -4.4 -1 -5.2 1 -3 C 3.4 -6.4 7.4 -5 7.2 -1 C 7 3 3 5.2 0 4 C -3 6.2 -7 4.2 -7 0 Z';

  var SKY_KEY = 'husky-sky';
  var MAX_FX = 16;
  var MAX_HEARTS = 6;
  var MAX_SHED = 14;

  var state = {
    pace: 'walk',
    paused: false,
    sky: root.getAttribute('data-theme') === 'night' ? 'night' : 'day',
    distance: 0,
    steps: 0,
    elapsed: 0,
    tufts: 0,
    happyUntil: 0,
    frozen: false,
    last: 0,
    nextShed: 0,
    nextHeart: 0
  };

  /* tools may read the table the UI actually uses */
  /* Exposed so tools/audit.js and tools/poses.js drive the same code path a click does,
     instead of poking the DOM behind the app's back. */
  window.HUSKY = {
    PACE_ORDER: PACE_ORDER, PACES: PACES, GLIDE_DIRT_K: GLIDE_DIRT_K, U_TO_M: U_TO_M, state: state,
    setPace: setPace, setPaused: setPaused, setSky: writeSky,
    /* measurement hook: stops the rAF loop from spawning particles and moving counters,
       so a checker never measures while the DOM is changing underneath it */
    setFrozen: function (v) { state.frozen = !!v; }
  };

  /* ------------------------------ persistence ------------------------------ */
  function writeSky(v) {
    state.sky = v;
    root.setAttribute('data-theme', v);
    try { document.cookie = SKY_KEY + '=' + v + ';path=/;max-age=31536000;samesite=lax'; } catch (e) {}
    try { localStorage.setItem(SKY_KEY, v); } catch (e) {}
    var fav = document.getElementById('favicon');
    if (fav) fav.setAttribute('href', v === 'night' ? 'favicon-night.svg' : 'favicon.svg');
    var b = document.getElementById('btn-sky');
    if (b) {
      b.setAttribute('aria-pressed', v === 'night' ? 'true' : 'false');
      b.textContent = v === 'night' ? 'Day' : 'Night';
    }
  }

  /* ------------------------------ particles ------------------------------ */
  function fxCount(cls) { return fx.querySelectorAll(cls).length; }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function spawn(d, cls, life, props) {
    if (fxCount('.heart, .shed') >= MAX_FX) return null;
    var el = document.createElementNS(SVG_NS, 'path');
    el.setAttribute('d', d);
    el.setAttribute('class', cls);
    for (var k in props) el.style.setProperty(k, props[k]);
    el.style.animationDuration = life + 'ms';
    el.addEventListener('animationend', function () { if (el.parentNode) el.parentNode.removeChild(el); });
    fx.appendChild(el);
    return el;
  }

  /* hearts: stay inside the viewBox (x 430..600 + dx +8.5*1.2, y >= 150 - rise 55 - 11) */
  function spawnHeart() {
    var x = rnd(430, 600), y = rnd(150, 240);
    var el = spawn(HEART_D, 'heart', rnd(1500, 2300), {
      '--x': x.toFixed(1), '--y': y.toFixed(1),
      '--dx': rnd(-24, 34).toFixed(1), '--rise': rnd(30, 55).toFixed(1),
      '--s': rnd(0.7, 1.2).toFixed(2)
    });
    return el;
  }

  /* shed undercoat: only while shedding paces run, and never while paused */
  function spawnTuft() {
    var x = rnd(330, 575), y = rnd(185, 300);
    var dy = rnd(26, 66);
    if (y + dy > 340) dy = Math.max(8, 340 - y);
    var el = spawn(TUFT_D, 'shed', rnd(900, 1700), {
      '--x': x.toFixed(1), '--y': y.toFixed(1),
      '--dx': rnd(-95, -38).toFixed(1), '--dy': dy.toFixed(1),
      '--rot': rnd(-240, 240).toFixed(0), '--s': rnd(0.7, 1.3).toFixed(2)
    });
    if (el) state.tufts += 1;
    return el;
  }

  function sheddingPace() { return state.pace === 'hop' || state.pace === 'zoomies'; }

  function pet() {
    state.happyUntil = performance.now() + 2600;
    scene.classList.add('happy');
    for (var i = 0; i < 3; i++) spawnHeart();
  }

  /* ------------------------------ pace / state ------------------------------ */
  function applyCycle() {
    var t = PACES[state.pace];
    scene.style.setProperty('--cycle', t.cycle + 's');   /* same value the sheet declares */
    scene.setAttribute('data-speed', state.pace);
    var buttons = document.querySelectorAll('.pace');
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute('data-pace') === state.pace;
      buttons[i].classList.toggle('is-on', on);
      buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  /* Framing. Wide screens see the whole 900 x 460 strip; narrow ones cover a taller box and
     crop the empty park at the edges (the matching media query is in styles.css). Both halves
     of that switch have to agree, so the breakpoint is written once, here. */
  var NARROW = '(max-width: 860px)';
  var narrowMQ = window.matchMedia(NARROW);   /* not `frame`: that name is the rAF loop below */
  function fitStage() {
    scene.setAttribute('preserveAspectRatio', narrowMQ.matches ? 'xMidYMid slice' : 'xMidYMid meet');
  }
  if (narrowMQ.addEventListener) { narrowMQ.addEventListener('change', fitStage); }
  else if (narrowMQ.addListener) { narrowMQ.addListener(fitStage); }
  window.addEventListener('resize', fitStage);
  fitStage();

  function setPace(p) {
    if (!PACES[p]) return;
    state.pace = p;
    applyCycle();
    /* the gag and the shedding both start at once, so they are visible immediately */
    if (sheddingPace() && !state.paused && !still()) spawnTuft();
  }

  function step(dir) {
    var i = PACE_ORDER.indexOf(state.pace);
    setPace(PACE_ORDER[(i + dir + PACE_ORDER.length) % PACE_ORDER.length]);
  }

  function setPaused(v) {
    state.paused = v;
    scene.setAttribute('data-paused', v ? 'true' : 'false');
    var b = document.getElementById('btn-pause');
    b.setAttribute('aria-pressed', v ? 'true' : 'false');
    b.textContent = v ? 'Resume' : 'Pause';
    if (v) spawnHeart(); else state.nextHeart = 0;
  }

  /* ------------------------------ reduced motion ------------------------------ */
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function still() { return root.getAttribute('data-motion') === 'still'; }
  function syncMotion() {
    var b = document.getElementById('btn-still');
    if (still()) {
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.id = 'btn-still';
        b.className = 'btn';
        b.textContent = 'Start the walk';
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', function () {
          root.setAttribute('data-motion', 'auto');
          syncMotion();
        });
        document.getElementById('controls').appendChild(b);
      }
    } else if (b) {
      b.parentNode.removeChild(b);
    }
  }
  if (mq) {
    var onMQ = function (e) { root.setAttribute('data-motion', e.matches ? 'still' : 'auto'); syncMotion(); };
    if (mq.addEventListener) mq.addEventListener('change', onMQ);
    else if (mq.addListener) mq.addListener(onMQ);
  }

  /* ------------------------------ controls ------------------------------ */
  function buildPaces() {
    var host = document.getElementById('paces');
    PACE_ORDER.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pace';
      b.textContent = PACES[p].label;
      b.setAttribute('data-pace', p);
      b.addEventListener('click', function () { setPace(p); });
      host.appendChild(b);
    });
  }

  document.getElementById('btn-pause').addEventListener('click', function () { setPaused(!state.paused); });
  document.getElementById('btn-sky').addEventListener('click', function () {
    writeSky(state.sky === 'night' ? 'day' : 'night');
  });
  scene.addEventListener('click', pet);
  scene.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); pet(); }
  });
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (e.key === 'ArrowRight') { step(1); }
    else if (e.key === 'ArrowLeft') { step(-1); }
    else if (e.key === ' ' || e.code === 'Space') {
      if (tag === 'BUTTON' || tag === 'A') return;   /* let the button take its own space */
      e.preventDefault();
      setPaused(!state.paused);
    } else if (e.key === 'n' || e.key === 'N') { writeSky(state.sky === 'night' ? 'day' : 'night'); }
  });

  /* ------------------------------ counters ------------------------------ */
  var el = {
    dist: document.getElementById('stat-dist'),
    steps: document.getElementById('stat-steps'),
    time: document.getElementById('stat-time'),
    tuft: document.getElementById('stat-tuft')
  };
  var shown = {};
  function put(node, key, text) {
    if (shown[key] !== text) { node.textContent = text; shown[key] = text; }
  }

  function frame(now) {
    if (!state.last) state.last = now;
    var dt = Math.min(0.1, (now - state.last) / 1000);
    state.last = now;
    if (state.frozen) { requestAnimationFrame(frame); return; }
    if (now > state.happyUntil) scene.classList.remove('happy');   /* tongue goes back in */

    if (!state.paused && !still()) {
      var t = PACES[state.pace];
      var uPerSec = STRIP / (t.cycle * GLIDE_DIRT_K);
      state.distance += uPerSec * U_TO_M * dt;
      state.steps += (t.paces / t.cycle) * dt;
      state.elapsed += dt;

      if (sheddingPace() && now > state.nextShed) {
        spawnTuft();
        state.nextShed = now + rnd(0.55, 1.5) * t.cycle * 1000;
      }
    }
    if (state.paused && now > state.nextHeart) {
      if (fxCount('.heart') < MAX_HEARTS) spawnHeart();
      state.nextHeart = now + 2400;
    }
    if (!state.paused && now < state.happyUntil && fxCount('.heart') < 3 && Math.random() < 0.08) spawnHeart();

    put(el.dist, 'd', state.distance.toFixed(2) + ' m');
    put(el.steps, 's', String(Math.floor(state.steps)));
    put(el.time, 't', state.elapsed.toFixed(1) + ' s');
    put(el.tuft, 'f', String(state.tufts));
    requestAnimationFrame(frame);
  }

  /* ------------------------------ boot ------------------------------ */
  buildPaces();
  writeSky(state.sky);
  applyCycle();
  syncMotion();
  requestAnimationFrame(frame);
})();
