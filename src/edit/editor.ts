import { editAction, keyLabel } from './shortcuts.ts';
import { installShortcutPanel } from './shortcut-panel.ts';
import { installQuickRegion } from './quick-region.ts';
import { installWorkbench } from './workbench.ts';
import type { Vec } from './region.ts';
import { installRegion } from './region-tool.ts';
import { installPalette } from './palette.ts';
import type { Viewer } from '../renderer.ts';
import type { Resources } from '../resources.ts';
import type { Blueprint } from '../blueprint.ts';
import type { ItemIcons } from '../item-icons.ts';

export interface EditorDeps {
  temporary?: boolean;
  viewer: Viewer;
  floor: ReturnType<typeof import('./walk-floor.ts').walkFloor>;
  resources(): Resources;
  blueprint(): Blueprint | undefined;
  icons: ItemIcons;
  blocked(): boolean;
  walking(): boolean;
  walkReady(): boolean;
  review(open: () => void): void;
  toggleWalkTool(): void;
  occupies(pos: Vec): boolean;
  showGlue(): void;
  aim(): { x: number; y: number } | undefined;
  instance(): import('./projects.ts').Instance;
  resume(project: import('./projects.ts').Project, bp: Blueprint): Promise<void>;
  openLibrary(): void;
  editingChanged(): void;
  message(text: string): void;
  task(fn: () => Promise<void>): Promise<void>;
  draw(bp: Blueprint, offset: Vec, focus?: Vec): Promise<void>;
  toggleSidebar(): void;
}

export function installEditor(host: HTMLElement, deps: EditorDeps) {
  const lifetime = new AbortController();
  let active = false;
  const palette = installPalette(host, {
    ...deps,
    walkHud: deps.floor.hud,
    select: (item) => {
      region.select(item);
      work.changeItem();
    },
  });
  const region = installRegion(host, palette.toolbar, palette.browser, deps);
  const work = installWorkbench(deps, palette, region, lifetime.signal);
  function refreshKeys() {
    document.getElementById('walk-mode')!.title =
      '第一人称漫游。点方块顶面或虚拟地板落脚。编辑时按 ' +
      keyLabel('library') +
      ' 选方块，' +
      keyLabel('spectator') +
      ' 穿墙。';
    work.refreshKeys();
    palette.refreshKeys();
    region.refreshKeys();
  }
  installShortcutPanel(lifetime.signal, refreshKeys);
  refreshKeys();
  installQuickRegion(deps, region, work, () => palette.selected, lifetime.signal);
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        (deps.temporary && !document.body.classList.contains('lesson-challenge')) ||
        document.body.classList.contains('ponder-guiding')
      )
        return;
      if ((!active && !work.enabled) || deps.blocked() || event.defaultPrevented || event.altKey) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('dialog,input,textarea,select,[contenteditable=true]')
      )
        return;
      if (deps.walking() && !deps.aim()) return;
      const action = editAction(event);
      if (work.key(event, action)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (action === 'library') {
        if (!event.repeat) deps.toggleSidebar();
      } else if (action?.startsWith('slot')) {
        if (!event.repeat) palette.choose(Number(action.slice(-1)) - 1);
      } else if (!region.key(event, action)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true, signal: lifetime.signal }
  );
  return {
    work,
    quill: region.quill,
    reviewRegion: () => region.apply.click(),
    showHotbar: palette.showHotbar,
    cycleSlot: palette.cycleSlot,
    query: palette.query,
    canEquip: palette.canEquip,
    equip: palette.equip,
    showList: region.showList,
    hasFillMaterial: () => !!(region.current?.item || palette.selected),
    setActive(on: boolean) {
      active = on;
      work.sync();
      palette.setActive(on);
      region.setActive(on);
    },
    resourcesChanged() {
      region.reset();
      palette.resourcesChanged();
    },
    blueprintChanged() {
      region.reset();
      palette.blueprintChanged();
      work.reset();
    },
    project: region.project,
    get regionRim() {
      return region.rim;
    },
    get selection() {
      return region.selection;
    },
    dispose() {
      lifetime.abort();
      region.dispose();
      palette.dispose();
    },
  };
}
