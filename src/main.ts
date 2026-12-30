import { blankBlueprint } from './edit/blank.ts';
import { blueprintBytes, checkFileSize, fileBytes, resourceLimit } from './session/file-bytes.ts';
import { newBlueprintPanel } from './edit/edit-dialogs.ts';
import { translate } from './edit/history.ts';
import { saveProgress } from './edit/projects.ts';
import { installEditor } from './edit/editor.ts';
import { installDragDiagnostics } from './ui/drag-diagnostics.ts';
import { saveListScroll } from './debug/panel-navigation.ts';
import { matchingStations, stationIndex } from './efficiency/stations.ts';
import { panelFocus, installGroupKeys } from './debug/panel-navigation.ts';
import { panels } from './debug/mode-panels.ts';
import { revealNetwork } from './debug/focus-network.ts';
import { preferences } from './session/storage.ts';
import { installAbout } from './about.ts';
import { installFeedback } from './ui/feedback.ts';
import {placedBlock} from './placed-state.ts';
import { nbtIds } from './blueprint-edits.ts';
import {
  sessionOf,
  editsOf,
  changeRecipe,
  blueprintItems,
  savedIds,
  changeHeat,
  drawOriginal,
  carryPreferences,
  previewStates,
} from './session/blueprint-session.ts';
import ParserWorker from './parser.worker.ts?worker&inline';
import { installWalk } from './walk-mode.ts';
import type { HighlightLevels } from './network-emphasis.ts';
import { highlightControls } from './highlight-strength.ts';
import { impactLabel, referenceImpact } from './kinetic-targets.ts';
import { showNetworkList, showBrightnessSettings } from './kinetic-legend.ts';
import { dynamicLabel, simulatedSpeedLabel, sourceLabel, type SimControls } from './kinetic-sim-panel.ts';
import { type DynamicControls } from './dynamic-panel.ts';
import {
  installRecentMenu,
  pickBlueprint,
  rememberBlueprint,
  type BlueprintSource,
} from './recent-blueprints.ts';
import { writeSession, type SideTab } from './session-resume.ts';
import { resumeLastVisit } from './session/restore-visit.ts';
import { installImportCache } from './ui/import-cache.ts';
import { overviewPanel } from './ui/overview.ts';
import { startLesson } from './ponder/bootstrap.ts';
import { installViewTools } from './view-tools.ts';
import { installImageExport, selectionSummary } from './image-export.ts';
import { showPostal, postalDirections, postalLegend, postalStatus, selectPostalDirection } from './postal-card.ts';
import { activePanelSlots } from './factory-panels.ts';
import { showLinks } from './link-card.ts';
import { linksForSelection, type LinkMode } from './saved-links.ts';
import { LINK_COLORS } from './link-overlay.ts';
import { ViewMemory, blueprintViewKey, captureView, clampView, restoreCamera } from './view-memory.ts';
import { installBlockBrowser } from './block-browser.ts';
import { sliceForTarget } from './block-index.ts';
import { showSign } from './sign-card.ts';
import { showClipboard } from './clipboard-card.ts';
import { networksForSelection } from './storage-networks.ts';
import { ItemIcons } from './item-icons.ts';
import { showConfig } from './config-card.ts';
import type { CachedImports } from './session/import-file.ts';
import { loadCatalog, loadLayers, readLayer, resourceBytes, hosted, type Catalog } from './resource-catalog.ts';
import { installVisibilityMenu } from './visibility-menu.ts';
import './style.css';
import { lessonHost } from './ponder/bridge.ts';
import { throughLayer } from './ponder/guide-inspection.ts';
import { installPonder } from './ponder/entry.ts';
import type { Viewer } from './renderer.ts';
import { createViewer, monitorGraphics } from './scene/graphics.ts';
import { deadline } from './session/deadline.ts';
import { renderNotice } from './ui/render-notice.ts';
import { installShortcutPanel } from './edit/shortcut-panel.ts';
import { Resources } from './resources.ts';
import { demo, isAir, visible, type Blueprint, type Block } from './blueprint.ts';
import { plain } from './nbt.ts';
import { propertyNames, propertyValue, selectionFacts } from './selection-info.ts';
import { installFloatingCard } from './floating-card.ts';
import { showLogistics } from './logistics-card.ts';
import { appendSignalControl } from './debug/signal-control.ts';
import { selectionRoles, showSelectionRoles } from './selection-roles.ts';
import { issueReader, showIssueList } from './issue-list.ts';
import {
  showEfficiencyCard,
  showEfficiencyKinds,
  heatControl,
  type RecipeChoice,
  type BurnerControl,
} from './efficiency-gauges.ts';
import { installInfoTips, setTip } from './info-tip.ts';
import { useBlockIcons } from './block-label.ts';
import { installSections, refreshSections, type SectionKey } from './card-sections.ts';
import { lazyBook } from './recipes/lazy-book.ts';
import { displayName, typeLabel } from './recipe-book-data.ts';
import { stackKey } from './recipe-index.ts';
import { pickableTypes } from './machine-recipe-pick.ts';
import { installSideResize } from './side-resize.ts';
import type { RecipeEntry } from './recipe-reader.ts';
import { installAppearance } from './appearance.ts';
import { phone, installPhoneToolbar } from './ui/phone.ts';
import { installSchematicFolder } from './ui/schematic-folder.ts';
import { viewerShell } from './viewer-shell.ts';

document.body.classList.toggle('phone', phone);
document.body.classList.toggle('phone-reader', phone && !lessonHost);
// Apply the lesson layout before the shell's first paint, including the intro.
document.body.classList.toggle('phone-lesson', phone && !!lessonHost);
document.body.classList.toggle('phone-workshop', phone && !!lessonHost?.course);
document.querySelector('#app')!.innerHTML = viewerShell;
installGroupKeys(document.getElementById('app')!);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const node = document.getElementById(id);
  if (!node) throw new Error('缺少界面元素 #' + id);
  return node as T;
};
const text = (id: string, value: string) => {
  $(id).textContent = value;
};
const appearance = installAppearance();
installInfoTips();
// The shell must remain usable even if the browser cannot create a single GPU context.
let graphics: ReturnType<typeof monitorGraphics> | undefined;
let feedbackInfo: (() => Record<string, string>) | undefined;
let refreshKeys: (() => void) | undefined;
let cacheChanged: (() => void) | undefined;
let focusChanged: ((value: number) => void) | undefined;
const shell = new AbortController();
installAbout($<HTMLButtonElement>('about-open'), $<HTMLDialogElement>('about'));
installShortcutPanel(shell.signal, () => refreshKeys?.());
const notice = renderNotice(() => graphics ? graphics.retry() : startGraphics(), lessonHost?.exit);
installFeedback(() => notice.fault ? notice.diagnostic() : feedbackInfo?.() ?? {});
const importCache = installImportCache(!!lessonHost, () => cacheChanged?.());
const settingsDialog = $<HTMLDialogElement>('settings');
const openSettings = () => {
  if (!settingsDialog.open) {
    settingsDialog.showModal();
    void importCache.inspect();
  }
};
$('settings-open').onclick = openSettings;
$('settings-close').onclick = () => settingsDialog.close();
settingsDialog.addEventListener('click', (e) => {
  if (e.target === settingsDialog) settingsDialog.close();
});
if (hosted()) text('stats', '设备内解析 · 不上传蓝图');
const focusDistance = $<HTMLInputElement>('focus-distance');
const focusKey = 'blueprint-viewer.focus-distance';
try {
  const saved = Number(preferences.getItem(focusKey));
  if (Number.isInteger(saved) && saved >= Number(focusDistance.min) && saved <= Number(focusDistance.max))
    focusDistance.value = String(saved);
} catch {
  /* The control also works when browser storage is unavailable. */
}
const updateFocusDistance = () => {
  text('focus-distance-value', focusDistance.valueAsNumber + ' 格');
  focusChanged?.(focusDistance.valueAsNumber);
};
updateFocusDistance();
focusDistance.oninput = updateFocusDistance;
focusDistance.onchange = () => {
  try {
    preferences.setItem(focusKey, focusDistance.value);
  } catch {
    /* Session-only setting. */
  }
};
function startGraphics() {
  const result = createViewer($('viewport'), lessonHost?.textureSources);
  if (typeof result === 'string') {
    notice.show(result);
    lessonHost?.ready();
    return;
  }
  notice.clear();
  startWorkspace(result);
}
startGraphics();

// Installed exactly once, after successful creation. Recovery reuses this entire workspace.
function startWorkspace(viewer: Viewer) {
const icons = new ItemIcons(viewer.renderer);
const overview = overviewPanel($('summary'), $('diagnostics'), viewer, locateBlock);
useBlockIcons(icons);
let resources = lessonHost?.resources ?? new Resources(),
  current: Blueprint | undefined,
  busy = false,
  catalog: Catalog | undefined;
// A visit stores names and the ID of the one local archive, never its bytes.
const session: {
  blueprint?: { id: string; name: string };
  builtin?: string;
  builtinName?: string;
  dropped: string[];
} = { dropped: [] };
let bookAfterDrop: { view?: unknown; tree: boolean } | undefined,
  sessionReady = false;
cacheChanged = () => saveSession();
viewer.focusDistance = focusDistance.valueAsNumber;
focusChanged = (value) => {
  viewer.focusDistance = value;
  if (!walk.active) viewer.focus();
};
const walk = installWalk(
  viewer,
  $<HTMLButtonElement>('walk-mode'),
  $<HTMLInputElement>('walk-keep'),
  $('walk-hint')
);
const dragDiagnostics = installDragDiagnostics(
  viewer.renderer.domElement,
  viewer.controls,
  $<HTMLButtonElement>('drag-check'),
  $('drag-report'),
  () =>
    walk.active ? (walk.walking ? '漫游中' : '选出生点') : viewer.kineticEnabled ? '彩虹调试' : '普通查看'
);
const viewMemory = new ViewMemory(() => lessonHost ? preferences : globalThis.localStorage);
let activeViewKey: string | undefined,
  viewReady = false,
  viewTimer: ReturnType<typeof setTimeout> | undefined;
const SLICE_HELP =
  '• 剖切只隐藏画面，不删除任何方块，层号从 0 开始。\n• 开启半透明后可透视外部轮廓，点击会穿过隐藏层；手动隐藏的方块仍完全不可见。';
function viewMemoryNote() {
  const memory =
    current?.fromScratch
      ? '刷新后选择「继续编辑草稿」，可恢复上次的视角和剖切。'
      : !activeViewKey && current
        ? '此蓝图暂时无法保存观察位置。'
        : viewMemory.persistent
          ? '每张蓝图的视角、剖切和半透明设置会自动记住（仅保存在当前浏览器）。'
          : '浏览器存储不可用，本次只能临时记住观察位置。';
  setTip($('view-memory-note'), SLICE_HELP + '\n• ' + memory);
}
function updateSliceModeLabels() {
  const labels: [string, string][] = [
    ['当前层及西侧 −X', '当前层及东侧 +X'],
    ['当前层及下方', '当前层及上方'],
    ['当前层及北侧 −Z', '当前层及南侧 +Z'],
  ];
  const [below, above] = labels[cutAxis()] ?? labels[1];
  const select = $<HTMLSelectElement>('slice-mode');
  const optBelow = select.querySelector<HTMLOptionElement>('option[value="below"]');
  const optAbove = select.querySelector<HTMLOptionElement>('option[value="above"]');
  if (optBelow) optBelow.textContent = below;
  if (optAbove) optAbove.textContent = above;
}
let inspectionView: {
  blueprint: Blueprint;
  view: ReturnType<typeof captureView>;
  finishCut(): void;
} | undefined;
function viewToSave() {
  return inspectionView && inspectionView.blueprint === current
    ? inspectionView.view
    : captureView(viewer.camera, viewer.controls, viewer.slice, viewer.ghostLayers, viewer.ghostOpacity);
}
function saveView() {
  clearTimeout(viewTimer);
  viewTimer = undefined;
  if (walk.active || !viewReady || !activeViewKey) return;
  viewMemory.set(activeViewKey, viewToSave());
  viewMemoryNote();
}
function queueView() {
  if (!viewReady || busy) return;
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => {
    if (!busy) saveView();
  }, 300);
}
viewer.controls.addEventListener('change', queueView);
function restoreViewUI(transient?: ReturnType<typeof captureView>) {
  const state = transient ?? (activeViewKey ? viewMemory.get(activeViewKey) : undefined);
  if (state && current) {
    const restored = clampView(state, current.size);
    setCutAxis(restored.slice.axis);
    ($('slice-mode') as HTMLSelectElement).value = restored.slice.mode;
    // Apply the saved layer in a single pass. Applying the maximum first
    // clears a selection in the middle of the blueprint during a preview.
    ($('layer') as HTMLInputElement).max = String(Math.max(0, current.size[restored.slice.axis] - 1));
    ($('layer') as HTMLInputElement).value = String(restored.slice.layer);
    applySlice();
    if (viewer.ghostOpacity !== restored.opacity) viewer.setGhostOpacity(restored.opacity);
    if (viewer.ghostLayers !== restored.ghost) viewer.setGhostLayers(restored.ghost);
    restoreCamera(restored, viewer.camera, viewer.controls);
  } else {
    setLayerLimit(true);
    viewer.setGhostLayers(false);
    viewer.setGhostOpacity(0.12);
  }
  ($('ghost-layers') as HTMLInputElement).checked = viewer.ghostLayers;
  ($('ghost-opacity') as HTMLInputElement).value = String(Math.round(viewer.ghostOpacity * 100));
  ($('ghost-opacity') as HTMLInputElement).disabled = !viewer.ghostLayers;
  text('ghost-opacity-value', Math.round(viewer.ghostOpacity * 100) + '%');
  ($('reset-view-memory') as HTMLButtonElement).disabled = !current;
  viewMemoryNote();
}
$('reset-view-memory').onclick = () => {
  if (!current || busy) return;
  viewReady = false;
  clearTimeout(viewTimer);
  if (activeViewKey) viewMemory.remove(activeViewKey);
  setCutAxis(1);
  ($('slice-mode') as HTMLSelectElement).value = 'all';
  viewer.view('home');
  restoreViewUI();
  viewReady = true;
  saveView();
  message('已重置当前蓝图的视角、剖切和半透明设置');
};
$('performance-check').onclick = () => {
  if (!current || busy) return;
  void task(async () => {
    progress('正在检查流畅度，请稍候…');
    const r = await viewer.benchmark();
    text(
      'performance-result',
      `本次约 ${r.fps} 帧/秒 · 较慢帧 ${r.p95Ms} 毫秒 · 绘制 ${r.drawCalls} 次。结果受窗口大小、显卡及其他程序影响。`
    );
    completionText = $('performance-result').textContent ?? '';
    console.info('viewer performance ' + JSON.stringify(r));
  });
};
$('ghost-layers').onchange = () => {
  const on = ($('ghost-layers') as HTMLInputElement).checked;
  ($('ghost-opacity') as HTMLInputElement).disabled = !on;
  viewer.setGhostLayers(on);
  queueView();
};
$('ghost-opacity').oninput = () => {
  const value = Number(($('ghost-opacity') as HTMLInputElement).value);
  text('ghost-opacity-value', value + '%');
  viewer.setGhostOpacity(value / 100);
  queueView();
};
const resetVisibilityUI = installVisibilityMenu(
  viewer,
  () => current,
  (s) => resources.name(s),
  () => busy
);
function locateBlock(block: Block, slot?: string, group: readonly Block[] = [], outline = true) {
  if (!current || busy) return;
  // A deliberate jump from a guide's card should end at that coordinate.
  // Leave the temporary plane before locating, not after the new camera move.
  inspectionView?.finishCut();
  viewer.visibility.show(group.length ? [...group] : [block]);
  // Parts outside the slice would stay hidden: show the whole blueprint for a group that does not fit in it.
  if (group.some((b) => !visible(b.pos, viewer.slice))) ($('slice-mode') as HTMLSelectElement).value = 'all';
  const slice = sliceForTarget(viewer.slice, block);
  ($('layer') as HTMLInputElement).value = String(slice.layer);
  applySlice();
  resetVisibilityUI();
  viewer.select(block, slot, group, outline);
  viewer.focus();
  if (matchMedia('(max-width:780px)').matches) $('viewport').scrollIntoView({ block: 'center' });
  message(
    '已定位：' +
      resources.name(current.palette[block.state]) +
      ' · ' +
      block.pos.join(' / ') +
      (group.length > 1 ? ' 等 ' + group.length + ' 块' : '')
  );
}
/** A whole network: its own view draws it already, elsewhere it gets an outline. */
const locateNetwork = (block: Block, group: Block[]) =>
  locateBlock(block, undefined, group, viewer.kinetic.mode === 'efficiency');
