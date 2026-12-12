import type { GameConfig } from '../config/types';
import type { Finger, Hand, KeyBindings, ModeSelection } from '../core/types';
import { activeSlots } from '../core/trialGen';
import { bindingsFromConfig, describeSlot } from '../input/inputMap';
import { loadControls, saveControls } from '../data/store';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

/** A rebindable cell: one finger slot. */
type CellId = `${Hand}.${Finger}`;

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

type Keys = KeyBindings['keys'];

function cloneKeys(k: Keys): Keys {
  return { l: { ...k.l }, r: { ...k.r } };
}

/**
 * Desktop "controls" section: a drawn keyboard showing each finger's key.
 * Click a coloured key to pick up that finger, then press (or click) its
 * new key; a key already in use swaps. Every finger keeps its own key in
 * every mode; in one-hand modes the config's single-hand thumb key (Space)
 * also presses the played thumb, shown dashed. Keys the selected mode
 * doesn't play are dimmed. "reset" returns to the config's keys.
 * Persisted in localStorage.
 */
export class ControlsUI {
  /** null = the config's default keys. */
  private custom: Keys | null = null;
  private capturing: CellId | null = null;
  private readonly grid = el<HTMLElement>('key-grid');
  private readonly resetBtn = el<HTMLButtonElement>('controls-reset');
  private label: (code: string) => string = (c) => c;
  /** The lobby's current mode: keys it doesn't use are drawn dimmed. */
  private mode: ModeSelection | null = null;
  onChange: ((b: KeyBindings) => void) | null = null;
  /** Fired when key capture starts/stops (game keys must be ignored). */
  onCapture: ((capturing: boolean) => void) | null = null;

  constructor(private readonly cfg: GameConfig, mobile: boolean) {
    const stored = loadControls();
    if (stored?.preset === 'custom' && stored.bindings && this.valid(stored.bindings.keys)) {
      this.custom = cloneKeys(stored.bindings.keys);
    }

    el<HTMLElement>('controls-wrap').classList.toggle('hidden', mobile);
    this.resetBtn.addEventListener('click', () => {
      this.cancelCapture();
      this.custom = null;
      this.commit();
    });

    window.addEventListener('keydown', (e) => this.onKey(e), true);
    window.addEventListener('keyup', (e) => {
      if (this.capturing !== null) e.preventDefault();
    }, true);
    this.render();
  }

  get bindings(): KeyBindings {
    const b = bindingsFromConfig(this.cfg);
    if (this.custom) b.keys = cloneKeys(this.custom);
    return b;
  }

  setMode(mode: ModeSelection): void {
    this.mode = mode;
    this.render();
  }

  setLabeller(label: (code: string) => string): void {
    this.label = label;
    this.render();
  }

  /** Drop any picked-up finger (e.g. when the menu closes). */
  cancelCapture(): void {
    if (this.capturing !== null) this.endCapture();
  }

  /** Stored custom keys must bind 10 distinct codes. */
  private valid(keys: Keys): boolean {
    try {
      const codes = this.allCells().map((id) => this.getCode(keys, id));
      return codes.every((c) => typeof c === 'string' && c !== '') && new Set(codes).size === codes.length;
    } catch {
      return false;
    }
  }

  private split(id: CellId): [Hand, Finger] {
    return id.split('.') as [Hand, Finger];
  }

  private getCode(keys: Keys, id: CellId): string {
    const [hand, finger] = this.split(id);
    return keys[hand][finger];
  }

  private cellName(id: CellId): string {
    const [hand, finger] = this.split(id);
    return describeSlot({ hand, finger });
  }

  private allCells(): CellId[] {
    const ids: CellId[] = [];
    for (const { hand, fingers } of ROWS) for (const f of fingers) ids.push(`${hand}.${f}`);
    return ids;
  }

