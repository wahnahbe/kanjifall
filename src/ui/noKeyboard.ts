/** Whether this device probably has no physical keyboard: its main pointer
 *  is a finger and nothing on it can hover. Both must hold, so a touchscreen
 *  laptop (a trackpad hovers) is not counted. A guess, never a gate: a tablet
 *  with a Bluetooth keyboard still answers true, and plays fine. False where
 *  there is no matchMedia to ask (jsdom, old engines). */
export function probablyNoKeyboard(): boolean {
  if (typeof matchMedia !== 'function') return false;
  return matchMedia('(pointer: coarse)').matches && matchMedia('(hover: none)').matches;
}
