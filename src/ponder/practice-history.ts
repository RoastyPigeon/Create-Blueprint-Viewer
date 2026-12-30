import { editAction } from '../edit/shortcuts.ts';

type Direction = 'undo' | 'redo';

// An auto-focused, untouched search field is a convenience for the next cue.
// After the learner edits it, native text undo owns the shortcut again.
const automatic = new WeakSet<Element>();
export function focusPracticeSearch(field: HTMLElement) {
  if (!automatic.has(field)) {
    automatic.add(field);
    field.addEventListener('input', () => automatic.delete(field), { once: true });
  }
  field.focus({ preventScroll: true });
}

// Only commit steps that actually changed the working copy. Rewind to the
// corresponding cue, so the exercise and undo stack cannot diverge.
export function practiceHistory() {
  const edits: number[] = [];
  let redoUntil = 0;
  return {
    record(step: number, before: number, after: number) {
      if (after === before + 1) {
        edits.length = before;
        edits[before] = step;
        redoUntil = 0;
      }
    },
    reset() {
      edits.length = redoUntil = 0;
    },
    step(action: Direction, cursor: number) {
      if (action === 'undo') {
        const step = edits[cursor - 1];
        if (step !== undefined) redoUntil = Math.max(redoUntil, cursor);
        return step;
      }
      return cursor < redoUntil && edits[cursor] !== undefined ? edits[cursor] + 1 : undefined;
    },
    canRedo(cursor: number) {
      return cursor < redoUntil && edits[cursor] !== undefined;
    },
  };
}

// Step navigation owns history during guided practice only. Don't capture
// text editing or let keyboard shortcuts leak into the underlying editor.
export function practiceCommand(event: Event, perform: (action: Direction) => void) {
  const hit = event.target as Element | null;
  if (!event.isTrusted || !hit?.closest || hit.closest('dialog[open].edit-dialog')) return false;
  if (
    hit.closest('input,textarea,select,[contenteditable=true]') &&
    !(automatic.has(hit) && hit.matches('input[type=search]:placeholder-shown'))
  )
    return false;
  let command: Direction | undefined;
  if (event.type === 'keydown') {
    const action = editAction(event as KeyboardEvent);
    if (action === 'undo' || action === 'redo') command = action;
    if (action === 'redoAlt') command = 'redo';
  } else if (event.type === 'click') {
    if (hit.closest('#edit-undo')) command = 'undo';
    if (hit.closest('#edit-redo')) command = 'redo';
  }
  if (!command) return false;
  event.stopImmediatePropagation();
  event.preventDefault();
  if (!(event as KeyboardEvent).repeat) perform(command);
  return true;
}
