/** One press, one owner. A drag stays a drag even if it returns to the starting pixel. */
type Press = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'button'>;
export function dragged(a: Pick<Press, 'clientX' | 'clientY'>, b: Pick<Press, 'clientX' | 'clientY'>) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) > 4;
}
export class PointerIntent {
  private press?: Press;
  start({ pointerId, clientX, clientY, button }: Press) {
    this.press = this.press || ![0, 2].includes(button) ? undefined : { pointerId, clientX, clientY, button };
  }
  cancel() {
    this.press = undefined;
  }
  move(e: Press) {
    const p = this.press;
    if (p && (p.pointerId !== e.pointerId || dragged(p, e))) this.cancel();
  }
  release(e: Press) {
    this.move(e);
    const click = this.press?.button === e.button;
    this.cancel();
    return click;
  }
}
