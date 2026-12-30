import { feedbackTarget, lessonFeedback } from '../ui/feedback.ts';
import { phone } from '../ui/phone.ts';
import { captions, feedback, scrubMotion } from './motion.ts';
import { player, celebrate, playerCommand } from './player.ts';
import { callouts } from './callouts.ts';
import { lessonTarget } from './target.ts';
import type { Viewer } from '../renderer.ts';
import type { installEditor } from '../edit/editor.ts';
import { el } from '../ui/elements.ts';
import { line, site, tools, track } from './lesson.ts';
import { followLesson } from './follow.ts';
import { bounds, heldSlot, spotlight, type Rect } from './spotlight.ts';
import type { LessonHost } from './bridge.ts';
import { focusPracticeSearch, practiceCommand } from './practice-history.ts';

type Editor = ReturnType<typeof installEditor>;
const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const button = (label: string, action: () => void, cls = '') => {
  const b = el('button', cls, label);
  b.onclick = action;
  return b;
};
const search = '#block-palette input[type=search]';

export function runLesson(
  host: LessonHost,
  signal: AbortSignal,
  viewer: Viewer,
  editor: Editor,
  busy: () => boolean
) {
  document.body.classList.add('in-lesson');
  const app = get('#app'),
    work = editor.work;
  const overlay = el('div', 'ponder-stage');
  const controls = player(track, (at) => {
    returnStep = undefined;
    jump(at);
  });
  const { cursor, slider, timeline, speed, elapsed } = controls;
  const target = el('button', 'ponder-target');
  target.title = '对准这里点右键，触屏轻点';
  const bar = el('section', 'ponder-player ponder-shell');
  const heading = el('strong'),
    note = el('span', 'ponder-note');
  const lead = el('div', 'ponder-line');
  lead.setAttribute('aria-live', 'polite');
  const exit = button('退出', host.exit);
  const report = lessonFeedback(() => '第一条冲压线 · ' + heading.textContent);
  lead.append(heading, note, report, button('返回思索', host.directory), exit);

  const row = el('div', 'ponder-actions');
  const back = button('上一步', () => jump(index - 1)),
    forward = button('下一步', () => {
      if (waiting) playing = true;
      jump(index + 1);
    });
  const play = button('暂停', () => {
    if (waiting) {
      forward.click();
      return;
    }
    if (time >= track.duration) jump(0);
    playing = !playing;
    renderControls();
  });

  let practice = host.practice,
    time = track.marks[host.step] ?? 0,
    playing = !practice,
    index = -1,
    waiting = false,
    applied = false;
  let returnStep: number | undefined;
  const change = button(
    '',
    () => {
      if (practice) {
        returnStep = index;
        practice = false;
        playing = true;
        jump(index);
      } else {
        practice = true;
        playing = false;
        const at = returnStep ?? 0;
        returnStep = undefined;
        jump(at);
      }
    },
    'primary'
  );
  const restart = button('重来', () => {
    assisted.clear();
    jump(0);
  });
  const help = button('帮我做这步', () => {
    assisted.add(index);
    advance();
  });
  const assisted = new Set<number>();
  const finish = button('结束练习', host.exit, 'primary');
  const repair = button('去练排障', () => host.replay(true, 0, 'repair'));
  for (const button of [back, forward, restart]) playerCommand(button, button.textContent!);
  row.append(back, play, forward, speed, elapsed, restart, help, change, repair, finish);
  bar.append(lead, timeline, row);
  overlay.append(cursor, target, bar);
  document.body.append(overlay);
  captions(heading, note);
  scrubMotion(overlay, slider, signal);
  const canvas = viewer.renderer.domElement;
  const follow = followLesson(viewer, overlay, bar, highlight);
  const shade = spotlight(overlay, bar, follow.watch);
  const label = callouts(overlay, viewer, bar, follow);
  const face = lessonTarget(overlay, viewer.camera, canvas, follow);
  // Only the lesson's placement target can edit the example.
  let animation = 0;
  const editClick = viewer.editClick;
  viewer.editClick = () => true;
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(animation);
      viewer.editClick = editClick;
      follow.dispose();
      overlay.remove();
    },
    { once: true }
  );
  const originalMode = viewer.kinetic.mode;
  work.restoreSlot(0);
  if (originalMode !== 'power') viewer.setKineticMode('power');
  let generation = 0,
    working = false,
    complete = false,
    fail = false,
    last = performance.now(),
    redraw = true;
  const demoDone = () => !practice && time >= track.duration;
  function renderControls() {
    const cue = line[index];
    if (!cue || working) return;
    overlay.dataset.cue = (practice ? 'practice' : 'watch') + index;
    bar.classList.toggle('practice', practice);
    controls.update(time);
    heading.textContent =
      (practice ? '练习' : '思索') + '  ' + (index + 1) + ' / ' + line.length + '   ' + cue.title;
    note.textContent = cue.tip;
    overlay.classList.toggle('ponder-challenge', demoDone());
    if (demoDone()) {
      heading.textContent = '冲压线 · 演示结束';
      note.textContent = complete
        ? '已发起 NBT 下载。请在浏览器下载记录中确认文件。'
        : '现在可以点「导出 NBT」保存这条线，或点「自己试试」从头搭建。';
    }
    playerCommand(play, time >= track.duration ? '重播' : playing ? '暂停' : '播放');
    if (waiting) play.title = '继续下一步';
    change.textContent = practice ? '看这一步' : returnStep !== undefined ? '返回练习' : '自己试试';
    back.disabled = index === 0;
    forward.hidden = practice && !(cue.action === 'power' && viewer.kineticEnabled);
    forward.disabled = index === line.length - 1;
    finish.textContent = assisted.size ? '结束 · 代做 ' + assisted.size + ' 步' : '结束练习';
    repair.hidden = cue.action !== 'export';
    finish.hidden = !practice || !complete;
    help.hidden = !practice || cue.action === 'export';

    if (practice && cue.action === 'choose')
      note.textContent =
        '在方块库搜索「' + tools[cue.item!].name + '」，点选对应方块。也可输入拼音、首字母或物品 ID。';
    if (
      practice &&
      (cue.action === 'place' || cue.action === 'first') &&
      matchMedia('(pointer:coarse)').matches
    )
      note.textContent = '轻点金色圆圈放置。' + cue.tip;
    if (phone && cue.action === 'choose')
      note.textContent = '搜「' + tools[cue.item!].name + '」或拼音首字母，轻点结果。';
    if (phone && (cue.action === 'place' || cue.action === 'first'))
      note.textContent = cue.tip.replace(/右键点?|点右键/g, '轻点').replace('按 Esc 可以重选起点。', '');
    const powered = cue.action === 'power' && viewer.kineticEnabled;
    document.body.classList.toggle('power-result', phone && powered);
    if (phone && cue.action === 'power' && !powered) note.textContent = '点「彩虹调试」，查看两路动力。';
    if (powered)
      note.textContent =
        '两台马达分别驱动传送带和冲压机。' +
        (phone ? '' : '要收料，在带尾前方高一格处放箱子，在朝带尾的一面装安山漏斗，箭头指向箱子。') +
        (practice ? '点「下一步」导出。' : '');
    if (practice && cue.action === 'export') note.textContent = cue.tip;
    if (complete && practice)
      note.textContent =
        '下载已发起。在下载记录中找到 NBT，放进同版本实例的 schematics 文件夹。用蓝图桌写入空白蓝图，放置后从带头送入铁锭，检查带尾有没有铁板。';
    if (fail) note.textContent = '这一步未能完成。请重试，或退出并检查原版及机械动力资源。';
    host.progress(returnStep ?? index, practice || returnStep !== undefined);
  }
  function jump(step: number) {
    waiting = false;
    time = track.marks[Math.max(0, Math.min(line.length - 1, step))];
    index = -1;
    complete = false;
    tickScene();
  }
  function advance() {
    if (working || busy() || !practice || index < 0) return;
    feedback(overlay, target.hidden ? undefined : target);
    if (line[index].action === 'power' && !viewer.kineticEnabled) {
      get('#kinetic-toggle').click();
      renderControls();
      redraw = true;
      return;
    }
    if (index < line.length - 1) jump(index + 1);
  }
  function axis() {
    const press = viewer.blockAt([2, 2, 0]);
    const facing = press && viewer.blueprint?.palette[press.state].properties.facing;
    return facing === 'east' || facing === 'west' ? 'x' : 'z';
  }
  function equip(id: string) {
    if (!editor.canEquip(id)) throw Error('找不到 ' + id);
    if (work.held !== id) editor.equip(id);
  }
  function place(step: number) {
    const [pos, face] = site(step, axis());
    work.placeAt(pos, face);
  }
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  async function settle() {
    while (busy()) await frame();
  }
  function aim() {
    const scale = Math.max(1, 1.18 / viewer.camera.aspect);
    viewer.controls.target.set(2.5, 0.72, 0.7);
    viewer.camera.position.set(3.6, 5.1, 8.1).multiplyScalar(scale).add(viewer.controls.target);
    viewer.controls.update();
    viewer.camera.updateMatrixWorld();
    viewer.requestDraw();
  }
  function revealControl() {
    const cue = line[index];
    if (!cue) return;
    // The narrow layout stacks the library below the viewport and scrolls its toolbar.
    const active =
      cue.action === 'choose'
        ? get(search)
        : cue.action === 'export'
          ? get('#edit-download')
          : cue.action === 'power'
            ? get(viewer.kineticEnabled ? '[data-mode=power]' : '#kinetic-toggle')
            : canvas;
    active.scrollIntoView({
      block: cue.action === 'choose' || active === canvas ? 'center' : 'nearest',
      inline: 'nearest',
    });
  }
  // A seek always starts from the actual committed history, even when the slider
  // crosses several steps during a render. Superseded seeks never paint stale UI.
  async function seek() {
    if (working) return;
    working = true;
    if (!practice) controls.seeking(true);
    try {
      let current;
      do {
        current = generation;
        await settle();
        if (current !== generation) continue;
        const cue = line[index];
        face.hide();
        target.hidden = true;
        if (lastAim) {
          work.guide.previewAt();
          lastAim = '';
        }
        const wanted = cue.built + Number(applied && cue.action === 'place');
        const power = cue.action === 'power' && applied;
        if (viewer.kineticEnabled && !power) get('#kinetic-toggle').click();
        if (!power && get('[data-tab=blocks]').getAttribute('aria-selected') !== 'true')
          get('[data-tab=blocks]').click();
        const restore = Math.min(wanted, work.historyLength);
        if (work.index !== restore) {
          work.moveTo(restore);
          await settle();
          if (work.index !== restore) throw Error('恢复步骤失败');
        }
        while (work.index < wanted && current === generation) {
          const before = work.index;
          const step = line.findIndex((c) => c.action === 'place' && c.built === before);
          equip(tools[line[step].item!].id);
          if (before === 0) work.guide.set([0, 0, 0]);
          place(step);
          await settle();
          if (work.index !== before + 1) throw Error('放置失败 ' + step);
        }
        if (current !== generation) continue;
        if (cue.item !== undefined) {
          const tool = tools[cue.item];
          if (cue.action !== 'choose' || applied) equip(tool.id);
          else if (cue.built) equip(tools[cue.item - 1].id);
          else if (editor.canEquip('minecraft:stone')) equip('minecraft:stone');
          editor.query.text = practice && cue.action === 'choose' ? '' : tool.name;
          if (!practice && !get('[data-block-key="' + tool.id + '"]')) editor.query.text = tool.id;
        }
        work.guide.set((index === 1 && applied) || (index === 2 && !applied) ? [0, 0, 0] : undefined);
        if (power && !viewer.kineticEnabled) get('#kinetic-toggle').click();
        await frame();
        if (current !== generation) continue;
        aim();
        redraw = true;
        fail = false;
        const field = cue.action === 'choose' ? get(search) : undefined;
        if (field && practice && matchMedia('(pointer:fine)').matches) focusPracticeSearch(field);
        else if (document.activeElement?.matches(search)) get(search).blur();
        revealControl();
      } while (current !== generation);
    } catch (error) {
      console.error(error);
      playing = false;
      fail = true;
    } finally {
      working = false;
      controls.seeking(false);
      renderControls();
      highlight();
      last = performance.now();
    }
  }
  function tickScene() {
    const state = track.locate(time);
    const done = !practice && state.applied;
    if (index === state.index && applied === done) return;
    index = state.index;
    applied = done;
    generation++;
    // Paint the new caption with its target after the same seek settles.
    // The slider itself remains responsive while the scene is being rebuilt.
    controls.update(time);
    void seek();
  }
  function point() {
    const [pos, side] = site(index, axis());
    const block = viewer.blockAt(pos);
    return face.project(pos, side, block ? viewer.blueprint?.palette[block.state].name : undefined);
  }
  let lastAim = '',
    pointerStep = -1;
  function highlight() {
    const cue = line[index];
    if (!cue || working) return;
    label(
      cue.action === 'power' && viewer.kineticEnabled
        ? [
            ['传送带马达', [0, 0, 1]],
            ['冲压机马达', axis() === 'z' ? [2, 2, 1] : [3, 2, 0]],
          ]
        : (applied && index === 4) || (practice && index === 5)
          ? [['冲压空间', [2, 1, 0]]]
          : []
    );
    const choosing = cue.action === 'choose';
    const build = cue.action === 'place' || cue.action === 'first';
    const viewport = canvas.getBoundingClientRect();
    const workArea = {
      source: canvas,
      left: viewport.left + 1,
      top: viewport.top + 1,
      width: viewport.width - 2,
      height: viewport.height - 2,
    };
    let focus: Rect | undefined,
      others: (Rect | undefined)[] = [];
    if (choosing) {
      const entry = bounds('[data-block-key="' + tools[cue.item!].id + '"]');
      const field = bounds(search);
      focus = practice ? (entry ?? field) : track.locate(time).fraction > 0.32 ? (entry ?? field) : field;
      others = [field, entry];
    } else if (build) {
      focus = point();
      others = [workArea, bounds('.edit-hotbar')];
    } else if (cue.action === 'power') {
      if (!viewer.kineticEnabled) focus = bounds('#kinetic-toggle');
      others = [workArea, viewer.kineticEnabled ? bounds('#kinetic-settings') : undefined];
    } else {
      focus = bounds('#edit-download');
      others = [workArea];
    }
    shade(
      [focus, ...others.filter((r) => r !== focus)].filter((v): v is Rect => !!v),
      build || !focus ? -1 : 0,
      !practice && !demoDone() && focus
        ? { x: focus.left + focus.width / 2, y: focus.top + focus.height / 2 }
        : undefined,
      choosing ? heldSlot : undefined,
      build ? focus : undefined
    );
    target.hidden = !build || applied;
    if (target.hidden) face.hide();
    cursor.hidden = practice || demoDone() || !focus;
    if (focus) {
      const x = focus.left + focus.width / 2,
        y = focus.top + focus.height / 2;
      target.style.left = x + 'px';
      target.style.top = y + 'px';
      if (!practice && !demoDone() && !(build && applied && pointerStep === index && !cursor.hidden))
        controls.point(
          x,
          y,
          build
            ? '右键 · ' + (index === 4 ? '带面' : index >= 6 ? '轴口' : '地板')
            : cue.action === 'export'
              ? '导出'
              : '单击',
          index
        );
      pointerStep = practice ? -1 : index;
      // The belt path is the only preview requiring a ray. Never synthesize
      // pointer moves through a machine onto the virtual floor behind it.
      if (build && !applied && cue.item === 0 && lastAim !== index + ':' + x + ',' + y) {
        lastAim = index + ':' + x + ',' + y;
        work.guide.previewAt({ x, y });
      }
    }
    controls.press(!practice && applied && !demoDone());
    redraw = false;
  }
  slider.oninput = () => {
    waiting = false;
    redraw = true;
    playing = false;
    time = Number(slider.value);
    tickScene();
    renderControls();
  };
  function loop(now: number) {
    if (report.hasAttribute('aria-expanded')) {
      last = now;
      if (!signal.aborted) animation = requestAnimationFrame(loop);
      return;
    }
    if (!host.opening && playing && !working && !document.hidden) {
      const before = track.locate(time).fraction;
      time = Math.min(track.duration, time + controls.elapsedSeconds(Math.min(150, now - last)));
      if (
        speed.value === 'step' &&
        index >= 0 &&
        time >= track.marks[index + 1] &&
        returnStep === undefined
      ) {
        time = track.marks[index + 1] - 0.01;
        playing = false;
        waiting = true;
      }
      if (returnStep !== undefined && index === returnStep && track.locate(time).index > returnStep) {
        time = track.marks[returnStep] + line[returnStep].seconds - 0.01;
        playing = false;
      }
      tickScene();
      if (before <= 0.32 && track.locate(time).fraction > 0.32) redraw = true;
      if (time >= track.duration || !playing) {
        playing = false;
        redraw = true;
        renderControls();
      }
    }
    last = now;
    if (!practice && (playing || redraw || Number(slider.value) !== Math.round(time * 20) / 20)) {
      controls.update(time);
    }
    if (redraw) highlight();
    if (!signal.aborted) animation = requestAnimationFrame(loop);
  }
  window.addEventListener(
    'resize',
    () => {
      redraw = true;
      revealControl();
    },
    { signal }
  );
  function historyCommand(event: Event) {
    return (
      practice &&
      practiceCommand(event, (action) => {
        if (working || busy()) return;
        const undo = action === 'undo';
        if ((get(undo ? '#edit-undo' : '#edit-redo') as HTMLButtonElement).disabled) return;
        const step = line.findIndex((c) => c.action === 'place' && c.built === work.index - Number(undo));
        if (step >= 0) jump(step + Number(!undo));
      })
    );
  }
  // Only the action being taught can reach this temporary editor.
  function intercept(event: Event) {
    if (feedbackTarget(event)) return;
    if (!(event.target instanceof Element)) return;
    if (historyCommand(event)) return;
    if (bar.contains(event.target)) return;
    const cue = line[index];
    const hit = event.target;
    if (demoDone() && hit.closest('#edit-download')) return;
    if (practice && !working) {
      if (hit.closest('#edit-undo,#edit-redo')) return;
      if (cue.action === 'choose') {
        if (hit.closest(search)) return;
        if (hit.closest('[data-block-key="' + tools[cue.item!].id + '"]')) {
          if (event.type === 'click')
            setTimeout(() => {
              if (work.held === tools[cue.item!].id) advance();
            }, 0);
          return;
        }
        if (event.type === 'wheel' && hit.closest('.right')) return;
      }
      if ((cue.action === 'place' || cue.action === 'first') && hit === target) {
        if (
          event.type === 'pointerup' &&
          ((event as PointerEvent).button === 2 || (event as PointerEvent).pointerType === 'touch')
        )
          advance();
        else if (event.type === 'pointerup') {
          note.textContent = '请用鼠标右键点金色标记。' + cue.tip;
          feedback(overlay, target);
        }
      } else if (
        event.type === 'pointerup' &&
        hit === canvas &&
        (cue.action === 'place' || cue.action === 'first')
      ) {
        note.textContent = phone ? '请轻点金色圆圈。' : '请对准金色标记。' + cue.tip;
        feedback(overlay, target);
      }
      if (cue.action === 'power' && hit.closest('#kinetic-toggle,[data-mode=power]')) {
        if (event.type === 'click')
          setTimeout(() => {
            redraw = true;
            renderControls();
            revealControl();
          }, 0);
        return;
      }
      if (cue.action === 'export' && hit.closest('#edit-download')) {
        return;
      }
    }
    if (event.isTrusted) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  // Real mouse movement over the demonstration must not start a second floor/belt preview.
  canvas.addEventListener('pointermove', (e) => e.stopImmediatePropagation(), { capture: true, signal });
  for (const name of [
    'click',
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'wheel',
    'contextmenu',
    'drop',
    'dragover',
    'dblclick',
    'auxclick',
  ])
    window.addEventListener(name, intercept, { capture: true, passive: false, signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (feedbackTarget(event)) return;
      if (historyCommand(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return;
        if (practice && index === 2 && work.guide.origin) {
          work.guide.cancel();
          jump(index - 1);
        } else host.exit();
        return;
      }
      if (
        event.target instanceof Element &&
        (bar.contains(event.target) ||
          (practice && line[index]?.action === 'choose' && event.target.matches(search)))
      )
        return;
      if (event.code === 'Space' && !practice) {
        event.preventDefault();
        play.click();
      }
      event.stopImmediatePropagation();
    },
    { capture: true, signal }
  );
  get('#edit-download').addEventListener(
    'blueprint-exported',
    () => {
      if ((practice || demoDone()) && !complete) celebrate(overlay, '第一条冲压线', '已发起下载');
      complete = true;
      renderControls();
    },
    { signal }
  );
  target.setAttribute('aria-label', '放置到演示位置');
  target.oncontextmenu = (event) => event.preventDefault();
  app.addEventListener(
    'focusin',
    (e) => {
      if (e.target instanceof HTMLElement && !e.target.matches(search)) e.target.blur();
    },
    { signal }
  );
  tickScene();
  if (!signal.aborted) animation = requestAnimationFrame(loop);
}
