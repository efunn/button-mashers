import type { GameConfig } from '../config/types';
import type { Finger, Hand, KeyBindings } from '../core/types';
import { bindingsFromConfig, describeSlot } from '../input/inputMap';
import { loadControls, saveControls } from '../data/store';
import type { ControlsPreset } from '../data/store';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

/** A rebindable cell: one finger slot, or the single-hand thumb key. */
type CellId = `${Hand}.${Finger}` | 'one';

/** Display order: left little→thumb, right thumb→little (as on the keyboard). */
const ROWS: { hand: Hand; fingers: Finger[] }[] = [
  { hand: 'l', fingers: ['l', 'r', 'm', 'i', 't'] },
  { hand: 'r', fingers: ['t', 'i', 'm', 'r', 'l'] },
];

/**
 * The drawn keyboard (physical ANSI positions, KeyboardEvent.code): row
 * stagger and key widths in key units. Labels come from the layout map, so
 * non-QWERTY layouts show their own legends on the same physical keys.
 */
const KEYBOARD: { offset: number; keys: (string | [string, number])[] }[] = [
  { offset: 0, keys: ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'] },
  { offset: 0.5, keys: ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash'] },
  { offset: 0.75, keys: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'] },
  { offset: 1.25, keys: ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'] },
  { offset: 3.25, keys: [['Space', 6]] },
];
const KEYBOARD_UNITS = 13.5;
const ON_BOARD = new Set(KEYBOARD.flatMap((r) => r.keys.map((k) => (Array.isArray(k) ? k[0] : k))));

/** Keys that can never be bound (abort and debug toggle). */
const RESERVED = new Set(['Escape', 'Backquote']);

function cloneBindings(b: KeyBindings): KeyBindings {
  return { keys: { l: { ...b.keys.l }, r: { ...b.keys.r } }, singleHandThumbKey: b.singleHandThumbKey };
}

/**
 * Desktop "controls" section: presets (default = config keys with the
 * one-hand thumb on the spacebar; v/n = thumbs always V/N) plus arbitrary
 * rebinding. Click a key cell, then press the new key; a key already in use
 * swaps with the edited cell. Persisted in localStorage.
 */
export class ControlsUI {
  private preset: ControlsPreset;
  private custom: KeyBindings;
  private capturing: CellId | null = null;
  private readonly grid = el<HTMLElement>('key-grid');
  private label: (code: string) => string = (c) => c;
  onChange: ((b: KeyBindings) => void) | null = null;
  /** Fired when key capture starts/stops (game keys must be ignored). */
  onCapture: ((capturing: boolean) => void) | null = null;

  constructor(private readonly cfg: GameConfig, mobile: boolean) {
    const stored = loadControls();
    this.preset = stored?.preset ?? 'default';
    this.custom = stored?.bindings && this.valid(stored.bindings)
      ? cloneBindings(stored.bindings)
      : bindingsFromConfig(cfg);
    if (this.preset === 'custom' && !(stored?.bindings && this.valid(stored.bindings))) this.preset = 'default';

    el<HTMLElement>('controls-wrap').classList.toggle('hidden', mobile);

    const seg = el<HTMLElement>('sel-controls');
    seg.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn?.dataset.value) return;
      this.cancelCapture();
      this.preset = btn.dataset.value as ControlsPreset;
      this.commit();
    });

    window.addEventListener('keydown', (e) => this.onKey(e), true);
    window.addEventListener('keyup', (e) => {
      if (this.capturing !== null) e.preventDefault();
    }, true);
    this.render();
  }

  get bindings(): KeyBindings {
    if (this.preset === 'custom') return cloneBindings(this.custom);
    const b = bindingsFromConfig(this.cfg);
    if (this.preset === 'vn') b.singleHandThumbKey = null;
    return b;
  }

  get isCapturing(): boolean {
    return this.capturing !== null;
  }

  setLabeller(label: (code: string) => string): void {
    this.label = label;
    this.render();
  }

  /** Stored custom bindings must bind 11 distinct codes (or 10 + none). */
  private valid(b: KeyBindings): boolean {
    try {
      const codes: string[] = [];
      for (const { hand, fingers } of ROWS) {
        for (const f of fingers) {
          const c = b.keys[hand][f];
          if (typeof c !== 'string' || c === '') return false;
          codes.push(c);
        }
      }
      if (b.singleHandThumbKey !== null) {
        if (typeof b.singleHandThumbKey !== 'string') return false;
        codes.push(b.singleHandThumbKey);
      }
      return new Set(codes).size === codes.length;
    } catch {
      return false;
    }
  }

  private getCode(b: KeyBindings, id: CellId): string | null {
    if (id === 'one') return b.singleHandThumbKey;
    const [hand, finger] = id.split('.') as [Hand, Finger];
    return b.keys[hand][finger];
  }

  private setCode(b: KeyBindings, id: CellId, code: string | null): void {
    if (id === 'one') {
      b.singleHandThumbKey = code;
      return;
    }
    const [hand, finger] = id.split('.') as [Hand, Finger];
    b.keys[hand][finger] = code!;
  }

  private cellName(id: CellId): string {
    if (id === 'one') return 'one-hand thumb';
    const [hand, finger] = id.split('.') as [Hand, Finger];
    return describeSlot({ hand, finger });
  }

  private allCells(): CellId[] {
    const ids: CellId[] = [];
    for (const { hand, fingers } of ROWS) for (const f of fingers) ids.push(`${hand}.${f}`);
    ids.push('one');
    return ids;
  }

  private startCapture(id: CellId): void {
    this.capturing = id;
    (document.activeElement as HTMLElement | null)?.blur();
    this.onCapture?.(true);
    this.render();
  }

  /** Drop any picked-up finger (e.g. when the menu closes). */
  cancelCapture(): void {
    if (this.capturing !== null) this.endCapture();
  }

  private endCapture(): void {
    this.capturing = null;
    this.onCapture?.(false);
    this.render();
  }

  private onKey(e: KeyboardEvent): void {
    const id = this.capturing;
    if (id === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') return this.endCapture();
    if (e.code === 'Backspace' || e.code === 'Delete') {
      if (id !== 'one') return this.endCapture();
      return this.assign(id, null);
    }
    // Unbindable keys are ignored; the finger stays picked up.
    if (RESERVED.has(e.code) || e.code === '') return;
    this.assign(id, e.code);
  }

  /** Bind `code` to a cell; a cell already holding it takes the old code. */
  private assign(id: CellId, code: string | null): void {
    const b = this.bindings;
    const old = this.getCode(b, id);
    if (code !== null) {
      const other = this.allCells().find((c) => c !== id && this.getCode(b, c) === code);
      if (other) {
        // Giving a "none" one-hand thumb a finger's key would leave that
        // finger unbound: ignore it, the thumb stays picked up.
        if (old === null && other !== 'one') return;
        this.setCode(b, other, old);
      }
    }
    this.setCode(b, id, code);
    this.custom = b;
    this.preset = 'custom';
    this.capturing = null;
    this.onCapture?.(false);
    this.commit();
  }

  private commit(): void {
    saveControls({ preset: this.preset, bindings: this.custom });
    this.render();
    this.onChange?.(this.bindings);
  }

  /** Click on a drawn key: pick up its finger, or drop the held finger on it. */
  private onBoardClick(code: string, owner: CellId | undefined): void {
    if (this.capturing !== null) {
      if (owner === this.capturing) return this.endCapture();
      if (RESERVED.has(code)) return;
      return this.assign(this.capturing, code);
    }
    if (owner) this.startCapture(owner);
  }

  private render(): void {
    for (const btn of el<HTMLElement>('sel-controls').querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.value === this.preset);
    }
    const b = this.bindings;
    const owners = new Map<string, CellId>();
    for (const id of this.allCells()) {
      const code = this.getCode(b, id);
      if (code !== null) owners.set(code, id);
    }
    const style = (btn: HTMLButtonElement, id: CellId | undefined): void => {
      if (!id) return;
      const [hand, finger] = id === 'one' ? [null, 't' as Finger] : (id.split('.') as [Hand, Finger]);
      btn.style.setProperty('--finger-color', this.cfg.visuals.fingerColors[finger]);
      btn.classList.add('bound', hand ? this.cfg.visuals.handShapes[hand] : 'one-hand');
      btn.classList.toggle('capturing', this.capturing === id);
      btn.title = this.cellName(id);
    };

    this.grid.innerHTML = '';
    const board = document.createElement('div');
    board.className = 'kb';
    for (const row of KEYBOARD) {
      const rowEl = document.createElement('div');
      rowEl.className = 'kb-row';
      rowEl.style.paddingLeft = `${(row.offset / KEYBOARD_UNITS) * 100}%`;
      for (const k of row.keys) {
        const [code, width] = Array.isArray(k) ? k : [k, 1];
        const btn = document.createElement('button');
        btn.className = 'kb-key';
        btn.style.width = `calc(${(width / KEYBOARD_UNITS) * 100}% - 3px)`;
        btn.textContent = code === 'Space' ? 'space' : this.label(code);
        const owner = owners.get(code);
        style(btn, owner);
        if (RESERVED.has(code)) btn.classList.add('reserved');
        btn.addEventListener('click', () => this.onBoardClick(code, owner));
        rowEl.appendChild(btn);
      }
      board.appendChild(rowEl);
    }
    this.grid.appendChild(board);

    // Fingers bound off the drawn board (e.g. shift, arrows), and the
    // one-hand thumb when it is set to none, still need a handle.
    const extras = this.allCells().filter((id) => {
      const code = this.getCode(b, id);
      return code === null || !ON_BOARD.has(code);
    });
    if (extras.length > 0) {
      const row = document.createElement('div');
      row.className = 'kb-extra';
      for (const id of extras) {
        const code = this.getCode(b, id);
        const btn = document.createElement('button');
        btn.className = 'kb-key';
        btn.textContent = `${this.cellName(id)}: ${code === null ? 'none' : this.label(code)}`;
        style(btn, id);
        btn.addEventListener('click', () => (this.capturing === id ? this.endCapture() : this.startCapture(id)));
        row.appendChild(btn);
      }
      this.grid.appendChild(row);
    }
  }
}
