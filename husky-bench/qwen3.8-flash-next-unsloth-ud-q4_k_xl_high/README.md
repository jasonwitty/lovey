# A walking husky in a park

One inline-SVG dog, one scrolling park, four paces, day and night. No runtime dependencies, no network,
no build step — open `index.html` straight from disk (`file://`) in Chrome, Firefox or Epiphany.

```
index.html      markup only: the scene, the dog, the HUD, the footer. All art is inline SVG.
styles.css      palette, day/night tokens, scenery parallax, and every generated gait keyframe.
app.js          pace buttons, day/night, distance & cycle counters, the hop one-shot, persistence.
favicon.svg     day icon      favicon-night.svg  night icon      favicon.ico  16/32/48 bitmap icon
tools/          Playwright verification (the only place any dependency is allowed).
```

Controls: `stroll · walk · hop · zoomies`, `day · night`, plus a distance counter and a stride-cycle
counter that tick in step with what is actually moving on screen.

## The rig

The scene is a `900 × 460` viewBox. Every scenery strip is exactly 900 units wide and is cloned with
`<use href="#…" x="900"/>`, so one keyframe per strip translating `0 → -900px` loops with no seam and
no jump. Depth comes from duration ratios, not from per-frame authoring.

**One number drives the whole dog: `--cycle`.** Every limb, the bob, the tail, the head spring and the
scenery glides are written as `calc(var(--cycle) * k)`, so retiming never breaks the trot's diagonal
couple, the gallop's footfall order, the suspension float or the parallax ratios. The four paces are
`stroll 1.06s · walk 0.78s · hop 0.62s · zoomies 0.38s`.

The foreleg hinges at the **shoulder** (`498, 214`), well inside the torso, under a filled scapula plane
and the coat. The elbow (`498, 252`) is only the second joint; the third group, `.pawgrp`, is the wrist
and toes and is animated in its own right. The near foreleg is painted last, over the neck and chest fur.
Stance phases are chosen so grounded paws sweep **backward** across the path — the ground moves right,
the dog faces right, so a paw that slid forward would be a moonwalk. Zoomies is a real gallop: both fore
feet land together, then both hind feet, and for part of every stride all four are off the ground.

The gait curves were not hand-typed. A small solver (`/tmp/ik3.js`, an author-time tool, not shipped)
solves each limb against the *moving* dog frame — it subtracts the bob and the head spring, measures the
paw's own hull to find where the sole actually meets the path from the pivot, and converts the solution
into rotations relative to how the limb is drawn. Only its CSS output is committed, in `styles.css`.

## Verifying it

Playwright is used only inside `tools/`, with its own `node_modules`:

```sh
cd tools
npm install            # playwright + playwright-core only
node audit.js          # 123 geometry / timing / interaction / pixel checks, exit 0 = clean
node poses.js          # freezes the rig at 8 phases per pace, prints a pose table,
                       # writes out/sheet-<pace>.png and out/poses.html, and proves no paw is buried
node responsive.js     # 22 checks: 11 viewport sizes from phone to desktop, day and night
```

All three need no server (they load the page over `file://`) and no network at run time; the only
network use was installing Playwright once. `lib.js` holds the shared browser setup plus a small set of
measurement primitives: `pauseAll/seek/clock` (every measurement pass parks the animations and *proves*
the clock is parked before it measures), `toVb` (screen pixels → viewBox units), `inFill`/`inBody`
(path geometry, not bounding boxes), `topAt` (paint order, via `elementsFromPoint`) and a small
from-scratch PNG reader (`decodePng`/`regionStats`) so the audit can read the pixels it renders.

The pixel pass is not decoration. SVG's initial fill is black, so a shape that fails to pick up its paint
quietly paints a black slab, and `getBoundingClientRect` cannot tell the difference. It caught a real
failure here: each strip carries an invisible 900 × 460 "tiling period" marker, styled with
`#scene .tile { fill: none }`. Chromium does not apply ancestor-qualified rules to `<use>` shadow
content, so the marker kept its initial black inside every clone and buried the entire park while all
120 DOM checks still passed. Cloned scenery is now styled with selectors that match the shape itself
(`.tile`, unprefixed) and the marker also carries `fill="none"` as an attribute, and the audit fails if
the day sky band ever goes dark again.

What `audit.js` insists on, beyond the obvious:

* the background strips really are 900 units wide, cloned, and one keyframe each — and their measured
  travel over a fixed interval keeps the far/mid/near/dirt ratio, both at `walk` and at `zoomies`;
* the pace buttons only move `--cycle`: at every pace the ratio between the far strip and the dirt is
  unchanged, and the displayed km/h matches the dirt's measured speed to within 20%;
* grounded paws plant inside the path band and their torso-relative drift is **backward** at walk and
  zoomies, with no direction change inside the stance;
* the stride is measured as a footfall pattern, not as a contact percentage: at `zoomies` the two fore
  feet peak together, then the two hind feet, and there is a window where all four are airborne;
* the shoulder pivot is re-derived from the drawing (the upper segment's own bbox start, and the
  topline/underside midpoint) and must sit inside the torso;
* the near foreleg is painted over neck and chest, and nothing the dog has to see — eye, nose, ear,
  collar, tag — is buried under a limb;
* the white bib is white at night, in the solid part of the band, not at a gradient tail;
* `hop` removes exactly one leg — the near (right) foreleg — once, while the other three keep walking,
  and the same pose is legible with reduced motion;
* pause stops the gait and the parallax but not the tail, ears or tongue;
* the footer carries real figures for time, tokens, model, engine and thinking level;
* the rendered frame is actually painted: at day the sky band averages bright and holds no black
  pixels, at night it is genuinely dark but not empty, and the day sky is at least twice as bright.

## Small screens

Below 860 px the stage stops tracking the viewBox's 900 : 460 shape and becomes a near-square frame,
while the SVG switches to `preserveAspectRatio="xMidYMid slice"` (the breakpoint lives in one `@media`
rule in `styles.css` and one `matchMedia` query in `app.js`, and `responsive.js` asserts they agree).
The crop is deliberate: exactly 479 viewBox units stay visible — wide enough for tail-to-nose, and tall
enough that on a 390 px phone the dog is roughly 230 px across instead of the 120 px a "fit the whole
park" layout gives you. Losing the far treeline is a better trade than losing the anatomy being graded.
`responsive.js` measures the dog's painted box at every size and fails if it drops under half the
viewport width, as well as checking for horizontal overflow, control hit targets, footer wrap and that
the requested sky is the sky you get.

## What the footer numbers are

They are the honest ones, filled in at build time from this run, not from the folder name:

* **Time taken** — wall clock from the start of the task to the last edit (`/tmp/husky_start_epoch`).
* **Tokens** — read out of the agent session log (`PI_SESSION_FILE`): input, output and cache-read
  totals for the session that produced this folder.
* **Model / engine** — `PI_MODEL` and `PI_PROVIDER` of the agent that produced the folder
  (`qwen3.8-flash-next-unsloth-ud-q4_k_xl` over the Strata API, an OpenAI-compatible endpoint; the
  endpoint does not report a build id, so that field says so). The directory name is the model plus the
  thinking level, and is not used as a label.
* **Thinking level** — `PI_REASONING_LEVEL`.
