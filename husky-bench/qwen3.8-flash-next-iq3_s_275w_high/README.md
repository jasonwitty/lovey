# husky-walk

One husky, one path, four paces. Everything you see is inline SVG and CSS: no frameworks,
no build step, no fonts, no network calls. The page is meant to be opened straight from disk.

```
open index.html            # or: file:///…/qwen3.8-flash-next-iq3_s_275w/index.html
```

Playwright is used **only** by the verification scripts under `tools/`; the page itself never
loads anything except its own three files and three favicons.

## Controls

| Control | Effect |
| --- | --- |
| Stroll / Walk / Hop / Zoomies | pace buttons (radio group) |
| `←` `→` | previous / next pace |
| Pause (or `space`) | freezes the gait *and* the scrolling scenery; the dog keeps breathing, blinking and looking around |
| Night (or `n`) | day ⇄ night sky, lamp glow, favicon swap |
| Pet him | hearts, plus more fur tufts |

The run metadata footer (time, tokens, model, engine, thinking level) is part of the page.

## The four paces

One CSS custom property, `--cycle`, is the only dial. It drives the legs, the body bob, the
tail, the contact shadow and all four parallax layers, so every pace is *the same scene*
running faster or slower — the parallax durations are pure multiples of `--cycle`.

| Pace | `--cycle` | footfalls / cycle | metres / cycle | gait used |
| --- | --- | --- | --- | --- |
| Stroll | 1.06 s | 4 | 0.73 | four-beat walk, wide swings |
| Walk | 0.78 s | 4 | 0.86 | four-beat walk (default) |
| Hop | 0.62 s | 3 | 0.78 | three-beat with a suspension phase |
| Zoomies | 0.38 s | 2 | 2.10 | gallop: load – air – load – air |

Distance, steps and tail wags in the stats strip are derived from the same table the CSS
dial uses (`PACES` in `app.js`), so the numbers cannot drift away from the animation.

## Scene and rig

* `#scene-svg` is fixed at `viewBox="0 0 900 460"`. Four scenery strips (`#strip-far`,
  `#strip-mid`, `#strip-near`, `#strip-dirt`) are each one 900-unit tile, cloned with
  `<use href="#strip…" x="900">`, and moved by exactly one keyframe per layer
  (`translateX(0 → -900px)`). Full-width bands run to `x=903` so neighbouring tiles overlap
  and the antialiased seam between them disappears.
* Depth ladder: far hills → mid trees → path band + near trunks/bushes → dirt flecks. Every
  layer's glide duration is a pure multiple of `--cycle`, and the ratio is fixed at every
  pace: far takes 2× the mid layer's duration, mid 3.25× the near layer's, and the dirt
  layer matches the near layer. The ground multiplier is then tuned per pace so a planted paw
  travels with the path instead of skating over it.
* Each leg is a chain of three hinge rotations about fixed joints (shoulder/elbow/wrist, or
  hip/stifle/hock), plus a paw rotation that is computed in world space
  (`foot target − limb − shank`) so the foot stays flat on the path in stance and tucks
  under the body in swing. Chains are drawn near full extension, so no rotation can
  lengthen a limb and push a paw through the ground.
* The white bib is one continuous marking: the belly band (`#bib-belly`) runs up the chest and
  meets the throat band (`#bib-throat`), which is painted *after* the neck fill so the neck can
  never cover it. It keeps the same white in the night theme.
* Paint order is the depth cue: far legs → torso → near legs → head → near foreleg last, so
  the near foreleg overlaps the neck and chest. The contact shadow and the four paw contact
  dots live *outside* `#dog` so they never inherit the bob.
* Secondary motion: body bob (two soft dips when walking, load–air–air when galloping),
  tail base + tip (rotation only — its length never changes), ear flick, blink, brow lift at
  zoomies, breath, ID-tag swing, fur-blade sway, fur tufts while running, hearts on petting.
* The paw soles land inside the contract band `y = 336…344`; the two far paws sit ~3 units
  higher than the near ones as a depth cue.
* At **Hop** the near (right) foreleg performs a one-shot gag: it detaches, arcs back and
  lands behind, leaving a three-paw tripod. It is a separate one-shot animation on the leg
  wrapper, so it never fights the gait keyframes on the inner leg group.

## Day / night, persistence, reduced motion

* Theme is decided in a synchronous `<head>` script before first paint (no white flash on a
  night reload), mirrored into `document.cookie` (`husky-sky`) and `localStorage`, both in
  `try/catch` because `file://` rejects cookies. The favicon swaps between `favicon.svg` and
  `favicon-night.svg`; `favicon.ico` is the fallback for browsers that ignore SVG icons.
