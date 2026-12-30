// Only tutorial-owned layers use these transitions. Hit testing and the
// playback clock never wait for an old annotation to finish fading out.
function moving(node: Element) {
  return (
    node.isConnected &&
    !node.ownerDocument.hidden &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !node.closest('.ponder-scrubbing')
  );
}

// Apply once on insertion. A mark created by scrubbing must stay visible
// when the thumb is released, without replaying its entrance.
export function enterMark(node: Element) {
  node.classList.toggle('ponder-enter', moving(node));
}

export function fadeOut(node: Element, done = () => node.remove()) {
  if (!moving(node)) return done();
  const fade = node.animate([{ opacity: 0 }], { duration: 145, easing: 'ease-out' });
  fade.onfinish = fade.oncancel = done;
}

export function dismissGuide(root: HTMLElement) {
  root.inert = true;
  root.classList.remove('ponder-guide');
  root.classList.add('ponder-guide-out');
  fadeOut(root);
}

// Treat all synchronous edits to a caption as a single change, including
// challenge hints and correction messages. Never animate the live time counter.
export function captions(...nodes: HTMLElement[]) {
  for (const node of nodes) {
    let text = node.textContent;
    let effect: Animation | undefined;
    new MutationObserver(() => {
      if (text === node.textContent) return;
      text = node.textContent;
      effect?.cancel();
      if (moving(node))
        effect = node.animate(
          [
            { opacity: 0, translate: '0 4px' },
            { opacity: 1, translate: '0 0' },
          ],
          { duration: 190, easing: 'ease-out' }
        );
    }).observe(node, { childList: true });
  }
}

// While seeking, every frame should show just the requested step. Attach
// this to the lesson root (the two players live in different documents).
export function scrubMotion(root: HTMLElement, slider: HTMLInputElement, signal: AbortSignal) {
  const reset = () => {
    root.classList.remove('ponder-scrubbing');
    slider.ownerDocument.removeEventListener('pointerup', reset, true);
  };
  signal.addEventListener('abort', reset, { once: true });
  slider.addEventListener('pointerdown', () => {
    root.classList.add('ponder-scrubbing');
    for (const node of root.querySelectorAll('.ponder-enter')) node.classList.remove('ponder-enter');
    for (const effect of root.getAnimations({ subtree: true }))
      if (Number.isFinite(effect.effect?.getComputedTiming().endTime)) effect.finish();
    slider.ownerDocument.addEventListener('pointerup', reset, true);
  });
  slider.addEventListener('lostpointercapture', reset);
  slider.addEventListener('pointercancel', reset);
  slider.addEventListener('change', reset);
  slider.addEventListener('blur', reset);
}

// Keep the confirmation on the lesson layer, never on a real editor control.
export function feedback(root: HTMLElement, target?: HTMLElement) {
  if (!target || !moving(root) || !target.getClientRects().length) return;
  const box = target.getBoundingClientRect();
  const pulse = root.ownerDocument.createElement('span');
  pulse.className = 'ponder-feedback';
  pulse.setAttribute('aria-hidden', 'true');
  Object.assign(pulse.style, {
    left: box.left + 'px',
    top: box.top + 'px',
    width: box.width + 'px',
    height: box.height + 'px',
  });
  root.append(pulse);
  const effect = pulse.animate(
    [
      { opacity: 1, outlineOffset: '0px' },
      { opacity: 0, outlineOffset: '9px' },
    ],
    { duration: 310, easing: 'ease-out' }
  );
  effect.onfinish = effect.oncancel = () => pulse.remove();
}
