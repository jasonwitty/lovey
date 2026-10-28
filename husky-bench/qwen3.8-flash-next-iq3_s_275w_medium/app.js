/* husky-walk — state, counters, persistence, particle spawning.
   Buttons, ← / → cycling and the counters all derive from ONE ordered
   pace table, so they can never drift apart. */
(function () {
  'use strict';

  var PACE = [
    { id: 'stroll',  cycle: 1.06, strideM: 0.62, footfalls: 4 },
    { id: 'walk',    cycle: 0.78, strideM: 0.85, footfalls: 4 },
    { id: 'hop',     cycle: 0.62, strideM: 1.10, footfalls: 3 },
    { id: 'zoomies', cycle: 0.38, strideM: 1.70, footfalls: 4 }
  ];

  var scene = document.getElementById('scene');
  var controls = document.querySelector('.controls');
  var fx = document.getElementById('fx');
  var svgNS = 'http://www.w3.org/2000/svg';

  var paceIdx = 1;              // walk — pace is deliberately NOT persisted
  var paused = false;
  var happyUntil = 0;

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function stillMode() { return reduced.matches && !document.body.classList.contains('walk-on'); }

  /* ---------- pace: one ordered list drives buttons AND key cycling ---------- */
  function setPace(i) {
    paceIdx = (i + PACE.length) % PACE.length;
    scene.setAttribute('data-speed', PACE[paceIdx].id);
    paceButtons.forEach(function (b, k) { b.setAttribute('aria-pressed', String(k === paceIdx)); });
  }
  var paceButtons = PACE.map(function (p, k) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = p.id;
    b.dataset.speed = p.id;
    b.setAttribute('aria-pressed', String(k === paceIdx));
    b.addEventListener('click', function () { setPace(k); });
    controls.appendChild(b);
    return b;
  });

  var pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.textContent = 'Pause';
  pauseBtn.addEventListener('click', function () {
    paused = !paused;
    scene.setAttribute('data-paused', String(paused));
    pauseBtn.textContent = paused ? 'Walk again' : 'Pause';
    pauseBtn.setAttribute('aria-pressed', String(paused));
  });
  controls.appendChild(pauseBtn);

  var skyBtn = document.createElement('button');
  skyBtn.type = 'button';
  controls.appendChild(skyBtn);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight') { setPace(paceIdx + 1); }
    else if (e.key === 'ArrowLeft') { setPace(paceIdx - 1); }
    else if (e.key === ' ') { pauseBtn.click(); e.preventDefault(); }
  });

  /* ---------- day / night: <html data-theme> is the single source of truth ---- */
  function applySky(v) {
    document.documentElement.setAttribute('data-theme', v);
    skyBtn.textContent = v === 'night' ? 'Day' : 'Night';
    skyBtn.setAttribute('aria-pressed', String(v === 'night'));
    document.getElementById('favicon').setAttribute('href', v === 'night' ? 'favicon-night.svg' : 'favicon.svg');
  }
  function persistSky(v) {
    try { document.cookie = 'husky-sky=' + v + ';path=/;max-age=31536000;SameSite=Lax'; } catch (e) {}
    try { localStorage.setItem('husky-sky', v); } catch (e) {}
  }
  var initial = document.documentElement.getAttribute('data-theme') || 'day';
  applySky(initial);
  persistSky(initial); // mirror cookie -> localStorage even when it came from the cookie
  skyBtn.addEventListener('click', function () {
    var v = document.documentElement.getAttribute('data-theme') === 'night' ? 'day' : 'night';
    applySky(v);
    persistSky(v);
  });

  /* ---------- counters, driven from the same pace table ---------- */
  var elD = document.getElementById('stat-dist');
  var elS = document.getElementById('stat-steps');
  var elT = document.getElementById('stat-time');
  var metres = 0, steps = 0, seconds = 0, last = performance.now();
  setInterval(function () {
    var now = performance.now();
    var dt = (now - last) / 1000;
    last = now;
    if (paused) return;
    var p = PACE[paceIdx];
    seconds += dt;
    metres += dt * (p.strideM / p.cycle);
    steps += dt * (p.footfalls / p.cycle);
    elD.textContent = metres.toFixed(1) + ' m';
    elS.textContent = String(Math.floor(steps));
    var m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
    elT.textContent = m + ':' + (s < 10 ? '0' : '') + s;
  }, 250);

  /* ---------- particles: shed clumps (hop/zoomies only) + hearts ---------- */
  var FUR_CAP = 14;
  function rand(a, b) { return a + Math.random() * (b - a); }
  function spawnFur() {
    if (paused || stillMode()) return;
    var id = PACE[paceIdx].id;
    if (id !== 'hop' && id !== 'zoomies') return;
    var live = fx.querySelectorAll('.furclump').length;
    if (live >= FUR_CAP) return;
    var g = document.createElementNS(svgNS, 'path');
    g.setAttribute('class', 'furclump');
    g.setAttribute('d', 'M0,-4 C4,-7 9,-5 10,-1 C12,2 9,5 5,5 C1,6 -3,3 0,-4 Z M-6,0 C-4,-3 -1,-2 0,1 C1,4 -3,5 -5,3 Z');
    var x = rand(330, 395), y = rand(240, 315);
    g.style.setProperty('--x', x.toFixed(1));
    g.style.setProperty('--y', y.toFixed(1));
    g.style.setProperty('--s', rand(0.7, 1.6).toFixed(2));
    g.style.setProperty('--spin', (Math.random() < 0.5 ? -1 : 1) * Math.round(rand(180, 540)));
    g.style.setProperty('--t', rand(0.9, 1.6).toFixed(2) + 's');
    g.addEventListener('animationend', function () { g.remove(); });
    fx.appendChild(g);
  }
  setInterval(spawnFur, 220);

  function spawnHeart() {
    if (paused || stillMode()) return;
    var g = document.createElementNS(svgNS, 'path');
    g.setAttribute('class', 'heart');
    g.setAttribute('d', 'M0,-5 C-5,-11 -13,-4 -11,2 C-9,8 0,14 0,14 C0,14 9,8 11,2 C13,-4 5,-11 0,-5 Z');
    var x = rand(520, 610), y = rand(150, 220); // with the 52-unit rise, stays in the viewBox
    g.style.setProperty('--x', x.toFixed(1));
    g.style.setProperty('--y', y.toFixed(1));
    g.style.setProperty('--s', rand(0.7, 1.2).toFixed(2));
    g.addEventListener('animationend', function () { g.remove(); });
    fx.appendChild(g);
  }
  document.getElementById('dog').addEventListener('click', function () {
    happyUntil = Date.now() + 4000;
  });
  setInterval(function () {
    if (Date.now() < happyUntil) spawnHeart();
  }, 320);

  /* ---------- reduced motion: still frame + opt-in button appended to
     the EXISTING .controls container ---------- */
  function syncReduced() {
    var existing = controls.querySelector('[data-act="start-walk"]');
    if (reduced.matches && !document.body.classList.contains('walk-on') && !existing) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Start the walk';
      b.dataset.act = 'start-walk';
      b.addEventListener('click', function () {
        document.body.classList.add('walk-on');
        b.remove();
      });
      controls.appendChild(b);
    } else if (!reduced.matches || document.body.classList.contains('walk-on')) {
      if (existing) existing.remove();
    }
  }
  syncReduced();
  if (reduced.addEventListener) reduced.addEventListener('change', syncReduced);
})();
