import { el } from '../ui/elements.ts';
import { catalog } from './catalog.ts';
import { line, track } from './lesson.ts';

export function introduction(course?: string, step = 0) {
  const topic = catalog.find((c) => c.id === course);
  if (topic) return { name: topic.name, title: topic.question, summary: topic.summary };
  if (step > 0 && line[step])
    return {
      name: '继续上次进度',
      title: track.chapters.filter((c) => c.index <= step).at(-1)!.title,
      summary: line[step].title,
    };
  return {
    name: '编辑入门',
    title: '搭建第一条冲压生产线',
    summary: '先铺一条五格长的传送带，装上冲压机，再分别接通动力，检查后导出蓝图。',
  };
}

// This panel lives outside the temporary workspace. Its reading time overlaps
// scene preparation, without advancing the lesson or changing its step numbers.
export function opening(
  host: HTMLDialogElement,
  frame: HTMLIFrameElement,
  practice: boolean,
  course: string | undefined,
  step: number,
  exit: () => void,
  directory: () => void,
  challenge = false
) {
  const { name, title, summary } = introduction(course, step);
  const layer = el('div', 'ponder-intro');
  const card = el('section', 'ponder-shell ponder-intro-card');
  const header = el('div', 'ponder-intro-head');
  const symbol = el('span', 'ponder-layers');
  symbol.setAttribute('aria-hidden', 'true');
  symbol.append(el('i'), el('i'), el('i'));
  header.append(
    symbol,
    el('strong', '', (challenge ? '独立挑战' : practice ? '动手练习' : '思索') + '  ·  ' + name)
  );
  const actions = el('div', 'ponder-intro-actions');
  const status = el('span', '', '正在准备示例…');
  status.setAttribute('role', 'status');
  const cancel = el('button', '', '退出');
  const skip = el('button', 'primary', '跳过开场');
  const meter = el('div', 'ponder-intro-meter');
  const fill = el('span');
  meter.append(fill);
  const back = el('button', '', '返回思索');
  back.onclick = directory;
  actions.append(status, back, cancel, skip);
  card.append(header, el('h2', '', title), el('p', '', summary), actions, meter);
  layer.append(card);
  frame.inert = true;
  host.replaceChildren(layer, frame);
  host.showModal();
  frame.contentDocument!.body.classList.add('lesson-preparing');
  skip.focus({ preventScroll: true });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Include the fade in the 2.5 s opening. Resuming keeps its shorter reminder.
  const fadeMs = reduced ? 0 : 260;
  const duration = step ? 1750 : 2500 - fadeMs;
  let elapsed = 0,
    previous = performance.now(),
    request = 0,
    painted = false,
    skipped = false;
  function finish() {
    if (!layer.isConnected || !host.open) return;
    frame.contentDocument?.body.classList.remove('lesson-preparing');
    frame.inert = false;
    layer.remove();
    frame.focus();
  }
  function leave() {
    if (layer.classList.contains('leaving')) return;
    if (reduced) return finish();
    layer.classList.add('leaving');
    layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fadeMs, fill: 'forwards' }).onfinish = finish;
  }
  function tick(now: number) {
    if (!host.open || !layer.isConnected) return;
    if (!document.hidden) elapsed += Math.max(0, Math.min(120, now - previous));
    previous = now;
    const fraction = Math.min(1, elapsed / duration);
    if (!reduced && !skipped) fill.style.transform = 'scaleX(' + fraction + ')';
    if (painted && (skipped || fraction === 1)) {
      leave();
      return;
    }
    request = requestAnimationFrame(tick);
  }
  cancel.onclick = exit;
  skip.onclick = () => {
    skipped = true;
    if (painted) leave();
    else {
      meter.hidden = true;
      skip.disabled = true;
      skip.textContent = '准备好后开始';
    }
  };
  request = requestAnimationFrame(tick);
  return {
    get active() {
      return layer.isConnected;
    },
    ready() {
      // Readiness enables the transition. Only leaving the introduction reveals the example.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!layer.isConnected || !host.open) return;
          painted = true;
          layer.classList.add('scene-ready');
          status.textContent = challenge ? '即将开始挑战' : practice ? '即将开始练习' : '即将开始演示';
        })
      );
    },
    dispose() {
      cancelAnimationFrame(request);
    },
  };
}
