import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Six seconds of counters, in memory only. No positions, file names or key events. */
export class DragSamples {
  private rows: { time: number; moves: number; changes: number; draws: number; status: string }[] = [];
  add(now: number, kind: 'moves' | 'changes' | 'draws' | 'status', status = '') {
    this.prune(now);
    let row = this.rows.at(-1);
    if (!row || now - row.time >= 100) {
      row = { time: now, moves: 0, changes: 0, draws: 0, status: '' };
      this.rows.push(row);
    }
    if (kind !== 'status') row[kind]++;
    if (status) row.status = status;
  }
  private prune(now: number) {
    while (this.rows.length && this.rows[0].time <= now - 6000) this.rows.shift();
  }
  text(now: number) {
    this.prune(now);
    let moves = 0,
      changes = 0,
      draws = 0,
      status = '等待左键拖动';
    for (const row of this.rows) {
      moves += row.moves;
      changes += row.changes;
      draws += row.draws;
      if (row.status) status = row.status;
    }
    return '近 6 秒 · ' + status + ' · 拖动 ' + moves + ' · 镜头变化 ' + changes + ' · 绘制 ' + draws;
  }
}
export function installDragDiagnostics(
  canvas: HTMLElement,
  controls: OrbitControls,
  button: HTMLButtonElement,
  report: HTMLElement,
  mode: () => string
) {
  let stop: (() => void) | undefined;
  let samples: DragSamples | undefined;
  button.onclick = () => {
    if (stop) {
      stop();
      return;
    }
    const data = (samples = new DragSamples()),
      owner = new AbortController(),
      options = { capture: true, signal: owner.signal };
    let pointer: number | undefined;
    const status = (s: string) => data.add(performance.now(), 'status', s);
    const workspace = canvas.closest('.workspace')!;
    workspace.addEventListener(
      'pointerdown',
      (event) => {
        const e = event as PointerEvent;
        if (e.button !== 0) return;
        pointer = e.pointerId;
        const surface =
          e.target === canvas ? '画布' : (e.target as Element).closest('.rate-hit') ? '效率标注' : '界面控件';
        status(surface + ' · ' + mode() + (controls.enabled ? '' : ' · 旋转已停用'));
      },
      options
    );
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId === pointer && e.buttons & 1) data.add(performance.now(), 'moves');
      },
      options
    );
    window.addEventListener(
      'pointerup',
      (e) => {
        if (pointer === e.pointerId) pointer = undefined;
      },
      options
    );
    window.addEventListener(
      'pointercancel',
      (e) => {
        if (pointer === e.pointerId) {
          status('拖动被取消');
          pointer = undefined;
        }
      },
      options
    );
    window.addEventListener(
      'lostpointercapture',
      (e) => {
        if (pointer === e.pointerId) status('拖动捕获中断');
      },
      options
    );
    window.addEventListener(
      'blur',
      (e) => {
        if (e.target !== window) return; // A focused toolbar button also emits blur on the next canvas click.
        if (pointer !== undefined) status('窗口失焦');
        pointer = undefined;
      },
      options
    );
    const changed = () => data.add(performance.now(), 'changes');
    controls.addEventListener('change', changed);
    report.hidden = false;
    button.textContent = '关闭拖动诊断';
    button.setAttribute('aria-pressed', 'true');
    const update = () => {
      report.textContent = data.text(performance.now());
    };
    update();
    const timer = window.setInterval(update, 250);
    stop = () => {
      clearInterval(timer);
      owner.abort();
      controls.removeEventListener('change', changed);
      samples = stop = undefined;
      report.hidden = true;
      report.textContent = '';
      button.textContent = '开启拖动诊断';
      button.setAttribute('aria-pressed', 'false');
    };
  };
  return {
    draw() {
      samples?.add(performance.now(), 'draws');
    },
    dispose() {
      stop?.();
      button.onclick = null;
    },
  };
}
