/* Shared helpers for the husky-walk verification tools.
   Playwright lives ONLY under tools/ (local node_modules). */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

/* A probe is only as good as its coordinate maths: page pixels are NOT SVG
   user units. Everything here converts through the scene's bounding rect and
   rect.width / 900, and measures getBoundingClientRect (never getScreenCTM,
   which double-counts ancestor rotations under nested CSS transforms). */
const PROBE_INIT = function () {
  window.__h = {
    scene() { return document.getElementById("scene"); },
    scale() { return this.scene().getBoundingClientRect().width / 900; },
    userRect(selOrEl) {
      const el = typeof selOrEl === "string" ? document.querySelector(selOrEl) : selOrEl;
      if (!el) return null;
      const s = this.scene().getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const k = this.scale() || 1;
      return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k };
    },
    center(sel) {
      const r = this.userRect(sel);
      return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : null;
    },
    cssDelayMs(el) {
      const raw = (getComputedStyle(el).animationDelay || "0s").split(",")[0].trim();
      return /ms$/.test(raw) ? parseFloat(raw) : parseFloat(raw) * 1000;
    },
    cssDurationMs(el) {
      const raw = (getComputedStyle(el).animationDuration || "0s").split(",")[0].trim();
      return /ms$/.test(raw) ? parseFloat(raw) : parseFloat(raw) * 1000;
    },
    refDur() {
      // the gait reference duration = --cycle as resolved on a limb chain
      const el = document.querySelector(".leg-lf .leg-swing");
      const d = this.cssDurationMs(el);
      return d > 0 ? d : this.cssDurationMs(this.scene());
    },
    rotDeg(el) {
      const t = getComputedStyle(el).transform;
      if (!t || t === "none") return 0;
      const m = t.match(/matrix\(([^)]+)\)/);
      if (!m) return 0;
      const p = m[1].split(",").map(Number);
      return Math.atan2(p[1], p[0]) * 180 / Math.PI;
    },
    /* Freeze every animation at virtual wall-clock time phase*D.
       Setting currentTime = phase*D is exact for CSS animations: the effect
       local time is (currentTime - delay), so negative per-limb delays keep
       their phase offsets and half-cycle parts (bob at --cycle/2, glides at
       k*--cycle) resolve through the SAME physical instant with no special
       casing. Infinite animations use modulo their own finite duration. */
    freeze(phase) {
      const D = this.refDur();
      const anims = document.getAnimations();
      const saved = anims.map((a) => ({ a, prev: a.playState, ct: a.currentTime }));
      anims.forEach((a) => {
        try {
          if (!a.effect) return;
          const ct = a.effect.getComputedTiming();
          const dur = ct.duration;
          if (typeof dur !== "number" || !isFinite(dur) || dur <= 0) return;
          const single = a.effect.getTiming().iterations === 1;
          let c = phase * D;
          c = single ? Math.max(0, Math.min(c, dur * (ct.iterations || 1))) : (((c % dur) + dur) % dur);
          a.pause();
          a.currentTime = c;
        } catch (e) { /* anim without settable timing */ }
      });
      return saved;
    },
    restore(saved) {
      (saved || []).forEach((s) => {
        try { if (s.prev === "running") s.a.play(); } catch (e) {}
      });
    },
    async nextFrame() {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  };
};

const MIME = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".md": "text/plain",
  ".png": "image/png"
};

function startServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end("nope"); return;
    }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve({ url: "http://127.0.0.1:" + server.address().port + "/", close: () => server.close() }));
  });
}

function fileUrl() { return "file://" + path.join(ROOT, "index.html"); }

function tmpDir(sub) {
  const os = require("os");
  const d = path.join(os.tmpdir(), "husky-" + sub + "-" + Date.now());
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function makeReporter() {
  const fails = [];
  const passes = [];
  return {
    check(name, ok, detail) {
      (ok ? passes : fails).push(name + (detail ? "  (" + detail + ")" : ""));
      console.log((ok ? "  PASS " : "  FAIL ") + name + (detail ? "  [" + detail + "]" : ""));
    },
    summary() {
      console.log("\n==== audit summary ====");
      console.log("passed: " + passes.length + "   failed: " + fails.length);
      fails.forEach((f) => console.log("  FAILED: " + f));
      return fails.length === 0;
    }
  };
}

module.exports = { PROBE_INIT, startServer, fileUrl, tmpDir, makeReporter, ROOT };
