import type { installEditor } from '../edit/editor.ts';
import type { Viewer } from '../renderer.ts';
import type { Vec } from '../edit/region.ts';
import { captureView, restoreCamera } from '../view-memory.ts';

export type WalkFrame = 'hand' | 'start' | 'first' | 'end' | 'area' | 'confirm' | 'done';
export const from: Vec = [4, 1, 5],
  to: Vec = [7, 1, 3];

// The sandbox can demonstrate first person without claiming browser fullscreen
// or the player's pointer. Rebuild the real tool state at every seek destination.
export function walkPreview(viewer: Viewer, editor: ReturnType<typeof installEditor>) {
  const { camera, controls } = viewer;
  const cursor = document.querySelector<HTMLElement>('#viewport .walk-aim')!;
  const { quill } = editor;
  let original: ReturnType<typeof captureView> | undefined;
  let fov = 0,
    sidebar = false;
  let dialog: HTMLDialogElement | null = null;
  return function frame(name?: WalkFrame) {
    if (name !== 'confirm' && dialog) {
      if (dialog.open) dialog.close();
      dialog = null;
    }
    if (!name) {
      if (!original) return;
      quill.stop();
      cursor.hidden = true;
      editor.showHotbar(false);
      if (sidebar) window.dispatchEvent(new Event('side-panel-open'));
      camera.fov = fov;
      restoreCamera(original, camera, controls);
      viewer.requestDraw();
      original = undefined;
      return;
    }
    if (!original) {
      original = captureView(camera, controls, viewer.slice, viewer.ghostLayers, viewer.ghostOpacity);
      fov = camera.fov;
      sidebar = !document.body.classList.contains('panels-hidden');
      editor.showHotbar(true);
      if (sidebar) window.dispatchEvent(new Event('side-panel-close'));
    }
    const spot =
      name === 'hand'
        ? [9.5, 1, 5.5]
        : name === 'start' || name === 'first'
          ? [from[0] + 0.5, 1, from[2] + 0.5]
          : name === 'end'
            ? [to[0] + 0.5, 1, to[2] + 0.5]
            : name === 'area'
              ? [6.5, 1.5, 6]
              : [6, 1.6, 4.5];
    camera.position.set(6.5, 2.62, 9.5);
    controls.target.set(spot[0], spot[1], spot[2]);
    camera.fov = 70;
    camera.zoom = 1;
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    controls.update();
    cursor.hidden = name === 'confirm';
    if (name === 'hand' || name === 'done') quill.stop();
    else {
      if (!quill.held) quill.toggle();
      if (name === 'start') quill.clear();
      else quill.corners(from, name === 'first' ? undefined : to, name === 'end');
      if (name === 'confirm' && !dialog?.open) {
        if (!document.querySelector('.edit-dialog[open]')) editor.reviewRegion();
        dialog = document.querySelector<HTMLDialogElement>('.edit-dialog[open]');
      }
    }
    viewer.requestDraw();
  };
}