function changeStrength(key: keyof HighlightLevels, value: number) {
  viewer.setHighlightLevel(key, value);
  searchStrength.sync(viewer.highlightLevels);
  kineticStrength.sync(viewer.highlightLevels);
}
const searchStrength = highlightControls(viewer.highlightLevels, changeStrength);
const kineticStrength = highlightControls(viewer.highlightLevels, changeStrength);
const updateBlockBrowser = installBlockBrowser(
  $('block-browser'),
  locateBlock,
  () => busy,
  icons,
  (blocks) => {
    if (viewer.setSearchHighlights(blocks)) updateNetworkUI();
  },
  (id) => resources.names['item.' + id.replace(':', '.')] ?? resources.name({ name: id, properties: {} }),
  searchStrength.group
);
updateBlockBrowser(undefined, (s) => resources.name(s));

const escape = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
function message(s: string) {
  notice.message(s);
}
/** Busy text; with `fraction` (0..1) also a progress bar. */
function progress(s: string, fraction?: number) {
  text('busy-text', s);
  const bar = $('busy-bar');
  bar.hidden = fraction === undefined;
  if (fraction !== undefined)
    $('busy-fill').style.width = Math.round(Math.max(0, Math.min(1, fraction)) * 100) + '%';
}
const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB';
let completionText = '';
async function task(fn: () => Promise<void>) {
  if (busy) {
    message('正在处理上一项，请完成后重试。');
    return;
  }
  busy = true;
  completionText = '';
  $('busy').hidden = false;
  document.body.classList.add('working');
  try {
    await fn();
    message(completionText || '已完成');
  } catch (error) {
    message(`未完成：${(error as Error).message}`);
    console.error(error);
  } finally {
    busy = false;
    $('busy').hidden = true;
    document.body.classList.remove('working');
  }
}
let closeBlueprintMenu = () => {};
// The built-in example structure, listed like any other blueprint.
function testBlueprintButton() {
  const button = document.createElement('button');
  button.className = 'file-button';
  const title = document.createElement('span');
  title.textContent = '测试用蓝图';
  const detail = document.createElement('small');
  detail.textContent = '内置示例结构，用于检查显示';
  button.append(title, detail);
  button.onclick = () => {
    closeBlueprintMenu();
    if (!editor.work.discard()) return;
    void task(() => {
      session.blueprint = undefined;
      const bp = demo();
      sessionOf(bp).key = 'demo-v1';
      return render(bp);
    });
  };
  return button;
}
async function get(url: string) {
  const response = await fetch(url, {signal: deadline(30000)});
  if (!response.ok) throw new Error(await response.text());
  return response;
}
let retryProfile: string | undefined;
function showCatalog(selected: Catalog) {
  const select = $<HTMLSelectElement>('preset'), retry = $('retry-catalog');
  catalog = selected;
  select.disabled = false;
  retryProfile = undefined;
  retry.hidden = true;
  select.replaceChildren(
    ...catalog.profiles.map((p) => {
      const option = document.createElement('option');
      option.value = p.id;
      option.textContent = p.version;
      return option;
    })
  );
  select.value = catalog.id;
  updateQuickLoad();
  ($('instance') as HTMLButtonElement).disabled = false;
  text('version', '一键加载所选游戏版本的最新验证组合。使用旧版请拖入对应资源 ZIP，或手动导入 JAR。');
  showBlueprintList(selected);
}
function showBlueprintList(catalog: Catalog) {
  text(
    'folder',
    catalog.mode === 'hosted'
      ? '点击示例或拖入自己的蓝图。文件只在设备上读取，不会上传。'
      : catalog.hasSchematicsDirectory ? '实例蓝图目录' : '本地蓝图'
  );
  $('schematics').replaceChildren(testBlueprintButton());
  if (!catalog.blueprints.length && !scanFolder) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = '点击上方“导入文件”，选择设备上的 .nbt 文件。';
    $('schematics').append(p);
  }
  for (const item of catalog.blueprints) {
    const button = document.createElement('button');
    button.className = 'file-button';
    const title = document.createElement('span');
    title.textContent = item.title ?? item.name;
    button.append(title);
    button.title = item.name;
    if (item.description) {
      const detail = document.createElement('small');
      detail.textContent = item.description;
      button.append(detail);
    }
    button.onclick = () => {
      closeBlueprintMenu();
      void task(async () => {
        progress('正在读取蓝图…');
        const bytes = await blueprintBytes(await get(item.url));
        await openBytes(bytes, item.name, {
          url: item.url,
          label: '实例目录 · ' + catalog.version.split(' · ')[0],
        });
      });
    };
    $('schematics').append(button);
  }
}
let catalogRevision = 0;
async function refresh(initial = false) {
  const revision = ++catalogRevision;
  const select = $<HTMLSelectElement>('preset'),
    loadButton = $<HTMLButtonElement>('instance'),
    retry = $<HTMLButtonElement>('retry-catalog');
  const chosen = catalog?.profiles.some((p) => p.id === select.value) ? select.value : retryProfile;
  select.disabled = true;
  loadButton.disabled = true;
  retry.disabled = true;
  try {
    const result = await loadCatalog(chosen);
    if (revision !== catalogRevision) return;
    showCatalog(result);
    if (!$('recent-list').hidden) void scanFolder?.(catalog?.id);
  } catch (error) {
    if (revision !== catalogRevision) return;
    retryProfile = chosen;
    catalog = undefined;
    const option = document.createElement('option');
    option.value = '';
    option.textContent = '版本列表读取失败';
    select.replaceChildren(option);
    const reason =
      !hosted() && error instanceof TypeError
        ? '无法连接本地查看器服务，请确认启动窗口仍在运行，恢复后点重试。'
        : '内置资源列表读取失败，请点重试。';
    text('version', reason + '仍可手动导入蓝图和资源。');
    if (initial) message(reason);
    else completionText = reason;
    text('folder', error instanceof Error ? error.message : '无法读取列表');
    text('schematics', '蓝图列表暂时不可用，可点击“导入文件”选择文件。');
    $('schematics').prepend(testBlueprintButton());
    retry.hidden = false;
  } finally {
    if (revision === catalogRevision) {
      updateQuickLoad();
      select.disabled = !catalog;
      loadButton.disabled = !catalog;
      retry.disabled = false;
      updateResourceBanner();
    }
  }
}
$('retry-catalog').onclick = () => task(refresh);
$('preset').onchange = () => task(refresh);

let bannerDismissedFor: Blueprint | undefined, recommendedProfileId: string | undefined;
/** The built-in resources for a blueprint: its own version (3465 = 1.20.1, 3955 = 1.21.1) or the nearest older one. */
function inferProfileFor(
  bp: Blueprint | undefined
): { id: string; label: string; exact: boolean } | undefined {
  const v = bp?.dataVersion;
  if (!v || v < 3465) return undefined;
  return v >= 3953
    ? { id: 'mc1211', label: 'MC 1.21.1', exact: v === 3955 }
    : { id: 'mc1201', label: 'MC 1.20.1', exact: v === 3465 };
}
function updateResourceBanner() {
  const banner = $('resource-banner');
  const different =
    current?.dataVersion && resources.dataVersion && current.dataVersion !== resources.dataVersion;
  if (!current || (resources.sources.length && !different) || bannerDismissedFor === current) {
    banner.hidden = true;
    recommendedProfileId = undefined;
    return;
  }
  const inferred = inferProfileFor(current);
  const matched = inferred && catalog?.profiles.find((p) => p.id === inferred.id);
  recommendedProfileId = matched?.id;
  if (resources.sources.length && different) {
    if (!inferred?.exact) recommendedProfileId = undefined;
    text(
      'resource-banner-text',
      '蓝图为 ' +
        (inferred?.exact ? inferred.label : '数据版本 ' + current.dataVersion) +
        '，当前资源为 ' +
        (resources.minecraftVersion ?? resources.dataVersion) +
        '。模型和配方可能不同。'
    );
    text('resource-banner-action', recommendedProfileId ? '切换至 ' + inferred!.label : '选择资源');
  } else if (matched) {
    text(
      'resource-banner-text',
      `${inferred.exact ? `检测到 ${inferred.label} 蓝图` : `蓝图数据版本 ${current.dataVersion}，内置资源里最接近的是 ${inferred.label}`}，当前未加载游戏资源（方块以紫色占位显示）`
    );
    text('resource-banner-action', `一键加载 ${inferred.label} 资源`);
  } else {
    text(
      'resource-banner-text',
      `${inferred?.exact ? `检测到 ${inferred.label} 蓝图，` : ''}当前未加载游戏资源，方块以紫色占位显示`
    );
    text('resource-banner-action', '选择游戏资源');
  }
  banner.hidden = false;
  banner.style.top =
    document.querySelector<HTMLElement>('.view-toolbar')!.offsetTop +
    document.querySelector<HTMLElement>('.view-toolbar')!.offsetHeight +
    8 +
    'px';
}
const noRecipesNote =
  '这个导出包是在主菜单导出的（导出模组 1.5.3 及更早版本），不含配方和标签，配方书里只有游戏代码生成的配方（大多是药水）。请进入存档，在暂停菜单（Esc）点「导出查看器资源」再导出一次。';
