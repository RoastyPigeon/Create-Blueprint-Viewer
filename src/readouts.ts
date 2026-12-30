import {copperReadout} from './copper-readout.ts';

/**
 * [块] 读数动效
 * 负责: 为已经写入的标题、文件名或层号添加临时效果。字位由目标文字撑开。
 * 接入: 每次更新前调用上次返回的清理函数。原有节点和读数随时可恢复。
 * 别用于: 持有剖切状态或驱动渲染循环。
 */
const alphabet = '传动装配铁轨齿轮工厂切割机床仓储动力锯';

export function glowSequence(char: string, index: number, numeric: boolean) {
  const turns = numeric ? 6 : 5;
  if (!/^[0-9a-zA-Z\u3400-\u9fff]$/.test(char)) return [];
  return Array.from({length: turns}, (_, step) => {
    if (/\d/.test(char)) return String((Number(char) + step + 10 - turns) % 10);
    if (/[a-zA-Z]/.test(char)) return String.fromCharCode(65 + (index + 3 * step) % 26);
    return alphabet[(step * 3 + index) % alphabet.length];
  });
}

export function readoutCells(value: string, previous: string, numeric: boolean) {
  const text = Array.from(value);
  const old = Array.from(previous);
  return text.map((char, index) => {
    // Align numbers by units when crossing 9/10 or 99/100.
    const before = old[index + (numeric ? old.length - text.length : 0)] ?? ' ';
    return {char, before, changed: char !== before};
  });
}

// Decorative glyphs use CSS content so output.textContent always equals the actual layer.
function face(cell: HTMLElement, glyph: string, kind: string) {
  const node = document.createElement('i');
  node.setAttribute('aria-hidden', 'true');
  node.dataset.glyph = glyph;
  node.className = kind;
  cell.append(node);
  return node;
}

const flapHalfMs = 155;
const filamentMs = 72;

function flip(cell: HTMLElement, before: string, char: string, delay: number, duration: number) {
  // Draw glyphs only. The header texture stays visible while a blank cell waits.
  cell.className = 'flipping';
  const incoming = face(cell, char, 'flap-top');
  const bottom = face(cell, char, 'flap-bottom');
  const first = {duration, delay, easing:'ease-in', fill:'both'} as const;
  const second = {duration, delay:delay + duration, easing:'ease-out', fill:'both'} as const;
  if (before === ' ') {
    incoming.animate([{transform:'rotateX(90deg)'},{transform:'rotateX(0)'}], first);
  } else {
    face(cell, before, 'flap-top').animate([{transform:'rotateX(0)'},{transform:'rotateX(-90deg)'}], first);
    face(cell, before, 'flap-bottom').animate([{opacity:1},{opacity:0}], second);
    incoming.animate([{opacity:0},{opacity:1}], {...second,duration:1});
  }
  const turn = bottom.animate([{transform:'rotateX(90deg)'},{transform:'rotateX(0)'}], second);
  turn.onfinish = () => {
    cell.classList.remove('flipping');
    cell.querySelectorAll('i').forEach(node => node.remove());
  };
  return turn;
}

function glow(cell: HTMLElement, char: string, before: string, index: number, numeric: boolean, delay: number, dragging: boolean) {
  const step = dragging ? 32 : numeric ? 64 : filamentMs;
  const sequence = dragging ? [] : glowSequence(char, index, numeric);
  // Overlap the outgoing and incoming filaments without re-laying out the filename.
  if (before !== ' ') {
    face(cell, before, 'filament').animate([{opacity:1},{opacity:0}], {duration:step, delay, fill:'both'});
  }
  sequence.forEach((glyph, i) => {
    face(cell, glyph, 'filament').animate([0, .94, 0].map(opacity => ({opacity})),
      {duration:step * 2, delay:delay + i * step, fill:'both'});
  });
  return face(cell, char, 'filament').animate([{opacity:0},{opacity:1}],
    {duration:step, delay:delay + sequence.length * step, fill:'both'});
}

export function readoutInterval(kind: 'andesite'|'brass'|'blueprint', count: number) {
  if (kind === 'blueprint') return Math.min(90, 1480 / Math.max(1, count));
  return Math.min(kind === 'andesite' ? 48 : 92, 1500 / Math.max(1, count));
}

