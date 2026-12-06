// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boxesTouch, createHeaderDuck, HEADER_DUCK_PAD_PX, HEADER_DUCKED_ATTR, headerCovered, type Box } from '../headerDuck';

const header: Box = { left: 580, right: 700, top: 16, bottom: 62 };
/** A word's box: centred on (x, y), `w` wide, one 52px line and a bit. */
const word = (x: number, y: number, w = 104): Box => ({ left: x - w / 2, right: x + w / 2, top: y - 31, bottom: y + 31 });

describe('boxesTouch', () => {
  it('is true for boxes that overlap and false for boxes apart on either axis', () => {
    expect(boxesTouch({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 5, right: 15, top: 5, bottom: 15 }, 0)).toBe(true);
    expect(boxesTouch({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 20, right: 30, top: 0, bottom: 10 }, 0)).toBe(false);
    expect(boxesTouch({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 0, right: 10, top: 20, bottom: 30 }, 0)).toBe(false);
  });
  it('counts a near miss inside the pad as touching, on every side', () => {
    const box: Box = { left: 100, right: 200, top: 100, bottom: 200 };
    const beside: Box = { left: 205, right: 300, top: 100, bottom: 200 };
    const below: Box = { left: 100, right: 200, top: 205, bottom: 300 };
    for (const other of [beside, below]) {
      expect(boxesTouch(box, other, 0)).toBe(false);
      expect(boxesTouch(box, other, 6)).toBe(true);
      expect(boxesTouch(other, box, 6)).toBe(true);
    }
  });
});

describe('headerCovered (ink-miss spec §5)', () => {
  it('a centre-lane word covers the header from the moment it spawns at the top edge', () => {
    expect(headerCovered([word(640, 0)], header)).toBe(true);
  });
  it('and for as long as any of it is level with the header, pad included', () => {
    // The word's top edge is y - 31; the header's bottom is 62.
    expect(headerCovered([word(640, 62 + 31 + HEADER_DUCK_PAD_PX - 1)], header)).toBe(true);
    expect(headerCovered([word(640, 62 + 31 + HEADER_DUCK_PAD_PX)], header)).toBe(false);
  });
  it('a word in a neighbouring lane does not, at the reference width', () => {
    // 1280 wide: lanes at 0.32 and 0.68 are 410 and 870.
    expect(headerCovered([word(410, 0, 208), word(870, 0, 208)], header)).toBe(false);
  });
  it('but a wide one does: it is the boxes that are judged, not the lane', () => {
    expect(headerCovered([word(410, 0, 360)], header)).toBe(true);
  });
  it('nothing airborne covers nothing', () => {
    expect(headerCovered([], header)).toBe(false);
  });
});

describe('createHeaderDuck', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  function mount(): { host: HTMLElement; wave: HTMLElement } {
    document.body.innerHTML = '<div class="game-screen"><div class="pixi-host"></div><div class="hud"><div class="hud-wave"></div></div></div>';
    const host = document.querySelector<HTMLElement>('.pixi-host')!;
    const wave = document.querySelector<HTMLElement>('.hud-wave')!;
    const rect = (b: Box): DOMRect => ({ ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top, toJSON: () => b }) as DOMRect;
    // The host sits 40px down the page: the duck must work in canvas px.
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect({ left: 0, right: 1280, top: 40, bottom: 728 }));
    vi.spyOn(wave, 'getBoundingClientRect').mockReturnValue(rect({ left: 580, right: 700, top: 56, bottom: 102 }));
    return { host, wave };
  }

  it('ducks the header while a word is under it and puts it back when the word is clear', () => {
    const { host, wave } = mount();
    const duck = createHeaderDuck(host);
    duck.update([]);
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(false);
    duck.update([word(640, 0)]);
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(true);
    duck.update([word(640, 60)]);
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(true);
    duck.update([word(640, 140)]);
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(false);
  });

  it('stays ducked for a second word arriving as the first leaves', () => {
    const { host, wave } = mount();
    const duck = createHeaderDuck(host);
    duck.update([word(640, 60)]);
    duck.update([word(640, 300), word(640, 0)]);
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(true);
  });

  it('is put back at once when the word under it is killed', () => {
    const { host, wave } = mount();
    const duck = createHeaderDuck(host);
    duck.update([word(640, 20)]);
    duck.update([]);
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(false);
  });

  it('measures nothing while every word is below the header', () => {
    const { host, wave } = mount();
    const duck = createHeaderDuck(host);
    duck.update([word(640, 0)]); // the first look learns how far down the header reaches
    const measured = vi.mocked(wave.getBoundingClientRect).mock.calls.length;
    for (let y = 200; y < 688; y += 40) duck.update([word(640, y), word(192, y)]);
    expect(vi.mocked(wave.getBoundingClientRect).mock.calls.length).toBe(measured);
    expect(host.getBoundingClientRect).toHaveBeenCalledTimes(measured);
  });

  it('release puts the header back', () => {
    const { host, wave } = mount();
    const duck = createHeaderDuck(host);
    duck.update([word(640, 0)]);
    duck.release();
    expect(wave.hasAttribute(HEADER_DUCKED_ATTR)).toBe(false);
  });

  it('does nothing, and throws nothing, when there is no header to duck', () => {
    document.body.innerHTML = '<div class="game-screen"><div class="pixi-host"></div></div>';
    const duck = createHeaderDuck(document.querySelector<HTMLElement>('.pixi-host')!);
    expect(() => { duck.update([word(640, 0)]); duck.release(); }).not.toThrow();
  });

  it('index.css takes the ducked header off screen with no transition out', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = css.match(/\.hud-wave\[data-ducked\]\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/opacity:\s*0/);
    expect(rule).toMatch(/transition:\s*none/);
  });
});
