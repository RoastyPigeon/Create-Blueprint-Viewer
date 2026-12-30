/**
 * [块] 铜绿读数
 * 文字本身始终保留在原位置。仅在过渡期间覆盖一层字形像素和从旧笔画脱落的铜锈。
 * 调用方在换值、切换风格或关闭动画时调用返回的清理函数。
 */
export function visibleCopperText(text: string, width: number, measure: (s:string) => number) {
  if (measure(text) <= width) return text;
  const letters = Array.from(text);
  let low = 0, high = letters.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(letters.slice(0, mid).join('') + '…') <= width) low = mid;
    else high = mid - 1;
  }
  return letters.slice(0, low).join('') + '…';
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const duration = 1450;
const lastPeel = .74;

// Adjacent pixels flake off together, but different rows catch the wind at different times.
export function peelTime(x: number, y: number) {
  const ripple = .035 * Math.sin(11 * y + 1.7 * Math.sin(19 * x)) + .024 * Math.sin(67 * x + 23 * y);
  return .09 + (lastPeel - .09) * clamp(x + ripple - y * .05);
}

export function copperReadout(host: HTMLElement, previous: string, numeric: boolean) {
  const w = host.clientWidth, h = host.clientHeight, text = host.textContent;
  if (!w || !h || !text || matchMedia('(forced-colors: active)').matches) return;
  const style = getComputedStyle(host);
  const size = parseFloat(style.fontSize);
  // Absolute overlays start at the padding edge. Match the resting text's content box.
  const inset = parseFloat(style.paddingLeft);
  const contentWidth = w - inset - parseFloat(style.paddingRight);
  if (contentWidth <= 0) return;
  const scale = Math.min(2, Math.ceil(devicePixelRatio));
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
  if (style.fontKerning === 'none') ctx.fontKerning = 'none';
  ctx.textBaseline = 'middle';
  if (style.letterSpacing !== 'normal') ctx.letterSpacing = style.letterSpacing;
  const measure = (value: string) => ctx.measureText(value).width;
  const raster = (value: string, color: string) => {
    const label = visibleCopperText(value, contentWidth, measure);
    const width = measure(label);
    const left = inset + (numeric ? (contentWidth - width) / 2 : 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.fillText(label, left, h / 2 + size * .04);
    return {left, right:left + width, data:ctx.getImageData(0, 0, canvas.width, canvas.height).data};
  };
  // No previous label means a blank first frame. Lift flakes from the new ink as it appears.
  const old = raster(previous, '#9df2d5');
  let fresh = raster(text, style.color);
  const image = ctx.createImageData(canvas.width, canvas.height);
  const pixels: {i:number; at:number}[] = [];
  const flakes: {x:number; y:number; at:number; life:number; dx:number; dy:number; size:number; color:string}[] = [];
  const colors = ['#338c78','#69ceb0','#b4f8d9','#db9054'];
  // Only resample when the target changes. Already airborne flakes keep their trajectories.
  function sampleGlyphs(first: boolean) {
    const left = Math.min(old.left, fresh.left);
    const span = Math.max(1, Math.max(old.right, fresh.right) - left);
    const surface = previous ? old : fresh;
    image.data.fill(0);
    pixels.length = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      if (!old.data[i+3] && !fresh.data[i+3]) continue;
      const x = Math.floor((i/4 % canvas.width) / scale);
      const y = Math.floor(i/4 / canvas.width / scale);
      const at = peelTime((x-left)/span, (y-h/2)/size);
      pixels.push({i, at});
      if (!first || surface.data[i+3] < 64 || Math.random() > .25 / (scale*scale)) continue;
      flakes.push({x,y,at, life:.12+.13*Math.random(),
        dx:size*(.6+1.8*Math.random()), dy:size*(Math.random()*.84-.74),
        size:.7+Math.random(), color:colors[Math.floor(Math.random()*colors.length)]});
    }
  }
  sampleGlyphs(true);

  host.classList.add('copper-peeling');
  host.append(canvas);
  let start: number | undefined;
  let pending = '';
  let frame = 0;
  function stop() {
    cancelAnimationFrame(frame);
    canvas.remove();
    host.classList.remove('copper-peeling');
  }
  const paint = (now?: number) => {
    // Loading a large blueprint can block the first paint. Start on the first visible frame.
    start ??= now;
    const t = start === undefined || now === undefined ? 0 : clamp((now-start)/duration);
    if (t === 1 || host.clientWidth !== w || host.clientHeight !== h) return stop();
    if (pending) {
      fresh = raster(pending, style.color);
      pending = '';
      sampleGlyphs(false);
    }
    const out = image.data;
    for (const {i,at} of pixels) {
      const age = t-at;
      const src = age < 0 ? old.data : fresh.data;
      const copper = age >= 0 && age < .115;
      const patina = age < 0 && age > -.08;
      out[i] = copper ? 255 : patina ? 74 : src[i];
      out[i+1] = copper ? 202 : patina ? 181 : src[i+1];
      out[i+2] = copper ? 145 : patina ? 154 : src[i+2];
      out[i+3] = src[i+3];
    }
    ctx.putImageData(image, 0, 0);
    for (const f of flakes) {
      const a = (t-f.at)/f.life;
      if (a < 0 || a >= 1) continue;
      ctx.globalAlpha = 1 - a*a;
      ctx.fillStyle = f.color;
      const side = f.size*(1-.52*a);
      ctx.fillRect(f.x+f.dx*a*(1.45-.45*a), f.y+f.dy*a+size*.28*a*a, side, side);
    }
    frame = requestAnimationFrame(paint);
  };
  paint();
  // During continuous input, steer the same gust toward the latest layer instead of
  // restarting at the first frame for every pointer event. Never queue intermediate layers.
  return Object.assign(stop, {retarget(value: string) {
    if (!numeric || canvas.parentNode !== host || !(host.firstChild instanceof Text)) return false;
    if (start !== undefined && performance.now() - start >= lastPeel * duration) return false;
    host.firstChild.data = value;
    pending = value;
    return true;
  }});
}