function updateQuickLoad() {
  const button = $<HTMLButtonElement>('empty-resources');
  const loaded = !!resources.sources.length;
  const label = catalog?.version.split(' · ')[0].replace(/^Minecraft /, '');
  button.disabled = !loaded && !catalog && $('retry-catalog').hidden;
  button.textContent = loaded ? '更换资源' : catalog ? '加载 ' + label : '选择资源';
  if (!loaded) $('step-resources').querySelector('small')!.textContent =
    catalog ? '一键加载最新验证版，其他版本可在右上角设置中选择。' : '也可以直接拖入原版 JAR 和模组，或整合包资源 ZIP。';
}
function sourceInfo() {
  if (!lessonHost) viewer.textureSources.clear();
  icons.reset(resources, lessonHost?.iconUrls);
  editor.resourcesChanged();
  recipeBook.reset();
  if (sideTab === 'recipes') recipeBook.show();
  else recipeBook.resumePending();
  const chip = $('resource-chip');
  chip.textContent = resources.sources.length
    ? (resources.minecraftVersion ? 'MC ' + resources.minecraftVersion + ' · ' : '') +
      resources.sources.length +
      ' 个资源'
    : '未加载资源';
  $('settings-open').classList.toggle('missing', !resources.sources.length);
  $('step-resources').classList.toggle('done', resources.sources.length > 0);
  $('step-resources').querySelector('strong')!.textContent = resources.sources.length ? '游戏资源已加载' : '加载游戏资源';
  $('step-resources').querySelector('small')!.textContent = resources.sources.length ? chip.textContent : '方块按游戏里的样子显示，未加载时用紫色方块占位';
  updateQuickLoad();
  text(
    'sources',
    resources.sources.length
      ? [
          resources.minecraftVersion ? `当前资源：Minecraft ${resources.minecraftVersion}` : '',
          ...resources.sources,
          resources.exportWithoutRecipes ? '⚠ ' + noRecipesNote : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '尚未加载资源'
  );
  updateResourceBanner();
}
interface RenderOptions {
  full?: boolean;
  inputs?: () => void;
  hidden?: Block['pos'][];
  view: ReturnType<typeof captureView>;
  focus?: Block['pos'];
  kinetic?: typeof viewer.kinetic.mode;
}

async function render(bp: Blueprint, edit?: RenderOptions) {
  await viewer.displayFrame(() => prepareScene(bp, edit));
  console.info('viewer loaded ' + JSON.stringify(viewer.metrics()));
}

async function prepareScene(bp: Blueprint, edit?: RenderOptions) {
  const reload = current === bp;
  const connections = viewer.connectionsMode,
    glue = viewer.glueVisible;
  if (reload && !edit)
    edit = {
      view: captureView(
        viewer.camera,
        viewer.controls,
        viewer.slice,
        viewer.ghostLayers,
        viewer.ghostOpacity
      ),
    };
  if (!edit || !walk.editing) walk.stop();
  saveView();
  viewReady = false;
  activeViewKey = sessionOf(bp).key;
  const start = performance.now();
  current = bp;
  $('empty').hidden = true;
  try {
    await drawOriginal(bp, () => viewer.load(bp, resources, progress, !!edit && !edit.full && !reload));
  } catch (error) {
    if (edit) throw error;
    viewer.clear();
    appearance.showName(undefined);
    current = undefined;
    editor.blueprintChanged();
    activeViewKey = undefined;
    $('reset-view-memory').setAttribute('disabled', '');
    updateBlockBrowser(undefined, (s) => resources.name(s));
    updateGlueUI();
    updateNetworkUI();
    updateResourceBanner();
    $('empty').hidden = false;
    overview.clear();
    text('summary', '加载失败');
    text('diagnostics', '请查看底部错误信息。');
    throw error;
  }
  $('slice-bar').hidden = false;
  $('slice-empty').hidden = true;
  appearance.showName(bp.name);
  let count = 0;
  for (const block of bp.blocks) if (!isAir(bp.palette[block.state])) count++;
  ($('slice-mode') as HTMLSelectElement).value = 'all';
  setCutAxis(1);
  if (edit) {
    if (edit.hidden?.length)
      viewer.visibility.hide(edit.hidden.map((p) => viewer.blockAt(p)).filter((b): b is Block => !!b));
    if (glue) viewer.setGlueVisible(true);
    if (connections !== 'none') viewer.setConnectionsMode(connections);
  }
  restoreViewUI(edit?.view);
  viewReady = true;
  saveView();
  resetVisibilityUI();
  updateGlueUI();
  updateNetworkUI();
  updateResourceBanner();
  updateBlockBrowser(bp, (s) => resources.name(s), !!edit);
  if (!edit) editor.blueprintChanged();
  recipeBook.blueprintChanged();
  edit?.inputs?.();
  if (edit?.kinetic) {
    viewer.setKineticMode(edit.kinetic);
    viewer.setKineticEnabled(true);
    updateNetworkUI();
  }
  if (edit?.focus) {
    const found = viewer.blockAt(edit.focus);
    if (
      found &&
      !isAir(bp.palette[found.state]) &&
      !viewer.visibility.hidden.has(found) &&
      visible(found.pos, viewer.slice)
    )
      viewer.select(found);
  }
  overview.update(bp, count, resources);
  if (sideTab === 'overview') overview.show();
  text(
    'stats',
    `显示准备 ${((performance.now() - start) / 1000).toFixed(2)} 秒 · ${count.toLocaleString()} 方块`
  );
}
function updateGlueUI() {
  const count = current?.glue?.length ?? 0,
    button = $<HTMLButtonElement>('glue-toggle');
  button.disabled = count === 0;
  button.setAttribute('aria-pressed', String(viewer.glueVisible));
  button.textContent = `强力胶 · ${count}`;
  button.title = count
    ? '显示保存的完整强力胶范围；剖切和隐藏方块不会改变粘连范围。鼠标移入区域时显示原版胶水面纹理与粗边框。'
    : '此蓝图没有可显示的强力胶区域。';
}
$('glue-toggle').onclick = () => {
  if (busy) return;
  viewer.setGlueVisible(!viewer.glueVisible);
  updateGlueUI();
};
viewer.onImpactHover = (hit) => {
  const tip = $('kinetic-impact-tip');
  tip.hidden = !hit || !current;
  if (!hit || !current) return;
  const state = current.palette[hit.block.state];
  tip.textContent = resources.name(state) + ' · ' + impactLabel(hit.impact);
  tip.style.left = Math.max(4, Math.min(hit.x + 14, innerWidth - tip.offsetWidth - 6)) + 'px';
  tip.style.top =
    (hit.y + tip.offsetHeight + 18 < innerHeight ? hit.y + 14 : Math.max(4, hit.y - tip.offsetHeight - 10)) +
    'px';
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && viewer.kineticPlacing) {
    viewer.kineticPlacing = false;
    simControls.message = '';
    updateNetworkUI();
  }
});
const simControls: SimControls = {
  get placing() {
    return viewer.kineticPlacing;
  },
  set placing(on: boolean) {
    viewer.kineticPlacing = on;
  },
  rpm: 64,
  sign: 1,
  message: '',
  startPlacing() {
    this.placing = !this.placing;
    this.message = '';
    viewer.kineticPlacing = this.placing;
    updateNetworkUI();
  },
  setRpm(rpm, sign) {
    this.rpm = rpm;
    this.sign = sign;
    const sim = viewer.kinetic.simulation;
    if (sim) viewer.setKineticSimulation({ ...sim, rpm: rpm * sign });
    updateNetworkUI();
  },
  clear() {
    this.placing = false;
    this.message = '';
    viewer.kineticPlacing = false;
    viewer.setKineticSimulation(undefined);
    updateNetworkUI();
  },
  locate(block) {
    locateBlock(block);
  },
};
// A virtual creative motor goes into the empty cell against a shaft port of the clicked part.
viewer.onKineticPlace = (block, point) => {
  if (!current) return;
  const spot = block ? viewer.kinetic.motorFace(current, block, point) : { error: '这里没有传动部件' };
  if ('error' in spot) {
    simControls.message = spot.error + '，请换一个部件或轴口。';
    updateNetworkUI();
    return;
  }
  simControls.placing = false;
  simControls.message = '';
  viewer.kineticPlacing = false;
  viewer.setKineticSimulation({ source: block!, face: spot.face, rpm: simControls.rpm * simControls.sign });
  updateNetworkUI();
};
const dynamicControls: DynamicControls = {
  assemble(structure, on) {
    viewer.setStructureAssembled(structure, on);
    updateNetworkUI();
  },
  display(structure, on) {
    viewer.setStructureDisplayed(structure, on);
    updateNetworkUI();
  },
  locate(block) {
    locateBlock(block);
  },
  setOption(key, on) {
    viewer.setKineticOption(key, on);
    updateNetworkUI();
  },
};
$('transmission-mode')
  .querySelectorAll<HTMLButtonElement>('[data-mode]')
  .forEach(
    (button) =>
      (button.onclick = () => {
        const v = button.dataset.mode;
        if (!current || busy) return;
        if (v === 'power' || v === 'dynamic' || v === 'transport' || v === 'redstone' || v === 'efficiency') {
          simControls.placing = false;
          syncEfficiency();
          viewer.setKineticMode(v);
          if (!viewer.kineticEnabled) {
            viewer.setKineticEnabled(true);
            sideTab = 'kinetic';
            window.dispatchEvent(new Event('side-panel-open'));
          }
          updateNetworkUI();
        }
      })
  );
