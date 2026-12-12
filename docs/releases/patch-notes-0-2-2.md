# PATCH NOTES: V0.2.2

Menu, HUD, controls, and audio options. No gameplay, timing, scoring, or
CSV changes — data stays comparable with v0.2.0/0.2.1. *(Amended: the
per-player key bindings are recorded in the run's `localStorage` record as
`keyBindings`, not in the CSV; the CSV is finger-based so bindings don't
affect its meaning.)*

# UI
- Removed "Tideline / catch what the water brings" from the title page (the
  page `<title>` is still "Tideline").
- The small "100 drops · 1:40" text is now on the READY button, larger,
  reading `100× [1m 40s]`. *(Amended: rendered with the `×` sign. Durations
  under a minute read `[45s]`. The old "· single combination" and
  "outside configured length bounds" suffixes moved to the button's hover
  tooltip; out-of-bounds still tints the count.)*
- Removed "press every key once to begin" from the screen after READY.
  *(Amended: the chord-mode rollover tip is still shown when objects per
  drop > 1.)*
- Added a **controls** section to the desktop menu for arbitrary
  finger→key mapping. *(Amended details:)*
  - *(Superseded — see "Thumb keys reworked" below.) First shipped with
    presets default / v / n / custom and a separate one-hand thumb key.*
  - *Shown as a drawn keyboard (physical ANSI layout: number row, three
    letter rows with stagger, spacebar; legends follow the browser's
    keyboard layout where the Keyboard API is available). Bound keys are
    filled in their finger colour, rounded for the right hand and squarer
    for the left; Space is dashed when it's the extra thumb key. Hover a
    key for its finger.*
  - *Click a coloured key to pick up that finger (it pulses), then press
    the new key on your keyboard **or click it on the drawn one**. A key
    already in use swaps with the edited finger; Escape (or clicking the
    same key) cancels. Escape and \` (debug overlay) can't be bound; \` is
    dimmed on the drawing, and pressing/clicking either does nothing (the
    finger stays picked up). No instruction or error text — the pulse is
    the only prompt.*
  - *Fingers bound to keys that aren't drawn (shift, arrows, …) appear as
    small labelled buttons under the keyboard so they can still be picked
    up.*
  - *While the menu (or end-of-run panel) is docked on the left, the
    finger columns and their key hints are laid out in the space to its
    right, so all ten keys stay visible in two-hand mode and rebinds show
    up live. The columns return to full width when the panel goes away
    (press-all gate, countdown, run). Rendering only: scoring uses its own
    canonical column positions.*
  - *Game keys are ignored while a cell is waiting for a key.*
  - *Stored per browser (`bm:controls`); hidden on touch devices.*
- Changed "126 object records over 100 drops" to `100 × 126 presses`.
  *(Amended: the numbers are unchanged — drops with recorded results ×
  CSV rows, i.e. object records incl. excess-press rows.)*
- "press all keys to start another run" removed from the bottom of the
  end-of-run panel; **PRESS ALL TO START** now appears at the top of the
  screen instead (same style as the pre-run gate).
- The score and counter in the top right are always visible. In the menu
  and on the end-of-run screen the score is the cumulative score of all
  runs kept in this browser, and the counter reads `0/N`. *(Amended: N is
  the selected mode's planned trial count and updates with the selectors;
  cumulative includes aborted runs, i.e. everything in "past runs" plus any
  older runs beyond the 12 listed. During the countdown the HUD switches to
  the run's own `0` and `0/N`. On narrow screens the menu panel is nudged
  down to clear the HUD.)*

# Gameplay
- *(Added in review)* **A run auto-ends once its score reaches −10.** The
  end screen reads "out of points", and the run is saved as aborted (CSV
  filename gets `_aborted`), like an Escape exit. The final score can
  overshoot (e.g. −11) when one cycle costs several points at once. Set by
  the new config key `run.failScore` (default −10, `null` = never).
  **Data note:** CSV columns are unchanged. Reaching −10 takes mostly
  unanswered drops (no-press −1 each), i.e. a player who has stopped
  playing, so the truncated tail would only have recorded rest behaviour,
  not finger-selection errors.
- *(Added in review)* **No surrender** toggle in the menu (off by default):
  the run never auto-ends at −10 and always plays to the last drop, score
  free to keep falling. Escape, tab switches and frame stalls still abort.
  Stored in the run's mode (`noSurrender`), and the CSV filename gains an
  `ns` tag after the speed: `…_medium_fast_ns_<timestamp>.csv`. The toggle
  is hidden if `run.failScore` is `null`.

# Audio
- Added audio options for sound effects (50% by default) and music (muted
  by default). *(Amended: a "sound" field in the menu, desktop and mobile —
  an effects slider, and a music toggle + slider (50% once unmuted). Stored
  per browser (`bm:audio`). The effects bus carries the crossing pulse and
  the score cues; 50% effects is the same loudness as v0.2.1.
  `audio.masterVolume` in the config is now an overall gain above both
  sliders and its default changed 0.5 → 1 (set 0 for silent collection, as
  before).)*
- *(Added in review: moving the effects slider plays a random score sound
  (+3, wrong finger, early/late, excess, or no-press) at the new volume,
  throttled to one every ~180 ms while dragging.)*
- Added a demo audio track that syncs with the game, unmutable from the
  main menu with adjustable volume. *(Amended: there are no audio assets —
  the track is a synthesized loop in A minor, Am–F–C–G, one chord per
  4-beat bar. *Added in review:* it changes character between menu and game:
  - *menu: sparse and dark — a slow-swelling, heavily muffled pad, one low
    bass note per bar, and a soft bell on beat 3;*
  - *game (from the countdown on): brighter, buzzier pad, bass on every
    beat (root/octave), the chord-tone arpeggio, and a quiet high tick on
    the off-beat (cycle boundary, halfway between crossings).*

  **One beat =
  one drop**: every beat lands exactly on a band crossing, scheduled from
  the same clock as the visuals, so it follows the selected speed (slow 40,
  fast 60, extreme 120 bpm; the arpeggio subdivides slow beats into 2 or 4
  notes). In the menu it follows the idle rain; at the countdown it switches
  to the run clock so a run starts on bar 1. If music was left unmuted, it
  starts on the first click/key of a new visit (browsers block audio before
  a gesture).)*
- *(Fixed in review)* Crackle when the music starts. Music isn't scheduled
  until the audio context is actually running (its clock stalls during
  start-up, which bunched the first notes together), beats that are already
  due are skipped instead of all firing at once, and the music fades in
  over ~0.5 s.

# Audit fixes (after the first v0.2.2 deploy, commit 9f115dd)
- *Picking up a key in controls and then hitting READY (or Enter in the
  nickname box) left game keys switched off, so the press-all screen
  ignored every key until Escape. Leaving the menu now drops the
  picked-up key; clicking a preset does too.*
- *The menu HUD's cumulative score re-read and parsed every stored run on
  each layout refresh (every resize event and selector click), which gets
  slow as runs pile up. It's now computed once at load and after each run.*
- *`run.failScore` must be negative: 0 or above would have ended every run
  on its first frame (scores start at 0). The config check now rejects it.*
- *With `audio.masterVolume: 0` the sound sliders are hidden instead of
  doing nothing.*
- *New tests: the `ns` filename tag, and `failScore` default / null /
  non-negative rejection (76 tests, all passing).*

# Thumb keys reworked (after the audit fixes)
**Gameplay-visible input change.** Through commit e6cdffa, one-hand modes
*replaced* the played thumb's key with Space (V/N did nothing there).
Now:
- *Every finger keeps its own key in every mode. In one-hand modes Space
  **also** presses the played thumb, so both N and Space work for the right
  thumb (V and Space for the left). Two-hand mode: V/N only — Space can't
  tell which thumb. A finger bound to Space directly takes precedence.*
- *The menu's finger keys show the thumb's own key (N/V or whatever it's
  rebound to), not the spacebar. A finger bound to Space shows a small
  horizontal bar instead of `_`.*
- *Controls: the default / v / n / custom presets and the separate
  "one-hand thumb" setting are gone — just the drawn keyboard plus a
  **reset to default** button. Space is drawn dashed in the thumb's colour
  when it's the extra thumb key; clicking it picks up the thumb. Keys the
  selected mode doesn't play (idle hand, unused fingers) are dimmed but
  still rebindable. So "click N, press K" makes K the right thumb, and K +
  Space both work in right-hand mode.*
- *Saved controls from the earlier build: custom key sets are kept; the old
  "v / n" choice loads as default.*
- *Data: CSV columns and press attribution unchanged (presses map to
  fingers). Thumb presses in one-hand modes can now come from either key;
  the CSV doesn't record which.*

# Wording fix (from the first outside tester)
- *"PRESS ALL TO START" → **"PRESS ALL KEYS BELOW TO START"** (pre-run
  gate and end-of-run banner). A tester read "all" as the name of a button
  and suggested "press all letters below to start"; "keys" rather than
  "letters" because a finger bound to Space shows a bar, and on touch
  devices they're buttons.*

# Notes for next playtest
- Check the music balance against the effects — levels were picked in code
  and haven't been listened to or tuned.
- "×" vs a literal "X" in the READY/end-screen text is a one-line change if
  you meant something else.