* Pace and counters are deliberately *not* persisted — a reload always starts at a walk.
* `prefers-reduced-motion: reduce` (checked before paint and on change) sets
  `data-motion="still"`: every gait/parallax animation is off, the dog is shown as a static
  walking pose on the path, and a *Start the walk* button appears for people who want motion
  anyway.

## Verification tooling

Playwright lives inside `tools/` only, so the deliverable stays dependency-free.

```sh
cd tools
npm install                 # once, needs network for Playwright itself
npx playwright install chromium
npm run check               # audit + poses + responsive
```

Individual runs:

| Command | What it does |
| --- | --- |
| `node audit.js` | **134 checks** against the live page: page health and the offline contract (no network requests, no console errors), the `0 0 900 460` viewBox and 900-unit tiles, joint pins, paint order and the continuous white bib, per-pace rig integrity measured on a frozen timeline (bone lengths vary < 1 unit, planted paws travel with the path — slip < 20 units — soles stay in the band, paws clear 20 units in swing, paw rotations stay in −48°…+28°), the four-beat order of footfalls, pause semantics (gait *and* scenery stop, head/ear/brow/blink keep running), the fixed parallax depth ratio, the hop tripod (gag is one-shot, targets the near foreleg, stays gone, and a frozen phase exists where all three remaining paws stand on the path), that the tail group never scales, and that the run-metadata footer paints all five filled fields in every state |
| `node audit.js --verbose` | prints every measurement, not only the failures |
| `node poses.js` | writes 21 stills to `tools/out/`: strike / mid-stance / toe-off / swing for each pace, the hop tripod after its gag has finished, and a full scene per pace — plus `contact-sheet.png` with all 21 in one image. Every animation is seeked to the same millisecond, so the frames are reproducible |
| `node responsive.js` | **130 checks** at 390×844, 834×1112 and 1440×900 in day and night, plus the reduced-motion still at both ends: no horizontal overflow, scene keeps its aspect ratio, footer reachable, tap targets ≥ 36 CSS px, theme + favicon consistency, live counters, no console/network errors |
| both | screenshots land in `tools/out/` and `tools/out/responsive/` |

Current results: `audit.js` 134/134, `poses.js` 21 frames + contact sheet, `responsive.js` 130/130.
The `tools/out/` images are regenerable evidence, not scene assets — nothing in the page
references a raster image except `favicon.ico`.

## Files

```
index.html      scene markup, rig, synchronous theme/motion boot script, stats, controls, metadata
styles.css      day/night themes, the --cycle pace table, gait + gallop + secondary keyframes
app.js          pace table, state machine, rAF counters, particles, keyboard, window.HUSKY hooks
favicon.svg     day husky head          favicon-night.svg  night husky head
favicon.ico     32×32 32-bit ICO fallback for browsers that ignore SVG favicons
PLAN.md         the brief this folder implements
tools/          audit.js, audit-helpers.js, poses.js, responsive.js, package.json, out/
```

## Honest run log

* Wall clock, run start to the final verification pass: **1h 32m 46s** (00:02:56 → 01:35:42 local).
* Tokens for the session: **1,289,226** prompt + completion (835,983 in, 453,243 out);
  25,490,673 counting cache reads.
* Model `qwen3.8-flash-next-iq3_s`, served through the Strata gateway to a
  llama.cpp-compatible server on the guest (server version unreported), thinking level `high`.
* Verification runs recorded in the session log: **55**, of which **21 failed**. The first clean
  audit came at run **13**, so 12 runs found something before anything was clean — and the check
  count grew from 106 to 134 along the way.
* What the failing runs caught, in order: legs drawn at a bent pose so rotation lengthened them and
  sank paws through the path; mirrored hind anatomy (sickle hock, wrong direction); planted paws
  sliding against the path because the parallax multipliers did not match the cycle; paws rotating
  ~86° out of anatomical range mid-swing; a tail that scaled instead of rotating; the hop gag being
  seeked into sampled frames; the contact shadow and paw dots bobbing with the body because they
  were inside `#dog`.
* Everything after the first clean audit was still found by eye in screenshots, not by an assertion:
  the near foreleg's paint order, the bib being cut into pieces, and the lamp's night pool. Each one
  became a new check rather than a one-off fix, which is why the last screenshots and the last
  assertions agree.