// Right column tabs. 彩虹调试 only exists while it is on; the other tabs stay.
let sideTab: SideTab = 'find';
function availableTypes(bp: Blueprint, b: Block) {
  const types = pickableTypes(bp.palette[b.state].name);
  if (!types.length) return types;
  const station = stationIndex(bp).byHead.get(b);
  return station ? (station.problem ? [] : types.filter((t) => station.types.includes(t))) : types;
}
const bookToggle = $('library-recipes') as HTMLInputElement;
bookToggle.onchange = () => {
  sideTab = bookToggle.checked ? 'recipes' : 'blocks';
  editor.showList();
  if (bookToggle.checked) recipeBook.fromBlocks(editor.query.text);
  else {
    recipeBook.cancelPick();
    // Recipe-only filters would yield a misleading empty list of blocks.
    editor.query.text = recipeBook.queryText.replace(/(?:^|\s+)(?:in|out):\S+/gi, '').trim();
  }
  applySideTabs();
  bookToggle.blur();
};
const recipeBook = lazyBook($('recipe-book'), {
  canEquip: (key) => editor.canEquip(key),
  equip: (key) => editor.equip(key),
  book: () => (resources.sources.length ? resources.recipeBook() : undefined),
  notice: () => (resources.exportWithoutRecipes ? noRecipesNote : undefined),
  names: () => resources.names,
  icon: (id, pixels) => icons.icon(id, pixels),
  blueprintItems: () => (current ? blueprintItems(current, resources.catalog?.blockItems) : new Set()),
  blueprintMentions: () => (current ? savedIds(current) : new Set()),
  blueprintMachines: (ids, type, r) =>
    current
      ? matchingStations(current, ids, type, r).map((m) => ({
          ...m,
          label: m.label || resources.name(current!.palette[m.blocks[0].state]),
        }))
      : [],
  gameVersion: () => resources.minecraftVersion,
  blueprintOpen: () => !!current,
  locateMachines: ({ blocks: list, count, label }) => {
    if (list.length) {
      locateBlock(list[0], undefined, list);
      message('已定位 ' + label + ' ×' + count + '，含关联方块共 ' + list.length + ' 格');
    }
  },
  createLoaded: () => resources.loadedMods().has('create'),
  treeHost: document.querySelector<HTMLElement>('.workspace')!,
  blueprintRecipes: () => new Set(current ? (sessionOf(current).picks?.values() ?? []) : []),
  reveal: () => {
    editor.showList();
    if (sideTab !== 'recipes') {
      sideTab = 'recipes';
      applySideTabs();
    }
  },
  rawRecipe: (path) => {
    const bytes = resources.files.get(path);
    if (!bytes) return;
    const text = new TextDecoder().decode(bytes);
    try {
      return JSON.stringify(JSON.parse(text), null, 1);
    } catch {
      return text;
    }
  },
}, message);
const editor = installEditor($('block-palette'), {
  temporary: !!lessonHost,
  viewer,
  resources: () => resources,
  blueprint: () => current,
  icons,
  aim: () => walk.aim,
  blocked: () => (walk.active && !walk.editing) || busy || !!document.querySelector('dialog[open]'),
  task,
  message: (value) => {
    if (busy) completionText = value;
    else message(value);
  },
  floor: walk.floor,
  review: walk.review,
  toggleWalkTool: walk.toggleTool,
  walking: () => walk.active,
  walkReady: () => walk.editing,
  occupies: (pos) => walk.occupies(pos),
  showGlue: () => {
    viewer.setGlueVisible(true);
    updateGlueUI();
  },
  instance: () => ({
    builtin: session.builtin,
    builtinName: session.builtinName,
    dropped: [...session.dropped],
  }),
  resume: async (project, bp) => {
    if (project.builtin && project.builtin !== session.builtin) await loadBuiltInResources(project.builtin);
    await render(bp, { full: true, view: project.view });
    session.blueprint = undefined;
    const missing = project.dropped.filter((name) => !session.dropped.includes(name));
    if (missing.length) {
      session.dropped.push(...missing);
      completionText = '如有缺少的资源，请重新导入 ' + missing.join('、');
    }
  },
  openLibrary: () => {
    sideTab = bookToggle.checked ? 'recipes' : 'blocks';
    applySideTabs();
    window.dispatchEvent(new Event('side-panel-open'));
  },
  editingChanged: applySideWidth,
  draw: async (bp, offset, focus) => {
    const previous = current!;
    const floorHeight = walk.floor.height;
    const inputs = viewer.kinetic.analysis.captureInputs(previous);
    const view = captureView(
      viewer.camera,
      viewer.controls,
      viewer.slice,
      viewer.ghostLayers,
      viewer.ghostOpacity
    );
    const kinetic = viewer.kineticEnabled ? viewer.kinetic.mode : undefined;
    const moved = structuredClone(view);
    moved.position = translate(moved.position, offset);
    moved.target = translate(moved.target, offset);
    moved.slice.layer = Math.max(0, moved.slice.layer + offset[moved.slice.axis]);
    const target = focus ?? selectedBlock?.pos;
    const hidden = [...viewer.visibility.hidden].map((b) => translate(b.pos, offset));
    if (!sessionOf(bp).key) carryPreferences(previous, bp, offset);
    const dismissed = bannerDismissedFor === previous;
    if (dismissed) bannerDismissedFor = bp;
    try {
      await render(bp, {
        hidden,
        view: moved,
        focus: target && translate(target, offset),
        kinetic,
        inputs: () => inputs(bp, (p) => viewer.blockAt(p), offset),
      });
      walk.floor.update(walk.editing ? 'walk' : 'edit', floorHeight + offset[1]);
      if (walk.editing) {
        walk.refresh(offset);
        viewer.draw();
      }
      previousCut = undefined;
    } catch (error) {
      if (dismissed) bannerDismissedFor = previous;
      await render(previous, {
        view,
        kinetic,
        full: true,
        inputs: () => inputs(previous, (p) => viewer.blockAt(p), [0, 0, 0]),
      });
      throw error;
    }
  },
  toggleSidebar: () => $('side-handle').click(),
});
refreshKeys = editor.refreshKeys;
graphics = monitorGraphics(viewer, (fault) => {
  if (!fault) return notice.clear();
  if (walk.active) walk.stop();
  const canExport = current && !lessonHost && (!current.fromScratch || current.blocks.length) &&
    (current.dataVersion || resources.dataVersion);
  notice.show(fault, canExport ? () => {
    if (busy) return message('当前操作尚未完成，请稍后再导出。');
    $('edit-download').click();
  } : undefined);
});
walk.attach({
  simulation: () => shownStates,
  get enabled() {
    return editor.work.enabled;
  },
  guide:editor.work.guide,
  hand: editor.work.hand,
  showHotbar: editor.showHotbar,
  cycleSlot: editor.cycleSlot,
  click: editor.work.click,
  quill: editor.quill,
  changed() {
    editor.setActive((sideTab === 'blocks' || sideTab === 'recipes') && !walk.active);
    for (const control of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-view], #view-pick'))
      control.disabled = walk.walking;
  },
  busy: () => busy,
  library() {
    sideTab = 'blocks';
    applySideTabs();
    editor.showList();
    window.dispatchEvent(new Event('side-panel-open'));
  },
});
// Keep the machine under the same pixel when switching between the library
// and diagnostics. Reading and editing retain independent width preferences.
function wideSidebar() {
  return sideTab === 'recipes' || sideTab === 'blocks' || editor.work.enabled;
}
function applySideWidth() {
  document.body.classList.toggle('recipe-wide', wideSidebar());
  sideResize.apply();
}
const sideResize = installSideResize(
  document.querySelector<HTMLElement>('main')!,
  document.querySelector<HTMLElement>('.workspace')!,
  wideSidebar
);
let previousTab: string | undefined;
const offsets = new Map<string, number>();
function applySideTabs() {
  const sidebar = document.querySelector<HTMLElement>('.right')!;
  if (previousTab) offsets.set(previousTab, sidebar.scrollTop);
  const kinetic = viewer.kineticEnabled && !!current;
  if (!kinetic && sideTab === 'kinetic') sideTab = 'find';
  document.querySelectorAll<HTMLButtonElement>('.side-tabs [data-tab]').forEach((tab) => {
    if (tab.dataset.tab === 'kinetic') tab.hidden = !kinetic;
    const on = tab.dataset.tab === (sideTab === 'recipes' ? 'blocks' : sideTab);
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll<HTMLElement>('.right [data-panel]').forEach((panel) => {
    panel.hidden =
      panel.dataset.panel !== (sideTab === 'recipes' ? 'blocks' : sideTab) ||
      (panel.dataset.panel === 'kinetic' && !kinetic);
  });
  const book = sideTab === 'recipes',
    wide = book || sideTab === 'blocks';
  document.querySelector('.right')!.classList.toggle('book-open', wide);
  applySideWidth();
  if (wide) bookToggle.checked = book;
  $('recipe-book').hidden = !book;
  $('block-palette').classList.toggle('book-mode', book);
  editor.setActive(wide && !walk.active);
  if (book && previousTab !== 'recipes') editor.showList();
  if (previousTab === 'recipes' && !book) recipeBook.suspendTree();
  if (sideTab === 'overview') overview.show();
  if (book) recipeBook.show();
  if (previousTab !== sideTab) sidebar.scrollTop = offsets.get(sideTab) ?? 0;
  previousTab = sideTab;
  window.dispatchEvent(new Event('resize'));
}
const sideTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.side-tabs [data-tab]'));
for (const tab of sideTabs) {
  tab.onclick = () => {
    sideTab =
      tab.dataset.tab === 'blocks' && bookToggle.checked ? 'recipes' : (tab.dataset.tab as typeof sideTab);
    applySideTabs();
  };
  tab.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tabs = sideTabs.filter((t) => !t.hidden);
    const i = tabs.indexOf(tab);
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % tabs.length
        : e.key === 'ArrowLeft'
          ? (i + tabs.length - 1) % tabs.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? tabs.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  };
}
// Efficiency view: recipes chosen per machine and burner heat levels, per blueprint; remembered in the browser by the file's key.
let pickSignature = '';
/** Preview the same circuit result used by drive and transport without editing the blueprint. */
let shownStates = new Map<Block, Blueprint['palette'][number]>();
function syncDisplayStates() {
  if (!current) return;
  const signals = viewer.kinetic.analysis.signals(current);
  const old=selectedBlock && shownStates.get(selectedBlock);
  shownStates=previewStates(current, signals, (state) => resources.displayState(state));
  viewer.setDisplayStates(walk.doors.compose(shownStates, (pos) => viewer.blockAt(pos)));
  if(selectedBlock && (old || shownStates.has(selectedBlock)) && !$('selection-card').hidden) renderFacts(selectedBlock);
}
function burnerControl(b: Block | undefined): BurnerControl | undefined {
  const bp = current;
  if (!bp || !b || bp.palette[b.state].name !== 'create:blaze_burner') return;
  const edits = editsOf(bp),
    changed = (level?: string) => {
      if (!changeHeat(bp, b, level)) return;
      redrawKinetic();
      updateNetworkUI();
    };
  return {
    level: bp.palette[b.state].properties.blaze ?? 'none',
    saved: bp.palette[edits.savedState(b)].properties.blaze ?? 'none',
    edited: edits.has(b),
    set: changed,
    reset: () => changed(),
  };
}
// Ids saved in block data (filters, held items, contents), anywhere in the blueprint and near a machine: clues for its recipe.
function recipeHints(bp: Blueprint, machines: Block[]) {
  const all = savedIds(bp);
  const near = new Set<string>(),
    world = viewer.neighborhood,
    seen = new Set<Block>();
  for (const m of machines)
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -3; dy <= 2; dy++)
        for (let dz = -2; dz <= 2; dz++) {
          const b = world?.blockAt([m.pos[0] + dx, m.pos[1] + dy, m.pos[2] + dz]);
          if (b?.nbt && !seen.has(b)) {
            seen.add(b);
            nbtIds(placedBlock(bp.palette[b.state],b).nbt, near);
          }
        }
  return { near, blueprint: all };
}
const recipeChoice: RecipeChoice = {
  pickable: (b) => !!current && resources.sources.length > 0 && availableTypes(current, b).length > 0,
  pick: (b, group) => {
    if (!current) return;
    const bp = current,
      back = sideTab,
      types = availableTypes(bp, b);
    const done = () => {
      if (sideTab === 'recipes') {
        sideTab = back;
        applySideTabs();
      }
    };
    editor.showList();
    recipeBook.pick({
      title: resources.name(bp.palette[b.state]) + ' · ' + b.pos.join(' / '),
      types,
      current: sessionOf(bp).picks?.get(b),
      groupSize: group.length + 1,
      hints: recipeHints(bp, [b, ...group]),
      onPick: (r, all) => {
        changeRecipe(
          bp,
          (all ? [b, ...group] : [b]).filter((m) => availableTypes(bp, m).includes(r.type)),
          r.id
        );
        done();
        updateNetworkUI();
      },
      onCancel: done,
    });
    sideTab = 'recipes';
    applySideTabs();
  },
  clear: (b, group) => {
    if (!current) return;
    changeRecipe(current, [b, ...group]);
    updateNetworkUI();
  },
  burner: (mixer) =>
    burnerControl(viewer.neighborhood?.blockAt([mixer.pos[0], mixer.pos[1] - 3, mixer.pos[2]])),
  typeName: (t) => typeLabel(t, resources.names),
  stackName: (st) => (st.tag ? '#' + st.id : displayName(stackKey(st), resources.names)),
};
// Efficiency view: the saw's base time follows the loaded cutting recipes (most common value).
function syncEfficiency() {
  const e = viewer.kinetic.efficiency,
    recipes = resources.recipes();
  // Most common loaded duration of a recipe type, or the default when no recipes are loaded.
  const common = (type: string, fallback: number) => {
    const counts = new Map<number, number>();
    for (const r of recipes)
      if (r.type === type && Number.isInteger(r.duration) && r.duration! > 0)
        counts.set(r.duration!, (counts.get(r.duration!) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  };
  // Version: loaded resources, else the blueprint's data version, else the chosen built-in profile.
  const byData =
    current?.dataVersion === undefined
      ? undefined
      : current.dataVersion >= 3953
        ? '1.21.1'
        : current.dataVersion >= 3465
          ? '1.20.1'
          : undefined;
  const byProfile = ({ mc1201: '1.20.1', mc1211: '1.21.1' } as Record<string, string>)[
    $<HTMLSelectElement>('preset').value
  ];
  const next = {
    sawDuration: common('create:cutting', 50),
    millDuration: common('create:milling', 100),
    crushDuration: common('create:crushing', 100),
    version: resources.minecraftVersion ?? byData ?? byProfile,
  };
  const changed = (Object.keys(next) as (keyof typeof next)[]).some((k) => e[k] !== next[k]);
  // Recipes chosen for single machines, resolved against the loaded resources (a pick the resources lack is dropped).
  const chosen = current && resources.sources.length ? sessionOf(current).picks : undefined,
    picks = new Map<Block, RecipeEntry>();
  if (chosen?.size) {
    const book = resources.recipeBook();
    for (const [b, id] of chosen) {
      const r = book.recipe(id);
      if (r && availableTypes(current!, b).includes(r.type)) picks.set(b, r);
    }
  }
  const signature = [...picks].map(([b, r]) => b.pos.join(',') + '=' + r.id).join(';'),
    pickChanged = signature !== pickSignature;
  pickSignature = signature;
  Object.assign(e, next, { picks });
  return changed || pickChanged;
}
const redrawKinetic = () => viewer.setKineticOption('highlight', viewer.kinetic.options.highlight);
viewer.kinetic.refreshEfficiency = () => {
  redrawKinetic();
  updateNetworkUI();
};
const collectIssues = issueReader();
function followPostal(block: Block, slot: string | undefined, incoming: boolean, handoff: boolean) {
  // The destination of the current arrow is the starting point for a reverse lookup.
  if (current && !busy && viewer.connectionsMode !== 'postal') {
    const next = incoming ? 'postal_send' : handoff ? 'postal' : 'postal_receive';
    $<HTMLSelectElement>('link-mode').value = next;
    viewer.setConnectionsMode(next);
  }
  locateBlock(block, slot);
}
function setPostalDirection(mode: LinkMode) {
  if (!current || busy) return;
  $<HTMLSelectElement>('link-mode').value = mode;
  viewer.setConnectionsMode(mode);
  updateNetworkUI();
}
let shownPostal: typeof viewer.postalReport;
function updateNetworkUI() {
  syncDisplayStates();
  if (viewer.kinetic.mode === 'efficiency' && syncEfficiency()) redrawKinetic();
  $<HTMLButtonElement>('walk-mode').disabled = phone || !current;
  $('transmission-mode')
    .querySelectorAll<HTMLButtonElement>('[data-mode]')
    .forEach((b) => {
      const on = viewer.kineticEnabled && b.dataset.mode === viewer.kinetic.mode;
      b.setAttribute('aria-checked', String(on));
      b.disabled = !current;
    });
  if (!viewer.kineticEnabled || !current) {
    simControls.placing = false;
    viewer.kineticPlacing = false;
  }
  const impact =
    viewer.kineticEnabled && selectedBlock && current && viewer.kinetic.data?.byBlock.has(selectedBlock)
      ? referenceImpact(current.palette[selectedBlock.state].name)
      : undefined;
  const simulated =
    viewer.kineticEnabled &&
    (viewer.kinetic.simulation || viewer.kinetic.signalOverrides.size || viewer.kinetic.options.sourceCheck)
      ? simulatedSpeedLabel(viewer.kinetic, selectedBlock)
      : undefined;
  const powerNote =
    viewer.kineticEnabled && viewer.kinetic.options.sourceCheck
      ? sourceLabel(viewer.kinetic, selectedBlock)
      : undefined;
  const moving =
    viewer.kineticEnabled && current
      ? dynamicLabel(viewer.kinetic, selectedBlock, (b) => resources.name(current!.palette[b.state]))
      : undefined;
  const storage =
    viewer.kineticEnabled && selectedBlock
      ? viewer.kinetic.transport?.containers.get(selectedBlock)
      : undefined;
  const storageInfo =
    storage && storage.members.length > 1
      ? '整体尺寸（X × Y × Z） ' +
        storage.size.join(' × ') +
        '\n交接点 · 输入 ' +
        storage.inputs +
        ' · 输出 ' +
        storage.outputs +
        ' · 双向 ' +
        storage.both +
        (storage.unknown ? ' · 方向待定 ' + storage.unknown : '')
      : '';
  const text =
    viewer.kinetic.mode === 'transport'
      ? storageInfo
      : [powerNote ?? '', simulated ?? (impact ? impactLabel(impact) : ''), moving ?? '']
          .filter(Boolean)
          .join('\n');
  const field = $('selection-impact');
  field.hidden = !text;
  field.textContent = text;
  showEfficiencyCard(
    $('selection-efficiency'),
    viewer.kineticEnabled && viewer.kinetic.mode === 'efficiency' && selectedBlock
      ? viewer.kinetic.efficiencyInfo.get(selectedBlock)
      : undefined,
    viewer.kinetic.efficiency.unit,
    locateBlock,
    (b) => resources.name(current!.palette[b.state]),
    recipeChoice
  );
  const burner =
    viewer.kineticEnabled && viewer.kinetic.mode === 'efficiency' ? burnerControl(selectedBlock) : undefined;
  if (burner) {
    const host = $('selection-efficiency'),
      box = document.createElement('div');
    box.className = 'efficiency-card';
    heatControl(box, burner, '热量');
    box.append(
      Object.assign(document.createElement('p'), {
        className: 'efficiency-note',
        textContent:
          '改的是查看器里打开的蓝图，不改原文件：外观跟着变，搅拌配方的加热检查和经过它的鼓风机加工方式按新热量算。',
      })
    );
    host.append(box);
    host.hidden = false;
  }
  const signal = $('selection-signal');
  signal.replaceChildren();
  if (current && selectedBlock) {
    appendSignalControl(
      signal,
      current,
      selectedBlock,
      resources.name(current.palette[selectedBlock.state]),
      viewer.kinetic.analysis,
      () => {
        if (viewer.kineticEnabled) redrawKinetic();
        updateNetworkUI();
      },
      true
    );
  }
  signal.hidden = !signal.childElementCount;
  const rolesHost = $('selection-roles');
  if (viewer.kineticEnabled && current && selectedBlock) {
    const bp = current;
    showSelectionRoles(
      rolesHost,
      selectionRoles(viewer.kinetic, bp, selectedBlock, (b) => resources.name(bp.palette[b.state])),
      viewer.kinetic.mode,
      (mode) => {
        simControls.placing = false;
        if (selectedBlock) revealNetwork(viewer.kinetic, bp, mode, [selectedBlock]);
        viewer.setKineticMode(mode);
        updateNetworkUI();
      },
      bp,
      (b) => resources.name(bp.palette[b.state]),
      locateBlock
    );
  } else {
    rolesHost.replaceChildren();
    rolesHost.hidden = true;
  }

  const kineticButton = $<HTMLButtonElement>('kinetic-toggle'),
    panel = $('kinetic-legend');
  const kineticOn = viewer.kineticEnabled && !!current;
  kineticButton.disabled = !current;
  kineticButton.setAttribute('aria-pressed', String(kineticOn));
  $('transmission-mode').hidden = !kineticOn;
  panel.hidden = !kineticOn;
  panel.replaceChildren();
  const section = $('kinetic-section'),
    settings = $('kinetic-settings');
  const previousList = settings.querySelector<HTMLElement>('[data-network-list]');
  const restoreFocus = panelFocus(settings);
  const sidebar = settings.closest<HTMLElement>('.right')!;
  // Demonstrations teach expanding the source list. Free play and independent
  // challenges may start with a short list already visible.
  const signalListOpen = settings.querySelector<HTMLDetailsElement>('#signal-source-list')?.open ??
    (lessonHost && !document.body.classList.contains('lesson-challenge') ? false : undefined);
  const signalListScroll = settings.querySelector('.signal-source-list')?.scrollTop ?? 0;
  const sidebarScroll = previousTab === sideTab ? sidebar.scrollTop : (offsets.get(sideTab) ?? 0),
    sidebarRect = sidebar.getBoundingClientRect();
  const oldRect = previousList?.getBoundingClientRect();
  const anchorTop =
    previousList?.dataset.networkList === viewer.kinetic.mode &&
    oldRect &&
    oldRect.bottom > sidebarRect.top &&
    oldRect.top < sidebarRect.bottom
      ? oldRect.top
      : undefined;
  const restoreLists = saveListScroll(settings, viewer.kinetic.mode);
  applySideTabs();
  void section;
  settings.replaceChildren();
  if (!panel.hidden) {
    const bp = current!,
      name = (b: Block) => resources.name(bp.palette[b.state]);
    panels[viewer.kinetic.mode]({
      bp,
      name,
      viewer,
      selectedBlock,
      panel,
      settings,
      locateBlock,
      redrawKinetic,
      updateNetworkUI,
      simControls,
      dynamicControls,
      signalListOpen,
      signalListScroll,
    });
    const networkMode = viewer.kinetic.mode;
    if (networkMode === 'efficiency') {
      showEfficiencyKinds(settings, viewer.kinetic.efficiencyFilter, () => {
        redrawKinetic();
        updateNetworkUI();
      });
      // The same switches as the logistics view: a hidden item network hides its parts here too.
      for (const list of ['transport', 'fluid'] as const)
        showNetworkList(
          settings,
          viewer.kinetic,
          list,
          selectedBlock,
          (number, on) => {
            viewer.setNetworkDisplayed(list, number, on);
            updateNetworkUI();
          },
          locateNetwork
        );
    } else if (networkMode === 'transport') {
      // Item routes and pipe networks each have their own list, following the layer switch.
      const layer = viewer.kinetic.transportLayer;
      for (const list of [
        layer !== 'fluids' ? ('transport' as const) : undefined,
        layer === 'all' || layer === 'fluids' ? ('fluid' as const) : undefined,
      ])
        if (list)
          showNetworkList(
            settings,
            viewer.kinetic,
            list,
            selectedBlock,
            (number, on) => {
              viewer.setNetworkDisplayed(list, number, on);
              updateNetworkUI();
            },
            locateNetwork
          );
    } else if (networkMode !== 'dynamic') {
      showNetworkList(
        settings,
        viewer.kinetic,
        networkMode,
        selectedBlock,
        (number, on) => {
          viewer.setNetworkDisplayed(networkMode, number, on);
          updateNetworkUI();
        },
        locateNetwork
      );
    }
    restoreLists();
    {
      const bp = current!;
      showIssueList(
        settings,
        collectIssues(viewer.kinetic, bp, (b) => resources.name(bp.palette[b.state])),
        (block, mode, group) => {
          simControls.placing = false;
          revealNetwork(viewer.kinetic, bp, mode, group.length ? group : [block]);
          if (viewer.kinetic.mode !== mode) viewer.setKineticMode(mode);
          locateBlock(block, undefined, group);
          updateNetworkUI();
        },
        (b) => bp.palette[b.state]
      );
    }
    // Brightness stays folded at the bottom of the sidebar so issues and mode controls come first.
    showBrightnessSettings(
      settings,
      viewer.kinetic,
      (key, on) => viewer.setKineticOption(key, on),
      kineticStrength.group
    );
    restoreFocus();
    sidebar.scrollTop = sidebarScroll;
    const nextList = settings.querySelector<HTMLElement>('[data-network-list]');
    if (nextList && anchorTop !== undefined)
      sidebar.scrollTop += nextList.getBoundingClientRect().top - anchorTop;
    const active = nextList?.querySelector<HTMLElement>('[data-selected-actor]');
    const previousActor = previousList?.querySelector<HTMLElement>('[data-selected-actor]');
    if (nextList && active && active.dataset.selectedActor !== previousActor?.dataset.selectedActor) {
      const row = active.getBoundingClientRect(),
        bounds = nextList.getBoundingClientRect();
      if (row.top < bounds.top) nextList.scrollTop += row.top - bounds.top;
      else if (row.bottom > bounds.bottom) nextList.scrollTop += row.bottom - bounds.bottom;
    }
  }

  const postal = $('selection-postal');
  if (selectedBlock && current && (viewer.postalReport !== shownPostal || !viewer.postalReport && postal.childElementCount)) {
    shownPostal = viewer.postalReport;
    showPostal(postal, selectedBlock, current, shownPostal, resources, followPostal, setPostalDirection, viewer.connectionsMode, selectedPanel);
  } else if (!selectedBlock) shownPostal = undefined;
  else if (shownPostal) selectPostalDirection(postal, viewer.connectionsMode);
  updateCardSections();
  const mode = $<HTMLSelectElement>('link-mode').value as LinkMode,
    on = viewer.connectionsMode !== 'none',
    button = $<HTMLButtonElement>('network-toggle'),
    legend = $('network-legend');
  button.disabled = !current;
  button.setAttribute('aria-pressed', String(on));
  button.textContent = '链接';
  button.title =
    '在右侧选择仓储网络、显示链接器、机器目标、工厂仪表、邮递地址或全部已存链接。物品和流体走线在「彩虹调试 → 物流」里查看。';
  legend.replaceChildren();
  legend.hidden = !on || !current;
  if (legend.hidden) return;
  if (viewer.searchHighlighted) {
    legend.textContent = '搜索结果正在高亮。清空搜索或关闭高亮后恢复链接显示。';
    return;
  }
  const caption = document.createElement('div');
  caption.className = 'network-caption';
  caption.textContent = mode.startsWith('postal') ? '邮递地址' : '保存的链接 · 只读';
  legend.append(caption);
  const row = (label: string, color: number) => {
    const line = document.createElement('div'),
      swatch = document.createElement('i');
    swatch.style.background = '#' + color.toString(16).padStart(6, '0');
    line.append(swatch, document.createTextNode(label));
    legend.append(line);
  };
  if (mode === 'storage' || mode === 'all') {
    const networks = networksForSelection(viewer.networks, selectedBlock, viewer.selectedPanelSlot);
    for (const n of networks) row(`仓储网络 ${n.index + 1} · ${n.blocks.length} 方块`, n.color);
    if (!networks.length) row('没有保存的仓储网络', 0x9aadb9);
    if (viewer.networks.length > 16) row('仓储网络最多显示前 16 组', 0x9aadb9);
  }
  const links = linksForSelection(viewer.links, selectedBlock, mode, viewer.selectedPanelSlot);
  for (const category of ['display', 'factory', 'machine', 'postal'] as const)
    if (
      (mode === 'all' && category !== 'postal') ||
      mode === category ||
      (category === 'postal' && mode.startsWith('postal'))
    ) {
      const subset = links.filter((l) => l.category === category),
        unresolved = subset.filter((l) =>
          [l.from, l.to].some((e) => e.status !== 'ok' && e.status !== 'air')
        ).length;
      row(
        (category === 'display'
          ? '显示链接器'
          : category === 'factory'
            ? '工厂仪表'
            : category === 'machine'
              ? '机器目标'
              : '邮递关联') +
          ` · ${subset.length} 条` +
          (unresolved ? ` · ${unresolved} 条目标不完整` : ''),
        category === 'postal' && subset.length && subset.every(l=>l.kind==='possible') ? 0xf7c575 : LINK_COLORS[category]
      );
    }
  const note = document.createElement('small');
  if (mode === 'storage') {
    note.textContent = '同色轮廓表示同一仓储网络。点仓储链接站可单看它所在的网络，点空白处恢复全部。';
  } else if (mode.startsWith('postal')) {
    postalDirections(legend, mode, setPostalDirection);
    const report = viewer.postalReport;
    note.textContent = links.length ? postalLegend(links)
      : report?.links.length ? '这个方向没有关联，点「双向」查看另一方向。'
      : report?.own.length ? postalStatus(report)
      : '选择打包机、包裹过滤器所在设备、请求器、货物蛙港或邮箱。';
  } else {
    const help: Partial<Record<LinkMode, string>> = {
      display: '点显示链接器，在「连接信息」中查看信息来源和显示目标。',
      machine: '实线连接机器和目标。蓝线从取物点指向动力臂，橙线从动力臂指向投放点。',
      factory: '点工厂仪表上的面板，查看它与其他面板或设备的关联。',
      all: '同色轮廓表示同一仓储网络，实线表示保存的连接。切换到「邮递地址」可追查包裹去向。',
    };
    note.textContent = [help[mode], ...viewer.linkWarnings].filter(Boolean).join(' ');
  }
  legend.append(note);
}
$('kinetic-toggle').onclick = () => {
  if (!current || busy) return;
  viewer.setKineticEnabled(!viewer.kineticEnabled);
  if (viewer.kineticEnabled) {
    sideTab = 'kinetic';
    window.dispatchEvent(new Event('side-panel-open'));
  }
  updateNetworkUI();
  if (phone && !lessonHost) {
    const mode = $('transmission-mode');
    if (viewer.kineticEnabled) mode.scrollIntoView({ inline: 'end', block: 'nearest' });
    else toolbar.scrollLeft = 0;
  }
};
$('network-toggle').onclick = () => {
  if (busy) return;
  viewer.setConnectionsMode(
    viewer.connectionsMode === 'none' ? ($<HTMLSelectElement>('link-mode').value as LinkMode) : 'none'
  );
  updateNetworkUI();
};
$('link-mode').onchange = () => {
  if (busy) return;
  const mode = $<HTMLSelectElement>('link-mode').value as LinkMode;
  if (current && viewer.connectionsMode !== 'none') viewer.setConnectionsMode(mode);
  updateNetworkUI();
};

let selectedBlock: Block | undefined;
const viewTools = installViewTools(document.querySelector('header')!, message);
const disposeImageExport = installImageExport(
  viewTools.exportButton,
  () => {
    if (!current || busy) return;
    const mode =
      viewer.slice.mode === 'all'
        ? '完整结构'
        : `${['X', 'Y', 'Z'][viewer.slice.axis]} ${viewer.slice.mode === 'single' ? '单层' : viewer.slice.mode === 'above' ? '≥' : '≤'} ${viewer.slice.layer}`;
    const description = [
      current.name,
      mode,
      viewer.ghostLayers ? `隐藏层不透明度 ${Math.round(viewer.ghostOpacity * 100)}%` : '',
      selectedBlock ? '选中坐标 ' + selectedBlock.pos.join(' / ') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const parts = selectedBlock
      ? [
          $('selection-name').textContent ?? '',
          ...[
            'selection-config',
            'selection-logistics',
            'selection-clipboard',
            'selection-sign',
            'selection-postal',
          ].map((id) => selectionSummary($(id))),
        ].filter(Boolean)
      : [];
    return {
      name: current.name,
      capture: (marks: boolean) => viewer.captureImage(marks),
      description,
      selection: parts.length ? parts.join('\n\n') : undefined,
    };
  },
  message
);

const peek = $<HTMLButtonElement>('peek-slice');
let previousCut: typeof viewer.slice | undefined;
function updatePeek() {
  const axis = cutAxis(),
    same =
      selectedBlock &&
      viewer.slice.mode === 'single' &&
      viewer.slice.axis === axis &&
      viewer.slice.layer === selectedBlock.pos[axis];
  if (!same) previousCut = undefined;
  peek.textContent = previousCut ? '恢复剖切' : same ? '显示全部' : '只看这层';
  peek.title = previousCut
    ? '恢复刚才的剖切范围'
    : same
      ? '取消剖切'
      : '按当前 ' + 'XYZ'[axis] + ' 轴只看选中方块所在层';
}
peek.onclick = () => {
  if (!selectedBlock || !current || busy) return;
  const mode = $<HTMLSelectElement>('slice-mode'),
    slider = $<HTMLInputElement>('layer');
  if (previousCut) {
    const old = previousCut;
    previousCut = undefined;
    setCutAxis(old.axis);
    slider.max = String(current.size[old.axis] - 1);
    slider.value = String(old.layer);
    mode.value = old.mode;
  } else if (viewer.slice.mode === 'single') {
    mode.value = 'all';
  } else {
    previousCut = { ...viewer.slice };
    slider.value = String(selectedBlock.pos[cutAxis()]);
    mode.value = 'single';
  }
  applySlice();
};
let selectedPanel:string|undefined;
function renderFacts(block:Block,slot=selectedPanel) {
  if(!current)return;
  const s=shownStates.get(block)??current.palette[block.state], notes=viewer.diagnostics.get(block.state)??[];
  $('selection-facts').replaceChildren(
    ...[
      ...(resources.versionIssue(s) ? ['版本不匹配 · 蓝色占位'] : []),
      ...selectionFacts(s, block),
      ...networksForSelection(viewer.networks, block, slot)
        .filter((n) => n.blocks.includes(block))
        .map((n) => '仓储网络 ' + (n.index + 1)),
    ].map((value) => {
      const chip = document.createElement('span');
      chip.textContent = value;
      return chip;
    })
  );
  text('selection-more-label', notes.length ? `详情 · ${notes.length} 条显示说明` : '详情');
  const fields = Object.entries(s.properties)
    .map(
      ([k, v]) =>
        `<dt>${escape(propertyNames[k] ?? k)}</dt><dd title="${escape(v)}">${escape(propertyValue(v))}</dd>`
    )
    .join('');
  const wasOpen=document.getElementById('machine-raw')?.hasAttribute('open');
  $('details').innerHTML =
    `${shownStates.has(block)?'<small>当前模拟状态</small>':''}<dl>${fields || '<dt>属性</dt><dd>无</dd>'}</dl>${notes.map((n) => `<p class="warning">${escape(n)}</p>`).join('')}${block.nbt ? `<details id="machine-raw"><summary>保存的机器数据（只读）</summary><pre>${escape(JSON.stringify(plain(block.nbt), (_, v) => (typeof v === 'bigint' ? v.toString() + 'n' : ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<unknown>) : v), 2))}</pre></details>` : ''}`;
  if(wasOpen)document.getElementById('machine-raw')?.setAttribute('open','');
}
viewer.onPick = (block?: Block, slot?: string) => {
  const panels = $('selection-panels');
  panels.replaceChildren();
  panels.hidden = true;
  selectedBlock = block;
  selectedPanel=slot;
  editor.work.pick(block);
  updatePeek();
  floatingCard.selection(!!block);
  updateNetworkUI();
  $('selection-content').scrollTop = 0;
  const shown = !!block && !!current;
  $('selection-card').hidden = !shown;
  ($('focus') as HTMLButtonElement).disabled = !shown;
  ($('selection-more') as HTMLDetailsElement).open = false;
  if (!block || !current) {
    $('details').replaceChildren();
    $('selection-config').replaceChildren();
    $('selection-logistics').replaceChildren();
    $('selection-clipboard').replaceChildren();
    $('selection-sign').replaceChildren();
    $('selection-links').replaceChildren();
    $('selection-postal').replaceChildren();
    return;
  }
  const s = current.palette[block.state];
  const labels: Record<string, string> = {
    top_left: '左上',
    top_right: '右上',
    bottom_left: '左下',
    bottom_right: '右下',
  };
  if (slot) {
    panels.hidden = false;
    for (const key of activePanelSlots(block)) {
      const button = document.createElement('button');
      button.textContent = labels[key] + '仪表';
      button.setAttribute('aria-pressed', String(key === slot));
      button.onclick = () => viewer.select(block, key);
      panels.append(button);
    }
  }
  text('selection-name', resources.name(s) + (slot ? ' · ' + labels[slot] : ''));
  {
    const recipes = $('selection-recipes') as HTMLButtonElement,
      types = availableTypes(current!, block);
    recipes.hidden = !resources.sources.length;
    recipes.title = types.length ? '在配方书里看这台机器能做的配方' : '在配方书里看这个方块怎么做';
    recipes.onclick = () => {
      editor.showList();
      recipeBook.openView(types.length ? { machine: s.name, types } : { item: s.name, tab: 'sources' });
      sideTab = 'recipes';
      applySideTabs();
    };
  }
  text('selection-id', s.name);
  text('selection-position', `坐标：${block.pos.join(' / ')}`);
  renderFacts(block);
  showLogistics($('selection-logistics'), s, placedBlock(s,block), resources, icons, viewer.neighborhood);
  showClipboard($('selection-clipboard'), s, block, resources, icons);
  showSign($('selection-sign'), s, block, resources);
  showLinks(
    $('selection-links'),
    block,
    current,
    viewer.links.filter((l) => l.category !== 'postal'),
    resources,
    locateBlock,
    slot
  );
  showConfig(
    $('selection-config'),
    s,
    block,
    current,
    resources,
    icons,
    () => {
      ($('selection-more') as HTMLDetailsElement).open = true;
      const raw = document.getElementById('machine-raw') as HTMLDetailsElement | null;
      if (raw) {
        raw.open = true;
        raw.scrollIntoView({ block: 'nearest' });
      }
    },
    slot
  );
  updateCardSections();
};
$('dismiss-selection').onclick = () => viewer.select();
installSections($('selection-card'));
function updateCardSections() {
  const card = $('selection-card');
  if (card.hidden) return;
  const filled = (id: string) => {
    const el = $(id);
    return !el.hidden && el.childNodes.length > 0;
  };
  const mode = viewer.connectionsMode;
  let focus: SectionKey | undefined = viewer.kineticEnabled
    ? viewer.kinetic.mode === 'transport' && filled('selection-logistics')
      ? 'logistics'
      : 'roles'
    : mode !== 'none'
      ? mode.startsWith('postal')
        ? 'postal'
        : 'links'
      : 'config';
  const order: [SectionKey, string][] = [
    ['config', 'selection-config'],
    ['logistics', 'selection-logistics'],
    ['clipboard', 'selection-clipboard'],
    ['sign', 'selection-sign'],
    ['links', 'selection-links'],
    ['postal', 'selection-postal'],
    ['roles', 'selection-roles'],
  ];
  const ids = Object.fromEntries(order) as Record<SectionKey, string>;
  if (!focus || !filled(ids[focus])) focus = order.find(([, id]) => filled(id))?.[0];
  const roles = [...$('selection-roles').querySelectorAll('.selection-role strong')]
    .map((e) => e.textContent)
    .join(' · ');
  refreshSections(card, focus, { roles });
}

$('selected-actions').onclick = () => {
  if (!selectedBlock) return;
  const rect = $('selected-actions').getBoundingClientRect();
  viewer.onContext(selectedBlock, rect.left, rect.bottom);
};
const toolbar = document.querySelector<HTMLElement>('.view-toolbar')!,
  card = $('selection-card');
const placeBanner = () => {
  const b = $('resource-banner');
  if (!b.hidden) b.style.top = toolbar.offsetTop + toolbar.offsetHeight + 8 + 'px';
};
new ResizeObserver(placeBanner).observe(toolbar);
if (phone && !lessonHost) installPhoneToolbar(toolbar);
const floatingCard = installFloatingCard(
  card,
  card.querySelector<HTMLElement>('.selection-heading')!,
  toolbar,
  document.querySelector<HTMLElement>('.workspace')!,
  $('reset-selection'),
  $('resize-selection'),
  [
    document.querySelector<HTMLElement>('.overlay-legends')!,
    $('resource-banner'),
    $('side-handle'),
    $('view-compass'),
    document.querySelector<HTMLElement>('.viewport-hint')!,
  ]
);
const compass = $('view-compass');
let lastCompassAngle = NaN;
viewer.onCameraDraw = () => {
  editor.project();
  dragDiagnostics.draw();
  compass.hidden = !viewer.blueprint;
  if (compass.hidden) return;
  const right = viewer.camera.matrixWorld.elements;
  const angle = Math.round((-Math.atan2(right[2], right[0]) * 1800) / Math.PI) / 10;
  if (angle === lastCompassAngle) return;
  lastCompassAngle = angle;
  compass.style.setProperty('--turn', angle + 'deg');
};
viewer.onSelectionPosition = (anchor) => floatingCard.anchor(anchor, viewer.connectionsMode.startsWith('postal'));

function cutAxis() {
  return Number(document.querySelector<HTMLInputElement>('input[name="cut-axis"]:checked')!.value);
}
function setCutAxis(axis: number) {
  document.querySelector<HTMLInputElement>('input[name="cut-axis"][value="' + axis + '"]')!.checked = true;
  updateSliceModeLabels();
}
function setLayerLimit(reset = false) {
  const axis = cutAxis(),
    slider = $('layer') as HTMLInputElement;
  slider.max = String(Math.max(0, (current?.size[axis] ?? 1) - 1));
  slider.value = reset
    ? $<HTMLSelectElement>('slice-mode').value === 'above'
      ? '0'
      : slider.max
    : String(Math.min(Number(slider.value), Number(slider.max)));
  applySlice();
}

// The counts in the legend and the lists are of what is shown: refresh them once the slider rests.
let sliceTimer = 0;
viewer.onSlice = () => {
  updatePeek();
  clearTimeout(sliceTimer);
  if (viewer.kineticEnabled && current)
    sliceTimer = window.setTimeout(() => {
      if (viewer.kineticEnabled && current) updateNetworkUI();
    }, 150);
};
function readSliceMode() {
  const mode = $<HTMLSelectElement>('slice-mode').value;
  return mode === 'above' || mode === 'below' || mode === 'single' ? mode : 'all';
}
function applySlice() {
  const slider = $('layer') as HTMLInputElement;
  appearance.showLayer(slider.value);
  $('walk-keep-option').hidden = phone || ($('slice-mode') as HTMLSelectElement).value === 'all';
  viewer.setSlice({ axis: cutAxis(), layer: Number(slider.value), mode: readSliceMode() });
  queueView();
}
async function openBytes(buffer: ArrayBuffer, name: string, source: BlueprintSource = { label: '设备文件' }) {
  checkFileSize(buffer.byteLength);
  progress('正在解析蓝图…');
  const snapshot = new Blob([buffer]);
  const key = await blueprintViewKey(buffer).catch(() => undefined);
  const worker = new ParserWorker();
  const bp = await new Promise<Blueprint>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error('蓝图解析超时，已停止。'));
    }, 30000);
    worker.onmessage = (e) => {
      clearTimeout(timer);
      worker.terminate();
      if (!e.data.error) return resolve(e.data.blueprint);
      const reason = String(e.data.error);
      const advice = /[\u4e00-\u9fff]/.test(reason) ? reason : '请重新选择完整的 .nbt 文件。';
      reject(new Error('无法读取蓝图。' + advice + (current ? '当前蓝图已保留。' : ''), { cause: reason }));
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      worker.terminate();
      reject(new Error(e.message || '蓝图解析器未能启动，请重新打开查看器。'));
    };
    worker.postMessage({ buffer, name }, [buffer]);
  });
  if (!editor.work.discard()) throw Error('已保留当前蓝图和修改。');
  if (key) sessionOf(bp).key = key;
  await render(bp);
  try {
    if (!key) throw new Error('无法生成内容指纹');
    const version =
      bp.dataVersion === 3465
        ? 'MC 1.20.1'
        : bp.dataVersion === 3955
          ? 'MC 1.21.1'
          : bp.dataVersion
            ? '数据版本 ' + bp.dataVersion
            : '';
    const info = [version, bp.size.join('×')].filter(Boolean).join(' · ');
    session.blueprint = { id: await rememberBlueprint(name, key, snapshot, info, source), name };
  } catch {
    session.blueprint = undefined;
    completionText = '蓝图已打开，当前浏览器未能保存最近记录。';
  }
}
const scanFolder = !hosted() && !lessonHost && !phone
  ? installSchematicFolder($('local-folder'), handle => {
      closeBlueprintMenu();
      void task(async () => {
        const file = await handle.getFile();
        await openBytes(await fileBytes(file), file.name, { handle, label: '本地目录' });
      });
    })
  : undefined;
