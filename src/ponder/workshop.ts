import { feedbackTarget, lessonFeedback } from '../ui/feedback.ts';
import { challengeDock } from './challenge-dock.ts';
import type { LessonWorkspace } from './bootstrap.ts';
import type { LessonHost } from './bridge.ts';
import { el } from '../ui/elements.ts';
import { captions, feedback, scrubMotion } from './motion.ts';
import { player, celebrate, playerCommand } from './player.ts';
import { callouts, trackMarks } from './callouts.ts';
import { scrubber } from './seek.ts';
import { captureView } from '../view-memory.ts';
import { challengeHint } from './hints.ts';
import { inspectGoal, type Goal } from './outcomes.ts';
import { lessonPosition } from './targets.ts';
import { practiceCommand, practiceHistory } from './practice-history.ts';
import { cueTiming, timings } from './lesson.ts';
import { walkPreview } from './walk-preview.ts';
import { editAction, keyLabel } from '../edit/shortcuts.ts';
import { phone } from '../ui/phone.ts';
import { catalog, volumeOf } from './catalog.ts';
import { example } from './scenes.ts';
import { tasks, type Step } from './tasks.ts';
import { lessonTarget } from './target.ts';
import { followLesson } from './follow.ts';
import { elementBox, layerButton, spotlight, visibleControl, type Rect } from './spotlight.ts';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function find(step: Pick<Step, 'selector' | 'words'>) {
  const e = visibleControl(step.selector, document, step.words);
  return e instanceof HTMLLabelElement && e.control ? e.control : e;
}
function match(step: Step) {
  if (step.ok) return step.ok();
  if (step.value === undefined) return true;
  return (find(step) as HTMLInputElement | undefined)?.value === step.value;
}
function doAction(step: Step, target: HTMLElement) {
  if (step.read) return;
  if (step.perform) return step.perform();
  if (step.value === undefined) return target.click();
  const input = target as HTMLInputElement;
  input.value = step.value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.blur();
}
export async function workshop(host: LessonHost, signal: AbortSignal, app: LessonWorkspace) {
  const { viewer, editor, render, restoreUI, rewindBook, reserveBottom } = app;
  const course = catalog.find((c) => c.id === host.course)!;
  await render(example(course.id, host.resources.dataVersion!));
  if (document.body.classList.contains('panels-hidden')) document.getElementById('side-handle')!.click();
  if (signal.aborted) return;
  const releaseMarks = trackMarks(viewer);
  const lesson = tasks(course.id, viewer, editor, host.resources);
  const { steps } = lesson;
  const previewWalk = course.id === 'walk' ? walkPreview(viewer, editor) : undefined;
  const needsHistory = course.id === 'edit' || course.id === 'project';
  let target: Goal = lesson;
  let completed = false,
    readySince = 0,
    lastTick = 0,
    signature = '';
  const checklist = el('div', 'ponder-goals'),
    extra = el('small', 'ponder-extra');
  checklist.setAttribute('aria-live', 'polite');
  // Keep controls above the child's modal dialogs. Closing the parent removes
  // both the sandbox and the controls, including any pending seek.
  const root = el('div', 'ponder-stage workshop');
  const track = timings(
    steps.map((s, i) => ({
      chapter: lesson.chapters.get(i),
      ...cueTiming(s),
    }))
  );
  const controls = player(track, jump);
  const { timeline, slider, speed, elapsed } = controls;
  const marker = el('button', 'ponder-target'),
    cursor = controls.cursor;
  const bar = el('section', 'ponder-player ponder-shell'),
    lead = el('div', 'ponder-line'),
    heading = el('strong'),
    description = el('span', 'ponder-note'),
    note = el('span'),
    actions = el('div', 'ponder-actions');
  note.setAttribute('aria-live', 'polite');
  function btn(label: string, fn: () => void) {
    const b = el('button', '', label);
    b.onclick = fn;
    return b;
  }
  let practice = host.practice;
  const edits = practiceHistory();
  let initialIndex = 0;
  type RestartMode = 'watch' | 'practice' | 'challenge';
  let restartMode: RestartMode | undefined;

  const initial = captureView(
    viewer.camera,
    viewer.controls,
    viewer.slice,
    viewer.ghostLayers,
    viewer.ghostOpacity
  );
  const network = viewer.kinetic;
  const initialVisit = network.actorVisitOrder;
  const options = { ...network.options },
    efficiency = { ...network.efficiency };
  const scrub = scrubber(steps, rewind, (i) => {
    index = i;
    return apply(false, true);
  });
  let index = 0,
    time = 0,
    running = !practice,
    waiting = false,
    seeking = false,
    pending = false,
    error = false,
    previous = 0,
    acted = false,
    challenge = false;
  function seek(seconds: number, paused: boolean) {
    waiting = false;
    seeking = true;
    controls.seeking(true);
    if (drag) {
      drag.input.value = String(drag.from);
      drag.input.dispatchEvent(new Event('input', { bubbles: true }));
      drag = undefined;
    }
    scrub.seek(seconds, paused);
    controls.update(seconds);
  }
  async function rewind(forChallenge = false) {
    previewWalk?.();
    clearTimeout(typingTimer);
    typing = false;
    // The sandbox keeps its resource index, WebGL canvas and event handlers.
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
    if (editor.work.enabled || editor.work.index) {
      editor.work.moveTo(0);
      while (root.isConnected && !document.getElementById('busy')?.hidden) await frame();
      editor.blueprintChanged();
      editor.query.text = '';
      editor.equip('minecraft:stone');
      editor.showList();
    }
    viewer.select();
    if (
      viewer.kineticEnabled ||
      network.mode !== 'power' ||
      network.simulation ||
      network.signalOverrides.size
    ) {
      viewer.setKineticEnabled(false);
      network.reset();
      Object.assign(network.options, options);
      network.efficiency.useNetwork = undefined;
      Object.assign(network.efficiency, efficiency);
      network.placing = false;
      network.actorVisitOrder = initialVisit;
      network.transportLayer = 'all';
      document.querySelector('#signal-source-list')?.removeAttribute('open');
    }
    if (viewer.connectionsMode !== 'none') viewer.setConnectionsMode('none');
    if (viewer.visibility.hidden.size) viewer.visibility.clear();
    const search = document.querySelector<HTMLInputElement>('#block-browser input[type=search]');
    if (search?.value) {
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (['recipe', 'rate', 'efficiency'].includes(course.id)) rewindBook();
    // The viewer exercise starts from a partially hidden floor. Seed the real
    // visibility manager before restoring its button, slice and ghost controls.
    if (forChallenge && course.id === 'view') {
      const stone = viewer.blockAt([1, 0, 1]);
      if (stone) viewer.visibility.hide([stone]);
      restoreUI({ ...initial, ghost: true });
    } else restoreUI(initial);
  }
  async function preview() {
    pending = true;
    try {
      const before = index;
      const goal = await scrub.flush(index, acted, track.locate);
      if (!goal || !root.isConnected) return;
      const unchanged =
        !error &&
        !goal.error &&
        before === goal.index &&
        acted === (goal.applied && !steps[goal.index].read) &&
        running === !goal.paused;
      index = goal.index;
      time = goal.error ? track.marks[index] : goal.time;
      error = goal.error;
      running = !error && !goal.paused;
      seeking = !!scrub.requested;
      if (!unchanged) paint(goal.applied && !state().read);
    } finally {
      if (!scrub.requested) controls.seeking(false);
      pending = false;
    }
  }
  function jump(to: number) {
    seek(track.marks[to], !running);
  }
  // A mode switch waits for the current command. Keep one renderer, resource
  // index and set of keyboard handlers for the lifetime of this course.
  async function restart(mode: RestartMode) {
    pending = true;
    running = false;
    restartMode = undefined;
    scrub.cancel();
    controls.seeking(false);
    clearTimeout(resultTimer);
    waiting = seeking = challenge = hinting = false;
    document.body.classList.remove('lesson-challenge');
    root.classList.remove('ponder-challenge');
    root.querySelector('.ponder-earned')?.remove();
    clue.setAttribute('aria-pressed', 'false');
    try {
      if (document.querySelector('#walk-mode[aria-pressed=true]'))
        document.getElementById('walk-mode')!.click();
      follow.cameraInput.lock();
      target = lesson;
      completed = false;
      readySince = 0;
      signature = '';
      index = time = resultUntil = 0;
      edits.reset();
      error = false;
      assisted.clear();
      checklist.replaceChildren();
      missingAnswer = false;
      if (mode === 'challenge') {
        await enterChallenge(true);
        return;
      }
      await rewind();
      if (!root.isConnected) return;
      lesson.resetChallenge?.();
      practice = mode === 'practice';
      running = !practice;
      paint();
    } finally {
      pending = false;
    }
  }
  const retry = btn('重新开始', () => {
    restartMode = practice ? 'practice' : 'watch';
  });
  const retryChallenge = btn('重试本关', () => {
    restartMode = 'challenge';
  });
  retryChallenge.title = '回到本关的初始状态，保留通关记录';
  const back = btn('上一步', () => jump(Math.max(0, index - 1)));
  const play = btn('暂停', () => {
    if (error) {
      seek(track.marks[index], false);
      return;
    }
    if (waiting) {
      next.click();
      return;
    }
    running = !running;
    playerCommand(play, running ? '暂停' : '播放');
  });
  const next = btn('下一步', () => {
    if (pending) return;
    if (waiting) {
      waiting = false;
      running = true;
    }
    void advance(false);
  });
  const help = btn('帮我做', () => {
    if (!pending) {
      assisted.add(index);
      void advance(false);
    }
  });
  const change = btn('', () => {
    restartMode = practice ? 'watch' : 'practice';
  });
  const confirm = btn('确认当前值', () => {
    if (match(state())) void advance(true);
  });
  function returnToScene() {
    // The player lives outside the scene iframe. Return shortcuts (paste, undo...) to the editor.
    viewer.renderer.domElement.focus({ preventScroll: true });
  }
  const questions =
    'questions' in lesson
      ? lesson.questions
      : 'question' in lesson && lesson.question
        ? [lesson.question]
        : [];
  let missingAnswer = false;
  // The last criteria are answers. Build the inputs once so changing a tick
  // never replaces the focused field or interrupts a multi-digit answer.
  function updateChecklist(flags: boolean[]) {
    const first = flags.length - (target === lesson ? questions.length : 0);
    if (!signature) {
      checklist.replaceChildren(el('strong'));
      target.criteria.forEach(([label], i) => {
        const question = questions[i - first];
        const row = el('span');
        const condition = el('b', 'ponder-condition');
        condition.append(el('i'), ' ' + (question?.label ?? label));
        row.append(condition);
        if (question) {
          const field = el('label', 'ponder-field');
          const input = el('input');
          input.type = 'number';
          input.min = '0';
          input.step = '1';
          input.placeholder = '填数';
          input.setAttribute('aria-label', question.label);
          input.oninput = () => {
            question.set(input.valueAsNumber);
            if (missingAnswer) guidance();
            missingAnswer = false;
            input.removeAttribute('aria-invalid');
            evaluate();
          };
          input.onkeydown = (e) => {
            if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault();
              evaluate(true);
            }
          };
          field.append(input, '台');
          row.className = 'ponder-answer';
          row.append(field);
        }
        checklist.append(row);
      });
    }
    const ready = flags.slice(0, first).every(Boolean);
    checklist.querySelector('strong')!.textContent = flags.filter(Boolean).length + ' / ' + flags.length;
    checklist.querySelectorAll<HTMLElement>(':scope > span').forEach((row, i) => {
      row.classList.toggle('met', flags[i]);
      row.classList.toggle('awaiting', ready && i >= first && !flags[i]);
      row.querySelector('i')!.textContent = flags[i] ? '✓' : '○';
    });
  }
  const test = btn('检查结果', () => evaluate(true));
  test.classList.add('primary');
  change.classList.add('ponder-mode');
  let hinting = false,
    checked = false;
  function guidance(message?: string) {
    if (extra.hidden !== !message) extra.hidden = !message;
    if (extra.textContent !== (message ?? '')) extra.textContent = message ?? '';
  }
  const clue = btn('提示', () => {
    hinting = !hinting;
    checked = false;
    if (!hinting) guidance();
    returnToScene();
    showHint();
  });
  clue.classList.add('ponder-check-action');
  test.classList.add('ponder-check-action');
  function evaluate(manual = false) {
    if (!challenge || pending || restartMode !== undefined) return;
    const result = inspectGoal(target);
    const key = result.flags.join();
    if (key !== signature) {
      readySince = 0;
      updateChecklist(result.flags);
      signature = key;
      if (hinting) showHint();
    }
    if (manual || missingAnswer) {
      const blank = Array.from(checklist.querySelectorAll('input')).find((n) => !n.value);
      missingAnswer = !!blank;
      if (blank) {
        guidance('还没有填写「' + blank.getAttribute('aria-label') + '」。请在清单里输入台数。');
        if (manual) {
          blank.setAttribute('aria-invalid', 'true');
          blank.focus();
          blank.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
    }
    if (completed) {
      guidance(result.pass ? undefined : '通关记录已保留。当前还有未满足的条件。');
      return;
    }
    if (!hinting && (checked || manual)) {
      checked = true;
      guidance(result.pass ? undefined : result.help);
    }
    if (!result.pass) {
      readySince = 0;
      if (manual) {
        if (hinting) showHint();
        feedback(root, test);
        returnToScene();
      }
      return;
    }
    if (!document.getElementById('busy')?.hidden || document.querySelector('dialog[open]')) {
      readySince = 0;
      return;
    }
    const now = performance.now();
    readySince ||= now;
    // A quick second click can select the arm's destination before the next
    // task is shown. Record intermediate results as soon as they are real.
    if (!manual && !target.followup && now - readySince < 850) return;
    if (manual) returnToScene();
    checked = false;
    if (!target.followup) hinting = false;
    guidance();
    showHint();
    if (target.followup) {
      target = target.followup;
      signature = '';
      readySince = 0;
      note.textContent = '第一步正确。' + target.goal;
      feedback(root, test);
      evaluate();
      return;
    }
    completed = true;
    heading.textContent = course.name + ' · 已通关';
    // Keep both rows in place: a second click must never turn into "next page".
    test.textContent = '已通关';
    test.disabled = clue.disabled = true;
    test.title = assisted.size ? '跟练时有 ' + assisted.size + ' 步由教程代做。' : '通关记录已保存';
    celebrate(root, course.name);
    host.completed?.();
  }
  const assisted = new Set<number>();
  let resultUntil = 0,
    resultTimer = 0;
  let lastControl: HTMLElement | undefined;
  if (phone)
    window.addEventListener(
      'resize',
      () => {
        lastControl = undefined;
      },
      { signal }
    );
  function checkPointer(s: Step, node?: HTMLElement) {
    if (s.at || practice || cursor.hidden) return;
    const x = parseFloat(cursor.style.left),
      y = parseFloat(cursor.style.top);
    const under = document.elementFromPoint(x, y);
    if (
      s.after ||
      !node ||
      node.matches(':disabled') ||
      (!node.contains(under) && under?.closest('label')?.control !== node)
    )
      cursor.classList.add('resting');
  }
  slider.oninput = () => seek(Number(slider.value), true);
  slider.onchange = () => follow.invalidate();
  playerCommand(back, '上一步');
  description.append(note, extra);
  const directory = btn('返回思索', host.directory);
  const exit = btn('退出', host.exit);
  const tryChallenge = btn('独立挑战', () => {
    restartMode = 'challenge';
  });
  tryChallenge.title = '从本关初始场景开始挑战';
  const report = lessonFeedback(() => heading.textContent ?? course.name);
  lead.append(heading, description, report, tryChallenge, directory, exit);
  actions.append(back, play, next, speed, elapsed, confirm, help, retry, change, retryChallenge, clue, test);
  const volume = volumeOf(course.id, phone),
    page = volume.pages.indexOf(course.id);
  const pages = el('nav', 'ponder-pages');
  const pageButton = (delta: number) => {
    const next = volume.pages[page + delta];
    const b = btn(delta > 0 ? '下一页 ›' : '‹ 上一页', () => {
      if (next) host.replay(practice, 0, next);
    });
    b.disabled = !next;
    playerCommand(b, b.textContent!);
    if (next) b.title += ' · ' + catalog.find((c) => c.id === next)!.name;
    return b;
  };
  const pageNumber = el('small');
  pageNumber.title = volume.name;
  pageNumber.append(el('span', '', volume.name + ' · '), page + 1 + '/' + volume.pages.length);
  pages.setAttribute('aria-label', volume.name + ' · 专题翻页');
  pages.append(pageButton(-1), pageNumber, pageButton(1));
  bar.append(lead, checklist, timeline, actions, pages);
  const follow = followLesson(viewer, root, bar, () => {
    if (challenge) {
      if (hinting) showHint();
    } else if (!pending) position();
  });
  const paintFocus = spotlight(root, bar, follow.watch);
  function shade(areas: Rect[], focus: number, cursor?: { x: number; y: number }, aim?: Rect) {
    const step = state();
    const recent = practice && performance.now() < resultUntil ? steps[index - 1] : undefined;
    const observe = challenge ? undefined : (step.observe ?? recent?.observe);
    if (!challenge) {
      const result = practice ? steps[index - 1]?.resultLabels : undefined;
      const labels = acted
        ? (step.resultLabels ?? step.labels)
        : (step.labels ?? recent?.resultLabels ?? (step.at ? undefined : result));
      label(labels);
    }
    const scroll = paintFocus(areas, focus, cursor, observe, aim);
    if (challenge && !scroll) return;
    let caption = challenge ? '' : (state().extra ?? '');
    if (scroll && scroll.port.matches('.edit-card')) {
      const name =
        scroll.control.getAttribute('aria-label') || scroll.control.textContent?.trim() || '目标按钮';
      caption = '在选区面板内向' + scroll.direction + '滚动，找到「' + name + '」。';
    }
    if (extra.textContent !== caption) extra.textContent = caption;
    if (extra.hidden !== !caption) extra.hidden = !caption;
  }
  // Leave the selection form in place for hands-on steps. Teach the player
  // where the action lives before pointing at an off-screen or partial button.
  function locateControl(node?: HTMLElement) {
    const form = node?.closest<HTMLElement>('.edit-card');
    const manual = form && (practice || challenge);
    if (node && node !== lastControl) {
      const reveal = manual ? form : node;
      reveal.scrollIntoView({
        block: manual || challenge || state().at ? 'nearest' : 'center',
        inline: 'nearest',
      });
    }
    lastControl = node;
  }
  const face = lessonTarget(root, viewer.camera, viewer.renderer.domElement, follow);
  const label = callouts(root, viewer, bar, follow);
  const dock = challengeDock(bar, lead, heading, checklist, reserveBottom);
  root.append(cursor, marker, bar);
  const hostLayer = window.frameElement!.parentElement!;
  hostLayer.append(root);
  // Fullscreen puts the scene above its host, including the checklist.
  // Move the live player with it so both views keep the same actions and state.
  const mountPlayer = () => {
    if (!root.isConnected || !hostLayer.isConnected) return;
    const layer = document.fullscreenElement === document.documentElement ? document.body : hostLayer;
    if (root.parentElement !== layer) layer.append(root);
  };
  document.addEventListener('fullscreenchange', mountPlayer, { signal });
  let animation = 0;
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(animation);
      releaseMarks();
      follow.dispose();
      root.remove();
    },
    { once: true }
  );
  captions(heading, note, extra);
  scrubMotion(root, slider, signal);
  document.body.classList.add('in-lesson');
  document.body.dataset.workshop = course.id;
  const state = () => steps[index];
  const current = () => find(state());
  function paint(afterClick = false) {
    if (seeking || !root.isConnected) return;
    if (!challenge) previewWalk?.(afterClick ? (state().walkResult ?? state().walk) : state().walk);
    heading.textContent =
      course.name +
      ' · ' +
      (challenge ? '独立挑战' : (practice ? '练习 ' : '演示 ') + (index + 1) + ' / ' + steps.length);
    root.dataset.cue = (practice ? 'practice' : 'watch') + index;
    retryChallenge.hidden = !challenge;
    tryChallenge.hidden = challenge;
    checklist.hidden = !challenge;
    extra.hidden = challenge || !state().extra;
    extra.textContent = state().extra ?? '';
    note.textContent = challenge
      ? target.goal
      : error
        ? (state().failure ?? '尚未完成。' + state().tip)
        : state().tip;
    change.textContent = practice ? '看演示' : '自己试试';
    if (challenge && directory.parentNode !== pages) pages.prepend(directory);
    if (!challenge && directory.parentNode !== lead) lead.insertBefore(directory, exit);
    bar.classList.toggle('practice', practice && !challenge);
    playerCommand(retry, challenge ? (practice ? '重新练习' : '重播') : '重新开始');
    next.classList.toggle('primary', index === steps.length - 1);
    test.hidden = clue.hidden = !challenge;
    if (challenge) {
      checked = false;
      test.disabled = clue.disabled = false;
      test.textContent = '检查结果';
      test.removeAttribute('title');
    }
    play.hidden = back.hidden = practice || challenge;
    playerCommand(play, running ? '暂停' : '播放');
    back.disabled = index === 0;
    confirm.hidden = challenge || !practice || state().value === undefined || !match(state());
    next.hidden = challenge || (practice && !state().read);
    playerCommand(next, index === steps.length - 1 ? '去挑战' : '下一步');
    help.hidden = !practice || challenge || !!state().read;
    help.textContent = error ? '重试这步' : '帮我做';
    timeline.hidden = speed.hidden = elapsed.hidden = practice || challenge;
    controls.update(time);
    controls.press(false);
    marker.hidden = true;
    if (practice || challenge || afterClick || state().read) cursor.hidden = true;
    face.hide();
    if (challenge) {
      label();
      shade([], -1);
      const canvas = viewer.renderer.domElement;
      canvas.tabIndex = 0;
      returnToScene();
      document.body.classList.add('lesson-challenge');
      root.classList.add('ponder-challenge');
      if (!signature) {
        const { flags } = inspectGoal(target);
        updateChecklist(flags);
        signature = flags.join();
      }
      dock(true);
      return;
    }
    dock(false);
    initialIndex = editor.work.index;
    if (practice) {
      const redo = document.querySelector<HTMLButtonElement>('#edit-redo');
      if (redo && edits.canRedo(initialIndex)) redo.disabled = false;
    }
    previous = performance.now();
    acted = afterClick;
    lastControl = undefined;
    position();
    // Hiding a focused marker leaves focus on the parent document. Put it
    // back in the exercise before the next shortcut (notably redo).
    const parent = root.ownerDocument;
    if (practice && parent !== document && parent.activeElement === parent.body) {
      viewer.renderer.domElement.tabIndex = -1;
      returnToScene();
    }
  }
  function showHint() {
    clue.setAttribute('aria-pressed', String(hinting));
    const progress = hinting ? inspectGoal(target) : undefined;
    const missing = progress?.flags.indexOf(false) ?? -1;
    const hint =
      missing < 0
        ? undefined
        : challengeHint(
            course.id,
            target.followup !== undefined || (target === lesson && missing === 0),
            missing,
            editor.work
          );
    if (progress) guidance(progress.pass ? undefined : (hint?.message ?? progress.help));
    const shift = editor.work.frameShift;
    for (const mark of hint?.labels ?? []) {
      if (Array.isArray(mark[1])) mark[1] = lessonPosition(mark[1], shift);
      else if (mark[2]) mark[2] = lessonPosition(mark[2], shift);
    }
    const candidate = hint?.control ? find({ selector: hint.control, words: hint.words }) : undefined;
    const dialog = document.querySelector('dialog[open]');
    const node =
      (!dialog || dialog.contains(candidate ?? null)) && !candidate?.matches(':disabled')
        ? candidate
        : undefined;
    locateControl(node);
    const focus = node && elementBox(node, 3);
    const port = hint?.port && steps.find((s) => s.side !== undefined);
    if (port && port.at && port.side !== undefined && !lesson.criteria[0][1]()) {
      face.project(lessonPosition(port.at, shift), port.side);
    } else face.hide();
    shade(focus ? [focus] : [], focus ? 0 : -1);
    const item = hint?.labels?.[0];
    if (!hint?.control && item && hint?.labels?.length === 1 && Array.isArray(item[1])) {
      label([[item[0] + ' · 点此选中', item[1]]], (at) => {
        const block = viewer.blockAt(at);
        if (block) viewer.select(block);
      });
    } else label(hint?.labels);
  }
  // Search and picking share the live result list. Do not freeze the input
  // while the player is finishing a syllable, correcting a query or using an IME.
  let typing = false,
    typingTimer = 0;
  function selectResult() {
    index++;
    time = track.marks[index];
    error = false;
    paint();
  }
  function position() {
    if (challenge || seeking) return;
    // Also called when lazy pinyin data arrives and the list renders again.
    if (practice && !pending && !typing && state().searchResult && match(state())) {
      selectResult();
      return;
    }
    const s = state(),
      node = current();
    confirm.hidden = !practice || s.value === undefined || !match(s);
    const view = elementBox(viewer.renderer.domElement);
    if (s.read && s.selector === '#viewport') {
      shade([view], -1);
      cursor.classList.add('resting');
      return;
    }
    if (acted) {
      // Never leave a click cue pointing at a different control after a panel
      // has opened, collapsed, scrolled, or changed its width.
      checkPointer(s, node);
      marker.hidden = true;
      face.hide();
      if (s.after) {
        const output = visibleControl(s.after.selector);
        if (note.textContent !== s.after.tip) note.textContent = s.after.tip;
        if (output) {
          locateControl(output);
          shade([elementBox(output, 4), view], 0);
          return;
        }
      }
      // A paused slider or changed field still needs to be readable.
      const change =
        node &&
        (s.value !== undefined || node.matches('input[type=checkbox],input[type=radio]')) &&
        elementBox(node, 4);
      const dialog = document.querySelector('dialog[open]');
      const source =
        s.observe || s.resultLabels || (dialog && !dialog.contains(node ?? null))
          ? undefined
          : s.at
            ? face.block(viewer, s.at)
            : node && elementBox(node, 4);
      const field = change && (!dialog || dialog.contains(node ?? null)) ? change : undefined;
      shade(field ? [field, view] : [view], field ? 0 : -1, undefined, source);
      return;
    }
    if (!node) {
      shade([view], -1);
      marker.hidden = true;
      cursor.classList.add('resting');
      return;
    }
    locateControl(node);
    const focus = s.at
      ? s.side === undefined
        ? face.block(viewer, s.at)
        : face.project(s.at, s.side)
      : elementBox(node, 4);
    if (!focus) {
      shade([view], -1);
      marker.hidden = true;
      cursor.classList.add('resting');
      return;
    }
    const left = node.matches('input[type=range]')
        ? thumb(node as HTMLInputElement)
        : focus.left + focus.width / 2,
      top = focus.top + focus.height / 2;
    if (s.at) shade([view], -1, undefined, focus);
    else {
      const previousSearch = practice && steps[index - 1]?.searchResult && find(steps[index - 1]);
      const other = practice && s.alternative && 'selector' in s.alternative && find(s.alternative);
      const companion = previousSearch || other;
      shade(
        companion ? [focus, view, elementBox(companion, 4)] : [focus, view],
        0,
        practice || s.read ? undefined : { x: left, y: top }
      );
    }
    marker.style.left = left + 'px';
    marker.style.top = top + 'px';
    if (!practice) {
      if (s.read) cursor.classList.add('resting');
      else {
        const key =
          s.mouse === 'turn'
            ? keyLabel('turn')
            : s.mouse === 'replace'
              ? 'Shift + 右键'
              : s.mouse === 'middle'
                ? '中键'
                : s.mouse === 'right'
                  ? '右键'
                  : node.matches('select')
                    ? '选择'
                    : node.matches('input[type=range]')
                      ? '拖动'
                      : s.value !== undefined
                        ? '输入'
                        : '单击';
        controls.point(left, top, s.subject ? (s.mouse ? key : '左键') + ' · ' + s.subject : key, index);
      }
    }
    const focusTurn = marker.hidden && s.mouse === 'turn';
    marker.hidden = !practice || !s.at;
    if (s.subject) marker.setAttribute('aria-label', s.subject);
    marker.classList.toggle('block-aim', !!s.at && s.side === undefined);
    if (focusTurn && !marker.hidden) marker.focus({ preventScroll: true });
  }
  function thumb(input: HTMLInputElement) {
    const rect = input.getBoundingClientRect();
    const r = Math.min(11, rect.height / 2);
    return (
      rect.left +
      r +
      ((rect.width - 2 * r) * (Number(input.value) - Number(input.min))) /
        (Number(input.max) - Number(input.min) || 1)
    );
  }
  let drag: { input: HTMLInputElement; from: number; step: number } | undefined;
  function dragPreview() {
    const s = state();
    if (s.value === undefined || acted || !running || practice) return;
    const { fraction: f, cue } = track.locate(time);
    const end = cue.actionAt;
    const start = Math.max(0, end - Math.min(0.35, 2.5 / cue.seconds));
    if (f < start || f >= end) return;
    const input = current();
    if (!(input instanceof HTMLInputElement) || input.type !== 'range') return;
    if (drag?.step !== index || drag.input !== input)
      drag = { input, from: Number(input.value), step: index };
    const t = (f - start) / (end - start);
    const value = String(Math.round(drag.from + (Number(s.value) - drag.from) * t * t * (3 - 2 * t)));
    controls.press(true);
    if (value !== input.value) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    controls.point(thumb(input), input.getBoundingClientRect().top + input.offsetHeight / 2, '拖动', index);
  }
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  async function ready(fast: boolean) {
    const deadline = performance.now() + 2100;
    while (performance.now() < deadline) {
      const n = current();
      // A read-only step may point at a status row (e.g. the current history entry).
      // Only a step that performs an action needs an enabled control.
      if (n && (state().read || !n.matches(':disabled')) && !n.closest('[inert],[aria-busy=true]')) return n;
      if (!root.isConnected) return;
      await (fast ? frame() : wait(65));
    }
  }
  async function apply(user: boolean, fast = false) {
    const s = state();
    if (fast) previewWalk?.(s.walk);
    drag = undefined;
    if (s.selector === '#edit-more' && s.ok?.()) return true;
    if (!user) {
      const n = await ready(fast);
      if (!n) return false;
      if (!practice && !s.read && !fast) controls.press(true);
      doAction(s, n);
      if (!practice && !s.read && !fast) checkPointer(s, n);
    }
    if (practice && !fast && !s.read) feedback(root, s.at ? marker : current());
    if (!fast) await wait(110);
    const deadline = performance.now() + 1200;
    while (performance.now() < deadline) {
      if (match(s) && document.getElementById('busy')?.hidden) return true;
      if (!root.isConnected) return false;
      await (fast ? frame() : wait(55));
    }
    return false;
  }
  async function enterChallenge(fresh = false) {
    running = false;
    pending = true;
    try {
      // History exercises need a real undo stack. Other challenges start with just
      // the example build and the fault or input the learner is meant to inspect.
      if (fresh || !needsHistory) {
        await rewind(true);
        if (!root.isConnected) return;
      }
      if (fresh && needsHistory) {
        // Direct entry and retry must both recreate real undoable edits. Never
        // seek from a player's own (possibly branched) history.
        scrub.seek(track.duration, true);
        const goal = await scrub.flush(0, false, track.locate);
        if (!goal || !root.isConnected) return;
        index = goal.index;
        if (goal.error) {
          error = true;
          time = track.marks[index];
          paint();
          return;
        }
      }
      if (!needsHistory) {
        const input =
          course.id === 'interlock'
            ? ([2, 1, 0] as const)
            : course.id === 'diagnostic'
              ? ([5, 1, 1] as const)
              : course.id === 'trace' || course.id === 'signals'
                ? ([0, 2, 1] as const)
                : undefined;
        if (input) {
          const lever = viewer.blockAt([...input]);
          if (lever) network.analysis.setSignal(lever, { enabled: true, strength: 15 });
        }
      }
      lesson.resetChallenge?.();
      viewer.select();
      challenge = true;
      follow.cameraInput.release();
      time = track.duration;
      paint();
    } finally {
      pending = false;
    }
  }
  async function advance(user: boolean) {
    if (challenge || pending || seeking || restartMode !== undefined) return;
    pending = true;
    try {
      if (!acted && !(await apply(user))) {
        running = false;
        error = true;
        paint();
        return;
      }
      error = false;
      if (practice) edits.record(index, initialIndex, editor.work.index);
      if (index === steps.length - 1) {
        await enterChallenge();
      } else {
        clearTimeout(resultTimer);
        // Only actions produce a result to linger on. Leaving an observation
        // must release its target as soon as the learner advances.
        if (practice && !state().read && (state().resultLabels || state().observe)) {
          resultUntil = performance.now() + 1250;
          resultTimer = window.setTimeout(() => {
            resultUntil = 0;
            follow.invalidate();
          }, 1250);
        } else resultUntil = 0;
        index++;
        if (state().selector === '#edit-more' && state().ok?.()) index++;
        time = track.marks[index];
        paint();
      }
    } finally {
      pending = false;
    }
  }
  function historyCommand(e: Event) {
    return (
      practice &&
      !challenge &&
      practiceCommand(e, (action) => {
        if (pending || seeking || document.querySelector('dialog[open]')) return;
        if (state().selector === '#edit-' + action) {
          void advance(false);
          return;
        }
        const step = edits.step(action, editor.work.index);
        if (step !== undefined && step < steps.length) jump(step);
        else if (action === 'redo' && state().selector === '#edit-undo') {
          note.textContent = '这一步需要先撤销，请点击「撤销」或按 ' + keyLabel('undo') + '。';
        }
      })
    );
  }
  function intercept(e: Event) {
    if (feedbackTarget(e)) return;
    if (!(e.target instanceof Element)) return;
    if (historyCommand(e)) return;
    if ((e.type === 'input' || e.type === 'change') && (pending || !practice)) return;
    if (e instanceof KeyboardEvent && !practice && !challenge && e.code === 'Space') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) play.click();
      return;
    }
    if (e instanceof KeyboardEvent && e.key === 'Escape') {
      if (
        challenge &&
        (document.querySelector(
          'dialog[open],#app > [role=menu]:not([hidden]),#walk-mode[aria-pressed=true]'
        ) ||
          editor.work.activeRegion ||
          editor.work.guide.origin ||
          viewer.selectedBlock)
      )
        return;
      if (e.repeat) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      host.exit();
      return;
    }
    if (
      challenge &&
      !e.target.closest(
        'header,footer,#open,#resources,#settings-open,#new-blueprint,#edit-save,#edit-download,#recent-toggle,#ponder-open,#blueprint-close,#edit-keys,#resource-input,#nbt-input'
      ) &&
      !['drop', 'dragover'].includes(e.type)
    )
      return;
    let s = state();
    if (practice && !challenge && e.target.closest('#edit-undo,#edit-redo')) return;
    if (practice && !pending && !challenge && !s.read) {
      const search = s.searchResult ? s : steps[index - 1]?.searchResult ? steps[index - 1] : undefined;
      if (search && e.target.matches(search.selector)) {
        if (e.type === 'input' || e.type === 'compositionend') {
          clearTimeout(typingTimer);
          typing = true;
          if (search !== s) {
            index--;
            time = track.marks[index];
            paint();
          }
          if (!(e instanceof InputEvent && e.isComposing))
            typingTimer = window.setTimeout(() => {
              typing = false;
              follow.invalidate();
            }, 230);
        }
        return;
      }
      // A fast click on the intended row need not wait for the typing pause.
      if (s.searchResult && e.target.closest(s.searchResult) && match(s)) {
        selectResult();
        s = state();
      }
      if (e instanceof KeyboardEvent && s.mouse === 'turn' && editAction(e) === 'turn') {
        e.preventDefault();
        e.stopImmediatePropagation();
        void advance(false);
        return;
      }
      const n = current();
      const alt = s.alternative;
      if (alt && 'selector' in alt && find(alt)?.contains(e.target)) {
        if (e.type === 'click')
          setTimeout(() => {
            if (state() === s && !pending && match(s)) void advance(true);
          }, 35);
        return;
      }
      if (
        alt &&
        'contextAt' in alt &&
        e instanceof PointerEvent &&
        e.type === 'pointerup' &&
        e.button === 2 &&
        e.target === viewer.renderer.domElement
      ) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const hit = viewer.walkBlockAt(e.clientX, e.clientY);
        if (!hit || hit !== viewer.blockAt(alt.contextAt)) return missed();
        viewer.onContext(hit, e.clientX, e.clientY);
        void advance(true);
        return;
      }
      if (
        s.at &&
        s.side === undefined &&
        e instanceof PointerEvent &&
        e.type === 'pointerup' &&
        e.target === viewer.renderer.domElement &&
        viewer.walkBlockAt(e.clientX, e.clientY) === viewer.blockAt(s.at)
      ) {
        useTarget(e);
      } else if (
        s.at &&
        e instanceof PointerEvent &&
        e.type === 'pointerup' &&
        e.target === viewer.renderer.domElement
      ) {
        missed();
      }
      const stepper = layerButton(n, e.target);
      // A list that supports dragging across checkboxes captures the pointer.
      // Release goes to the list, and no native click reaches the input.
      const captured =
        e instanceof PointerEvent &&
        e.type === 'pointerup' &&
        n?.matches('input[type=checkbox]') &&
        e.target.contains(n) &&
        e.target.hasPointerCapture(e.pointerId);
      if (
        !s.at &&
        n &&
        (captured || n.contains(e.target) || e.target.closest('label')?.control === n || stepper)
      ) {
        const input = s.value !== undefined;
        if (captured || ((!input || stepper) && e.type === 'click') || (input && e.type === 'change')) {
          const at = index;
          setTimeout(() => {
            if (index === at && !pending && (!input || match(s))) void advance(true);
          }, 35);
        }
        if (e instanceof KeyboardEvent && e.key === 'Enter' && s.value !== undefined) {
          n.blur();
          if (match(s)) void advance(true);
        }
        return;
      }
    }
    if (e.isTrusted) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }
  marker.oncontextmenu = (e) => e.preventDefault();
  marker.onpointerup = useTarget;
  function missed() {
    note.textContent = '请对准金色标记。' + state().tip;
    feedback(root, marker);
  }
  function useTarget(e: PointerEvent) {
    const how = state().mouse;
    const correct =
      e.pointerType === 'touch' ||
      (how === 'replace'
        ? e.shiftKey && e.button === 2
        : how === 'middle'
          ? e.button === 1
          : how === 'right'
            ? e.button === 2
            : !how && e.button === 0);
    if (correct) {
      if (
        state().side === undefined &&
        state().at &&
        e.pointerType !== 'touch' &&
        viewer.walkBlockAt(e.clientX, e.clientY) !== viewer.blockAt(state().at!)
      )
        return missed();
      void advance(false);
    } else missed();
  }
  marker.onkeydown = (e) => {
    if (state().mouse === 'turn' && editAction(e) === 'turn') void advance(false);
  };
  root.onkeydown = (e) => {
    if (historyCommand(e)) return;
    if (e.key === 'Escape') host.exit();
  };
  for (const type of [
    'pointerdown',
    'pointerup',
    'click',
    'mousedown',
    'mouseup',
    'keydown',
    'compositionend',
    'input',
    'change',
    'contextmenu',
    'drop',
    'dragover',
    'dblclick',
    'auxclick',
  ]) {
    window.addEventListener(type, intercept, { capture: true, signal });
  }
  const entry = practice && host.practiceFrom ? steps.findIndex((s) => s.selector === host.practiceFrom) : 0;
  if (entry > 0 && !host.directChallenge) {
    // Rebuild the prerequisite state inside the lesson before exposing its first frame.
    seek(track.marks[entry], true);
    await preview();
  } else {
    paint();
    if (host.directChallenge) await enterChallenge(true);
  }
  function loop(t: number) {
    if (!root.isConnected) return;
    if (report.hasAttribute('aria-expanded')) {
      previous = t;
      if (!signal.aborted) animation = requestAnimationFrame(loop);
      return;
    }
    if (challenge && t - lastTick >= 120) {
      lastTick = t;
      evaluate();
    }
    if (!pending && restartMode !== undefined && document.getElementById('busy')?.hidden)
      void restart(restartMode);
    if (!pending && scrub.requested) void preview();
    // Keep the last frame inspectable while the user is still dragging.
    if (!challenge && !pending && !seeking && !error && time >= track.duration && !slider.matches(':active'))
      void enterChallenge();
    const delta = Math.max(0, Math.min(150, t - previous));
    previous = t;
    if (!host.opening && !pending && running && !seeking && !document.hidden) {
      const end = track.marks[index + 1] ?? track.duration;
      time = Math.min(end, time + controls.elapsedSeconds(delta));
      if (time >= end && speed.value === 'step') {
        time = end - 0.01;
        waiting = true;
        running = false;
        playerCommand(play, '播放');
        play.title = '继续下一步';
      }
      controls.update(time);
      dragPreview();
      if (time >= end) void advance(false);
      else if (!acted && track.locate(time).applied && !state().read) {
        pending = true;
        void apply(false).then((ok) => {
          pending = false;
          acted = ok;
          if (ok) position();
          else {
            error = true;
            running = false;
            paint();
          }
        });
      }
    }
    if (!signal.aborted) animation = requestAnimationFrame(loop);
  }
  if (!signal.aborted) animation = requestAnimationFrame(loop);
}
