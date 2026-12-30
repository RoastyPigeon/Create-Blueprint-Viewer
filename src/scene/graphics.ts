import { WebGLRenderer } from 'three';
import { Viewer } from '../renderer.ts';
import type { TextureSources } from './texture-sources.ts';

export type GraphicsFault = 'unsupported' | 'initialization' | 'lost' | 'restore';

// Probe the very canvas we will render into. Never allocate a second GPU context for detection.
export function createViewer(host: HTMLElement, textures?: TextureSources): Viewer | GraphicsFault {
  const canvas = document.createElement('canvas');
  const options = { antialias: true, alpha: false, powerPreference: 'high-performance' } as const;
  let gl: WebGL2RenderingContext | null;
  try {
    gl = canvas.getContext('webgl2', options) as WebGL2RenderingContext | null;
  } catch {
    return 'unsupported';
  }
  if (!gl) return 'unsupported';
  let renderer: WebGLRenderer | undefined;
  try {
    if (gl.isContextLost() || typeof ResizeObserver !== 'function') throw Error();
    renderer = new WebGLRenderer({ canvas, context: gl, ...options });
    return new Viewer(host, renderer, textures);
  } catch {
    // A partially constructed renderer can already own canvas listeners. Retire this canvas.
    try {
      renderer?.dispose();
    } catch {
      /* The driver may already be unavailable. */
    }
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      /* Optional extension. */
    }
    host.replaceChildren();
    return 'initialization';
  }
}

// Three restores its own GPU state on the canvas event. Keep the same scene, controls and edit history.
export function monitorGraphics(viewer: Viewer, notify: (fault?: GraphicsFault) => void) {
  const canvas = viewer.renderer.domElement;
  const context = viewer.renderer.getContext();
  const lifetime = new AbortController();
  let lost = false;
  let waiting = 0;
  function onLoss(event: Event) {
    event.preventDefault();
    if (lost) return;
    clearTimeout(waiting);
    lost = true;
    viewer.suspendDrawing(true);
    notify('lost');
  }
  function redraw() {
    if (!lost) return;
    clearTimeout(waiting);
    try {
      if (context.isContextLost()) throw Error();
      viewer.suspendDrawing(false);
      viewer.draw();
      if (context.isContextLost()) throw Error();
    } catch {
      viewer.suspendDrawing(true);
      notify('restore');
      return;
    }
    lost = false;
    notify();
  }
  canvas.addEventListener('webglcontextlost', onLoss, { signal: lifetime.signal });
  canvas.addEventListener('webglcontextrestored', redraw, { signal: lifetime.signal });
  return {
    retry() {
      if (!lost) return;
      try {
        if (!context.isContextLost()) return redraw();
      } catch {
        notify('restore');
        return;
      }
      // Real GPU resets are restored by the browser. Bound the wait even if no event arrives.
      clearTimeout(waiting);
      waiting = window.setTimeout(redraw, 3500);
    },
    dispose() {
      clearTimeout(waiting);
      lifetime.abort();
    },
  };
}