closeBlueprintMenu = installRecentMenu(
  $<HTMLButtonElement>('recent-toggle'),
  $('recent-list'),
  task,
  openBytes,
  (s) => {
    completionText = [completionText, s].filter(Boolean).join(' ');
  },
  !hosted(),
  () => {
    const selected = catalog;
    void scanFolder?.(selected?.id ?? '');
    if (selected?.hasSchematicsDirectory) {
      void loadCatalog(selected.id).then(fresh => {
        if (selected === catalog && !$('recent-list').hidden) {
          selected.blueprints = fresh.blueprints;
          showBlueprintList(selected);
        }
      }).catch(() => {
        if (selected === catalog) text('folder', '目录暂时无法读取，请点刷新重试。');
      });
    }
  },
  (id) => {
    if (session.blueprint?.id === id) {
      session.blueprint = undefined;
      saveSession();
    }
  }
).close;
async function ensureChinese(res: Resources) {
  if (res.files.has('assets/minecraft/lang/zh_cn.json')) return;
  const id = ({ '1.20.1': 'mc1201', '1.21.1': 'mc1211' } as Record<string, string>)[
    res.minecraftVersion ?? ''
  ];
  if (!id) return;
  try {
    const selected = await loadCatalog(id);
    if (selected.language) res.addLanguage(new Uint8Array(await resourceBytes(selected.language)));
  } catch {
    message('中文名称资源未能读取，部分名称暂用英文；可重试加载内置实例。');
  }
}
// A draft can be reopened before its manually imported resources. Loading the
// matching game version should not discard a pending belt end or selection.
function keepToolsForReload() {
  const bp = current;
  if (!bp || !editor.work.enabled) return;
  const tools = editor.work.checkpoint(), slot = editor.work.slot;
  const mode = viewer.kineticEnabled && viewer.kinetic.mode;
  return () => {
    if (bp !== current || bp.dataVersion !== resources.dataVersion) return;
    editor.work.restoreSlot(slot);
    viewer.kinetic.analysis.resumeInputs(bp, p => viewer.blockAt(p), tools.inputs);
    if (mode) {
      viewer.setKineticMode(mode);
      viewer.setKineticEnabled(true);
      updateNetworkUI();
    }
    editor.work.resumeTools(tools);
  };
}
async function readPacks(packs: File[], restoring = false) {
  for (const file of packs) checkFileSize(file.size, resourceLimit);
  const prepared = [];
  for (const file of packs) {
    progress((restoring ? '正在恢复资源：' : '正在读取资源：') + file.name);
    prepared.push(await resources.prepareImport(await fileBytes(file, resourceLimit), file.name));
  }
  // File pickers may sort a mod before the client. Start with a clean base
  // when manually changing mod versions on the same Minecraft version.
  const client = prepared.findIndex((apply) => apply.client);
  if (client > 0) {
    packs = [...packs];
    packs.unshift(...packs.splice(client, 1));
    prepared.unshift(...prepared.splice(client, 1));
  }
  let start = 0;
  // A resumed visit can list names the player hasn't re-imported yet.
  let retained = session.dropped.filter((name) => resources.sources.includes(name));
  for (const [index, file] of packs.entries()) {
    if (prepared[index](true).replace) {
      start = index;
      retained = [];
      session.builtin = session.builtinName = undefined;
      session.dropped = [];
    }
    session.dropped = [...session.dropped.filter((n) => n !== file.name), file.name];
  }
  await ensureChinese(resources);
  sourceInfo();
  if (!restoring) {
    const notice = await importCache.save(packs.slice(start), retained, session.builtin);
    if (notice) completionText = notice;
    saveSession();
  }
}
async function files(list: File[]) {
  const packs = list.filter((f) => /\.(jar|zip)$/i.test(f.name)),
    blueprints = list.filter((f) => /\.nbt$/i.test(f.name));
  if (!packs.length && !blueprints.length) throw new Error('请选择 .nbt 蓝图或 .jar / .zip 资源。');
  if (blueprints.length > 1) throw new Error('请一次打开一份蓝图。');
  if (blueprints.length) checkFileSize(blueprints[0].size);
  const resume = !blueprints.length ? keepToolsForReload() : undefined;
  if (packs.length) await readPacks(packs);
  if (packs.length && bookAfterDrop) {
    recipeBook.resume(bookAfterDrop);
    bookAfterDrop = undefined;
  }
  if (blueprints.length) await openBytes(await fileBytes(blueprints[0]), blueprints[0].name);
  else if (current) {
    await render(current);
    resume?.();
  }
}
async function loadBuiltInResources(profileId?: string, restoring = false, saved?: CachedImports) {
  const id = profileId || catalog?.id;
  const cached = saved ?? (id ? await importCache.open(importCache.id, id) : undefined);
  const prior = cached?.base;
  let next = new Resources();
  let version: string;
  let result: Awaited<ReturnType<typeof loadLayers>> | undefined;
  const apply = async (bytes: ArrayBuffer, name: string, language: boolean) => {
    if (language) next.addLanguage(new Uint8Array(bytes));
    else await next.add(bytes, name);
  };
  try {
    // Recheck on an explicit click even when the tab has been open across a release.
    if (restoring && !catalog && prior) throw Error('资源清单暂不可用');
    const selected = restoring && catalog && catalog.id === id ? catalog : await loadCatalog(id);
    if (id && selected.id !== id) throw Error('内置资源版本与选择不符。');
    if (selected !== catalog) {
      ++catalogRevision;
      showCatalog(selected);
      $<HTMLButtonElement>('retry-catalog').disabled = false;
    }
    version = selected.version;
    result = await loadLayers(selected, prior, apply, (name, i, count, got, size) => {
      const amount = got ? ' · ' + mb(got) + (size ? ' / ' + mb(size) : '') : '';
      progress('正在加载 ' + name + '（' + (i + 1) + '/' + count + '）' + amount,
        (i + (got && size ? Math.min(1, got / size) : 0)) / count);
    }, importCache.enabled);
  } catch (error) {
    if (!prior) throw error;
    if (!restoring && session.builtin === id && resources.sources.length) {
      completionText = '更新失败，继续使用当前资源。' + (error as Error).message;
      return;
    }
    // Never mix downloaded layers with the previous version after a partial update.
    next = new Resources();
    for (const entry of prior.layers) await apply(await readLayer(entry), entry.name, !!entry.language);
    version = prior.version;
    completionText = '更新失败，已使用上次缓存的 ' + version + '。';
  }
  progress('正在整理资源…', 1);
  const resume = keepToolsForReload();
  resources = next;
  session.builtin = id ?? catalog?.id;
  session.builtinName = version;
  session.dropped = [];
  sourceInfo();
  const addons = restoring ? [...(cached?.files ?? [])] : [];
  if (addons.length) {
    try {
      await readPacks(addons, true);
    } catch {
      addons.length = 0;
      completionText = '已恢复内置资源，手动附属需重新导入。';
    }
  }
  const base = result?.base ?? prior;
  if (base?.layers.length && ((result && !result.unchanged) || (cached && addons.length !== cached.files.length))) {
    const notice = await importCache.save(addons, [], session.builtin, base);
    if (notice) completionText = [completionText, notice].filter(Boolean).join(' ');
  }
  if (result?.missingLanguage) completionText += ' 原版中文名称暂不可用，下次加载时重试。';
  if (!restoring) saveSession();
  if (current) {
    await render(current);
    resume?.();
  }
}
$('instance').onclick = () => task(() => loadBuiltInResources());
$('resource-banner-action').onclick = () => {
  if (recommendedProfileId) void task(() => loadBuiltInResources(recommendedProfileId));
  else openSettings();
};
$('resource-banner-close').onclick = () => {
  bannerDismissedFor = current;
  updateResourceBanner();
};
$('resources').onclick = () => ($('resource-input') as HTMLInputElement).click();
$('open').onclick = () =>
  task(async () => {
    const handle = await pickBlueprint($<HTMLInputElement>('nbt-input'));
    if (handle) {
      const file = await handle.getFile();
      await openBytes(await fileBytes(file), file.name, { label: '设备原文件', handle });
    }
  });
