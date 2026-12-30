import { captions, enterMark } from './motion.ts';
import { el } from '../ui/elements.ts';
import type { timings } from './lesson.ts';

const clock = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

// Keep the label as real text for keyboard, screen-reader and text-only users.
const transport = {
  '‹ 上一页': 'M13 2l2 2-6 6 6 6-2 2-8-8z',
  '下一页 ›': 'M7 2l8 8-8 8-2-2 6-6-6-6z',
  上一步: 'M3 3h2v14H3z M17 3v14L6 10z',
  播放: 'M5 2.5v15L17 10z',
  暂停: 'M4 3h4v14H4z M12 3h4v14h-4z',
  下一步: 'M15 3h2v14h-2z M3 3v14l11-7z',
  去挑战: 'M3 2h2v16H3z M6 3c4-4 7 3 12 0v9c-5 3-8-4-12 0z',
  重来: 'M10 2a8 8 0 1 1-8 8h2.5a5.5 5.5 0 1 0 2-4.25L9 8H2V1l2.7 2.8A8 8 0 0 1 10 2',
} as const;

export function playerCommand(button: HTMLButtonElement, label: string) {
  if (button.getAttribute('aria-label') === label) return;
  const glyph = label === '重新开始' || label === '重播' ? '重来' : label;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.textContent = label;
  if (!Object.hasOwn(transport, glyph)) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI!, 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', transport[glyph as keyof typeof transport]);
  svg.append(path);
  button.prepend(svg);
}

// A course owns the scene, including how it is rewound. Time, chapter
// boundaries, cursor keys and click feedback are common to both players.
export function player(track: ReturnType<typeof timings>, jump: (index: number) => void) {
  const timeline = el('div', 'ponder-track'),
    ticks = el('div', 'ponder-ticks'),
    slider = el('input');
  ticks.setAttribute('aria-label', '章节');
  const chapters = track.chapters.map((chapter, i) => {
    const tick = el('button', '', chapter.title);
    tick.onclick = () => jump(chapter.index);
    tick.title = '跳至 ' + clock(chapter.start) + ' · ' + chapter.title;
    tick.style.flexGrow = String((track.chapters[i + 1]?.start ?? track.duration) - chapter.start);
    tick.setAttribute('aria-label', tick.title);
    ticks.append(tick);
    return tick;
  });
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(track.duration);
  slider.step = '0.05';
  slider.setAttribute('aria-label', '演示进度');
  const notice = el('span', 'ponder-seek-notice', '正在切换画面…');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  timeline.append(ticks, slider, notice);
  let timer: number | undefined;
  function seeking(active: boolean) {
    if (!active) {
      window.clearTimeout(timer);
      timer = undefined;
      notice.hidden = true;
      timeline.removeAttribute('aria-busy');
    } else if (timer === undefined) {
      timeline.setAttribute('aria-busy', 'true');
      timer = window.setTimeout(() => {
        if (timeline.isConnected) notice.hidden = false;
      }, 250);
    }
  }
  const speed = el('select'),
    elapsed = el('small');
  speed.setAttribute('aria-label', '播放速度');
  for (const n of [0.5, 1, 1.5, 2]) speed.add(new Option(n + '×', String(n), n === 1, n === 1));
  speed.add(new Option('逐步播放', 'step'));
  speed.title = '逐步播放会在每步演示结束后暂停，点播放或下一步继续';
  const elapsedSeconds = (ms: number) => (ms * (speed.value === 'step' ? 1 : Number(speed.value))) / 1000;
  const cursor = el('span', 'ponder-pointer');
  cursor.setAttribute('aria-hidden', 'true');
  cursor.hidden = true;
  const keyHint = el('span', 'ponder-key');
  captions(keyHint);
  cursor.append(el('i', 'ponder-pulse'), keyHint);
  let previousStep: number | undefined;
  let flightUntil = 0;
  function point(x: number, y: number, key: string, step: number) {
    // Animate a new action, but never chase a moving camera or a resizing control.
    if (cursor.style.left !== x + 'px' || cursor.style.top !== y + 'px') {
      if (step !== previousStep) flightUntil = performance.now() + 420;
      cursor.classList.toggle('tracking', step === previousStep && performance.now() >= flightUntil);
    }
    previousStep = step;
    cursor.style.left = x + 'px';
    cursor.style.top = y + 'px';
    if (keyHint.textContent !== key) keyHint.textContent = key;
    cursor.hidden = false;
    cursor.classList.remove('resting');
  }
  function press(on: boolean) {
    if (cursor.classList.contains('clicked') === on) return;
    cursor.classList.toggle('clicked', on);
    if (on) enterMark(cursor);
  }
  let active = -1;
  function update(time: number) {
    if (!slider.matches(':active')) slider.value = String(time);
    slider.style.setProperty('--played', (100 * time) / track.duration + '%');
    const label = clock(time) + ' / ' + clock(track.duration);
    if (elapsed.textContent !== label) elapsed.textContent = label;
    let next = 0;
    while (next + 1 < track.chapters.length && track.chapters[next + 1].start <= time) next++;
    if (next !== active) {
      active = next;
      chapters.forEach((b, i) => b.setAttribute('aria-current', i === active ? 'step' : 'false'));
    }
  }
  return { timeline, slider, speed, elapsedSeconds, elapsed, cursor, point, press, update, seeking };
}

export function celebrate(bar: HTMLElement, course: string, message = '挑战完成') {
  const badge = el('div', 'ponder-earned');
  badge.setAttribute('aria-hidden', 'true');
  badge.append(el('b', '', '✓'), el('strong', '', course + ' · ' + message));
  bar.append(badge);
  badge.onanimationend = (e) => {
    if (e.target === badge) badge.remove();
  };
  window.setTimeout(() => badge.remove(), 2800);
}
