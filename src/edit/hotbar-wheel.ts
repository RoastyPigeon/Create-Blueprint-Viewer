/** One mouse notch moves one slot. A touchpad emits many small pixel events
 * for the same gesture, so switch immediately and accumulate the rest. */
export function hotbarWheel() {
  let direction = 0;
  let lastTime = -Infinity;
  let pixels = 0;
  return (event: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'timeStamp'>) => {
    const { deltaMode, deltaY, timeStamp } = event;
    const step = Math.sign(deltaY);
    if (!step) return 0;
    const newGesture = timeStamp - lastTime > 150 || step !== direction;
    direction = step;
    lastTime = timeStamp;
    if (newGesture || deltaMode !== 0 || Math.abs(deltaY) >= 40) {
      pixels = 0;
      return step;
    }
    pixels += Math.abs(deltaY);
    if (pixels < 60) return 0;
    pixels -= 60;
    return step;
  };
}
