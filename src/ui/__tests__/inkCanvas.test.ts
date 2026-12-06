import { afterEach, describe, expect, it, vi } from 'vitest';
import { heldSheet } from '../inkCanvas';

/** The DOM ink's sheets are held as bitmaps (ink-moments spec §6.3): an
 *  image left unused is un-decoded by the browser, and the next draw decodes
 *  the whole sheet on the main thread. */
describe('heldSheet', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const image = {} as HTMLImageElement;

  it('holds a loaded sheet as a bitmap', async () => {
    const bitmap = {} as ImageBitmap;
    const make = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal('createImageBitmap', make);
    await expect(heldSheet(image)).resolves.toBe(bitmap);
    expect(make).toHaveBeenCalledWith(image);
  });
  it('draws from the image where there is no createImageBitmap', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    await expect(heldSheet(image)).resolves.toBe(image);
  });
  it('draws from the image when the bitmap cannot be made', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('no')));
    await expect(heldSheet(image)).resolves.toBe(image);
  });
  it('a sheet that failed to load stays failed, and no bitmap is asked for', async () => {
    const make = vi.fn();
    vi.stubGlobal('createImageBitmap', make);
    await expect(heldSheet(null)).resolves.toBeNull();
    expect(make).not.toHaveBeenCalled();
  });
});
