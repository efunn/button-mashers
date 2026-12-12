import type { GameConfig } from '../config/types';
import type { PressClass } from '../core/types';
import { RippleClock } from '../core/clock';
import type { AudioPrefs } from '../data/store';

/** Seconds of music scheduled ahead of now (short so clock swaps don't overlap long). */
const MUSIC_LOOKAHEAD_MS = 600;

/**
 * A–minor loop, one chord per 4-beat bar: Am – F – C – G. Frequencies in Hz:
 * bass root, then the pad/arp triad.
 */
const PROGRESSION: { root: number; triad: [number, number, number] }[] = [
  { root: 110.0, triad: [220.0, 261.63, 329.63] }, // Am
  { root: 87.31, triad: [174.61, 220.0, 261.63] }, // F
  { root: 130.81, triad: [196.0, 261.63, 329.63] }, // C
  { root: 98.0, triad: [196.0, 246.94, 293.66] }, // G
];
const BEATS_PER_BAR = 4;
/** Arp walks chord tones up/down an octave above the pad. */
const ARP_PATTERN = [0, 1, 2, 1];

/**
 * Music arrangement: 'lobby' is a sparse, dark ambient bed (muffled pad,
 * one bass note and one soft bell per bar); 'game' is the full driving
 * arrangement (brighter pad, pulsing bass, arpeggio, off-beat tick).
 */
export type MusicStyle = 'lobby' | 'game';

const PREVIEW_CUES: (PressClass | 'noPress')[] = ['correct', 'wrongFinger', 'early', 'excess', 'noPress'];

