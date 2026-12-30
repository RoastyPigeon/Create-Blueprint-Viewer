import { el } from '../ui/elements.ts';

// Losing a pointer we actually captured pauses the session. A denied request
// keeps the original drag-to-look fallback available.
export function walkPointer(canvas: HTMLCanvasElement, lost: () => void, signal: AbortSignal) {
  const doc = canvas.ownerDocument;
  let generation = 0;
  let wanted = false;
  let captured = false;
  const owns = () => doc.pointerLockElement === canvas;
  doc.addEventListener(
    'pointerlockchange',
    () => {
      if (owns()) {
        if (!wanted) doc.exitPointerLock();
        else captured = true;
      } else if (captured) {
        captured = false;
        lost();
      }
    },
    { signal }
  );
  return {
    async acquire() {
      const request = ++generation;
      wanted = true;
      if (owns()) {
        captured = true;
        return;
      }
      if (!canvas.requestPointerLock) return;
      try {
        await canvas.requestPointerLock({ unadjustedMovement: true });
      } catch {
        if (generation !== request || doc.pointerLockElement) return;
        try {
          await canvas.requestPointerLock();
        } catch {
          /* Drag-to-look when capture is unavailable. */
        }
      }
      if (generation === request && owns()) captured = true;
    },
    release() {
      generation++;
      wanted = captured = false;
      if (owns()) doc.exitPointerLock();
    },
  };
}

/** Preserve the frame while a screenshot tool owns focus. Show the prompt only
 * on return. The button, not the canvas, consumes the first click. */
export function walkResume(host: HTMLElement, resume: () => void, exit: () => void, signal: AbortSignal) {
  const panel = el('div', 'walk-resume');
  const card = el('section', 'walk-help-card');
  const title = el('strong', '', '漫游已暂停');
  const back = el('button', 'primary', '继续漫游');
  const leave = el('button', '', '退出漫游');
  back.type = leave.type = 'button';
  back.onclick = resume;
  leave.onclick = exit;
  card.setAttribute('aria-label', title.textContent!);
  card.append(title, back, leave);
  panel.append(card);
  panel.hidden = true;
  host.append(panel);
  let interrupted = false;
  const sync = () => {
    panel.hidden = !interrupted || document.hidden || !document.hasFocus();
  };
  window.addEventListener('focus', sync, { signal });
  window.addEventListener('blur', sync, { signal });
  document.addEventListener('visibilitychange', sync, { signal });
  signal.addEventListener('abort', () => panel.remove(), { once: true });
  return (show: boolean) => {
    interrupted = show;
    sync();
  };
}
