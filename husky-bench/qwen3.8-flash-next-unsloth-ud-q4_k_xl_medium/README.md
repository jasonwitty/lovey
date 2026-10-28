# husky-walk

One animated Siberian husky trotting through an endlessly scrolling park — a single
static web page, no dependencies, no build step.

## Running it

Open `index.html` directly (`file://` works) or serve the folder with any static
server. Everything is inline SVG + CSS + vanilla JS; the only image files are the
three favicons.

## Controls

| Control | What it does |
|---|---|
| **stroll / walk / hop / zoomies** | the four paces, in order. `←` / `→` cycle the same list. |
| **Pause** | stops the gait but not the animal — the head still looks around and the ear still flicks. |
| **Make it night / day** | themes the entire page (chrome *and* scene). Remembered across reloads via `localStorage` + a `husky-sky` cookie mirror; the choice is applied before first paint, so night never flashes white. The belly stays high-value white at night. The **pace is deliberately not persisted**. |
| `prefers-reduced-motion` | the scene renders as a correct still frame and a **Start the walk** button appears so motion is opt-in. |

## The paces

- **stroll / walk** — a proper four-beat walk; diagonal pairs half a cycle apart,
  the far pair nudged 4 % off to break mechanical lockstep. Grounded paws sweep
  *backward* along the scrolling path (the dog walks forward, he does not moonwalk).
- **hop** — a tripod gag: his **right foreleg** detaches once, arcs backward, lands
  once on the path behind him and stays gone while hop is selected. The remaining
  three limbs beat together while the whole dog springs.
- **zoomies** — a gallop, not a fast trot: legs beat in pairs, knees fold in the air,
  limbs straighten at the ground beats, the tail streams out low and the tongue
  blows back. Undercoat clumps shed at hop and zoomies only.

One CSS dial per gait, `--cycle`; every limb, bob, wag, shadow and parallax layer
derives from it, so the depth ratio between layers survives any pace change.

## Verifying

Headless-Chromium tooling lives in `tools/` (Playwright, installed locally there —
the page itself has zero runtime dependencies):

```sh
cd tools
npm install
node audit.js        # regression guards: gait direction, pivots, delays, bib, theme…
node poses.js        # frozen-phase screenshots of every gait (times follow --cycle)
node responsive.js   # full-page screenshots, day and night, desktop and ~390px
```

Screenshots are written to a temp directory and never committed.