/**
 * Fully synthesized audio (no assets). Two buses under a config master:
 *  - effects: a low pulse at each crossing (runs only) + per-outcome cues;
 *  - music: a demo loop whose beat is locked to the drop clock — every beat
 *    lands on a band crossing, bars start on cycle multiples of 4.
 * Everything is scheduled on the AudioContext clock via a mapping from the
 * performance.now() timeline, so audio lines up with the visuals regardless
 * of frame rate.
 *
 * Game timing is never derived from audio; this is presentation only.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  /** Pre-scheduled run pulses route here so an abort can mute them. */
  private pulseGain: GainNode | null = null;
  private clock: RippleClock | null = null;
  /** Last ripple cycle whose peak pulse has been scheduled. */
  private scheduledThrough = -1;
  private musicClock: RippleClock | null = null;
  private musicStyle: MusicStyle = 'lobby';
  /** performance.now() time up to which music beats have been scheduled. */
  private musicScheduledUntil = -Infinity;
  private readonly masterVolume: number;

  constructor(cfg: GameConfig, private prefs: AudioPrefs) {
    this.masterVolume = cfg.audio.masterVolume;
  }

  get enabled(): boolean {
    return this.masterVolume > 0;
  }

  /** Create/resume the context. Must be called from a user gesture. */
  ensureStarted(): void {
    if (!this.enabled) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.masterVolume;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0; // fades in via applyPrefs
      this.musicGain.connect(this.master);
      this.pulseGain = this.ctx.createGain();
      this.pulseGain.gain.value = 0;
      this.pulseGain.connect(this.sfxGain);
      this.applyPrefs();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setPrefs(prefs: AudioPrefs): void {
    this.prefs = prefs;
    this.applyPrefs();
  }

  private applyPrefs(): void {
    if (!this.ctx || !this.sfxGain || !this.musicGain) return;
    const t = this.ctx.currentTime;
    this.sfxGain.gain.setTargetAtTime(this.prefs.sfxVolume, t, 0.02);
    const music = this.prefs.musicMuted ? 0 : this.prefs.musicVolume;
    // Gentle fade on unmute (~0.5s to full), quicker on mute.
    this.musicGain.gain.setTargetAtTime(music, t, music > this.musicGain.gain.value ? 0.15 : 0.05);
    // Unmuting jumps straight to the next beat rather than replaying the
    // lookahead that was skipped while muted.
    if (this.prefs.musicMuted) this.musicScheduledUntil = -Infinity;
  }

  /** Map a performance.now() timestamp onto the AudioContext clock. */
  private audioTime(perfT: number): number {
    return this.ctx!.currentTime + (perfT - performance.now()) / 1000;
  }

  /** Begin following a run clock (call at countdown/run start). */
  startRun(clock: RippleClock): void {
    if (!this.ctx || !this.pulseGain) return;
    this.clock = clock;
    this.scheduledThrough = clock.cycleAt(performance.now()) - 1;
    this.pulseGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.pulseGain.gain.setValueAtTime(1, this.ctx.currentTime);
  }

  /** The clock the music's beat follows (idle rain or the run) and its arrangement. */
  setMusicClock(clock: RippleClock, style: MusicStyle): void {
    this.musicClock = clock;
    this.musicStyle = style;
  }

  /**
   * Schedule upcoming crossing pulses (runs) and music beats. Call every
   * frame; pulses are scheduled ~2s ahead so dropped frames don't gap.
   */
  update(now: number): void {
    if (!this.ctx) return;
    if (this.clock) {
      const horizon = now + 2000;
      while (this.clock.farApexTime(this.scheduledThrough + 1) < horizon) {
        const k = ++this.scheduledThrough;
        if (k < 0) continue;
        const peak = this.audioTime(this.clock.peakTime(k));
        if (peak <= this.ctx.currentTime) continue;

        // Crossing cue: a low pulse with a soft attack, centered on the
        // timing window.
        this.tone(peak - 0.04, 200, 0.06, 0.26, 'sine', undefined, undefined, 0.04, this.pulseGain!);
      }
    }
    // Only once the context is actually rendering: while it starts up its
    // clock stalls, and notes scheduled against it would bunch up and all
    // fire at once when it begins (an audible crackle at music start).
    if (this.ctx.state === 'running' && this.musicClock && !this.prefs.musicMuted && this.prefs.musicVolume > 0) {
      this.scheduleMusic(now);
    }
  }

  /** Schedule every music beat (= band crossing) in (scheduledUntil, now + lookahead]. */
  private scheduleMusic(now: number): void {
    const clock = this.musicClock!;
    const from = Math.max(this.musicScheduledUntil, now);
    const until = now + MUSIC_LOOKAHEAD_MS;
    let k = Math.ceil((from - clock.t0) / clock.periodMs - 0.5);
    while (clock.peakTime(k) <= from) k++;
    for (; clock.peakTime(k) <= until; k++) {
      // Drop beats that are already (nearly) due rather than letting tone()
      // clamp them to "now", which stacks several notes into one click.
      if (this.audioTime(clock.peakTime(k)) < this.ctx!.currentTime + 0.03) continue;
      if (this.musicStyle === 'game') this.gameBeat(clock, k);
      else this.lobbyBeat(clock, k);
    }
    this.musicScheduledUntil = until;
  }

  /** Beat position, bar chord and timing shared by both arrangements. */
  private beatInfo(clock: RippleClock, k: number) {
    const periodS = clock.periodMs / 1000;
    const beat = ((k % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
    const bar = Math.floor(k / BEATS_PER_BAR);
    const chord = PROGRESSION[((bar % PROGRESSION.length) + PROGRESSION.length) % PROGRESSION.length]!;
    return { t: this.audioTime(clock.peakTime(k)), periodS, beat, chord };
  }

  /** Lobby: slow-blooming muffled pad, one low bass note and one bell per bar. */
  private lobbyBeat(clock: RippleClock, k: number): void {
    const dest = this.musicGain!;
    const { t, periodS, beat, chord } = this.beatInfo(clock, k);
    if (beat !== 0) {
      // A soft bell on beat 3: the chord's top note two octaves up.
      if (beat === 2) this.tone(t, chord.triad[2] * 2, 0.018, 1.6, 'sine', 2400, undefined, 0.01, dest);
      return;
    }
    const len = periodS * BEATS_PER_BAR;
    for (const f of chord.triad) {
      this.tone(t, f, 0.026, len + 0.8, 'triangle', 520, undefined, Math.min(1.2, len / 2), dest);
    }
    this.tone(t, chord.root / 2, 0.1, Math.min(3, len), 'sine', undefined, undefined, 0.08, dest);
  }

  /** Game: brighter pad, pulsing bass, arpeggio and an off-beat tick. */
  private gameBeat(clock: RippleClock, k: number): void {
    const dest = this.musicGain!;
    const { t, periodS, beat, chord } = this.beatInfo(clock, k);

    // Pad: lowpassed triad held for the bar.
    if (beat === 0) {
      const len = periodS * BEATS_PER_BAR;
      for (const f of chord.triad) {
        this.tone(t, f, 0.02, len + 0.3, 'sawtooth', 1100, undefined, Math.min(0.3, len / 4), dest);
      }
    }
    // Bass on every beat, root an octave up on beats 2 and 4.
    const bassF = beat % 2 === 0 ? chord.root : chord.root * 2;
    this.tone(t, bassF, beat % 2 === 0 ? 0.12 : 0.07, Math.min(0.9, periodS * 0.9), 'sine', undefined, undefined, 0.01, dest);
    // Arp: subdivide slow beats so the note rate stays ~2–3 per second.
    const subdivisions = clock.periodMs >= 1200 ? 4 : clock.periodMs >= 700 ? 2 : 1;
    for (let s = 0; s < subdivisions; s++) {
      const step = beat * subdivisions + s;
      const idx = ARP_PATTERN[step % ARP_PATTERN.length]!;
      const f = chord.triad[idx]! * 2;
      const accent = s === 0 ? 1 : 0.7;
      this.tone(t + (s * periodS) / subdivisions, f, 0.03 * accent, 0.28, 'triangle', 3200, undefined, 0.005, dest);
    }
    // Off-beat tick halfway between crossings (the cycle boundary).
    this.tone(t + periodS / 2, 5200, 0.012, 0.04, 'square', 7000, undefined, 0.002, dest);
  }

  /** A random score cue, for auditioning the effects volume. */
  previewEffect(): void {
    this.cue(PREVIEW_CUES[Math.floor(Math.random() * PREVIEW_CUES.length)]!);
  }

  /** Stop following the run; mute any pre-scheduled crossing pulses. */
  stopRun(): void {
    this.clock = null;
    if (this.ctx && this.pulseGain) {
      this.pulseGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.pulseGain.gain.setValueAtTime(0, this.ctx.currentTime);
    }
  }

  /** Immediate score-outcome cue (fired at press/lost time). */
  cue(kind: PressClass | 'noPress'): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (kind) {
      case 'correct': // rising major arpeggio + octave sparkle: rewarding
        this.tone(t, 523, 0.1, 0.1, 'sine');
        this.tone(t + 0.06, 659, 0.1, 0.1, 'sine');
        this.tone(t + 0.12, 784, 0.12, 0.16, 'sine');
        this.tone(t + 0.12, 1568, 0.035, 0.22, 'sine');
        break;
      case 'wrongFinger': // single mid tone: neutral
        this.tone(t, 440, 0.08, 0.12, 'triangle');
        break;
      case 'early':
      case 'late': // dull water thud
        this.tone(t, 180, 0.09, 0.12, 'sine');
        break;
      case 'excess': // low buzz: discouraging
        this.tone(t, 110, 0.08, 0.18, 'sawtooth', 320);
        break;
      case 'noPress': // soft descending sigh
        this.tone(t, 330, 0.05, 0.1, 'sine', undefined, 220);
        break;
    }
  }

  private tone(
    t: number,
    freq: number,
    gain: number,
    duration: number,
    type: OscillatorType,
    lowpassHz?: number,
    glideTo?: number,
    attack = 0.012,
    destination?: GainNode,
  ): void {
    const ctx = this.ctx!;
    const start = Math.max(t, ctx.currentTime);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo !== undefined) osc.frequency.linearRampToValueAtTime(glideTo, start + duration);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    let head: AudioNode = osc;
    if (lowpassHz !== undefined) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpassHz;
      osc.connect(lp);
      head = lp;
    }
    head.connect(env).connect(destination ?? this.sfxGain!);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }
}
