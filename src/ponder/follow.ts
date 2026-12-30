import { Box3, Color, Matrix4, Vector3, type Ray } from 'three';
import type { Viewer } from '../renderer.ts';
import type { Vec } from '../edit/region.ts';
import { SelectionHighlight } from '../selection-highlight.ts';
import { phone } from '../ui/phone.ts';

export type Follow = ReturnType<typeof followLesson>;

// Callouts and the active mouse target may refer to the same cell. Only
// rebuild the GPU batch when membership changes, never to follow the camera.
export function lessonBoxes() {
  const selection = new SelectionHighlight(new Color(0xffdd80), new Color(0x50310e));
  const slots = { aim: [] as readonly Vec[], labels: [] as readonly Vec[] };
  let key = '';
  return {
    selection,
    // The guide draws a full cell through the shell. A click inside that cell
    // must reach the same block, even when the normal model hit is its cover.
    hit(ray: Ray) {
      const box = new Box3(),
        point = new Vector3();
      let nearest = Infinity,
        cell: Vec | undefined;
      for (const pos of slots.labels) {
        box.min.set(...pos);
        box.max.copy(box.min).addScalar(1);
        if (!ray.intersectBox(box, point)) continue;
        const distance = point.distanceToSquared(ray.origin);
        if (distance < nearest) {
          nearest = distance;
          cell = pos;
        }
      }
      return cell;
    },
    set(slot: keyof typeof slots, cells: readonly Vec[]) {
      if (!slots[slot].length && !cells.length) return false;
      slots[slot] = cells;
      const unique = new Map([...slots.aim, ...slots.labels].map((p) => [p.join(','), p]));
      const next = [...unique.keys()].sort().join(';');
      if (key === next) return false;
      key = next;
      selection.selectBoxes(Array.from(unique.values(), (min) => ({ min, max: min.map((v) => v + 1) })));
      return true;
    },
  };
}

// A demo or control explanation has a fixed camera. Only release our own lock:
// a walkthrough can end while another mode (e.g. walking) owns the controls.
export function lessonCamera(controls: { enabled: boolean }) {
  let previous: boolean | undefined;
  function lock() {
    previous ??= controls.enabled;
    controls.enabled = false;
  }
  function release() {
    if (previous === undefined) return;
    controls.enabled = previous;
    previous = undefined;
  }
  lock();
  return {
    lock,
    release,
    get locked() {
      return previous !== undefined;
    },
  };
}

// A lesson can be inside an iframe while its player is in the parent.
// Read controls from the lesson document, and paint in the same frame as WebGL.
export function followLesson(
  viewer: Viewer,
  root: HTMLElement,
  bar: HTMLElement,
  position: () => void,
  pick?: (event: PointerEvent, cell?: Vec) => boolean
) {
  const canvas = viewer.renderer.domElement;
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  const boxes = lessonBoxes();
  const cameraInput = lessonCamera(viewer.controls);
  // Limit the wheel guard to the 3D surface. Lists, cards, the recipe tree
  // and the lesson player have their own scrolling/zooming behavior.
  window.addEventListener(
    'wheel',
    (event) => {
      if (!cameraInput.locked || event.target !== canvas) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { ...options, passive: false }
  );
  const view = new Matrix4(),
    projection = new Matrix4();
  let scheduled = 0,
    updating = false,
    drawing = false;
  const watched = new Set<Element>();
  function refresh() {
    if (updating || !root.isConnected || events.signal.aborted) return;
    cancelAnimationFrame(scheduled);
    scheduled = 0;
    updating = true;
    try {
      position();
    } finally {
      updating = false;
    }
  }
  function invalidate() {
    if (!scheduled && !events.signal.aborted) scheduled = requestAnimationFrame(refresh);
  }
  let focused: Element | undefined;
  const layout = new ResizeObserver((entries) => {
    // Only re-reveal a target on a change in available space. Ordinary scrolling
    // must stay under the player's control, including when the row is very tall.
    const node = focused;
    if (node && entries.some(({ target }) => target !== node && target.contains(node)))
      node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    refresh();
  });
  // Moving a floating panel doesn't resize it or its highlighted child.
  const motion = new MutationObserver(refresh);
  let panel: Element | null = null;
  function watch(elements: readonly Element[], focus?: Element) {
    focused = focus;
    const nextPanel = elements.map((e) => e.closest('#selection-card, .block-menu')).find(Boolean) ?? null;
    if (panel !== nextPanel) {
      motion.disconnect();
      panel = nextPanel;
      if (panel) motion.observe(panel, { attributes: true, attributeFilter: ['style'] });
    }
    const active = new Set([canvas, bar, ...elements]);
    for (const node of watched)
      if (!active.has(node)) {
        layout.unobserve(node);
        watched.delete(node);
      }
    for (const node of active)
      if (!watched.has(node)) {
        layout.observe(node);
        watched.add(node);
      }
  }
  watch([]);
  window.addEventListener('resize', invalidate, options);
  window.addEventListener('scroll', invalidate, options);
  if (phone && window.frameElement) {
    const viewport = window.parent.visualViewport;
    viewport?.addEventListener('resize', invalidate, options);
    viewport?.addEventListener('scroll', invalidate, options);
  }
  for (const type of ['input', 'change', 'click', 'toggle', 'transitionend']) {
    window.addEventListener(
      type,
      (e) => {
        if (!root.contains(e.target as Node)) invalidate();
      },
      options
    );
  }
  // Async search, recipe rows and recreated controls can change position
  // without resizing the viewport. Ignore text counters and tutorial writes.
  const changes = new MutationObserver((records) => {
    if (
      records.some(
        (r) => !root.contains(r.target) && [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1)
      )
    )
      invalidate();
  });
  changes.observe(document.body, { childList: true, subtree: true });
  function dispose() {
    if (events.signal.aborted) return;
    events.abort();
    cancelAnimationFrame(scheduled);
    cameraInput.release();
    motion.disconnect();
    layout.disconnect();
    changes.disconnect();
    const visible = boxes.selection.visible;
    boxes.selection.dispose();
    if (viewer.sceneOverlay === overlay) {
      viewer.sceneOverlay = undefined;
      if (visible && canvas.isConnected) viewer.requestDraw();
    }
  }
  const overlay = {
    dispose,
    click: pick
      ? (event: PointerEvent, ray: Ray) =>
          !cameraInput.locked && !events.signal.aborted && pick(event, boxes.hit(ray))
      : undefined,
    render() {
      if (drawing || !root.isConnected) return;
      drawing = true;
      try {
        const camera = viewer.camera;
        if (
          scheduled ||
          !view.equals(camera.matrixWorldInverse) ||
          !projection.equals(camera.projectionMatrix)
        ) {
          view.copy(camera.matrixWorldInverse);
          projection.copy(camera.projectionMatrix);
          refresh();
        }
        boxes.selection.render(viewer.renderer, camera);
      } finally {
        drawing = false;
      }
    },
  };
  viewer.sceneOverlay = overlay;
  return {
    watch,
    cameraInput,
    dispose,
    invalidate,
    mark(slot: 'aim' | 'labels', cells: readonly Vec[]) {
      if (!events.signal.aborted && boxes.set(slot, cells) && !drawing) viewer.requestDraw();
    },
  };
}
