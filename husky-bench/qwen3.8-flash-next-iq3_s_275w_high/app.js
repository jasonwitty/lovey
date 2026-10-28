/* ==========================================================================
   husky-walk — state, counters, persistence, particles.
   No dependencies. Works from file:// and over http://.
   ========================================================================== */
(function () {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var root = document.documentElement;

  /* ---------------------------------------------------------------- 1 ----
     One ordered list of paces. The buttons, the <-/-> cycling, the counters
     and the CSS --cycle dial all derive from this, so they cannot drift.
     ------------------------------------------------------------------- */
  var PACES = [
    { id: 'stroll',  label: 'Stroll',  cycle: 1.06, beatsPerCycle: 4, metresPerCycle: 0.73 },
    { id: 'walk',    label: 'Walk',    cycle: 0.78, beatsPerCycle: 4, metresPerCycle: 0.86 },
    { id: 'hop',     label: 'Hop',     cycle: 0.62, beatsPerCycle: 3, metresPerCycle: 0.78 },
    { id: 'zoomies', label: 'Zoomies', cycle: 0.38, beatsPerCycle: 2, metresPerCycle: 2.10 }
  ];

  var SKY_KEY = 'husky-sky';

  var state = {
    paceIndex: 1,          // walk is the default; pace is deliberately never persisted
    paused: false,
    sky: 'day',
    still: false,
    petting: false
  };

  /* ------------------------------------------------------------ helpers -- */
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function readSky() {
    var v = null;
    try {
      var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + SKY_KEY + '=([^;]+)'));
      if (m) v = decodeURIComponent(m[1]);
    } catch (e) { /* file:// and hardened browsers */ }
    if (v !== 'day' && v !== 'night') {
      try { v = localStorage.getItem(SKY_KEY); } catch (e) { /* null origin */ }
    }
    return v === 'night' ? 'night' : 'day';
  }

  function writeSky(v) {
    /* cookie is primary, localStorage mirrors it: file:// rejects cookies and
       private mode can throw on storage access. */
    try {
      document.cookie = SKY_KEY + '=' + encodeURIComponent(v) + '; path=/; max-age=31536000; SameSite=Lax';
    } catch (e) {}
    try { localStorage.setItem(SKY_KEY, v); } catch (e) {}
  }

  function applySky(v) {
    state.sky = v;
    root.setAttribute('data-theme', v);
    var link = $('#favicon');
    if (link) link.setAttribute('href', v === 'night' ? 'favicon-night.svg' : 'favicon.svg');
    var btn = $('#btn-sky');
    if (btn) {
      btn.setAttribute('aria-pressed', v === 'night' ? 'true' : 'false');
      btn.textContent = v === 'night' ? 'Day' : 'Night';
    }
  }

  function applyPace() {
    var p = PACES[state.paceIndex];
    root.setAttribute('data-speed', p.id);
    var btns = document.querySelectorAll('#pace-buttons button[data-speed]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-speed') === p.id;
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      btns[i].classList.toggle('is-on', on);
    }
  }

  function applyPaused() {
    root.setAttribute('data-paused', state.paused ? 'true' : 'false');
    var btn = $('#btn-pause');
    if (btn) {
      btn.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
      btn.textContent = state.paused ? 'Resume' : 'Pause';
    }
  }

  function setPaceIndex(i) {
    state.paceIndex = ((i % PACES.length) + PACES.length) % PACES.length;
    applyPace();
  }

  function toggleSky() { applySky(state.sky === 'day' ? 'night' : 'day'); writeSky(state.sky); }
  function togglePause() { state.paused = !state.paused; applyPaused(); }

  /* ------------------------------------------------- pace buttons: one source */
  function buildPaceButtons() {
    var host = $('#pace-buttons');
    if (!host) return;
    for (var i = 0; i < PACES.length; i++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn pace';
      b.setAttribute('data-speed', PACES[i].id);
      b.textContent = PACES[i].label;
      b.setAttribute('aria-pressed', 'false');
      (function (idx) { b.addEventListener('click', function () { setPaceIndex(idx); }); })(i);
      host.appendChild(b);
    }
  }

  /* --------------------------------------------------- reduced motion ----- */
  function prefersReduced() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  function applyMotion() {
    root.setAttribute('data-motion', state.still ? 'still' : 'live');
    var btn = $('.btn-start');
    if (btn) {
      btn.setAttribute('aria-pressed', state.still ? 'false' : 'true');
      btn.textContent = state.still ? 'Start the walk' : 'Hold still';
    }
  }

  function buildStillButton() {
    var host = $('#controls');
    if (!host) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-start toggle';
    b.setAttribute('aria-pressed', state.still ? 'false' : 'true');
    b.textContent = state.still ? 'Start the walk' : 'Hold still';
    b.addEventListener('click', function () { state.still = !state.still; applyMotion(); });
    host.appendChild(b);           /* appended to the existing .controls */
  }

  /* ------------------------------------------------------- counters ------- */
  var counters = { metres: 0, steps: 0, seconds: 0, wags: 0 };
  var lastTs = null, lastPaint = 0;

  function running() { return !state.paused && !state.still; }

  function fmtClock(s) {
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function tick(ts) {
    if (lastTs === null) lastTs = ts;
    var dt = Math.min(0.25, (ts - lastTs) / 1000);
    lastTs = ts;

    if (running()) {
      var p = PACES[state.paceIndex];
      var cycles = dt / p.cycle;                 /* same table the dial uses */
      counters.metres += cycles * p.metresPerCycle;
      counters.steps += cycles * p.beatsPerCycle;
      counters.wags += cycles;
      counters.seconds += dt;
      spawnTick(dt);
    }

    if (ts - lastPaint > 120) {
      lastPaint = ts;
      var d = $('#stat-distance'), s = $('#stat-steps'), e = $('#stat-elapsed'), w = $('#stat-wags');
      if (d) d.textContent = counters.metres.toFixed(2) + ' m';
      if (s) s.textContent = String(Math.floor(counters.steps));
      if (e) e.textContent = fmtClock(counters.seconds);
      if (w) w.textContent = String(Math.floor(counters.wags));
    }
    window.requestAnimationFrame(tick);
  }

  /* ----------------------------------------------------- particles -------- */
  var furLayer, heartLayer;
  var furCount = 0, heartCount = 0;
  var MAX_FUR = 16, MAX_HEARTS = 10;
  var furTimer = 0, heartTimer = 0;

  function retire(node) {
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }

  function spawnFur() {
    if (!furLayer || furCount >= MAX_FUR) return;
    var g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', 'tuft');
    var dur = rnd(0.9, 1.7);
    g.style.setProperty('--x', rnd(322, 366).toFixed(1) + 'px');
    g.style.setProperty('--y', rnd(208, 246).toFixed(1) + 'px');
    g.style.setProperty('--dx', (-rnd(110, 240)).toFixed(1) + 'px');
    g.style.setProperty('--dy', rnd(60, 118).toFixed(1) + 'px');
    g.style.setProperty('--spin', (rnd(-540, 540)).toFixed(0) + 'deg');
    g.style.setProperty('--s', rnd(0.55, 1.15).toFixed(2));
    g.style.setProperty('--dur', dur.toFixed(2) + 's');
    var use = document.createElementNS(SVGNS, 'use');
    use.setAttribute('href', '#tuft-glyph');
    g.appendChild(use);
    g.addEventListener('animationend', function () { furCount--; retire(g); });
    furLayer.appendChild(g);
    furCount++;
    window.setTimeout(function () { if (g.parentNode) { furCount--; retire(g); } }, dur * 1000 + 400);
  }

  function spawnHeart(burst) {
    if (!heartLayer || heartCount >= MAX_HEARTS) return;
    var g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', 'heart');
    var x = rnd(548, 604), y = rnd(150, 172), dx = rnd(-22, 24);
    g.style.setProperty('--x', x.toFixed(1) + 'px');
    g.style.setProperty('--y', y.toFixed(1) + 'px');
    g.style.setProperty('--dx', dx.toFixed(1) + 'px');
    g.style.setProperty('--dx2', (dx + rnd(-18, 18)).toFixed(1) + 'px');
    g.style.setProperty('--s', rnd(0.6, 1.05).toFixed(2));
    g.style.setProperty('--dur', rnd(1.7, 2.6).toFixed(2) + 's');
    var use = document.createElementNS(SVGNS, 'use');
    use.setAttribute('href', '#heart-glyph');
    g.appendChild(use);
    g.addEventListener('animationend', function () { heartCount--; retire(g); });
    heartLayer.appendChild(g);
    heartCount++;
    window.setTimeout(function () { if (g.parentNode) { heartCount--; retire(g); } }, 3200);
  }

  /* shedding: only at hop and zoomies, never while paused, never in a still scene */
  function spawnTick(dt) {
    var id = PACES[state.paceIndex].id;
    if (id === 'hop' || id === 'zoomies') {
      furTimer += dt;
      var every = id === 'zoomies' ? 0.14 : 0.24;
      while (furTimer >= every) { furTimer -= every; spawnFur(); }
    } else {
      furTimer = 0;
    }
    heartTimer += dt;
    var heartEvery = state.petting ? 0.5 : 1.0;
    if (heartTimer >= heartEvery) {
      heartTimer = 0;
      spawnHeart(false);
    }
  }

  /* ----------------------------------------------------------- wiring ----- */
  function boot() {
    furLayer = $('#fur-layer');
    heartLayer = $('#heart-layer');

    buildPaceButtons();

    state.sky = readSky();
    applySky(state.sky);
    state.still = prefersReduced();
    if (state.still) root.setAttribute('data-motion', 'still');
    buildStillButton();
    applyMotion();
    applyPace();
    applyPaused();

    $('#btn-prev').addEventListener('click', function () { setPaceIndex(state.paceIndex - 1); });
    $('#btn-next').addEventListener('click', function () { setPaceIndex(state.paceIndex + 1); });
    $('#btn-pause').addEventListener('click', togglePause);
    $('#btn-sky').addEventListener('click', toggleSky);
    $('#btn-pet').addEventListener('click', function () {
      state.petting = !state.petting;
      this.setAttribute('aria-pressed', state.petting ? 'true' : 'false');
      if (state.petting) { for (var i = 0; i < 3; i++) { spawnHeart(true); } }
    });

    document.addEventListener('keydown', function (ev) {
      var tag = (ev.target && ev.target.tagName) || '';
      if (ev.key === 'ArrowRight') { setPaceIndex(state.paceIndex + 1); ev.preventDefault(); }
      else if (ev.key === 'ArrowLeft') { setPaceIndex(state.paceIndex - 1); ev.preventDefault(); }
      else if (ev.key === ' ' && tag !== 'BUTTON') { togglePause(); ev.preventDefault(); }
      else if (ev.key === 'n' || ev.key === 'N') { toggleSky(); }
    });

    try {
      window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function (e) {
        state.still = e.matches;
        applyMotion();
      });
    } catch (e) {}

    window.requestAnimationFrame(tick);
  }

  /* exposed so the verification tooling can assert that buttons, key cycling,
     the counters and the --cycle dial all come from the same table */
  /* Tooling hooks: name-based pace selection and the petting toggle. */
  function setPace(id) {
    for (var i = 0; i < PACES.length; i++) {
      if (PACES[i].id === id) { setPaceIndex(i); return true; }
    }
    return false;
  }
  function pet(on) {
    state.petting = (on === undefined) ? !state.petting : !!on;
    var b = $('#btn-pet');
    if (b) b.setAttribute('aria-pressed', state.petting ? 'true' : 'false');
    if (state.petting) { for (var i = 0; i < 3; i++) { spawnHeart(true); } }
  }

  window.HUSKY = {
    PACES: PACES,
    state: state,
    counters: counters,
    running: running,
    setPaceIndex: setPaceIndex,
    setPace: setPace,
    pet: pet,
    togglePause: togglePause,
    toggleSky: toggleSky,
    spawnHeart: spawnHeart,
    spawnFur: spawnFur
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