for (const id of ['resource-input', 'nbt-input'])
  $<HTMLInputElement>(id).onchange = (e) => {
    const input = e.target as HTMLInputElement;
    const selected = Array.from(input.files ?? []);
    input.value = '';
    void task(() => files(selected));
  };
$('refresh').onclick = () => task(refresh);
$('focus').onclick = () => viewer.focus();
$('close').onclick = () => {
  if (busy || !editor.work.discard()) return;
  session.blueprint = undefined;
  walk.stop();
  saveView();
  viewReady = false;
  activeViewKey = undefined;
  ($('reset-view-memory') as HTMLButtonElement).disabled = true;
  viewer.clear();
  resetVisibilityUI();
  console.info('viewer closed ' + JSON.stringify(viewer.metrics()));
  current = undefined;
  updateBlockBrowser(undefined, (s) => resources.name(s));
  editor.blueprintChanged();
  recipeBook.blueprintChanged();
  updateGlueUI();
  updateNetworkUI();
  updateResourceBanner();
  $('empty').hidden = false;
  appearance.showName(undefined);
  $('slice-bar').hidden = true;
  $('slice-empty').hidden = false;
  overview.clear();
  text('summary', '尚未打开蓝图');
  text('diagnostics', '载入后会列出未支持的外观和缺失资源。');
  text('stats', '本地读取 · 不修改原文件');
  message('已关闭蓝图');
  setLayerLimit();
};
document
  .querySelectorAll<HTMLButtonElement>('[data-view]')
  .forEach((b) => (b.onclick = () => viewer.view(b.dataset.view!)));
{
  const pick = $<HTMLSelectElement>('view-pick');
  pick.onchange = () => {
    if (pick.value.startsWith('floor-')) message(walk.floor.adjust(pick.value));
    else if (pick.value) viewer.view(pick.value);
    pick.value = '';
  };
}
document.querySelectorAll<HTMLInputElement>('input[name="cut-axis"]').forEach(
  (input) =>
    (input.onchange = () => {
      updateSliceModeLabels();
      setLayerLimit(true);
    })
);
$('slice-mode').onchange = applySlice;
$('layer').oninput = applySlice;
for (const [id, delta] of [
  ['prev', -1],
  ['next', 1],
] as const)
  $(id).onclick = () => {
    const slider = $('layer') as HTMLInputElement;
    slider.value = String(Math.max(0, Math.min(Number(slider.max), Number(slider.value) + delta)));
    if (($('slice-mode') as HTMLSelectElement).value === 'all')
      ($('slice-mode') as HTMLSelectElement).value = 'single';
    applySlice();
  };
