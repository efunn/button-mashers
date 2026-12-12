import type { RunRecord } from '../core/types';
import type { KeyBindings } from '../core/types';

const PROFILE_KEY = 'bm:profile';
const RUN_INDEX_KEY = 'bm:runIndex';
const RUN_PREFIX = 'bm:run:';

export interface Profile {
  identifier: string;
  nickname: string;
  createdAt: string;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // Quota or private-mode failure: data still lives in memory and the CSV
    // download path is unaffected.
    console.warn(`localStorage write failed for ${key}`, err);
  }
}

export function loadProfile(): Profile | null {
  return readJson<Profile>(PROFILE_KEY);
}

export function saveProfile(profile: Profile): void {
  writeJson(PROFILE_KEY, profile);
}

export function listRunIds(): string[] {
  return readJson<string[]>(RUN_INDEX_KEY) ?? [];
}

export function loadRun(id: string): RunRecord | null {
  return readJson<RunRecord>(RUN_PREFIX + id);
}

/** Insert/update a run; used incrementally during a run for crash safety. */
export function saveRun(record: RunRecord): void {
  writeJson(RUN_PREFIX + record.id, record);
  const ids = listRunIds();
  if (!ids.includes(record.id)) {
    ids.push(record.id);
    writeJson(RUN_INDEX_KEY, ids);
  }
}

export function deleteRun(id: string): void {
  localStorage.removeItem(RUN_PREFIX + id);
  writeJson(RUN_INDEX_KEY, listRunIds().filter((x) => x !== id));
}

/** Sum of the scores of every run kept in this browser (aborted included). */
export function cumulativeScore(): number {
  let total = 0;
  for (const id of listRunIds()) total += loadRun(id)?.score ?? 0;
  return total;
}

// ---------- player preferences ----------

const CONTROLS_KEY = 'bm:controls';
const AUDIO_KEY = 'bm:audio';

/** 'vn' may appear in data saved by early v0.2.2 builds; it loads as default. */
export type ControlsPreset = 'default' | 'custom' | 'vn';

export interface StoredControls {
  preset: ControlsPreset;
  /** Only meaningful for 'custom'; presets are rebuilt from the config. */
  bindings?: KeyBindings;
}

export function loadControls(): StoredControls | null {
  return readJson<StoredControls>(CONTROLS_KEY);
}

export function saveControls(controls: StoredControls): void {
  writeJson(CONTROLS_KEY, controls);
}

export interface AudioPrefs {
  /** 0–1 effects volume (score cues + crossing pulse). */
  sfxVolume: number;
  /** 0–1 music volume (applies when unmuted). */
  musicVolume: number;
  musicMuted: boolean;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = { sfxVolume: 0.5, musicVolume: 0.5, musicMuted: true };

export function loadAudioPrefs(): AudioPrefs {
  const raw = readJson<Partial<AudioPrefs>>(AUDIO_KEY) ?? {};
  const vol = (v: unknown, d: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d;
  return {
    sfxVolume: vol(raw.sfxVolume, DEFAULT_AUDIO_PREFS.sfxVolume),
    musicVolume: vol(raw.musicVolume, DEFAULT_AUDIO_PREFS.musicVolume),
    musicMuted: typeof raw.musicMuted === 'boolean' ? raw.musicMuted : DEFAULT_AUDIO_PREFS.musicMuted,
  };
}

export function saveAudioPrefs(prefs: AudioPrefs): void {
  writeJson(AUDIO_KEY, prefs);
}
