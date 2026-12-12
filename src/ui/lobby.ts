import type { GameConfig } from '../config/types';
import type { ModeSelection, RunRecord } from '../core/types';
import { planSchedule } from '../core/trialGen';
import { resultsToCsv, csvFilename } from '../data/csv';
import { downloadCsv } from '../data/download';
import { listRunIds, loadRun, saveAudioPrefs } from '../data/store';
import type { AudioPrefs } from '../data/store';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

/** Wires the lobby panel: mode selectors, nickname, run info, past runs. */
export class LobbyUI {
  readonly panel = el<HTMLElement>('lobby');
  private readonly nicknameInput = el<HTMLInputElement>('nickname');
  private readonly runInfo = el<HTMLElement>('run-info');
  private mode: ModeSelection;
  onModeChange: ((mode: ModeSelection) => void) | null = null;
  onReady: (() => void) | null = null;
  onAudioChange: ((prefs: AudioPrefs) => void) | null = null;
  /** Trial count of the currently selected mode (for the idle HUD counter). */
  plannedTrials = 0;

  constructor(
    private readonly cfg: GameConfig,
    identifier: string,
    initialNickname: string,
    private readonly mobile: boolean,
  ) {
    el<HTMLElement>('identifier').textContent = identifier;
    this.nicknameInput.value = initialNickname;

    const difficulties = Object.keys(cfg.difficulties);
    const defaultDifficulty = difficulties.includes('medium') ? 'medium' : difficulties[0]!;
    this.mode = {
      hands: 'right',
      fingersPerHand: mobile ? (cfg.modes.mobile.fingers as 3 | 4 | 5) : 5,
      chordSize: 1,
      difficulty: defaultDifficulty,
      speed: cfg.defaultSpeed,
      noSurrender: false,
    };

    // Build difficulty + speed segments from config.
    const buildSegment = (id: string, names: string[], active: string): void => {
      const seg = el<HTMLElement>(id);
      for (const name of names) {
        const btn = document.createElement('button');
        btn.dataset.value = name;
        btn.textContent = name;
        if (name === active) btn.classList.add('active');
        seg.appendChild(btn);
      }
    };
    buildSegment('sel-difficulty', difficulties, defaultDifficulty);
    buildSegment('sel-speed', Object.keys(cfg.speeds), cfg.defaultSpeed);

    this.wireSegment('sel-hands', (v) => (this.mode.hands = v as ModeSelection['hands']));
    this.wireSegment('sel-fingers', (v) => (this.mode.fingersPerHand = Number(v) as 3 | 4 | 5));
    this.wireSegment('sel-chord', (v) => (this.mode.chordSize = Number(v) as 1 | 2 | 3));
    this.wireSegment('sel-difficulty', (v) => (this.mode.difficulty = v));
    this.wireSegment('sel-speed', (v) => (this.mode.speed = v));
    this.wireSegment('sel-surrender', (v) => (this.mode.noSurrender = v === 'on'));
    // Without a fail score there's nothing to surrender to.
    el<HTMLElement>('sel-surrender').closest('.field')!.classList.toggle('hidden', cfg.run.failScore === null);

    if (mobile) this.applyMobileConstraints();

    el<HTMLButtonElement>('ready').addEventListener('click', () => this.onReady?.());
    this.nicknameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.onReady?.();
    });

    this.updateRunInfo();
    this.renderPastRuns();
  }

  private wireSegment(id: string, apply: (value: string) => void): void {
    const seg = el<HTMLElement>(id);
    seg.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn || btn.disabled || !btn.dataset.value) return;
      for (const b of seg.querySelectorAll('button')) b.classList.remove('active');
      btn.classList.add('active');
      apply(btn.dataset.value);
      if (this.mobile) this.applyMobileConstraints();
      this.updateRunInfo();
      this.onModeChange?.(this.getMode());
    });
  }

  private applyMobileConstraints(): void {
    // Mobile: one hand, chords capped at maxChord; 3/4/5 fingers all allowed.
    const { maxChord } = this.cfg.modes.mobile;
    if (this.mode.hands === 'both') this.mode.hands = 'right';
    if (this.mode.chordSize > maxChord) this.mode.chordSize = maxChord as 1 | 2 | 3;
    this.setSegment('sel-fingers', String(this.mode.fingersPerHand), []);
    this.setSegment('sel-hands', this.mode.hands, ['both']);
    this.setSegment('sel-chord', String(this.mode.chordSize), maxChord < 3 ? ['3'] : []);
  }

  private setSegment(id: string, value: string, disabled: string[]): void {
    for (const btn of el<HTMLElement>(id).querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.value === value);
      btn.disabled = disabled.includes(btn.dataset.value ?? '');
    }
  }

  getMode(): ModeSelection {
    return { ...this.mode };
  }

  get nickname(): string {
    return this.nicknameInput.value.trim();
  }

  private updateRunInfo(): void {
    const plan = planSchedule(this.getMode(), this.cfg);
    this.plannedTrials = plan.totalTrials;
    const totalSec = Math.round(plan.runDurationMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    const duration = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
    this.runInfo.textContent = `${plan.totalTrials}× [${duration}]`;
    this.runInfo.classList.toggle('warn', plan.outOfBounds);
    el<HTMLButtonElement>('ready').title = plan.outOfBounds
      ? 'trial count is outside the configured length bounds'
      : plan.numSets === 1
        ? 'single combination'
        : '';
  }

  /** Effects slider + music toggle/slider; persisted on every change. */
  wireAudio(initial: AudioPrefs): void {
    // masterVolume 0 = silent collection: no sliders that do nothing.
    el<HTMLElement>('vol-sfx').closest('.field')!.classList.toggle('hidden', this.cfg.audio.masterVolume === 0);
    const prefs = { ...initial };
    const sfx = el<HTMLInputElement>('vol-sfx');
    const music = el<HTMLInputElement>('vol-music');
    const toggle = el<HTMLButtonElement>('music-toggle');
    const render = (): void => {
      sfx.value = String(Math.round(prefs.sfxVolume * 100));
      el('vol-sfx-val').textContent = sfx.value;
      music.value = String(Math.round(prefs.musicVolume * 100));
      el('vol-music-val').textContent = prefs.musicMuted ? 'off' : music.value;
      music.disabled = prefs.musicMuted;
      toggle.classList.toggle('on', !prefs.musicMuted);
      toggle.setAttribute('aria-pressed', String(!prefs.musicMuted));
      toggle.title = prefs.musicMuted ? 'unmute music' : 'mute music';
    };
    const changed = (): void => {
      render();
      saveAudioPrefs(prefs);
      this.onAudioChange?.({ ...prefs });
    };
    sfx.addEventListener('input', () => {
      prefs.sfxVolume = Number(sfx.value) / 100;
      changed();
    });
    music.addEventListener('input', () => {
      prefs.musicVolume = Number(music.value) / 100;
      changed();
    });
    toggle.addEventListener('click', () => {
      prefs.musicMuted = !prefs.musicMuted;
      changed();
    });
    render();
  }

  renderPastRuns(): void {
    const list = el<HTMLElement>('past-runs');
    list.innerHTML = '';
    const ids = listRunIds().slice().reverse().slice(0, 12);
    for (const id of ids) {
      const record = loadRun(id);
      if (!record) continue;
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'run-label';
      label.textContent = `${record.startedAtIso.slice(0, 16).replace('T', ' ')} · ${record.score} pts${record.aborted ? ' · aborted' : ''}`;
      const btn = document.createElement('button');
      btn.textContent = 'csv';
      btn.addEventListener('click', () => downloadRecord(record));
      li.append(label, btn);
      list.appendChild(li);
    }
    el<HTMLElement>('past-runs-wrap').classList.toggle('hidden', ids.length === 0);
  }

  show(visible: boolean): void {
    this.panel.classList.toggle('hidden', !visible);
  }
}

export function downloadRecord(record: RunRecord): string {
  const filename = csvFilename({
    identifier: record.identifier,
    nickname: record.nickname,
    mode: record.mode,
    startedAt: new Date(record.startedAtIso),
    aborted: record.aborted,
  });
  downloadCsv(filename, resultsToCsv(record.results));
  return filename;
}