  /** The played thumb in a one-hand mode (the extra thumb key's finger). */
  private playedThumb(): CellId | null {
    if (!this.mode || this.mode.hands === 'both') return null;
    return this.mode.hands === 'left' ? 'l.t' : 'r.t';
  }

  /** Fingers the selected mode plays (all of them before a mode is known). */
  private usedCells(): Set<CellId> {
    if (!this.mode) return new Set(this.allCells());
    return new Set(activeSlots(this.mode, this.cfg).map((s) => `${s.hand}.${s.finger}` as CellId));
  }

  private startCapture(id: CellId): void {
    this.capturing = id;
    (document.activeElement as HTMLElement | null)?.blur();
    this.onCapture?.(true);
    this.render();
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
    // Unbindable keys are ignored; the finger stays picked up.
    if (RESERVED.has(e.code) || e.code === '') return;
    this.assign(id, e.code);
  }

  /** Bind `code` to a finger; a finger already holding it takes the old key. */
  private assign(id: CellId, code: string): void {
    const keys = cloneKeys(this.bindings.keys);
    const old = this.getCode(keys, id);
    const other = this.allCells().find((c) => c !== id && this.getCode(keys, c) === code);
    const [hand, finger] = this.split(id);
    if (other) {
      const [oh, of] = this.split(other);
      keys[oh][of] = old;
    }
    keys[hand][finger] = code;
    this.custom = keys;
    this.capturing = null;
    this.onCapture?.(false);
    this.commit();
  }

  private commit(): void {
    saveControls(this.custom ? { preset: 'custom', bindings: this.bindings } : { preset: 'default' });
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
    this.resetBtn.disabled = this.custom === null;
    const b = this.bindings;
    const owners = new Map<string, CellId>();
    for (const id of this.allCells()) owners.set(this.getCode(b.keys, id), id);
    const used = this.usedCells();
    // One-hand modes: the extra thumb key (Space) presses the played thumb
    // too, unless some finger is bound to it directly.
    const thumb = this.playedThumb();
    const alias = thumb && b.singleHandThumbKey && !owners.has(b.singleHandThumbKey) ? b.singleHandThumbKey : null;

    const style = (btn: HTMLButtonElement, id: CellId, isAlias = false): void => {
      const [hand, finger] = this.split(id);
      // Bound but not played in the selected mode (the idle hand, unused
      // fingers): still rebindable, but dimmed.
      btn.classList.toggle('inactive', !used.has(id));
      btn.style.setProperty('--finger-color', this.cfg.visuals.fingerColors[finger]);
      btn.classList.add('bound', isAlias ? 'one-hand' : this.cfg.visuals.handShapes[hand]);
      btn.classList.toggle('capturing', !isAlias && this.capturing === id);
      btn.title = isAlias ? `${this.cellName(id)} (also)` : this.cellName(id);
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
        let owner = owners.get(code);
        if (owner) style(btn, owner);
        else if (code === alias && thumb) {
          style(btn, thumb, true);
          owner = thumb; // clicking the extra key picks up the thumb itself
        }
        if (RESERVED.has(code)) btn.classList.add('reserved');
        btn.addEventListener('click', () => this.onBoardClick(code, owner));
        rowEl.appendChild(btn);
      }
      board.appendChild(rowEl);
    }
    this.grid.appendChild(board);

    // Fingers bound off the drawn board (e.g. shift, arrows) still need a handle.
    const extras = this.allCells().filter((id) => !ON_BOARD.has(this.getCode(b.keys, id)));
    if (extras.length > 0) {
      const row = document.createElement('div');
      row.className = 'kb-extra';
      for (const id of extras) {
        const btn = document.createElement('button');
        btn.className = 'kb-key';
        btn.textContent = `${this.cellName(id)}: ${this.label(this.getCode(b.keys, id))}`;
        style(btn, id);
        btn.addEventListener('click', () => (this.capturing === id ? this.endCapture() : this.startCapture(id)));
        row.appendChild(btn);
      }
      this.grid.appendChild(row);
    }
  }
}
