import type { LessonHost } from './bridge.ts';
import type { Viewer } from '../renderer.ts';
import type { installEditor } from '../edit/editor.ts';
import type { Blueprint } from '../blueprint.ts';
import type { ViewState } from '../view-memory.ts';
import { blankBlueprint } from '../edit/blank.ts';

export interface LessonWorkspace {
  viewer: Viewer;
  editor: ReturnType<typeof installEditor>;
  render(bp: Blueprint): Promise<unknown>;
  restoreUI(view: ViewState): void;
  rewindBook(): void;
  reserveBottom(y?: number, corner?: DOMRect): void;
  prepareBook(): Promise<void>;
  hideBook(): void;
  busy(): boolean;
}

export async function startLesson(host: LessonHost, signal: AbortSignal, app: LessonWorkspace) {
  const { viewer, editor, render } = app;
  try {
    if (host.course) {
      const [{ workshop }] = await Promise.all([
        import('./workshop.ts'),
        ['recipe', 'rate', 'efficiency'].includes(host.course) && app.prepareBook(),
      ]);
      if (signal.aborted) return;
      await workshop(host, signal, app);
    } else {
      const [{ runLesson }] = await Promise.all([
        import('./stage.ts'),
        render(blankBlueprint('思索 · 第一条冲压线', host.resources.dataVersion ?? 0)),
      ]);
      if (signal.aborted) return;
      app.hideBook();
      await editor.work.start();
      if (signal.aborted) return;
      runLesson(host, signal, viewer, editor, app.busy);
    }
    if (!signal.aborted) host.ready();
  } catch (error) {
    if (signal.aborted) return;
    console.error(error);
    host.exit();
  }
}
