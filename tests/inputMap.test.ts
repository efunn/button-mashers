import { describe, expect, it } from 'vitest';
import { bindingsFromConfig, buildCodeMap, buildEffectiveCodeMap, effectiveCodeForSlot } from '../src/input/inputMap';
import { mode, testConfig } from './helpers';

const cfg = bindingsFromConfig(testConfig());

describe('effective key mapping (thumb keys + spacebar)', () => {
  it('both-hands mode: own keys only, Space unmapped', () => {
    const map = buildEffectiveCodeMap(cfg, mode({ hands: 'both' }));
    expect(map.get('KeyV')).toEqual({ hand: 'l', finger: 't' });
    expect(map.get('KeyN')).toEqual({ hand: 'r', finger: 't' });
    expect(map.has('Space')).toBe(false);
    expect([...map.entries()]).toEqual([...buildCodeMap(cfg).entries()]);
  });

  it('left-hand mode: Space AND KeyV both press the left thumb; right hand intact', () => {
    const m = mode({ hands: 'left' });
    const map = buildEffectiveCodeMap(cfg, m);
    expect(map.get('Space')).toEqual({ hand: 'l', finger: 't' });
    expect(map.get('KeyV')).toEqual({ hand: 'l', finger: 't' });
    expect(map.get('KeyN')).toEqual({ hand: 'r', finger: 't' }); // idle hand still recorded
    expect(map.get('KeyQ')).toEqual({ hand: 'l', finger: 'l' });
    // The shown key is always the finger's own key.
    expect(effectiveCodeForSlot(cfg, m, { hand: 'l', finger: 't' })).toBe('KeyV');
  });

  it('right-hand mode: Space and KeyN both press the right thumb', () => {
    const map = buildEffectiveCodeMap(cfg, mode({ hands: 'right' }));
    expect(map.get('Space')).toEqual({ hand: 'r', finger: 't' });
    expect(map.get('KeyN')).toEqual({ hand: 'r', finger: 't' });
    expect(map.get('KeyV')).toEqual({ hand: 'l', finger: 't' });
  });

  it('a rebound thumb key works alongside Space', () => {
    const k = { ...cfg, keys: { l: { ...cfg.keys.l }, r: { ...cfg.keys.r, t: 'KeyK' } } };
    const map = buildEffectiveCodeMap(k, mode({ hands: 'right' }));
    expect(map.get('KeyK')).toEqual({ hand: 'r', finger: 't' });
    expect(map.get('Space')).toEqual({ hand: 'r', finger: 't' });
    expect(map.has('KeyN')).toBe(false);
  });

  it('a finger bound to Space itself wins over the extra thumb key', () => {
    const k = { ...cfg, keys: { l: { ...cfg.keys.l }, r: { ...cfg.keys.r, i: 'Space' } } };
    const map = buildEffectiveCodeMap(k, mode({ hands: 'right' }));
    expect(map.get('Space')).toEqual({ hand: 'r', finger: 'i' });
  });

  it('respects a custom singleHandThumbKey, and null disables it', () => {
    expect(buildEffectiveCodeMap({ ...cfg, singleHandThumbKey: 'KeyB' }, mode({ hands: 'left' })).get('KeyB')).toEqual({ hand: 'l', finger: 't' });
    expect(buildEffectiveCodeMap({ ...cfg, singleHandThumbKey: null }, mode({ hands: 'left' })).has('Space')).toBe(false);
  });
});