// One gold flash for every blueprint readout. A keystroke waits its turn with
// a caret, while a numeric update is visible immediately and fades in place.
export function blueprintFrames(typing: boolean): Keyframe[] {
  const gold = {opacity:1, color:'#fff2ba', backgroundColor:'#976e34',
    boxShadow:typing ? 'inset 0 -2px currentColor' : 'none'};
  const frames: Keyframe[] = [];
  if (typing) frames.push({opacity:0, offset:0}, {...gold, offset:.02});
  // The implicit final colours restore the actual background of each host.
  frames.push({...gold, offset:typing ? .65 : 0}, {opacity:1, offset:1});
  return frames;
}

// Each flash ends before the next key. Give separators a small pause without slowing long names.
export function blueprintKeystrokes(chars: string[]) {
  const beats = chars.map(char => /[·.,，、。_-]/.test(char) ? 1.55 : /[a-zA-Z0-9]/.test(char) ? .78 : 1);
  const unit = readoutInterval('blueprint', beats.reduce((sum, beat) => sum + beat, 0));
  let next = 0;
  return beats.map(beat => {
    const delay = next;
    next += beat * unit;
    return {delay, duration: Math.min(beat, 1) * unit};
  });
}

// Keep the outgoing glyph's own width until takeover, even for mixed Latin and CJK.
// Generated content keeps the real text, accessible name and copy value free of the old suffix.
function outgoing(text: string) {
  const old = document.createElement('span');
  old.className = 'readout-old';
  old.setAttribute('aria-hidden', 'true');
  old.dataset.glyph = text;
  return old;
}

function replaceLetter(cell: HTMLElement, before: string, delay: number) {
  const old = outgoing(before);
  cell.before(old);
  const collapsed = {maxWidth:'0px', clipPath:'inset(100%)'};
  cell.animate([collapsed, collapsed], {duration:delay});
  old.animate([collapsed, collapsed], {delay, duration:1, fill:'forwards'});
  return {cell, old, delay};
}

