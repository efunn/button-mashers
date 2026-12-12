import type { GameConfig } from '../config/types';
import type { FingerSlot, Hand, Finger, KeyBindings, ModeSelection } from '../core/types';
import { FINGERS, HANDS, slotKey } from '../core/types';

export type { KeyBindings };

/** The config's bindings (the "default" controls preset). */
export function bindingsFromConfig(cfg: GameConfig): KeyBindings {
  return {
    keys: { l: { ...cfg.keys.l }, r: { ...cfg.keys.r } },
    singleHandThumbKey: cfg.modes.singleHandThumbKey,
  };
}

/** code -> slot lookup (both-hands layout). */
export function buildCodeMap(b: KeyBindings): Map<string, FingerSlot> {
  const map = new Map<string, FingerSlot>();
  for (const hand of HANDS) {
    for (const finger of FINGERS) {
      map.set(b.keys[hand][finger], { hand, finger });
    }
  }
  return map;
}

/**
 * The key code for a slot under a given mode: in single-hand modes the
 * played hand's thumb moves to the single-hand thumb key (if any);
 * ten-finger (both hands) keeps the bound thumb keys.
 */
export function effectiveCodeForSlot(b: KeyBindings, mode: ModeSelection, slot: FingerSlot): string {
  const playedHand: Hand | null = mode.hands === 'left' ? 'l' : mode.hands === 'right' ? 'r' : null;
  if (b.singleHandThumbKey && playedHand !== null && slot.hand === playedHand && slot.finger === 't') {
    return b.singleHandThumbKey;
  }
  return b.keys[slot.hand][slot.finger];
}

/** code -> slot lookup for a mode. The replaced thumb key is unmapped. */
export function buildEffectiveCodeMap(b: KeyBindings, mode: ModeSelection): Map<string, FingerSlot> {
  const map = new Map<string, FingerSlot>();
  for (const hand of HANDS) {
    for (const finger of FINGERS) {
      const slot: FingerSlot = { hand, finger };
      map.set(effectiveCodeForSlot(b, mode, slot), slot);
    }
  }
  return map;
}

/** QWERTY fallback label for a KeyboardEvent.code. */
function fallbackLabel(code: string): string {
  if (code === 'Space') return '_';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `n${code.slice(6)}`;
  const named: Record<string, string> = {
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    ShiftLeft: 'lshift',
    ShiftRight: 'rshift',
    ControlLeft: 'lctrl',
    ControlRight: 'rctrl',
    AltLeft: 'lalt',
    AltRight: 'ralt',
    MetaLeft: 'lcmd',
    MetaRight: 'rcmd',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
  };
  return named[code] ?? code;
}

type LayoutMap = { get(code: string): string | undefined };
let layoutMapPromise: Promise<LayoutMap | null> | null = null;

/** The Keyboard API layout map where available (cached). */
function getLayoutMap(): Promise<LayoutMap | null> {
  if (!layoutMapPromise) {
    const kbd = (navigator as { keyboard?: { getLayoutMap(): Promise<LayoutMap> } }).keyboard;
    layoutMapPromise = kbd?.getLayoutMap ? kbd.getLayoutMap().catch(() => null) : Promise.resolve(null);
  }
  return layoutMapPromise;
}

/** Display label for one code given an (optional) layout map. */
export function labelForCode(code: string, layout: LayoutMap | null = null): string {
  // Space always displays as '_' (a layout map would return ' ').
  if (code === 'Space') return '_';
  const label = (layout?.get(code) ?? fallbackLabel(code)).toUpperCase();
  return label.trim() === '' ? fallbackLabel(code) : label;
}

const FINGER_NAMES: Record<Finger, string> = {
  t: 'thumb',
  i: 'index',
  m: 'middle',
  r: 'ring',
  l: 'little',
};
const HAND_NAMES: Record<Hand, string> = { l: 'left', r: 'right' };

export function describeSlot(slot: FingerSlot): string {
  return `${HAND_NAMES[slot.hand]} ${FINGER_NAMES[slot.finger]}`;
}

export { slotKey };

/** A synchronous code -> label function backed by the layout map. */
export async function keyLabeller(): Promise<(code: string) => string> {
  const layout = await getLayoutMap();
  return (code) => labelForCode(code, layout);
}