window.addEventListener('dragover', (e) => {
  e.preventDefault();
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (lessonHost || document.querySelector('.ponder-host[open], .ponder-home[open], .ponder-guide')) return;
  if (e.dataTransfer?.files.length) void task(() => files(Array.from(e.dataTransfer!.files)));
});
if (matchMedia('(pointer:coarse)').matches)
  setTip(
    document.querySelector<HTMLElement>('.viewport-hint')!,
    '单指旋转 · 双指缩放和平移 · 轻点方块后，点信息卡的半虚线方块图标选择隐藏范围'
  );
// Settings: resources, focus distance and the performance check.
feedbackInfo = () => {
  const panel = { kinetic: '彩虹调试', find: '查看', overview: '概览', recipes: '配方', blocks: '方块库' };
  return {
    minecraft: String(current?.dataVersion ?? '未指定'),
    resources: String(resources.minecraftVersion ?? resources.dataVersion ?? '未加载'),
    feature: (walk.active ? '漫游 · ' : '') + (editor.work.enabled ? '编辑 · ' : '') + panel[sideTab],
    size: current?.size.join(' × ') ?? '未打开',
    blocks: String(current?.blocks.length ?? 0),
  };
};
$('empty-resources').onclick = () => {
  if (resources.sources.length || !catalog) openSettings();
  else void task(() => loadBuiltInResources());
};
$('new-blueprint').onclick = () => {
  if (busy) return;
  if (walk.active) return message('请先退出漫游，再新建蓝图。');
  closeBlueprintMenu();
  newBlueprintPanel(resources.minecraftVersion, $<HTMLSelectElement>('preset'), (name, profile) => {
    const bp = blankBlueprint(name, resources.dataVersion ?? 0);
    if (!editor.work.discard()) return false;
    void task(async () => {
      if (!resources.dataVersion) await loadBuiltInResources(profile);
      if (!resources.dataVersion) throw Error('请先在设置中加载游戏资源。');
      bp.dataVersion = resources.dataVersion;
      session.blueprint = undefined;
      await render(bp);
      viewer.view('home');
      bookToggle.checked = false;
      const saved = await editor.work.start();
      saveSession();
      completionText = saved
        ? '从方块库选材，右键点地板放置，左键拆除。'
        : '未能暂存新蓝图，请在关闭前手动暂存或导出。';
    });
    return true;
  });
};
$('empty-open').onclick = () => $('recent-toggle').click();
$('performance-check').addEventListener('click', () => settingsDialog.close(), { capture: true });
applySideTabs();
updateSliceModeLabels();
viewMemoryNote();
sourceInfo();
// The visit as it stands, kept for the "恢复上一次查看内容" question next time (not before that question is answered).
function saveSession(withTools = false) {
  if (!sessionReady) return;
  const draftId = current ? editor.work.draftId : undefined;
  const at = Date.now();
  if (withTools && draftId && !busy && !walk.active) {
    void saveProgress(draftId, at, editor.work.checkpoint()).catch(() =>
      message('临时选区未能保存，草稿仍可单独打开。')
    );
  }
  writeSession(preferences, {
    v: 1,
    at,
    blueprint: current ? session.blueprint : undefined,
    draftId,
    draftSlot: draftId ? editor.work.slot : undefined,
    draftView: draftId && !busy && !walk.active && viewReady
      ? viewToSave()
      : undefined,
    builtin: session.builtin,
    builtinName: session.builtinName,
    dropped: session.dropped,
    importId: importCache.id,
    tab: sideTab,
    book: recipeBook.page,
    kinetic: current && viewer.kineticEnabled ? viewer.kinetic.mode : undefined,
  });
}
// Dispose only on actual page exit. A player may cancel the unsaved edits prompt.
let unloading = false;
function checkpoint() {
  editor.work.flushDraft();
  saveSession(true);
  if (!busy) saveView();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !unloading) checkpoint();
});
window.addEventListener('beforeunload', (event) => {
  if (!lessonHost && editor.work.dirty) {
    editor.work.flushDraft();
    event.preventDefault();
    event.returnValue = true;
  }
});
const lessonEvents = lessonHost && new AbortController();
window.addEventListener('pagehide', (event) => {
  checkpoint();
  if (event.persisted) return;
  unloading = true;
  shell.abort();
  graphics?.dispose();
  lessonEvents?.abort();
  clearTimeout(viewTimer);
  viewer.controls.removeEventListener('change', queueView);
  disposeImageExport();
  viewTools.dispose();
  floatingCard.dispose();
  editor.dispose();
  recipeBook.dispose();
  dragDiagnostics.dispose();
  walk.dispose();
  viewer.dispose();
});
if (lessonHost && lessonEvents) {
  void startLesson(lessonHost, lessonEvents.signal, {
    viewer,
    editor,
    render,
    prepareBook: recipeBook.prepare,
    rewindBook: recipeBook.rewindLesson,
    hideBook: () => { bookToggle.checked = false; },
    busy: () => busy,
    restoreUI(view) {
      Object.assign(simControls, { rpm: 64, sign: 1, message: '' });
      if (current && lessonHost?.course === 'efficiency') sessionOf(current).picks?.clear();
      sideTab = 'find';
      bookToggle.checked = false;
      $<HTMLSelectElement>('link-mode').value = 'storage';
      restoreViewUI(view);
      resetVisibilityUI();
      updateNetworkUI();
      applySideTabs();
    },
    reserveBottom(bottom, corner) {
      floatingCard.reserveBottom(bottom, corner);
      viewer.reserveOverlay(bottom, corner);
    },
  });
} else {
  installPonder({
    viewer,
    iconUrls: () => icons.urls,
    resources: () => resources,
    async prepareLesson() {
      // Only a fresh workbench can take the same default as “新建”.
      if (current || session.dropped.length || resources.sources.length) return resources;
      await task(() => loadBuiltInResources());
      return resources.dataVersion ? resources : undefined;
    },
    busy: () => busy || walk.active,
    message,
    hasBlueprint: () => !!current,
    hasFillMaterial: editor.hasFillMaterial,
    selectedBlock: () => selectedBlock,
    previewSignals() {
      const restore = viewer.kinetic.analysis.previewSignals();
      return () => {
        if (!restore()) return;
        viewer.setKineticOption('highlight', viewer.kinetic.options.highlight);
        updateNetworkUI();
      };
    },
    inspect() {
      const snapshot = () =>
        captureView(viewer.camera, viewer.controls, viewer.slice, viewer.ghostLayers, viewer.ghostOpacity);
      const cut = previousCut;
      let temporary = false;
      const bookmark = {
        blueprint: current!,
        view: snapshot(),
        finishCut() {
          if (temporary) reset();
        },
      };
      inspectionView = bookmark;
      const reset = () => {
        if (current !== bookmark.blueprint || busy || unloading) return;
        restoreViewUI(bookmark.view);
        previousCut = cut;
        updatePeek();
        temporary = false;
      };
      return {
        reveal(block) {
          if (current !== bookmark.blueprint || busy || unloading) return;
          restoreViewUI(throughLayer(snapshot(), block.pos, viewer.focusDistance));
          temporary = true;
        },
        reset,
        close() {
          bookmark.finishCut();
          if (inspectionView === bookmark) inspectionView = undefined;
          if (!unloading) queueView();
        },
      };
    },
    remember() {
      const bp = current,
        tab = sideTab,
        editing = editor.work.enabled,
        expanded = $('edit-more').getAttribute('aria-expanded') === 'true',
        book = bookToggle.checked;
      const side = document.querySelector<HTMLElement>('.right')!,
        offset = side.scrollTop;
      const mode = viewer.kinetic.mode,
        active = viewer.kineticEnabled,
        links = viewer.connectionsMode,
        linkType = $<HTMLSelectElement>('link-mode').value;
      const view = captureView(
        viewer.camera,
        viewer.controls,
        viewer.slice,
        viewer.ghostLayers,
        viewer.ghostOpacity
      );
      const signalOpen = document.querySelector<HTMLDetailsElement>('#signal-source-list')?.open;
      const tools = editor.work.checkpoint();
      const selection = selectedBlock,
        priorCut = previousCut,
        panel = viewer.selectedPanelSlot,
        group = viewer.kinetic.focusGroup;
      return () => {
        if (busy || unloading || current !== bp) return;
        if (($('edit-more').getAttribute('aria-expanded') === 'true') !== expanded) $('edit-more').click();
        if (editor.work.enabled !== editing) $('edit-toggle').click();
        if (viewer.kinetic.mode !== mode) viewer.setKineticMode(mode);
        if (viewer.kineticEnabled !== active) viewer.setKineticEnabled(active);
        sideTab = tab;
        bookToggle.checked = book;
        if (bp) restoreViewUI(view);
        $<HTMLSelectElement>('link-mode').value = linkType;
        if (links !== viewer.connectionsMode) viewer.setConnectionsMode(links);
        if (selectedBlock !== selection || viewer.selectedPanelSlot !== panel)
          viewer.select(selection, panel, group);
        previousCut = priorCut;
        updatePeek();
        updateNetworkUI();
        const signals = document.querySelector<HTMLDetailsElement>('#signal-source-list');
        if (signals && signalOpen !== undefined) signals.open = signalOpen;
        if (editing) editor.work.resumeTools(tools);
        window.dispatchEvent(new Event(tools.collapsed ? 'side-panel-close' : 'side-panel-open'));
        side.scrollTop = offset;
      };
    },
  });
  // A tab switch mid-recovery must not replace the saved visit with a half-loaded one.
  // An optional catalog must not hold the header or feedback hostage on a slow network.
  const catalogReady = refresh(true).then(() => {
    if ($('status').textContent === '正在启动…') message('就绪');
  });
  void resumeLastVisit(catalogReady, {
    importCache, viewer, session, task, openBytes, message,
    work: editor.work,
    current: () => current,
    async loadBuiltin(id, saved) {
      await loadBuiltInResources(id, true, saved);
    },
    loadPacks: (files) => readPacks(files, true),
    restorePanels(last) {
      if (last.kinetic && current) {
        viewer.setKineticMode(last.kinetic as Parameters<typeof viewer.setKineticMode>[0]);
        viewer.setKineticEnabled(true);
        updateNetworkUI();
      }
      sideTab = last.tab;
      applySideTabs();
    },
    deferBook(book) { bookAfterDrop = book; },
    resumeBook: recipeBook.resume,
    discard() { sessionReady = true; saveSession(); },
    report(note) { completionText = [completionText, note].filter(Boolean).join(' '); },
  }).catch(() => {
    message('未能恢复上次会话。可从本机草稿重新打开，或手动导入蓝图。');
  }).finally(() => { sessionReady = true; });
}
}