export function animateReadout(host: HTMLElement, kind: 'andesite'|'brass'|'rail'|'copper'|'blueprint', numeric = false, previous = '', stagger = 0, dragging = false) {
  if (kind === 'copper') return copperReadout(host, previous, numeric);
  const jobs: Animation[] = [];
  const pulse = (target:HTMLElement, timing:{duration:number; delay?:number}) => {
    jobs.push(target.animate(blueprintFrames(!numeric), {...timing, fill:'backwards'}));
  };
  const cancel = () => jobs.forEach(job => job.cancel());
  if (kind === 'blueprint' && numeric) {
    if (!previous) return;
    pulse(host, {duration:dragging ? 90 : 180});
    return cancel;
  }
  const replacing = !numeric && previous !== '';
  const original = Array.from(host.childNodes);
  const strip = document.createElement('i');
  strip.className = 'readout';
  const text = host.textContent ?? '';
  function stop() {
    if (strip.parentNode !== host) return;
    strip.getAnimations({subtree:true}).forEach(animation => animation.cancel());
    host.replaceChildren(...original);
  }
  if (kind === 'rail') {
    strip.textContent = text;
    strip.style.animationDuration = numeric ? '460ms' : '1050ms';
    strip.addEventListener('animationend', stop, {once:true});
    if (replacing) {
      const old = outgoing(previous);
      old.classList.add('scan-out');
      old.style.animationDuration = strip.style.animationDuration;
      host.replaceChildren(old, strip);
    } else host.replaceChildren(strip);
    return stop;
  }
  const cells = readoutCells(text, previous, numeric);
  // Measure the visible text, not a fixed character count. Reserve the hidden
  // suffix for native ellipsis without flashing the last few letters early.
  let limit = cells.length;
  if (!numeric && host.firstChild instanceof Text && host.scrollWidth > host.clientWidth) {
    const range = document.createRange();
    range.setStart(host.firstChild, 0);
    const right = host.getBoundingClientRect().right;
    for (let offset = 0, i = 0; i < cells.length; i++) {
      offset += cells[i].char.length;
      range.setEnd(host.firstChild, offset);
      if (range.getBoundingClientRect().right > right) { limit = i + 1; break; }
    }
  }
  const staggerMs = readoutInterval(kind, limit);
  const visible = cells.slice(0, limit);
  const typing = kind === 'blueprint' ? blueprintKeystrokes(visible.map(cell => cell.char)) : undefined;
  if (typing && !replacing) strip.style.textOverflow = 'clip';
  const prior = replacing ? Array.from(previous) : [];
  const start = replacing ? 65 : 0;
  const at = (i:number) => start + (typing?.[i]?.delay ?? i * staggerMs);
  const swaps: ReturnType<typeof replaceLetter>[] = [];
  let changed = stagger;
  for (const [index, {char, before, changed: turns}] of visible.entries()) {
    const cell = document.createElement('b');
    cell.textContent = char;
    strip.append(cell);
    if (replacing && index < prior.length && (typing || turns)) {
      swaps.push(replaceLetter(cell, before, at(index)));
    }
    if (typing) {
      if (char.trim()) pulse(cell, {...typing[index], delay:at(index)});
      continue;
    }
    if (!turns) continue;
    if (kind === 'andesite') {
      const fast = numeric && !!previous;
      jobs.push(flip(cell, before, char, fast ? 0 : at(index), dragging ? 36 : fast ? 88 : flapHalfMs));
    } else {
      cell.className = 'igniting';
      jobs.push(glow(cell, char, before, index, numeric, numeric ? changed++ * (dragging ? 0 : 92) : at(index), dragging));
    }
  }
  if (limit && prior.length > limit) {
    const suffix = outgoing(prior.slice(limit).join(''));
    suffix.style.display = 'inline';
    strip.append(suffix);
    jobs.push(suffix.animate([{opacity:1},{opacity:0}], {delay:at(limit - 1), duration:110, fill:'both'}));
  }
  if (!jobs.length) return;
  if (limit < cells.length) {
    const tail = document.createElement('span');
    tail.style.visibility = 'hidden';
    tail.textContent = cells.slice(limit).map(cell => cell.char).join('');
    strip.append(tail);
  }
  host.replaceChildren(strip);
  // Flaps and fading filaments still draw the old glyph after takeover. Read
  // widths in one batch so a narrow replacement cannot clip the previous glyph.
  const hold = kind === 'andesite' ? 2 * flapHalfMs : kind === 'brass' ? filamentMs : 0;
  if (hold && swaps.length) {
    const widths = swaps.map(({old}) => old.getBoundingClientRect().width);
    swaps.forEach(({cell, delay}, i) => {
      const size = {minWidth:widths[i] + 'px'};
      cell.animate([size, size], {delay, duration:hold});
    });
  }
  Promise.all(jobs.map(job => job.finished)).then(stop, stop);
  return stop;
}

// Clockwise from the top, then the centre bar. Keep real text for copying and AT.
export const segmentMasks = [0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f];
export function railDigits(host: HTMLElement, previous: string, motion: boolean, dragging: boolean) {
  const bars: Animation[] = [];
  const digits = readoutCells(host.textContent ?? '', previous, true).map(({char,before,changed}) => {
    const digit = document.createElement('span');
    digit.className = 'led-digit';
    digit.textContent = char;
    const mask = segmentMasks[Number(char)];
    const last = before.trim() ? segmentMasks[Number(before)] : 0;
    for (let bit = 0; bit < 7; bit++) {
      const bar = document.createElement('i');
      const active = !!(mask & (1 << bit));
      const was = !!(last & (1 << bit));
      bar.style.opacity = active ? '1' : '.09';
      digit.append(bar);
      if (motion && changed && active !== was) {
        bars.push(bar.animate([{opacity:was ? 1 : .09},{opacity:active ? 1 : .09}],
          {duration:dragging ? 60 : 140, delay:dragging ? 0 : bit * 14, fill:'backwards'}));
      }
    }
    return digit;
  });
  host.replaceChildren(...digits);
  return () => bars.forEach(bar => bar.cancel());
}
