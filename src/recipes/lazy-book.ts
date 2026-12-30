import type { installRecipeBook, PickRequest, RecipeBookDeps } from '../recipe-book.ts';

type Book = ReturnType<typeof installRecipeBook>;

// A closed book doesn't need a catalog, tree, event handlers or even their JS.
// Share one import across the tab, block card, efficiency picker and session restore.
export function lazyBook(host: HTMLElement, deps: RecipeBookDeps, message: (text: string) => void) {
  let book: Book | undefined;
  let loading: Promise<void> | undefined;
  let generation = 0;
  let pendingPick: PickRequest | undefined;
  let closed = false;
  let text = '';
  let stale = false;

  function sync(current: Book) {
    if (!stale) return;
    stale = false;
    current.blueprintChanged();
  }

  function use(action: (current: Book) => void) {
    if (closed) return;
    if (book) {
      sync(book);
      action(book);
      return;
    }
    const request = generation;
    if (!loading) {
      host.textContent = '正在打开配方书…';
      loading = import('../recipe-book.ts')
        .then(({ installRecipeBook }) => {
          if (closed) return;
          host.replaceChildren();
          book = installRecipeBook(host, deps);
          book.fromBlocks(text);
        })
        .catch(() => {
          if (closed) return;
          loading = undefined;
          const pick = pendingPick;
          pendingPick = undefined;
          host.textContent = '配方书加载失败，请重新打开。';
          message(host.textContent);
          pick?.onCancel();
        });
    }
    void loading.then(() => {
      if (!closed && generation === request && book) action(book);
    });
  }

  function cancelPick() {
    const old = pendingPick;
    pendingPick = undefined;
    old?.onCancel();
    book?.cancelPick();
  }

  return {
    get queryText() {
      return book?.query.text ?? text;
    },
    get page() {
      return book?.page;
    },
    fromBlocks(value: string) {
      text = value;
      book?.fromBlocks(text);
    },
    async prepare() {
      use(() => {});
      await loading;
      if (!book) throw new Error('配方书加载失败');
    },
    show() {
      use((b) => {
        if (!host.hidden) b.show();
      });
    },
    openView(view: Parameters<Book['openView']>[0]) {
      if (book) use((b) => b.openView(view));
      else
        use((b) => {
          if (!host.hidden) b.openView(view);
        });
    },
    pick(req: PickRequest) {
      pendingPick?.onCancel();
      pendingPick = req;
      use((b) => {
        if (pendingPick !== req) return;
        pendingPick = undefined;
        b.pick(req);
      });
    },
    cancelPick,
    suspendTree() {
      book?.suspendTree();
    },
    resume(state: Parameters<Book['resume']>[0]) {
      if (state.tree || state.view) use((b) => b.resume(state));
    },
    resumePending() {
      book?.resumePending();
    },
    reset() {
      generation++;
      stale = false;
      cancelPick();
      book?.reset();
    },
    blueprintChanged() {
      if (!book) return;
      stale = true;
      if (!host.hidden) sync(book);
    },
    rewindLesson() {
      generation++;
      text = '';
      cancelPick();
      book?.rewindLesson();
    },
    dispose() {
      closed = true;
      pendingPick = undefined;
      book?.dispose();
    },
  };
}
