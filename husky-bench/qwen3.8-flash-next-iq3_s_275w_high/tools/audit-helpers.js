/* Page-side measuring helpers shared by audit.js and poses.js.
 * Injected with addScriptTag, so it is plain browser JS, not a module.
 */
window.__A = {
    /* only infinite (gait) animations may be seeked: rewinding a one-shot gag such as
       leg-detach would park it in its fill-backwards keyframe and corrupt the sample */
    async freezeAt(t) {               /* park every animation at one timeline instant */
      document.getAnimations().forEach(a => {
      a.pause();
      try { a.currentTime = (a.effect.getTiming().iterations === Infinity) ? t : 0; } catch (e) {}
    });
      /* a CSSAnimation only resolves into getComputedStyle after a frame is committed */
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    cycle() {
      return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cycle'));
    },
    mat(el) {
      const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      return { x: m.m41, y: m.m42 };
    },
    /* paw sole centre in scene (viewBox) coordinates, relative to the scrolling ground */
    pawWorld(legSel, tileSel) {
      const svg = document.getElementById('scene-svg');
      const paw = document.querySelector(legSel);
      const tile = document.querySelector(tileSel);
      const bb = paw.getBBox();                       /* local, untransformed */
      const local = new DOMPoint(bb.x + bb.width / 2, bb.y + bb.height);
      const toScene = svg.getScreenCTM().inverse().multiply(paw.getScreenCTM());
      const scene = local.matrixTransform(toScene);
      const tileX = new DOMMatrixReadOnly(getComputedStyle(tile).transform).m41;
      return { x: scene.x - tileX, y: scene.y, sceneX: scene.x };
    },
    /* the angle a part really makes with the scene, accumulated through every ancestor.
       For a paw: 0 = toes level with the path, negative = toes lifted back, positive = onto the toes. */
    axisDeg(sel) {
      const svg = document.getElementById('scene-svg');
      const el = document.querySelector(sel);
      const m = svg.getScreenCTM().inverse().multiply(el.getScreenCTM());
      const o = new DOMPoint(0, 0).matrixTransform(m);
      const x = new DOMPoint(1, 0).matrixTransform(m);
      return Math.atan2(x.y - o.y, x.x - o.x) * 180 / Math.PI;
    },
    /* a joint pin in scene coordinates */
    scenePoint(id) {
      const el = document.getElementById(id);
      const svg = document.getElementById('scene-svg');
      const m = svg.getScreenCTM().inverse().multiply(el.getScreenCTM());
      const p = new DOMPoint(+el.getAttribute('cx'), +el.getAttribute('cy')).matrixTransform(m);
      return { x: p.x, y: p.y };
    },
    dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); },
    bobY() {
      const b = document.querySelector('#dog .bob');
      return new DOMMatrixReadOnly(getComputedStyle(b).transform).m42;
    },
  };
