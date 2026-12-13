# Tideline

A web-based human experimental data collection system for measuring finger
error behavior, presented as a rhythm-game-like catching game: neutral
bands fall at constant speed toward a target line and morph into colored
target objects at a reaction-time-controlled reveal moment; the participant
presses the matching key inside a timing window as the object crosses the
line. Because every trial looks identical until its reveal, there is no
early cue that a trial is 'impossible' — spontaneous finger selection is
exactly what gets measured. Every trial is
pregenerated, counterbalanced, and exported as CSV. Pressing the *exact*
right number of keys matters: missed objects and excess presses cost
points.

## Quick start

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (vitest)
npm run build      # type-check + static bundle in dist/
```

The build output in `dist/` is a plain static site — deploy it on any static
host. If your host allows custom headers, add
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` to get finer
`performance.now()` resolution (the dev server already sets these).

## Playing / collecting data

1. The lobby shows a persistent random participant ID (Crockford base32) and
   an optional nickname field.
2. Pick hands (left/right/both), fingers per hand (3/4/5), objects per drop
   (1 = single, 2–3 = chords, always within one hand), speed
   (slow/fast/extreme — how often objects fall), and difficulty. The
   READY button shows the projected run as `drops× [duration]`, e.g.
   `100× [1m 40s]`. The top-right HUD is always visible: outside a run it
   shows the cumulative score of every run kept in this browser and `0/N`.
3. **Ready → press all keys below to start**: every bound key must be pressed once; in
   chord modes, also hold several keys together — if some don't light up,
   the keyboard is dropping chord presses (see *Keyboard rollover* below).
4. A countdown synced to the falling rhythm starts the run. During gameplay
   the key hints disappear and the finger indicators become crosshairs on
   the target line; they pulse while the capture window is open.
