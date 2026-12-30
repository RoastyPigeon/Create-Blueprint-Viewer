/** Owns the graph's pointer and keyboard state. The tree controls layout and selection. */
export function graphNavigation(
  stage: HTMLElement,
  canvas: HTMLElement,
  overlay: HTMLElement,
  {
    measure,
    active,
    chooserOpen,
    placeCount,
    signal,
  }: {
    measure: () => { w: number; h: number };
    active: () => boolean;
    chooserOpen: () => boolean;
    placeCount: () => void;
    signal: AbortSignal;
  }
) {
  // A free canvas: the tree moves by a pan offset, not by scrolling, so it can be dragged any way even when it fits.
  let zoom = 1;
  let pan = { x: 0, y: 0 };
  function applyZoom() {
    canvas.style.transform = overlay.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
    stage.style.backgroundPosition = `${pan.x}px ${pan.y}px`;
    placeCount();
  }
  function setZoom(z: number, at?: { x: number; y: number }) {
    const next = Math.min(2, Math.max(0.25, z)),
      r = stage.getBoundingClientRect();
    const px = at ? at.x - r.left : r.width / 2,
      py = at ? at.y - r.top : r.height / 2;
    const cx = (px - pan.x) / zoom,
      cy = (py - pan.y) / zoom;
    zoom = next;
    pan = { x: px - cx * zoom, y: py - cy * zoom };
    applyZoom();
  }
  /** Top centre at this zoom (how a tree opens). */
  function home() {
    const size = measure(),
      r = stage.getBoundingClientRect();
    if (size.w > r.width - 8) zoom = Math.max(0.6, (r.width - 8) / size.w);
    pan = { x: Math.round((r.width - size.w * zoom) / 2), y: 0 };
    applyZoom();
  }
  function fitZoom() {
    const size = measure(),
      r = stage.getBoundingClientRect();
    if (!size.w) return;
    zoom = Math.min(1, Math.max(0.25, Math.min((r.width - 8) / size.w, (r.height - 8) / size.h)));
    pan = {
      x: Math.round((r.width - size.w * zoom) / 2),
      y: Math.round(Math.max(0, (r.height - size.h * zoom) / 2)),
    };
    applyZoom();
  }
  // Wheel zooms at the pointer (the root node's own wheel sets the batch count instead).
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const steps = (e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) / 100;
      setZoom(zoom * Math.pow(1.15, -Math.max(-3, Math.min(3, steps))), { x: e.clientX, y: e.clientY });
    },
    { passive: false, signal }
  );
  // Drag anywhere to pan, nodes included: past a few pixels it is a drag, and the click that ends it is dropped.
  let drag: { id: number; x: number; y: number; l: number; t: number; moved: boolean } | undefined,
    swallow = false;
  stage.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('input,select,textarea')) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, l: pan.x, t: pan.y, moved: false };
    },
    { signal }
  );
  stage.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 5) return;
        drag.moved = true;
        try {
          stage.setPointerCapture(e.pointerId);
        } catch {
          /* Pointer already gone. */
        }
        stage.classList.add('dragging');
        window.getSelection()?.removeAllRanges();
      }
      pan = { x: drag.l + dx, y: drag.t + dy };
      applyZoom();
    },
    { signal }
  );
  const endDrag = () => {
    if (drag?.moved) {
      swallow = true;
      setTimeout(() => {
        swallow = false;
      }, 0);
    }
    drag = undefined;
    stage.classList.remove('dragging');
  };
  stage.addEventListener('pointerup', endDrag, { signal });
  stage.addEventListener('pointercancel', endDrag, { signal });
  stage.addEventListener(
    'click',
    (e) => {
      if (swallow) {
        e.stopPropagation();
        e.preventDefault();
        swallow = false;
      }
    },
    { capture: true, signal }
  );
  // WASD (or the arrow keys) pans while the graph is showing; held keys glide. The 3D view's own WASD never sees them.
  const held = new Set<string>(),
    panKeys: Record<string, [number, number]> = {
      KeyW: [0, 1],
      KeyS: [0, -1],
      KeyA: [1, 0],
      KeyD: [-1, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
      ArrowLeft: [1, 0],
      ArrowRight: [-1, 0],
    };
  let glide = 0,
    glideAt = 0;
  const typing = (t: EventTarget | null) =>
    !!(t as HTMLElement | null)?.closest?.(
      'input,textarea,select,[contenteditable]:not([contenteditable="false"])'
    );
  const glideFrame = (now: number) => {
    glide = 0;
    if (!held.size || !active()) {
      held.clear();
      return;
    }
    const dt = Math.min(0.05, (now - glideAt) / 1000);
    glideAt = now;
    let dx = 0,
      dy = 0;
    for (const k of held) {
      dx += panKeys[k][0];
      dy += panKeys[k][1];
    }
    const speed = 700 * dt;
    pan = { x: pan.x + dx * speed, y: pan.y + dy * speed };
    applyZoom();
    glide = requestAnimationFrame(glideFrame);
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        !active() ||
        chooserOpen() ||
        !panKeys[e.code] ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        typing(e.target)
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      held.add(e.code);
      if (!glide) {
        glideAt = performance.now();
        glide = requestAnimationFrame(glideFrame);
      }
    },
    { capture: true, signal }
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (held.delete(e.code)) e.stopImmediatePropagation();
    },
    { capture: true, signal }
  );
  function stop() {
    held.clear();
    cancelAnimationFrame(glide);
    glide = 0;
    if (drag && stage.hasPointerCapture(drag.id)) stage.releasePointerCapture(drag.id);
    stage.classList.remove('dragging');
    drag = undefined;
    swallow = false;
  }
  signal.addEventListener('abort', stop, { once: true });
  window.addEventListener('blur', stop, { signal });

  return {
    applyZoom,
    home,
    fitZoom,
    stop,
    get zoom() {
      return zoom;
    },
    get x() {
      return pan.x;
    },
    resetZoom() {
      zoom = 1;
    },
    zoomBy(factor: number) {
      setZoom(zoom * factor);
    },
    fitOverflow() {
      const size = measure(),
        rect = stage.getBoundingClientRect();
      if (pan.x < 0 || pan.y < 0 || pan.x + size.w * zoom > rect.width || pan.y + size.h * zoom > rect.height)
        fitZoom();
    },
  };
}
