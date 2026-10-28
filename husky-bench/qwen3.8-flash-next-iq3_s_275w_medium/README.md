# husky-walk

A Siberian husky walking through a scrolling park, drawn entirely as **inline SVG** and animated
with CSS custom properties. No frameworks, no build step, no network calls — open `index.html`
straight from `file://` and it runs.

## What you get

Open `index.html` in any modern browser.

- **Four paces** — `stroll`, `walk`, `hop`, `zoomies`. Click the buttons or cycle with **← / →**
  (both derive from one ordered list in `app.js`). Space toggles pause.
- **Pause stops the gait, not the animal**: legs and scroll freeze, but the head still looks
  around, the ear still flicks, and he still blinks.
- **Day / night** themes the whole page (chrome + scene) from a single source of truth,
  `<html data-theme>`. The choice survives reloads (cookie `husky-sky`, mirrored to
  `localStorage` because `file://` rejects cookies), and a synchronous `<head>` script applies it
  **before first paint** — no white flash. The pace is deliberately *not* persisted.
- **Hop** is a tripod gag: his **right foreleg** detaches, arcs backwards, lands once on the path
  behind him and stays there while hop is selected. It is a one-shot; it never repeats.
- **Zoomies** is a gallop, not a fast trot: legs beat in pairs, knees fold in the air, limbs
  straighten at the ground beats, the tail streams out low and the tongue blows back.
- Click him and hearts float up. At hop and zoomies, clumps of undercoat come loose and tumble
  behind him (never while paused, never in a still scene).
- **Reduced motion** (`prefers-reduced-motion: reduce`) renders a correct still frame — paws in
  the path band, the hop's missing leg hidden by CSS — and appends a **Start the walk** opt-in
  button to the controls.

## How the gait works

- One dial per pace, `--cycle` (stroll 1.06s, walk 0.78s, hop 0.62s, zoomies 0.38s). Every limb,
  body bob, head wag, tail, contact shadow and parallax strip derives from it.
- The four parallax strips (hills / trees / bushes / dirt) are each exactly **900 units** wide,
  cloned with `<use>` and translated by one keyframe; their durations are `calc(var(--cycle) * k)`
  so pace changes preserve the depth ratios.
- A foreleg is a chain hinged at the **shoulder** (498,214) → elbow (482,252) → wrist (485,340) →
  paw. Stance uses `linear` timing (a planted foot cannot accelerate) and the limb rotates
  *positively* — in y-down space that means a grounded paw sweeps **backward**. The swing folds
  the elbow ~60° and the limb only straightens in the last percent, so the reach finishes in the
  air.
- The paw itself is a third animated part hinged at the wrist, and each of the four contact-shadow
  dots carries the exact `animation-delay` of its own leg.
- The tail changes reach with **rotation only** — base-to-tip length is identical in every gait.

## Tools (graded too)

All Playwright code lives under `tools/` and writes screenshots to a temp dir; nothing is
committed.

```sh
cd tools
npm install            # installs playwright; needs a Chromium download if none is cached
node audit.js          # ~45 regression guards; exits 0 when "errors: none"
node poses.js          # every gait frozen at phases coupled to --cycle
node responsive.js     # full-page day/night at desktop and 390px
```

`audit.js` asserts: clean `file://` load, running-animation count, grounded-paw drift is
**negative** in every pace (no moonwalk), shoulder pivot pins don't drift, elbow sweep, upper-arm:
forearm taper 21:14.5, blade stays under the topline, near foreleg painted last, white bib
continuous and deep (`isPointInFill`), night keeps `--fur-white: #f4f7fc`, ear painted after
skull+mask, gallop pair-beats 0/−0.1/−0.5/−0.6, tail length invariant across gaits, hop detaches
the *near* (right) foreleg once with `fill: both`, contact-dot delays equal leg delays in every
pace, pause freezes the gait but not head/ear/blink, hearts inside the viewBox, favicon files
fetch and decode (the SVG has explicit `width`/`height`), cookie+localStorage persistence in a
real HTTP context, pace resets to walk on reload, and a second context with
`reducedMotion: 'reduce'` for the still frame, the opt-in button and the CSS-hidden hop leg.

## Layout

```
index.html     the scene: inline SVG, viewBox 0 0 900 460, ground y≈340
styles.css     theming + all animation (the gait engine)
app.js         pace table, counters, persistence, particles, reduced-motion opt-in
favicon*.svg/.ico   day/night icons swapped by JS
tools/         Playwright guards (own package.json, local node_modules)
```

## Run metadata

See the footer at the bottom of the page: time taken, tokens, model, engine, thinking level.