5. After the last drop, results are stored in `localStorage` and shown on
   the completion screen — **CSV export is manual** (the *save csv* button
   there, or later from the lobby's *past runs* list). Nothing downloads
   automatically.
6. The completion screen (`drops × presses`, score) shows *press all keys below to
   start* at the top: pressing every key again immediately starts another
   run with the same settings (endless continuation); every run is kept
   separately in past runs.

Default keys (physical positions, so non-QWERTY layouts use the same
fingers):

| hand  | little | ring | middle | index | thumb |
| ----- | ------ | ---- | ------ | ----- | ----- |
| left  | Q      | W    | E      | R     | V     |
| right | P      | O    | I      | U     | N     |

In single-hand modes the **spacebar also presses the played thumb**, as
well as its own key (V/N); in ten-finger mode only V/N do. The desktop
menu's **controls** section shows a drawn keyboard: each finger's key in
its colour, Space dashed when it's the extra thumb key, and keys the
selected mode doesn't play dimmed. Click a coloured key, then press or
click its new key (a key already in use swaps; Escape and \` can't be
bound); *reset to default* restores the table above. Bindings are stored
per browser in `localStorage`. The CSV is finger-based, so bindings don't
change the data; the run record in `localStorage` keeps the bindings used.
3-finger mode uses index/middle/ring (W-E-R / U-I-O); 4-finger uses the
non-thumb four (Q-W-E-R / U-I-O-P). Mobile devices get a touch demo
(3/4/5-finger, 4 by default, chords capped at 2; 5-finger puts the thumb on
a full-width button beneath the four fingers); it demos the mechanics but is
not intended for serious collection.

Audio is fully synthesized. **Effects** (a low pulse at each line crossing
and per-outcome score sounds; 50% by default; moving its slider auditions a random score sound) and **music** (a demo loop
whose beat lands on every band crossing — sparse and dark in the menu,
fuller in-game; muted by default) have their own
sliders in the menu, stored per browser. `audio.masterVolume` in the config
scales both; set it to 0 for silent collection.

A run also ends by itself ("out of points", saved as aborted) once its
score reaches `run.failScore` (default −10), unless **no surrender** is
turned on in the menu — then every run plays to the last drop. Escape aborts a run at any time and returns to the lobby. Switching away
from the tab (or any freeze longer than ~0.6 s) also aborts: frozen frames
are scientifically void, so the partial data is saved with an `aborted`
flag instead of pausing. Append `?ignore-hidden` to the URL to disable the
tab-switch abort during development.

Press `` ` `` (backquote) for a timing debug overlay (cycle, ms to peak,
last press offset, frame deltas).

## Configuration

All experiment parameters live in [public/game-config.json](public/game-config.json)
(JSON with `//` comments allowed) and can be edited on the deployed server
without rebuilding. See [docs/config-reference.md](docs/config-reference.md)
for every field. Highlights:

- `speeds` — named periods between objects (slow/fast/extreme = 1500/1000/500 ms)
- `timing.captureWindowMs` — total window width, centered on the moment the
  band crosses the target line
- `difficulties.*.reactionTimesMs` — the reaction-time conditions; values
  near or below simple-RT floor (~250 ms) are intentionally impossible and
  probe finger-selection errors under time pressure
- `run.targetTrialCount` / `trialCountBounds` — the schedule picks the
  smallest fully counterbalanced trial count ≥ target inside the bounds

## Trial generation

Each run is pregenerated: every (target × reaction-time) condition occurs
exactly the same number of times, and trial order is built as a random
Eulerian circuit over the target transition graph so that **first-order
transitions between targets — including immediate repeats — are as close to
uniform as integer counts allow**. Chord modes with more transition types
than trials fall back to a maximally flat subset that always includes at
least one immediate repeat. The RNG seed is stored in the run record for
reproducibility.

## Data dictionary (CSV)

One row per **target object** (chord trials produce 2–3 rows with the same
trial number), plus one row per **excess press** (`target_finger` = `x`),
so a spammed trial can have more rows than its chord size. Filter
`target_finger != 'x'` for the per-object view. The points column sums to
the run score. Filename:
`bm_<id>[_<nickname>]_<hands><fingers>f<objects>o_<difficulty>_<speed>[_ns]_<timestamp>[_aborted].csv`
(`ns` = no-surrender run)

| column           | meaning                                                                   |
| ---------------- | ------------------------------------------------------------------------- |
| `trial`          | 1-based trial (drop) number                                                |
| `target_finger`  | `t`/`i`/`m`/`r`/`l` (thumb…little), or `x` for an excess-press row         |
| `target_hand`    | `l`/`r`, or `x` for an excess-press row                                    |
| `pressed_finger` | finger attributed to this object, or `x` for no press                     |
| `pressed_hand`   | hand of that press, or `x`                                                 |
| `timing_ms`      | reaction-time condition (reveal → end of window)                            |
| `press_ms`       | press time relative to the line crossing (0 = perfect, −152 = early, 253 = late); empty for no press |
| `points`         | 3 correct-in-window, 1 wrong-finger-in-window, 0 early/late, −1 no-press or excess press |
| `chord_size`     | objects in this trial (1–3)                                                |
| `cycle`          | 0-based drop cycle index                                                 |

Scoring is press-intrinsic (decided the moment the key goes down); for
chords, correct presses are attributed to their own object and wrong presses
to the nearest remaining object (optimal assignment, deterministic
tie-break) after the drop resolves.

### Measurement notes for analysis

- Keyboard scan + OS + browser add a roughly constant 5–30 ms latency per
  device; treat `press_ms` as *relative* within a run, not absolute.
- On Windows, key-press times can come in 15.6 ms steps (the Windows timer
  tick). `src/python/check_binning.py` checks files for this binning. Most
  analyses are unaffected by binning. The run record in `localStorage`
  stores the user agent for each run.
- **Keyboard rollover**: Q/W/E sit in a classic ghosting cluster on 2-key
  rollover keyboards, so 3-object chords can silently drop a key and be
  misrecorded as an omission. The press-all gate's chord check surfaces
  this; prefer NKRO keyboards for chord experiments.

## Architecture notes

All experimental quantities are computed from timestamps on the
`performance.now()` timeline (`KeyboardEvent.timeStamp`, sanity-checked at
startup): trial windows are precomputed at run start and presses are
classified analytically against them. Rendering is a pure projection of
that timeline — dropped or janky frames cannot contaminate the data. See
`src/core/` (clock, trial generation, run controller, reconciliation), all
covered by `npm test`.

## Repository layout

| path | contents |
| ---- | -------- |
| `src/core/` | Experiment logic: clock, trial generation/counterbalancing, game control (latch, scoring, resolve), chord reconciliation. No DOM. |
| `src/render/` | Canvas drawing only: layout geometry, backdrop, falling bands/objects, crosshairs, effects. Reads a snapshot; never mutates game state. |
| `src/input/` | Keyboard (`event.code` → finger slot) and mobile touch buttons. |
| `src/ui/`, `src/app.ts` | Lobby (incl. sound + controls sections), press-all gate, and the top-level state machine. |
| `src/audio/` | Synthesized WebAudio effects and the clock-locked music loop. |
| `src/data/` | Participant ID, `localStorage` store, CSV + filename. |
| `src/config/` | Config types, JSONC loader, validator. |
| `public/game-config.json` | The experiment config (see [docs/config-reference.md](docs/config-reference.md)). |
| `tests/` | Vitest suites for `core`, config, CSV, and input mapping. |
| `docs/plans/` | Prospective patch notes (the spec for the next version). |
| `docs/releases/` | What each version actually shipped, with amendments. |

Development is spec-first: each version starts as `docs/plans/patch-notes-X-Y-Z.md`
and, once built, gets an amended counterpart in `docs/releases/`. Read the
releases folder in order for the design history (e.g. v0.2.0 explains why
the game switched from rising shells to falling neutral bands).

The repo/package name is `button-mashers` and CSV files keep the `bm_`
prefix; the game's display name is Tideline.

