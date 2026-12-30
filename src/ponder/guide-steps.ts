import type { Callout } from './callouts.ts';
import type { GuideSubject } from './guide-targets.ts';

export type GuideControl = {
  scope: string;
  observe?: string;
  focus: string | ((scope: HTMLElement) => string);
  scrollTip?: (direction: '上' | '下') => string;
};

export type Hint = [
  selector: string | GuideControl,
  tip: string | ((preview: boolean) => string),
  done?: () => boolean,
  interaction?: 'read' | 'trial' | 'pick' | 'access' | 'visit',
  markers?: Callout[] | GuideSubject,
];

// A visit hands control to a toggleable mode until the player leaves it.
// Do not intercept its inputs or run the exit action again on the same key.
export function returnFromVisit(control: HTMLElement, busy: () => boolean, back: () => void) {
  let frame = 0;
  const pending = () => control.getAttribute('aria-pressed') === 'true' || busy();
  const changed = new MutationObserver(() => {
    if (pending() || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (pending()) return;
      dispose();
      if (control.isConnected && !document.querySelector('dialog[open]')) back();
    });
  });
  function dispose() {
    changed.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('pagehide', dispose);
  }
  changed.observe(control, { attributes: true, attributeFilter: ['aria-pressed'] });
  // An edit can still be rendering when the user presses Escape.
  changed.observe(document.getElementById('busy')!, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('pagehide', dispose, { once: true });
  return dispose;
}

// Only omit already-open UI on entry. Keep this list fixed for the whole
// visit so completing an action cannot remove it from the back/forward path.
export function guideSteps(hints: Hint[]) {
  return hints.filter((hint, i) => i === hints.length - 1 || hint[3] !== 'access' || !hint[2]?.());
}

// Manual navigation always moves one page. Acting on a real control can
// satisfy multiple steps (e.g. right-click opens the block menu directly).
export function guidePage(hints: Hint[], requested: number, followAction: boolean) {
  const last = hints.length - 1;
  let page = Math.min(last, Math.max(0, requested));
  if (followAction) while (page < last && hints[page][2]?.()) page++;
  let action = 0;
  while (action < page && hints[action][2]?.() !== false) action++;
  return { page, action };
}
