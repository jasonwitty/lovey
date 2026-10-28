/* husky-walk — state, counters, persistence, particles.
   No dependencies, no build step, works from file://. */
(function () {
  "use strict";

  var doc = document;
  var scene = doc.getElementById("scene");
  var dog = scene.querySelector(".dog");
  var particles = doc.getElementById("particles");
  var controls = doc.getElementById("controls");
  var paceBox = doc.getElementById("pace-buttons");
  var btnPause = doc.getElementById("btn-pause");
  var btnSky = doc.getElementById("btn-sky");

  /* THE pace table. Buttons, arrow-key cycling, counters and stride rate all
     derive from this one ordered list, so they can never drift apart. The
     CSS side reads the same numbers through --cycle. */
  var PACE_ORDER = ["stroll", "walk", "hop", "zoomies"];
  var PACE_TABLE = {
    stroll:  { cycle: 1.06, stepsPerCycle: 4, metersPerStep: 0.55 },
    walk:    { cycle: 0.78, stepsPerCycle: 4, metersPerStep: 0.62 },
    hop:     { cycle: 0.62, stepsPerCycle: 1, metersPerStep: 1.30 },
    zoomies: { cycle: 0.38, stepsPerCycle: 2, metersPerStep: 1.45 }
  };
  var SVGNS = "http://www.w3.org/2000/svg";

  var state = {
    pace: "walk",
    paused: false,
    sky: doc.documentElement.getAttribute("data-theme") === "night" ? "night" : "day"
  };

  function stillMode() {
    // still unless the user explicitly opted in to motion
    return scene.getAttribute("data-motion") !== "on" && prefersReduced();
  }
  function prefersReduced() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function motionOn() { return !stillMode(); }

  function render() {
    scene.setAttribute("data-speed", state.pace);
    scene.setAttribute("data-paused", String(state.paused));
    dog.setAttribute("data-paused", String(state.paused));
    doc.documentElement.setAttribute("data-theme", state.sky);
    scene.classList.toggle("still", stillMode());
    syncButtons();
  }

  /* ------------------------------ buttons ------------------------------ */

  function syncButtons() {
    var btns = paceBox.querySelectorAll("button[data-speed]");
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute("aria-pressed", String(btns[i].getAttribute("data-speed") === state.pace));
    }
    btnPause.setAttribute("aria-pressed", String(state.paused));
    btnPause.textContent = state.paused ? "Resume the walk" : "Pause";
    btnSky.setAttribute("aria-pressed", String(state.sky === "night"));
    btnSky.textContent = state.sky === "night" ? "Make it day" : "Make it night";
  }

  function buildPaceButtons() {
    PACE_ORDER.forEach(function (pace) {
      var b = doc.createElement("button");
      b.type = "button";
      b.className = "ctl pace";
      b.setAttribute("data-speed", pace);
      b.setAttribute("aria-pressed", "false");
      b.textContent = pace;
      b.addEventListener("click", function () { setPace(pace); });
      paceBox.appendChild(b);
    });
  }

  function setPace(pace) {
    if (PACE_ORDER.indexOf(pace) === -1) return;
    state.pace = pace;
    render();
  }

  function cyclePace(dir) {
    var i = PACE_ORDER.indexOf(state.pace);
    i = (i + dir + PACE_ORDER.length) % PACE_ORDER.length;
    setPace(PACE_ORDER[i]);
  }

  /* Re-add the detach one-shot so the leg audibly arcs off when hop is
     re-selected (animations restart when the name is re-assigned; this
     covers re-selecting hop while it is already active). */
  function retrigHopGag() {
    var d = scene.querySelector(".leg-nf .leg-detach");
    if (!d) return;
    d.style.animationName = "none";
    /* force style flush so the restart actually replays */
    void d.getBoundingClientRect();
    d.style.animationName = "";
  }

  paceBox.addEventListener("click", function () {
    if (state.pace === "hop") retrigHopGag();
  });

  doc.addEventListener("keydown", function (e) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "ArrowRight") { cyclePace(1); e.preventDefault(); }
    else if (e.key === "ArrowLeft") { cyclePace(-1); e.preventDefault(); }
    else if (e.key === " ") { if (e.target === doc.body) { togglePause(); e.preventDefault(); } }
  });

  function togglePause() {
    state.paused = !state.paused;
    render();
  }
  btnPause.addEventListener("click", togglePause);

  /* --------------------------- sky + storage ---------------------------- */

  function setSky(sky) {
    state.sky = sky;
    render();
    swapFavicon();
    persist();
  }
  btnSky.addEventListener("click", function () {
    setSky(state.sky === "night" ? "day" : "night");
  });

  function persist() {
    // localStorage is primary: file:// rejects cookies and private modes throw.
    try { localStorage.setItem("husky-sky", state.sky); } catch (e) {}
    try { doc.cookie = "husky-sky=" + state.sky + "; path=/; max-age=31536000; SameSite=Lax"; } catch (e) {}
  }

  function swapFavicon() {
    try {
      var day = doc.getElementById("favicon-day");
      var night = doc.getElementById("favicon-night");
      if (day && night) {
        day.media = state.sky === "night" ? "not all" : "all";
        night.media = state.sky === "night" ? "all" : "not all";
      }
      var link = doc.querySelector("link[rel='icon']");
      if (link) link.href = state.sky === "night" ? "favicon-night.svg" : "favicon.svg";
    } catch (e) {}
  }

  /* ------------------------- reduced motion opt-in ---------------------- */

  var btnStart = null;
  function updateStartButton() {
    if (prefersReduced() && !btnStart) {
      btnStart = doc.createElement("button");
      btnStart.type = "button";
      btnStart.id = "btn-start";
      btnStart.className = "ctl";
      btnStart.textContent = "Start the walk";
      btnStart.setAttribute("aria-pressed", "false");
      btnStart.addEventListener("click", function () {
        var on = scene.getAttribute("data-motion") === "on";
        scene.setAttribute("data-motion", on ? "off" : "on");
        btnStart.setAttribute("aria-pressed", String(!on));
        btnStart.textContent = on ? "Start the walk" : "Stop and stay still";
        render();
      });
      // appended to the EXISTING controls container
      controls.appendChild(btnStart);
    } else if (!prefersReduced() && btnStart) {
      btnStart.remove();
      btnStart = null;
      scene.setAttribute("data-motion", "on");
      render();
    }
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener) {
    window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", updateStartButton);
  }

  /* ------------------------------ counters ------------------------------ */

  var dist = 0, steps = 0, elapsed = 0, partialSteps = 0;
  var elDist = doc.getElementById("stat-dist");
  var elSteps = doc.getElementById("stat-steps");
  var elTime = doc.getElementById("stat-time");
  var elRate = doc.getElementById("stat-rate");
  var lastTick = performance.now();

  function fmtTime(s) {
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  function tick(now) {
    var dt = Math.min(0.5, (now - lastTick) / 1000);
    lastTick = now;
    var p = PACE_TABLE[state.pace];
    var running = motionOn() && !state.paused;
    if (running) {
      elapsed += dt;
      dist += dt * (p.metersPerStep * p.stepsPerCycle / p.cycle);
      partialSteps += dt * (p.stepsPerCycle / p.cycle);
      if (partialSteps >= 1) {
        var whole = Math.floor(partialSteps);
        steps += whole;
        partialSteps -= whole;
      }
    }
    elDist.textContent = dist.toFixed(1) + " m";
    elSteps.textContent = String(steps);
    elTime.textContent = fmtTime(elapsed);
    elRate.textContent = running
      ? (p.stepsPerCycle / p.cycle).toFixed(2) + " /s"
      : "— /s";
    requestAnimationFrame(tick);
  }

  /* ----------------------------- particles ------------------------------ */

  function spawnHeart() {
    if (particles.childElementCount > 26) return;
    var g = doc.createElementNS(SVGNS, "g");
    g.setAttribute("class", "heart-wrap");
    var x = 500 + Math.random() * 110;
    var y = 235 + Math.random() * 40;
    var s = 0.7 + Math.random() * 0.8;
    // spawn so the WHOLE flight (x+26, y-96) stays inside the 900x460 viewBox
    g.style.setProperty("--x", x.toFixed(1) + "px");
    g.style.setProperty("--y", y.toFixed(1) + "px");
    g.style.setProperty("--s", s.toFixed(2));
    var p = doc.createElementNS(SVGNS, "path");
    p.setAttribute("class", "heart");
    p.setAttribute("d", "M0,-4 C-4,-9 -11,-5 -8,1 C-6,5 0,9 0,12 C0,9 6,5 8,1 C11,-5 4,-9 0,-4 Z");
    g.appendChild(p);
    particles.appendChild(g);
    window.setTimeout(function () { g.remove(); }, 1900);
  }

  var MAX_CLUMPS = 14;
  function spawnClump() {
    if (particles.querySelectorAll(".clump").length >= MAX_CLUMPS) return;
    var g = doc.createElementNS(SVGNS, "g");
    g.setAttribute("class", "clump-wrap");
    var x = 340 + Math.random() * 180;              // randomised anchor along the coat
    var y = 190 + Math.random() * 70;
    g.style.setProperty("--x", x.toFixed(1) + "px");
    g.style.setProperty("--y", y.toFixed(1) + "px");
    g.style.setProperty("--fly", (0.9 + Math.random() * 0.9).toFixed(2) + "s");
    var s = 0.6 + Math.random() * 0.9;              // randomised size (via scale in markup)
    var c = doc.createElementNS(SVGNS, "path");
    c.setAttribute("class", "clump");
    c.setAttribute("d", "M0,0 C4,-4 10,-3 12,0 C15,-2 18,1 15,4 C17,7 12,8 9,6 C6,9 1,8 0,5 C-3,7 -6,3 -3,1 C-6,-2 -2,-4 0,0 Z");
    c.setAttribute("transform", "translate(0,0) scale(" + s.toFixed(2) + ")");
    g.appendChild(c);
    particles.appendChild(g);
    window.setTimeout(function () { g.remove(); }, 1900);
  }

  function particleLoop() {
    var running = motionOn() && !state.paused;
    if (running) {
      if (state.pace === "hop" || state.pace === "zoomies") spawnClump();
      if (state.pace === "stroll" && Math.random() < 0.05) spawnHeart();
    }
    window.setTimeout(particleLoop, 220);
  }

  /* Expose a tiny hook the verification tools use to force particles. */
  window.__husky = {
    spawnHeart: spawnHeart,
    spawnClump: spawnClump,
    paceTable: PACE_TABLE,
    paceOrder: PACE_ORDER
  };

  /* ------------------------------- boot --------------------------------- */

  buildPaceButtons();
  // pace is deliberately NOT persisted; the sky is (already applied pre-paint)
  persist(); // mirror the restored value so cookie + storage agree from load 1
  swapFavicon();
  updateStartButton();
  render();
  requestAnimationFrame(function (t) { lastTick = t; requestAnimationFrame(tick); });
  particleLoop();

  // periodic affection
  window.setInterval(function () {
    if (motionOn() && !state.paused && state.pace === "stroll" && Math.random() < 0.35) spawnHeart();
  }, 4000);
})();
