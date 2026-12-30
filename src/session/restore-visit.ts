import { projectInfo, readProgress } from '../edit/projects.ts';
import { hasRecent, openRecent } from '../recent-blueprints.ts';
import {
  askResume,
  missingImportNote,
  readSession,
  readTree,
  sessionLines,
  worthResuming,
  type Session,
} from '../session-resume.ts';
import { preferences } from './storage.ts';
import type { installWorkbench } from '../edit/workbench.ts';
import type { installImportCache } from '../ui/import-cache.ts';
import type { Viewer } from '../renderer.ts';
import type { Blueprint } from '../blueprint.ts';

import type { CachedImports } from './import-file.ts';
type BookState = { view?: unknown; tree: boolean };
interface Workspace {
  importCache: ReturnType<typeof installImportCache>;
  work: ReturnType<typeof installWorkbench>;
  viewer: Viewer;
  session: Pick<Session, 'dropped'>;
  current(): Blueprint | undefined;
  task(fn: () => Promise<void>): Promise<void>;
  loadBuiltin(id: string, cached?: CachedImports): Promise<void>;
  loadPacks(files: File[]): Promise<void>;
  openBytes: Parameters<typeof openRecent>[1];
  restorePanels(last: Session): void;
  deferBook(book: BookState): void;
  resumeBook(book: BookState): void;
  discard(): void;
  message(text: string): void;
  report(text: string): void;
}

// Recovery is ordered: ask once, wait for the catalog, restore data, then reveal tools.
// No lesson frame invokes this path.
export async function resumeLastVisit(catalogReady: Promise<void>, app: Workspace) {
  const { work, viewer, importCache, task } = app;
  const last = readSession(preferences),
    tree = readTree(preferences);
  // Another tab may have removed the entry, or a newer import evicted it.
  if (last?.blueprint && !(await hasRecent(last.blueprint.id).catch(() => false))) last.blueprint = undefined;
  if (!worthResuming(last, tree)) return;
  const draft = last.draftId ? await projectInfo(last.draftId).catch(() => undefined) : undefined;
  const cached = await importCache.open(last.importId, last.builtin);
  const yes = await askResume(sessionLines(last, tree, cached), draft);

  const loadPreviousResources = async () => {
    if (last.builtin) return app.loadBuiltin(last.builtin, cached);
    if (cached) {
      try {
        await app.loadPacks(cached.files);
      } catch {
        await importCache.clear(cached.id);
        app.session.dropped = [];
      }
    }
  };
  if (yes === 'draft' && draft) {
    await catalogReady;
    if (cached) await task(loadPreviousResources);
    try {
      const progress = await readProgress(draft.id, last.at).catch(() => undefined);
      // Changing the resource pack need not have created a new edit step.
      const { builtin, builtinName, dropped } = last;
      await work.resumeDraft(draft.id, last.draftView, { builtin, builtinName, dropped });
      if (work.draftId !== draft.id) return;
      if (last.draftSlot !== undefined) work.restoreSlot(last.draftSlot);
      const current = app.current();
      if (progress && current)
        viewer.kinetic.analysis.resumeInputs(current, (p) => viewer.blockAt(p), progress.inputs);
      app.restorePanels(last);
      if (progress) work.resumeTools(progress);
    } catch (error) {
      app.message((error as Error).message + ' 请从“本机草稿”重新选择。');
    }
    return;
  }
  if (!yes) {
    if (last.importId) await importCache.clear(last.importId);
    if (readSession(preferences)?.at !== last.at) return;
    try {
      if (tree) preferences.setItem('recipe-tree-last', JSON.stringify({ ...tree, open: false }));
    } catch {
      /* Not kept. */
    }
    app.discard();
    return;
  }
  await catalogReady;
  await task(async () => {
    await loadPreviousResources();
    if (last.blueprint && !(await openRecent(last.blueprint.id, app.openBytes, app.report)))
      app.report('上次的蓝图已不在最近列表里。');
    app.restorePanels(last);
    const book = { view: last.book?.view, tree: !!tree };
    const missing = last.dropped.filter((name) => !app.session.dropped.includes(name));
    if (missing.length) {
      app.deferBook(book);
      app.session.dropped = last.dropped;
      app.report(missingImportNote(missing, !!last.book || !!tree));
    } else app.resumeBook(book);
  });
}
