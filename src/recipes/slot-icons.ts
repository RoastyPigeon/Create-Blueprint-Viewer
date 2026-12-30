import { el } from '../ui/elements.ts';
import { recipeSlotPixels } from '../recipe-book-data.ts';
import type { ItemIcons } from '../item-icons.ts';

export function installSlotIcons(
  host: HTMLElement,
  deps: Pick<ItemIcons, 'icon'> & { treeHost: HTMLElement }
) {
  const owner = new AbortController(),
    { signal } = owner;
  let generation = 0;
  const iconObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const slot = entry.target as HTMLElement;
        iconObserver.unobserve(slot);
        const id = slot.dataset.icon!;
        loadIcon(slot, id);
      }
    },
    { rootMargin: '60px' }
  );
  // Icons already resolved are put in at once, so a redrawn tree (the wheel on ×N) does not blink through placeholders.
  const iconUrls = new Map<string, string>();
  const iconImg = (url: string) => {
    const img = el('img');
    img.src = url;
    img.alt = '';
    return img;
  };
  // A full recipe slot is 32 CSS pixels. Smaller machine symbols use the regular icon cache.
  let slotPixels = recipeSlotPixels(devicePixelRatio);
  window.addEventListener(
    'resize',
    () => {
      const next = recipeSlotPixels(devicePixelRatio);
      if (next === slotPixels) return;
      slotPixels = next;
      iconUrls.clear();
      for (const panel of [host, deps.treeHost]) {
        for (const icon of panel.querySelectorAll<HTMLElement>('[data-full-slot][data-icon]'))
          iconObserver.observe(icon);
      }
    },
    { signal }
  );
  function loadIcon(slot: HTMLElement, id: string) {
    const pixels = slot.hasAttribute('data-full-slot') ? slotPixels : undefined;
    const cacheKey = (pixels ?? '') + ':' + id;
    const ready = iconUrls.get(cacheKey) ?? (!pixels ? iconUrls.get(slotPixels + ':' + id) : undefined);
    if (ready) {
      slot.replaceChildren(iconImg(ready));
      return;
    }
    const requested = generation;
    void deps.icon(id, pixels).then((url) => {
      if (
        requested !== generation ||
        !url ||
        !slot.isConnected ||
        slot.dataset.icon !== id ||
        (pixels && pixels !== slotPixels)
      )
        return;
      if (iconUrls.size >= 512) iconUrls.delete(iconUrls.keys().next().value!);
      iconUrls.set(cacheKey, url);
      slot.replaceChildren(iconImg(url));
    });
  }
  function iconFor(key: string, size?: 'slot', tagHint?: string) {
    const box = el('span', 'rb-icon'),
      fluid = key.startsWith('fluid:');
    box.setAttribute('aria-hidden', 'true');
    // A tag with no known members shows its short name, not a bare #.
    if (tagHint) {
      const p = tagHint.slice(tagHint.indexOf(':') + 1);
      box.classList.add('tag-text');
      box.textContent = '#' + p.slice(p.lastIndexOf('/') + 1);
      return box;
    }
    if (size === 'slot') box.dataset.fullSlot = '';
    const ready =
      iconUrls.get(slotPixels + ':' + key) ?? (size === 'slot' ? undefined : iconUrls.get(':' + key));
    if (fluid) {
      box.classList.add('fluid');
      box.dataset.icon = key;
      if (ready) box.append(iconImg(ready));
      else {
        box.textContent = '💧';
        iconObserver.observe(box);
      }
      return box;
    }
    if (/^[a-z_]+:[^:@]+:/.test(key)) {
      box.classList.add('other');
      box.textContent = '◆';
      return box;
    }
    box.dataset.icon = key;
    if (ready) box.append(iconImg(ready));
    else {
      box.textContent = '◇';
      iconObserver.observe(box);
    }
    return box;
  }
  // Slots with a tag or several choices show their members in turn, one a second, as JEI does; hovering holds the icon.
  const cycles = new WeakMap<HTMLElement, { keys: string[]; at: number }>();
  function cycle() {
    if (document.hidden) return;
    for (const box of host.querySelectorAll<HTMLElement>('.rb-slot.cycling')) {
      const c = cycles.get(box);
      if (!c || box.matches(':hover') || !box.offsetParent) continue;
      c.at = (c.at + 1) % c.keys.length;
      const key = c.keys[c.at],
        icon = box.querySelector<HTMLElement>('.rb-icon');
      if (!icon) continue;
      icon.dataset.icon = key;
      loadIcon(icon, key);
    }
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let interval: ReturnType<typeof setInterval> | undefined;
  const sync = () => {
    const play =
      !motion.matches && !document.hidden && !!host.offsetParent && !!host.querySelector('.rb-slot.cycling');
    if (play && !interval) interval = setInterval(cycle, 1000);
    if (!play && interval) {
      clearInterval(interval);
      interval = undefined;
    }
  };
  const changes = new MutationObserver(sync),
    sizes = new ResizeObserver(sync);
  sizes.observe(host);
  changes.observe(host, { childList: true, subtree: true, attributeFilter: ['hidden'] });
  document.addEventListener('visibilitychange', sync, { signal });
  motion.addEventListener('change', sync, { signal });
  function reset() {
    generation++;
    iconUrls.clear();
    iconObserver.disconnect();
    clearInterval(interval);
    interval = undefined;
  }
  return {
    iconFor,
    cycles,
    reset,
    dispose() {
      owner.abort();
      changes.disconnect();
      sizes.disconnect();
      reset();
    },
  };
}
